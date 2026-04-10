mod ai;
mod commands;

use serde::Serialize;
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use tauri::webview::WebviewWindow;
use tauri::{Emitter, Manager, RunEvent, WebviewWindowBuilder};
use tauri_plugin_single_instance::init as single_instance;

#[derive(Debug, Clone, Default)]
pub(crate) struct WindowWorkspaceContext {
    workspace_root: Option<String>,
    open_tabs: Vec<String>,
    active_file_path: Option<String>,
}

#[derive(Default)]
pub(crate) struct WindowRoutingState {
    pending_external_opens: Mutex<HashMap<String, commands::PendingExternalOpenPayload>>,
    window_contexts: Mutex<HashMap<String, WindowWorkspaceContext>>,
    next_window_id: AtomicU64,
}

impl WindowRoutingState {
    fn register_context(&self, label: String, context: WindowWorkspaceContext) {
        if let Ok(mut window_contexts) = self.window_contexts.lock() {
            window_contexts.insert(label, context);
        }
    }

    fn unregister_context(&self, label: &str) {
        if let Ok(mut window_contexts) = self.window_contexts.lock() {
            window_contexts.remove(label);
        }

        if let Ok(mut pending_external_opens) = self.pending_external_opens.lock() {
            pending_external_opens.remove(label);
        }
    }

    fn consume_pending_external_open(
        &self,
        label: &str,
    ) -> Option<commands::PendingExternalOpenPayload> {
        self.pending_external_opens
            .lock()
            .ok()
            .and_then(|mut pending_external_opens| pending_external_opens.remove(label))
    }

    fn insert_pending_external_open(
        &self,
        label: String,
        payload: commands::PendingExternalOpenPayload,
    ) {
        if let Ok(mut pending_external_opens) = self.pending_external_opens.lock() {
            pending_external_opens.insert(label, payload);
        }
    }

    fn has_pending_external_open(&self, label: &str) -> bool {
        self.pending_external_opens
            .lock()
            .ok()
            .map(|pending_external_opens| pending_external_opens.contains_key(label))
            .unwrap_or(false)
    }

    fn next_window_label(&self) -> String {
        let next_id = self.next_window_id.fetch_add(1, Ordering::Relaxed) + 1;
        format!("external-{next_id}")
    }

    fn find_window_for_open_file(&self, file_path: &str) -> Option<String> {
        let normalized_file_path = normalize_path(file_path);
        self.window_contexts
            .lock()
            .ok()
            .and_then(|window_contexts| {
                window_contexts
                    .iter()
                    .find(|(_, context)| {
                        context.active_file_path.as_deref().map(normalize_path)
                            == Some(normalized_file_path.clone())
                            || context
                                .open_tabs
                                .iter()
                                .any(|path| normalize_path(path) == normalized_file_path)
                    })
                    .map(|(label, _)| label.clone())
            })
    }

    fn find_window_for_workspace_file(&self, file_path: &str) -> Option<String> {
        let normalized_file_path = normalize_path(file_path);
        self.window_contexts
            .lock()
            .ok()
            .and_then(|window_contexts| {
                window_contexts
                    .iter()
                    .find(|(_, context)| {
                        context
                            .workspace_root
                            .as_deref()
                            .map(|root| is_same_or_descendant_path(root, &normalized_file_path))
                            .unwrap_or(false)
                    })
                    .map(|(label, _)| label.clone())
            })
    }

    fn has_registered_contexts(&self) -> bool {
        self.window_contexts
            .lock()
            .ok()
            .map(|window_contexts| !window_contexts.is_empty())
            .unwrap_or(false)
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct WorkspaceFileOpenRequestPayload {
    file_path: String,
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(single_instance(|app, args, cwd| {
            let state = app.state::<WindowRoutingState>();
            let external_paths = collect_external_paths(args, Some(cwd));
            route_external_open_paths(app, &state, external_paths, false);
        }))
        .setup(|app| {
            app.manage(WindowRoutingState::default());
            app.manage(ai::AiInputCacheState::default());
            app.manage(ai::CapabilityPlanState::default());
            app.manage(ai::AiConversationStoreState::default());
            app.manage(ai::AiConversationRuntimeState::default());

            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }

            let startup_paths =
                collect_external_paths(std::env::args().collect(), current_working_directory());
            let state = app.state::<WindowRoutingState>();
            route_external_open_paths(app.handle(), &state, startup_paths, true);

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::choose_workspace_directory,
            commands::open_workspace,
            commands::read_workspace_children,
            commands::create_workspace_entry,
            commands::rename_workspace_entry,
            commands::move_workspace_entry,
            commands::delete_workspace_entry,
            commands::write_text_file,
            commands::read_text_file,
            commands::save_text_file,
            commands::open_text_file,
            commands::register_window_workspace_context,
            commands::unregister_window_context,
            commands::consume_pending_external_open,
            commands::copy_file_into_workspace,
            commands::save_binary_file,
            commands::copy_image_to_clipboard,
            ai::load_ai_settings,
            ai::save_ai_settings,
            ai::prepare_ai_binary_sources,
            ai::prepare_ai_url_source,
            ai::release_ai_input_sources,
            ai::list_ai_conversations,
            ai::create_ai_conversation,
            ai::set_ai_conversation_active,
            ai::rename_ai_conversation,
            ai::archive_ai_conversation,
            ai::get_ai_conversation,
            ai::append_ai_message,
            ai::attach_ai_message_input_sources,
            ai::start_ai_run,
            ai::cancel_ai_run,
            ai::finalize_ai_artifact,
            ai::list_ai_versions,
            ai::restore_ai_version,
            ai::delete_ai_attachment,
            ai::list_ai_shape_library_packs,
            ai::get_ai_shape_library_detail,
            ai::list_skill_packages,
            ai::get_workspace_capability_trust_status,
            ai::create_skill_package,
            ai::install_skill_package,
            ai::set_workspace_capability_trust_status,
            ai::uninstall_skill_package,
            ai::set_skill_package_enabled,
            ai::resolve_capability_plan,
            ai::validate_ai_drawio_artifact,
            ai::validate_ai_drawio_semantics,
            ai::generate_ai_mermaid,
            ai::generate_ai_mermaid_stream,
            ai::generate_ai_mindmap,
            ai::generate_ai_mindmap_stream,
            ai::generate_ai_drawio,
            ai::generate_ai_drawio_stream,
            ai::test_ai_connection
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| match event {
            RunEvent::WindowEvent {
                label,
                event: tauri::WindowEvent::Destroyed,
                ..
            } => {
                let state = app.state::<WindowRoutingState>();
                state.unregister_context(&label);
            }
            #[cfg(target_os = "macos")]
            RunEvent::Opened { urls } => {
                let state = app.state::<WindowRoutingState>();
                let external_paths = urls
                    .into_iter()
                    .filter_map(|url| url.to_file_path().ok())
                    .collect::<Vec<_>>();
                route_external_open_paths(app, &state, external_paths, true);
            }
            _ => {}
        });
}

fn current_working_directory() -> Option<String> {
    std::env::current_dir()
        .ok()
        .map(|path| path.to_string_lossy().into_owned())
}

fn collect_external_paths(args: Vec<String>, cwd: Option<String>) -> Vec<PathBuf> {
    args.into_iter()
        .filter_map(|argument| resolve_external_path_argument(&argument, cwd.as_deref()))
        .collect()
}

fn resolve_external_path_argument(argument: &str, cwd: Option<&str>) -> Option<PathBuf> {
    let candidate = PathBuf::from(argument);
    let resolved = if candidate.is_absolute() {
        candidate
    } else if let Some(cwd) = cwd {
        PathBuf::from(cwd).join(candidate)
    } else {
        candidate
    };

    let canonical = resolved.canonicalize().ok()?;
    if !canonical.is_file() || !is_supported_external_file(&canonical) {
        return None;
    }

    Some(canonical)
}

fn is_supported_external_file(path: &Path) -> bool {
    resolve_workspace_file_type_from_path(path).is_some()
}

fn resolve_workspace_file_type_from_path(path: &Path) -> Option<&'static str> {
    let file_name = path.file_name()?.to_string_lossy().to_ascii_lowercase();

    if file_name.ends_with(".drawio") {
        return Some("drawio");
    }

    if file_name.ends_with(".mindmap") {
        return Some("mindmap");
    }

    if file_name.ends_with(".mmd") {
        return Some("mermaid");
    }

    None
}

fn build_pending_external_open_payload(
    path: &Path,
) -> Result<commands::PendingExternalOpenPayload, String> {
    let source_path = path.canonicalize().map_err(|error| error.to_string())?;
    let file_type = resolve_workspace_file_type_from_path(&source_path)
        .ok_or_else(|| "Unsupported external file type.".to_string())?;
    let source = fs::read_to_string(&source_path).map_err(|error| error.to_string())?;

    Ok(commands::PendingExternalOpenPayload {
        source_path: source_path.to_string_lossy().into_owned(),
        file_type: file_type.into(),
        source,
    })
}

fn route_external_open_paths<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
    state: &WindowRoutingState,
    paths: Vec<PathBuf>,
    mut allow_main_bootstrap: bool,
) {
    for path in paths {
        let normalized_path = path.to_string_lossy().into_owned();

        if let Some(window_label) = state.find_window_for_open_file(&normalized_path) {
            let _ = focus_and_route_existing_window(app, &window_label, &normalized_path);
            continue;
        }

        if let Some(window_label) = state.find_window_for_workspace_file(&normalized_path) {
            let _ = focus_and_route_existing_window(app, &window_label, &normalized_path);
            continue;
        }

        let target_label = if allow_main_bootstrap && can_bootstrap_main_window(app, state) {
            allow_main_bootstrap = false;
            "main".to_string()
        } else {
            state.next_window_label()
        };

        if let Ok(payload) = build_pending_external_open_payload(&path) {
            state.insert_pending_external_open(target_label.clone(), payload);
            if target_label != "main" && create_external_window(app, &target_label).is_err() {
                state.unregister_context(&target_label);
                continue;
            }
            let _ = focus_window(app, &target_label);
        }
    }
}

fn can_bootstrap_main_window<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
    state: &WindowRoutingState,
) -> bool {
    app.get_webview_window("main").is_some()
        && !state.has_registered_contexts()
        && !state.has_pending_external_open("main")
}

fn create_external_window<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
    label: &str,
) -> Result<WebviewWindow<R>, String> {
    if let Some(existing_window) = app.get_webview_window(label) {
        return Ok(existing_window);
    }

    let mut window_config = app
        .config()
        .app
        .windows
        .first()
        .cloned()
        .ok_or_else(|| "Missing window configuration.".to_string())?;
    window_config.label = label.into();

    WebviewWindowBuilder::from_config(app, &window_config)
        .map_err(|error| error.to_string())?
        .build()
        .map_err(|error| error.to_string())
}

fn focus_and_route_existing_window<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
    label: &str,
    file_path: &str,
) -> Result<(), String> {
    let window = app
        .get_webview_window(label)
        .ok_or_else(|| format!("Window \"{label}\" not found."))?;

    window
        .emit(
            "workspace-file-open-request",
            WorkspaceFileOpenRequestPayload {
                file_path: normalize_path(file_path),
            },
        )
        .map_err(|error| error.to_string())?;
    focus_window(app, label)
}

fn focus_window<R: tauri::Runtime>(app: &tauri::AppHandle<R>, label: &str) -> Result<(), String> {
    let window = app
        .get_webview_window(label)
        .ok_or_else(|| format!("Window \"{label}\" not found."))?;

    let _ = window.unminimize();
    let _ = window.show();
    let _ = window.set_focus();
    Ok(())
}

fn normalize_path(path: impl AsRef<str>) -> String {
    path.as_ref().replace('\\', "/")
}

fn is_same_or_descendant_path(root_path: &str, candidate_path: &str) -> bool {
    let normalized_root = normalize_path(root_path);
    let normalized_candidate = normalize_path(candidate_path);

    normalized_candidate == normalized_root
        || normalized_candidate.starts_with(&format!("{normalized_root}/"))
}
