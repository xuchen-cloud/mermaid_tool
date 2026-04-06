use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use tauri::{AppHandle, Manager};
use zip::ZipArchive;

use super::builtins::{builtin_shape_library_packs, builtin_skill_manifests};
use super::capability::{
    AiSkillDescriptor, AiSkillSource, AiTool, RemoveAiSkillOptions, SetAiSkillEnabledOptions,
    SkillManifest,
};

const LOCAL_SKILL_ALLOWED_EXTENSIONS: &[&str] = &[
    "json", "md", "txt", "png", "jpg", "jpeg", "svg", "xml", "yaml", "yml",
];
const LOCAL_SKILL_MAX_TOTAL_BYTES: u64 = 2 * 1024 * 1024;
const LOCAL_SKILL_MAX_FILE_BYTES: u64 = 512 * 1024;
const LOCAL_SKILL_MAX_FILE_COUNT: u64 = 256;

struct PreparedSkillImportSource {
    source_dir: PathBuf,
    cleanup_root: Option<PathBuf>,
    atomic_move_ready: bool,
}

pub fn list_skill_descriptors(
    app: &AppHandle,
    tool_filter: Option<&AiTool>,
) -> Result<Vec<AiSkillDescriptor>, String> {
    let mut descriptors = builtin_skill_manifests()?
        .iter()
        .filter(|manifest| {
            tool_filter
                .map(|tool| tool == &manifest.tool)
                .unwrap_or(true)
        })
        .map(|manifest| AiSkillDescriptor {
            manifest: manifest.clone(),
            source: AiSkillSource::Builtin,
            read_only: true,
        })
        .collect::<Vec<_>>();

    descriptors.extend(load_local_skill_descriptors(app, tool_filter)?);
    descriptors.sort_by(|left, right| {
        left.manifest
            .tool
            .as_str()
            .cmp(right.manifest.tool.as_str())
            .then(left.manifest.title.cmp(&right.manifest.title))
    });
    Ok(descriptors)
}

pub fn import_skill_package(
    app: &AppHandle,
    package_path: &str,
) -> Result<AiSkillDescriptor, String> {
    let prepared = resolve_import_source(app, package_path)?;
    let manifest = read_skill_manifest(&prepared.source_dir.join("manifest.json"))?;
    validate_skill_manifest(&manifest)?;
    ensure_skill_id_is_available(app, &manifest.tool, &manifest.id)?;
    validate_library_refs(&manifest)?;
    validate_skill_tree(&prepared.source_dir)?;

    let destination_dir = skill_registry_root(app)?
        .join(manifest.tool.as_str())
        .join(&manifest.id);
    if destination_dir.exists() {
        return Err(format!(
            "Skill \"{}\" already exists for tool \"{}\".",
            manifest.id,
            manifest.tool.as_str()
        ));
    }

    if let Some(parent) = destination_dir.parent() {
        fs::create_dir_all(parent)
            .map_err(|error| format!("Failed to create skill registry directory: {error}"))?;
    }
    let install_result = if prepared.atomic_move_ready {
        move_skill_tree_atomically(&prepared.source_dir, &destination_dir)
    } else {
        copy_skill_tree(&prepared.source_dir, &destination_dir)
    };
    if install_result.is_err() {
        if let Some(cleanup_root) = prepared.cleanup_root.as_ref() {
            if cleanup_root.exists() {
                let _ = fs::remove_dir_all(cleanup_root);
            }
        }
    }
    install_result?;
    if let Some(cleanup_root) = prepared.cleanup_root {
        if cleanup_root.exists() {
            let _ = fs::remove_dir_all(cleanup_root);
        }
    }

    Ok(AiSkillDescriptor {
        manifest,
        source: AiSkillSource::Local,
        read_only: false,
    })
}

pub fn remove_skill(app: &AppHandle, options: &RemoveAiSkillOptions) -> Result<bool, String> {
    let path = skill_registry_root(app)?
        .join(options.tool.as_str())
        .join(options.skill_id.trim());
    if !path.exists() {
        return Ok(false);
    }

    fs::remove_dir_all(path).map_err(|error| format!("Failed to remove skill: {error}"))?;
    Ok(true)
}

pub fn set_skill_enabled(
    app: &AppHandle,
    options: &SetAiSkillEnabledOptions,
) -> Result<AiSkillDescriptor, String> {
    let manifest_path = skill_registry_root(app)?
        .join(options.tool.as_str())
        .join(options.skill_id.trim())
        .join("manifest.json");
    let mut manifest = read_skill_manifest(&manifest_path)?;
    manifest.enabled = options.enabled;
    validate_skill_manifest(&manifest)?;
    let serialized = serde_json::to_string_pretty(&manifest)
        .map_err(|error| format!("Failed to serialize skill manifest: {error}"))?;
    fs::write(&manifest_path, serialized)
        .map_err(|error| format!("Failed to write skill manifest: {error}"))?;

    Ok(AiSkillDescriptor {
        manifest,
        source: AiSkillSource::Local,
        read_only: false,
    })
}

fn load_local_skill_descriptors(
    app: &AppHandle,
    tool_filter: Option<&AiTool>,
) -> Result<Vec<AiSkillDescriptor>, String> {
    let root = skill_registry_root(app)?;
    if !root.exists() {
        return Ok(Vec::new());
    }

    let mut descriptors = Vec::new();
    for tool_entry in fs::read_dir(&root)
        .map_err(|error| format!("Failed to read skill registry root: {error}"))?
    {
        let tool_entry =
            tool_entry.map_err(|error| format!("Failed to read skill registry entry: {error}"))?;
        if !tool_entry
            .file_type()
            .map_err(|error| format!("Failed to inspect skill registry entry: {error}"))?
            .is_dir()
        {
            continue;
        }
        if tool_entry
            .file_name()
            .to_str()
            .map(|value| value.starts_with('.'))
            .unwrap_or(false)
        {
            continue;
        }

        for skill_entry in fs::read_dir(tool_entry.path())
            .map_err(|error| format!("Failed to read skill directory: {error}"))?
        {
            let skill_entry = skill_entry
                .map_err(|error| format!("Failed to read local skill entry: {error}"))?;
            if !skill_entry
                .file_type()
                .map_err(|error| format!("Failed to inspect local skill entry: {error}"))?
                .is_dir()
            {
                continue;
            }

            let manifest_path = skill_entry.path().join("manifest.json");
            let manifest = match read_skill_manifest(&manifest_path) {
                Ok(manifest) => manifest,
                Err(error) => {
                    log::warn!(
                        "ai.skill_registry.skip path={} error={}",
                        manifest_path.display(),
                        error
                    );
                    continue;
                }
            };

            if tool_filter
                .map(|tool| tool != &manifest.tool)
                .unwrap_or(false)
            {
                continue;
            }

            descriptors.push(AiSkillDescriptor {
                manifest,
                source: AiSkillSource::Local,
                read_only: false,
            });
        }
    }

    Ok(descriptors)
}

fn skill_registry_root(app: &AppHandle) -> Result<PathBuf, String> {
    let app_config_dir = app
        .path()
        .app_config_dir()
        .map_err(|error| format!("Failed to resolve app config directory: {error}"))?;
    let root = app_config_dir.join("skills");
    fs::create_dir_all(&root)
        .map_err(|error| format!("Failed to create skill registry root: {error}"))?;
    Ok(root)
}

fn resolve_import_source(
    app: &AppHandle,
    package_path: &str,
) -> Result<PreparedSkillImportSource, String> {
    let trimmed = package_path.trim();
    if trimmed.is_empty() {
        return Err("Skill package path cannot be empty.".into());
    }

    let candidate = PathBuf::from(trimmed);
    if !candidate.exists() {
        return Err("Skill package path does not exist.".into());
    }

    if candidate.is_dir() {
        let manifest_dir = candidate;
        let manifest_path = manifest_dir.join("manifest.json");
        if !manifest_path.exists() {
            return Err("Skill package must include manifest.json at its root.".into());
        }
        return Ok(PreparedSkillImportSource {
            source_dir: manifest_dir,
            cleanup_root: None,
            atomic_move_ready: false,
        });
    }

    if candidate
        .extension()
        .and_then(|value| value.to_str())
        .map(|value| value.eq_ignore_ascii_case("zip"))
        .unwrap_or(false)
    {
        return extract_zip_skill_package(app, &candidate);
    }

    let manifest_dir = if candidate
        .file_name()
        .and_then(|value| value.to_str())
        .map(|value| value.eq_ignore_ascii_case("manifest.json"))
        .unwrap_or(false)
    {
        candidate
            .parent()
            .map(Path::to_path_buf)
            .ok_or_else(|| "Skill manifest parent directory is unavailable.".to_string())?
    } else {
        return Err("Import a skill directory or a manifest.json file.".into());
    };

    let manifest_path = manifest_dir.join("manifest.json");
    if !manifest_path.exists() {
        return Err("Skill package must include manifest.json at its root.".into());
    }

    Ok(PreparedSkillImportSource {
        source_dir: manifest_dir,
        cleanup_root: None,
        atomic_move_ready: false,
    })
}

fn read_skill_manifest(path: &Path) -> Result<SkillManifest, String> {
    let text = fs::read_to_string(path)
        .map_err(|error| format!("Failed to read skill manifest: {error}"))?;
    serde_json::from_str::<SkillManifest>(&text)
        .map_err(|error| format!("Failed to parse skill manifest: {error}"))
}

fn validate_skill_manifest(manifest: &SkillManifest) -> Result<(), String> {
    if manifest.schema_version != 1 {
        return Err(format!(
            "Skill \"{}\" uses unsupported schemaVersion {}.",
            manifest.id, manifest.schema_version
        ));
    }
    if manifest.id.trim().is_empty() {
        return Err("Skill id cannot be empty.".into());
    }
    if manifest.title.trim().is_empty() {
        return Err(format!("Skill \"{}\" title cannot be empty.", manifest.id));
    }
    if manifest.library_refs.is_empty() && manifest.tool == AiTool::Drawio {
        return Err(format!(
            "Draw.io skill \"{}\" must reference at least one library.",
            manifest.id
        ));
    }
    Ok(())
}

fn validate_library_refs(manifest: &SkillManifest) -> Result<(), String> {
    let available = builtin_shape_library_packs()?
        .iter()
        .map(|pack| pack.id.as_str())
        .collect::<std::collections::HashSet<_>>();

    for library_ref in &manifest.library_refs {
        if !available.contains(library_ref.as_str()) {
            return Err(format!(
                "Skill \"{}\" references unknown library \"{}\".",
                manifest.id, library_ref
            ));
        }
    }
    Ok(())
}

fn ensure_skill_id_is_available(
    app: &AppHandle,
    tool: &AiTool,
    skill_id: &str,
) -> Result<(), String> {
    if builtin_skill_manifests()?
        .iter()
        .any(|manifest| manifest.tool == *tool && manifest.id == skill_id)
    {
        return Err(format!(
            "Skill \"{}\" for tool \"{}\" conflicts with a builtin skill.",
            skill_id,
            tool.as_str()
        ));
    }

    let destination_dir = skill_registry_root(app)?.join(tool.as_str()).join(skill_id);
    if destination_dir.exists() {
        return Err(format!(
            "Skill \"{}\" already exists for tool \"{}\".",
            skill_id,
            tool.as_str()
        ));
    }

    Ok(())
}

fn validate_skill_tree(root: &Path) -> Result<(), String> {
    let mut total_bytes = 0_u64;
    let mut file_count = 0_u64;
    validate_skill_tree_recursive(root, root, &mut total_bytes, &mut file_count)
}

fn validate_skill_tree_recursive(
    root: &Path,
    current: &Path,
    total_bytes: &mut u64,
    file_count: &mut u64,
) -> Result<(), String> {
    for entry in
        fs::read_dir(current).map_err(|error| format!("Failed to scan skill package: {error}"))?
    {
        let entry =
            entry.map_err(|error| format!("Failed to read skill package entry: {error}"))?;
        let path = entry.path();
        let relative = path
            .strip_prefix(root)
            .map_err(|error| format!("Failed to normalize skill package path: {error}"))?;
        let metadata = fs::symlink_metadata(&path)
            .map_err(|error| format!("Failed to inspect skill package entry: {error}"))?;

        if metadata.file_type().is_symlink() {
            return Err(format!(
                "Skill package cannot include symlinks: {}",
                relative.display()
            ));
        }

        if metadata.is_dir() {
            validate_skill_tree_recursive(root, &path, total_bytes, file_count)?;
            continue;
        }

        if relative.components().any(|component| {
            matches!(
                component,
                std::path::Component::ParentDir | std::path::Component::RootDir
            )
        }) {
            return Err(format!(
                "Skill package includes an invalid relative path: {}",
                relative.display()
            ));
        }

        let extension = path
            .extension()
            .and_then(|value| value.to_str())
            .unwrap_or("");
        if !LOCAL_SKILL_ALLOWED_EXTENSIONS
            .iter()
            .any(|allowed| allowed.eq_ignore_ascii_case(extension))
        {
            return Err(format!(
                "Skill package file type is not allowed: {}",
                relative.display()
            ));
        }

        *file_count += 1;
        if *file_count > LOCAL_SKILL_MAX_FILE_COUNT {
            return Err("Skill package includes too many files.".into());
        }
        if metadata.len() > LOCAL_SKILL_MAX_FILE_BYTES {
            return Err(format!(
                "Skill package file is too large: {}",
                relative.display()
            ));
        }
        *total_bytes += metadata.len();
        if *total_bytes > LOCAL_SKILL_MAX_TOTAL_BYTES {
            return Err("Skill package is too large.".into());
        }
    }

    Ok(())
}

fn move_skill_tree_atomically(source: &Path, destination: &Path) -> Result<(), String> {
    fs::rename(source, destination)
        .map_err(|error| format!("Failed to install skill package atomically: {error}"))
}

fn copy_skill_tree(source: &Path, destination: &Path) -> Result<(), String> {
    fs::create_dir_all(destination)
        .map_err(|error| format!("Failed to create destination skill directory: {error}"))?;
    for entry in
        fs::read_dir(source).map_err(|error| format!("Failed to copy skill package: {error}"))?
    {
        let entry =
            entry.map_err(|error| format!("Failed to read skill package entry: {error}"))?;
        let source_path = entry.path();
        let destination_path = destination.join(entry.file_name());
        let metadata = fs::symlink_metadata(&source_path)
            .map_err(|error| format!("Failed to inspect source skill file: {error}"))?;
        if metadata.file_type().is_symlink() {
            return Err("Skill package cannot include symlinks.".into());
        }

        if metadata.is_dir() {
            copy_skill_tree(&source_path, &destination_path)?;
        } else {
            fs::copy(&source_path, &destination_path)
                .map_err(|error| format!("Failed to copy skill file: {error}"))?;
        }
    }
    Ok(())
}

fn extract_zip_skill_package(
    app: &AppHandle,
    archive_path: &Path,
) -> Result<PreparedSkillImportSource, String> {
    let import_root = skill_registry_root(app)?.join(".imports");
    fs::create_dir_all(&import_root)
        .map_err(|error| format!("Failed to create skill import workspace: {error}"))?;
    let timestamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|error| format!("Failed to resolve current time: {error}"))?
        .as_millis();
    let temp_root = import_root.join(format!("skill-import-{timestamp}"));
    fs::create_dir_all(&temp_root)
        .map_err(|error| format!("Failed to create skill import temp directory: {error}"))?;

    let extraction_result = (|| -> Result<PathBuf, String> {
        let file = fs::File::open(archive_path)
            .map_err(|error| format!("Failed to open skill package zip: {error}"))?;
        let mut archive = ZipArchive::new(file)
            .map_err(|error| format!("Failed to read skill package zip: {error}"))?;
        let mut total_bytes = 0_u64;
        let mut file_count = 0_u64;

        for index in 0..archive.len() {
            let mut entry = archive
                .by_index(index)
                .map_err(|error| format!("Failed to read zip entry: {error}"))?;
            let Some(relative_path) = entry.enclosed_name().map(Path::to_path_buf) else {
                return Err("Skill package zip contains an invalid path traversal entry.".into());
            };
            if relative_path.components().any(|component| {
                matches!(
                    component,
                    std::path::Component::ParentDir
                        | std::path::Component::RootDir
                        | std::path::Component::Prefix(_)
                )
            }) {
                return Err("Skill package zip contains an invalid relative path.".into());
            }
            if entry
                .unix_mode()
                .map(|mode| (mode & 0o170000) == 0o120000)
                .unwrap_or(false)
            {
                return Err(format!(
                    "Skill package zip cannot include symlinks: {}",
                    relative_path.display()
                ));
            }

            let destination_path = temp_root.join(&relative_path);
            if entry.is_dir() {
                fs::create_dir_all(&destination_path).map_err(|error| {
                    format!("Failed to create extracted skill directory: {error}")
                })?;
                continue;
            }

            file_count += 1;
            if file_count > LOCAL_SKILL_MAX_FILE_COUNT {
                return Err("Skill package zip includes too many files.".into());
            }
            if entry.size() > LOCAL_SKILL_MAX_FILE_BYTES {
                return Err(format!(
                    "Skill package zip file is too large: {}",
                    relative_path.display()
                ));
            }
            total_bytes += entry.size();
            if total_bytes > LOCAL_SKILL_MAX_TOTAL_BYTES {
                return Err("Skill package zip is too large.".into());
            }

            if let Some(parent) = destination_path.parent() {
                fs::create_dir_all(parent).map_err(|error| {
                    format!("Failed to create extracted skill directory: {error}")
                })?;
            }
            let mut output = fs::File::create(&destination_path)
                .map_err(|error| format!("Failed to create extracted skill file: {error}"))?;
            io::copy(&mut entry, &mut output)
                .map_err(|error| format!("Failed to extract skill file: {error}"))?;
        }

        let source_dir = locate_manifest_root(&temp_root)?;
        validate_skill_tree(&source_dir)?;
        Ok(source_dir)
    })();

    match extraction_result {
        Ok(source_dir) => Ok(PreparedSkillImportSource {
            source_dir,
            cleanup_root: Some(temp_root),
            atomic_move_ready: true,
        }),
        Err(error) => {
            let _ = fs::remove_dir_all(&temp_root);
            Err(error)
        }
    }
}

fn locate_manifest_root(root: &Path) -> Result<PathBuf, String> {
    if root.join("manifest.json").exists() {
        return Ok(root.to_path_buf());
    }

    let manifest_dirs = collect_manifest_dirs(root)?;
    if manifest_dirs.len() != 1 {
        return Err("Skill package zip must contain exactly one manifest.json root.".into());
    }

    Ok(manifest_dirs[0].clone())
}

fn collect_manifest_dirs(root: &Path) -> Result<Vec<PathBuf>, String> {
    let mut directories = Vec::new();
    for entry in fs::read_dir(root)
        .map_err(|error| format!("Failed to scan extracted skill package: {error}"))?
    {
        let entry = entry
            .map_err(|error| format!("Failed to read extracted skill package entry: {error}"))?;
        let path = entry.path();
        let metadata = fs::symlink_metadata(&path)
            .map_err(|error| format!("Failed to inspect extracted skill package entry: {error}"))?;
        if metadata.is_dir() {
            if path.join("manifest.json").exists() {
                directories.push(path.clone());
            }
            directories.extend(collect_manifest_dirs(&path)?);
            continue;
        }
        if path
            .file_name()
            .and_then(|value| value.to_str())
            .map(|value| value.eq_ignore_ascii_case("manifest.json"))
            .unwrap_or(false)
        {
            if let Some(parent) = path.parent() {
                directories.push(parent.to_path_buf());
            }
        }
    }
    directories.sort();
    directories.dedup();
    Ok(directories)
}
