use std::collections::{HashMap, HashSet};
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::{path::BaseDirectory, AppHandle, Manager};
use zip::ZipArchive;

use super::builtins::builtin_shape_library_packs;
use super::capability::{
    AiTool, CreateSkillPackageOptions, InstallSkillPackageOptions,
    SetSkillPackageEnabledOptions, SkillGuidance, SkillPackageCompatibility,
    SkillPackageConfig, SkillPackageDescriptor, SkillPackageKind, SkillPackageOutput,
    SkillPackageResourceIndex, SkillPackageSource, SkillTriggerRule,
    UninstallSkillPackageOptions, WorkspaceCapabilityTrustStatus,
};

const LOCAL_SKILL_ALLOWED_EXTENSIONS: &[&str] = &[
    "md", "json", "txt", "png", "jpg", "jpeg", "svg", "xml", "yaml", "yml", "pdf", "csv",
    "toml", "mmd", "drawio", "mindmap", "py", "js", "mjs", "cjs", "ts", "tsx", "sh", "bash",
];
const LOCAL_SKILL_ALLOWED_BASENAMES: &[&str] = &["LICENSE", "NOTICE"];
const LOCAL_SKILL_MAX_TOTAL_BYTES: u64 = 2 * 1024 * 1024;
const LOCAL_SKILL_MAX_FILE_BYTES: u64 = 512 * 1024;
const LOCAL_SKILL_MAX_FILE_COUNT: u64 = 256;
const SKILL_ENTRY_FILE: &str = "SKILL.md";
const SKILL_CONFIG_FILE: &str = "skill.json";
const SKILL_PACKAGE_FORMAT: &str = "agent-skill-v1";
const SKILL_REGISTRY_STATE_FILE: &str = ".registry-state.json";
const FLOWDESK_DIR_NAME: &str = ".flowdesk";
const FLOWDESK_RULES_FILE: &str = "rules.md";
const FLOWDESK_SKILLS_DIR: &str = "skills";
const WORKSPACE_TRUST_STATE_FILE: &str = "workspace-capability-trust.json";

#[derive(Clone, Copy)]
enum SkillPackageLoadMode {
    Discovery,
    Activation,
}

#[derive(Default)]
struct PreparedSkillImportSource {
    source_dir: PathBuf,
    cleanup_root: Option<PathBuf>,
    atomic_move_ready: bool,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct SkillDocumentFrontmatter {
    name: String,
    description: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    license: Option<String>,
    #[serde(default, skip_serializing_if = "SkillDocumentMetadata::is_empty")]
    metadata: SkillDocumentMetadata,
}

#[derive(Debug, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct SkillDocumentMetadata {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    version: Option<String>,
}

impl SkillDocumentMetadata {
    fn is_empty(&self) -> bool {
        self.version
            .as_ref()
            .map(|value| value.trim().is_empty())
            .unwrap_or(true)
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SkillPackageDiscoveryConfig {
    schema_version: u32,
    tool: AiTool,
    #[serde(default)]
    kind: Option<SkillPackageKind>,
    #[serde(default)]
    triggers: SkillTriggerRule,
}

#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SkillRegistryState {
    #[serde(default)]
    enabled_by_package_key: HashMap<String, bool>,
}

#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct WorkspaceTrustRegistryState {
    #[serde(default)]
    trusted_workspace_roots: HashSet<String>,
}

#[derive(Clone)]
struct ResolvedWorkspaceContext {
    canonical_root: PathBuf,
    canonical_root_text: String,
    trusted: bool,
}

fn derive_skill_summary(description: &str, body: &str) -> Option<String> {
    let normalized_body = body.replace("\r\n", "\n");
    let paragraphs = normalized_body
        .split("\n\n")
        .map(str::trim)
        .filter(|paragraph| !paragraph.is_empty());

    for paragraph in paragraphs {
        let normalized = paragraph
            .lines()
            .map(|line| line.trim())
            .filter(|line| !line.is_empty())
            .map(strip_markdown_prefixes)
            .filter(|line| !line.is_empty())
            .collect::<Vec<_>>()
            .join(" ");
        if !normalized.is_empty() {
            let summary = truncate_for_summary(&normalized, 220);
            if !summary.is_empty() {
                return Some(summary);
            }
        }
    }

    let fallback = description.trim();
    if fallback.is_empty() {
        None
    } else {
        Some(truncate_for_summary(fallback, 220))
    }
}

fn strip_markdown_prefixes(line: &str) -> String {
    line.trim_start_matches(|character: char| matches!(character, '#' | '-' | '*' | '>' | ' '))
        .trim()
        .to_string()
}

fn truncate_for_summary(value: &str, max_chars: usize) -> String {
    let mut truncated = value.chars().take(max_chars).collect::<String>();
    if value.chars().count() > max_chars {
        truncated.push_str("...");
    }
    truncated
}

fn build_skill_compatibility(config: &SkillPackageConfig) -> SkillPackageCompatibility {
    SkillPackageCompatibility {
        supports_discovery_summary: true,
        supports_activation_body: true,
        supported_modes: config.triggers.mode.clone(),
        supported_input_sources: config.triggers.input_sources.clone(),
    }
}

fn build_skill_resource_index_from_path(root: &Path) -> Result<SkillPackageResourceIndex, String> {
    let mut index = SkillPackageResourceIndex::default();
    collect_resource_paths_from_fs(root, &root.join("references"), &mut index.references)?;
    collect_resource_paths_from_fs(root, &root.join("examples"), &mut index.examples)?;
    collect_resource_paths_from_fs(root, &root.join("assets"), &mut index.assets)?;
    collect_resource_paths_from_fs(root, &root.join("scripts"), &mut index.scripts)?;
    Ok(index)
}

fn collect_resource_paths_from_fs(
    root: &Path,
    current: &Path,
    output: &mut Vec<String>,
) -> Result<(), String> {
    if !current.exists() {
        return Ok(());
    }

    for entry in fs::read_dir(current)
        .map_err(|error| format!("Failed to scan skill package resources: {error}"))?
    {
        let entry = entry
            .map_err(|error| format!("Failed to read skill package resource entry: {error}"))?;
        let path = entry.path();
        let metadata = fs::symlink_metadata(&path)
            .map_err(|error| format!("Failed to inspect skill package resource entry: {error}"))?;
        if metadata.file_type().is_symlink() {
            return Err("Skill package resources cannot include symlinks.".into());
        }
        if metadata.is_dir() {
            collect_resource_paths_from_fs(root, &path, output)?;
            continue;
        }

        let relative = path
            .strip_prefix(root)
            .map_err(|error| format!("Failed to normalize skill package resource path: {error}"))?;
        output.push(relative.to_string_lossy().replace('\\', "/"));
    }

    output.sort();
    output.dedup();
    Ok(())
}

fn source_precedence(source: &SkillPackageSource) -> u8 {
    match source {
        SkillPackageSource::Project => 3,
        SkillPackageSource::Local => 2,
        SkillPackageSource::Builtin => 1,
    }
}

fn build_package_key(
    source: &SkillPackageSource,
    tool: &AiTool,
    package_id: &str,
    workspace_root: Option<&str>,
) -> String {
    match source {
        SkillPackageSource::Project => format!(
            "project::{}::{}::{}",
            workspace_root.unwrap_or_default(),
            tool.as_str(),
            package_id
        ),
        SkillPackageSource::Local => format!("local::{}::{}", tool.as_str(), package_id),
        SkillPackageSource::Builtin => format!("builtin::{}::{}", tool.as_str(), package_id),
    }
}

fn is_runtime_shadow_candidate(descriptor: &SkillPackageDescriptor) -> bool {
    if !descriptor.enabled || descriptor.load_error.is_some() {
        return false;
    }

    match descriptor.source {
        SkillPackageSource::Project => descriptor.trusted && !descriptor.trust_required,
        SkillPackageSource::Local | SkillPackageSource::Builtin => true,
    }
}

fn is_runtime_selectable(descriptor: &SkillPackageDescriptor) -> bool {
    is_runtime_shadow_candidate(descriptor) && descriptor.shadowed_by.is_none()
}

fn annotate_shadowing(descriptors: &mut [SkillPackageDescriptor]) {
    for descriptor in descriptors.iter_mut() {
        descriptor.shadowed_by = None;
    }

    let mut winners: HashMap<(String, String), usize> = HashMap::new();

    for index in 0..descriptors.len() {
        if !is_runtime_shadow_candidate(&descriptors[index]) {
            continue;
        }

        let key = (
            descriptors[index].config.tool.as_str().to_string(),
            descriptors[index].id.clone(),
        );

        let Some(existing_index) = winners.get(&key).copied() else {
            winners.insert(key, index);
            continue;
        };

        let current_precedence = source_precedence(&descriptors[index].source);
        let existing_precedence = source_precedence(&descriptors[existing_index].source);
        if current_precedence > existing_precedence {
            let winner_key = descriptors[index].package_key.clone();
            descriptors[existing_index].shadowed_by = Some(winner_key);
            winners.insert(key, index);
        } else {
            let winner_key = descriptors[existing_index].package_key.clone();
            descriptors[index].shadowed_by = Some(winner_key);
        }
    }
}

fn sort_skill_package_catalog(descriptors: &mut [SkillPackageDescriptor]) {
    descriptors.sort_by(|left, right| {
        left.config
            .tool
            .as_str()
            .cmp(right.config.tool.as_str())
            .then(left.id.cmp(&right.id))
            .then(
                source_precedence(&right.source).cmp(&source_precedence(&left.source)),
            )
            .then(left.name.cmp(&right.name))
    });
}

fn workspace_trust_registry_path(app: &AppHandle) -> Result<PathBuf, String> {
    let app_config_dir = app
        .path()
        .app_config_dir()
        .map_err(|error| format!("Failed to resolve app config directory: {error}"))?;
    fs::create_dir_all(&app_config_dir)
        .map_err(|error| format!("Failed to create app config directory: {error}"))?;
    Ok(app_config_dir.join(WORKSPACE_TRUST_STATE_FILE))
}

fn read_workspace_trust_registry_state(app: &AppHandle) -> Result<WorkspaceTrustRegistryState, String> {
    let path = workspace_trust_registry_path(app)?;
    if !path.exists() {
        return Ok(WorkspaceTrustRegistryState::default());
    }

    let text = fs::read_to_string(&path)
        .map_err(|error| format!("Failed to read workspace capability trust state: {error}"))?;
    serde_json::from_str::<WorkspaceTrustRegistryState>(&text)
        .map_err(|error| format!("Failed to parse workspace capability trust state: {error}"))
}

fn write_workspace_trust_registry_state(
    app: &AppHandle,
    state: &WorkspaceTrustRegistryState,
) -> Result<(), String> {
    let path = workspace_trust_registry_path(app)?;
    let serialized = serde_json::to_string_pretty(state)
        .map_err(|error| format!("Failed to serialize workspace capability trust state: {error}"))?;
    fs::write(path, serialized)
        .map_err(|error| format!("Failed to write workspace capability trust state: {error}"))
}

fn canonicalize_workspace_root(workspace_root: &str) -> Result<PathBuf, String> {
    let trimmed = workspace_root.trim();
    if trimmed.is_empty() {
        return Err("Workspace root cannot be empty.".into());
    }

    fs::canonicalize(trimmed)
        .map_err(|error| format!("Failed to canonicalize workspace root: {error}"))
}

fn resolve_workspace_context(
    app: &AppHandle,
    workspace_root: Option<&str>,
) -> Result<Option<ResolvedWorkspaceContext>, String> {
    let Some(workspace_root) = workspace_root.map(str::trim).filter(|value| !value.is_empty()) else {
        return Ok(None);
    };

    let canonical_root = canonicalize_workspace_root(workspace_root)?;
    let canonical_root_text = canonical_root.to_string_lossy().to_string();
    let trusted = read_workspace_trust_registry_state(app)?
        .trusted_workspace_roots
        .contains(&canonical_root_text);

    Ok(Some(ResolvedWorkspaceContext {
        canonical_root,
        canonical_root_text,
        trusted,
    }))
}

fn flowdesk_root_for_workspace(context: &ResolvedWorkspaceContext) -> PathBuf {
    context.canonical_root.join(FLOWDESK_DIR_NAME)
}

fn flowdesk_rules_path_for_workspace(context: &ResolvedWorkspaceContext) -> PathBuf {
    flowdesk_root_for_workspace(context).join(FLOWDESK_RULES_FILE)
}

fn flowdesk_skills_root_for_workspace(context: &ResolvedWorkspaceContext) -> PathBuf {
    flowdesk_root_for_workspace(context).join(FLOWDESK_SKILLS_DIR)
}

fn build_workspace_capability_trust_status_from_context(
    context: &ResolvedWorkspaceContext,
) -> Result<WorkspaceCapabilityTrustStatus, String> {
    let rules_path = flowdesk_rules_path_for_workspace(context);
    let skills_root = flowdesk_skills_root_for_workspace(context);
    let has_workspace_rules = rules_path.is_file();
    let project_skill_count = if skills_root.is_dir() {
        fs::read_dir(&skills_root)
            .map_err(|error| format!("Failed to read workspace skill directory: {error}"))?
            .filter_map(Result::ok)
            .filter(|entry| entry.file_type().map(|kind| kind.is_dir()).unwrap_or(false))
            .flat_map(|tool_entry| {
                fs::read_dir(tool_entry.path())
                    .ok()
                    .into_iter()
                    .flatten()
                    .filter_map(Result::ok)
                    .filter(|entry| entry.file_type().map(|kind| kind.is_dir()).unwrap_or(false))
                    .collect::<Vec<_>>()
            })
            .count()
    } else {
        0
    };
    let flowdesk_discovered = has_workspace_rules || project_skill_count > 0;

    Ok(WorkspaceCapabilityTrustStatus {
        workspace_root: context.canonical_root_text.clone(),
        trusted: context.trusted,
        trust_required: flowdesk_discovered && !context.trusted,
        flowdesk_discovered,
        has_workspace_rules,
        project_skill_count,
    })
}

pub fn get_workspace_capability_trust(
    app: &AppHandle,
    workspace_root: &str,
) -> Result<WorkspaceCapabilityTrustStatus, String> {
    let context = resolve_workspace_context(app, Some(workspace_root))?
        .ok_or_else(|| "Workspace root is required.".to_string())?;
    build_workspace_capability_trust_status_from_context(&context)
}

pub fn set_workspace_capability_trust(
    app: &AppHandle,
    workspace_root: &str,
    trusted: bool,
) -> Result<WorkspaceCapabilityTrustStatus, String> {
    let context = resolve_workspace_context(app, Some(workspace_root))?
        .ok_or_else(|| "Workspace root is required.".to_string())?;
    let mut state = read_workspace_trust_registry_state(app)?;
    if trusted {
        state
            .trusted_workspace_roots
            .insert(context.canonical_root_text.clone());
    } else {
        state
            .trusted_workspace_roots
            .remove(context.canonical_root_text.as_str());
    }
    write_workspace_trust_registry_state(app, &state)?;

    let refreshed_context = ResolvedWorkspaceContext {
        trusted,
        ..context
    };
    build_workspace_capability_trust_status_from_context(&refreshed_context)
}

pub fn load_trusted_workspace_rules(
    app: &AppHandle,
    workspace_root: Option<&str>,
) -> Result<Option<String>, String> {
    let Some(context) = resolve_workspace_context(app, workspace_root)? else {
        return Ok(None);
    };
    if !context.trusted {
        return Ok(None);
    }

    let path = flowdesk_rules_path_for_workspace(&context);
    if !path.is_file() {
        return Ok(None);
    }

    let body = fs::read_to_string(&path)
        .map_err(|error| format!("Failed to read workspace rules.md: {error}"))?;
    let trimmed = body.trim().to_string();
    if trimmed.is_empty() {
        return Ok(None);
    }

    Ok(Some(trimmed))
}

fn load_skill_package_catalog(
    app: &AppHandle,
    tool_filter: Option<&AiTool>,
    workspace_root: Option<&str>,
    load_mode: SkillPackageLoadMode,
) -> Result<Vec<SkillPackageDescriptor>, String> {
    let mut descriptors = load_builtin_skill_packages(app, tool_filter, load_mode)?;
    descriptors.extend(load_local_skill_packages(app, tool_filter, load_mode)?);

    if let Some(context) = resolve_workspace_context(app, workspace_root)? {
        descriptors.extend(load_project_skill_packages(
            &context,
            tool_filter,
            load_mode,
        )?);
    }

    annotate_shadowing(&mut descriptors);
    sort_skill_package_catalog(&mut descriptors);
    Ok(descriptors)
}

fn load_runtime_skill_packages(
    app: &AppHandle,
    tool_filter: Option<&AiTool>,
    workspace_root: Option<&str>,
    load_mode: SkillPackageLoadMode,
) -> Result<Vec<SkillPackageDescriptor>, String> {
    Ok(
        load_skill_package_catalog(app, tool_filter, workspace_root, load_mode)?
            .into_iter()
            .filter(is_runtime_selectable)
            .collect(),
    )
}

pub fn list_skill_packages(
    app: &AppHandle,
    tool_filter: Option<&AiTool>,
    workspace_root: Option<&str>,
) -> Result<Vec<SkillPackageDescriptor>, String> {
    load_skill_package_catalog(
        app,
        tool_filter,
        workspace_root,
        SkillPackageLoadMode::Discovery,
    )
}

pub fn activate_skill_packages(
    app: &AppHandle,
    tool: &AiTool,
    package_ids: &[String],
    workspace_root: Option<&str>,
) -> Result<Vec<SkillPackageDescriptor>, String> {
    if package_ids.is_empty() {
        return Ok(Vec::new());
    }

    let descriptors = load_runtime_skill_packages(
        app,
        Some(tool),
        workspace_root,
        SkillPackageLoadMode::Activation,
    )?;

    let mut by_id = descriptors
        .into_iter()
        .map(|descriptor| (descriptor.id.clone(), descriptor))
        .collect::<HashMap<_, _>>();
    let mut ordered = Vec::new();
    let mut seen = HashSet::new();

    for package_id in package_ids {
        let trimmed = package_id.trim();
        if trimmed.is_empty() || !seen.insert(trimmed.to_string()) {
            continue;
        }
        if let Some(descriptor) = by_id.remove(trimmed) {
            ordered.push(descriptor);
        }
    }

    Ok(ordered)
}

pub fn install_skill_package(
    app: &AppHandle,
    options: &InstallSkillPackageOptions,
) -> Result<SkillPackageDescriptor, String> {
    let prepared = resolve_import_source(app, &options.package_path)?;
    let descriptor = load_local_skill_package_from_path(
        &prepared.source_dir,
        SkillPackageSource::Local,
        true,
        false,
        SkillPackageLoadMode::Activation,
        None,
        true,
        false,
    )?;
    ensure_package_id_is_available(app, &descriptor.config.tool, &descriptor.id)?;
    validate_library_refs(&descriptor.config)?;
    validate_skill_package_tree(&prepared.source_dir)?;

    let destination_dir = skill_package_registry_root(app)?
        .join(descriptor.config.tool.as_str())
        .join(&descriptor.id);
    if let Some(parent) = destination_dir.parent() {
        fs::create_dir_all(parent)
            .map_err(|error| format!("Failed to create skill package registry directory: {error}"))?;
    }

    let install_result = if prepared.atomic_move_ready {
        move_skill_package_tree_atomically(&prepared.source_dir, &destination_dir)
    } else {
        copy_skill_package_tree(&prepared.source_dir, &destination_dir)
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

    set_enabled_state(app, &descriptor.config.tool, &descriptor.id, true)?;
    load_local_skill_package_from_path(
        &destination_dir,
        SkillPackageSource::Local,
        true,
        false,
        SkillPackageLoadMode::Activation,
        None,
        true,
        false,
    )
}

pub fn create_skill_package(
    app: &AppHandle,
    options: &CreateSkillPackageOptions,
) -> Result<SkillPackageDescriptor, String> {
    let id = normalize_created_skill_package_id(&options.id)?;
    let name = options.name.trim();
    let description = options.description.trim();
    let workflow = normalize_multiline_text(&options.workflow);
    if name.is_empty() {
        return Err("Skill package name cannot be empty.".into());
    }
    if description.is_empty() {
        return Err("Skill package description cannot be empty.".into());
    }
    if workflow.is_empty() {
        return Err("Skill package workflow cannot be empty.".into());
    }

    let keywords = normalize_string_list(&options.keywords);
    if keywords.is_empty() {
        return Err("Skill package must include at least one keyword.".into());
    }

    let config = SkillPackageConfig {
        schema_version: 1,
        tool: options.tool.clone(),
        kind: options.kind.clone(),
        triggers: SkillTriggerRule {
            keywords,
            intents: normalize_string_list(&options.intents),
            mode: normalize_string_list_with_default(&options.mode, &["new", "modify"]),
            input_sources: normalize_string_list_with_default(&options.input_sources, &["text"]),
            priority: if options.priority > 0 {
                options.priority
            } else {
                80
            },
        },
        guidance: SkillGuidance {
            generate: normalize_string_list(&options.generate_guidance),
            repair: normalize_string_list(&options.repair_guidance),
        },
        libraries: normalize_string_list(&options.libraries),
        rules: normalize_string_list(&options.rules),
        output: SkillPackageOutput {
            prefer_visible_labels: true,
            fallback_to_standard_shapes: true,
        },
        examples: normalize_string_list(&options.examples),
    };

    validate_skill_package_config(&id, &options.tool, &config)?;
    validate_library_refs(&config)?;
    ensure_package_id_is_available(app, &options.tool, &id)?;

    let frontmatter = SkillDocumentFrontmatter {
        name: name.to_string(),
        description: description.to_string(),
        license: normalize_optional_string(options.license.as_deref()),
        metadata: SkillDocumentMetadata {
            version: Some(
                normalize_optional_string(options.version.as_deref())
                    .unwrap_or_else(|| "1.0.0".to_string()),
            ),
        },
    };
    let markdown = render_created_skill_markdown(&frontmatter, &workflow)?;
    let config_text = serde_json::to_string_pretty(&config)
        .map_err(|error| format!("Failed to serialize skill package config: {error}"))?;

    let destination_dir = skill_package_registry_root(app)?
        .join(options.tool.as_str())
        .join(&id);
    if let Some(parent) = destination_dir.parent() {
        fs::create_dir_all(parent)
            .map_err(|error| format!("Failed to create skill package registry directory: {error}"))?;
    }
    fs::create_dir_all(&destination_dir)
        .map_err(|error| format!("Failed to create skill package directory: {error}"))?;

    let write_result = (|| -> Result<(), String> {
        fs::write(destination_dir.join(SKILL_ENTRY_FILE), markdown.as_bytes())
            .map_err(|error| format!("Failed to write {SKILL_ENTRY_FILE}: {error}"))?;
        fs::write(destination_dir.join(SKILL_CONFIG_FILE), config_text.as_bytes())
            .map_err(|error| format!("Failed to write {SKILL_CONFIG_FILE}: {error}"))?;
        Ok(())
    })();
    if let Err(error) = write_result {
        let _ = fs::remove_dir_all(&destination_dir);
        return Err(error);
    }

    if let Err(error) = validate_skill_package_tree(&destination_dir) {
        let _ = fs::remove_dir_all(&destination_dir);
        return Err(error);
    }
    if let Err(error) = set_enabled_state(app, &options.tool, &id, true) {
        let _ = fs::remove_dir_all(&destination_dir);
        return Err(error);
    }

    match load_local_skill_package_from_path(
        &destination_dir,
        SkillPackageSource::Local,
        true,
        false,
        SkillPackageLoadMode::Activation,
        None,
        true,
        false,
    ) {
        Ok(descriptor) => Ok(descriptor),
        Err(error) => {
            let _ = fs::remove_dir_all(&destination_dir);
            let _ = remove_enabled_state(app, &options.tool, &id);
            Err(error)
        }
    }
}

pub fn uninstall_skill_package(
    app: &AppHandle,
    options: &UninstallSkillPackageOptions,
) -> Result<bool, String> {
    let path = skill_package_registry_root(app)?
        .join(options.tool.as_str())
        .join(options.package_id.trim());
    if !path.exists() {
        return Ok(false);
    }

    fs::remove_dir_all(path).map_err(|error| format!("Failed to remove skill package: {error}"))?;
    remove_enabled_state(app, &options.tool, options.package_id.trim())?;
    Ok(true)
}

pub fn set_skill_package_enabled(
    app: &AppHandle,
    options: &SetSkillPackageEnabledOptions,
) -> Result<SkillPackageDescriptor, String> {
    let path = skill_package_registry_root(app)?
        .join(options.tool.as_str())
        .join(options.package_id.trim());
    if !path.exists() {
        return Err(format!(
            "Skill package \"{}\" does not exist for tool \"{}\".",
            options.package_id,
            options.tool.as_str()
        ));
    }

    set_enabled_state(app, &options.tool, options.package_id.trim(), options.enabled)?;
    load_local_skill_package_from_path(
        &path,
        SkillPackageSource::Local,
        options.enabled,
        false,
        SkillPackageLoadMode::Activation,
        None,
        true,
        false,
    )
}

fn builtin_skill_packages_root(app: &AppHandle) -> Result<PathBuf, String> {
    let mut candidates = Vec::new();

    if let Ok(resource_dir) = app.path().resource_dir() {
        candidates.push(resource_dir.join("skills"));
    }
    if let Ok(resolved) = app.path().resolve("skills", BaseDirectory::Resource) {
        if !candidates.iter().any(|candidate| candidate == &resolved) {
            candidates.push(resolved);
        }
    }

    let workspace_root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../skills");
    if !candidates.iter().any(|candidate| candidate == &workspace_root) {
        candidates.push(workspace_root);
    }

    let cwd_root = PathBuf::from("skills");
    if !candidates.iter().any(|candidate| candidate == &cwd_root) {
        candidates.push(cwd_root);
    }

    for candidate in &candidates {
        if candidate.is_dir() {
            return Ok(candidate.clone());
        }
    }

    Err(format!(
        "Builtin skill package resources are unavailable. Checked: {}",
        candidates
            .iter()
            .map(|path| path.display().to_string())
            .collect::<Vec<_>>()
            .join(", ")
    ))
}

fn load_builtin_skill_packages(
    app: &AppHandle,
    tool_filter: Option<&AiTool>,
    load_mode: SkillPackageLoadMode,
) -> Result<Vec<SkillPackageDescriptor>, String> {
    let mut descriptors = Vec::new();
    let root = builtin_skill_packages_root(app)?;
    for tool_entry in fs::read_dir(&root)
        .map_err(|error| format!("Failed to read builtin skill package root: {error}"))?
    {
        let tool_entry = tool_entry
            .map_err(|error| format!("Failed to read builtin skill package directory: {error}"))?;
        if !tool_entry
            .file_type()
            .map_err(|error| format!("Failed to inspect builtin skill package directory: {error}"))?
            .is_dir()
        {
            continue;
        }

        let tool_name = tool_entry
            .file_name()
            .to_str()
            .map(ToOwned::to_owned)
            .unwrap_or_default();
        let Some(tool) = parse_tool_name(&tool_name) else {
            continue;
        };
        if tool_filter.map(|filter| filter != &tool).unwrap_or(false) {
            continue;
        }

        for package_entry in fs::read_dir(tool_entry.path())
            .map_err(|error| format!("Failed to read builtin skill package tool directory: {error}"))?
        {
            let package_entry = package_entry
                .map_err(|error| format!("Failed to read builtin skill package entry: {error}"))?;
            if !package_entry
                .file_type()
                .map_err(|error| format!("Failed to inspect builtin skill package entry: {error}"))?
                .is_dir()
            {
                continue;
            }

            descriptors.push(load_builtin_skill_package_from_path(
                &package_entry.path(),
                load_mode,
            )?);
        }
    }
    Ok(descriptors)
}

fn load_builtin_skill_package_from_path(
    path: &Path,
    load_mode: SkillPackageLoadMode,
) -> Result<SkillPackageDescriptor, String> {
    let id = path
        .file_name()
        .and_then(|value| value.to_str())
        .ok_or_else(|| "Builtin skill package is missing a directory name.".to_string())?;
    let tool_name = path
        .parent()
        .and_then(|value| value.file_name())
        .and_then(|value| value.to_str())
        .ok_or_else(|| format!("Builtin skill package \"{id}\" is missing a tool directory."))?;
    let tool = parse_tool_name(tool_name)
        .ok_or_else(|| format!("Builtin skill package \"{id}\" uses unknown tool \"{tool_name}\"."))?;

    let markdown = fs::read_to_string(path.join(SKILL_ENTRY_FILE)).map_err(|error| {
        if error.kind() == io::ErrorKind::NotFound {
            format!("Builtin skill package \"{id}\" is missing {SKILL_ENTRY_FILE}.")
        } else {
            format!("Failed to read builtin skill package \"{id}\" {SKILL_ENTRY_FILE}: {error}")
        }
    })?;
    let config_text = fs::read_to_string(path.join(SKILL_CONFIG_FILE)).map_err(|error| {
        if error.kind() == io::ErrorKind::NotFound {
            format!("Builtin skill package \"{id}\" is missing {SKILL_CONFIG_FILE}.")
        } else {
            format!("Failed to read builtin skill package \"{id}\" {SKILL_CONFIG_FILE}: {error}")
        }
    })?;
    let resource_index = match load_mode {
        SkillPackageLoadMode::Discovery => None,
        SkillPackageLoadMode::Activation => Some(build_skill_resource_index_from_path(path)?),
    };

    load_skill_package_descriptor(
        id,
        &tool,
        &markdown,
        &config_text,
        resource_index,
        SkillPackageSource::Builtin,
        true,
        true,
        load_mode,
        None,
        true,
        false,
        None,
    )
}

fn load_local_skill_packages(
    app: &AppHandle,
    tool_filter: Option<&AiTool>,
    load_mode: SkillPackageLoadMode,
) -> Result<Vec<SkillPackageDescriptor>, String> {
    let root = skill_package_registry_root(app)?;
    if !root.exists() {
        return Ok(Vec::new());
    }

    let registry_state = read_registry_state(&root)?;
    let mut descriptors = Vec::new();

    for tool_entry in fs::read_dir(&root)
        .map_err(|error| format!("Failed to read skill package registry root: {error}"))?
    {
        let tool_entry = tool_entry
            .map_err(|error| format!("Failed to read skill package registry entry: {error}"))?;
        if !tool_entry
            .file_type()
            .map_err(|error| format!("Failed to inspect skill package registry entry: {error}"))?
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

        let tool_name = tool_entry
            .file_name()
            .to_str()
            .map(ToOwned::to_owned)
            .unwrap_or_default();
        let Some(tool) = parse_tool_name(&tool_name) else {
            continue;
        };
        if tool_filter.map(|filter| filter != &tool).unwrap_or(false) {
            continue;
        }

        for package_entry in fs::read_dir(tool_entry.path())
            .map_err(|error| format!("Failed to read skill package directory: {error}"))?
        {
            let package_entry = package_entry
                .map_err(|error| format!("Failed to read local skill package entry: {error}"))?;
            if !package_entry
                .file_type()
                .map_err(|error| format!("Failed to inspect local skill package entry: {error}"))?
                .is_dir()
            {
                continue;
            }

            let package_id = package_entry
                .file_name()
                .to_str()
                .map(ToOwned::to_owned)
                .unwrap_or_default();
            let enabled = registry_state
                .enabled_by_package_key
                .get(&skill_package_state_key(&tool, &package_id))
                .copied()
                .unwrap_or(true);
            match load_local_skill_package_from_path(
                &package_entry.path(),
                SkillPackageSource::Local,
                enabled,
                false,
                load_mode,
                None,
                true,
                false,
            ) {
                Ok(descriptor) => descriptors.push(descriptor),
                Err(error) => {
                    log::warn!(
                        "skill.package_registry.skip path={} error={}",
                        package_entry.path().display(),
                        error
                    );
                }
            }
        }
    }

    Ok(descriptors)
}

fn load_project_skill_packages(
    context: &ResolvedWorkspaceContext,
    tool_filter: Option<&AiTool>,
    load_mode: SkillPackageLoadMode,
) -> Result<Vec<SkillPackageDescriptor>, String> {
    let root = flowdesk_skills_root_for_workspace(context);
    if !root.exists() {
        return Ok(Vec::new());
    }

    let mut descriptors = Vec::new();

    for tool_entry in fs::read_dir(&root)
        .map_err(|error| format!("Failed to read workspace skill root: {error}"))?
    {
        let tool_entry = tool_entry
            .map_err(|error| format!("Failed to read workspace skill directory: {error}"))?;
        if !tool_entry
            .file_type()
            .map_err(|error| format!("Failed to inspect workspace skill directory: {error}"))?
            .is_dir()
        {
            continue;
        }

        let tool_name = tool_entry
            .file_name()
            .to_str()
            .map(ToOwned::to_owned)
            .unwrap_or_default();
        let Some(tool) = parse_tool_name(&tool_name) else {
            continue;
        };
        if tool_filter.map(|filter| filter != &tool).unwrap_or(false) {
            continue;
        }

        for package_entry in fs::read_dir(tool_entry.path())
            .map_err(|error| format!("Failed to read workspace skill package directory: {error}"))?
        {
            let package_entry = package_entry.map_err(|error| {
                format!("Failed to read workspace skill package entry: {error}")
            })?;
            if !package_entry
                .file_type()
                .map_err(|error| format!("Failed to inspect workspace skill package entry: {error}"))?
                .is_dir()
            {
                continue;
            }

            match load_local_skill_package_from_path(
                &package_entry.path(),
                SkillPackageSource::Project,
                true,
                true,
                load_mode,
                Some(context.canonical_root_text.as_str()),
                context.trusted,
                !context.trusted,
            ) {
                Ok(descriptor) => descriptors.push(descriptor),
                Err(error) => descriptors.push(build_invalid_project_skill_descriptor(
                    &package_entry.path(),
                    &tool,
                    context,
                    &error,
                )?),
            }
        }
    }

    Ok(descriptors)
}

fn load_local_skill_package_from_path(
    path: &Path,
    source: SkillPackageSource,
    enabled: bool,
    read_only: bool,
    load_mode: SkillPackageLoadMode,
    workspace_root: Option<&str>,
    trusted: bool,
    trust_required: bool,
) -> Result<SkillPackageDescriptor, String> {
    let id = path
        .file_name()
        .and_then(|value| value.to_str())
        .ok_or_else(|| "Skill package directory name is unavailable.".to_string())?;
    let tool_name = path
        .parent()
        .and_then(|value| value.file_name())
        .and_then(|value| value.to_str())
        .ok_or_else(|| format!("Skill package \"{id}\" is missing a tool directory."))?;
    let tool = parse_tool_name(tool_name)
        .ok_or_else(|| format!("Skill package \"{id}\" uses unknown tool \"{tool_name}\"."))?;
    let markdown = fs::read_to_string(path.join(SKILL_ENTRY_FILE))
        .map_err(|error| format!("Failed to read {SKILL_ENTRY_FILE} for \"{id}\": {error}"))?;
    let config_text = fs::read_to_string(path.join(SKILL_CONFIG_FILE))
        .map_err(|error| format!("Failed to read {SKILL_CONFIG_FILE} for \"{id}\": {error}"))?;
    let resource_index = match load_mode {
        SkillPackageLoadMode::Discovery => None,
        SkillPackageLoadMode::Activation => Some(build_skill_resource_index_from_path(path)?),
    };

    load_skill_package_descriptor(
        id,
        &tool,
        &markdown,
        &config_text,
        resource_index,
        source,
        enabled,
        read_only,
        load_mode,
        workspace_root,
        trusted,
        trust_required,
        None,
    )
}

fn load_skill_package_descriptor(
    id: &str,
    tool: &AiTool,
    markdown: &str,
    config_text: &str,
    resource_index: Option<SkillPackageResourceIndex>,
    source: SkillPackageSource,
    enabled: bool,
    read_only: bool,
    load_mode: SkillPackageLoadMode,
    workspace_root: Option<&str>,
    trusted: bool,
    trust_required: bool,
    load_error: Option<String>,
) -> Result<SkillPackageDescriptor, String> {
    let (frontmatter, body) = parse_skill_markdown(markdown)?;
    validate_skill_document(id, &frontmatter, &body)?;
    let summary = derive_skill_summary(frontmatter.description.as_str(), &body);

    let config = match load_mode {
        SkillPackageLoadMode::Discovery => {
            parse_skill_package_discovery_config(id, tool, config_text)?
        }
        SkillPackageLoadMode::Activation => {
            let config = serde_json::from_str::<SkillPackageConfig>(config_text).map_err(|error| {
                format!("Failed to parse {SKILL_CONFIG_FILE} for \"{id}\": {error}")
            })?;
            validate_skill_package_config(id, tool, &config)?;
            validate_library_refs(&config)?;
            config
        }
    };

    let compatibility = build_skill_compatibility(&config);

    Ok(SkillPackageDescriptor {
        package_key: build_package_key(&source, tool, id, workspace_root),
        id: id.to_string(),
        name: frontmatter.name,
        version: frontmatter
            .metadata
            .version
            .unwrap_or_else(|| "1.0.0".to_string()),
        description: frontmatter.description,
        license: frontmatter.license,
        enabled,
        config,
        summary,
        body: match load_mode {
            SkillPackageLoadMode::Discovery => None,
            SkillPackageLoadMode::Activation => Some(body.trim().to_string()),
        },
        resource_index,
        compatibility: Some(compatibility),
        allowed_tools: vec![tool.clone()],
        source,
        read_only,
        format: SKILL_PACKAGE_FORMAT.to_string(),
        entry_file: SKILL_ENTRY_FILE.to_string(),
        trusted,
        trust_required,
        shadowed_by: None,
        workspace_root: workspace_root.map(str::to_string),
        load_error,
    })
}

fn build_invalid_project_skill_descriptor(
    path: &Path,
    tool: &AiTool,
    context: &ResolvedWorkspaceContext,
    error: &str,
) -> Result<SkillPackageDescriptor, String> {
    let package_id = path
        .file_name()
        .and_then(|value| value.to_str())
        .ok_or_else(|| "Project skill package directory name is unavailable.".to_string())?;

    Ok(SkillPackageDescriptor {
        package_key: build_package_key(
            &SkillPackageSource::Project,
            tool,
            package_id,
            Some(context.canonical_root_text.as_str()),
        ),
        id: package_id.to_string(),
        name: package_id.to_string(),
        version: "0.0.0".to_string(),
        description: "Invalid project skill package".to_string(),
        license: None,
        enabled: true,
        config: SkillPackageConfig {
            schema_version: 1,
            tool: tool.clone(),
            kind: None,
            triggers: SkillTriggerRule::default(),
            guidance: Default::default(),
            libraries: Vec::new(),
            rules: Vec::new(),
            output: Default::default(),
            examples: Vec::new(),
        },
        summary: None,
        body: None,
        resource_index: None,
        compatibility: None,
        allowed_tools: vec![tool.clone()],
        source: SkillPackageSource::Project,
        read_only: true,
        format: SKILL_PACKAGE_FORMAT.to_string(),
        entry_file: SKILL_ENTRY_FILE.to_string(),
        trusted: context.trusted,
        trust_required: !context.trusted,
        shadowed_by: None,
        workspace_root: Some(context.canonical_root_text.clone()),
        load_error: Some(error.to_string()),
    })
}

fn skill_package_registry_root(app: &AppHandle) -> Result<PathBuf, String> {
    let app_config_dir = app
        .path()
        .app_config_dir()
        .map_err(|error| format!("Failed to resolve app config directory: {error}"))?;
    let root = app_config_dir.join("skill-packages");
    fs::create_dir_all(&root)
        .map_err(|error| format!("Failed to create skill package registry root: {error}"))?;
    Ok(root)
}

fn read_registry_state(root: &Path) -> Result<SkillRegistryState, String> {
    let path = root.join(SKILL_REGISTRY_STATE_FILE);
    if !path.exists() {
        return Ok(SkillRegistryState::default());
    }

    let text = fs::read_to_string(&path)
        .map_err(|error| format!("Failed to read skill registry state: {error}"))?;
    serde_json::from_str::<SkillRegistryState>(&text)
        .map_err(|error| format!("Failed to parse skill registry state: {error}"))
}

fn write_registry_state(root: &Path, state: &SkillRegistryState) -> Result<(), String> {
    let serialized = serde_json::to_string_pretty(state)
        .map_err(|error| format!("Failed to serialize skill registry state: {error}"))?;
    fs::write(root.join(SKILL_REGISTRY_STATE_FILE), serialized)
        .map_err(|error| format!("Failed to write skill registry state: {error}"))
}

fn set_enabled_state(
    app: &AppHandle,
    tool: &AiTool,
    package_id: &str,
    enabled: bool,
) -> Result<(), String> {
    let root = skill_package_registry_root(app)?;
    let mut state = read_registry_state(&root)?;
    state
        .enabled_by_package_key
        .insert(skill_package_state_key(tool, package_id), enabled);
    write_registry_state(&root, &state)
}

fn remove_enabled_state(app: &AppHandle, tool: &AiTool, package_id: &str) -> Result<(), String> {
    let root = skill_package_registry_root(app)?;
    let mut state = read_registry_state(&root)?;
    state
        .enabled_by_package_key
        .remove(&skill_package_state_key(tool, package_id));
    write_registry_state(&root, &state)
}

fn skill_package_state_key(tool: &AiTool, package_id: &str) -> String {
    format!("{}::{}", tool.as_str(), package_id)
}

fn normalize_optional_string(value: Option<&str>) -> Option<String> {
    value.and_then(|entry| {
        let trimmed = entry.trim();
        if trimmed.is_empty() {
            None
        } else {
            Some(trimmed.to_string())
        }
    })
}

fn normalize_multiline_text(value: &str) -> String {
    value.replace("\r\n", "\n").trim().to_string()
}

fn normalize_string_list(values: &[String]) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut normalized = Vec::new();

    for value in values {
        let trimmed = value.trim();
        if trimmed.is_empty() {
            continue;
        }
        let owned = trimmed.to_string();
        if seen.insert(owned.clone()) {
            normalized.push(owned);
        }
    }

    normalized
}

fn normalize_string_list_with_default(values: &[String], defaults: &[&str]) -> Vec<String> {
    let normalized = normalize_string_list(values);
    if normalized.is_empty() {
        defaults.iter().map(|value| (*value).to_string()).collect()
    } else {
        normalized
    }
}

fn normalize_created_skill_package_id(value: &str) -> Result<String, String> {
    let normalized = value.trim().to_ascii_lowercase();
    if normalized.is_empty() {
        return Err("Skill package id cannot be empty.".into());
    }
    if !normalized
        .chars()
        .all(|char| char.is_ascii_lowercase() || char.is_ascii_digit() || char == '-' || char == '_')
    {
        return Err(
            "Skill package id may only include lowercase letters, numbers, hyphen, and underscore."
                .into(),
        );
    }
    Ok(normalized)
}

fn render_created_skill_markdown(
    frontmatter: &SkillDocumentFrontmatter,
    workflow: &str,
) -> Result<String, String> {
    let frontmatter_text = serde_yaml::to_string(frontmatter)
        .map_err(|error| format!("Failed to serialize skill package frontmatter: {error}"))?;
    let normalized_frontmatter = frontmatter_text
        .strip_prefix("---\n")
        .unwrap_or(frontmatter_text.as_str())
        .trim();
    Ok(format!(
        "---\n{}\n---\n\n# {}\n\n## Use This Skill When\n\n- {}\n\n## Workflow\n\n{}\n",
        normalized_frontmatter,
        frontmatter.name.trim(),
        frontmatter.description.trim(),
        workflow.trim()
    ))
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
        validate_import_directory(candidate.as_path())?;
        return Ok(PreparedSkillImportSource {
            source_dir: candidate,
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

    if candidate
        .file_name()
        .and_then(|value| value.to_str())
        .map(|value| value.eq_ignore_ascii_case(SKILL_ENTRY_FILE))
        .unwrap_or(false)
    {
        let manifest_dir = candidate
            .parent()
            .map(Path::to_path_buf)
            .ok_or_else(|| "Skill package parent directory is unavailable.".to_string())?;
        validate_import_directory(&manifest_dir)?;
        return Ok(PreparedSkillImportSource {
            source_dir: manifest_dir,
            cleanup_root: None,
            atomic_move_ready: false,
        });
    }

    if candidate
        .file_name()
        .and_then(|value| value.to_str())
        .map(|value| value.eq_ignore_ascii_case("manifest.json"))
        .unwrap_or(false)
    {
        return Err(
            "Legacy manifest.json skill packages are no longer supported. Migrate to SKILL.md + skill.json."
                .into(),
        );
    }

    Err("Import a skill package directory, zip archive, or SKILL.md entry file.".into())
}

fn validate_import_directory(path: &Path) -> Result<(), String> {
    if !path.join(SKILL_ENTRY_FILE).exists() {
        if path.join("manifest.json").exists() {
            return Err(
                "Legacy manifest.json skill packages are no longer supported. Migrate to SKILL.md + skill.json."
                    .into(),
            );
        }
        return Err(format!("Skill package must include {SKILL_ENTRY_FILE} at its root."));
    }
    if !path.join(SKILL_CONFIG_FILE).exists() {
        return Err(format!(
            "Skill package must include {SKILL_CONFIG_FILE} at its root."
        ));
    }
    Ok(())
}

fn parse_skill_markdown(markdown: &str) -> Result<(SkillDocumentFrontmatter, String), String> {
    let normalized = markdown.replace("\r\n", "\n");
    let Some(remainder) = normalized.strip_prefix("---\n") else {
        return Err("SKILL.md must start with YAML frontmatter.".into());
    };
    let Some(split_index) = remainder.find("\n---\n") else {
        return Err("SKILL.md frontmatter must end with a closing --- delimiter.".into());
    };
    let frontmatter_text = &remainder[..split_index];
    let body = &remainder[split_index + 5..];
    let frontmatter = serde_yaml::from_str::<SkillDocumentFrontmatter>(frontmatter_text)
        .map_err(|error| format!("Failed to parse SKILL.md frontmatter: {error}"))?;
    Ok((frontmatter, body.to_string()))
}

fn validate_skill_document(
    package_id: &str,
    frontmatter: &SkillDocumentFrontmatter,
    body: &str,
) -> Result<(), String> {
    if frontmatter.name.trim().is_empty() {
        return Err(format!("Skill package \"{package_id}\" name cannot be empty."));
    }
    if frontmatter.description.trim().is_empty() {
        return Err(format!(
            "Skill package \"{package_id}\" description cannot be empty."
        ));
    }
    if body.trim().is_empty() {
        return Err(format!(
            "Skill package \"{package_id}\" SKILL.md must include Markdown body content."
        ));
    }
    Ok(())
}

fn validate_skill_package_config(
    package_id: &str,
    expected_tool: &AiTool,
    config: &SkillPackageConfig,
) -> Result<(), String> {
    if config.schema_version != 1 {
        return Err(format!(
            "Skill package \"{package_id}\" uses unsupported schemaVersion {}.",
            config.schema_version
        ));
    }
    if &config.tool != expected_tool {
        return Err(format!(
            "Skill package \"{package_id}\" declares tool \"{}\" but is stored under \"{}\".",
            config.tool.as_str(),
            expected_tool.as_str()
        ));
    }
    if config.tool == AiTool::Drawio && config.libraries.is_empty() {
        return Err(format!(
            "Draw.io skill package \"{package_id}\" must reference at least one library."
        ));
    }
    Ok(())
}

fn parse_skill_package_discovery_config(
    package_id: &str,
    expected_tool: &AiTool,
    config_text: &str,
) -> Result<SkillPackageConfig, String> {
    let config =
        serde_json::from_str::<SkillPackageDiscoveryConfig>(config_text).map_err(|error| {
            format!("Failed to parse {SKILL_CONFIG_FILE} for \"{package_id}\": {error}")
        })?;
    validate_skill_package_discovery_config(package_id, expected_tool, &config)?;

    Ok(SkillPackageConfig {
        schema_version: config.schema_version,
        tool: config.tool,
        kind: config.kind,
        triggers: config.triggers,
        guidance: Default::default(),
        libraries: Vec::new(),
        rules: Vec::new(),
        output: Default::default(),
        examples: Vec::new(),
    })
}

fn validate_skill_package_discovery_config(
    package_id: &str,
    expected_tool: &AiTool,
    config: &SkillPackageDiscoveryConfig,
) -> Result<(), String> {
    if config.schema_version != 1 {
        return Err(format!(
            "Skill package \"{package_id}\" uses unsupported schemaVersion {}.",
            config.schema_version
        ));
    }
    if &config.tool != expected_tool {
        return Err(format!(
            "Skill package \"{package_id}\" declares tool \"{}\" but is stored under \"{}\".",
            config.tool.as_str(),
            expected_tool.as_str()
        ));
    }
    Ok(())
}

fn validate_library_refs(config: &SkillPackageConfig) -> Result<(), String> {
    let available = builtin_shape_library_packs()?
        .iter()
        .map(|pack| pack.id.as_str())
        .collect::<HashSet<_>>();

    for library in &config.libraries {
        if !available.contains(library.as_str()) {
            return Err(format!(
                "Skill package for tool \"{}\" references unknown library \"{}\".",
                config.tool.as_str(),
                library
            ));
        }
    }
    Ok(())
}

fn ensure_package_id_is_available(
    app: &AppHandle,
    tool: &AiTool,
    package_id: &str,
) -> Result<(), String> {
    let destination_dir = skill_package_registry_root(app)?
        .join(tool.as_str())
        .join(package_id);
    if destination_dir.exists() {
        return Err(format!(
            "Skill package \"{}\" already exists for tool \"{}\".",
            package_id,
            tool.as_str()
        ));
    }

    Ok(())
}

fn validate_skill_package_tree(root: &Path) -> Result<(), String> {
    let mut total_bytes = 0_u64;
    let mut file_count = 0_u64;
    validate_skill_package_tree_recursive(root, root, &mut total_bytes, &mut file_count)
}

fn validate_skill_package_tree_recursive(
    root: &Path,
    current: &Path,
    total_bytes: &mut u64,
    file_count: &mut u64,
) -> Result<(), String> {
    for entry in fs::read_dir(current)
        .map_err(|error| format!("Failed to scan skill package: {error}"))?
    {
        let entry = entry
            .map_err(|error| format!("Failed to read skill package entry: {error}"))?;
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
            validate_skill_package_tree_recursive(root, &path, total_bytes, file_count)?;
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

        if !is_allowed_skill_package_file(relative) {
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

fn is_allowed_skill_package_file(relative: &Path) -> bool {
    let basename = relative
        .file_name()
        .and_then(|value| value.to_str())
        .unwrap_or_default();
    if LOCAL_SKILL_ALLOWED_BASENAMES
        .iter()
        .any(|allowed| allowed.eq_ignore_ascii_case(basename))
    {
        return true;
    }

    let extension = relative
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or_default();
    LOCAL_SKILL_ALLOWED_EXTENSIONS
        .iter()
        .any(|allowed| allowed.eq_ignore_ascii_case(extension))
}

fn move_skill_package_tree_atomically(source: &Path, destination: &Path) -> Result<(), String> {
    fs::rename(source, destination)
        .map_err(|error| format!("Failed to install skill package atomically: {error}"))
}

fn copy_skill_package_tree(source: &Path, destination: &Path) -> Result<(), String> {
    fs::create_dir_all(destination)
        .map_err(|error| format!("Failed to create destination skill package directory: {error}"))?;
    for entry in fs::read_dir(source)
        .map_err(|error| format!("Failed to copy skill package: {error}"))?
    {
        let entry = entry
            .map_err(|error| format!("Failed to read skill package entry: {error}"))?;
        let source_path = entry.path();
        let destination_path = destination.join(entry.file_name());
        let metadata = fs::symlink_metadata(&source_path)
            .map_err(|error| format!("Failed to inspect source skill package file: {error}"))?;
        if metadata.file_type().is_symlink() {
            return Err("Skill package cannot include symlinks.".into());
        }

        if metadata.is_dir() {
            copy_skill_package_tree(&source_path, &destination_path)?;
        } else {
            fs::copy(&source_path, &destination_path)
                .map_err(|error| format!("Failed to copy skill package file: {error}"))?;
        }
    }
    Ok(())
}

fn extract_zip_skill_package(
    app: &AppHandle,
    archive_path: &Path,
) -> Result<PreparedSkillImportSource, String> {
    let import_root = skill_package_registry_root(app)?.join(".imports");
    fs::create_dir_all(&import_root)
        .map_err(|error| format!("Failed to create skill package import workspace: {error}"))?;
    let timestamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|error| format!("Failed to resolve current time: {error}"))?
        .as_millis();
    let temp_root = import_root.join(format!("skill-package-import-{timestamp}"));
    fs::create_dir_all(&temp_root)
        .map_err(|error| format!("Failed to create skill package import temp directory: {error}"))?;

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
                return Err(
                    "Skill package zip contains an invalid path traversal entry.".into(),
                );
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
                fs::create_dir_all(&destination_path)
                    .map_err(|error| format!("Failed to create extracted skill directory: {error}"))?;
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
                    format!("Failed to create extracted skill package directory: {error}")
                })?;
            }
            let mut output = fs::File::create(&destination_path)
                .map_err(|error| format!("Failed to create extracted skill package file: {error}"))?;
            io::copy(&mut entry, &mut output)
                .map_err(|error| format!("Failed to extract skill package file: {error}"))?;
        }

        let source_dir = locate_skill_package_root(&temp_root)?;
        validate_import_directory(&source_dir)?;
        validate_skill_package_tree(&source_dir)?;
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

fn locate_skill_package_root(root: &Path) -> Result<PathBuf, String> {
    if root.join(SKILL_ENTRY_FILE).exists() {
        return Ok(root.to_path_buf());
    }

    let package_dirs = collect_skill_package_dirs(root)?;
    if package_dirs.len() != 1 {
        return Err(format!(
            "Skill package zip must contain exactly one {SKILL_ENTRY_FILE} root."
        ));
    }

    Ok(package_dirs[0].clone())
}

fn collect_skill_package_dirs(root: &Path) -> Result<Vec<PathBuf>, String> {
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
            if path.join(SKILL_ENTRY_FILE).exists() {
                directories.push(path.clone());
            }
            directories.extend(collect_skill_package_dirs(&path)?);
            continue;
        }
        if path
            .file_name()
            .and_then(|value| value.to_str())
            .map(|value| value.eq_ignore_ascii_case(SKILL_ENTRY_FILE))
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

fn parse_tool_name(value: &str) -> Option<AiTool> {
    match value.trim() {
        "mermaid" => Some(AiTool::Mermaid),
        "drawio" => Some(AiTool::Drawio),
        "mindmap" => Some(AiTool::Mindmap),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ai::capability::{SkillGuidance, SkillPackageOutput};
    use std::fs;
    use std::path::PathBuf;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_test_dir(label: &str) -> PathBuf {
        let suffix = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let path = std::env::temp_dir().join(format!(
            "flowdesk-skill-tests-{}-{}-{}",
            label,
            std::process::id(),
            suffix
        ));
        fs::create_dir_all(&path).unwrap();
        path
    }

    fn create_catalog_descriptor(
        id: &str,
        source: SkillPackageSource,
        trusted: bool,
        trust_required: bool,
    ) -> SkillPackageDescriptor {
        let workspace_root = matches!(&source, SkillPackageSource::Project)
            .then(|| "/workspace/demo".to_string());
        let read_only = !matches!(&source, SkillPackageSource::Local);

        SkillPackageDescriptor {
            package_key: build_package_key(
                &source,
                &AiTool::Drawio,
                id,
                workspace_root.as_deref(),
            ),
            id: id.into(),
            name: format!("{id} skill"),
            version: "1.0.0".into(),
            description: format!("{id} description"),
            license: None,
            enabled: true,
            config: SkillPackageConfig {
                schema_version: 1,
                tool: AiTool::Drawio,
                kind: Some(SkillPackageKind::Notation),
                triggers: SkillTriggerRule {
                    keywords: vec![id.into()],
                    intents: Vec::new(),
                    mode: vec!["new".into(), "modify".into()],
                    input_sources: Vec::new(),
                    priority: 50,
                },
                guidance: SkillGuidance::default(),
                libraries: vec!["flowchart".into()],
                rules: Vec::new(),
                output: SkillPackageOutput {
                    prefer_visible_labels: true,
                    fallback_to_standard_shapes: true,
                },
                examples: Vec::new(),
            },
            summary: Some(format!("{id} summary")),
            body: None,
            resource_index: None,
            compatibility: None,
            allowed_tools: vec![AiTool::Drawio],
            source,
            read_only,
            format: SKILL_PACKAGE_FORMAT.into(),
            entry_file: SKILL_ENTRY_FILE.into(),
            trusted,
            trust_required,
            shadowed_by: None,
            workspace_root,
            load_error: None,
        }
    }

    #[test]
    fn parse_skill_markdown_requires_frontmatter() {
        let error = parse_skill_markdown("# Missing frontmatter").unwrap_err();

        assert!(error.contains("YAML frontmatter"));
    }

    #[test]
    fn discovery_load_reads_only_minimal_runtime_fields() {
        let markdown = "---\nname: demo-skill\ndescription: Demo skill\nmetadata:\n  version: 1.0.0\n---\n# Demo\n";
        let config = r#"{
  "schemaVersion": 1,
  "tool": "drawio",
  "kind": "notation",
  "triggers": {
    "keywords": ["sequence diagram"],
    "intents": ["sequence"],
    "mode": ["new", "modify"],
    "inputSources": ["text"],
    "priority": 42
  },
  "libraries": ["flowchart"],
  "guidance": {
    "generate": ["full activation only"],
    "repair": ["full activation only"]
  },
  "rules": ["full activation only"],
  "output": {
    "preferVisibleLabels": true,
    "fallbackToStandardShapes": true
  },
  "examples": ["full activation only"]
}"#;

        let descriptor = load_skill_package_descriptor(
            "demo-skill",
            &AiTool::Drawio,
            markdown,
            config,
            None,
            SkillPackageSource::Builtin,
            true,
            true,
            SkillPackageLoadMode::Discovery,
            None,
            true,
            false,
            None,
        )
        .unwrap();

        assert_eq!(descriptor.name, "demo-skill");
        assert_eq!(descriptor.config.tool, AiTool::Drawio);
        assert_eq!(descriptor.config.kind, Some(SkillPackageKind::Notation));
        assert_eq!(descriptor.config.triggers.priority, 42);
        assert_eq!(
            descriptor.summary.as_deref(),
            Some("Demo")
        );
        assert!(descriptor.body.is_none());
        assert!(descriptor.resource_index.is_none());
        assert!(descriptor.config.libraries.is_empty());
        assert!(descriptor.config.guidance.generate.is_empty());
        assert!(descriptor.config.rules.is_empty());
        assert!(descriptor.config.examples.is_empty());
    }

    #[test]
    fn activation_load_rejects_drawio_package_without_libraries() {
        let markdown = "---\nname: invalid-drawio\ndescription: Invalid draw.io skill\n---\n# Invalid\n";
        let config = r#"{
  "schemaVersion": 1,
  "tool": "drawio",
  "kind": "notation",
  "triggers": {
    "keywords": ["sequence diagram"],
    "intents": ["sequence"],
    "mode": ["new", "modify"],
    "inputSources": ["text"],
    "priority": 42
  },
  "libraries": [],
  "guidance": {
    "generate": [],
    "repair": []
  },
  "rules": [],
  "output": {
    "preferVisibleLabels": true,
    "fallbackToStandardShapes": true
  },
  "examples": []
}"#;

        let error = load_skill_package_descriptor(
            "invalid-drawio",
            &AiTool::Drawio,
            markdown,
            config,
            None,
            SkillPackageSource::Builtin,
            true,
            true,
            SkillPackageLoadMode::Activation,
            None,
            true,
            false,
            None,
        )
        .unwrap_err();

        assert!(error.contains("must reference at least one library"));
    }

    #[test]
    fn activation_load_keeps_skill_body_and_resource_index() {
        let root = temp_test_dir("activation-body");
        fs::create_dir_all(root.join("examples")).unwrap();
        fs::create_dir_all(root.join("scripts")).unwrap();
        fs::write(
            root.join(SKILL_ENTRY_FILE),
            "---\nname: activation-skill\ndescription: Demo activation skill\n---\n## Workflow\nUse anchors.\n",
        )
        .unwrap();
        fs::write(
            root.join(SKILL_CONFIG_FILE),
            r#"{
  "schemaVersion": 1,
  "tool": "drawio",
  "kind": "notation",
  "triggers": {
    "keywords": ["anchors"],
    "intents": ["sequence"],
    "mode": ["new", "modify"],
    "inputSources": ["text"],
    "priority": 42
  },
  "libraries": ["flowchart"],
  "guidance": {
    "generate": [],
    "repair": []
  },
  "rules": [],
  "output": {
    "preferVisibleLabels": true,
    "fallbackToStandardShapes": true
  },
  "examples": []
}"#,
        )
        .unwrap();
        fs::write(root.join("examples").join("anchor.drawio"), "<mxfile/>").unwrap();
        fs::write(root.join("scripts").join("normalize.py"), "print('ok')").unwrap();

        let tool_root = temp_test_dir("activation-body-tool");
        let package_path = tool_root.join("drawio").join("activation-skill");
        fs::create_dir_all(package_path.parent().unwrap()).unwrap();
        copy_skill_package_tree(&root, &package_path).unwrap();

        let descriptor = load_local_skill_package_from_path(
            &package_path,
            SkillPackageSource::Local,
            true,
            false,
            SkillPackageLoadMode::Activation,
            None,
            true,
            false,
        )
        .unwrap();

        assert_eq!(
            descriptor.summary.as_deref(),
            Some("Workflow Use anchors.")
        );
        assert!(descriptor.body.as_deref().unwrap_or_default().contains("## Workflow"));
        let resource_index = descriptor.resource_index.as_ref().unwrap();
        assert_eq!(resource_index.examples, vec!["examples/anchor.drawio"]);
        assert_eq!(resource_index.scripts, vec!["scripts/normalize.py"]);

        let _ = fs::remove_dir_all(root);
        let _ = fs::remove_dir_all(tool_root);
    }

    #[test]
    fn import_directory_rejects_legacy_manifest_json() {
        let root = temp_test_dir("legacy-manifest");
        fs::write(root.join("manifest.json"), "{}").unwrap();

        let error = validate_import_directory(&root).unwrap_err();
        let _ = fs::remove_dir_all(root);

        assert!(error.contains("Legacy manifest.json"));
    }

    #[test]
    fn builtin_skill_packages_have_required_files_and_parse_cleanly() {
        let skills_root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../skills");

        for tool_entry in fs::read_dir(&skills_root).unwrap() {
            let tool_entry = tool_entry.unwrap();
            if !tool_entry.file_type().unwrap().is_dir() {
                continue;
            }
            for package_entry in fs::read_dir(tool_entry.path()).unwrap() {
                let package_entry = package_entry.unwrap();
                if !package_entry.file_type().unwrap().is_dir() {
                    continue;
                }

                let package_path = package_entry.path();
                assert!(package_path.join(SKILL_ENTRY_FILE).exists());
                assert!(package_path.join(SKILL_CONFIG_FILE).exists());
                assert!(package_path.join("LICENSE").exists());
                assert!(package_path.join("PROVENANCE.md").exists());

                validate_skill_package_tree(&package_path).unwrap();
                load_local_skill_package_from_path(
                    &package_path,
                    SkillPackageSource::Builtin,
                    true,
                    true,
                    SkillPackageLoadMode::Activation,
                    None,
                    true,
                    false,
                )
                .unwrap();
            }
        }
    }

    #[test]
    fn shadowing_prefers_project_over_local_over_builtin_for_runtime_selection() {
        let builtin = create_catalog_descriptor("sequence", SkillPackageSource::Builtin, true, false);
        let local = create_catalog_descriptor("sequence", SkillPackageSource::Local, true, false);
        let project = create_catalog_descriptor("sequence", SkillPackageSource::Project, true, false);
        let mut descriptors = vec![builtin, local, project];

        annotate_shadowing(&mut descriptors);

        let runtime_visible = descriptors
            .iter()
            .filter(|descriptor| is_runtime_selectable(descriptor))
            .map(|descriptor| descriptor.source.clone())
            .collect::<Vec<_>>();

        assert_eq!(runtime_visible, vec![SkillPackageSource::Project]);
        let local_descriptor = descriptors
            .iter()
            .find(|descriptor| matches!(&descriptor.source, SkillPackageSource::Local))
            .unwrap();
        let builtin_descriptor = descriptors
            .iter()
            .find(|descriptor| matches!(&descriptor.source, SkillPackageSource::Builtin))
            .unwrap();

        assert_eq!(local_descriptor.shadowed_by.as_deref(), Some("project::/workspace/demo::drawio::sequence"));
        assert!(builtin_descriptor.shadowed_by.is_some());
    }

    #[test]
    fn untrusted_project_skills_do_not_shadow_runtime_selectable_local_or_builtin_entries() {
        let builtin = create_catalog_descriptor("sequence", SkillPackageSource::Builtin, true, false);
        let local = create_catalog_descriptor("sequence", SkillPackageSource::Local, true, false);
        let project =
            create_catalog_descriptor("sequence", SkillPackageSource::Project, false, true);
        let mut descriptors = vec![builtin, local, project];

        annotate_shadowing(&mut descriptors);

        let runtime_visible = descriptors
            .iter()
            .filter(|descriptor| is_runtime_selectable(descriptor))
            .map(|descriptor| descriptor.source.clone())
            .collect::<Vec<_>>();

        assert_eq!(runtime_visible, vec![SkillPackageSource::Local]);
        let project_descriptor = descriptors
            .iter()
            .find(|descriptor| matches!(&descriptor.source, SkillPackageSource::Project))
            .unwrap();
        let local_descriptor = descriptors
            .iter()
            .find(|descriptor| matches!(&descriptor.source, SkillPackageSource::Local))
            .unwrap();

        assert_eq!(project_descriptor.shadowed_by, None);
        assert_eq!(local_descriptor.shadowed_by, None);
    }
}
