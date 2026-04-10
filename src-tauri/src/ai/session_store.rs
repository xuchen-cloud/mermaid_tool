use base64::{engine::general_purpose::STANDARD as BASE64_STANDARD, Engine as _};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager};

use super::capability::AiTool;

const AI_CONVERSATION_DB_FILE_NAME: &str = "ai-conversations.sqlite3";
const AI_ASSETS_DIR_NAME: &str = "ai-assets";

#[derive(Default)]
pub(crate) struct AiConversationStoreState {
    pub next_id: AtomicU64,
    db_path: Mutex<Option<PathBuf>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiConversationSummary {
    pub id: String,
    pub title: String,
    pub tool: String,
    pub document_kind: String,
    pub file_path: String,
    pub active: bool,
    pub archived: bool,
    pub created_at: i64,
    pub updated_at: i64,
    pub last_message_at: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiAttachmentRecord {
    pub id: String,
    pub message_id: String,
    pub kind: String,
    pub name: String,
    pub mime_type: Option<String>,
    pub source_uri: Option<String>,
    pub char_count: Option<i64>,
    pub preview_data_url: Option<String>,
    pub sha256: String,
    pub file_path: String,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiConversationMessage {
    pub id: String,
    pub conversation_id: String,
    pub run_id: Option<String>,
    pub role: String,
    pub text: String,
    pub reasoning: String,
    pub error: String,
    pub attachments: Vec<AiAttachmentRecord>,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiRunRecord {
    pub id: String,
    pub conversation_id: String,
    pub user_message_id: Option<String>,
    pub assistant_message_id: Option<String>,
    pub tool: String,
    pub provider_host: String,
    pub model: String,
    pub stage: String,
    pub shell_mode: String,
    pub status: String,
    pub request_meta: Option<Value>,
    pub prompt_template_snapshot: Option<Value>,
    pub execution_plan_snapshot: Option<Value>,
    pub validation_errors: Option<Value>,
    pub partial_output: String,
    pub reasoning_output: String,
    pub artifact_candidate: String,
    pub repair_attempted: bool,
    pub artifact_applied: bool,
    pub error: String,
    pub created_at: i64,
    pub updated_at: i64,
    pub completed_at: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiArtifactVersion {
    pub id: String,
    pub conversation_id: String,
    pub run_id: Option<String>,
    pub tool: String,
    pub content: String,
    pub canonical_content: String,
    pub valid: bool,
    pub validation_error: String,
    pub validation_summary: Option<Value>,
    pub applied: bool,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiConversationDetail {
    pub conversation: AiConversationSummary,
    pub messages: Vec<AiConversationMessage>,
    pub runs: Vec<AiRunRecord>,
    pub versions: Vec<AiArtifactVersion>,
}

pub(crate) struct CreateConversationOptions<'a> {
    pub title: &'a str,
    pub tool: &'a AiTool,
    pub document_kind: &'a str,
    pub file_path: &'a str,
}

pub(crate) struct CreateMessageOptions<'a> {
    pub conversation_id: &'a str,
    pub run_id: Option<&'a str>,
    pub role: &'a str,
    pub text: &'a str,
    pub reasoning: &'a str,
    pub error: &'a str,
}

pub(crate) struct CreateRunOptions {
    pub conversation_id: String,
    pub user_message_id: Option<String>,
    pub tool: AiTool,
    pub provider_host: String,
    pub model: String,
    pub stage: String,
    pub shell_mode: String,
    pub status: String,
    pub request_meta: Option<Value>,
    pub prompt_template_snapshot: Option<Value>,
    pub execution_plan_snapshot: Option<Value>,
    pub repair_attempted: bool,
}

pub(crate) struct FinalizeRunOptions {
    pub run_id: String,
    pub status: String,
    pub partial_output: String,
    pub reasoning_output: String,
    pub artifact_candidate: String,
    pub error: String,
    pub validation_errors: Option<Value>,
    pub artifact_applied: bool,
    pub assistant_message_id: Option<String>,
}

pub(crate) struct InsertAttachmentOptions<'a> {
    pub message_id: &'a str,
    pub kind: &'a str,
    pub name: &'a str,
    pub mime_type: Option<&'a str>,
    pub source_uri: Option<&'a str>,
    pub char_count: Option<i64>,
    pub sha256: &'a str,
    pub file_path: &'a str,
}

pub(crate) struct CreateArtifactVersionOptions<'a> {
    pub conversation_id: &'a str,
    pub run_id: Option<&'a str>,
    pub tool: &'a str,
    pub content: &'a str,
    pub canonical_content: &'a str,
    pub valid: bool,
    pub validation_error: &'a str,
    pub validation_summary: Option<Value>,
    pub applied: bool,
}

fn now_timestamp_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis() as i64)
        .unwrap_or_default()
}

fn json_to_string(value: Option<&Value>) -> Result<Option<String>, String> {
    value
        .map(|item| {
            serde_json::to_string(item)
                .map_err(|error| format!("Failed to serialize JSON field: {error}"))
        })
        .transpose()
}

fn parse_json_value(text: Option<String>) -> Result<Option<Value>, String> {
    text.map(|value| {
        serde_json::from_str(&value)
            .map_err(|error| format!("Failed to parse stored JSON field: {error}"))
    })
    .transpose()
}

fn conversation_db_path(
    app: &AppHandle,
    state: &AiConversationStoreState,
) -> Result<PathBuf, String> {
    if let Ok(guard) = state.db_path.lock() {
        if let Some(path) = guard.as_ref() {
            return Ok(path.clone());
        }
    }

    let data_dir = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("Failed to resolve AI app data directory: {error}"))?;
    fs::create_dir_all(&data_dir)
        .map_err(|error| format!("Failed to create AI app data directory: {error}"))?;
    let db_path = data_dir.join(AI_CONVERSATION_DB_FILE_NAME);
    if let Ok(mut guard) = state.db_path.lock() {
        *guard = Some(db_path.clone());
    }
    Ok(db_path)
}

pub(crate) fn ai_assets_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let data_dir = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("Failed to resolve AI app data directory: {error}"))?;
    let assets_dir = data_dir.join(AI_ASSETS_DIR_NAME);
    fs::create_dir_all(&assets_dir)
        .map_err(|error| format!("Failed to create AI assets directory: {error}"))?;
    Ok(assets_dir)
}

pub(crate) fn next_store_id(state: &AiConversationStoreState, prefix: &str) -> String {
    let sequence = state.next_id.fetch_add(1, Ordering::Relaxed) + 1;
    format!("{prefix}_{}_{}", now_timestamp_ms(), sequence)
}

pub(crate) fn open_connection(
    app: &AppHandle,
    state: &AiConversationStoreState,
) -> Result<Connection, String> {
    let db_path = conversation_db_path(app, state)?;
    let connection = Connection::open(db_path)
        .map_err(|error| format!("Failed to open AI conversation database: {error}"))?;
    configure_connection(&connection)?;
    migrate_connection(&connection)?;
    Ok(connection)
}

#[cfg(test)]
pub(super) fn open_test_connection_for_tests() -> Result<Connection, String> {
    let connection = Connection::open_in_memory()
        .map_err(|error| format!("Failed to open in-memory AI conversation database: {error}"))?;
    connection
        .pragma_update(None, "foreign_keys", "ON")
        .map_err(|error| {
            format!("Failed to enable foreign keys for in-memory AI conversation database: {error}")
        })?;
    migrate_connection(&connection)?;
    Ok(connection)
}

fn configure_connection(connection: &Connection) -> Result<(), String> {
    connection
        .pragma_update(None, "journal_mode", "WAL")
        .map_err(|error| {
            format!("Failed to enable WAL mode for AI conversation database: {error}")
        })?;
    connection
        .pragma_update(None, "foreign_keys", "ON")
        .map_err(|error| {
            format!("Failed to enable foreign keys for AI conversation database: {error}")
        })?;
    Ok(())
}

fn migrate_connection(connection: &Connection) -> Result<(), String> {
    connection
        .execute_batch(
            "
            CREATE TABLE IF NOT EXISTS ai_conversations (
              id TEXT PRIMARY KEY,
              title TEXT NOT NULL,
              tool TEXT NOT NULL,
              document_kind TEXT NOT NULL,
              file_path TEXT NOT NULL,
              is_active INTEGER NOT NULL DEFAULT 0,
              archived INTEGER NOT NULL DEFAULT 0,
              created_at INTEGER NOT NULL,
              updated_at INTEGER NOT NULL,
              last_message_at INTEGER
            );
            CREATE INDEX IF NOT EXISTS ai_conversations_file_tool_idx
              ON ai_conversations(file_path, tool, archived, updated_at DESC);

            CREATE TABLE IF NOT EXISTS ai_messages (
              id TEXT PRIMARY KEY,
              conversation_id TEXT NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE,
              run_id TEXT,
              role TEXT NOT NULL,
              text TEXT NOT NULL DEFAULT '',
              reasoning TEXT NOT NULL DEFAULT '',
              error TEXT NOT NULL DEFAULT '',
              created_at INTEGER NOT NULL
            );
            CREATE INDEX IF NOT EXISTS ai_messages_conversation_idx
              ON ai_messages(conversation_id, created_at ASC);

            CREATE TABLE IF NOT EXISTS ai_runs (
              id TEXT PRIMARY KEY,
              conversation_id TEXT NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE,
              user_message_id TEXT REFERENCES ai_messages(id) ON DELETE SET NULL,
              assistant_message_id TEXT REFERENCES ai_messages(id) ON DELETE SET NULL,
              tool TEXT NOT NULL,
              provider_host TEXT NOT NULL DEFAULT '',
              model TEXT NOT NULL DEFAULT '',
              stage TEXT NOT NULL DEFAULT 'generate',
              shell_mode TEXT NOT NULL DEFAULT 'floating',
              status TEXT NOT NULL DEFAULT 'running',
              request_meta_json TEXT,
              prompt_template_snapshot_json TEXT,
              execution_plan_snapshot_json TEXT,
              validation_errors_json TEXT,
              partial_output TEXT NOT NULL DEFAULT '',
              reasoning_output TEXT NOT NULL DEFAULT '',
              artifact_candidate TEXT NOT NULL DEFAULT '',
              repair_attempted INTEGER NOT NULL DEFAULT 0,
              artifact_applied INTEGER NOT NULL DEFAULT 0,
              error TEXT NOT NULL DEFAULT '',
              created_at INTEGER NOT NULL,
              updated_at INTEGER NOT NULL,
              completed_at INTEGER
            );
            CREATE INDEX IF NOT EXISTS ai_runs_conversation_idx
              ON ai_runs(conversation_id, created_at DESC);

            CREATE TABLE IF NOT EXISTS ai_artifact_versions (
              id TEXT PRIMARY KEY,
              conversation_id TEXT NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE,
              run_id TEXT REFERENCES ai_runs(id) ON DELETE SET NULL,
              tool TEXT NOT NULL,
              content TEXT NOT NULL,
              canonical_content TEXT NOT NULL DEFAULT '',
              valid INTEGER NOT NULL DEFAULT 0,
              validation_error TEXT NOT NULL DEFAULT '',
              validation_summary_json TEXT,
              applied INTEGER NOT NULL DEFAULT 0,
              created_at INTEGER NOT NULL
            );
            CREATE INDEX IF NOT EXISTS ai_artifact_versions_conversation_idx
              ON ai_artifact_versions(conversation_id, created_at DESC);

            CREATE TABLE IF NOT EXISTS ai_attachments (
              id TEXT PRIMARY KEY,
              message_id TEXT NOT NULL REFERENCES ai_messages(id) ON DELETE CASCADE,
              kind TEXT NOT NULL,
              name TEXT NOT NULL,
              mime_type TEXT,
              source_uri TEXT,
              char_count INTEGER,
              sha256 TEXT NOT NULL,
              file_path TEXT NOT NULL,
              created_at INTEGER NOT NULL
            );
            CREATE INDEX IF NOT EXISTS ai_attachments_message_idx
              ON ai_attachments(message_id, created_at ASC);

            CREATE TABLE IF NOT EXISTS ai_context_summaries (
              id TEXT PRIMARY KEY,
              conversation_id TEXT NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE,
              message_cursor TEXT NOT NULL,
              summary TEXT NOT NULL,
              created_at INTEGER NOT NULL
            );
            CREATE INDEX IF NOT EXISTS ai_context_summaries_conversation_idx
              ON ai_context_summaries(conversation_id, created_at DESC);
            ",
        )
        .map_err(|error| format!("Failed to migrate AI conversation database: {error}"))?;
    ensure_optional_json_column(
        connection,
        "ai_artifact_versions",
        "validation_summary_json",
    )?;
    Ok(())
}

fn ensure_optional_json_column(
    connection: &Connection,
    table_name: &str,
    column_name: &str,
) -> Result<(), String> {
    let pragma_sql = format!("PRAGMA table_info({table_name})");
    let mut statement = connection
        .prepare(pragma_sql.as_str())
        .map_err(|error| format!("Failed to inspect {table_name} schema: {error}"))?;
    let mut rows = statement
        .query([])
        .map_err(|error| format!("Failed to query {table_name} schema: {error}"))?;
    while let Some(row) = rows
        .next()
        .map_err(|error| format!("Failed to iterate {table_name} schema: {error}"))?
    {
        let existing_name: String = row
            .get("name")
            .map_err(|error| format!("Failed to read {table_name} schema row: {error}"))?;
        if existing_name == column_name {
            return Ok(());
        }
    }

    connection
        .execute(
            format!("ALTER TABLE {table_name} ADD COLUMN {column_name} TEXT").as_str(),
            [],
        )
        .map_err(|error| format!("Failed to add {column_name} to {table_name}: {error}"))?;
    Ok(())
}

fn parse_conversation_summary(row: &rusqlite::Row<'_>) -> rusqlite::Result<AiConversationSummary> {
    Ok(AiConversationSummary {
        id: row.get("id")?,
        title: row.get("title")?,
        tool: row.get("tool")?,
        document_kind: row.get("document_kind")?,
        file_path: row.get("file_path")?,
        active: row.get::<_, i64>("is_active")? != 0,
        archived: row.get::<_, i64>("archived")? != 0,
        created_at: row.get("created_at")?,
        updated_at: row.get("updated_at")?,
        last_message_at: row.get("last_message_at")?,
    })
}

fn parse_attachment_record(row: &rusqlite::Row<'_>) -> rusqlite::Result<AiAttachmentRecord> {
    Ok(AiAttachmentRecord {
        id: row.get("id")?,
        message_id: row.get("message_id")?,
        kind: row.get("kind")?,
        name: row.get("name")?,
        mime_type: row.get("mime_type")?,
        source_uri: row.get("source_uri")?,
        char_count: row.get("char_count")?,
        preview_data_url: None,
        sha256: row.get("sha256")?,
        file_path: row.get("file_path")?,
        created_at: row.get("created_at")?,
    })
}

fn build_attachment_preview_data_url(attachment: &AiAttachmentRecord) -> Option<String> {
    if attachment.kind != "image" {
        return None;
    }

    let bytes = fs::read(&attachment.file_path).ok()?;
    let mime_type = attachment.mime_type.as_deref().unwrap_or("image/png");
    Some(format!(
        "data:{mime_type};base64,{}",
        BASE64_STANDARD.encode(bytes)
    ))
}

fn parse_run_record(row: &rusqlite::Row<'_>) -> Result<AiRunRecord, String> {
    Ok(AiRunRecord {
        id: row.get("id").map_err(|error| error.to_string())?,
        conversation_id: row
            .get("conversation_id")
            .map_err(|error| error.to_string())?,
        user_message_id: row
            .get("user_message_id")
            .map_err(|error| error.to_string())?,
        assistant_message_id: row
            .get("assistant_message_id")
            .map_err(|error| error.to_string())?,
        tool: row.get("tool").map_err(|error| error.to_string())?,
        provider_host: row
            .get("provider_host")
            .map_err(|error| error.to_string())?,
        model: row.get("model").map_err(|error| error.to_string())?,
        stage: row.get("stage").map_err(|error| error.to_string())?,
        shell_mode: row.get("shell_mode").map_err(|error| error.to_string())?,
        status: row.get("status").map_err(|error| error.to_string())?,
        request_meta: parse_json_value(
            row.get("request_meta_json")
                .map_err(|error| error.to_string())?,
        )?,
        prompt_template_snapshot: parse_json_value(
            row.get("prompt_template_snapshot_json")
                .map_err(|error| error.to_string())?,
        )?,
        execution_plan_snapshot: parse_json_value(
            row.get("execution_plan_snapshot_json")
                .map_err(|error| error.to_string())?,
        )?,
        validation_errors: parse_json_value(
            row.get("validation_errors_json")
                .map_err(|error| error.to_string())?,
        )?,
        partial_output: row
            .get("partial_output")
            .map_err(|error| error.to_string())?,
        reasoning_output: row
            .get("reasoning_output")
            .map_err(|error| error.to_string())?,
        artifact_candidate: row
            .get("artifact_candidate")
            .map_err(|error| error.to_string())?,
        repair_attempted: row
            .get::<_, i64>("repair_attempted")
            .map_err(|error| error.to_string())?
            != 0,
        artifact_applied: row
            .get::<_, i64>("artifact_applied")
            .map_err(|error| error.to_string())?
            != 0,
        error: row.get("error").map_err(|error| error.to_string())?,
        created_at: row.get("created_at").map_err(|error| error.to_string())?,
        updated_at: row.get("updated_at").map_err(|error| error.to_string())?,
        completed_at: row.get("completed_at").map_err(|error| error.to_string())?,
    })
}

fn parse_artifact_version(row: &rusqlite::Row<'_>) -> Result<AiArtifactVersion, String> {
    Ok(AiArtifactVersion {
        id: row.get("id").map_err(|error| error.to_string())?,
        conversation_id: row
            .get("conversation_id")
            .map_err(|error| error.to_string())?,
        run_id: row.get("run_id").map_err(|error| error.to_string())?,
        tool: row.get("tool").map_err(|error| error.to_string())?,
        content: row.get("content").map_err(|error| error.to_string())?,
        canonical_content: row
            .get("canonical_content")
            .map_err(|error| error.to_string())?,
        valid: row.get::<_, i64>("valid").map_err(|error| error.to_string())? != 0,
        validation_error: row
            .get("validation_error")
            .map_err(|error| error.to_string())?,
        validation_summary: parse_json_value(
            row.get("validation_summary_json")
                .map_err(|error| error.to_string())?,
        )?,
        applied: row.get::<_, i64>("applied").map_err(|error| error.to_string())? != 0,
        created_at: row.get("created_at").map_err(|error| error.to_string())?,
    })
}

pub(crate) fn list_conversations(
    connection: &Connection,
    file_path: &str,
    tool: &AiTool,
    include_archived: bool,
) -> Result<Vec<AiConversationSummary>, String> {
    let mut statement = connection
        .prepare(
            "
            SELECT id, title, tool, document_kind, file_path, is_active, archived, created_at, updated_at, last_message_at
            FROM ai_conversations
            WHERE file_path = ?1
              AND tool = ?2
              AND (?3 = 1 OR archived = 0)
            ORDER BY is_active DESC, updated_at DESC, created_at DESC
            ",
        )
        .map_err(|error| format!("Failed to prepare AI conversation list query: {error}"))?;
    let rows = statement
        .query_map(
            params![
                file_path,
                tool.as_str(),
                if include_archived { 1 } else { 0 }
            ],
            parse_conversation_summary,
        )
        .map_err(|error| format!("Failed to query AI conversations: {error}"))?;

    let mut summaries = Vec::new();
    for row in rows {
        summaries
            .push(row.map_err(|error| format!("Failed to read AI conversation row: {error}"))?);
    }
    Ok(summaries)
}

pub(crate) fn get_conversation_summary(
    connection: &Connection,
    conversation_id: &str,
) -> Result<AiConversationSummary, String> {
    connection
        .query_row(
            "
            SELECT id, title, tool, document_kind, file_path, is_active, archived, created_at, updated_at, last_message_at
            FROM ai_conversations
            WHERE id = ?1
            ",
            params![conversation_id],
            parse_conversation_summary,
        )
        .map_err(|error| format!("Failed to read AI conversation: {error}"))
}

pub(crate) fn create_conversation(
    connection: &Connection,
    state: &AiConversationStoreState,
    options: CreateConversationOptions<'_>,
) -> Result<AiConversationSummary, String> {
    let id = next_store_id(state, "conv");
    let now = now_timestamp_ms();
    let title = if options.title.trim().is_empty() {
        format!("{} chat", options.tool.as_str())
    } else {
        options.title.trim().to_string()
    };

    let tx = connection
        .unchecked_transaction()
        .map_err(|error| format!("Failed to start AI conversation transaction: {error}"))?;
    tx.execute(
        "
        UPDATE ai_conversations
        SET is_active = 0, updated_at = ?1
        WHERE file_path = ?2 AND tool = ?3 AND archived = 0
        ",
        params![now, options.file_path, options.tool.as_str()],
    )
    .map_err(|error| format!("Failed to deactivate prior AI conversations: {error}"))?;
    tx.execute(
        "
        INSERT INTO ai_conversations (
          id, title, tool, document_kind, file_path, is_active, archived, created_at, updated_at, last_message_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, 1, 0, ?6, ?6, NULL)
        ",
        params![
            id,
            title,
            options.tool.as_str(),
            options.document_kind,
            options.file_path,
            now
        ],
    )
    .map_err(|error| format!("Failed to create AI conversation: {error}"))?;
    tx.commit()
        .map_err(|error| format!("Failed to commit AI conversation transaction: {error}"))?;

    get_conversation_summary(connection, &id)
}

pub(crate) fn set_conversation_active(
    connection: &Connection,
    conversation_id: &str,
) -> Result<AiConversationSummary, String> {
    let current = get_conversation_summary(connection, conversation_id)?;
    let now = now_timestamp_ms();
    let tx = connection.unchecked_transaction().map_err(|error| {
        format!("Failed to start AI activate conversation transaction: {error}")
    })?;
    tx.execute(
        "
        UPDATE ai_conversations
        SET is_active = 0, updated_at = ?1
        WHERE file_path = ?2 AND tool = ?3 AND archived = 0
        ",
        params![now, current.file_path, current.tool],
    )
    .map_err(|error| format!("Failed to clear active AI conversation: {error}"))?;
    tx.execute(
        "
        UPDATE ai_conversations
        SET is_active = 1, updated_at = ?2
        WHERE id = ?1
        ",
        params![conversation_id, now],
    )
    .map_err(|error| format!("Failed to activate AI conversation: {error}"))?;
    tx.commit().map_err(|error| {
        format!("Failed to commit AI activate conversation transaction: {error}")
    })?;

    get_conversation_summary(connection, conversation_id)
}

pub(crate) fn rename_conversation(
    connection: &Connection,
    conversation_id: &str,
    title: &str,
) -> Result<AiConversationSummary, String> {
    let now = now_timestamp_ms();
    connection
        .execute(
            "
            UPDATE ai_conversations
            SET title = ?2, updated_at = ?3
            WHERE id = ?1
            ",
            params![conversation_id, title.trim(), now],
        )
        .map_err(|error| format!("Failed to rename AI conversation: {error}"))?;
    get_conversation_summary(connection, conversation_id)
}

pub(crate) fn archive_conversation(
    connection: &Connection,
    conversation_id: &str,
) -> Result<AiConversationSummary, String> {
    let current = get_conversation_summary(connection, conversation_id)?;
    let now = now_timestamp_ms();
    let tx = connection
        .unchecked_transaction()
        .map_err(|error| format!("Failed to start AI archive transaction: {error}"))?;
    tx.execute(
        "
        UPDATE ai_conversations
        SET archived = 1, is_active = 0, updated_at = ?2
        WHERE id = ?1
        ",
        params![conversation_id, now],
    )
    .map_err(|error| format!("Failed to archive AI conversation: {error}"))?;

    if current.active {
        let next_id = tx
            .query_row(
                "
                SELECT id
                FROM ai_conversations
                WHERE file_path = ?1 AND tool = ?2 AND archived = 0 AND id <> ?3
                ORDER BY updated_at DESC, created_at DESC
                LIMIT 1
                ",
                params![current.file_path, current.tool, conversation_id],
                |row| row.get::<_, String>(0),
            )
            .optional()
            .map_err(|error| format!("Failed to locate fallback AI conversation: {error}"))?;
        if let Some(next_id) = next_id {
            tx.execute(
                "
                UPDATE ai_conversations
                SET is_active = 1, updated_at = ?2
                WHERE id = ?1
                ",
                params![next_id, now],
            )
            .map_err(|error| format!("Failed to activate fallback AI conversation: {error}"))?;
        }
    }

    tx.commit()
        .map_err(|error| format!("Failed to commit AI archive transaction: {error}"))?;
    get_conversation_summary(connection, conversation_id)
}

pub(crate) fn insert_message(
    connection: &Connection,
    state: &AiConversationStoreState,
    options: CreateMessageOptions<'_>,
) -> Result<AiConversationMessage, String> {
    let id = next_store_id(state, "msg");
    let now = now_timestamp_ms();
    connection
        .execute(
            "
            INSERT INTO ai_messages (id, conversation_id, run_id, role, text, reasoning, error, created_at)
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
            ",
            params![
                id,
                options.conversation_id,
                options.run_id,
                options.role,
                options.text,
                options.reasoning,
                options.error,
                now
            ],
        )
        .map_err(|error| format!("Failed to insert AI message: {error}"))?;
    touch_conversation(connection, options.conversation_id, Some(now))?;
    get_message(connection, &id)
}

pub(crate) fn get_message(
    connection: &Connection,
    message_id: &str,
) -> Result<AiConversationMessage, String> {
    let mut message = connection
        .query_row(
            "
            SELECT id, conversation_id, run_id, role, text, reasoning, error, created_at
            FROM ai_messages
            WHERE id = ?1
            ",
            params![message_id],
            |row| {
                Ok(AiConversationMessage {
                    id: row.get("id")?,
                    conversation_id: row.get("conversation_id")?,
                    run_id: row.get("run_id")?,
                    role: row.get("role")?,
                    text: row.get("text")?,
                    reasoning: row.get("reasoning")?,
                    error: row.get("error")?,
                    attachments: Vec::new(),
                    created_at: row.get("created_at")?,
                })
            },
        )
        .map_err(|error| format!("Failed to read AI message: {error}"))?;
    message.attachments = list_attachments_for_message(connection, message_id)?;
    Ok(message)
}

pub(crate) fn list_attachments_for_message(
    connection: &Connection,
    message_id: &str,
) -> Result<Vec<AiAttachmentRecord>, String> {
    let mut statement = connection
        .prepare(
            "
            SELECT id, message_id, kind, name, mime_type, source_uri, char_count, sha256, file_path, created_at
            FROM ai_attachments
            WHERE message_id = ?1
            ORDER BY created_at ASC
            ",
        )
        .map_err(|error| format!("Failed to prepare AI attachment query: {error}"))?;
    let rows = statement
        .query_map(params![message_id], parse_attachment_record)
        .map_err(|error| format!("Failed to query AI attachments: {error}"))?;
    let mut attachments = Vec::new();
    for row in rows {
        let mut attachment =
            row.map_err(|error| format!("Failed to read AI attachment row: {error}"))?;
        attachment.preview_data_url = build_attachment_preview_data_url(&attachment);
        attachments.push(attachment);
    }
    Ok(attachments)
}

pub(crate) fn insert_attachment(
    connection: &Connection,
    state: &AiConversationStoreState,
    options: InsertAttachmentOptions<'_>,
) -> Result<AiAttachmentRecord, String> {
    let id = next_store_id(state, "att");
    let now = now_timestamp_ms();
    connection
        .execute(
            "
            INSERT INTO ai_attachments (
              id, message_id, kind, name, mime_type, source_uri, char_count, sha256, file_path, created_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
            ",
            params![
                id,
                options.message_id,
                options.kind,
                options.name,
                options.mime_type,
                options.source_uri,
                options.char_count,
                options.sha256,
                options.file_path,
                now
            ],
        )
        .map_err(|error| format!("Failed to insert AI attachment: {error}"))?;

    connection
        .query_row(
            "
            SELECT id, message_id, kind, name, mime_type, source_uri, char_count, sha256, file_path, created_at
            FROM ai_attachments
            WHERE id = ?1
            ",
            params![id],
            parse_attachment_record,
        )
        .map_err(|error| format!("Failed to read AI attachment: {error}"))
}

pub(crate) fn delete_attachment(
    connection: &Connection,
    attachment_id: &str,
) -> Result<Option<AiAttachmentRecord>, String> {
    let record = connection
        .query_row(
            "
            SELECT id, message_id, kind, name, mime_type, source_uri, char_count, sha256, file_path, created_at
            FROM ai_attachments
            WHERE id = ?1
            ",
            params![attachment_id],
            parse_attachment_record,
        )
        .optional()
        .map_err(|error| format!("Failed to read AI attachment before delete: {error}"))?;

    if record.is_some() {
        connection
            .execute(
                "DELETE FROM ai_attachments WHERE id = ?1",
                params![attachment_id],
            )
            .map_err(|error| format!("Failed to delete AI attachment: {error}"))?;
    }

    Ok(record)
}

pub(crate) fn create_run(
    connection: &Connection,
    state: &AiConversationStoreState,
    options: CreateRunOptions,
) -> Result<AiRunRecord, String> {
    let id = next_store_id(state, "run");
    let now = now_timestamp_ms();
    connection
        .execute(
            "
            INSERT INTO ai_runs (
              id, conversation_id, user_message_id, assistant_message_id, tool, provider_host, model, stage,
              shell_mode, status, request_meta_json, prompt_template_snapshot_json, execution_plan_snapshot_json,
              validation_errors_json, partial_output, reasoning_output, artifact_candidate, repair_attempted,
              artifact_applied, error, created_at, updated_at, completed_at
            ) VALUES (?1, ?2, ?3, NULL, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, NULL, '', '', '', ?13, 0, '', ?14, ?14, NULL)
            ",
            params![
                id,
                options.conversation_id,
                options.user_message_id,
                options.tool.as_str(),
                options.provider_host,
                options.model,
                options.stage,
                options.shell_mode,
                options.status,
                json_to_string(options.request_meta.as_ref())?,
                json_to_string(options.prompt_template_snapshot.as_ref())?,
                json_to_string(options.execution_plan_snapshot.as_ref())?,
                if options.repair_attempted { 1 } else { 0 },
                now
            ],
        )
        .map_err(|error| format!("Failed to create AI run: {error}"))?;
    touch_conversation(connection, &options.conversation_id, None)?;
    get_run(connection, &id)
}

pub(crate) fn get_run(connection: &Connection, run_id: &str) -> Result<AiRunRecord, String> {
    let mut statement = connection
        .prepare(
            "
            SELECT id, conversation_id, user_message_id, assistant_message_id, tool, provider_host, model, stage,
                   shell_mode, status, request_meta_json, prompt_template_snapshot_json, execution_plan_snapshot_json,
                   validation_errors_json, partial_output, reasoning_output, artifact_candidate, repair_attempted,
                   artifact_applied, error, created_at, updated_at, completed_at
            FROM ai_runs
            WHERE id = ?1
            ",
        )
        .map_err(|error| format!("Failed to prepare AI run query: {error}"))?;
    let mut rows = statement
        .query(params![run_id])
        .map_err(|error| format!("Failed to query AI run: {error}"))?;
    let Some(row) = rows
        .next()
        .map_err(|error| format!("Failed to step AI run row: {error}"))?
    else {
        return Err("AI run was not found.".into());
    };
    parse_run_record(row)
}

pub(crate) fn finalize_run(
    connection: &Connection,
    options: FinalizeRunOptions,
) -> Result<AiRunRecord, String> {
    let now = now_timestamp_ms();
    connection
        .execute(
            "
            UPDATE ai_runs
            SET status = ?2,
                partial_output = ?3,
                reasoning_output = ?4,
                artifact_candidate = ?5,
                error = ?6,
                validation_errors_json = ?7,
                artifact_applied = ?8,
                assistant_message_id = COALESCE(?9, assistant_message_id),
                updated_at = ?10,
                completed_at = ?10
            WHERE id = ?1
            ",
            params![
                options.run_id,
                options.status,
                options.partial_output,
                options.reasoning_output,
                options.artifact_candidate,
                options.error,
                json_to_string(options.validation_errors.as_ref())?,
                if options.artifact_applied { 1 } else { 0 },
                options.assistant_message_id,
                now
            ],
        )
        .map_err(|error| format!("Failed to finalize AI run: {error}"))?;
    get_run(connection, &options.run_id)
}

pub(crate) fn set_run_assistant_message(
    connection: &Connection,
    run_id: &str,
    assistant_message_id: &str,
) -> Result<(), String> {
    let now = now_timestamp_ms();
    connection
        .execute(
            "
            UPDATE ai_runs
            SET assistant_message_id = ?2, updated_at = ?3
            WHERE id = ?1
            ",
            params![run_id, assistant_message_id, now],
        )
        .map_err(|error| format!("Failed to link AI assistant message to run: {error}"))?;
    Ok(())
}

pub(crate) fn create_artifact_version(
    connection: &Connection,
    state: &AiConversationStoreState,
    options: CreateArtifactVersionOptions<'_>,
) -> Result<AiArtifactVersion, String> {
    let id = next_store_id(state, "ver");
    let now = now_timestamp_ms();
    connection
        .execute(
            "
            INSERT INTO ai_artifact_versions (
              id, conversation_id, run_id, tool, content, canonical_content, valid, validation_error, validation_summary_json, applied, created_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
            ",
            params![
                id,
                options.conversation_id,
                options.run_id,
                options.tool,
                options.content,
                options.canonical_content,
                if options.valid { 1 } else { 0 },
                options.validation_error,
                json_to_string(options.validation_summary.as_ref())?,
                if options.applied { 1 } else { 0 },
                now
            ],
        )
        .map_err(|error| format!("Failed to create AI artifact version: {error}"))?;
    touch_conversation(connection, options.conversation_id, None)?;
    get_artifact_version(connection, &id)
}

pub(crate) fn get_artifact_version(
    connection: &Connection,
    version_id: &str,
) -> Result<AiArtifactVersion, String> {
    connection
        .query_row(
            "
            SELECT id, conversation_id, run_id, tool, content, canonical_content, valid, validation_error, validation_summary_json, applied, created_at
            FROM ai_artifact_versions
            WHERE id = ?1
            ",
            params![version_id],
            |row| parse_artifact_version(row).map_err(|error| {
                rusqlite::Error::FromSqlConversionFailure(
                    0,
                    rusqlite::types::Type::Text,
                    Box::new(std::io::Error::new(std::io::ErrorKind::InvalidData, error)),
                )
            }),
        )
        .map_err(|error| format!("Failed to read AI artifact version: {error}"))
}

pub(crate) fn list_versions(
    connection: &Connection,
    conversation_id: &str,
) -> Result<Vec<AiArtifactVersion>, String> {
    let mut statement = connection
        .prepare(
            "
            SELECT id, conversation_id, run_id, tool, content, canonical_content, valid, validation_error, validation_summary_json, applied, created_at
            FROM ai_artifact_versions
            WHERE conversation_id = ?1
            ORDER BY created_at DESC
            ",
        )
        .map_err(|error| format!("Failed to prepare AI versions query: {error}"))?;
    let rows = statement
        .query_map(params![conversation_id], |row| {
            parse_artifact_version(row).map_err(|error| {
                rusqlite::Error::FromSqlConversionFailure(
                    0,
                    rusqlite::types::Type::Text,
                    Box::new(std::io::Error::new(std::io::ErrorKind::InvalidData, error)),
                )
            })
        })
        .map_err(|error| format!("Failed to query AI versions: {error}"))?;
    let mut versions = Vec::new();
    for row in rows {
        versions.push(row.map_err(|error| format!("Failed to read AI version row: {error}"))?);
    }
    Ok(versions)
}

pub(crate) fn mark_version_applied(
    connection: &Connection,
    version_id: &str,
) -> Result<AiArtifactVersion, String> {
    let now = now_timestamp_ms();
    let version = get_artifact_version(connection, version_id)?;
    connection
        .execute(
            "
            UPDATE ai_artifact_versions
            SET applied = 1
            WHERE id = ?1
            ",
            params![version_id],
        )
        .map_err(|error| format!("Failed to mark AI version as applied: {error}"))?;
    touch_conversation(connection, &version.conversation_id, Some(now))?;
    get_artifact_version(connection, version_id)
}

fn list_messages(
    connection: &Connection,
    conversation_id: &str,
) -> Result<Vec<AiConversationMessage>, String> {
    let mut statement = connection
        .prepare(
            "
            SELECT id, conversation_id, run_id, role, text, reasoning, error, created_at
            FROM ai_messages
            WHERE conversation_id = ?1
            ORDER BY created_at ASC
            ",
        )
        .map_err(|error| format!("Failed to prepare AI messages query: {error}"))?;
    let rows = statement
        .query_map(params![conversation_id], |row| {
            Ok(AiConversationMessage {
                id: row.get("id")?,
                conversation_id: row.get("conversation_id")?,
                run_id: row.get("run_id")?,
                role: row.get("role")?,
                text: row.get("text")?,
                reasoning: row.get("reasoning")?,
                error: row.get("error")?,
                attachments: Vec::new(),
                created_at: row.get("created_at")?,
            })
        })
        .map_err(|error| format!("Failed to query AI messages: {error}"))?;
    let mut messages = Vec::new();
    for row in rows {
        let mut message = row.map_err(|error| format!("Failed to read AI message row: {error}"))?;
        message.attachments = list_attachments_for_message(connection, &message.id)?;
        messages.push(message);
    }
    Ok(messages)
}

fn list_runs(connection: &Connection, conversation_id: &str) -> Result<Vec<AiRunRecord>, String> {
    let mut statement = connection
        .prepare(
            "
            SELECT id, conversation_id, user_message_id, assistant_message_id, tool, provider_host, model, stage,
                   shell_mode, status, request_meta_json, prompt_template_snapshot_json, execution_plan_snapshot_json,
                   validation_errors_json, partial_output, reasoning_output, artifact_candidate, repair_attempted,
                   artifact_applied, error, created_at, updated_at, completed_at
            FROM ai_runs
            WHERE conversation_id = ?1
            ORDER BY created_at DESC
            ",
        )
        .map_err(|error| format!("Failed to prepare AI runs query: {error}"))?;
    let mut rows = statement
        .query(params![conversation_id])
        .map_err(|error| format!("Failed to query AI runs: {error}"))?;
    let mut runs = Vec::new();
    while let Some(row) = rows
        .next()
        .map_err(|error| format!("Failed to step AI run rows: {error}"))?
    {
        runs.push(parse_run_record(row)?);
    }
    Ok(runs)
}

pub(crate) fn get_conversation_detail(
    connection: &Connection,
    conversation_id: &str,
) -> Result<AiConversationDetail, String> {
    Ok(AiConversationDetail {
        conversation: get_conversation_summary(connection, conversation_id)?,
        messages: list_messages(connection, conversation_id)?,
        runs: list_runs(connection, conversation_id)?,
        versions: list_versions(connection, conversation_id)?,
    })
}

pub(crate) fn touch_conversation(
    connection: &Connection,
    conversation_id: &str,
    last_message_at: Option<i64>,
) -> Result<(), String> {
    let now = now_timestamp_ms();
    connection
        .execute(
            "
            UPDATE ai_conversations
            SET updated_at = ?2,
                last_message_at = COALESCE(?3, last_message_at)
            WHERE id = ?1
            ",
            params![conversation_id, now, last_message_at],
        )
        .map_err(|error| format!("Failed to touch AI conversation: {error}"))?;
    Ok(())
}
