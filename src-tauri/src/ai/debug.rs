use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::collections::HashMap;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager};

use super::capability::{AiExecutionStage, AiTool};

const AI_DEBUG_DIR_NAME: &str = "ai-debug";
const MAX_TRACE_FILES: usize = 100;

static WRITE_LOCK: OnceLock<Mutex<()>> = OnceLock::new();

#[derive(Default)]
pub(crate) struct AiDebugTraceState {
    trace_paths: Mutex<HashMap<String, PathBuf>>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppendAiDebugEventOptions {
    pub trace_id: String,
    pub tool: AiTool,
    #[serde(default)]
    pub stage: Option<AiExecutionStage>,
    #[serde(default)]
    pub source: Option<String>,
    pub event: String,
    #[serde(default)]
    pub payload: Option<Value>,
    #[serde(default)]
    pub conversation_id: Option<String>,
    #[serde(default)]
    pub run_id: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct AiDebugTraceEvent {
    ts: i64,
    trace_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    conversation_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    run_id: Option<String>,
    tool: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    stage: Option<String>,
    source: String,
    event: String,
    payload: Value,
}

pub(crate) fn ai_debug_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("Failed to resolve AI debug log directory: {error}"))?;
    let dir = app_data_dir.join(AI_DEBUG_DIR_NAME);
    fs::create_dir_all(&dir)
        .map_err(|error| format!("Failed to create AI debug log directory: {error}"))?;
    Ok(dir)
}

pub(crate) fn ai_debug_dir_string(app: &AppHandle) -> Result<String, String> {
    Ok(ai_debug_dir(app)?.to_string_lossy().into_owned())
}

pub(crate) fn ensure_trace_path(
    app: &AppHandle,
    state: &AiDebugTraceState,
    enabled: bool,
    trace_id: Option<&str>,
) -> Result<Option<PathBuf>, String> {
    if !enabled {
        return Ok(None);
    }

    let normalized_trace_id = trace_id
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .ok_or_else(|| "AI debug trace id is missing.".to_string())?;

    if let Ok(paths) = state.trace_paths.lock() {
        if let Some(path) = paths.get(normalized_trace_id) {
            return Ok(Some(path.clone()));
        }
    }

    let dir = ai_debug_dir(app)?;
    let sanitized_trace_id = sanitize_trace_id(normalized_trace_id);
    let file_name = format!("{}_{}.jsonl", current_timestamp_ms(), sanitized_trace_id);
    let path = dir.join(file_name);

    OpenOptions::new()
        .create(true)
        .append(true)
        .open(&path)
        .map_err(|error| format!("Failed to create AI debug trace file: {error}"))?;

    cleanup_old_trace_files(&dir)?;

    let mut paths = state
        .trace_paths
        .lock()
        .map_err(|_| "AI debug trace state lock failed.".to_string())?;
    paths.insert(normalized_trace_id.to_string(), path.clone());
    Ok(Some(path))
}

pub(crate) fn append_debug_event(
    app: &AppHandle,
    state: &AiDebugTraceState,
    enabled: bool,
    options: &AppendAiDebugEventOptions,
) -> Result<bool, String> {
    let Some(path) = ensure_trace_path(app, state, enabled, Some(&options.trace_id))? else {
        return Ok(false);
    };

    let record = AiDebugTraceEvent {
        ts: current_timestamp_ms(),
        trace_id: options.trace_id.trim().to_string(),
        conversation_id: normalize_optional_string(options.conversation_id.as_deref()),
        run_id: normalize_optional_string(options.run_id.as_deref()),
        tool: options.tool.as_str().to_string(),
        stage: options.stage.as_ref().map(|stage| match stage {
            AiExecutionStage::Generate => "generate".to_string(),
            AiExecutionStage::Repair => "repair".to_string(),
        }),
        source: normalize_optional_string(options.source.as_deref())
            .unwrap_or_else(|| "backend".to_string()),
        event: options.event.trim().to_string(),
        payload: sanitize_value(
            &options
                .payload
                .clone()
                .unwrap_or_else(|| Value::Object(Map::new())),
            None,
        ),
    };

    let serialized = serde_json::to_string(&record)
        .map_err(|error| format!("Failed to serialize AI debug trace event: {error}"))?;

    let _guard = WRITE_LOCK
        .get_or_init(|| Mutex::new(()))
        .lock()
        .map_err(|_| "AI debug trace write lock failed.".to_string())?;
    let mut file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(&path)
        .map_err(|error| format!("Failed to open AI debug trace file: {error}"))?;
    file.write_all(serialized.as_bytes())
        .and_then(|_| file.write_all(b"\n"))
        .and_then(|_| file.flush())
        .map_err(|error| format!("Failed to append AI debug trace event: {error}"))?;
    Ok(true)
}

fn cleanup_old_trace_files(dir: &PathBuf) -> Result<(), String> {
    let mut entries = fs::read_dir(dir)
        .map_err(|error| format!("Failed to read AI debug trace directory: {error}"))?
        .filter_map(|entry| entry.ok())
        .filter(|entry| {
            entry
                .path()
                .extension()
                .and_then(|extension| extension.to_str())
                .map(|extension| extension.eq_ignore_ascii_case("jsonl"))
                .unwrap_or(false)
        })
        .collect::<Vec<_>>();
    if entries.len() <= MAX_TRACE_FILES {
        return Ok(());
    }

    entries.sort_by(|left, right| right.file_name().cmp(&left.file_name()));
    for entry in entries.into_iter().skip(MAX_TRACE_FILES) {
        let _ = fs::remove_file(entry.path());
    }

    Ok(())
}

fn sanitize_trace_id(trace_id: &str) -> String {
    let sanitized = trace_id
        .chars()
        .map(|ch| {
            if ch.is_ascii_alphanumeric() || ch == '-' || ch == '_' {
                ch
            } else {
                '-'
            }
        })
        .collect::<String>();
    sanitized.trim_matches('-').to_string()
}

fn normalize_optional_string(value: Option<&str>) -> Option<String> {
    value
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_string)
}

fn current_timestamp_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis() as i64)
        .unwrap_or_default()
}

fn sanitize_value(value: &Value, key_hint: Option<&str>) -> Value {
    match value {
        Value::Object(object) => {
            let mut next = Map::new();
            for (key, entry) in object {
                if is_sensitive_key(key) {
                    next.insert(key.clone(), Value::String("[redacted]".into()));
                    continue;
                }
                next.insert(key.clone(), sanitize_value(entry, Some(key)));
            }
            Value::Object(next)
        }
        Value::Array(items) => Value::Array(
            items
                .iter()
                .map(|item| sanitize_value(item, key_hint))
                .collect::<Vec<_>>(),
        ),
        Value::String(text) => Value::String(sanitize_string(text, key_hint)),
        _ => value.clone(),
    }
}

fn sanitize_string(value: &str, key_hint: Option<&str>) -> String {
    if key_hint.map(is_sensitive_key).unwrap_or(false) {
        return "[redacted]".into();
    }

    let trimmed = value.trim();
    if trimmed.starts_with("data:") {
        let metadata = trimmed
            .split(',')
            .next()
            .unwrap_or("data:application/octet-stream");
        return format!(
            "[data-url omitted: {}; chars={}]",
            metadata,
            value.chars().count()
        );
    }

    if trimmed.to_ascii_lowercase().starts_with("bearer ") {
        return "Bearer [redacted]".into();
    }

    value.to_string()
}

fn is_sensitive_key(value: &str) -> bool {
    let normalized = value.trim().to_ascii_lowercase();
    normalized.contains("token")
        || normalized.contains("authorization")
        || normalized.contains("api_key")
        || normalized.contains("apikey")
        || normalized.contains("secret")
        || normalized.contains("password")
}

#[cfg(test)]
mod tests {
    use super::{sanitize_string, sanitize_value};
    use serde_json::json;

    #[test]
    fn sanitize_value_redacts_sensitive_fields() {
        let value = json!({
            "token": "sk-123",
            "authorization": "Bearer abc",
            "nested": {
                "apiKey": "hidden"
            }
        });

        let sanitized = sanitize_value(&value, None);
        assert_eq!(sanitized["token"], "[redacted]");
        assert_eq!(sanitized["authorization"], "[redacted]");
        assert_eq!(sanitized["nested"]["apiKey"], "[redacted]");
    }

    #[test]
    fn sanitize_string_omits_data_urls() {
        let sanitized = sanitize_string("data:image/png;base64,AAAA", Some("imageDataUrl"));
        assert!(sanitized.contains("data:image/png;base64"));
        assert!(sanitized.contains("omitted"));
    }
}
