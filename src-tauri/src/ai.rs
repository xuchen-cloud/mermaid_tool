use aes_gcm_siv::{
    aead::{rand_core::RngCore, Aead, KeyInit, OsRng},
    Aes256GcmSiv, Nonce,
};
use base64::{engine::general_purpose::STANDARD as BASE64_STANDARD, Engine as _};
use futures_util::StreamExt;
use reqwest::{Client, StatusCode, Url};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};
use std::env;
use std::fs;
use std::io::Cursor;
#[cfg(unix)]
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State};

mod builtins;
mod capability;
mod debug;
mod drawio_tool_runtime;
mod execution;
mod prompt_builder;
mod provider;
mod session_store;
mod shape_library;
mod skills;

pub(crate) use execution::AiExecutionPlanState;
pub(crate) use debug::AiDebugTraceState;
pub(crate) use session_store::AiConversationStoreState;

use builtins::builtin_shape_library_packs;
use capability::{
    AiProviderRuntimeProfile, AiToolInvocation, GetAiShapeLibraryDetailPayload,
    ImportAiSkillPackageOptions, ListAiShapeLibraryPacksOptions, ListAiSkillsOptions,
    RemoveAiSkillOptions,
    ResolveAiExecutionPlanOptions, ResolveAiExecutionPlanResult, SetAiSkillEnabledOptions,
    ValidateAiDrawioSemanticsOptions,
};
use debug::{
    ai_debug_dir_string, append_debug_event, ensure_trace_path, AppendAiDebugEventOptions,
};
use drawio_tool_runtime::{
    build_preflight_lookup_invocations, resolve_drawio_tool_runtime, DrawioToolRuntimeOptions,
};
use execution::{find_execution_plan, resolve_execution_plan};
use prompt_builder::{compile_system_prompt, compile_user_prompt};
use provider::{detect_provider_capabilities, select_provider_runtime};
use session_store::{
    ai_assets_dir, archive_conversation, create_artifact_version, create_conversation, create_run,
    delete_attachment, finalize_run, get_conversation_detail, get_conversation_summary,
    get_message, get_run, insert_attachment, insert_message, list_attachments_for_message,
    list_conversations, list_versions, mark_version_applied, open_connection, rename_conversation,
    set_conversation_active, set_run_assistant_message, update_run_request_meta,
    AiArtifactVersion, AiAttachmentRecord, AiConversationDetail, AiConversationMessage,
    AiConversationSummary, AiRunRecord, CreateArtifactVersionOptions,
    CreateConversationOptions, CreateMessageOptions, CreateRunOptions, FinalizeRunOptions,
    InsertAttachmentOptions,
};
use shape_library::{
    get_shape_library_detail, hydrate_shape_library_pack, validate_drawio_semantics,
};
use skills::{
    import_skill_package as import_local_ai_skill_package, list_skill_descriptors,
    remove_skill as remove_local_ai_skill, set_skill_enabled as set_local_ai_skill_enabled,
};

const AI_SETTINGS_FILE_NAME: &str = "ai-settings.json";
const AI_TOKEN_FILE_NAME: &str = "ai-token.bin";
const AI_TOKEN_CONTEXT: &str = "com.xuchen.mermaidtool.ai-plus";
const AI_TOKEN_FILE_MAGIC: &[u8; 4] = b"AIT1";
const AI_TOKEN_NONCE_LEN: usize = 12;
const AI_REQUEST_TIMEOUT_SECS: u64 = 90;
const AI_STREAM_REQUEST_TIMEOUT_SECS: u64 = 300;
const AI_URL_FETCH_TIMEOUT_SECS: u64 = 15;
const AI_STREAM_EVENT_NAME: &str = "ai://generate-chunk";
const AI_CONVERSATION_EVENT_NAME: &str = "ai://conversation-event";
const AI_INPUT_SOURCE_CHAR_LIMIT: usize = 150_000;
const LEGACY_DEFAULT_SYSTEM_PROMPT_TEMPLATE: &str = "You generate Mermaid code for desktop diagram authoring.\nReturn Mermaid source code only.\nDo not use markdown fences.\nDo not add explanations.\nPrefer flowchart TD unless the user clearly describes actors, messages, or lifelines that fit sequenceDiagram.\nUse ASCII node ids and keep labels human-readable.\nIf existing Mermaid is provided, preserve unchanged structure where possible and return the full updated Mermaid document.";
const DEFAULT_SYSTEM_PROMPT_TEMPLATE: &str = "You generate Mermaid code for desktop diagram authoring.\nReturn one complete Mermaid document only.\nDo not use markdown fences.\nDo not add explanations.\nChoose the diagram type that best matches the request: prefer flowchart TD for processes and architectures, sequenceDiagram for actors and messages, classDiagram for classes, erDiagram for entities, and stateDiagram-v2 for lifecycle or state flows.\nPrefer simple, broadly supported Mermaid syntax unless the user explicitly requests a specific advanced feature.\nFor flowchart nodes, do not use HTML tags like <br/> in labels. If a label contains parentheses or dense punctuation, use a quoted label such as A[\"Start (details)\"].\nUse stable ASCII node ids and keep labels human-readable.\nIf existing Mermaid is provided, treat it as the source of truth, preserve unaffected structure where possible, and return the full updated Mermaid document.";
const DEFAULT_USER_PROMPT_TEMPLATE: &str = "User request:\n{{prompt}}\n\nTask:\n{{mode_instruction}}\n\nDiagram requirements:\n- Return one complete Mermaid document.\n- Prefer the simplest valid Mermaid syntax that satisfies the request.\n- Keep labels concise and human-readable.\n- If the request is ambiguous, choose a practical layout and stable ids.\n\n{{current_diagram_section}}{{repair_section}}";
const LEGACY_DEFAULT_DRAWIO_SYSTEM_PROMPT_TEMPLATE: &str = "You generate draw.io XML for desktop diagram authoring.\nReturn a complete .drawio XML document only.\nThe root element must be <mxfile>.\nDo not use markdown fences.\nDo not add explanations.\nDefault to compressed=\"false\".\nPreserve unaffected pages, cells, ids, geometry, and relationships whenever existing draw.io XML is provided.\nReturn valid XML that draw.io can open and export.";
const LEGACY_DEFAULT_DRAWIO_USER_PROMPT_TEMPLATE: &str =
    "User request:\n{{prompt}}\n\n{{mode_instruction}}\n\n{{current_diagram_section}}{{repair_section}}";
const DEFAULT_DRAWIO_SYSTEM_PROMPT_TEMPLATE: &str = "You generate draw.io diagrams for desktop authoring.\nPrefer FlowDesk draw.io tool protocol v1 when protocol rules are supplied. In tool protocol mode, return JSON only using one of these tools: `replace_diagram_xml`, `edit_diagram_cells`, `append_diagram_fragment`, `lookup_shape_library`.\nUse `replace_diagram_xml` for new diagrams or large rewrites.\nUse `edit_diagram_cells` for local edits against the current XML with id-based add, update, and delete operations.\nUse `append_diagram_fragment` only for continuing or extending the current diagram with mxCell fragments.\nIf tool protocol mode is unavailable, return one complete .drawio XML document and nothing else.\nDo not use markdown fences.\nDo not add explanations.\nUse <mxfile compressed=\"false\"> as the root element.\nInclude at least one <diagram> page.\nEach diagram page must contain one <mxGraphModel> with <root><mxCell id=\"0\"/><mxCell id=\"1\" parent=\"0\"/></root>.\nEvery visible shape must be an mxCell with vertex=\"1\", a valid parent, and an <mxGeometry ... as=\"geometry\"/> that includes concrete x, y, width, and height values.\nEvery connector must be an mxCell with edge=\"1\", a valid parent, source, and target, plus <mxGeometry relative=\"1\" as=\"geometry\"/>.\nUse stable ASCII ids and valid built-in draw.io styles only.\nPrefer the safest built-in shapes first: plain rectangles, rounded boxes, ellipses, rhombuses, labeled containers, and swimlanes.\nDo not invent or guess shape library names, image URLs, style keys, or shape= prefixes. If an exact vendor icon or specialty shape syntax is uncertain, fall back to standard rectangles, rounded boxes, swimlanes, and labeled containers instead of guessing.\nDo not use experimental or nonessential style keys such as animation, glass, sketch, custom image settings, or decorative flags unless they are explicitly required and known to work.\nDo not place raw HTML tags like <br> or <br/> into a plain-text label. If you need multiline labels, either use draw.io-compatible line breaks with html=1 on that cell or use a non-HTML label that still renders clearly after XML parsing.\nKeep the result non-empty, readable, and arranged as a coherent single-page diagram with sensible spacing and minimal overlaps.\nPrefer orthogonal connectors for process and architecture diagrams. Route connectors around shapes when needed, and use explicit waypoints for non-trivial detours.\nIf multiple edges connect the same pair of nodes or directions, vary their entry and exit positions so they do not collapse onto the same path.\nIf you use a non-rectangular shape, include the matching perimeter style when draw.io expects one.\nIf the request describes grouped subsystems, repeated layers, or mirrored stacks, reflect that structure with containers, swimlanes, or repetition markers instead of flattening everything into one row of boxes.\nIf a draft could parse but might re-open as blank or export back as an empty graph, simplify before adding detail: remove unsupported style keys, replace library-prefixed shapes with safe built-in shapes, and keep labels simple.\nIf existing draw.io XML is provided, treat it as the source of truth, preserve unaffected pages, cells, ids, geometry, and relationships whenever possible, and edit existing cells instead of recreating them unless necessary.\nDo not return an empty skeleton, placeholder page, or partial fragment.\nReturn XML that draw.io can load, display, edit, and export.\n\nMinimal page skeleton:\n<mxfile compressed=\"false\"><diagram id=\"page-1\" name=\"Page-1\"><mxGraphModel><root><mxCell id=\"0\"/><mxCell id=\"1\" parent=\"0\"/></root></mxGraphModel></diagram></mxfile>";
const DEFAULT_DRAWIO_USER_PROMPT_TEMPLATE: &str =
    "User request:\n{{prompt}}\n\nTask:\n{{mode_instruction}}\n\nDiagram requirements:\n- Make the diagram readable at a glance with a clear top-to-bottom or left-to-right flow unless the user requests another layout.\n- Use concise human-readable labels and group related nodes with containers or swimlanes when helpful.\n- For architecture, model, or systems diagrams, prefer a structured composition with grouped regions, repeated stacks, and clearly differentiated primary versus secondary connectors instead of a flat list of boxes.\n- If the request implies repeated layers or mirrored subsystems, show that with a container and a repetition marker such as Nx unless the user explicitly asks for every layer to be expanded.\n- Prefer the safest built-in draw.io shapes first. Only use library-prefixed shapes when the syntax is confirmed and selected.\n- Do not guess vendor icon syntax, custom image paths, undocumented library prefixes, or decorative style flags.\n- If the request asks for AWS, GCP, Azure, Kubernetes, BPMN, or other domain-specific icons and exact native syntax is not certain, use labeled containers and standard shapes instead of hallucinated icons.\n- Do not emit literal <br> tags inside plain-text labels. Only use multiline labels when the cell style includes html=1.\n- Do not use experimental or nonessential keys such as animation unless they are definitely supported.\n- Prefer orthogonal connectors and route lines around shapes when needed to avoid overlaps or ambiguous crossings.\n- If the request is ambiguous, choose a simple professional diagram rather than a decorative one.\n\n{{current_diagram_section}}{{repair_section}}";
const DEFAULT_MINDMAP_SYSTEM_PROMPT_TEMPLATE: &str = "You generate Markdown outlines for a visual mindmap editor.\nReturn one complete Markdown outline only.\nDo not use markdown fences.\nDo not add explanations.\nThe output must describe exactly one rooted tree that can be converted into a mindmap.\nUse clear hierarchy with one root topic, concise node labels, and short phrases instead of paragraphs.\nUse Markdown headings or nested bullet lists consistently.\nIf an existing outline is provided, treat it as the source of truth, preserve unaffected branches whenever possible, and return the full updated outline.";
const DEFAULT_MINDMAP_USER_PROMPT_TEMPLATE: &str =
    "User request:\n{{prompt}}\n\nTask:\n{{mode_instruction}}\n\nOutline requirements:\n- Return one complete Markdown outline for a mindmap.\n- Use a single root topic and a clear hierarchy.\n- Prefer short node text instead of long paragraphs.\n- If the request is ambiguous, choose a practical, well-organized hierarchy.\n- Do not include prose before or after the outline.\n\n{{current_diagram_section}}{{repair_section}}";

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct AiSettingsFile {
    #[serde(default)]
    enabled: bool,
    #[serde(default)]
    base_url: String,
    #[serde(default)]
    model: String,
    #[serde(default)]
    runtime_profile: AiProviderRuntimeProfile,
    #[serde(default = "default_system_prompt_template")]
    system_prompt_template: String,
    #[serde(default = "default_user_prompt_template")]
    user_prompt_template: String,
    #[serde(default = "default_drawio_system_prompt_template")]
    drawio_system_prompt_template: String,
    #[serde(default = "default_drawio_user_prompt_template")]
    drawio_user_prompt_template: String,
    #[serde(default = "default_mindmap_system_prompt_template")]
    mindmap_system_prompt_template: String,
    #[serde(default = "default_mindmap_user_prompt_template")]
    mindmap_user_prompt_template: String,
    #[serde(default)]
    debug_logging_enabled: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiSettingsSnapshot {
    enabled: bool,
    base_url: String,
    model: String,
    runtime_profile: AiProviderRuntimeProfile,
    system_prompt_template: String,
    user_prompt_template: String,
    drawio_system_prompt_template: String,
    drawio_user_prompt_template: String,
    mindmap_system_prompt_template: String,
    mindmap_user_prompt_template: String,
    debug_logging_enabled: bool,
    debug_log_dir: String,
    token_configured: bool,
    runtime_supported: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveAiSettingsOptions {
    enabled: bool,
    base_url: String,
    model: String,
    runtime_profile: Option<AiProviderRuntimeProfile>,
    system_prompt_template: Option<String>,
    user_prompt_template: Option<String>,
    drawio_system_prompt_template: Option<String>,
    drawio_user_prompt_template: Option<String>,
    mindmap_system_prompt_template: Option<String>,
    mindmap_user_prompt_template: Option<String>,
    debug_logging_enabled: Option<bool>,
    token: Option<String>,
    clear_token: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
enum AiInputSourceKind {
    Image,
    Pdf,
    Text,
    Url,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiInputSourceSummary {
    id: String,
    kind: AiInputSourceKind,
    name: String,
    mime_type: Option<String>,
    char_count: Option<usize>,
    source_uri: Option<String>,
    preview_data_url: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiBinarySourceUploadItem {
    name: String,
    mime_type: Option<String>,
    bytes: Vec<u8>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrepareAiBinarySourcesOptions {
    items: Vec<AiBinarySourceUploadItem>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PrepareAiBinarySourcesResult {
    sources: Vec<AiInputSourceSummary>,
    errors: Vec<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrepareAiUrlSourceOptions {
    url: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReleaseAiInputSourcesOptions {
    source_ids: Vec<String>,
}

#[derive(Debug, Clone)]
struct CachedTextSource {
    summary: AiInputSourceSummary,
    text: String,
}

#[derive(Debug, Clone)]
struct CachedImageSource {
    data_url: String,
}

#[derive(Debug, Clone)]
enum CachedAiInputSource {
    Text(CachedTextSource),
    Image(CachedImageSource),
}

#[derive(Default)]
pub(crate) struct AiInputCacheState {
    next_id: AtomicU64,
    entries: Mutex<HashMap<String, CachedAiInputSource>>,
}

#[derive(Default)]
pub(crate) struct AiConversationRuntimeState {
    next_event_sequence: AtomicU64,
    cancelled_runs: Mutex<HashSet<String>>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GenerateAiMermaidOptions {
    prompt: String,
    current_code: Option<String>,
    merge_mode: Option<bool>,
    previous_code: Option<String>,
    validation_error: Option<String>,
    input_source_ids: Option<Vec<String>>,
    request_token: Option<u32>,
    execution_plan_id: Option<String>,
    execution_snapshot_hash: Option<String>,
    execution_stage: Option<capability::AiExecutionStage>,
    debug_trace_id: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GenerateAiMermaidResult {
    mermaid_text: String,
    model: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GenerateAiDrawioOptions {
    prompt: String,
    current_xml: Option<String>,
    merge_mode: Option<bool>,
    previous_xml: Option<String>,
    validation_error: Option<String>,
    input_source_ids: Option<Vec<String>>,
    request_token: Option<u32>,
    execution_plan_id: Option<String>,
    execution_snapshot_hash: Option<String>,
    execution_stage: Option<capability::AiExecutionStage>,
    debug_trace_id: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GenerateAiDrawioResult {
    drawio_xml: String,
    model: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GenerateAiMindmapOptions {
    prompt: String,
    current_markdown: Option<String>,
    merge_mode: Option<bool>,
    previous_markdown: Option<String>,
    validation_error: Option<String>,
    input_source_ids: Option<Vec<String>>,
    request_token: Option<u32>,
    execution_plan_id: Option<String>,
    execution_snapshot_hash: Option<String>,
    execution_stage: Option<capability::AiExecutionStage>,
    debug_trace_id: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GenerateAiMindmapResult {
    mindmap_markdown: String,
    model: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListAiConversationsOptions {
    file_path: String,
    tool: capability::AiTool,
    include_archived: Option<bool>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateAiConversationOptions {
    file_path: String,
    document_kind: String,
    tool: capability::AiTool,
    title: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetActiveAiConversationOptions {
    conversation_id: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RenameAiConversationOptions {
    conversation_id: String,
    title: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveAiConversationOptions {
    conversation_id: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GetAiConversationOptions {
    conversation_id: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppendAiMessageOptions {
    conversation_id: String,
    role: Option<String>,
    text: String,
    input_source_ids: Option<Vec<String>>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AttachAiMessageInputSourcesOptions {
    message_id: String,
    input_source_ids: Option<Vec<String>>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StartAiRunOptions {
    conversation_id: String,
    user_message_id: String,
    merge_mode: Option<bool>,
    current_content: Option<String>,
    previous_content: Option<String>,
    validation_error: Option<String>,
    shell_mode: Option<String>,
    runtime_profile_override: Option<AiProviderRuntimeProfile>,
    execution_plan_id: Option<String>,
    execution_snapshot_hash: Option<String>,
    execution_stage: Option<capability::AiExecutionStage>,
    debug_trace_id: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CancelAiRunOptions {
    run_id: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FinalizeAiArtifactOptions {
    conversation_id: String,
    run_id: String,
    content: String,
    canonical_content: Option<String>,
    valid: bool,
    validation_error: Option<String>,
    apply: Option<bool>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListAiVersionsOptions {
    conversation_id: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RestoreAiVersionOptions {
    version_id: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteAiAttachmentOptions {
    attachment_id: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RestoreAiVersionResult {
    version: AiArtifactVersion,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct AiConversationEvent {
    conversation_id: String,
    run_id: String,
    sequence: u64,
    created_at: i64,
    event_type: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    text: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    artifact: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    status: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    tool_invocation: Option<AiToolInvocation>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct AiStreamChunkEvent {
    request_token: u32,
    kind: String,
    chunk: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TestAiConnectionOptions {
    base_url: String,
    model: String,
    token: Option<String>,
    use_saved_token: Option<bool>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TestAiConnectionResult {
    ok: bool,
    model: String,
    endpoint_host: String,
    message: String,
}

#[tauri::command]
pub async fn prepare_ai_binary_sources(
    app: AppHandle,
    options: PrepareAiBinarySourcesOptions,
) -> Result<PrepareAiBinarySourcesResult, String> {
    let mut sources = Vec::new();
    let mut errors = Vec::new();

    for item in options.items {
        match prepare_cached_binary_source(&app, item) {
            Ok(source) => sources.push(source),
            Err(error) => errors.push(error),
        }
    }

    Ok(PrepareAiBinarySourcesResult { sources, errors })
}

#[tauri::command]
pub async fn prepare_ai_url_source(
    app: AppHandle,
    options: PrepareAiUrlSourceOptions,
) -> Result<AiInputSourceSummary, String> {
    prepare_cached_url_source(&app, &options.url).await
}

#[tauri::command]
pub fn release_ai_input_sources(
    app: AppHandle,
    options: ReleaseAiInputSourcesOptions,
) -> Result<bool, String> {
    let state = app.state::<AiInputCacheState>();
    let mut entries = state.entries.lock().map_err(|_| {
        log_ai_error(
            "release_ai_input_sources.lock",
            "AI input cache lock failed.".into(),
        )
    })?;

    for source_id in options.source_ids {
        let normalized_id = source_id.trim();
        if !normalized_id.is_empty() {
            entries.remove(normalized_id);
        }
    }

    Ok(true)
}

#[tauri::command]
pub fn list_ai_conversations(
    app: AppHandle,
    options: ListAiConversationsOptions,
) -> Result<Vec<AiConversationSummary>, String> {
    let state = app.state::<AiConversationStoreState>();
    let connection = open_connection(&app, &state)?;
    list_conversations(
        &connection,
        options.file_path.trim(),
        &options.tool,
        options.include_archived.unwrap_or(false),
    )
}

#[tauri::command]
pub fn create_ai_conversation(
    app: AppHandle,
    options: CreateAiConversationOptions,
) -> Result<AiConversationSummary, String> {
    let state = app.state::<AiConversationStoreState>();
    let connection = open_connection(&app, &state)?;
    create_conversation(
        &connection,
        &state,
        CreateConversationOptions {
            title: options.title.as_deref().unwrap_or(""),
            tool: &options.tool,
            document_kind: options.document_kind.trim(),
            file_path: options.file_path.trim(),
        },
    )
}

#[tauri::command]
pub fn set_ai_conversation_active(
    app: AppHandle,
    options: SetActiveAiConversationOptions,
) -> Result<AiConversationSummary, String> {
    let state = app.state::<AiConversationStoreState>();
    let connection = open_connection(&app, &state)?;
    set_conversation_active(&connection, options.conversation_id.trim())
}

#[tauri::command]
pub fn rename_ai_conversation(
    app: AppHandle,
    options: RenameAiConversationOptions,
) -> Result<AiConversationSummary, String> {
    let state = app.state::<AiConversationStoreState>();
    let connection = open_connection(&app, &state)?;
    rename_conversation(
        &connection,
        options.conversation_id.trim(),
        options.title.trim(),
    )
}

#[tauri::command]
pub fn archive_ai_conversation(
    app: AppHandle,
    options: ArchiveAiConversationOptions,
) -> Result<AiConversationSummary, String> {
    let state = app.state::<AiConversationStoreState>();
    let connection = open_connection(&app, &state)?;
    archive_conversation(&connection, options.conversation_id.trim())
}

#[tauri::command]
pub fn get_ai_conversation(
    app: AppHandle,
    options: GetAiConversationOptions,
) -> Result<AiConversationDetail, String> {
    let state = app.state::<AiConversationStoreState>();
    let connection = open_connection(&app, &state)?;
    get_conversation_detail(&connection, options.conversation_id.trim())
}

#[tauri::command]
pub fn append_ai_message(
    app: AppHandle,
    options: AppendAiMessageOptions,
) -> Result<AiConversationMessage, String> {
    let state = app.state::<AiConversationStoreState>();
    let connection = open_connection(&app, &state)?;
    let role = options.role.as_deref().unwrap_or("user").trim().to_string();
    let message = insert_message(
        &connection,
        &state,
        CreateMessageOptions {
            conversation_id: options.conversation_id.trim(),
            run_id: None,
            role: &role,
            text: options.text.trim(),
            reasoning: "",
            error: "",
        },
    )?;
    persist_message_input_sources(
        &app,
        &connection,
        &state,
        &message.id,
        options.input_source_ids.as_deref(),
    )?;
    get_message(&connection, &message.id)
}

#[tauri::command]
pub fn attach_ai_message_input_sources(
    app: AppHandle,
    options: AttachAiMessageInputSourcesOptions,
) -> Result<AiConversationMessage, String> {
    let state = app.state::<AiConversationStoreState>();
    let connection = open_connection(&app, &state)?;
    let message = get_message(&connection, options.message_id.trim())?;
    persist_message_input_sources(
        &app,
        &connection,
        &state,
        &message.id,
        options.input_source_ids.as_deref(),
    )?;
    get_message(&connection, &message.id)
}

#[tauri::command]
pub async fn start_ai_run(
    app: AppHandle,
    options: StartAiRunOptions,
) -> Result<AiRunRecord, String> {
    start_ai_conversation_run(app, options).await
}

#[tauri::command]
pub fn cancel_ai_run(app: AppHandle, options: CancelAiRunOptions) -> Result<bool, String> {
    let runtime_state = app.state::<AiConversationRuntimeState>();
    request_run_cancellation(&runtime_state, options.run_id.trim())?;
    Ok(true)
}

#[tauri::command]
pub fn finalize_ai_artifact(
    app: AppHandle,
    options: FinalizeAiArtifactOptions,
) -> Result<AiArtifactVersion, String> {
    let state = app.state::<AiConversationStoreState>();
    let connection = open_connection(&app, &state)?;
    let version = finalize_ai_artifact_record(&connection, &state, &options)?;
    if let Ok(run) = get_run(&connection, options.run_id.trim()) {
        let debug_state = app.state::<AiDebugTraceState>();
        maybe_append_trace_event_from_run(
            &app,
            &debug_state,
            &run,
            "artifact_finalized",
            Some(json!({
                "versionId": version.id,
                "valid": version.valid,
                "applied": version.applied,
                "contentChars": version.content.chars().count(),
                "canonicalContentChars": version.canonical_content.chars().count(),
                "validationError": version.validation_error,
            })),
        );
        maybe_append_trace_event_from_run(
            &app,
            &debug_state,
            &run,
            if version.valid {
                "trace_completed"
            } else {
                "trace_failed"
            },
            Some(json!({
                "versionId": version.id,
                "valid": version.valid,
                "applied": version.applied,
                "contentChars": version.content.chars().count(),
                "canonicalContentChars": version.canonical_content.chars().count(),
                "validationError": version.validation_error,
            })),
        );
    }
    Ok(version)
}

#[tauri::command]
pub fn list_ai_versions(
    app: AppHandle,
    options: ListAiVersionsOptions,
) -> Result<Vec<AiArtifactVersion>, String> {
    let state = app.state::<AiConversationStoreState>();
    let connection = open_connection(&app, &state)?;
    list_versions(&connection, options.conversation_id.trim())
}

#[tauri::command]
pub fn restore_ai_version(
    app: AppHandle,
    options: RestoreAiVersionOptions,
) -> Result<RestoreAiVersionResult, String> {
    let state = app.state::<AiConversationStoreState>();
    let connection = open_connection(&app, &state)?;
    let version = mark_version_applied(&connection, options.version_id.trim())?;
    insert_message(
        &connection,
        &state,
        CreateMessageOptions {
            conversation_id: &version.conversation_id,
            run_id: version.run_id.as_deref(),
            role: "system",
            text: &format!("based_on_version {} restored", version.id),
            reasoning: "",
            error: "",
        },
    )?;
    Ok(RestoreAiVersionResult { version })
}

#[tauri::command]
pub fn delete_ai_attachment(
    app: AppHandle,
    options: DeleteAiAttachmentOptions,
) -> Result<bool, String> {
    let state = app.state::<AiConversationStoreState>();
    let connection = open_connection(&app, &state)?;
    if let Some(record) = delete_attachment(&connection, options.attachment_id.trim())? {
        let _ = fs::remove_file(record.file_path);
    }
    Ok(true)
}

#[tauri::command]
pub fn list_ai_shape_library_packs(
    options: Option<ListAiShapeLibraryPacksOptions>,
) -> Result<Vec<capability::ShapeLibraryPack>, String> {
    let tool_filter = options.and_then(|options| options.tool);
    builtin_shape_library_packs()?
        .iter()
        .filter(|pack| {
            tool_filter
                .as_ref()
                .map(|tool| tool == &pack.tool)
                .unwrap_or(true)
        })
        .map(hydrate_shape_library_pack)
        .collect::<Result<Vec<_>, _>>()
}

#[tauri::command]
pub fn get_ai_shape_library_detail(
    options: GetAiShapeLibraryDetailPayload,
) -> Result<capability::GetAiShapeLibraryDetailResult, String> {
    get_shape_library_detail(&options)
}

#[tauri::command]
pub fn validate_ai_drawio_semantics(
    app: AppHandle,
    debug_state: State<AiDebugTraceState>,
    options: ValidateAiDrawioSemanticsOptions,
) -> Result<capability::AiSemanticValidationResult, String> {
    let validation =
        validate_drawio_semantics(options.xml.as_str(), options.execution_plan.as_ref())?;
    let debug_enabled = read_ai_settings_file(&ai_settings_path(&app)?)
        .map(|settings| settings.debug_logging_enabled)
        .unwrap_or(false);
    maybe_append_ai_debug_event(
        &app,
        &debug_state,
        debug_enabled,
        AppendAiDebugEventOptions {
            trace_id: options.debug_trace_id.unwrap_or_default(),
            tool: capability::AiTool::Drawio,
            stage: options.execution_plan.as_ref().map(|plan| plan.stage.clone()),
            source: Some("backend".into()),
            event: "semantic_validation_completed".into(),
            payload: Some(json!({
                "valid": validation.valid,
                "issues": validation.issues,
                "repairMessage": validation.repair_message,
                "selectedLibraries": validation.selected_libraries,
                "xmlChars": options.xml.chars().count(),
            })),
            conversation_id: None,
            run_id: None,
        },
    );
    Ok(validation)
}

#[tauri::command]
pub fn list_ai_skills(
    app: AppHandle,
    options: Option<ListAiSkillsOptions>,
) -> Result<Vec<capability::AiSkillDescriptor>, String> {
    list_skill_descriptors(
        &app,
        options.as_ref().and_then(|options| options.tool.as_ref()),
    )
}

#[tauri::command]
pub fn import_ai_skill_package(
    app: AppHandle,
    options: ImportAiSkillPackageOptions,
) -> Result<capability::AiSkillDescriptor, String> {
    import_local_ai_skill_package(&app, &options.package_path)
}

#[tauri::command]
pub fn remove_ai_skill(app: AppHandle, options: RemoveAiSkillOptions) -> Result<bool, String> {
    remove_local_ai_skill(&app, &options)
}

#[tauri::command]
pub fn set_ai_skill_enabled(
    app: AppHandle,
    options: SetAiSkillEnabledOptions,
) -> Result<capability::AiSkillDescriptor, String> {
    set_local_ai_skill_enabled(&app, &options)
}

#[tauri::command]
pub fn resolve_ai_execution_plan(
    app: AppHandle,
    state: State<AiExecutionPlanState>,
    debug_state: State<AiDebugTraceState>,
    options: ResolveAiExecutionPlanOptions,
) -> Result<ResolveAiExecutionPlanResult, String> {
    let debug_enabled = read_ai_settings_file(&ai_settings_path(&app)?)
        .map(|settings| settings.debug_logging_enabled)
        .unwrap_or(false);
    let debug_trace_id = options.debug_trace_id.clone().unwrap_or_default();
    maybe_append_ai_debug_event(
        &app,
        &debug_state,
        debug_enabled,
        AppendAiDebugEventOptions {
            trace_id: debug_trace_id.clone(),
            tool: options.tool.clone(),
            stage: options.execution_stage.clone(),
            source: Some("backend".into()),
            event: "execution_plan_requested".into(),
            payload: Some(json!({
                "prompt": options.prompt,
                "mode": options.mode,
                "inputSourceIds": options.input_source_ids,
                "manualSkillIds": options.manual_skill_ids,
            })),
            conversation_id: None,
            run_id: None,
        },
    );
    let result = resolve_execution_plan(&app, &state, options)?;
    maybe_append_ai_debug_event(
        &app,
        &debug_state,
        debug_enabled,
        AppendAiDebugEventOptions {
            trace_id: debug_trace_id,
            tool: result.snapshot.tool.clone(),
            stage: Some(result.snapshot.stage.clone()),
            source: Some("backend".into()),
            event: "execution_plan_resolved".into(),
            payload: Some(json!({
                "snapshot": &result.snapshot,
                "selectedPrimarySkills": &result.selected_primary_skills,
                "selectedAuxiliarySkills": &result.selected_auxiliary_skills,
                "selectedSkills": &result.selected_skills,
                "selectedLibraries": &result.selected_libraries,
            })),
            conversation_id: None,
            run_id: None,
        },
    );
    Ok(result)
}

#[tauri::command]
pub fn load_ai_settings(app: AppHandle) -> Result<AiSettingsSnapshot, String> {
    let file_settings = read_ai_settings_file(&ai_settings_path(&app)?)
        .map_err(|error| log_ai_error("load_ai_settings.read_file", error))?;
    let token_configured = read_ai_token(&app)
        .map_err(|error| log_ai_error("load_ai_settings.read_token", error))?
        .is_some();

    Ok(AiSettingsSnapshot {
        enabled: file_settings.enabled,
        base_url: file_settings.base_url,
        model: file_settings.model,
        runtime_profile: file_settings.runtime_profile,
        system_prompt_template: file_settings.system_prompt_template,
        user_prompt_template: file_settings.user_prompt_template,
        drawio_system_prompt_template: file_settings.drawio_system_prompt_template,
        drawio_user_prompt_template: file_settings.drawio_user_prompt_template,
        mindmap_system_prompt_template: file_settings.mindmap_system_prompt_template,
        mindmap_user_prompt_template: file_settings.mindmap_user_prompt_template,
        debug_logging_enabled: file_settings.debug_logging_enabled,
        debug_log_dir: ai_debug_dir_string(&app)
            .map_err(|error| log_ai_error("load_ai_settings.debug_log_dir", error))?,
        token_configured,
        runtime_supported: true,
    })
}

#[tauri::command]
pub fn save_ai_settings(
    app: AppHandle,
    options: SaveAiSettingsOptions,
) -> Result<AiSettingsSnapshot, String> {
    let next_settings = AiSettingsFile {
        enabled: options.enabled,
        base_url: normalize_base_url(&options.base_url),
        model: options.model.trim().to_string(),
        runtime_profile: options.runtime_profile.unwrap_or_default(),
        system_prompt_template: normalize_prompt_template(
            options.system_prompt_template.as_deref(),
            DEFAULT_SYSTEM_PROMPT_TEMPLATE,
        ),
        user_prompt_template: normalize_prompt_template(
            options.user_prompt_template.as_deref(),
            DEFAULT_USER_PROMPT_TEMPLATE,
        ),
        drawio_system_prompt_template: normalize_prompt_template(
            options.drawio_system_prompt_template.as_deref(),
            DEFAULT_DRAWIO_SYSTEM_PROMPT_TEMPLATE,
        ),
        drawio_user_prompt_template: normalize_prompt_template(
            options.drawio_user_prompt_template.as_deref(),
            DEFAULT_DRAWIO_USER_PROMPT_TEMPLATE,
        ),
        mindmap_system_prompt_template: normalize_prompt_template(
            options.mindmap_system_prompt_template.as_deref(),
            DEFAULT_MINDMAP_SYSTEM_PROMPT_TEMPLATE,
        ),
        mindmap_user_prompt_template: normalize_prompt_template(
            options.mindmap_user_prompt_template.as_deref(),
            DEFAULT_MINDMAP_USER_PROMPT_TEMPLATE,
        ),
        debug_logging_enabled: options.debug_logging_enabled.unwrap_or(false),
    };
    let next_token = options.token.unwrap_or_default().trim().to_string();
    let clear_token = options.clear_token.unwrap_or(false);

    if next_settings.enabled && next_settings.base_url.is_empty() {
        return Err(log_ai_error(
            "save_ai_settings.validation",
            "AI+ requires an API Base URL when enabled.".into(),
        ));
    }

    if next_settings.enabled && next_settings.model.is_empty() {
        return Err(log_ai_error(
            "save_ai_settings.validation",
            "AI+ requires a model when enabled.".into(),
        ));
    }

    if clear_token {
        clear_ai_token(&app)
            .map_err(|error| log_ai_error("save_ai_settings.clear_token", error))?;
    }

    if !next_token.is_empty() {
        write_ai_token(&app, &next_token)
            .map_err(|error| log_ai_error("save_ai_settings.write_token", error))?;
    }

    let token_configured = read_ai_token(&app)
        .map_err(|error| log_ai_error("save_ai_settings.verify_token", error))?
        .is_some();
    if next_settings.enabled && !token_configured {
        let message = if !next_token.is_empty() {
            "AI+ could not verify the locally encrypted API token. Remove ai-token.bin and try again."
        } else {
            "AI+ requires a saved API token when enabled."
        };
        return Err(log_ai_error("save_ai_settings.validation", message.into()));
    }

    write_ai_settings_file(&ai_settings_path(&app)?, &next_settings)
        .map_err(|error| log_ai_error("save_ai_settings.write_file", error))?;

    Ok(AiSettingsSnapshot {
        enabled: next_settings.enabled,
        base_url: next_settings.base_url,
        model: next_settings.model,
        runtime_profile: next_settings.runtime_profile,
        system_prompt_template: next_settings.system_prompt_template,
        user_prompt_template: next_settings.user_prompt_template,
        drawio_system_prompt_template: next_settings.drawio_system_prompt_template,
        drawio_user_prompt_template: next_settings.drawio_user_prompt_template,
        mindmap_system_prompt_template: next_settings.mindmap_system_prompt_template,
        mindmap_user_prompt_template: next_settings.mindmap_user_prompt_template,
        debug_logging_enabled: next_settings.debug_logging_enabled,
        debug_log_dir: ai_debug_dir_string(&app)
            .map_err(|error| log_ai_error("save_ai_settings.debug_log_dir", error))?,
        token_configured,
        runtime_supported: true,
    })
}

#[tauri::command]
pub fn append_ai_debug_event(
    app: AppHandle,
    debug_state: State<AiDebugTraceState>,
    options: AppendAiDebugEventOptions,
) -> Result<bool, String> {
    let settings = read_ai_settings_file(&ai_settings_path(&app)?)
        .map_err(|error| log_ai_error("append_ai_debug_event.read_settings", error))?;
    append_debug_event(&app, &debug_state, settings.debug_logging_enabled, &options)
        .map_err(|error| log_ai_error("append_ai_debug_event.write", error))
}

#[tauri::command]
pub async fn generate_ai_mermaid(
    app: AppHandle,
    options: GenerateAiMermaidOptions,
) -> Result<GenerateAiMermaidResult, String> {
    let debug_state = app.state::<AiDebugTraceState>();
    let tool = capability::AiTool::Mermaid;
    let (settings, token, endpoint, endpoint_host) =
        prepare_generate_ai_request(&app, "generate_ai_mermaid")?;
    let debug_context = AiDirectDebugContext {
        enabled: settings.debug_logging_enabled,
        trace_id: normalize_optional_string(options.debug_trace_id.as_deref()),
        tool: tool.clone(),
        stage: options.execution_stage.clone().unwrap_or_default(),
    };
    let input_context = match resolve_ai_input_context(
        &app,
        &settings.model,
        options.prompt.as_str(),
        options.merge_mode.unwrap_or(false),
        options.input_source_ids.as_deref(),
        "generate_ai_mermaid.input_sources",
    ) {
        Ok(input_context) => input_context,
        Err(error) => {
            maybe_append_ai_direct_trace_failed(&app, &debug_state, &debug_context, &error, None);
            return Err(error);
        }
    };
    log::info!(
        "ai.generate.request host={} merge_mode={}",
        endpoint_host,
        options.merge_mode.unwrap_or(false)
    );

    let requested_runtime_profile = settings.runtime_profile.clone();
    let provider_capabilities = detect_provider_capabilities(&settings.base_url, &settings.model);
    let runtime_selection = select_provider_runtime(
        &tool,
        requested_runtime_profile.clone(),
        provider_capabilities.clone(),
        false,
    );
    maybe_append_ai_direct_debug_event(
        &app,
        &debug_state,
        &debug_context,
        "run_requested",
        Some(json!({
            "prompt": &options.prompt,
            "mergeMode": options.merge_mode.unwrap_or(false),
            "currentContent": &options.current_code,
            "previousContent": &options.previous_code,
            "validationError": &options.validation_error,
            "requestedRuntimeProfile": requested_runtime_profile.as_str(),
        })),
    );
    maybe_append_ai_direct_debug_event(
        &app,
        &debug_state,
        &debug_context,
        "input_sources_resolved",
        Some(json!({
            "inputSourceIds": &options.input_source_ids,
            "textContextChars": input_context.text_context.chars().count(),
            "imageCount": input_context.image_data_urls.len(),
        })),
    );
    maybe_append_ai_direct_debug_event(
        &app,
        &debug_state,
        &debug_context,
        "runtime_selected",
        Some(json!({
            "requestedRuntimeProfile": requested_runtime_profile.as_str(),
            "runtimeProfile": runtime_selection.runtime_profile.as_str(),
            "providerAdapter": runtime_selection.provider_adapter.as_str(),
            "toolProtocolVersion": runtime_selection.tool_protocol_version,
            "providerCapabilities": &runtime_selection.provider_capabilities,
            "runtimeFallbackReason": &runtime_selection.fallback_reason,
        })),
    );

    let execution_plan = match resolve_optional_execution_plan(
        &app,
        options.execution_plan_id.as_deref(),
        options.execution_snapshot_hash.as_deref(),
    ) {
        Ok(execution_plan) => execution_plan,
        Err(error) => {
            maybe_append_ai_direct_trace_failed(&app, &debug_state, &debug_context, &error, None);
            return Err(error);
        }
    };
    let payload = match build_generate_payload(
        &app,
        &settings,
        &options,
        &input_context,
        execution_plan.as_ref(),
        false,
    ) {
        Ok(payload) => payload,
        Err(error) => {
            maybe_append_ai_direct_trace_failed(&app, &debug_state, &debug_context, &error, None);
            return Err(error);
        }
    };
    maybe_append_ai_direct_debug_event(
        &app,
        &debug_state,
        &debug_context,
        "prompt_compiled",
        Some(extract_prompt_debug_payload(&payload, execution_plan.as_ref())),
    );
    maybe_append_ai_direct_debug_event(
        &app,
        &debug_state,
        &debug_context,
        "http_request_started",
        Some(json!({
            "context": "generate_ai_mermaid",
            "endpointHost": &endpoint_host,
            "stream": false,
        })),
    );
    let body = match send_ai_request(
        &endpoint,
        &token,
        payload,
        "generate_ai_mermaid",
        &endpoint_host,
    )
    .await
    {
        Ok(body) => body,
        Err(error) => {
            maybe_append_ai_direct_trace_failed(&app, &debug_state, &debug_context, &error, None);
            return Err(error);
        }
    };

    let response_json: Value = match serde_json::from_str(&body) {
        Ok(response_json) => response_json,
        Err(error) => {
            let error = log_ai_error(
                "generate_ai_mermaid.parse_json",
                format!("Failed to parse AI response JSON: {error}"),
            );
            maybe_append_ai_direct_trace_failed(&app, &debug_state, &debug_context, &error, None);
            return Err(error);
        }
    };
    let content = match extract_response_content(&response_json) {
        Ok(content) => content,
        Err(error) => {
            let error = log_ai_error("generate_ai_mermaid.extract_content", error);
            maybe_append_ai_direct_trace_failed(&app, &debug_state, &debug_context, &error, None);
            return Err(error);
        }
    };
    let mermaid_text = sanitize_ai_response_text(&content);
    if mermaid_text.is_empty() {
        let error = log_ai_error(
            "generate_ai_mermaid.empty_response",
            "AI response did not include Mermaid code.".into(),
        );
        maybe_append_ai_direct_trace_failed(
            &app,
            &debug_state,
            &debug_context,
            &error,
            Some(json!({
                "rawModelOutput": &content,
            })),
        );
        return Err(error);
    }

    log::info!("ai.generate.success host={}", endpoint_host);
    maybe_append_ai_direct_debug_event(
        &app,
        &debug_state,
        &debug_context,
        "trace_completed",
        Some(json!({
            "rawModelOutput": &content,
            "artifactCandidate": &mermaid_text,
        })),
    );
    Ok(GenerateAiMermaidResult {
        mermaid_text,
        model: settings.model,
    })
}

#[tauri::command]
pub async fn generate_ai_mermaid_stream(
    app: AppHandle,
    options: GenerateAiMermaidOptions,
) -> Result<GenerateAiMermaidResult, String> {
    let debug_state = app.state::<AiDebugTraceState>();
    let tool = capability::AiTool::Mermaid;
    let (settings, token, endpoint, endpoint_host) =
        prepare_generate_ai_request(&app, "generate_ai_mermaid_stream")?;
    let debug_context = AiDirectDebugContext {
        enabled: settings.debug_logging_enabled,
        trace_id: normalize_optional_string(options.debug_trace_id.as_deref()),
        tool: tool.clone(),
        stage: options.execution_stage.clone().unwrap_or_default(),
    };
    let input_context = match resolve_ai_input_context(
        &app,
        &settings.model,
        options.prompt.as_str(),
        options.merge_mode.unwrap_or(false),
        options.input_source_ids.as_deref(),
        "generate_ai_mermaid_stream.input_sources",
    ) {
        Ok(input_context) => input_context,
        Err(error) => {
            maybe_append_ai_direct_trace_failed(&app, &debug_state, &debug_context, &error, None);
            return Err(error);
        }
    };
    let request_token = options.request_token.unwrap_or_default();
    log::info!(
        "ai.generate.stream.request host={} merge_mode={} request_token={}",
        endpoint_host,
        options.merge_mode.unwrap_or(false),
        request_token
    );

    let requested_runtime_profile = settings.runtime_profile.clone();
    let provider_capabilities = detect_provider_capabilities(&settings.base_url, &settings.model);
    let runtime_selection = select_provider_runtime(
        &tool,
        requested_runtime_profile.clone(),
        provider_capabilities.clone(),
        true,
    );
    maybe_append_ai_direct_debug_event(
        &app,
        &debug_state,
        &debug_context,
        "run_requested",
        Some(json!({
            "prompt": &options.prompt,
            "mergeMode": options.merge_mode.unwrap_or(false),
            "currentContent": &options.current_code,
            "previousContent": &options.previous_code,
            "validationError": &options.validation_error,
            "requestedRuntimeProfile": requested_runtime_profile.as_str(),
            "requestToken": request_token,
        })),
    );
    maybe_append_ai_direct_debug_event(
        &app,
        &debug_state,
        &debug_context,
        "input_sources_resolved",
        Some(json!({
            "inputSourceIds": &options.input_source_ids,
            "textContextChars": input_context.text_context.chars().count(),
            "imageCount": input_context.image_data_urls.len(),
        })),
    );
    maybe_append_ai_direct_debug_event(
        &app,
        &debug_state,
        &debug_context,
        "runtime_selected",
        Some(json!({
            "requestedRuntimeProfile": requested_runtime_profile.as_str(),
            "runtimeProfile": runtime_selection.runtime_profile.as_str(),
            "providerAdapter": runtime_selection.provider_adapter.as_str(),
            "toolProtocolVersion": runtime_selection.tool_protocol_version,
            "providerCapabilities": &runtime_selection.provider_capabilities,
            "runtimeFallbackReason": &runtime_selection.fallback_reason,
        })),
    );

    let execution_plan = match resolve_optional_execution_plan(
        &app,
        options.execution_plan_id.as_deref(),
        options.execution_snapshot_hash.as_deref(),
    ) {
        Ok(execution_plan) => execution_plan,
        Err(error) => {
            maybe_append_ai_direct_trace_failed(&app, &debug_state, &debug_context, &error, None);
            return Err(error);
        }
    };
    let payload = match build_generate_payload(
        &app,
        &settings,
        &options,
        &input_context,
        execution_plan.as_ref(),
        true,
    ) {
        Ok(payload) => payload,
        Err(error) => {
            maybe_append_ai_direct_trace_failed(&app, &debug_state, &debug_context, &error, None);
            return Err(error);
        }
    };
    maybe_append_ai_direct_debug_event(
        &app,
        &debug_state,
        &debug_context,
        "prompt_compiled",
        Some(extract_prompt_debug_payload(&payload, execution_plan.as_ref())),
    );
    maybe_append_ai_direct_debug_event(
        &app,
        &debug_state,
        &debug_context,
        "http_request_started",
        Some(json!({
            "context": "generate_ai_mermaid_stream",
            "endpointHost": &endpoint_host,
            "stream": true,
            "requestToken": request_token,
        })),
    );
    let content = match send_ai_request_streaming(
        &app,
        &endpoint,
        &token,
        payload,
        "generate_ai_mermaid_stream",
        &endpoint_host,
        request_token,
        Some(&debug_context),
    )
    .await
    {
        Ok(content) => content,
        Err(error) => {
            maybe_append_ai_direct_trace_failed(&app, &debug_state, &debug_context, &error, None);
            return Err(error);
        }
    };
    let mermaid_text = sanitize_ai_response_text(&content);
    if mermaid_text.is_empty() {
        let error = log_ai_error(
            "generate_ai_mermaid_stream.empty_response",
            "AI response did not include Mermaid code.".into(),
        );
        maybe_append_ai_direct_trace_failed(
            &app,
            &debug_state,
            &debug_context,
            &error,
            Some(json!({
                "rawModelOutput": &content,
            })),
        );
        return Err(error);
    }

    log::info!(
        "ai.generate.stream.success host={} request_token={}",
        endpoint_host,
        request_token
    );
    maybe_append_ai_direct_debug_event(
        &app,
        &debug_state,
        &debug_context,
        "trace_completed",
        Some(json!({
            "rawModelOutput": &content,
            "artifactCandidate": &mermaid_text,
            "requestToken": request_token,
        })),
    );
    Ok(GenerateAiMermaidResult {
        mermaid_text,
        model: settings.model,
    })
}

#[tauri::command]
pub async fn generate_ai_drawio(
    app: AppHandle,
    options: GenerateAiDrawioOptions,
) -> Result<GenerateAiDrawioResult, String> {
    let debug_state = app.state::<AiDebugTraceState>();
    let tool = capability::AiTool::Drawio;
    let (settings, token, endpoint, endpoint_host) =
        prepare_generate_ai_request(&app, "generate_ai_drawio")?;
    let debug_context = AiDirectDebugContext {
        enabled: settings.debug_logging_enabled,
        trace_id: normalize_optional_string(options.debug_trace_id.as_deref()),
        tool: tool.clone(),
        stage: options.execution_stage.clone().unwrap_or_default(),
    };
    let input_context = match resolve_ai_input_context(
        &app,
        &settings.model,
        options.prompt.as_str(),
        options.merge_mode.unwrap_or(false),
        options.input_source_ids.as_deref(),
        "generate_ai_drawio.input_sources",
    ) {
        Ok(input_context) => input_context,
        Err(error) => {
            maybe_append_ai_direct_trace_failed(&app, &debug_state, &debug_context, &error, None);
            return Err(error);
        }
    };
    log::info!(
        "ai.generate.drawio.request host={} merge_mode={}",
        endpoint_host,
        options.merge_mode.unwrap_or(false)
    );

    let requested_runtime_profile = settings.runtime_profile.clone();
    let provider_capabilities = detect_provider_capabilities(&settings.base_url, &settings.model);
    let runtime_selection = select_provider_runtime(
        &tool,
        requested_runtime_profile.clone(),
        provider_capabilities.clone(),
        false,
    );
    maybe_append_ai_direct_debug_event(
        &app,
        &debug_state,
        &debug_context,
        "run_requested",
        Some(json!({
            "prompt": &options.prompt,
            "mergeMode": options.merge_mode.unwrap_or(false),
            "currentContent": &options.current_xml,
            "previousContent": &options.previous_xml,
            "validationError": &options.validation_error,
            "requestedRuntimeProfile": requested_runtime_profile.as_str(),
        })),
    );
    maybe_append_ai_direct_debug_event(
        &app,
        &debug_state,
        &debug_context,
        "input_sources_resolved",
        Some(json!({
            "inputSourceIds": &options.input_source_ids,
            "textContextChars": input_context.text_context.chars().count(),
            "imageCount": input_context.image_data_urls.len(),
        })),
    );
    maybe_append_ai_direct_debug_event(
        &app,
        &debug_state,
        &debug_context,
        "runtime_selected",
        Some(json!({
            "requestedRuntimeProfile": requested_runtime_profile.as_str(),
            "runtimeProfile": runtime_selection.runtime_profile.as_str(),
            "providerAdapter": runtime_selection.provider_adapter.as_str(),
            "toolProtocolVersion": runtime_selection.tool_protocol_version,
            "providerCapabilities": &runtime_selection.provider_capabilities,
            "runtimeFallbackReason": &runtime_selection.fallback_reason,
        })),
    );

    let execution_plan = match resolve_optional_execution_plan(
        &app,
        options.execution_plan_id.as_deref(),
        options.execution_snapshot_hash.as_deref(),
    ) {
        Ok(execution_plan) => execution_plan,
        Err(error) => {
            maybe_append_ai_direct_trace_failed(&app, &debug_state, &debug_context, &error, None);
            return Err(error);
        }
    };
    let payload = match build_drawio_generate_payload(
        &app,
        &settings,
        &options,
        &input_context,
        execution_plan.as_ref(),
        false,
    ) {
        Ok(payload) => payload,
        Err(error) => {
            maybe_append_ai_direct_trace_failed(&app, &debug_state, &debug_context, &error, None);
            return Err(error);
        }
    };
    maybe_append_ai_direct_debug_event(
        &app,
        &debug_state,
        &debug_context,
        "prompt_compiled",
        Some(extract_prompt_debug_payload(&payload, execution_plan.as_ref())),
    );
    maybe_append_ai_direct_debug_event(
        &app,
        &debug_state,
        &debug_context,
        "http_request_started",
        Some(json!({
            "context": "generate_ai_drawio",
            "endpointHost": &endpoint_host,
            "stream": false,
        })),
    );
    let body = match send_ai_request(
        &endpoint,
        &token,
        payload,
        "generate_ai_drawio",
        &endpoint_host,
    )
    .await
    {
        Ok(body) => body,
        Err(error) => {
            maybe_append_ai_direct_trace_failed(&app, &debug_state, &debug_context, &error, None);
            return Err(error);
        }
    };

    let response_json: Value = match serde_json::from_str(&body) {
        Ok(response_json) => response_json,
        Err(error) => {
            let error = log_ai_error(
                "generate_ai_drawio.parse_json",
                format!("Failed to parse AI response JSON: {error}"),
            );
            maybe_append_ai_direct_trace_failed(&app, &debug_state, &debug_context, &error, None);
            return Err(error);
        }
    };
    let content = match extract_response_content(&response_json) {
        Ok(content) => content,
        Err(error) => {
            let error = log_ai_error("generate_ai_drawio.extract_content", error);
            maybe_append_ai_direct_trace_failed(&app, &debug_state, &debug_context, &error, None);
            return Err(error);
        }
    };
    maybe_append_ai_direct_debug_event(
        &app,
        &debug_state,
        &debug_context,
        "drawio_tool_runtime_started",
        Some(json!({
            "rawModelOutput": &content,
            "currentXmlChars": options.current_xml.as_deref().unwrap_or("").chars().count(),
            "executionPlan": build_execution_plan_debug_summary(execution_plan.as_ref()),
        })),
    );
    let runtime_result = resolve_drawio_tool_runtime(DrawioToolRuntimeOptions {
        raw_response: &content,
        current_xml: options.current_xml.as_deref(),
        execution_plan: execution_plan.as_ref(),
        query: input_context.prompt.as_str(),
    });
    let runtime_result = match runtime_result {
        Ok(runtime_result) => {
            maybe_append_ai_direct_debug_event(
                &app,
                &debug_state,
                &debug_context,
                "drawio_tool_runtime_completed",
                Some(json!({
                    "usedToolProtocol": runtime_result.used_tool_protocol,
                    "toolInvocations": &runtime_result.tool_invocations,
                    "drawioXml": &runtime_result.drawio_xml,
                })),
            );
            runtime_result
        }
        Err(error) => {
            maybe_append_ai_direct_debug_event(
                &app,
                &debug_state,
                &debug_context,
                "drawio_tool_runtime_completed",
                Some(json!({
                    "usedToolProtocol": false,
                    "toolInvocations": [],
                    "error": &error,
                })),
            );
            maybe_append_ai_direct_trace_failed(
                &app,
                &debug_state,
                &debug_context,
                &error,
                Some(json!({
                    "rawModelOutput": &content,
                })),
            );
            return Err(error);
        }
    };
    let drawio_xml = runtime_result.drawio_xml;
    log::info!(
        "ai.generate.drawio.received host={} chars={} complete_doc={} tool_protocol={}",
        endpoint_host,
        drawio_xml.chars().count(),
        looks_like_complete_drawio_document(&drawio_xml),
        runtime_result.used_tool_protocol
    );
    if drawio_xml.is_empty() {
        let error = log_ai_error(
            "generate_ai_drawio.empty_response",
            "AI response did not include draw.io XML.".into(),
        );
        maybe_append_ai_direct_trace_failed(
            &app,
            &debug_state,
            &debug_context,
            &error,
            Some(json!({
                "rawModelOutput": &content,
            })),
        );
        return Err(error);
    }
    if !looks_like_complete_drawio_document(&drawio_xml) {
        let error = log_ai_error(
            "generate_ai_drawio.incomplete_response",
            "AI response did not include a complete draw.io XML document.".into(),
        );
        maybe_append_ai_direct_trace_failed(
            &app,
            &debug_state,
            &debug_context,
            &error,
            Some(json!({
                "rawModelOutput": &content,
                "artifactCandidate": &drawio_xml,
            })),
        );
        return Err(error);
    }

    log::info!("ai.generate.drawio.success host={}", endpoint_host);
    maybe_append_ai_direct_debug_event(
        &app,
        &debug_state,
        &debug_context,
        "trace_completed",
        Some(json!({
            "rawModelOutput": &content,
            "artifactCandidate": &drawio_xml,
            "toolInvocations": &runtime_result.tool_invocations,
        })),
    );
    Ok(GenerateAiDrawioResult {
        drawio_xml,
        model: settings.model,
    })
}

#[tauri::command]
pub async fn generate_ai_drawio_stream(
    app: AppHandle,
    options: GenerateAiDrawioOptions,
) -> Result<GenerateAiDrawioResult, String> {
    let debug_state = app.state::<AiDebugTraceState>();
    let tool = capability::AiTool::Drawio;
    let (settings, token, endpoint, endpoint_host) =
        prepare_generate_ai_request(&app, "generate_ai_drawio_stream")?;
    let debug_context = AiDirectDebugContext {
        enabled: settings.debug_logging_enabled,
        trace_id: normalize_optional_string(options.debug_trace_id.as_deref()),
        tool: tool.clone(),
        stage: options.execution_stage.clone().unwrap_or_default(),
    };
    let input_context = match resolve_ai_input_context(
        &app,
        &settings.model,
        options.prompt.as_str(),
        options.merge_mode.unwrap_or(false),
        options.input_source_ids.as_deref(),
        "generate_ai_drawio_stream.input_sources",
    ) {
        Ok(input_context) => input_context,
        Err(error) => {
            maybe_append_ai_direct_trace_failed(&app, &debug_state, &debug_context, &error, None);
            return Err(error);
        }
    };
    let request_token = options.request_token.unwrap_or_default();
    log::info!(
        "ai.generate.drawio.stream.request host={} merge_mode={} request_token={}",
        endpoint_host,
        options.merge_mode.unwrap_or(false),
        request_token
    );

    let requested_runtime_profile = settings.runtime_profile.clone();
    let provider_capabilities = detect_provider_capabilities(&settings.base_url, &settings.model);
    let runtime_selection = select_provider_runtime(
        &tool,
        requested_runtime_profile.clone(),
        provider_capabilities.clone(),
        true,
    );
    maybe_append_ai_direct_debug_event(
        &app,
        &debug_state,
        &debug_context,
        "run_requested",
        Some(json!({
            "prompt": &options.prompt,
            "mergeMode": options.merge_mode.unwrap_or(false),
            "currentContent": &options.current_xml,
            "previousContent": &options.previous_xml,
            "validationError": &options.validation_error,
            "requestedRuntimeProfile": requested_runtime_profile.as_str(),
            "requestToken": request_token,
        })),
    );
    maybe_append_ai_direct_debug_event(
        &app,
        &debug_state,
        &debug_context,
        "input_sources_resolved",
        Some(json!({
            "inputSourceIds": &options.input_source_ids,
            "textContextChars": input_context.text_context.chars().count(),
            "imageCount": input_context.image_data_urls.len(),
        })),
    );
    maybe_append_ai_direct_debug_event(
        &app,
        &debug_state,
        &debug_context,
        "runtime_selected",
        Some(json!({
            "requestedRuntimeProfile": requested_runtime_profile.as_str(),
            "runtimeProfile": runtime_selection.runtime_profile.as_str(),
            "providerAdapter": runtime_selection.provider_adapter.as_str(),
            "toolProtocolVersion": runtime_selection.tool_protocol_version,
            "providerCapabilities": &runtime_selection.provider_capabilities,
            "runtimeFallbackReason": &runtime_selection.fallback_reason,
        })),
    );

    let execution_plan = match resolve_optional_execution_plan(
        &app,
        options.execution_plan_id.as_deref(),
        options.execution_snapshot_hash.as_deref(),
    ) {
        Ok(execution_plan) => execution_plan,
        Err(error) => {
            maybe_append_ai_direct_trace_failed(&app, &debug_state, &debug_context, &error, None);
            return Err(error);
        }
    };
    let payload = match build_drawio_generate_payload(
        &app,
        &settings,
        &options,
        &input_context,
        execution_plan.as_ref(),
        true,
    ) {
        Ok(payload) => payload,
        Err(error) => {
            maybe_append_ai_direct_trace_failed(&app, &debug_state, &debug_context, &error, None);
            return Err(error);
        }
    };
    maybe_append_ai_direct_debug_event(
        &app,
        &debug_state,
        &debug_context,
        "prompt_compiled",
        Some(extract_prompt_debug_payload(&payload, execution_plan.as_ref())),
    );
    maybe_append_ai_direct_debug_event(
        &app,
        &debug_state,
        &debug_context,
        "http_request_started",
        Some(json!({
            "context": "generate_ai_drawio_stream",
            "endpointHost": &endpoint_host,
            "stream": true,
            "requestToken": request_token,
        })),
    );
    let content = match send_ai_request_streaming(
        &app,
        &endpoint,
        &token,
        payload.clone(),
        "generate_ai_drawio_stream",
        &endpoint_host,
        request_token,
        Some(&debug_context),
    )
    .await
    {
        Ok(content) => content,
        Err(error) => {
            maybe_append_ai_direct_trace_failed(&app, &debug_state, &debug_context, &error, None);
            return Err(error);
        }
    };
    maybe_append_ai_direct_debug_event(
        &app,
        &debug_state,
        &debug_context,
        "drawio_tool_runtime_started",
        Some(json!({
            "rawModelOutput": &content,
            "currentXmlChars": options.current_xml.as_deref().unwrap_or("").chars().count(),
            "executionPlan": build_execution_plan_debug_summary(execution_plan.as_ref()),
        })),
    );
    let mut runtime_result = resolve_drawio_tool_runtime(DrawioToolRuntimeOptions {
        raw_response: &content,
        current_xml: options.current_xml.as_deref(),
        execution_plan: execution_plan.as_ref(),
        query: input_context.prompt.as_str(),
    });
    let mut drawio_xml = runtime_result
        .as_ref()
        .map(|result| result.drawio_xml.clone())
        .unwrap_or_default();
    if let Ok(runtime_result) = runtime_result.as_ref() {
        maybe_append_ai_direct_debug_event(
            &app,
            &debug_state,
            &debug_context,
            "drawio_tool_runtime_completed",
            Some(json!({
                "usedToolProtocol": runtime_result.used_tool_protocol,
                "toolInvocations": &runtime_result.tool_invocations,
                "drawioXml": &runtime_result.drawio_xml,
            })),
        );
    } else if let Err(error) = runtime_result.as_ref() {
        maybe_append_ai_direct_debug_event(
            &app,
            &debug_state,
            &debug_context,
            "drawio_tool_runtime_completed",
            Some(json!({
                "usedToolProtocol": false,
                "toolInvocations": [],
                "error": error,
            })),
        );
    }
    log::info!(
        "ai.generate.drawio.stream.received host={} request_token={} chars={} complete_doc={} tool_protocol={}",
        endpoint_host,
        request_token,
        drawio_xml.chars().count(),
        looks_like_complete_drawio_document(&drawio_xml),
        runtime_result
            .as_ref()
            .map(|result| result.used_tool_protocol)
            .unwrap_or(false)
    );
    if runtime_result.is_err() || drawio_xml.is_empty() || !looks_like_complete_drawio_document(&drawio_xml) {
        log::warn!(
            "ai.generate.drawio.stream.incomplete host={} request_token={} streamed_chars={} action=fallback",
            endpoint_host,
            request_token,
            drawio_xml.chars().count()
        );
        let fallback_content = send_ai_request_stream_fallback(
            &endpoint,
            &token,
            &payload,
            "generate_ai_drawio_stream.incomplete_response",
            &endpoint_host,
        )
        .await
        .map_err(|error| {
            maybe_append_ai_direct_trace_failed(&app, &debug_state, &debug_context, &error, None);
            error
        })?;
        maybe_append_ai_direct_debug_event(
            &app,
            &debug_state,
            &debug_context,
            "drawio_tool_runtime_started",
            Some(json!({
                "rawModelOutput": &fallback_content,
                "currentXmlChars": options.current_xml.as_deref().unwrap_or("").chars().count(),
                "executionPlan": build_execution_plan_debug_summary(execution_plan.as_ref()),
            })),
        );
        runtime_result = resolve_drawio_tool_runtime(DrawioToolRuntimeOptions {
            raw_response: &fallback_content,
            current_xml: options.current_xml.as_deref(),
            execution_plan: execution_plan.as_ref(),
            query: input_context.prompt.as_str(),
        });
        drawio_xml = runtime_result
            .as_ref()
            .map(|result| result.drawio_xml.clone())
            .unwrap_or_else(|_| sanitize_ai_drawio_response_text(&fallback_content));
        if let Ok(runtime_result) = runtime_result.as_ref() {
            maybe_append_ai_direct_debug_event(
                &app,
                &debug_state,
                &debug_context,
                "drawio_tool_runtime_completed",
                Some(json!({
                    "usedToolProtocol": runtime_result.used_tool_protocol,
                    "toolInvocations": &runtime_result.tool_invocations,
                    "drawioXml": &runtime_result.drawio_xml,
                })),
            );
        } else if let Err(error) = runtime_result.as_ref() {
            maybe_append_ai_direct_debug_event(
                &app,
                &debug_state,
                &debug_context,
                "drawio_tool_runtime_completed",
                Some(json!({
                    "usedToolProtocol": false,
                    "toolInvocations": [],
                    "error": error,
                })),
            );
        }
        log::info!(
            "ai.generate.drawio.stream.fallback.received host={} request_token={} chars={} complete_doc={} tool_protocol={}",
            endpoint_host,
            request_token,
            drawio_xml.chars().count(),
            looks_like_complete_drawio_document(&drawio_xml),
            runtime_result
                .as_ref()
                .map(|result| result.used_tool_protocol)
                .unwrap_or(false)
        );
        if drawio_xml.is_empty() {
            let error = log_ai_error(
                "generate_ai_drawio_stream.empty_response",
                "AI fallback response did not include draw.io XML.".into(),
            );
            maybe_append_ai_direct_trace_failed(
                &app,
                &debug_state,
                &debug_context,
                &error,
                Some(json!({
                    "rawModelOutput": &fallback_content,
                })),
            );
            return Err(error);
        }
        if !looks_like_complete_drawio_document(&drawio_xml) {
            let error = log_ai_error(
                "generate_ai_drawio_stream.incomplete_response",
                "AI response did not include a complete draw.io XML document.".into(),
            );
            maybe_append_ai_direct_trace_failed(
                &app,
                &debug_state,
                &debug_context,
                &error,
                Some(json!({
                    "rawModelOutput": &fallback_content,
                    "artifactCandidate": &drawio_xml,
                })),
            );
            return Err(error);
        }
    }

    log::info!(
        "ai.generate.drawio.stream.success host={} request_token={}",
        endpoint_host,
        request_token
    );
    if let Err(error) = runtime_result.as_ref() {
        maybe_append_ai_direct_trace_failed(
            &app,
            &debug_state,
            &debug_context,
            error,
            Some(json!({
                "rawModelOutput": &content,
            })),
        );
        return Err(error.clone());
    }
    maybe_append_ai_direct_debug_event(
        &app,
        &debug_state,
        &debug_context,
        "trace_completed",
        Some(json!({
            "rawModelOutput": &content,
            "artifactCandidate": &drawio_xml,
            "toolInvocations": runtime_result
                .as_ref()
                .map(|result| result.tool_invocations.clone())
                .unwrap_or_default(),
            "requestToken": request_token,
        })),
    );
    Ok(GenerateAiDrawioResult {
        drawio_xml,
        model: settings.model,
    })
}

#[tauri::command]
pub async fn generate_ai_mindmap(
    app: AppHandle,
    options: GenerateAiMindmapOptions,
) -> Result<GenerateAiMindmapResult, String> {
    let debug_state = app.state::<AiDebugTraceState>();
    let tool = capability::AiTool::Mindmap;
    let (settings, token, endpoint, endpoint_host) =
        prepare_generate_ai_request(&app, "generate_ai_mindmap")?;
    let debug_context = AiDirectDebugContext {
        enabled: settings.debug_logging_enabled,
        trace_id: normalize_optional_string(options.debug_trace_id.as_deref()),
        tool: tool.clone(),
        stage: options.execution_stage.clone().unwrap_or_default(),
    };
    let input_context = match resolve_ai_input_context(
        &app,
        &settings.model,
        options.prompt.as_str(),
        options.merge_mode.unwrap_or(false),
        options.input_source_ids.as_deref(),
        "generate_ai_mindmap.input_sources",
    ) {
        Ok(input_context) => input_context,
        Err(error) => {
            maybe_append_ai_direct_trace_failed(&app, &debug_state, &debug_context, &error, None);
            return Err(error);
        }
    };
    log::info!(
        "ai.generate.mindmap.request host={} merge_mode={}",
        endpoint_host,
        options.merge_mode.unwrap_or(false)
    );

    let requested_runtime_profile = settings.runtime_profile.clone();
    let provider_capabilities = detect_provider_capabilities(&settings.base_url, &settings.model);
    let runtime_selection = select_provider_runtime(
        &tool,
        requested_runtime_profile.clone(),
        provider_capabilities.clone(),
        false,
    );
    maybe_append_ai_direct_debug_event(
        &app,
        &debug_state,
        &debug_context,
        "run_requested",
        Some(json!({
            "prompt": &options.prompt,
            "mergeMode": options.merge_mode.unwrap_or(false),
            "currentContent": &options.current_markdown,
            "previousContent": &options.previous_markdown,
            "validationError": &options.validation_error,
            "requestedRuntimeProfile": requested_runtime_profile.as_str(),
        })),
    );
    maybe_append_ai_direct_debug_event(
        &app,
        &debug_state,
        &debug_context,
        "input_sources_resolved",
        Some(json!({
            "inputSourceIds": &options.input_source_ids,
            "textContextChars": input_context.text_context.chars().count(),
            "imageCount": input_context.image_data_urls.len(),
        })),
    );
    maybe_append_ai_direct_debug_event(
        &app,
        &debug_state,
        &debug_context,
        "runtime_selected",
        Some(json!({
            "requestedRuntimeProfile": requested_runtime_profile.as_str(),
            "runtimeProfile": runtime_selection.runtime_profile.as_str(),
            "providerAdapter": runtime_selection.provider_adapter.as_str(),
            "toolProtocolVersion": runtime_selection.tool_protocol_version,
            "providerCapabilities": &runtime_selection.provider_capabilities,
            "runtimeFallbackReason": &runtime_selection.fallback_reason,
        })),
    );

    let execution_plan = match resolve_optional_execution_plan(
        &app,
        options.execution_plan_id.as_deref(),
        options.execution_snapshot_hash.as_deref(),
    ) {
        Ok(execution_plan) => execution_plan,
        Err(error) => {
            maybe_append_ai_direct_trace_failed(&app, &debug_state, &debug_context, &error, None);
            return Err(error);
        }
    };
    let payload = match build_mindmap_generate_payload(
        &app,
        &settings,
        &options,
        &input_context,
        execution_plan.as_ref(),
        false,
    ) {
        Ok(payload) => payload,
        Err(error) => {
            maybe_append_ai_direct_trace_failed(&app, &debug_state, &debug_context, &error, None);
            return Err(error);
        }
    };
    maybe_append_ai_direct_debug_event(
        &app,
        &debug_state,
        &debug_context,
        "prompt_compiled",
        Some(extract_prompt_debug_payload(&payload, execution_plan.as_ref())),
    );
    maybe_append_ai_direct_debug_event(
        &app,
        &debug_state,
        &debug_context,
        "http_request_started",
        Some(json!({
            "context": "generate_ai_mindmap",
            "endpointHost": &endpoint_host,
            "stream": false,
        })),
    );
    let body = match send_ai_request(
        &endpoint,
        &token,
        payload,
        "generate_ai_mindmap",
        &endpoint_host,
    )
    .await
    {
        Ok(body) => body,
        Err(error) => {
            maybe_append_ai_direct_trace_failed(&app, &debug_state, &debug_context, &error, None);
            return Err(error);
        }
    };

    let response_json: Value = match serde_json::from_str(&body) {
        Ok(response_json) => response_json,
        Err(error) => {
            let error = log_ai_error(
                "generate_ai_mindmap.parse_json",
                format!("Failed to parse AI response JSON: {error}"),
            );
            maybe_append_ai_direct_trace_failed(&app, &debug_state, &debug_context, &error, None);
            return Err(error);
        }
    };
    let content = match extract_response_content(&response_json) {
        Ok(content) => content,
        Err(error) => {
            let error = log_ai_error("generate_ai_mindmap.extract_content", error);
            maybe_append_ai_direct_trace_failed(&app, &debug_state, &debug_context, &error, None);
            return Err(error);
        }
    };
    let mindmap_markdown = sanitize_ai_mindmap_response_text(&content);
    if mindmap_markdown.is_empty() {
        let error = log_ai_error(
            "generate_ai_mindmap.empty_response",
            "AI response did not include Mindmap Markdown.".into(),
        );
        maybe_append_ai_direct_trace_failed(
            &app,
            &debug_state,
            &debug_context,
            &error,
            Some(json!({
                "rawModelOutput": &content,
            })),
        );
        return Err(error);
    }

    log::info!("ai.generate.mindmap.success host={}", endpoint_host);
    maybe_append_ai_direct_debug_event(
        &app,
        &debug_state,
        &debug_context,
        "trace_completed",
        Some(json!({
            "rawModelOutput": &content,
            "artifactCandidate": &mindmap_markdown,
        })),
    );
    Ok(GenerateAiMindmapResult {
        mindmap_markdown,
        model: settings.model,
    })
}

#[tauri::command]
pub async fn generate_ai_mindmap_stream(
    app: AppHandle,
    options: GenerateAiMindmapOptions,
) -> Result<GenerateAiMindmapResult, String> {
    let debug_state = app.state::<AiDebugTraceState>();
    let tool = capability::AiTool::Mindmap;
    let (settings, token, endpoint, endpoint_host) =
        prepare_generate_ai_request(&app, "generate_ai_mindmap_stream")?;
    let debug_context = AiDirectDebugContext {
        enabled: settings.debug_logging_enabled,
        trace_id: normalize_optional_string(options.debug_trace_id.as_deref()),
        tool: tool.clone(),
        stage: options.execution_stage.clone().unwrap_or_default(),
    };
    let input_context = match resolve_ai_input_context(
        &app,
        &settings.model,
        options.prompt.as_str(),
        options.merge_mode.unwrap_or(false),
        options.input_source_ids.as_deref(),
        "generate_ai_mindmap_stream.input_sources",
    ) {
        Ok(input_context) => input_context,
        Err(error) => {
            maybe_append_ai_direct_trace_failed(&app, &debug_state, &debug_context, &error, None);
            return Err(error);
        }
    };
    let request_token = options.request_token.unwrap_or_default();
    log::info!(
        "ai.generate.mindmap.stream.request host={} merge_mode={} request_token={}",
        endpoint_host,
        options.merge_mode.unwrap_or(false),
        request_token
    );

    let requested_runtime_profile = settings.runtime_profile.clone();
    let provider_capabilities = detect_provider_capabilities(&settings.base_url, &settings.model);
    let runtime_selection = select_provider_runtime(
        &tool,
        requested_runtime_profile.clone(),
        provider_capabilities.clone(),
        true,
    );
    maybe_append_ai_direct_debug_event(
        &app,
        &debug_state,
        &debug_context,
        "run_requested",
        Some(json!({
            "prompt": &options.prompt,
            "mergeMode": options.merge_mode.unwrap_or(false),
            "currentContent": &options.current_markdown,
            "previousContent": &options.previous_markdown,
            "validationError": &options.validation_error,
            "requestedRuntimeProfile": requested_runtime_profile.as_str(),
            "requestToken": request_token,
        })),
    );
    maybe_append_ai_direct_debug_event(
        &app,
        &debug_state,
        &debug_context,
        "input_sources_resolved",
        Some(json!({
            "inputSourceIds": &options.input_source_ids,
            "textContextChars": input_context.text_context.chars().count(),
            "imageCount": input_context.image_data_urls.len(),
        })),
    );
    maybe_append_ai_direct_debug_event(
        &app,
        &debug_state,
        &debug_context,
        "runtime_selected",
        Some(json!({
            "requestedRuntimeProfile": requested_runtime_profile.as_str(),
            "runtimeProfile": runtime_selection.runtime_profile.as_str(),
            "providerAdapter": runtime_selection.provider_adapter.as_str(),
            "toolProtocolVersion": runtime_selection.tool_protocol_version,
            "providerCapabilities": &runtime_selection.provider_capabilities,
            "runtimeFallbackReason": &runtime_selection.fallback_reason,
        })),
    );

    let execution_plan = match resolve_optional_execution_plan(
        &app,
        options.execution_plan_id.as_deref(),
        options.execution_snapshot_hash.as_deref(),
    ) {
        Ok(execution_plan) => execution_plan,
        Err(error) => {
            maybe_append_ai_direct_trace_failed(&app, &debug_state, &debug_context, &error, None);
            return Err(error);
        }
    };
    let payload = match build_mindmap_generate_payload(
        &app,
        &settings,
        &options,
        &input_context,
        execution_plan.as_ref(),
        true,
    ) {
        Ok(payload) => payload,
        Err(error) => {
            maybe_append_ai_direct_trace_failed(&app, &debug_state, &debug_context, &error, None);
            return Err(error);
        }
    };
    maybe_append_ai_direct_debug_event(
        &app,
        &debug_state,
        &debug_context,
        "prompt_compiled",
        Some(extract_prompt_debug_payload(&payload, execution_plan.as_ref())),
    );
    maybe_append_ai_direct_debug_event(
        &app,
        &debug_state,
        &debug_context,
        "http_request_started",
        Some(json!({
            "context": "generate_ai_mindmap_stream",
            "endpointHost": &endpoint_host,
            "stream": true,
            "requestToken": request_token,
        })),
    );
    let content = match send_ai_request_streaming(
        &app,
        &endpoint,
        &token,
        payload,
        "generate_ai_mindmap_stream",
        &endpoint_host,
        request_token,
        Some(&debug_context),
    )
    .await
    {
        Ok(content) => content,
        Err(error) => {
            maybe_append_ai_direct_trace_failed(&app, &debug_state, &debug_context, &error, None);
            return Err(error);
        }
    };
    let mindmap_markdown = sanitize_ai_mindmap_response_text(&content);
    if mindmap_markdown.is_empty() {
        let error = log_ai_error(
            "generate_ai_mindmap_stream.empty_response",
            "AI response did not include Mindmap Markdown.".into(),
        );
        maybe_append_ai_direct_trace_failed(
            &app,
            &debug_state,
            &debug_context,
            &error,
            Some(json!({
                "rawModelOutput": &content,
            })),
        );
        return Err(error);
    }

    log::info!(
        "ai.generate.mindmap.stream.success host={} request_token={}",
        endpoint_host,
        request_token
    );
    maybe_append_ai_direct_debug_event(
        &app,
        &debug_state,
        &debug_context,
        "trace_completed",
        Some(json!({
            "rawModelOutput": &content,
            "artifactCandidate": &mindmap_markdown,
            "requestToken": request_token,
        })),
    );
    Ok(GenerateAiMindmapResult {
        mindmap_markdown,
        model: settings.model,
    })
}

#[tauri::command]
pub async fn test_ai_connection(
    app: AppHandle,
    options: TestAiConnectionOptions,
) -> Result<TestAiConnectionResult, String> {
    let base_url = normalize_base_url(&options.base_url);
    let model = options.model.trim().to_string();
    if base_url.is_empty() {
        return Err(log_ai_error(
            "test_ai_connection.validation",
            "AI+ requires an API Base URL before testing.".into(),
        ));
    }

    if model.is_empty() {
        return Err(log_ai_error(
            "test_ai_connection.validation",
            "AI+ requires a model before testing.".into(),
        ));
    }

    let saved_token = if options.use_saved_token.unwrap_or(false) {
        read_ai_token(&app).map_err(|error| log_ai_error("test_ai_connection.read_token", error))?
    } else {
        None
    };
    let token = resolve_effective_token(options.token.as_deref(), saved_token.as_deref())
        .ok_or_else(|| {
            log_ai_error(
                "test_ai_connection.validation",
                "AI+ requires an API token before testing.".into(),
            )
        })?;

    let endpoint = resolve_chat_completions_endpoint(&base_url)
        .map_err(|error| log_ai_error("test_ai_connection.endpoint", error))?;
    let host = endpoint_host(&endpoint);
    let payload = json!({
        "model": model,
        "temperature": 0,
        "stream": false,
        "max_tokens": 8,
        "messages": [
            {
                "role": "system",
                "content": "Reply with OK."
            },
            {
                "role": "user",
                "content": "Connection test."
            }
        ]
    });

    log::info!("ai.test_connection.request host={} model={}", host, model);
    let _ = send_ai_request(&endpoint, &token, payload, "test_ai_connection", &host).await?;
    log::info!("ai.test_connection.success host={} model={}", host, model);

    Ok(TestAiConnectionResult {
        ok: true,
        model,
        endpoint_host: host,
        message: "AI connection test succeeded.".into(),
    })
}

fn prepare_cached_binary_source(
    app: &AppHandle,
    item: AiBinarySourceUploadItem,
) -> Result<AiInputSourceSummary, String> {
    let name = normalize_upload_name(&item.name);
    let mime_type = normalize_optional_string(item.mime_type.as_deref());
    let bytes = item.bytes;

    if bytes.is_empty() {
        return Err(format!("{name}: file is empty."));
    }

    if is_probably_pdf(mime_type.as_deref(), &name, &bytes) {
        let extracted = pdf_extract::extract_text_from_mem(&bytes)
            .map_err(|error| format!("{name}: failed to extract text from PDF: {error}"))?;
        let normalized = normalize_text_source_content(&extracted)
            .map_err(|error| format!("{name}: {error}"))?;
        let summary = AiInputSourceSummary {
            id: next_ai_input_source_id(app)?,
            kind: AiInputSourceKind::Pdf,
            name,
            mime_type: Some("application/pdf".into()),
            char_count: Some(normalized.chars().count()),
            source_uri: None,
            preview_data_url: None,
        };
        insert_cached_source(
            app,
            summary.clone(),
            CachedAiInputSource::Text(CachedTextSource {
                summary: summary.clone(),
                text: normalized,
            }),
        )?;
        return Ok(summary);
    }

    if is_probably_image(mime_type.as_deref(), &name, &bytes) {
        let image_mime = resolve_image_mime_type(mime_type.as_deref(), &name, &bytes);
        let data_url = format!(
            "data:{};base64,{}",
            image_mime,
            BASE64_STANDARD.encode(bytes.as_slice())
        );
        let summary = AiInputSourceSummary {
            id: next_ai_input_source_id(app)?,
            kind: AiInputSourceKind::Image,
            name,
            mime_type: Some(image_mime.clone()),
            char_count: None,
            source_uri: None,
            preview_data_url: Some(data_url.clone()),
        };
        insert_cached_source(
            app,
            summary.clone(),
            CachedAiInputSource::Image(CachedImageSource { data_url }),
        )?;
        return Ok(summary);
    }

    let decoded =
        decode_text_bytes(bytes.as_slice()).map_err(|error| format!("{name}: {error}"))?;
    let normalized =
        normalize_text_source_content(&decoded).map_err(|error| format!("{name}: {error}"))?;
    let summary = AiInputSourceSummary {
        id: next_ai_input_source_id(app)?,
        kind: AiInputSourceKind::Text,
        name,
        mime_type,
        char_count: Some(normalized.chars().count()),
        source_uri: None,
        preview_data_url: None,
    };
    insert_cached_source(
        app,
        summary.clone(),
        CachedAiInputSource::Text(CachedTextSource {
            summary: summary.clone(),
            text: normalized,
        }),
    )?;
    Ok(summary)
}

async fn prepare_cached_url_source(
    app: &AppHandle,
    raw_url: &str,
) -> Result<AiInputSourceSummary, String> {
    let normalized_url = raw_url.trim();
    if normalized_url.is_empty() {
        return Err(log_ai_error(
            "prepare_ai_url_source.validation",
            "Enter a URL before importing.".into(),
        ));
    }

    let url = Url::parse(normalized_url).map_err(|error| {
        log_ai_error(
            "prepare_ai_url_source.validation",
            format!("Invalid URL: {error}"),
        )
    })?;
    if !matches!(url.scheme(), "http" | "https") {
        return Err(log_ai_error(
            "prepare_ai_url_source.validation",
            "Only http and https URLs are supported.".into(),
        ));
    }

    if is_url_likely_pdf(&url) {
        return Err(log_ai_error(
            "prepare_ai_url_source.validation",
            "Remote PDF URLs are not imported directly. Download the PDF first, then upload it."
                .into(),
        ));
    }

    let client =
        ai_http_client().map_err(|error| log_ai_error("prepare_ai_url_source.client", error))?;

    if let Ok(head_response) = client
        .head(url.as_str())
        .timeout(Duration::from_secs(AI_URL_FETCH_TIMEOUT_SECS))
        .send()
        .await
    {
        if let Some(content_type) = head_response
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|value| value.to_str().ok())
        {
            if content_type.to_ascii_lowercase().contains("pdf") {
                return Err(log_ai_error(
                    "prepare_ai_url_source.validation",
                    "Remote PDF URLs are not imported directly. Download the PDF first, then upload it.".into(),
                ));
            }
        }
    }

    let response = client
        .get(url.as_str())
        .timeout(Duration::from_secs(AI_URL_FETCH_TIMEOUT_SECS))
        .send()
        .await
        .map_err(|error| {
            log_ai_error(
                "prepare_ai_url_source.fetch",
                format!("Failed to fetch URL content: {error}"),
            )
        })?;
    let status = response.status();
    if !status.is_success() {
        return Err(log_ai_error(
            "prepare_ai_url_source.fetch",
            format!("URL import failed with status {status}."),
        ));
    }

    let content_type = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .unwrap_or("")
        .to_ascii_lowercase();
    if content_type.contains("pdf") {
        return Err(log_ai_error(
            "prepare_ai_url_source.validation",
            "Remote PDF URLs are not imported directly. Download the PDF first, then upload it."
                .into(),
        ));
    }

    let body = response.bytes().await.map_err(|error| {
        log_ai_error(
            "prepare_ai_url_source.fetch",
            format!("Failed to read URL content: {error}"),
        )
    })?;
    let mut reader = Cursor::new(body.to_vec());
    let extracted = readability::extractor::extract(&mut reader, &url).map_err(|error| {
        log_ai_error(
            "prepare_ai_url_source.extract",
            format!("Failed to extract page content: {error}"),
        )
    })?;
    let extracted_text = if !extracted.content.trim().is_empty() {
        html2md::parse_html(&extracted.content)
    } else {
        extracted.text
    };
    let normalized = normalize_text_source_content(&extracted_text)
        .map_err(|error| log_ai_error("prepare_ai_url_source.normalize", error))?;
    let summary = AiInputSourceSummary {
        id: next_ai_input_source_id(app)?,
        kind: AiInputSourceKind::Url,
        name: normalize_url_source_name(&url, &extracted.title),
        mime_type: Some("text/html".into()),
        char_count: Some(normalized.chars().count()),
        source_uri: Some(url.to_string()),
        preview_data_url: None,
    };
    insert_cached_source(
        app,
        summary.clone(),
        CachedAiInputSource::Text(CachedTextSource {
            summary: summary.clone(),
            text: normalized,
        }),
    )?;
    Ok(summary)
}

fn next_ai_input_source_id(app: &AppHandle) -> Result<String, String> {
    let state = app
        .try_state::<AiInputCacheState>()
        .ok_or_else(|| "AI input cache is unavailable.".to_string())?;
    let next_id = state.next_id.fetch_add(1, Ordering::Relaxed) + 1;
    Ok(format!("ai-source-{next_id}"))
}

fn insert_cached_source(
    app: &AppHandle,
    summary: AiInputSourceSummary,
    source: CachedAiInputSource,
) -> Result<(), String> {
    let state = app
        .try_state::<AiInputCacheState>()
        .ok_or_else(|| "AI input cache is unavailable.".to_string())?;
    let mut entries = state
        .entries
        .lock()
        .map_err(|_| "AI input cache lock failed.".to_string())?;
    entries.insert(summary.id.clone(), source);
    Ok(())
}

fn normalize_upload_name(name: &str) -> String {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        "upload".into()
    } else {
        trimmed.to_string()
    }
}

fn normalize_optional_string(value: Option<&str>) -> Option<String> {
    value
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_string)
}

fn decode_text_bytes(bytes: &[u8]) -> Result<String, String> {
    let stripped = if bytes.starts_with(&[0xEF, 0xBB, 0xBF]) {
        &bytes[3..]
    } else {
        bytes
    };
    let decoded = String::from_utf8(stripped.to_vec())
        .map_err(|error| format!("text file is not valid UTF-8: {error}"))?;
    if decoded.contains('\0') {
        return Err("file appears to be binary and could not be decoded as text.".into());
    }
    Ok(decoded)
}

fn normalize_text_source_content(value: &str) -> Result<String, String> {
    let normalized = value
        .replace("\r\n", "\n")
        .replace('\r', "\n")
        .trim()
        .to_string();
    if normalized.is_empty() {
        return Err("content is empty after extraction.".into());
    }

    let limited = normalized
        .chars()
        .take(AI_INPUT_SOURCE_CHAR_LIMIT)
        .collect::<String>();
    if limited.trim().is_empty() {
        return Err("content is empty after extraction.".into());
    }

    Ok(limited)
}

fn is_probably_pdf(mime_type: Option<&str>, name: &str, bytes: &[u8]) -> bool {
    mime_type
        .map(|value| value.to_ascii_lowercase().contains("pdf"))
        .unwrap_or(false)
        || name.to_ascii_lowercase().ends_with(".pdf")
        || bytes.starts_with(b"%PDF-")
}

fn is_probably_image(mime_type: Option<&str>, name: &str, bytes: &[u8]) -> bool {
    mime_type
        .map(|value| value.to_ascii_lowercase().starts_with("image/"))
        .unwrap_or(false)
        || [".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".svg"]
            .iter()
            .any(|extension| name.to_ascii_lowercase().ends_with(extension))
        || bytes.starts_with(&[0x89, b'P', b'N', b'G'])
        || bytes.starts_with(&[0xFF, 0xD8, 0xFF])
        || bytes.starts_with(b"GIF87a")
        || bytes.starts_with(b"GIF89a")
        || is_webp_bytes(bytes)
}

fn resolve_image_mime_type(mime_type: Option<&str>, name: &str, bytes: &[u8]) -> String {
    if let Some(mime_type) = mime_type.filter(|value| value.trim().starts_with("image/")) {
        return mime_type.to_string();
    }

    if name.to_ascii_lowercase().ends_with(".png") || bytes.starts_with(&[0x89, b'P', b'N', b'G']) {
        return "image/png".into();
    }
    if name.to_ascii_lowercase().ends_with(".jpg")
        || name.to_ascii_lowercase().ends_with(".jpeg")
        || bytes.starts_with(&[0xFF, 0xD8, 0xFF])
    {
        return "image/jpeg".into();
    }
    if name.to_ascii_lowercase().ends_with(".gif")
        || bytes.starts_with(b"GIF87a")
        || bytes.starts_with(b"GIF89a")
    {
        return "image/gif".into();
    }
    if name.to_ascii_lowercase().ends_with(".webp") || is_webp_bytes(bytes) {
        return "image/webp".into();
    }
    if name.to_ascii_lowercase().ends_with(".bmp") {
        return "image/bmp".into();
    }
    if name.to_ascii_lowercase().ends_with(".svg") {
        return "image/svg+xml".into();
    }

    "image/png".into()
}

fn is_url_likely_pdf(url: &Url) -> bool {
    url.path().to_ascii_lowercase().ends_with(".pdf")
}

fn is_webp_bytes(bytes: &[u8]) -> bool {
    bytes.len() >= 12 && &bytes[..4] == b"RIFF" && &bytes[8..12] == b"WEBP"
}

fn normalize_url_source_name(url: &Url, title: &str) -> String {
    let trimmed_title = title.trim();
    if !trimmed_title.is_empty() {
        return trimmed_title.to_string();
    }

    url.host_str()
        .map(str::to_string)
        .unwrap_or_else(|| url.to_string())
}

fn ai_config_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let app_config_dir = app
        .path()
        .app_config_dir()
        .map_err(|error| format!("Failed to resolve app config directory: {error}"))?;
    fs::create_dir_all(&app_config_dir)
        .map_err(|error| format!("Failed to create app config directory: {error}"))?;
    Ok(app_config_dir)
}

fn ai_settings_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(ai_config_dir(app)?.join(AI_SETTINGS_FILE_NAME))
}

fn ai_token_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(ai_config_dir(app)?.join(AI_TOKEN_FILE_NAME))
}

fn read_ai_settings_file(path: &Path) -> Result<AiSettingsFile, String> {
    if !path.exists() {
        return Ok(default_ai_settings_file());
    }

    let text = fs::read_to_string(path)
        .map_err(|error| format!("Failed to read AI settings file: {error}"))?;
    let parsed: AiSettingsFile = serde_json::from_str(&text)
        .map_err(|error| format!("Failed to parse AI settings file: {error}"))?;

    Ok(AiSettingsFile {
        enabled: parsed.enabled,
        base_url: normalize_base_url(&parsed.base_url),
        model: parsed.model.trim().to_string(),
        runtime_profile: parsed.runtime_profile,
        system_prompt_template: normalize_prompt_template(
            Some(&parsed.system_prompt_template),
            DEFAULT_SYSTEM_PROMPT_TEMPLATE,
        ),
        user_prompt_template: normalize_prompt_template(
            Some(&parsed.user_prompt_template),
            DEFAULT_USER_PROMPT_TEMPLATE,
        ),
        drawio_system_prompt_template: normalize_prompt_template(
            Some(&parsed.drawio_system_prompt_template),
            DEFAULT_DRAWIO_SYSTEM_PROMPT_TEMPLATE,
        ),
        drawio_user_prompt_template: normalize_prompt_template(
            Some(&parsed.drawio_user_prompt_template),
            DEFAULT_DRAWIO_USER_PROMPT_TEMPLATE,
        ),
        mindmap_system_prompt_template: normalize_prompt_template(
            Some(&parsed.mindmap_system_prompt_template),
            DEFAULT_MINDMAP_SYSTEM_PROMPT_TEMPLATE,
        ),
        mindmap_user_prompt_template: normalize_prompt_template(
            Some(&parsed.mindmap_user_prompt_template),
            DEFAULT_MINDMAP_USER_PROMPT_TEMPLATE,
        ),
        debug_logging_enabled: parsed.debug_logging_enabled,
    })
}

fn write_ai_settings_file(path: &Path, settings: &AiSettingsFile) -> Result<(), String> {
    let serialized = serde_json::to_string_pretty(settings)
        .map_err(|error| format!("Failed to serialize AI settings: {error}"))?;
    fs::write(path, serialized)
        .map_err(|error| format!("Failed to write AI settings file: {error}"))
}

fn default_ai_settings_file() -> AiSettingsFile {
    AiSettingsFile {
        enabled: false,
        base_url: String::new(),
        model: String::new(),
        runtime_profile: AiProviderRuntimeProfile::default(),
        system_prompt_template: default_system_prompt_template(),
        user_prompt_template: default_user_prompt_template(),
        drawio_system_prompt_template: default_drawio_system_prompt_template(),
        drawio_user_prompt_template: default_drawio_user_prompt_template(),
        mindmap_system_prompt_template: default_mindmap_system_prompt_template(),
        mindmap_user_prompt_template: default_mindmap_user_prompt_template(),
        debug_logging_enabled: false,
    }
}

fn default_system_prompt_template() -> String {
    DEFAULT_SYSTEM_PROMPT_TEMPLATE.into()
}

fn default_user_prompt_template() -> String {
    DEFAULT_USER_PROMPT_TEMPLATE.into()
}

fn default_drawio_system_prompt_template() -> String {
    DEFAULT_DRAWIO_SYSTEM_PROMPT_TEMPLATE.into()
}

fn default_drawio_user_prompt_template() -> String {
    DEFAULT_DRAWIO_USER_PROMPT_TEMPLATE.into()
}

fn default_mindmap_system_prompt_template() -> String {
    DEFAULT_MINDMAP_SYSTEM_PROMPT_TEMPLATE.into()
}

fn default_mindmap_user_prompt_template() -> String {
    DEFAULT_MINDMAP_USER_PROMPT_TEMPLATE.into()
}

fn normalize_prompt_template(value: Option<&str>, fallback: &str) -> String {
    let template = value.unwrap_or("").trim();
    if template.is_empty() {
        return fallback.into();
    }

    if fallback == DEFAULT_SYSTEM_PROMPT_TEMPLATE
        && template == LEGACY_DEFAULT_SYSTEM_PROMPT_TEMPLATE
    {
        return DEFAULT_SYSTEM_PROMPT_TEMPLATE.into();
    }

    if fallback == DEFAULT_DRAWIO_SYSTEM_PROMPT_TEMPLATE
        && template == LEGACY_DEFAULT_DRAWIO_SYSTEM_PROMPT_TEMPLATE
    {
        return DEFAULT_DRAWIO_SYSTEM_PROMPT_TEMPLATE.into();
    }

    if fallback == DEFAULT_DRAWIO_USER_PROMPT_TEMPLATE
        && template == LEGACY_DEFAULT_DRAWIO_USER_PROMPT_TEMPLATE
    {
        return DEFAULT_DRAWIO_USER_PROMPT_TEMPLATE.into();
    }

    template.replace("\r\n", "\n")
}

fn read_ai_token(app: &AppHandle) -> Result<Option<String>, String> {
    let path = ai_token_path(app)?;
    let key = derive_token_key(&machine_token_context()?);
    read_ai_token_from_path(&path, &key)
}

fn read_ai_token_from_path(path: &Path, key: &[u8; 32]) -> Result<Option<String>, String> {
    if !path.exists() {
        return Ok(None);
    }

    let encrypted = fs::read(path)
        .map_err(|error| format!("Failed to read encrypted AI token file: {error}"))?;
    let token = decrypt_ai_token_bytes(&encrypted, key)?;
    if token.trim().is_empty() {
        return Ok(None);
    }

    Ok(Some(token))
}

fn write_ai_token(app: &AppHandle, token: &str) -> Result<(), String> {
    let path = ai_token_path(app)?;
    let key = derive_token_key(&machine_token_context()?);
    let encrypted = encrypt_ai_token_bytes(token, &key)?;
    fs::write(&path, encrypted)
        .map_err(|error| format!("Failed to write encrypted AI token file: {error}"))?;
    tighten_token_file_permissions(&path)?;
    Ok(())
}

fn clear_ai_token(app: &AppHandle) -> Result<(), String> {
    let path = ai_token_path(app)?;
    if !path.exists() {
        return Ok(());
    }

    fs::remove_file(path)
        .map_err(|error| format!("Failed to clear encrypted AI token file: {error}"))
}

fn machine_token_context() -> Result<String, String> {
    let machine_id = machine_uid::get()
        .map_err(|error| format!("Failed to derive a machine-bound token key: {error}"))?;
    let username = env::var("USER")
        .or_else(|_| env::var("USERNAME"))
        .unwrap_or_else(|_| "unknown-user".into());

    Ok(format!("{AI_TOKEN_CONTEXT}:{username}:{machine_id}"))
}

fn derive_token_key(context: &str) -> [u8; 32] {
    let digest = Sha256::digest(context.as_bytes());
    let mut key = [0_u8; 32];
    key.copy_from_slice(&digest);
    key
}

fn encrypt_ai_token_bytes(token: &str, key: &[u8; 32]) -> Result<Vec<u8>, String> {
    let cipher = Aes256GcmSiv::new_from_slice(key)
        .map_err(|error| format!("Failed to initialize local token encryption: {error}"))?;
    let mut nonce_bytes = [0_u8; AI_TOKEN_NONCE_LEN];
    OsRng.fill_bytes(&mut nonce_bytes);
    let nonce = Nonce::from_slice(&nonce_bytes);
    let ciphertext = cipher
        .encrypt(nonce, token.as_bytes())
        .map_err(|_| "Failed to encrypt the AI token for local storage.".to_string())?;

    let mut data =
        Vec::with_capacity(AI_TOKEN_FILE_MAGIC.len() + nonce_bytes.len() + ciphertext.len());
    data.extend_from_slice(AI_TOKEN_FILE_MAGIC);
    data.extend_from_slice(&nonce_bytes);
    data.extend_from_slice(&ciphertext);
    Ok(data)
}

fn decrypt_ai_token_bytes(encrypted: &[u8], key: &[u8; 32]) -> Result<String, String> {
    if encrypted.len() <= AI_TOKEN_FILE_MAGIC.len() + AI_TOKEN_NONCE_LEN {
        return Err("Encrypted AI token file is truncated.".into());
    }

    if &encrypted[..AI_TOKEN_FILE_MAGIC.len()] != AI_TOKEN_FILE_MAGIC {
        return Err("Encrypted AI token file format is unsupported.".into());
    }

    let nonce_start = AI_TOKEN_FILE_MAGIC.len();
    let nonce_end = nonce_start + AI_TOKEN_NONCE_LEN;
    let cipher = Aes256GcmSiv::new_from_slice(key)
        .map_err(|error| format!("Failed to initialize local token decryption: {error}"))?;
    let plaintext = cipher
        .decrypt(
            Nonce::from_slice(&encrypted[nonce_start..nonce_end]),
            &encrypted[nonce_end..],
        )
        .map_err(|_| "Failed to decrypt the stored AI token on this device.".to_string())?;

    String::from_utf8(plaintext)
        .map_err(|error| format!("Decrypted AI token is invalid UTF-8: {error}"))
}

#[cfg(unix)]
fn tighten_token_file_permissions(path: &Path) -> Result<(), String> {
    let permissions = fs::Permissions::from_mode(0o600);
    fs::set_permissions(path, permissions)
        .map_err(|error| format!("Failed to protect AI token file permissions: {error}"))
}

#[cfg(not(unix))]
fn tighten_token_file_permissions(_path: &Path) -> Result<(), String> {
    Ok(())
}

fn log_ai_error(context: &str, message: String) -> String {
    log::error!("ai.error context={} message={}", context, message);
    message
}

fn endpoint_host(endpoint: &str) -> String {
    Url::parse(endpoint)
        .ok()
        .and_then(|url| url.host_str().map(str::to_string))
        .unwrap_or_else(|| "unknown".into())
}

fn resolve_effective_token(draft_token: Option<&str>, saved_token: Option<&str>) -> Option<String> {
    let next_token = draft_token.unwrap_or("").trim();
    if !next_token.is_empty() {
        return Some(next_token.to_string());
    }

    let existing_token = saved_token.unwrap_or("").trim();
    if !existing_token.is_empty() {
        return Some(existing_token.to_string());
    }

    None
}

fn ai_http_client() -> Result<&'static Client, String> {
    static AI_HTTP_CLIENT: OnceLock<Result<Client, String>> = OnceLock::new();
    match AI_HTTP_CLIENT.get_or_init(|| {
        Client::builder()
            .timeout(Duration::from_secs(AI_REQUEST_TIMEOUT_SECS))
            .build()
            .map_err(|error| format!("Failed to initialize AI client: {error}"))
    }) {
        Ok(client) => Ok(client),
        Err(error) => Err(error.clone()),
    }
}

fn ai_stream_http_client() -> Result<&'static Client, String> {
    static AI_STREAM_HTTP_CLIENT: OnceLock<Result<Client, String>> = OnceLock::new();
    match AI_STREAM_HTTP_CLIENT.get_or_init(|| {
        Client::builder()
            .timeout(Duration::from_secs(AI_STREAM_REQUEST_TIMEOUT_SECS))
            .build()
            .map_err(|error| format!("Failed to initialize AI stream client: {error}"))
    }) {
        Ok(client) => Ok(client),
        Err(error) => Err(error.clone()),
    }
}

async fn send_ai_request(
    endpoint: &str,
    token: &str,
    payload: Value,
    context: &str,
    endpoint_host: &str,
) -> Result<String, String> {
    let client =
        ai_http_client().map_err(|error| log_ai_error(&format!("{context}.client"), error))?;

    let response = client
        .post(endpoint)
        .bearer_auth(token)
        .header(reqwest::header::ACCEPT, "text/event-stream")
        .header(reqwest::header::CACHE_CONTROL, "no-cache")
        .header(reqwest::header::ACCEPT_ENCODING, "identity")
        .json(&payload)
        .send()
        .await
        .map_err(|error| {
            log_ai_error(
                &format!("{context}.http"),
                format!("AI request failed: {error}"),
            )
        })?;
    let status = response.status();
    let body = response.text().await.map_err(|error| {
        log_ai_error(
            &format!("{context}.read_body"),
            format!("Failed to read AI response: {error}"),
        )
    })?;

    if !status.is_success() {
        log::warn!(
            "ai.http_error context={} host={} status={}",
            context,
            endpoint_host,
            status
        );
        return Err(log_ai_error(
            &format!("{context}.http_status"),
            extract_http_error_message(status, &body),
        ));
    }

    Ok(body)
}

async fn send_ai_request_streaming(
    app: &AppHandle,
    endpoint: &str,
    token: &str,
    payload: Value,
    context: &str,
    endpoint_host: &str,
    request_token: u32,
    debug_context: Option<&AiDirectDebugContext>,
) -> Result<String, String> {
    let client = ai_stream_http_client()
        .map_err(|error| log_ai_error(&format!("{context}.client"), error))?;
    let debug_state = app.state::<AiDebugTraceState>();

    let response = client
        .post(endpoint)
        .bearer_auth(token)
        .header(reqwest::header::ACCEPT, "text/event-stream")
        .header(reqwest::header::CACHE_CONTROL, "no-cache")
        .header(reqwest::header::ACCEPT_ENCODING, "identity")
        .json(&payload)
        .send()
        .await
        .map_err(|error| {
            log_ai_error(
                &format!("{context}.http"),
                format!("AI request failed: {error}"),
            )
        })?;
    let status = response.status();

    if !status.is_success() {
        let body = response.text().await.map_err(|error| {
            log_ai_error(
                &format!("{context}.read_body"),
                format!("Failed to read AI response: {error}"),
            )
        })?;
        log::warn!(
            "ai.http_error context={} host={} status={}",
            context,
            endpoint_host,
            status
        );
        return Err(log_ai_error(
            &format!("{context}.http_status"),
            extract_http_error_message(status, &body),
        ));
    }

    let content_type = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .unwrap_or("")
        .to_ascii_lowercase();
    let content_encoding = response
        .headers()
        .get(reqwest::header::CONTENT_ENCODING)
        .and_then(|value| value.to_str().ok())
        .unwrap_or("")
        .to_string();
    let transfer_encoding = response
        .headers()
        .get(reqwest::header::TRANSFER_ENCODING)
        .and_then(|value| value.to_str().ok())
        .unwrap_or("")
        .to_string();
    if let Some(debug_context) = debug_context {
        maybe_append_ai_direct_debug_event(
            app,
            &debug_state,
            debug_context,
            "stream_opened",
            Some(json!({
                "context": context,
                "status": status.as_u16(),
                "contentType": &content_type,
                "contentEncoding": &content_encoding,
                "transferEncoding": &transfer_encoding,
                "sse": content_type.contains("text/event-stream"),
            })),
        );
    }
    if !content_type.contains("text/event-stream") {
        let body = response.text().await.map_err(|error| {
            log_ai_error(
                &format!("{context}.read_body"),
                format!("Failed to read AI response: {error}"),
            )
        })?;
        let response_json: Value = serde_json::from_str(&body).map_err(|error| {
            log_ai_error(
                &format!("{context}.parse_json"),
                format!("Failed to parse AI response JSON: {error}"),
            )
        })?;
        let content = extract_response_content(&response_json)
            .map_err(|error| log_ai_error(&format!("{context}.extract_content"), error))?;
        emit_ai_stream_chunk(app, request_token, "content", &content)
            .map_err(|error| log_ai_error(&format!("{context}.emit_chunk"), error))?;
        if let Some(debug_context) = debug_context {
            maybe_append_ai_direct_debug_event(
                app,
                &debug_state,
                debug_context,
                "stream_delta",
                Some(json!({
                    "kind": "content",
                    "sequence": 0,
                    "chunkChars": content.chars().count(),
                    "totalChars": content.chars().count(),
                })),
            );
            maybe_append_ai_direct_debug_event(
                app,
                &debug_state,
                debug_context,
                "stream_completed",
                Some(json!({
                    "context": context,
                    "mode": "non_sse",
                    "reasoningChars": 0,
                    "contentChars": content.chars().count(),
                })),
            );
        }
        return Ok(content);
    }

    let mut stream = response.bytes_stream();
    let mut pending_utf8 = Vec::new();
    let mut line_buffer = String::new();
    let mut event_lines = Vec::new();
    let mut collected = String::new();
    let mut done = false;
    let mut stream_failure: Option<String> = None;
    let mut stream_debug = DirectStreamDebugState::default();

    while let Some(next_chunk) = stream.next().await {
        let chunk = match next_chunk {
            Ok(chunk) => chunk,
            Err(error) => {
                stream_failure = Some(format!(
                    "Failed to read AI stream chunk: {error} (host={endpoint_host}; content-type={content_type}; content-encoding={content_encoding}; transfer-encoding={transfer_encoding})"
                ));
                break;
            }
        };
        pending_utf8.extend_from_slice(&chunk);
        if let Err(error) = decode_stream_utf8(&mut pending_utf8, &mut line_buffer) {
            stream_failure = Some(error);
            break;
        }
        match process_sse_lines(
            app,
            request_token,
            &mut line_buffer,
            &mut event_lines,
            &mut collected,
            debug_context,
            &mut stream_debug,
            context,
        ) {
            Ok(true) => {
                done = true;
                break;
            }
            Ok(false) => {}
            Err(error) => {
                stream_failure = Some(error);
                break;
            }
        }
    }

    if !done {
        match finalize_sse_buffers(
            app,
            request_token,
            &mut pending_utf8,
            &mut line_buffer,
            &mut event_lines,
            &mut collected,
            debug_context,
            &mut stream_debug,
        ) {
            Ok(_) => {}
            Err(error) => {
                if stream_failure.is_none() {
                    return Err(log_ai_error(&format!("{context}.parse_stream"), error));
                }

                stream_failure = Some(format!(
                    "{}; failed to finalize buffered SSE data: {}",
                    stream_failure.unwrap_or_default(),
                    error
                ));
            }
        }
    }

    if let Some(error) = stream_failure {
        if let Some(debug_context) = debug_context {
            maybe_append_ai_direct_debug_event(
                app,
                &debug_state,
                debug_context,
                "stream_fallback_started",
                Some(json!({
                    "context": context,
                    "reason": &error,
                    "collectedChars": collected.chars().count(),
                    "done": done,
                })),
            );
        }
        log::warn!(
            "ai.stream.fallback context={} host={} request_token={} collected_chars={} done={} reason={}",
            context,
            endpoint_host,
            request_token,
            collected.chars().count(),
            done,
            error
        );
        return send_ai_request_stream_fallback(endpoint, token, &payload, context, endpoint_host)
            .await
            .map(|content| {
                if let Some(debug_context) = debug_context {
                    maybe_append_ai_direct_debug_event(
                        app,
                        &debug_state,
                        debug_context,
                        "stream_fallback_succeeded",
                        Some(json!({
                            "context": context,
                            "contentChars": content.chars().count(),
                        })),
                    );
                    maybe_append_ai_direct_debug_event(
                        app,
                        &debug_state,
                        debug_context,
                        "stream_completed",
                        Some(json!({
                            "context": context,
                            "mode": "fallback",
                            "reasoningChars": stream_debug.reasoning_chars,
                            "contentChars": content.chars().count(),
                        })),
                    );
                }
                content
            })
            .map_err(|fallback_error| {
                log_ai_error(
                    &format!("{context}.stream_fallback"),
                    format!(
                        "Streaming failed and non-streaming fallback also failed. stream_error={error}; fallback_error={fallback_error}"
                    ),
                )
            });
    }

    log::info!(
        "ai.stream.complete context={} host={} request_token={} collected_chars={} done={}",
        context,
        endpoint_host,
        request_token,
        collected.chars().count(),
        done
    );
    if let Some(debug_context) = debug_context {
        maybe_append_ai_direct_debug_event(
            app,
            &debug_state,
            debug_context,
            "stream_completed",
            Some(json!({
                "context": context,
                "mode": "sse",
                "done": done,
                "reasoningChars": stream_debug.reasoning_chars,
                "contentChars": stream_debug.content_chars,
            })),
        );
    }

    Ok(collected)
}

async fn send_ai_request_stream_fallback(
    endpoint: &str,
    token: &str,
    payload: &Value,
    context: &str,
    endpoint_host: &str,
) -> Result<String, String> {
    let mut fallback_payload = payload.clone();
    if let Some(object) = fallback_payload.as_object_mut() {
        object.insert("stream".into(), Value::Bool(false));
    }

    let body = send_ai_request(
        endpoint,
        token,
        fallback_payload,
        &format!("{context}.fallback"),
        endpoint_host,
    )
    .await?;
    let response_json: Value = serde_json::from_str(&body)
        .map_err(|error| format!("Failed to parse AI fallback response JSON: {error}"))?;
    extract_response_content(&response_json)
}

#[derive(Debug)]
struct ConversationStreamFailure {
    message: String,
    reasoning_output: String,
    partial_output: String,
    cancelled: bool,
}

#[derive(Debug, Default)]
struct ConversationStreamDebugState {
    next_sequence: u64,
    reasoning_chars: usize,
    content_chars: usize,
}

#[derive(Debug, Default)]
struct DirectStreamDebugState {
    next_sequence: u64,
    reasoning_chars: usize,
    content_chars: usize,
}

fn request_run_cancellation(
    state: &AiConversationRuntimeState,
    run_id: &str,
) -> Result<(), String> {
    let mut cancelled_runs = state
        .cancelled_runs
        .lock()
        .map_err(|_| "AI run cancellation lock failed.".to_string())?;
    cancelled_runs.insert(run_id.to_string());
    Ok(())
}

fn clear_run_cancellation(state: &AiConversationRuntimeState, run_id: &str) -> Result<(), String> {
    let mut cancelled_runs = state
        .cancelled_runs
        .lock()
        .map_err(|_| "AI run cancellation lock failed.".to_string())?;
    cancelled_runs.remove(run_id);
    Ok(())
}

fn is_run_cancelled(state: &AiConversationRuntimeState, run_id: &str) -> Result<bool, String> {
    let cancelled_runs = state
        .cancelled_runs
        .lock()
        .map_err(|_| "AI run cancellation lock failed.".to_string())?;
    Ok(cancelled_runs.contains(run_id))
}

fn emit_ai_conversation_event(
    app: &AppHandle,
    state: &AiConversationRuntimeState,
    conversation_id: &str,
    run_id: &str,
    event_type: &str,
    text: Option<&str>,
    error: Option<&str>,
    artifact: Option<&str>,
    tool_invocation: Option<&AiToolInvocation>,
    status: Option<&str>,
) -> Result<(), String> {
    let sequence = state.next_event_sequence.fetch_add(1, Ordering::Relaxed) + 1;
    app.emit(
        AI_CONVERSATION_EVENT_NAME,
        AiConversationEvent {
            conversation_id: conversation_id.to_string(),
            run_id: run_id.to_string(),
            sequence,
            created_at: current_timestamp_ms(),
            event_type: event_type.to_string(),
            text: text.map(str::to_string).filter(|value| !value.is_empty()),
            error: error.map(str::to_string).filter(|value| !value.is_empty()),
            artifact: artifact
                .map(str::to_string)
                .filter(|value| !value.is_empty()),
            status: status.map(str::to_string).filter(|value| !value.is_empty()),
            tool_invocation: tool_invocation.cloned(),
        },
    )
    .map_err(|error| format!("Failed to emit AI conversation event: {error}"))
}

fn emit_tool_invocation_trace(
    app: &AppHandle,
    state: &AiConversationRuntimeState,
    conversation_id: &str,
    run_id: &str,
    invocation: &AiToolInvocation,
) -> Result<(), String> {
    let started_invocation = AiToolInvocation {
        status: "started".into(),
        result: None,
        error: None,
        ..invocation.clone()
    };
    emit_ai_conversation_event(
        app,
        state,
        conversation_id,
        run_id,
        "tool_started",
        None,
        None,
        None,
        Some(&started_invocation),
        Some("running"),
    )?;

    emit_ai_conversation_event(
        app,
        state,
        conversation_id,
        run_id,
        if invocation.status == "failed" {
            "tool_failed"
        } else {
            "tool_completed"
        },
        None,
        invocation.error.as_deref(),
        None,
        Some(invocation),
        Some(if invocation.status == "failed" {
            "failed"
        } else {
            "completed"
        }),
    )
}

fn merge_tool_invocations_into_request_meta(
    request_meta: &mut Value,
    tool_invocations: &[AiToolInvocation],
    semantic_status: Option<&str>,
) {
    let Some(object) = request_meta.as_object_mut() else {
        return;
    };
    object.insert("toolInvocations".into(), json!(tool_invocations));
    if let Some(status) = semantic_status {
        if let Some(summary) = object
            .get_mut("validationSummary")
            .and_then(Value::as_object_mut)
        {
            summary.insert("semanticStatus".into(), Value::String(status.to_string()));
        }
    }
}

fn current_timestamp_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_millis() as i64)
        .unwrap_or_default()
}

fn normalize_shell_mode(value: Option<&str>) -> String {
    match value.unwrap_or("").trim() {
        "copilot" => "copilot".to_string(),
        _ => "floating".to_string(),
    }
}

fn parse_ai_tool(value: &str) -> Result<capability::AiTool, String> {
    match value.trim() {
        "mermaid" => Ok(capability::AiTool::Mermaid),
        "drawio" => Ok(capability::AiTool::Drawio),
        "mindmap" => Ok(capability::AiTool::Mindmap),
        other => Err(format!("Unsupported AI tool \"{other}\".")),
    }
}

fn sanitize_ai_content_for_tool(tool: &capability::AiTool, content: &str) -> String {
    match tool {
        capability::AiTool::Mermaid => sanitize_ai_response_text(content),
        capability::AiTool::Drawio => sanitize_ai_drawio_response_text(content),
        capability::AiTool::Mindmap => sanitize_ai_mindmap_response_text(content),
    }
}

fn build_prompt_snapshot_value(tool: &capability::AiTool, settings: &AiSettingsFile) -> Value {
    match tool {
        capability::AiTool::Mermaid => json!({
            "tool": tool.as_str(),
            "systemPromptTemplate": settings.system_prompt_template,
            "userPromptTemplate": settings.user_prompt_template,
        }),
        capability::AiTool::Drawio => json!({
            "tool": tool.as_str(),
            "systemPromptTemplate": settings.drawio_system_prompt_template,
            "userPromptTemplate": settings.drawio_user_prompt_template,
        }),
        capability::AiTool::Mindmap => json!({
            "tool": tool.as_str(),
            "systemPromptTemplate": settings.mindmap_system_prompt_template,
            "userPromptTemplate": settings.mindmap_user_prompt_template,
        }),
    }
}

#[derive(Debug, Clone)]
struct AiRunDebugContext {
    enabled: bool,
    trace_id: Option<String>,
    tool: capability::AiTool,
    stage: capability::AiExecutionStage,
    conversation_id: String,
    run_id: String,
}

#[derive(Debug, Clone)]
struct AiDirectDebugContext {
    enabled: bool,
    trace_id: Option<String>,
    tool: capability::AiTool,
    stage: capability::AiExecutionStage,
}

fn maybe_ensure_ai_debug_trace_path(
    app: &AppHandle,
    debug_state: &AiDebugTraceState,
    enabled: bool,
    trace_id: Option<&str>,
) -> Option<String> {
    match ensure_trace_path(app, debug_state, enabled, trace_id) {
        Ok(Some(path)) => Some(path.to_string_lossy().into_owned()),
        Ok(None) => None,
        Err(error) => {
            log::warn!("ai.debug.trace_path_failed error={error}");
            None
        }
    }
}

fn maybe_append_ai_debug_event(
    app: &AppHandle,
    debug_state: &AiDebugTraceState,
    enabled: bool,
    options: AppendAiDebugEventOptions,
) -> bool {
    if !enabled || options.trace_id.trim().is_empty() || options.event.trim().is_empty() {
        return false;
    }

    match append_debug_event(app, debug_state, enabled, &options) {
        Ok(written) => written,
        Err(error) => {
            log::warn!(
                "ai.debug.append_failed trace_id={} event={} error={error}",
                options.trace_id,
                options.event
            );
            false
        }
    }
}

fn maybe_append_ai_run_debug_event(
    app: &AppHandle,
    debug_state: &AiDebugTraceState,
    debug: &AiRunDebugContext,
    event: &str,
    payload: Option<Value>,
) -> bool {
    maybe_append_ai_debug_event(
        app,
        debug_state,
        debug.enabled,
        AppendAiDebugEventOptions {
            trace_id: debug.trace_id.clone().unwrap_or_default(),
            tool: debug.tool.clone(),
            stage: Some(debug.stage.clone()),
            source: Some("backend".into()),
            event: event.to_string(),
            payload,
            conversation_id: Some(debug.conversation_id.clone()),
            run_id: Some(debug.run_id.clone()),
        },
    )
}

fn maybe_append_ai_direct_debug_event(
    app: &AppHandle,
    debug_state: &AiDebugTraceState,
    debug: &AiDirectDebugContext,
    event: &str,
    payload: Option<Value>,
) -> bool {
    maybe_append_ai_debug_event(
        app,
        debug_state,
        debug.enabled,
        AppendAiDebugEventOptions {
            trace_id: debug.trace_id.clone().unwrap_or_default(),
            tool: debug.tool.clone(),
            stage: Some(debug.stage.clone()),
            source: Some("backend".into()),
            event: event.to_string(),
            payload,
            conversation_id: None,
            run_id: None,
        },
    )
}

fn maybe_append_ai_direct_trace_failed(
    app: &AppHandle,
    debug_state: &AiDebugTraceState,
    debug: &AiDirectDebugContext,
    error: &str,
    payload: Option<Value>,
) -> bool {
    let payload = match payload {
        Some(Value::Object(mut object)) => {
            object.insert("error".into(), Value::String(error.to_string()));
            Value::Object(object)
        }
        Some(other) => json!({
            "error": error,
            "details": other,
        }),
        None => json!({
            "error": error,
        }),
    };

    maybe_append_ai_direct_debug_event(app, debug_state, debug, "trace_failed", Some(payload))
}

fn request_meta_string_field(request_meta: Option<&Value>, key: &str) -> Option<String> {
    request_meta
        .and_then(Value::as_object)
        .and_then(|object| object.get(key))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_string)
}

fn maybe_append_trace_event_from_run(
    app: &AppHandle,
    debug_state: &AiDebugTraceState,
    run: &AiRunRecord,
    event: &str,
    payload: Option<Value>,
) -> bool {
    let trace_id = request_meta_string_field(run.request_meta.as_ref(), "debugTraceId");
    if trace_id.is_none() {
        return false;
    }

    let debug_enabled = ai_settings_path(app)
        .ok()
        .and_then(|path| read_ai_settings_file(&path).ok())
        .map(|settings| settings.debug_logging_enabled)
        .unwrap_or(false);
    let tool = parse_ai_tool(&run.tool).unwrap_or(capability::AiTool::Mermaid);
    let stage = if run.stage.trim().eq_ignore_ascii_case("repair") {
        capability::AiExecutionStage::Repair
    } else {
        capability::AiExecutionStage::Generate
    };

    maybe_append_ai_debug_event(
        app,
        debug_state,
        debug_enabled,
        AppendAiDebugEventOptions {
            trace_id: trace_id.unwrap_or_default(),
            tool,
            stage: Some(stage),
            source: Some("backend".into()),
            event: event.to_string(),
            payload,
            conversation_id: Some(run.conversation_id.clone()),
            run_id: Some(run.id.clone()),
        },
    )
}

fn build_execution_plan_debug_summary(
    execution_plan: Option<&capability::AiExecutionPlanSnapshot>,
) -> Value {
    execution_plan.map_or_else(
        || Value::Null,
        |plan| {
            json!({
                "executionPlanId": plan.execution_plan_id,
                "snapshotHash": plan.snapshot_hash,
                "stage": plan.stage,
                "selectionMode": plan.selection_mode,
                "selectedSkillIds": plan.selected_skill_ids,
                "selectedPrimarySkillIds": plan.selected_primary_skill_ids,
                "selectedAuxiliarySkillIds": plan.selected_auxiliary_skill_ids,
                "selectedLibraryIds": plan.selected_library_ids,
                "reason": plan.reason,
                "compiledProtocolProfile": plan.compiled_protocol_profile,
                "compiledPromptProfileVersion": plan.compiled_prompt_profile_version,
            })
        },
    )
}

fn extract_prompt_debug_payload(
    payload: &Value,
    execution_plan: Option<&capability::AiExecutionPlanSnapshot>,
) -> Value {
    let system_prompt = payload
        .get("messages")
        .and_then(Value::as_array)
        .and_then(|messages| messages.first())
        .and_then(|message| message.get("content"))
        .cloned()
        .unwrap_or(Value::Null);
    let user_prompt = payload
        .get("messages")
        .and_then(Value::as_array)
        .and_then(|messages| messages.get(1))
        .and_then(|message| message.get("content"))
        .cloned()
        .unwrap_or(Value::Null);

    json!({
        "model": payload.get("model").cloned().unwrap_or(Value::Null),
        "temperature": payload.get("temperature").cloned().unwrap_or(Value::Null),
        "stream": payload.get("stream").cloned().unwrap_or(Value::Null),
        "systemPrompt": system_prompt,
        "userPrompt": user_prompt,
        "executionPlan": build_execution_plan_debug_summary(execution_plan),
    })
}

fn sha256_hex(bytes: &[u8]) -> String {
    let mut digest = Sha256::new();
    digest.update(bytes);
    let hash = digest.finalize();
    hash.iter()
        .map(|byte| format!("{byte:02x}"))
        .collect::<String>()
}

fn infer_attachment_extension(kind: &str, mime_type: &str) -> &'static str {
    if kind == "image" {
        if mime_type.contains("jpeg") || mime_type.contains("jpg") {
            return "jpg";
        }
        if mime_type.contains("webp") {
            return "webp";
        }
        if mime_type.contains("gif") {
            return "gif";
        }
        return "png";
    }

    if mime_type.contains("markdown") {
        return "md";
    }
    if mime_type.contains("json") {
        return "json";
    }
    if mime_type.contains("xml") {
        return "xml";
    }
    if mime_type.contains("csv") {
        return "csv";
    }
    if mime_type.contains("yaml") || mime_type.contains("yml") {
        return "yml";
    }
    "txt"
}

fn decode_data_url_bytes(data_url: &str) -> Result<(String, Vec<u8>), String> {
    let Some(data_prefix) = data_url.strip_prefix("data:") else {
        return Err("Image attachment data URL is missing the data: prefix.".into());
    };
    let Some((metadata, payload)) = data_prefix.split_once(",") else {
        return Err("Image attachment data URL is malformed.".into());
    };
    let mime_type = metadata
        .split(';')
        .next()
        .filter(|value| !value.trim().is_empty())
        .unwrap_or("image/png")
        .to_string();
    if !metadata.contains(";base64") {
        return Err("Image attachment data URL must be base64 encoded.".into());
    }
    let bytes = BASE64_STANDARD
        .decode(payload.trim())
        .map_err(|error| format!("Failed to decode image attachment data URL: {error}"))?;
    Ok((mime_type, bytes))
}

fn build_data_url(mime_type: &str, bytes: &[u8]) -> String {
    format!(
        "data:{};base64,{}",
        mime_type.trim(),
        BASE64_STANDARD.encode(bytes)
    )
}

fn describe_attachment_kind(kind: &str) -> &str {
    match kind {
        "image" => "Image",
        "pdf" => "PDF",
        "url" => "URL",
        _ => "Text",
    }
}

fn persist_message_input_sources(
    app: &AppHandle,
    connection: &rusqlite::Connection,
    state: &AiConversationStoreState,
    message_id: &str,
    input_source_ids: Option<&[String]>,
) -> Result<Vec<AiAttachmentRecord>, String> {
    let sources = resolve_cached_input_sources(app, input_source_ids)?;
    let assets_dir = ai_assets_dir(app)?;
    let mut attachments = Vec::new();

    for source in sources {
        match source {
            CachedAiInputSource::Text(text_source) => {
                let bytes = text_source.text.as_bytes().to_vec();
                let sha256 = sha256_hex(&bytes);
                let mime_type = text_source
                    .summary
                    .mime_type
                    .clone()
                    .unwrap_or_else(|| "text/plain".to_string());
                let extension = infer_attachment_extension(
                    match text_source.summary.kind {
                        AiInputSourceKind::Pdf => "pdf",
                        AiInputSourceKind::Url => "url",
                        _ => "text",
                    },
                    &mime_type,
                );
                let asset_path = assets_dir.join(format!("{sha256}.{extension}"));
                if !asset_path.exists() {
                    fs::write(&asset_path, bytes).map_err(|error| {
                        format!("Failed to persist AI text attachment: {error}")
                    })?;
                }
                let attachment = insert_attachment(
                    connection,
                    state,
                    InsertAttachmentOptions {
                        message_id,
                        kind: match text_source.summary.kind {
                            AiInputSourceKind::Pdf => "pdf",
                            AiInputSourceKind::Url => "url",
                            _ => "text",
                        },
                        name: text_source.summary.name.as_str(),
                        mime_type: Some(mime_type.as_str()),
                        source_uri: text_source.summary.source_uri.as_deref(),
                        char_count: text_source.summary.char_count.map(|value| value as i64),
                        sha256: &sha256,
                        file_path: &asset_path.to_string_lossy(),
                    },
                )?;
                attachments.push(attachment);
            }
            CachedAiInputSource::Image(image_source) => {
                let (mime_type, bytes) = decode_data_url_bytes(&image_source.data_url)?;
                let sha256 = sha256_hex(&bytes);
                let extension = infer_attachment_extension("image", &mime_type);
                let asset_path = assets_dir.join(format!("{sha256}.{extension}"));
                if !asset_path.exists() {
                    fs::write(&asset_path, bytes).map_err(|error| {
                        format!("Failed to persist AI image attachment: {error}")
                    })?;
                }
                let attachment = insert_attachment(
                    connection,
                    state,
                    InsertAttachmentOptions {
                        message_id,
                        kind: "image",
                        name: "Image attachment",
                        mime_type: Some(mime_type.as_str()),
                        source_uri: None,
                        char_count: None,
                        sha256: &sha256,
                        file_path: &asset_path.to_string_lossy(),
                    },
                )?;
                attachments.push(attachment);
            }
        }
    }

    Ok(attachments)
}

fn resolve_message_input_context(
    _app: &AppHandle,
    connection: &rusqlite::Connection,
    model: &str,
    message: &AiConversationMessage,
    merge_mode: bool,
) -> Result<ResolvedAiInputContext, String> {
    let attachments = list_attachments_for_message(connection, &message.id)?;
    let effective_prompt =
        build_effective_input_prompt(&message.text, merge_mode, !attachments.is_empty());
    let mut text_sections = Vec::new();
    let mut image_data_urls = Vec::new();

    for (index, attachment) in attachments.iter().enumerate() {
        if attachment.kind == "image" {
            let bytes = fs::read(&attachment.file_path)
                .map_err(|error| format!("Failed to read stored AI image attachment: {error}"))?;
            let mime_type = attachment
                .mime_type
                .clone()
                .unwrap_or_else(|| "image/png".to_string());
            image_data_urls.push(build_data_url(&mime_type, &bytes));
            continue;
        }

        let text = fs::read_to_string(&attachment.file_path)
            .map_err(|error| format!("Failed to read stored AI text attachment: {error}"))?;
        let source_uri_line = attachment
            .source_uri
            .as_ref()
            .map(|uri| format!("\nSource URI: {uri}"))
            .unwrap_or_default();
        text_sections.push(format!(
            "[{}] {}: {}{}\n{}",
            index + 1,
            describe_attachment_kind(&attachment.kind),
            attachment.name,
            source_uri_line,
            text
        ));
    }

    if !image_data_urls.is_empty() && model_is_obviously_text_only(model) {
        return Err(format!(
            "Model \"{}\" does not appear to support image inputs. Choose a vision-capable model or remove the image source.",
            model.trim()
        ));
    }

    Ok(ResolvedAiInputContext {
        prompt: effective_prompt,
        text_context: if text_sections.is_empty() {
            String::new()
        } else {
            format!("Input sources:\n{}\n", text_sections.join("\n\n"))
        },
        image_data_urls,
    })
}

fn finalize_ai_artifact_record(
    connection: &rusqlite::Connection,
    state: &AiConversationStoreState,
    options: &FinalizeAiArtifactOptions,
) -> Result<AiArtifactVersion, String> {
    let run = get_run(connection, options.run_id.trim())?;
    if run.conversation_id != options.conversation_id.trim() {
        return Err("AI artifact finalization target does not match the run conversation.".into());
    }

    let content = options.content.trim().to_string();
    if content.is_empty() {
        return Err("AI artifact content is empty.".into());
    }
    let canonical_content = options
        .canonical_content
        .as_deref()
        .unwrap_or(content.as_str())
        .trim()
        .to_string();
    let apply = options.apply.unwrap_or(false);
    let validation_error = options
        .validation_error
        .as_deref()
        .unwrap_or("")
        .trim()
        .to_string();

    let assistant_message = insert_message(
        connection,
        state,
        CreateMessageOptions {
            conversation_id: options.conversation_id.trim(),
            run_id: Some(options.run_id.trim()),
            role: "assistant",
            text: if options.valid {
                canonical_content.as_str()
            } else {
                content.as_str()
            },
            reasoning: run.reasoning_output.as_str(),
            error: validation_error.as_str(),
        },
    )?;
    set_run_assistant_message(connection, options.run_id.trim(), &assistant_message.id)?;

    let version = create_artifact_version(
        connection,
        state,
        CreateArtifactVersionOptions {
            conversation_id: options.conversation_id.trim(),
            run_id: Some(options.run_id.trim()),
            tool: run.tool.as_str(),
            content: content.as_str(),
            canonical_content: canonical_content.as_str(),
            valid: options.valid,
            validation_error: validation_error.as_str(),
            applied: apply,
        },
    )?;

    finalize_run(
        connection,
        FinalizeRunOptions {
            run_id: options.run_id.trim().to_string(),
            status: if options.valid {
                "completed-success".to_string()
            } else {
                "completed-error".to_string()
            },
            partial_output: run.partial_output,
            reasoning_output: run.reasoning_output,
            artifact_candidate: if options.valid {
                canonical_content
            } else {
                content
            },
            error: if options.valid {
                String::new()
            } else {
                validation_error.clone()
            },
            validation_errors: if validation_error.is_empty() {
                None
            } else {
                Some(json!({ "validationError": validation_error }))
            },
            artifact_applied: apply,
            assistant_message_id: Some(assistant_message.id),
        },
    )?;

    Ok(version)
}

async fn start_ai_conversation_run(
    app: AppHandle,
    options: StartAiRunOptions,
) -> Result<AiRunRecord, String> {
    let conversation_state = app.state::<AiConversationStoreState>();
    let runtime_state = app.state::<AiConversationRuntimeState>();
    let debug_state = app.state::<AiDebugTraceState>();
    let connection = open_connection(&app, &conversation_state)?;
    let conversation = get_conversation_summary(&connection, options.conversation_id.trim())?;
    let tool = parse_ai_tool(&conversation.tool)?;
    let user_message = get_message(&connection, options.user_message_id.trim())?;

    if user_message.conversation_id != conversation.id {
        return Err("AI run user message does not belong to the selected conversation.".into());
    }

    let (settings, token, endpoint, endpoint_host) =
        prepare_generate_ai_request(&app, "start_ai_run")?;
    let merge_mode = options.merge_mode.unwrap_or(false);
    let execution_stage = options.execution_stage.clone().unwrap_or_default();
    let debug_trace_id = normalize_optional_string(options.debug_trace_id.as_deref());
    let debug_log_path = maybe_ensure_ai_debug_trace_path(
        &app,
        &debug_state,
        settings.debug_logging_enabled,
        debug_trace_id.as_deref(),
    );
    let input_context = resolve_message_input_context(
        &app,
        &connection,
        &settings.model,
        &user_message,
        merge_mode,
    )?;
    let attachment_summaries = list_attachments_for_message(&connection, &user_message.id)?
        .into_iter()
        .map(|attachment| {
            json!({
                "id": attachment.id,
                "kind": attachment.kind,
                "name": attachment.name,
                "mimeType": attachment.mime_type,
                "charCount": attachment.char_count,
                "sourceUri": attachment.source_uri,
                "sha256": attachment.sha256,
            })
        })
        .collect::<Vec<_>>();
    let execution_plan = resolve_optional_execution_plan(
        &app,
        options.execution_plan_id.as_deref(),
        options.execution_snapshot_hash.as_deref(),
    )?;
    let requested_runtime_profile = options
        .runtime_profile_override
        .clone()
        .unwrap_or_else(|| settings.runtime_profile.clone());
    let provider_capabilities = detect_provider_capabilities(&settings.base_url, &settings.model);
    let runtime_selection = select_provider_runtime(
        &tool,
        requested_runtime_profile.clone(),
        provider_capabilities.clone(),
        true,
    );
    let prompt_snapshot = build_prompt_snapshot_value(&tool, &settings);
    maybe_append_ai_debug_event(
        &app,
        &debug_state,
        settings.debug_logging_enabled,
        AppendAiDebugEventOptions {
            trace_id: debug_trace_id.clone().unwrap_or_default(),
            tool: tool.clone(),
            stage: Some(execution_stage.clone()),
            source: Some("backend".into()),
            event: "run_requested".into(),
            payload: Some(json!({
                "prompt": &user_message.text,
                "mergeMode": merge_mode,
                "currentContent": &options.current_content,
                "previousContent": &options.previous_content,
                "validationError": &options.validation_error,
                "shellMode": normalize_shell_mode(options.shell_mode.as_deref()),
                "requestedRuntimeProfile": requested_runtime_profile.as_str(),
                "executionPlan": build_execution_plan_debug_summary(execution_plan.as_ref()),
            })),
            conversation_id: Some(conversation.id.clone()),
            run_id: None,
        },
    );
    maybe_append_ai_debug_event(
        &app,
        &debug_state,
        settings.debug_logging_enabled,
        AppendAiDebugEventOptions {
            trace_id: debug_trace_id.clone().unwrap_or_default(),
            tool: tool.clone(),
            stage: Some(execution_stage.clone()),
            source: Some("backend".into()),
            event: "input_sources_resolved".into(),
            payload: Some(json!({
                "attachments": attachment_summaries,
                "textContextChars": input_context.text_context.chars().count(),
                "imageCount": input_context.image_data_urls.len(),
            })),
            conversation_id: Some(conversation.id.clone()),
            run_id: None,
        },
    );
    maybe_append_ai_debug_event(
        &app,
        &debug_state,
        settings.debug_logging_enabled,
        AppendAiDebugEventOptions {
            trace_id: debug_trace_id.clone().unwrap_or_default(),
            tool: tool.clone(),
            stage: Some(execution_stage.clone()),
            source: Some("backend".into()),
            event: "runtime_selected".into(),
            payload: Some(json!({
                "requestedRuntimeProfile": requested_runtime_profile.as_str(),
                "runtimeProfile": runtime_selection.runtime_profile.as_str(),
                "providerAdapter": runtime_selection.provider_adapter.as_str(),
                "toolProtocolVersion": runtime_selection.tool_protocol_version,
                "providerCapabilities": &runtime_selection.provider_capabilities,
                "runtimeFallbackReason": &runtime_selection.fallback_reason,
            })),
            conversation_id: Some(conversation.id.clone()),
            run_id: None,
        },
    );
    let mut request_meta = json!({
        "mergeMode": merge_mode,
        "shellMode": normalize_shell_mode(options.shell_mode.as_deref()),
        "conversationId": conversation.id,
        "userMessageId": user_message.id,
        "filePath": conversation.file_path,
        "documentKind": conversation.document_kind,
        "validationError": options.validation_error.as_deref().unwrap_or(""),
        "requestedRuntimeProfile": requested_runtime_profile.as_str(),
        "runtimeProfile": runtime_selection.runtime_profile.as_str(),
        "providerAdapter": runtime_selection.provider_adapter.as_str(),
        "toolProtocolVersion": runtime_selection.tool_protocol_version,
        "providerCapabilities": runtime_selection.provider_capabilities,
        "validationSummary": {
            "semanticValidator": if tool == capability::AiTool::Drawio {
                "backend-ready"
            } else {
                "none"
            },
            "semanticStatus": "pending",
            "selectedLibraries": execution_plan
                .as_ref()
                .map(|plan| plan.selected_library_ids.clone())
                .unwrap_or_default(),
        },
        "runtimeFallbackReason": runtime_selection.fallback_reason,
        "debugTraceId": debug_trace_id,
        "debugLogPath": debug_log_path,
        "attemptKind": match &execution_stage {
            capability::AiExecutionStage::Repair => "repair",
            capability::AiExecutionStage::Generate => "generate",
        },
    });

    let run = create_run(
        &connection,
        &conversation_state,
        CreateRunOptions {
            conversation_id: conversation.id.clone(),
            user_message_id: Some(user_message.id.clone()),
            tool: tool.clone(),
            provider_host: endpoint_host.clone(),
            model: settings.model.clone(),
            stage: match execution_stage.clone() {
                capability::AiExecutionStage::Repair => "repair".to_string(),
                capability::AiExecutionStage::Generate => "generate".to_string(),
            },
            shell_mode: normalize_shell_mode(options.shell_mode.as_deref()),
            status: "running".to_string(),
            request_meta: Some(request_meta.clone()),
            prompt_template_snapshot: Some(prompt_snapshot),
            execution_plan_snapshot: execution_plan
                .as_ref()
                .map(serde_json::to_value)
                .transpose()
                .map_err(|error| {
                    format!("Failed to serialize AI execution plan snapshot: {error}")
                })?,
            repair_attempted: matches!(&execution_stage, capability::AiExecutionStage::Repair),
        },
    )?;
    let debug_context = AiRunDebugContext {
        enabled: settings.debug_logging_enabled,
        trace_id: request_meta_string_field(Some(&request_meta), "debugTraceId"),
        tool: tool.clone(),
        stage: execution_stage.clone(),
        conversation_id: conversation.id.clone(),
        run_id: run.id.clone(),
    };
    maybe_append_ai_run_debug_event(
        &app,
        &debug_state,
        &debug_context,
        "run_record_created",
        Some(json!({
            "requestMeta": &request_meta,
            "providerHost": &endpoint_host,
            "model": &settings.model,
            "status": "running",
        })),
    );

    clear_run_cancellation(&runtime_state, &run.id)?;
    emit_ai_conversation_event(
        &app,
        &runtime_state,
        &conversation.id,
        &run.id,
        "run_started",
        None,
        None,
        None,
        None,
        Some("running"),
    )?;

    let mut recorded_tool_invocations = Vec::<AiToolInvocation>::new();
    if tool == capability::AiTool::Drawio {
        let preflight_invocations = build_preflight_lookup_invocations(
            execution_plan.as_ref(),
            input_context.prompt.as_str(),
        );
        for invocation in &preflight_invocations {
            emit_tool_invocation_trace(
                &app,
                &runtime_state,
                &conversation.id,
                &run.id,
                invocation,
            )?;
        }
        recorded_tool_invocations.extend(preflight_invocations);
        merge_tool_invocations_into_request_meta(
            &mut request_meta,
            &recorded_tool_invocations,
            Some("pending"),
        );
        update_run_request_meta(&connection, &run.id, Some(&request_meta))?;
        maybe_append_ai_run_debug_event(
            &app,
            &debug_state,
            &debug_context,
            "drawio_preflight_tools_built",
            Some(json!({
                "toolInvocations": &recorded_tool_invocations,
            })),
        );
    }

    let stream_result = match tool {
        capability::AiTool::Mermaid => {
            let payload = build_generate_payload(
                &app,
                &settings,
                &GenerateAiMermaidOptions {
                    prompt: user_message.text.clone(),
                    current_code: options.current_content.clone(),
                    merge_mode: Some(merge_mode),
                    previous_code: options.previous_content.clone(),
                    validation_error: options.validation_error.clone(),
                    input_source_ids: None,
                    request_token: None,
                    execution_plan_id: options.execution_plan_id.clone(),
                    execution_snapshot_hash: options.execution_snapshot_hash.clone(),
                    execution_stage: options.execution_stage.clone(),
                    debug_trace_id: debug_trace_id.clone(),
                },
                &input_context,
                execution_plan.as_ref(),
                true,
            )?;
            maybe_append_ai_run_debug_event(
                &app,
                &debug_state,
                &debug_context,
                "prompt_compiled",
                Some(extract_prompt_debug_payload(&payload, execution_plan.as_ref())),
            );
            maybe_append_ai_run_debug_event(
                &app,
                &debug_state,
                &debug_context,
                "http_request_started",
                Some(json!({
                    "context": "start_ai_run.mermaid",
                    "endpointHost": &endpoint_host,
                    "stream": true,
                })),
            );
            send_ai_request_conversation_streaming(
                &app,
                &runtime_state,
                &endpoint,
                &token,
                payload,
                "start_ai_run.mermaid",
                &endpoint_host,
                &conversation.id,
                &run.id,
                Some(&debug_context),
            )
            .await
        }
        capability::AiTool::Drawio => {
            let payload = build_drawio_generate_payload(
                &app,
                &settings,
                &GenerateAiDrawioOptions {
                    prompt: user_message.text.clone(),
                    current_xml: options.current_content.clone(),
                    merge_mode: Some(merge_mode),
                    previous_xml: options.previous_content.clone(),
                    validation_error: options.validation_error.clone(),
                    input_source_ids: None,
                    request_token: None,
                    execution_plan_id: options.execution_plan_id.clone(),
                    execution_snapshot_hash: options.execution_snapshot_hash.clone(),
                    execution_stage: options.execution_stage.clone(),
                    debug_trace_id: debug_trace_id.clone(),
                },
                &input_context,
                execution_plan.as_ref(),
                true,
            )?;
            maybe_append_ai_run_debug_event(
                &app,
                &debug_state,
                &debug_context,
                "prompt_compiled",
                Some(extract_prompt_debug_payload(&payload, execution_plan.as_ref())),
            );
            maybe_append_ai_run_debug_event(
                &app,
                &debug_state,
                &debug_context,
                "http_request_started",
                Some(json!({
                    "context": "start_ai_run.drawio",
                    "endpointHost": &endpoint_host,
                    "stream": true,
                })),
            );
            send_ai_request_conversation_streaming(
                &app,
                &runtime_state,
                &endpoint,
                &token,
                payload,
                "start_ai_run.drawio",
                &endpoint_host,
                &conversation.id,
                &run.id,
                Some(&debug_context),
            )
            .await
        }
        capability::AiTool::Mindmap => {
            let payload = build_mindmap_generate_payload(
                &app,
                &settings,
                &GenerateAiMindmapOptions {
                    prompt: user_message.text.clone(),
                    current_markdown: options.current_content.clone(),
                    merge_mode: Some(merge_mode),
                    previous_markdown: options.previous_content.clone(),
                    validation_error: options.validation_error.clone(),
                    input_source_ids: None,
                    request_token: None,
                    execution_plan_id: options.execution_plan_id.clone(),
                    execution_snapshot_hash: options.execution_snapshot_hash.clone(),
                    execution_stage: options.execution_stage.clone(),
                    debug_trace_id: debug_trace_id.clone(),
                },
                &input_context,
                execution_plan.as_ref(),
                true,
            )?;
            maybe_append_ai_run_debug_event(
                &app,
                &debug_state,
                &debug_context,
                "prompt_compiled",
                Some(extract_prompt_debug_payload(&payload, execution_plan.as_ref())),
            );
            maybe_append_ai_run_debug_event(
                &app,
                &debug_state,
                &debug_context,
                "http_request_started",
                Some(json!({
                    "context": "start_ai_run.mindmap",
                    "endpointHost": &endpoint_host,
                    "stream": true,
                })),
            );
            send_ai_request_conversation_streaming(
                &app,
                &runtime_state,
                &endpoint,
                &token,
                payload,
                "start_ai_run.mindmap",
                &endpoint_host,
                &conversation.id,
                &run.id,
                Some(&debug_context),
            )
            .await
        }
    };

    let result = match stream_result {
        Ok((reasoning_output, raw_content)) => {
            let artifact_candidate_result = if tool == capability::AiTool::Drawio {
                maybe_append_ai_run_debug_event(
                    &app,
                    &debug_state,
                    &debug_context,
                    "drawio_tool_runtime_started",
                    Some(json!({
                        "rawModelOutput": &raw_content,
                        "currentXmlChars": options
                            .current_content
                            .as_deref()
                            .unwrap_or("")
                            .chars()
                            .count(),
                        "executionPlan": build_execution_plan_debug_summary(execution_plan.as_ref()),
                    })),
                );
                match resolve_drawio_tool_runtime(DrawioToolRuntimeOptions {
                    raw_response: &raw_content,
                    current_xml: options.current_content.as_deref(),
                    execution_plan: execution_plan.as_ref(),
                    query: input_context.prompt.as_str(),
                }) {
                    Ok(runtime_result) => {
                        for invocation in &runtime_result.tool_invocations {
                            emit_tool_invocation_trace(
                                &app,
                                &runtime_state,
                                &conversation.id,
                                &run.id,
                                invocation,
                            )?;
                        }
                        recorded_tool_invocations.extend(runtime_result.tool_invocations);
                        merge_tool_invocations_into_request_meta(
                            &mut request_meta,
                            &recorded_tool_invocations,
                            Some("generated"),
                        );
                        update_run_request_meta(&connection, &run.id, Some(&request_meta))?;
                        maybe_append_ai_run_debug_event(
                            &app,
                            &debug_state,
                            &debug_context,
                            "drawio_tool_runtime_completed",
                            Some(json!({
                                "usedToolProtocol": runtime_result.used_tool_protocol,
                                "toolInvocations": &recorded_tool_invocations,
                                "drawioXml": &runtime_result.drawio_xml,
                            })),
                        );
                        Ok(runtime_result.drawio_xml)
                    }
                    Err(error) => {
                        merge_tool_invocations_into_request_meta(
                            &mut request_meta,
                            &recorded_tool_invocations,
                            Some("failed"),
                        );
                        update_run_request_meta(&connection, &run.id, Some(&request_meta))?;
                        maybe_append_ai_run_debug_event(
                            &app,
                            &debug_state,
                            &debug_context,
                            "drawio_tool_runtime_completed",
                            Some(json!({
                                "usedToolProtocol": false,
                                "toolInvocations": &recorded_tool_invocations,
                                "error": &error,
                            })),
                        );
                        Err(error)
                    }
                }
            } else {
                Ok(sanitize_ai_content_for_tool(&tool, &raw_content))
            };
            match artifact_candidate_result {
                Err(error) => {
                    finalize_run(
                        &connection,
                        FinalizeRunOptions {
                            run_id: run.id.clone(),
                            status: "failed".to_string(),
                            partial_output: raw_content.clone(),
                            reasoning_output: reasoning_output.clone(),
                            artifact_candidate: String::new(),
                            error: error.clone(),
                            validation_errors: Some(json!({ "toolRuntimeError": error })),
                            artifact_applied: false,
                            assistant_message_id: None,
                        },
                    )?;
                    emit_ai_conversation_event(
                        &app,
                        &runtime_state,
                        &conversation.id,
                        &run.id,
                        "run_failed",
                        Some(&raw_content),
                        Some(&error),
                        None,
                        None,
                        Some("failed"),
                    )?;
                    maybe_append_ai_run_debug_event(
                        &app,
                        &debug_state,
                        &debug_context,
                        "trace_failed",
                        Some(json!({
                            "reasoningOutput": &reasoning_output,
                            "rawModelOutput": &raw_content,
                            "toolRuntimeError": &error,
                            "requestMeta": &request_meta,
                        })),
                    );
                    Err(error)
                }
                Ok(artifact_candidate) => {
                    let incomplete_drawio = matches!(tool, capability::AiTool::Drawio)
                        && !looks_like_complete_drawio_document(&artifact_candidate);
                    if artifact_candidate.trim().is_empty() || incomplete_drawio {
                        let (message, validation_errors) = if incomplete_drawio {
                            (
                                "AI response did not include a complete draw.io XML document.",
                                Some(json!({ "incompleteResponse": true })),
                            )
                        } else {
                            (
                                match tool {
                                    capability::AiTool::Mermaid => {
                                        "AI response did not include Mermaid code."
                                    }
                                    capability::AiTool::Drawio => {
                                        "AI response did not include draw.io XML."
                                    }
                                    capability::AiTool::Mindmap => {
                                        "AI response did not include Mindmap Markdown."
                                    }
                                },
                                Some(json!({ "emptyResponse": true })),
                            )
                        };
                        log::warn!(
                            "ai.conversation.run.invalid_output conversation_id={} run_id={} tool={} chars={} complete_drawio={}",
                            conversation.id,
                            run.id,
                            tool.as_str(),
                            artifact_candidate.chars().count(),
                            if matches!(tool, capability::AiTool::Drawio) {
                                looks_like_complete_drawio_document(&artifact_candidate)
                            } else {
                                true
                            }
                        );
                        finalize_run(
                            &connection,
                            FinalizeRunOptions {
                                run_id: run.id.clone(),
                                status: "failed".to_string(),
                                partial_output: artifact_candidate.clone(),
                                reasoning_output: reasoning_output.clone(),
                                artifact_candidate: String::new(),
                                error: message.to_string(),
                                validation_errors: validation_errors.clone(),
                                artifact_applied: false,
                                assistant_message_id: None,
                            },
                        )?;
                        emit_ai_conversation_event(
                            &app,
                            &runtime_state,
                            &conversation.id,
                            &run.id,
                            "run_failed",
                            Some(&raw_content),
                            Some(message),
                            None,
                            None,
                            Some("failed"),
                        )?;
                        maybe_append_ai_run_debug_event(
                            &app,
                            &debug_state,
                            &debug_context,
                            "trace_failed",
                            Some(json!({
                                "reasoningOutput": &reasoning_output,
                                "rawModelOutput": &raw_content,
                                "artifactCandidate": &artifact_candidate,
                                "error": message,
                                "validationErrors": validation_errors,
                            })),
                        );
                        Err(message.to_string())
                    } else {
                        log::info!(
                            "ai.conversation.run.completed conversation_id={} run_id={} tool={} chars={}",
                            conversation.id,
                            run.id,
                            tool.as_str(),
                            artifact_candidate.chars().count()
                        );
                        let completed_run = finalize_run(
                            &connection,
                            FinalizeRunOptions {
                                run_id: run.id.clone(),
                                status: "completed".to_string(),
                                partial_output: artifact_candidate.clone(),
                                reasoning_output: reasoning_output.clone(),
                                artifact_candidate: artifact_candidate.clone(),
                                error: String::new(),
                                validation_errors: None,
                                artifact_applied: false,
                                assistant_message_id: None,
                            },
                        )?;
                        emit_ai_conversation_event(
                            &app,
                            &runtime_state,
                            &conversation.id,
                            &run.id,
                            "artifact_candidate",
                            None,
                            None,
                            Some(&artifact_candidate),
                            None,
                            Some("candidate"),
                        )?;
                        emit_ai_conversation_event(
                            &app,
                            &runtime_state,
                            &conversation.id,
                            &run.id,
                            "run_completed",
                            None,
                            None,
                            None,
                            None,
                            Some("completed"),
                        )?;
                        maybe_append_ai_run_debug_event(
                            &app,
                            &debug_state,
                            &debug_context,
                            "run_completed",
                            Some(json!({
                                "reasoningOutput": &reasoning_output,
                                "rawModelOutput": &raw_content,
                                "artifactCandidate": &artifact_candidate,
                                "requestMeta": &request_meta,
                            })),
                        );
                        Ok(completed_run)
                    }
                }
            }
        }
        Err(failure) => {
            let status = if failure.cancelled {
                "cancelled"
            } else {
                "failed"
            };
            let finalized_run = finalize_run(
                &connection,
                FinalizeRunOptions {
                    run_id: run.id.clone(),
                    status: status.to_string(),
                    partial_output: failure.partial_output.clone(),
                    reasoning_output: failure.reasoning_output.clone(),
                    artifact_candidate: String::new(),
                    error: failure.message.clone(),
                    validation_errors: if failure.message.trim().is_empty() {
                        None
                    } else {
                        Some(json!({ "runtimeError": failure.message }))
                    },
                    artifact_applied: false,
                    assistant_message_id: None,
                },
            )?;
            emit_ai_conversation_event(
                &app,
                &runtime_state,
                &conversation.id,
                &run.id,
                if failure.cancelled {
                    "run_cancelled"
                } else {
                    "run_failed"
                },
                Some(&failure.partial_output),
                Some(&failure.message),
                None,
                None,
                Some(status),
            )?;
            maybe_append_ai_run_debug_event(
                &app,
                &debug_state,
                &debug_context,
                if failure.cancelled {
                    "trace_cancelled"
                } else {
                    "trace_failed"
                },
                Some(json!({
                    "reasoningOutput": &failure.reasoning_output,
                    "partialOutput": &failure.partial_output,
                    "error": &failure.message,
                    "status": status,
                })),
            );
            if failure.cancelled {
                Ok(finalized_run)
            } else {
                Err(failure.message)
            }
        }
    };

    let _ = clear_run_cancellation(&runtime_state, &run.id);
    result
}

fn finalize_conversation_sse_event(
    app: &AppHandle,
    state: &AiConversationRuntimeState,
    conversation_id: &str,
    run_id: &str,
    debug_context: Option<&AiRunDebugContext>,
    stream_debug: &mut ConversationStreamDebugState,
    event_lines: &mut Vec<String>,
    reasoning_output: &mut String,
    content_output: &mut String,
) -> Result<bool, String> {
    if event_lines.is_empty() {
        return Ok(false);
    }

    let payload = event_lines.join("\n");
    event_lines.clear();
    let trimmed = payload.trim();
    if trimmed.is_empty() {
        return Ok(false);
    }
    if trimmed == "[DONE]" {
        return Ok(true);
    }

    let value: Value = serde_json::from_str(trimmed)
        .map_err(|error| format!("Failed to parse AI stream event JSON: {error}"))?;
    for (kind, chunk) in extract_stream_delta_parts(&value) {
        if chunk.is_empty() {
            continue;
        }

        let debug_state = app.state::<AiDebugTraceState>();
        if kind == "content" {
            content_output.push_str(&chunk);
            stream_debug.content_chars += chunk.chars().count();
            emit_ai_conversation_event(
                app,
                state,
                conversation_id,
                run_id,
                "delta_content",
                Some(&chunk),
                None,
                None,
                None,
                None,
            )?;
            if let Some(debug_context) = debug_context {
                maybe_append_ai_run_debug_event(
                    app,
                    &debug_state,
                    debug_context,
                    "stream_delta",
                    Some(json!({
                        "kind": "content",
                        "sequence": stream_debug.next_sequence,
                        "chunkChars": chunk.chars().count(),
                        "totalChars": stream_debug.content_chars,
                    })),
                );
                stream_debug.next_sequence += 1;
            }
        } else {
            reasoning_output.push_str(&chunk);
            stream_debug.reasoning_chars += chunk.chars().count();
            emit_ai_conversation_event(
                app,
                state,
                conversation_id,
                run_id,
                "delta_reasoning",
                Some(&chunk),
                None,
                None,
                None,
                None,
            )?;
            if let Some(debug_context) = debug_context {
                maybe_append_ai_run_debug_event(
                    app,
                    &debug_state,
                    debug_context,
                    "stream_delta",
                    Some(json!({
                        "kind": "reasoning",
                        "sequence": stream_debug.next_sequence,
                        "chunkChars": chunk.chars().count(),
                        "totalChars": stream_debug.reasoning_chars,
                    })),
                );
                stream_debug.next_sequence += 1;
            }
        }
    }

    Ok(false)
}

fn process_conversation_sse_lines(
    app: &AppHandle,
    state: &AiConversationRuntimeState,
    conversation_id: &str,
    run_id: &str,
    debug_context: Option<&AiRunDebugContext>,
    stream_debug: &mut ConversationStreamDebugState,
    line_buffer: &mut String,
    event_lines: &mut Vec<String>,
    reasoning_output: &mut String,
    content_output: &mut String,
) -> Result<bool, String> {
    while let Some(newline_index) = line_buffer.find('\n') {
        let mut line = line_buffer[..newline_index].to_string();
        line_buffer.drain(..=newline_index);
        if line.ends_with('\r') {
            line.pop();
        }

        if line.is_empty() {
            if finalize_conversation_sse_event(
                app,
                state,
                conversation_id,
                run_id,
                debug_context,
                stream_debug,
                event_lines,
                reasoning_output,
                content_output,
            )? {
                return Ok(true);
            }
            continue;
        }

        if line.starts_with(':') {
            continue;
        }

        if let Some(data_line) = line.strip_prefix("data:") {
            event_lines.push(data_line.trim_start().to_string());
        }
    }

    Ok(false)
}

fn finalize_conversation_sse_buffers(
    app: &AppHandle,
    state: &AiConversationRuntimeState,
    conversation_id: &str,
    run_id: &str,
    debug_context: Option<&AiRunDebugContext>,
    stream_debug: &mut ConversationStreamDebugState,
    pending_utf8: &mut Vec<u8>,
    line_buffer: &mut String,
    event_lines: &mut Vec<String>,
    reasoning_output: &mut String,
    content_output: &mut String,
) -> Result<bool, String> {
    decode_stream_utf8(pending_utf8, line_buffer)?;
    if !line_buffer.is_empty() {
        let line = line_buffer.trim_end_matches('\r').to_string();
        line_buffer.clear();
        if !line.is_empty() {
            if let Some(data_line) = line.strip_prefix("data:") {
                event_lines.push(data_line.trim_start().to_string());
            }
        }
    }

    finalize_conversation_sse_event(
        app,
        state,
        conversation_id,
        run_id,
        debug_context,
        stream_debug,
        event_lines,
        reasoning_output,
        content_output,
    )
}

async fn send_ai_request_conversation_streaming(
    app: &AppHandle,
    runtime_state: &AiConversationRuntimeState,
    endpoint: &str,
    token: &str,
    payload: Value,
    context: &str,
    endpoint_host: &str,
    conversation_id: &str,
    run_id: &str,
    debug_context: Option<&AiRunDebugContext>,
) -> Result<(String, String), ConversationStreamFailure> {
    let debug_state = app.state::<AiDebugTraceState>();
    log::info!(
        "ai.conversation.stream.request context={} host={} conversation_id={} run_id={}",
        context,
        endpoint_host,
        conversation_id,
        run_id
    );
    let client = ai_stream_http_client().map_err(|error| ConversationStreamFailure {
        message: log_ai_error(&format!("{context}.client"), error),
        reasoning_output: String::new(),
        partial_output: String::new(),
        cancelled: false,
    })?;

    let response = client
        .post(endpoint)
        .bearer_auth(token)
        .header(reqwest::header::ACCEPT, "text/event-stream")
        .header(reqwest::header::CACHE_CONTROL, "no-cache")
        .header(reqwest::header::ACCEPT_ENCODING, "identity")
        .json(&payload)
        .send()
        .await
        .map_err(|error| ConversationStreamFailure {
            message: log_ai_error(
                &format!("{context}.http"),
                format!("AI request failed: {error}"),
            ),
            reasoning_output: String::new(),
            partial_output: String::new(),
            cancelled: false,
        })?;
    let status = response.status();
    let content_type = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .unwrap_or("")
        .to_ascii_lowercase();
    let content_encoding = response
        .headers()
        .get(reqwest::header::CONTENT_ENCODING)
        .and_then(|value| value.to_str().ok())
        .unwrap_or("")
        .to_string();
    let transfer_encoding = response
        .headers()
        .get(reqwest::header::TRANSFER_ENCODING)
        .and_then(|value| value.to_str().ok())
        .unwrap_or("")
        .to_string();
    if let Some(debug_context) = debug_context {
        maybe_append_ai_run_debug_event(
            app,
            &debug_state,
            debug_context,
            "stream_opened",
            Some(json!({
                "context": context,
                "status": status.as_u16(),
                "contentType": &content_type,
                "contentEncoding": &content_encoding,
                "transferEncoding": &transfer_encoding,
                "sse": content_type.contains("text/event-stream"),
            })),
        );
    }

    if !status.is_success() {
        let body = response
            .text()
            .await
            .map_err(|error| ConversationStreamFailure {
                message: log_ai_error(
                    &format!("{context}.read_body"),
                    format!("Failed to read AI response: {error}"),
                ),
                reasoning_output: String::new(),
                partial_output: String::new(),
                cancelled: false,
            })?;
        return Err(ConversationStreamFailure {
            message: log_ai_error(
                &format!("{context}.http_status"),
                extract_http_error_message(status, &body),
            ),
            reasoning_output: String::new(),
            partial_output: String::new(),
            cancelled: false,
        });
    }

    if !content_type.contains("text/event-stream") {
        let body = response
            .text()
            .await
            .map_err(|error| ConversationStreamFailure {
                message: log_ai_error(
                    &format!("{context}.read_body"),
                    format!("Failed to read AI response: {error}"),
                ),
                reasoning_output: String::new(),
                partial_output: String::new(),
                cancelled: false,
            })?;
        let response_json: Value =
            serde_json::from_str(&body).map_err(|error| ConversationStreamFailure {
                message: log_ai_error(
                    &format!("{context}.parse_json"),
                    format!("Failed to parse AI response JSON: {error}"),
                ),
                reasoning_output: String::new(),
                partial_output: body.clone(),
                cancelled: false,
            })?;
        let content = extract_response_content(&response_json).map_err(|error| {
            ConversationStreamFailure {
                message: log_ai_error(&format!("{context}.extract_content"), error),
                reasoning_output: String::new(),
                partial_output: body,
                cancelled: false,
            }
        })?;
        emit_ai_conversation_event(
            app,
            runtime_state,
            conversation_id,
            run_id,
            "delta_content",
            Some(&content),
            None,
            None,
            None,
            None,
        )
        .map_err(|error| ConversationStreamFailure {
            message: error,
            reasoning_output: String::new(),
            partial_output: content.clone(),
            cancelled: false,
        })?;
        if let Some(debug_context) = debug_context {
            maybe_append_ai_run_debug_event(
                app,
                &debug_state,
                debug_context,
                "stream_completed",
                Some(json!({
                    "context": context,
                    "mode": "non_sse",
                    "reasoningChars": 0,
                    "contentChars": content.chars().count(),
                })),
            );
        }
        log::info!(
            "ai.conversation.stream.non_sse context={} host={} conversation_id={} run_id={} chars={}",
            context,
            endpoint_host,
            conversation_id,
            run_id,
            content.chars().count()
        );
        return Ok((String::new(), content));
    }

    let mut stream = response.bytes_stream();
    let mut pending_utf8 = Vec::new();
    let mut line_buffer = String::new();
    let mut event_lines = Vec::new();
    let mut reasoning_output = String::new();
    let mut content_output = String::new();
    let mut done = false;
    let mut stream_failure: Option<String> = None;
    let mut stream_debug = ConversationStreamDebugState::default();

    while let Some(next_chunk) = stream.next().await {
        if is_run_cancelled(runtime_state, run_id).map_err(|error| ConversationStreamFailure {
            message: error,
            reasoning_output: reasoning_output.clone(),
            partial_output: content_output.clone(),
            cancelled: false,
        })? {
            return Err(ConversationStreamFailure {
                message: "AI run was cancelled.".into(),
                reasoning_output,
                partial_output: content_output,
                cancelled: true,
            });
        }

        let chunk = match next_chunk {
            Ok(chunk) => chunk,
            Err(error) => {
                stream_failure = Some(format!(
                    "Failed to read AI stream chunk: {error} (host={endpoint_host}; content-type={content_type}; content-encoding={content_encoding}; transfer-encoding={transfer_encoding})"
                ));
                break;
            }
        };
        pending_utf8.extend_from_slice(&chunk);
        if let Err(error) = decode_stream_utf8(&mut pending_utf8, &mut line_buffer) {
            stream_failure = Some(error);
            break;
        }

        match process_conversation_sse_lines(
            app,
            runtime_state,
            conversation_id,
            run_id,
            debug_context,
            &mut stream_debug,
            &mut line_buffer,
            &mut event_lines,
            &mut reasoning_output,
            &mut content_output,
        ) {
            Ok(true) => {
                done = true;
                break;
            }
            Ok(false) => {}
            Err(error) => {
                stream_failure = Some(error);
                break;
            }
        }
    }

    if !done {
        if let Err(error) = finalize_conversation_sse_buffers(
            app,
            runtime_state,
            conversation_id,
            run_id,
            debug_context,
            &mut stream_debug,
            &mut pending_utf8,
            &mut line_buffer,
            &mut event_lines,
            &mut reasoning_output,
            &mut content_output,
        ) {
            if stream_failure.is_none() {
                stream_failure = Some(error);
            } else {
                stream_failure = Some(format!(
                    "{}; failed to finalize buffered SSE data: {}",
                    stream_failure.unwrap_or_default(),
                    error
                ));
            }
        }
    }

    if let Some(error) = stream_failure {
        if let Some(debug_context) = debug_context {
            maybe_append_ai_run_debug_event(
                app,
                &debug_state,
                debug_context,
                "stream_fallback_started",
                Some(json!({
                    "context": context,
                    "reason": &error,
                    "collectedChars": content_output.chars().count(),
                    "done": done,
                })),
            );
        }
        log::warn!(
            "ai.conversation.stream.fallback context={} host={} conversation_id={} run_id={} collected_chars={} done={} reason={}",
            context,
            endpoint_host,
            conversation_id,
            run_id,
            content_output.chars().count(),
            done,
            error
        );
        match send_ai_request_stream_fallback(endpoint, token, &payload, context, endpoint_host)
            .await
        {
            Ok(content) => {
                emit_ai_conversation_event(
                    app,
                    runtime_state,
                    conversation_id,
                    run_id,
                    "delta_content",
                    Some(&content),
                    None,
                    None,
                    None,
                    None,
                )
                .map_err(|emit_error| ConversationStreamFailure {
                    message: emit_error,
                    reasoning_output: reasoning_output.clone(),
                    partial_output: content.clone(),
                    cancelled: false,
                })?;
                if let Some(debug_context) = debug_context {
                    maybe_append_ai_run_debug_event(
                        app,
                        &debug_state,
                        debug_context,
                        "stream_fallback_succeeded",
                        Some(json!({
                            "context": context,
                            "contentChars": content.chars().count(),
                        })),
                    );
                    maybe_append_ai_run_debug_event(
                        app,
                        &debug_state,
                        debug_context,
                        "stream_completed",
                        Some(json!({
                            "context": context,
                            "mode": "fallback",
                            "reasoningChars": reasoning_output.chars().count(),
                            "contentChars": content.chars().count(),
                        })),
                    );
                }
                log::info!(
                    "ai.conversation.stream.fallback.received context={} host={} conversation_id={} run_id={} chars={}",
                    context,
                    endpoint_host,
                    conversation_id,
                    run_id,
                    content.chars().count()
                );
                return Ok((reasoning_output, content));
            }
            Err(fallback_error) => {
                return Err(ConversationStreamFailure {
                    message: log_ai_error(
                        &format!("{context}.stream_fallback"),
                        format!(
                            "Streaming failed and non-streaming fallback also failed. stream_error={error}; fallback_error={fallback_error}"
                        ),
                    ),
                    reasoning_output,
                    partial_output: content_output,
                    cancelled: false,
                });
            }
        }
    }

    log::info!(
        "ai.conversation.stream.complete context={} host={} conversation_id={} run_id={} chars={} done={}",
        context,
        endpoint_host,
        conversation_id,
        run_id,
        content_output.chars().count(),
        done
    );
    if let Some(debug_context) = debug_context {
        maybe_append_ai_run_debug_event(
            app,
            &debug_state,
            debug_context,
            "stream_completed",
            Some(json!({
                "context": context,
                "mode": "sse",
                "done": done,
                "reasoningChars": reasoning_output.chars().count(),
                "contentChars": content_output.chars().count(),
            })),
        );
    }

    Ok((reasoning_output, content_output))
}

fn normalize_base_url(value: &str) -> String {
    value.trim().trim_end_matches('/').to_string()
}

fn resolve_chat_completions_endpoint(base_url: &str) -> Result<String, String> {
    let normalized = normalize_base_url(base_url);
    if normalized.is_empty() {
        return Err("AI Base URL cannot be empty.".into());
    }

    if normalized.ends_with("/chat/completions") {
        return Ok(normalized);
    }

    Ok(format!("{normalized}/chat/completions"))
}

fn prepare_generate_ai_request(
    app: &AppHandle,
    context: &str,
) -> Result<(AiSettingsFile, String, String, String), String> {
    let settings = read_ai_settings_file(&ai_settings_path(app)?)
        .map_err(|error| log_ai_error(&format!("{context}.read_file"), error))?;
    if !settings.enabled {
        return Err(log_ai_error(
            &format!("{context}.validation"),
            "AI+ is disabled in Settings.".into(),
        ));
    }

    let token = read_ai_token(app)
        .map_err(|error| log_ai_error(&format!("{context}.read_token"), error))?
        .ok_or_else(|| {
            log_ai_error(
                &format!("{context}.validation"),
                "AI+ token is not configured.".into(),
            )
        })?;
    if settings.base_url.is_empty() || settings.model.is_empty() {
        return Err(log_ai_error(
            &format!("{context}.validation"),
            "AI+ settings are incomplete.".into(),
        ));
    }

    let endpoint = resolve_chat_completions_endpoint(&settings.base_url)
        .map_err(|error| log_ai_error(&format!("{context}.endpoint"), error))?;
    let endpoint_host = endpoint_host(&endpoint);
    Ok((settings, token, endpoint, endpoint_host))
}

#[derive(Debug, Clone, Default)]
struct ResolvedAiInputContext {
    prompt: String,
    text_context: String,
    image_data_urls: Vec<String>,
}

fn resolve_ai_input_context(
    app: &AppHandle,
    model: &str,
    prompt: &str,
    merge_mode: bool,
    input_source_ids: Option<&[String]>,
    context: &str,
) -> Result<ResolvedAiInputContext, String> {
    let resolved_sources = resolve_cached_input_sources(app, input_source_ids)
        .map_err(|error| log_ai_error(context, error))?;
    let effective_prompt =
        build_effective_input_prompt(prompt, merge_mode, !resolved_sources.is_empty());
    let text_context = build_input_source_text_context(&resolved_sources);
    let image_data_urls = resolved_sources
        .iter()
        .filter_map(|source| match source {
            CachedAiInputSource::Image(image) => Some(image.data_url.clone()),
            CachedAiInputSource::Text(_) => None,
        })
        .collect::<Vec<_>>();

    if !image_data_urls.is_empty() && model_is_obviously_text_only(model) {
        return Err(log_ai_error(
            context,
            format!(
                "Model \"{}\" does not appear to support image inputs. Choose a vision-capable model or remove the image source.",
                model.trim()
            ),
        ));
    }

    Ok(ResolvedAiInputContext {
        prompt: effective_prompt,
        text_context,
        image_data_urls,
    })
}

fn resolve_optional_execution_plan(
    app: &AppHandle,
    execution_plan_id: Option<&str>,
    execution_snapshot_hash: Option<&str>,
) -> Result<Option<capability::AiExecutionPlanSnapshot>, String> {
    let Some(execution_plan_id) = execution_plan_id
        .map(str::trim)
        .filter(|value| !value.is_empty())
    else {
        return Ok(None);
    };
    let Some(snapshot_hash) = execution_snapshot_hash
        .map(str::trim)
        .filter(|value| !value.is_empty())
    else {
        return Err("AI execution plan snapshot hash is missing.".into());
    };

    let state = app.state::<AiExecutionPlanState>();
    find_execution_plan(&state, execution_plan_id, snapshot_hash)
}

fn build_generate_payload(
    app: &AppHandle,
    settings: &AiSettingsFile,
    options: &GenerateAiMermaidOptions,
    input_context: &ResolvedAiInputContext,
    execution_plan: Option<&capability::AiExecutionPlanSnapshot>,
    stream: bool,
) -> Result<Value, String> {
    build_chat_payload(
        &settings.model,
        compile_system_prompt(
            &capability::AiTool::Mermaid,
            build_system_prompt(settings),
            execution_plan,
        ),
        compile_user_prompt(
            app,
            build_user_prompt(settings, options, input_context),
            input_context.prompt.as_str(),
            execution_plan,
        )?,
        &input_context.image_data_urls,
        stream,
    )
}

fn build_drawio_generate_payload(
    app: &AppHandle,
    settings: &AiSettingsFile,
    options: &GenerateAiDrawioOptions,
    input_context: &ResolvedAiInputContext,
    execution_plan: Option<&capability::AiExecutionPlanSnapshot>,
    stream: bool,
) -> Result<Value, String> {
    build_chat_payload_with_options(
        &settings.model,
        compile_system_prompt(
            &capability::AiTool::Drawio,
            build_drawio_system_prompt(settings),
            execution_plan,
        ),
        compile_user_prompt(
            app,
            build_drawio_user_prompt(settings, options, input_context),
            input_context.prompt.as_str(),
            execution_plan,
        )?,
        &input_context.image_data_urls,
        stream,
        0.0,
    )
}

fn build_mindmap_generate_payload(
    app: &AppHandle,
    settings: &AiSettingsFile,
    options: &GenerateAiMindmapOptions,
    input_context: &ResolvedAiInputContext,
    execution_plan: Option<&capability::AiExecutionPlanSnapshot>,
    stream: bool,
) -> Result<Value, String> {
    build_chat_payload_with_options(
        &settings.model,
        compile_system_prompt(
            &capability::AiTool::Mindmap,
            build_mindmap_system_prompt(settings),
            execution_plan,
        ),
        compile_user_prompt(
            app,
            build_mindmap_user_prompt(settings, options, input_context),
            input_context.prompt.as_str(),
            execution_plan,
        )?,
        &input_context.image_data_urls,
        stream,
        0.2,
    )
}

fn build_chat_payload(
    model: &str,
    system_prompt: String,
    user_prompt: String,
    image_data_urls: &[String],
    stream: bool,
) -> Result<Value, String> {
    build_chat_payload_with_options(
        model,
        system_prompt,
        user_prompt,
        image_data_urls,
        stream,
        0.2,
    )
}

fn build_chat_payload_with_options(
    model: &str,
    system_prompt: String,
    user_prompt: String,
    image_data_urls: &[String],
    stream: bool,
    temperature: f32,
) -> Result<Value, String> {
    let user_content = if image_data_urls.is_empty() {
        Value::String(user_prompt)
    } else {
        let mut parts = Vec::with_capacity(1 + image_data_urls.len());
        parts.push(json!({
            "type": "text",
            "text": user_prompt
        }));
        for data_url in image_data_urls {
            parts.push(json!({
                "type": "image_url",
                "image_url": {
                    "url": data_url
                }
            }));
        }
        Value::Array(parts)
    };

    Ok(json!({
        "model": model,
        "temperature": temperature,
        "stream": stream,
        "messages": [
            {
                "role": "system",
                "content": system_prompt
            },
            {
                "role": "user",
                "content": user_content
            }
        ]
    }))
}

fn build_system_prompt(settings: &AiSettingsFile) -> String {
    normalize_prompt_template(
        Some(&settings.system_prompt_template),
        DEFAULT_SYSTEM_PROMPT_TEMPLATE,
    )
}

fn build_user_prompt(
    settings: &AiSettingsFile,
    options: &GenerateAiMermaidOptions,
    input_context: &ResolvedAiInputContext,
) -> String {
    let template = normalize_prompt_template(
        Some(&settings.user_prompt_template),
        DEFAULT_USER_PROMPT_TEMPLATE,
    );
    let prompt = input_context.prompt.trim();
    let merge_mode = options.merge_mode.unwrap_or(false);
    let current_code = options.current_code.as_deref().unwrap_or("").trim();
    let previous_code = options.previous_code.as_deref().unwrap_or("").trim();
    let validation_error = options.validation_error.as_deref().unwrap_or("").trim();

    let mode_instruction = if merge_mode && !current_code.is_empty() {
        "Update the existing Mermaid diagram to satisfy the user request. Treat the current Mermaid as the source of truth, preserve unaffected structure, ids, and relationships when possible, and return the full updated document."
    } else {
        "Create a new Mermaid diagram from scratch and return the complete Mermaid document."
    };
    let current_diagram_section = if merge_mode && !current_code.is_empty() {
        format!("Current Mermaid (authoritative source of truth):\n{current_code}\n\n")
    } else {
        String::new()
    };
    let repair_section = if !previous_code.is_empty() && !validation_error.is_empty() {
        format!(
            "The previous AI draft failed Mermaid validation. Repair it and still satisfy the original request.\nReturn Mermaid source only with one valid diagram declaration and no prose or fences.\n\nPrevious invalid Mermaid:\n{previous_code}\n\nValidation error:\n{validation_error}\n"
        )
    } else {
        String::new()
    };

    append_input_source_text_context(
        render_prompt_template(
            &template,
            &[
                ("prompt", prompt),
                ("mode_instruction", mode_instruction),
                ("current_diagram_section", &current_diagram_section),
                ("repair_section", &repair_section),
            ],
        ),
        &input_context.text_context,
    )
}

fn build_drawio_system_prompt(settings: &AiSettingsFile) -> String {
    normalize_prompt_template(
        Some(&settings.drawio_system_prompt_template),
        DEFAULT_DRAWIO_SYSTEM_PROMPT_TEMPLATE,
    )
}

fn build_drawio_user_prompt(
    settings: &AiSettingsFile,
    options: &GenerateAiDrawioOptions,
    input_context: &ResolvedAiInputContext,
) -> String {
    let template = normalize_prompt_template(
        Some(&settings.drawio_user_prompt_template),
        DEFAULT_DRAWIO_USER_PROMPT_TEMPLATE,
    );
    let prompt = input_context.prompt.trim();
    let merge_mode = options.merge_mode.unwrap_or(false);
    let current_xml = options.current_xml.as_deref().unwrap_or("").trim();
    let previous_xml = options.previous_xml.as_deref().unwrap_or("").trim();
    let validation_error = options.validation_error.as_deref().unwrap_or("").trim();

    let mode_instruction = if merge_mode && !current_xml.is_empty() {
        "Update the existing draw.io XML to satisfy the user request. Treat the current XML as the source of truth, return the complete mxfile document, keep unaffected pages, cells, ids, geometry, and relationships unchanged whenever possible, prefer editing existing cells instead of recreating them, and ensure the final diagram still contains visible content."
    } else {
        "Create a new draw.io diagram from scratch. Return the complete mxfile document. The result must contain visible diagram content, not only the empty root cells. If domain-specific icon syntax is uncertain, prefer safe built-in shapes with clear labels."
    };
    let current_diagram_section = if merge_mode && !current_xml.is_empty() {
        format!("Current draw.io XML (authoritative source of truth):\n{current_xml}\n\n")
    } else {
        String::new()
    };
    let repair_section = if !previous_xml.is_empty() && !validation_error.is_empty() {
        format!(
            "The previous AI draft failed local draw.io XML validation. Repair it and still satisfy the original request.\nAvoid common failures such as prose outside the XML, a missing <mxfile> wrapper, missing mxCell id=\"0\" / id=\"1\" root cells, missing geometry, invalid edge source or target references, empty diagrams, malformed XML entities, and guessed or invalid library-specific style syntax.\nIf the previous XML may have parsed but the diagram still appeared blank or exported back as empty, assume draw.io stripped unsupported content during import. In that case simplify aggressively before changing layout: remove nonessential style keys, replace library-prefixed or fancy shapes with safe built-in shapes, remove unsupported flags such as animation, and keep labels plain unless html=1 is explicitly set.\nReplace uncertain icon syntax with safe built-in shapes when needed.\n\nPrevious invalid draw.io XML:\n{previous_xml}\n\nValidation error:\n{validation_error}\n"
        )
    } else {
        String::new()
    };

    append_input_source_text_context(
        render_prompt_template(
            &template,
            &[
                ("prompt", prompt),
                ("mode_instruction", mode_instruction),
                ("current_diagram_section", &current_diagram_section),
                ("repair_section", &repair_section),
            ],
        ),
        &input_context.text_context,
    )
}

fn build_mindmap_system_prompt(settings: &AiSettingsFile) -> String {
    normalize_prompt_template(
        Some(&settings.mindmap_system_prompt_template),
        DEFAULT_MINDMAP_SYSTEM_PROMPT_TEMPLATE,
    )
}

fn build_mindmap_user_prompt(
    settings: &AiSettingsFile,
    options: &GenerateAiMindmapOptions,
    input_context: &ResolvedAiInputContext,
) -> String {
    let template = normalize_prompt_template(
        Some(&settings.mindmap_user_prompt_template),
        DEFAULT_MINDMAP_USER_PROMPT_TEMPLATE,
    );
    let prompt = input_context.prompt.trim();
    let merge_mode = options.merge_mode.unwrap_or(false);
    let current_markdown = options.current_markdown.as_deref().unwrap_or("").trim();
    let previous_markdown = options.previous_markdown.as_deref().unwrap_or("").trim();
    let validation_error = options.validation_error.as_deref().unwrap_or("").trim();

    let mode_instruction = if merge_mode && !current_markdown.is_empty() {
        "Update the existing Markdown outline to satisfy the user request. Treat the current outline as the source of truth, preserve unaffected branches whenever possible, and return the full updated outline."
    } else {
        "Create a complete Markdown outline for a new mindmap from scratch."
    };
    let current_diagram_section = if merge_mode && !current_markdown.is_empty() {
        format!("Current Markdown outline (authoritative source of truth):\n{current_markdown}\n\n")
    } else {
        String::new()
    };
    let repair_section = if !previous_markdown.is_empty() && !validation_error.is_empty() {
        format!(
            "The previous AI draft failed local mindmap validation. Repair it and still satisfy the original request.\nReturn valid Markdown outline text only.\n\nPrevious invalid Markdown outline:\n{previous_markdown}\n\nValidation error:\n{validation_error}\n"
        )
    } else {
        String::new()
    };

    append_input_source_text_context(
        render_prompt_template(
            &template,
            &[
                ("prompt", prompt),
                ("mode_instruction", mode_instruction),
                ("current_diagram_section", &current_diagram_section),
                ("repair_section", &repair_section),
            ],
        ),
        &input_context.text_context,
    )
}

fn resolve_cached_input_sources(
    app: &AppHandle,
    input_source_ids: Option<&[String]>,
) -> Result<Vec<CachedAiInputSource>, String> {
    let ids = input_source_ids
        .unwrap_or(&[])
        .iter()
        .map(|entry| entry.trim().to_string())
        .filter(|entry| !entry.is_empty())
        .collect::<Vec<_>>();

    if ids.is_empty() {
        return Ok(Vec::new());
    }

    let state = app
        .try_state::<AiInputCacheState>()
        .ok_or_else(|| "AI input cache is unavailable.".to_string())?;
    let entries = state
        .entries
        .lock()
        .map_err(|_| "AI input cache lock failed.".to_string())?;

    let mut sources = Vec::with_capacity(ids.len());
    for source_id in ids {
        let entry = entries.get(source_id.as_str()).cloned().ok_or_else(|| {
            "One or more AI input sources expired. Re-import them and try again.".to_string()
        })?;
        sources.push(entry);
    }

    Ok(sources)
}

fn build_effective_input_prompt(prompt: &str, merge_mode: bool, has_sources: bool) -> String {
    let normalized_prompt = prompt.trim();
    if !normalized_prompt.is_empty() {
        return normalized_prompt.to_string();
    }

    if !has_sources {
        return String::new();
    }

    if merge_mode {
        "Use these input sources to update the current diagram with a complete revised draft."
            .to_string()
    } else {
        "Use these input sources to generate a complete first draft.".to_string()
    }
}

fn build_input_source_text_context(sources: &[CachedAiInputSource]) -> String {
    let sections = sources
        .iter()
        .enumerate()
        .filter_map(|(index, source)| match source {
            CachedAiInputSource::Text(text_source) => Some(format!(
                "[{index}] {kind}: {name}{uri_line}\n{text}",
                index = index + 1,
                kind = describe_input_source_kind(&text_source.summary.kind),
                name = text_source.summary.name,
                uri_line = text_source
                    .summary
                    .source_uri
                    .as_ref()
                    .map(|uri| format!("\nSource URI: {uri}"))
                    .unwrap_or_default(),
                text = text_source.text
            )),
            CachedAiInputSource::Image(_) => None,
        })
        .collect::<Vec<_>>();

    if sections.is_empty() {
        return String::new();
    }

    format!("Input sources:\n{}\n", sections.join("\n\n"))
}

fn append_input_source_text_context(rendered_prompt: String, text_context: &str) -> String {
    if text_context.trim().is_empty() {
        return rendered_prompt;
    }

    format!("{rendered_prompt}\n\n{text_context}")
        .trim()
        .to_string()
}

fn describe_input_source_kind(kind: &AiInputSourceKind) -> &'static str {
    match kind {
        AiInputSourceKind::Image => "Image",
        AiInputSourceKind::Pdf => "PDF",
        AiInputSourceKind::Text => "Text",
        AiInputSourceKind::Url => "URL",
    }
}

fn model_is_obviously_text_only(model: &str) -> bool {
    let normalized = model.trim().to_ascii_lowercase();
    if normalized.is_empty() {
        return false;
    }

    let multimodal_markers = [
        "vision",
        "vl",
        "image",
        "multimodal",
        "4o",
        "gpt-4.1",
        "gpt-4.5",
        "claude-3",
        "claude-4",
        "gemini",
        "pixtral",
        "llava",
        "internvl",
        "minicpm-v",
        "qvq",
        "glm-4v",
    ];
    if multimodal_markers
        .iter()
        .any(|marker| normalized.contains(marker))
    {
        return false;
    }

    let text_only_markers = [
        "embedding",
        "rerank",
        "whisper",
        "tts",
        "instruct",
        "deepseek-chat",
        "deepseek-reasoner",
        "qwen-turbo",
        "qwen-plus",
        "qwen-max",
        "qwen3",
        "llama",
        "mixtral",
        "mistral",
        "command-r",
        "text-",
    ];

    text_only_markers
        .iter()
        .any(|marker| normalized.contains(marker))
}

fn render_prompt_template(template: &str, replacements: &[(&str, &str)]) -> String {
    let mut rendered = template.to_string();
    for (key, value) in replacements {
        rendered = rendered.replace(&format!("{{{{{key}}}}}"), value);
    }
    rendered.trim().to_string()
}

fn extract_http_error_message(status: StatusCode, body: &str) -> String {
    let default_message = format!("AI request failed with status {status}.");
    let parsed: Result<Value, _> = serde_json::from_str(body);
    parsed
        .ok()
        .and_then(|value| {
            value
                .get("error")
                .and_then(|error| error.get("message"))
                .and_then(Value::as_str)
                .map(str::to_string)
        })
        .filter(|message| !message.trim().is_empty())
        .unwrap_or(default_message)
}

fn extract_response_content(value: &Value) -> Result<String, String> {
    let content = value
        .get("choices")
        .and_then(Value::as_array)
        .and_then(|choices| choices.first())
        .and_then(|choice| choice.get("message"))
        .and_then(|message| message.get("content"))
        .ok_or_else(|| "AI response did not contain choices[0].message.content.".to_string())?;

    if let Some(text) = content.as_str() {
        return Ok(text.to_string());
    }

    if let Some(items) = content.as_array() {
        let joined = items
            .iter()
            .filter_map(|item| {
                item.get("text")
                    .and_then(Value::as_str)
                    .or_else(|| item.get("content").and_then(Value::as_str))
            })
            .collect::<Vec<_>>()
            .join("\n");

        if !joined.trim().is_empty() {
            return Ok(joined);
        }
    }

    Err("AI response content format is unsupported.".into())
}

fn extract_stream_delta_parts(value: &Value) -> Vec<(String, String)> {
    let delta = match value
        .get("choices")
        .and_then(Value::as_array)
        .and_then(|choices| choices.first())
        .and_then(|choice| choice.get("delta"))
    {
        Some(delta) => delta,
        None => return Vec::new(),
    };
    let mut parts = Vec::new();

    collect_stream_text_parts(delta.get("reasoning_content"), "thinking", &mut parts);
    collect_stream_text_parts(delta.get("reasoningContent"), "thinking", &mut parts);
    collect_stream_text_parts(delta.get("reasoning"), "thinking", &mut parts);
    collect_stream_text_parts(delta.get("thinking"), "thinking", &mut parts);

    match delta.get("content") {
        Some(Value::String(text)) if !text.is_empty() => {
            parts.push(("content".into(), text.to_string()));
        }
        Some(Value::Array(items)) => {
            for item in items {
                if let Some(text) = item.as_str() {
                    if !text.is_empty() {
                        parts.push(("content".into(), text.to_string()));
                    }
                    continue;
                }

                if let Some((kind, text)) = extract_stream_item_part(item) {
                    parts.push((kind, text));
                }
            }
        }
        _ => {}
    }

    if parts.is_empty() {
        collect_stream_text_parts(delta.get("text"), "content", &mut parts);
    }

    parts
}

fn collect_stream_text_parts(
    value: Option<&Value>,
    kind: &str,
    output: &mut Vec<(String, String)>,
) {
    match value {
        Some(Value::String(text)) if !text.is_empty() => {
            output.push((kind.to_string(), text.to_string()));
        }
        Some(Value::Array(items)) => {
            for item in items {
                if let Some(text) = item.as_str() {
                    if !text.is_empty() {
                        output.push((kind.to_string(), text.to_string()));
                    }
                    continue;
                }

                if let Some((_, text)) = extract_stream_item_part(item) {
                    output.push((kind.to_string(), text));
                }
            }
        }
        _ => {}
    }
}

fn extract_stream_item_part(item: &Value) -> Option<(String, String)> {
    let kind = if item
        .get("type")
        .and_then(Value::as_str)
        .map(is_reasoning_type_name)
        .unwrap_or(false)
    {
        "thinking"
    } else {
        "content"
    };

    let text = item
        .get("text")
        .and_then(Value::as_str)
        .or_else(|| item.get("content").and_then(Value::as_str))
        .or_else(|| item.get("reasoning").and_then(Value::as_str))
        .or_else(|| item.get("reasoning_content").and_then(Value::as_str))
        .or_else(|| item.get("thinking").and_then(Value::as_str))?;

    if text.is_empty() {
        return None;
    }

    Some((kind.into(), text.to_string()))
}

fn is_reasoning_type_name(value: &str) -> bool {
    let normalized = value.to_ascii_lowercase();
    normalized.contains("reasoning") || normalized.contains("thinking")
}

fn emit_ai_stream_chunk(
    app: &AppHandle,
    request_token: u32,
    kind: &str,
    chunk: &str,
) -> Result<(), String> {
    if chunk.is_empty() {
        return Ok(());
    }

    app.emit(
        AI_STREAM_EVENT_NAME,
        AiStreamChunkEvent {
            request_token,
            kind: kind.to_string(),
            chunk: chunk.to_string(),
        },
    )
    .map_err(|error| format!("Failed to emit AI stream chunk: {error}"))
}

fn decode_stream_utf8(pending_bytes: &mut Vec<u8>, output: &mut String) -> Result<(), String> {
    loop {
        match std::str::from_utf8(pending_bytes) {
            Ok(text) => {
                output.push_str(text);
                pending_bytes.clear();
                return Ok(());
            }
            Err(error) => {
                let valid_up_to = error.valid_up_to();
                if valid_up_to > 0 {
                    let valid_text = std::str::from_utf8(&pending_bytes[..valid_up_to]).map_err(
                        |decode_error| {
                            format!("AI stream contained invalid UTF-8 data: {decode_error}")
                        },
                    )?;
                    output.push_str(valid_text);
                    let trailing = pending_bytes.split_off(valid_up_to);
                    *pending_bytes = trailing;
                }

                if error.error_len().is_none() {
                    return Ok(());
                }

                return Err("AI stream contained invalid UTF-8 data.".into());
            }
        }
    }
}

fn process_sse_lines(
    app: &AppHandle,
    request_token: u32,
    line_buffer: &mut String,
    event_lines: &mut Vec<String>,
    collected: &mut String,
    debug_context: Option<&AiDirectDebugContext>,
    stream_debug: &mut DirectStreamDebugState,
    _context: &str,
) -> Result<bool, String> {
    while let Some(newline_index) = line_buffer.find('\n') {
        let mut line = line_buffer[..newline_index].to_string();
        line_buffer.drain(..=newline_index);
        if line.ends_with('\r') {
            line.pop();
        }

        if process_sse_line(
            app,
            request_token,
            &line,
            event_lines,
            collected,
            debug_context,
            stream_debug,
        )? {
            return Ok(true);
        }
    }

    Ok(false)
}

fn process_sse_line(
    app: &AppHandle,
    request_token: u32,
    line: &str,
    event_lines: &mut Vec<String>,
    collected: &mut String,
    debug_context: Option<&AiDirectDebugContext>,
    stream_debug: &mut DirectStreamDebugState,
) -> Result<bool, String> {
    if line.is_empty() {
        return finalize_sse_event(
            app,
            request_token,
            event_lines,
            collected,
            debug_context,
            stream_debug,
        );
    }

    if line.starts_with(':') {
        return Ok(false);
    }

    if let Some(data_line) = line.strip_prefix("data:") {
        event_lines.push(data_line.trim_start().to_string());
    }

    Ok(false)
}

fn finalize_sse_event(
    app: &AppHandle,
    request_token: u32,
    event_lines: &mut Vec<String>,
    collected: &mut String,
    debug_context: Option<&AiDirectDebugContext>,
    stream_debug: &mut DirectStreamDebugState,
) -> Result<bool, String> {
    if event_lines.is_empty() {
        return Ok(false);
    }

    let payload = event_lines.join("\n");
    event_lines.clear();
    let trimmed = payload.trim();
    if trimmed.is_empty() {
        return Ok(false);
    }

    if trimmed == "[DONE]" {
        return Ok(true);
    }

    let value: Value = serde_json::from_str(trimmed)
        .map_err(|error| format!("Failed to parse AI stream event JSON: {error}"))?;
    let debug_state = app.state::<AiDebugTraceState>();
    for (kind, chunk) in extract_stream_delta_parts(&value) {
        if chunk.is_empty() {
            continue;
        }
        if kind == "content" {
            collected.push_str(&chunk);
            stream_debug.content_chars += chunk.chars().count();
        } else {
            stream_debug.reasoning_chars += chunk.chars().count();
        }
        emit_ai_stream_chunk(app, request_token, &kind, &chunk)?;
        if let Some(debug_context) = debug_context {
            let total_chars = if kind == "content" {
                stream_debug.content_chars
            } else {
                stream_debug.reasoning_chars
            };
            maybe_append_ai_direct_debug_event(
                app,
                &debug_state,
                debug_context,
                "stream_delta",
                Some(json!({
                    "kind": kind,
                    "sequence": stream_debug.next_sequence,
                    "chunkChars": chunk.chars().count(),
                    "totalChars": total_chars,
                })),
            );
            stream_debug.next_sequence += 1;
        }
    }

    Ok(false)
}

fn finalize_sse_buffers(
    app: &AppHandle,
    request_token: u32,
    pending_utf8: &mut Vec<u8>,
    line_buffer: &mut String,
    event_lines: &mut Vec<String>,
    collected: &mut String,
    debug_context: Option<&AiDirectDebugContext>,
    stream_debug: &mut DirectStreamDebugState,
) -> Result<bool, String> {
    decode_stream_utf8(pending_utf8, line_buffer)?;
    if !line_buffer.is_empty() {
        let line = line_buffer.trim_end_matches('\r').to_string();
        line_buffer.clear();
        if process_sse_line(
            app,
            request_token,
            &line,
            event_lines,
            collected,
            debug_context,
            stream_debug,
        )? {
            return Ok(true);
        }
    }

    finalize_sse_event(
        app,
        request_token,
        event_lines,
        collected,
        debug_context,
        stream_debug,
    )
}

fn sanitize_ai_response_text(value: &str) -> String {
    let trimmed = value.trim();
    let fenced = trimmed.split("```").collect::<Vec<_>>();

    let mut text = if fenced.len() >= 3 {
        fenced[1]
            .lines()
            .skip_while(|line| line.trim().eq_ignore_ascii_case("mermaid"))
            .collect::<Vec<_>>()
            .join("\n")
            .trim()
            .to_string()
    } else {
        trimmed.to_string()
    };

    let lines = text.lines().collect::<Vec<_>>();
    let start_index = lines
        .iter()
        .position(|line| looks_like_mermaid_declaration(line))
        .unwrap_or(0);
    text = lines[start_index..].join("\n").trim().to_string();
    text
}

fn sanitize_ai_drawio_response_text(value: &str) -> String {
    let trimmed = value.trim();
    let fenced = trimmed.split("```").collect::<Vec<_>>();

    let mut text = if fenced.len() >= 3 {
        fenced[1]
            .lines()
            .skip_while(|line| {
                let trimmed = line.trim();
                trimmed.eq_ignore_ascii_case("xml") || trimmed.eq_ignore_ascii_case("drawio")
            })
            .collect::<Vec<_>>()
            .join("\n")
            .trim()
            .to_string()
    } else {
        trimmed.to_string()
    };

    if let Some(start_index) = text.find("<mxfile") {
        text = text[start_index..].trim().to_string();
    }

    if let Some(end_index) = text.rfind("</mxfile>") {
        text = text[..end_index + "</mxfile>".len()].trim().to_string();
    }

    text
}

fn looks_like_complete_drawio_document(value: &str) -> bool {
    let trimmed = value.trim();
    trimmed.starts_with("<mxfile") && trimmed.ends_with("</mxfile>")
}

fn sanitize_ai_mindmap_response_text(value: &str) -> String {
    let trimmed = value.trim();
    let fenced = trimmed.split("```").collect::<Vec<_>>();

    let text = if fenced.len() >= 3 {
        fenced[1]
            .lines()
            .skip_while(|line| {
                let trimmed = line.trim();
                trimmed.eq_ignore_ascii_case("markdown") || trimmed.eq_ignore_ascii_case("md")
            })
            .collect::<Vec<_>>()
            .join("\n")
    } else {
        trimmed.to_string()
    };

    let lines = text.lines().collect::<Vec<_>>();
    let start_index = lines
        .iter()
        .position(|line| {
            let trimmed = line.trim();
            trimmed.starts_with('#')
                || trimmed.starts_with("- ")
                || trimmed.starts_with("* ")
                || looks_like_numbered_markdown_list_item(trimmed)
        })
        .unwrap_or(0);

    lines[start_index..].join("\n").trim().replace("\r\n", "\n")
}

fn looks_like_numbered_markdown_list_item(value: &str) -> bool {
    let mut chars = value.chars().peekable();
    let mut saw_digit = false;
    while let Some(ch) = chars.peek() {
        if ch.is_ascii_digit() {
            saw_digit = true;
            chars.next();
            continue;
        }
        break;
    }

    saw_digit && chars.next() == Some('.') && chars.next() == Some(' ')
}

fn looks_like_mermaid_declaration(line: &str) -> bool {
    let trimmed = line.trim_start();
    [
        "flowchart",
        "graph",
        "sequenceDiagram",
        "classDiagram",
        "stateDiagram",
        "stateDiagram-v2",
        "erDiagram",
        "journey",
        "gantt",
        "pie",
        "mindmap",
        "timeline",
        "quadrantChart",
        "requirementDiagram",
        "gitGraph",
        "C4Context",
        "C4Container",
        "C4Component",
        "C4Dynamic",
        "C4Deployment",
        "architecture-beta",
        "packet-beta",
        "xychart-beta",
        "kanban",
        "block-beta",
        "sankey-beta",
    ]
    .iter()
    .any(|keyword| trimmed.starts_with(keyword))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn normalize_base_url_trims_and_strips_trailing_slashes() {
        assert_eq!(
            normalize_base_url(" https://api.openai.com/v1/ "),
            "https://api.openai.com/v1"
        );
    }

    #[test]
    fn resolve_endpoint_appends_chat_completions_when_needed() {
        assert_eq!(
            resolve_chat_completions_endpoint("https://example.com/v1").unwrap(),
            "https://example.com/v1/chat/completions"
        );
    }

    #[test]
    fn resolve_endpoint_keeps_explicit_chat_completions_path() {
        assert_eq!(
            resolve_chat_completions_endpoint("https://example.com/v1/chat/completions").unwrap(),
            "https://example.com/v1/chat/completions"
        );
    }

    #[test]
    fn sanitize_response_text_strips_code_fences_and_prose() {
        let input = "Here is the Mermaid:\n```mermaid\nflowchart TD\nA-->B\n```";
        assert_eq!(sanitize_ai_response_text(input), "flowchart TD\nA-->B");
    }

    #[test]
    fn sanitize_drawio_response_text_strips_fences_and_prose() {
        let input = "Here is the XML:\n```xml\n<mxfile><diagram id=\"1\" name=\"Page-1\"></diagram></mxfile>\n```";
        assert_eq!(
            sanitize_ai_drawio_response_text(input),
            "<mxfile><diagram id=\"1\" name=\"Page-1\"></diagram></mxfile>"
        );
    }

    #[test]
    fn sanitize_drawio_response_text_preserves_incomplete_payload_for_validation() {
        let input = "<mxfile><diagram id=\"1\" name=\"Page-1\"><mxGraphModel><root><mxCell id=\"0\"/></root></mxGraphModel></diagram><";
        assert_eq!(sanitize_ai_drawio_response_text(input), input);
        assert!(!looks_like_complete_drawio_document(input));
    }

    #[test]
    fn sanitize_mindmap_response_text_strips_fences_and_prose() {
        let input = "Here is the outline:\n```markdown\n# Project\n- Plan\n```";
        assert_eq!(
            sanitize_ai_mindmap_response_text(input),
            "# Project\n- Plan"
        );
    }

    #[test]
    fn render_prompt_template_replaces_supported_placeholders() {
        let rendered = render_prompt_template(
            "A {{prompt}} B {{mode_instruction}} C",
            &[("prompt", "demo"), ("mode_instruction", "merge")],
        );
        assert_eq!(rendered, "A demo B merge C");
    }

    #[test]
    fn default_settings_include_prompt_templates() {
        let settings = default_ai_settings_file();
        assert_eq!(
            settings.system_prompt_template,
            DEFAULT_SYSTEM_PROMPT_TEMPLATE
        );
        assert_eq!(settings.user_prompt_template, DEFAULT_USER_PROMPT_TEMPLATE);
        assert_eq!(
            settings.drawio_system_prompt_template,
            DEFAULT_DRAWIO_SYSTEM_PROMPT_TEMPLATE
        );
        assert_eq!(
            settings.drawio_user_prompt_template,
            DEFAULT_DRAWIO_USER_PROMPT_TEMPLATE
        );
        assert_eq!(
            settings.mindmap_system_prompt_template,
            DEFAULT_MINDMAP_SYSTEM_PROMPT_TEMPLATE
        );
        assert_eq!(
            settings.mindmap_user_prompt_template,
            DEFAULT_MINDMAP_USER_PROMPT_TEMPLATE
        );
    }

    #[test]
    fn build_mindmap_user_prompt_includes_current_outline_and_repair_context() {
        let settings = default_ai_settings_file();
        let input_context = ResolvedAiInputContext {
            prompt: "Expand the delivery branch".into(),
            text_context: String::new(),
            image_data_urls: Vec::new(),
        };
        let rendered = build_mindmap_user_prompt(
            &settings,
            &GenerateAiMindmapOptions {
                prompt: "Expand the delivery branch".into(),
                current_markdown: Some("# Product\n- Delivery".into()),
                merge_mode: Some(true),
                previous_markdown: Some("# Product\n- Delivery\n-".into()),
                validation_error: Some("Mindmap Markdown is empty.".into()),
                input_source_ids: None,
                request_token: None,
                execution_plan_id: None,
                execution_snapshot_hash: None,
                execution_stage: None,
                debug_trace_id: None,
            },
            &input_context,
        );

        assert!(rendered.contains("Expand the delivery branch"));
        assert!(rendered.contains("Current Markdown outline (authoritative source of truth):"));
        assert!(rendered.contains("# Product\n- Delivery"));
        assert!(rendered.contains("Previous invalid Markdown outline:"));
        assert!(rendered.contains("Mindmap Markdown is empty."));
    }

    #[test]
    fn build_drawio_user_prompt_includes_authoritative_context_and_fallback_guidance() {
        let settings = default_ai_settings_file();
        let input_context = ResolvedAiInputContext {
            prompt: "Create an AWS deployment diagram for a web app".into(),
            text_context: String::new(),
            image_data_urls: Vec::new(),
        };
        let rendered = build_drawio_user_prompt(
            &settings,
            &GenerateAiDrawioOptions {
                prompt: "Create an AWS deployment diagram for a web app".into(),
                current_xml: Some(
                    "<mxfile><diagram id=\"page-1\" name=\"Page-1\"><mxGraphModel><root><mxCell id=\"0\"/><mxCell id=\"1\" parent=\"0\"/></root></mxGraphModel></diagram></mxfile>".into(),
                ),
                merge_mode: Some(true),
                previous_xml: Some("<mxfile><diagram id=\"broken\"></diagram></mxfile>".into()),
                validation_error: Some("Unknown shape style prefix.".into()),
                input_source_ids: None,
                request_token: None,
                execution_plan_id: None,
                execution_snapshot_hash: None,
                execution_stage: None,
                debug_trace_id: None,
            },
            &input_context,
        );

        assert!(rendered.contains("Current draw.io XML (authoritative source of truth):"));
        assert!(rendered.contains("Create an AWS deployment diagram for a web app"));
        assert!(rendered.contains("Do not guess vendor icon syntax"));
        assert!(rendered.contains("Previous invalid draw.io XML:"));
        assert!(rendered.contains("Unknown shape style prefix."));
        assert!(rendered.contains("Replace uncertain icon syntax with safe built-in shapes"));
    }

    #[test]
    fn build_effective_input_prompt_uses_source_only_default_instruction() {
        assert_eq!(
            build_effective_input_prompt("", false, true),
            "Use these input sources to generate a complete first draft."
        );
        assert_eq!(
            build_effective_input_prompt("", true, true),
            "Use these input sources to update the current diagram with a complete revised draft."
        );
    }

    #[test]
    fn build_chat_payload_uses_content_parts_for_images() {
        let payload = build_chat_payload(
            "mock-model",
            "system".into(),
            "user".into(),
            &["data:image/png;base64,AAA".into()],
            true,
        )
        .unwrap();

        let content = payload["messages"][1]["content"].as_array().unwrap();
        assert_eq!(content[0]["type"], "text");
        assert_eq!(content[0]["text"], "user");
        assert_eq!(content[1]["type"], "image_url");
        assert_eq!(content[1]["image_url"]["url"], "data:image/png;base64,AAA");
    }

    #[test]
    fn build_input_source_text_context_includes_text_and_url_sources_only() {
        let text_context = build_input_source_text_context(&[
            CachedAiInputSource::Text(CachedTextSource {
                summary: AiInputSourceSummary {
                    id: "source-1".into(),
                    kind: AiInputSourceKind::Text,
                    name: "notes.md".into(),
                    mime_type: Some("text/markdown".into()),
                    char_count: Some(24),
                    source_uri: None,
                    preview_data_url: None,
                },
                text: "# Notes".into(),
            }),
            CachedAiInputSource::Image(CachedImageSource {
                data_url: "data:image/png;base64,AAA".into(),
            }),
            CachedAiInputSource::Text(CachedTextSource {
                summary: AiInputSourceSummary {
                    id: "source-2".into(),
                    kind: AiInputSourceKind::Url,
                    name: "Example".into(),
                    mime_type: Some("text/html".into()),
                    char_count: Some(32),
                    source_uri: Some("https://example.test".into()),
                    preview_data_url: None,
                },
                text: "Captured page".into(),
            }),
        ]);

        assert!(text_context.contains("Input sources:"));
        assert!(text_context.contains("Text: notes.md"));
        assert!(text_context.contains("URL: Example"));
        assert!(text_context.contains("Source URI: https://example.test"));
        assert!(!text_context.contains("data:image/png"));
    }

    #[test]
    fn model_detection_blocks_obvious_text_only_families() {
        assert!(model_is_obviously_text_only("text-embedding-3-large"));
        assert!(model_is_obviously_text_only("deepseek-chat"));
        assert!(!model_is_obviously_text_only("gpt-4o"));
        assert!(!model_is_obviously_text_only("qwen2.5-vl-72b"));
    }

    #[test]
    fn normalize_text_source_content_truncates_long_input() {
        let long_text = "A".repeat(AI_INPUT_SOURCE_CHAR_LIMIT + 32);
        let normalized = normalize_text_source_content(&long_text).unwrap();
        assert_eq!(normalized.chars().count(), AI_INPUT_SOURCE_CHAR_LIMIT);
    }

    #[test]
    fn resolve_effective_token_prefers_draft_token() {
        assert_eq!(
            resolve_effective_token(Some(" draft-token "), Some("saved-token")),
            Some("draft-token".into())
        );
    }

    #[test]
    fn extract_http_error_message_uses_api_error_message() {
        let body = r#"{"error":{"message":"Invalid API key."}}"#;
        assert_eq!(
            extract_http_error_message(StatusCode::UNAUTHORIZED, body),
            "Invalid API key."
        );
    }

    #[test]
    fn endpoint_host_extracts_hostname() {
        assert_eq!(
            endpoint_host("https://api.openai.com/v1/chat/completions"),
            "api.openai.com"
        );
    }

    #[test]
    fn encrypted_token_round_trip_avoids_plaintext_storage() {
        let key = derive_token_key("unit-test-context");
        let encrypted = encrypt_ai_token_bytes("sk-secret-token", &key).unwrap();
        assert!(!String::from_utf8_lossy(&encrypted).contains("sk-secret-token"));
        assert_eq!(
            decrypt_ai_token_bytes(&encrypted, &key).unwrap(),
            "sk-secret-token"
        );
    }

    #[test]
    fn encrypted_token_file_round_trip_reads_back_token() {
        let temp_dir = std::env::temp_dir().join(format!(
            "mermaid-tool-ai-token-test-{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(&temp_dir).unwrap();
        let token_path = temp_dir.join("ai-token.bin");
        let key = derive_token_key("unit-test-context");
        let encrypted = encrypt_ai_token_bytes("sk-another-secret", &key).unwrap();
        fs::write(&token_path, encrypted).unwrap();

        let read_back = read_ai_token_from_path(&token_path, &key).unwrap();
        assert_eq!(read_back.as_deref(), Some("sk-another-secret"));

        fs::remove_file(&token_path).unwrap();
        fs::remove_dir_all(&temp_dir).unwrap();
    }

    #[test]
    fn settings_file_round_trip_preserves_non_sensitive_fields() {
        let temp_dir = std::env::temp_dir().join(format!(
            "mermaid-tool-ai-test-{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(&temp_dir).unwrap();
        let settings_path = temp_dir.join("ai-settings.json");
        let settings = AiSettingsFile {
            enabled: true,
            base_url: "https://example.com/v1".into(),
            model: "gpt-test".into(),
            runtime_profile: AiProviderRuntimeProfile::default(),
            system_prompt_template: DEFAULT_SYSTEM_PROMPT_TEMPLATE.into(),
            user_prompt_template: DEFAULT_USER_PROMPT_TEMPLATE.into(),
            drawio_system_prompt_template: DEFAULT_DRAWIO_SYSTEM_PROMPT_TEMPLATE.into(),
            drawio_user_prompt_template: DEFAULT_DRAWIO_USER_PROMPT_TEMPLATE.into(),
            mindmap_system_prompt_template: DEFAULT_MINDMAP_SYSTEM_PROMPT_TEMPLATE.into(),
            mindmap_user_prompt_template: DEFAULT_MINDMAP_USER_PROMPT_TEMPLATE.into(),
            debug_logging_enabled: true,
        };

        write_ai_settings_file(&settings_path, &settings).unwrap();
        let read_back = read_ai_settings_file(&settings_path).unwrap();

        assert!(read_back.enabled);
        assert_eq!(read_back.base_url, "https://example.com/v1");
        assert_eq!(read_back.model, "gpt-test");
        assert_eq!(
            read_back.system_prompt_template,
            DEFAULT_SYSTEM_PROMPT_TEMPLATE
        );
        assert_eq!(read_back.user_prompt_template, DEFAULT_USER_PROMPT_TEMPLATE);
        assert_eq!(
            read_back.drawio_system_prompt_template,
            DEFAULT_DRAWIO_SYSTEM_PROMPT_TEMPLATE
        );
        assert_eq!(
            read_back.drawio_user_prompt_template,
            DEFAULT_DRAWIO_USER_PROMPT_TEMPLATE
        );
        assert_eq!(
            read_back.mindmap_system_prompt_template,
            DEFAULT_MINDMAP_SYSTEM_PROMPT_TEMPLATE
        );
        assert_eq!(
            read_back.mindmap_user_prompt_template,
            DEFAULT_MINDMAP_USER_PROMPT_TEMPLATE
        );

        fs::remove_file(&settings_path).unwrap();
        fs::remove_dir_all(&temp_dir).unwrap();
    }

    #[test]
    fn settings_file_with_missing_prompt_fields_uses_defaults() {
        let temp_dir = std::env::temp_dir().join(format!(
            "mermaid-tool-ai-test-{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(&temp_dir).unwrap();
        let settings_path = temp_dir.join("ai-settings.json");
        fs::write(
            &settings_path,
            r#"{
  "enabled": true,
  "baseUrl": "https://example.com/v1",
  "model": "gpt-test"
}"#,
        )
        .unwrap();

        let read_back = read_ai_settings_file(&settings_path).unwrap();

        assert!(read_back.enabled);
        assert_eq!(read_back.base_url, "https://example.com/v1");
        assert_eq!(read_back.model, "gpt-test");
        assert_eq!(
            read_back.system_prompt_template,
            DEFAULT_SYSTEM_PROMPT_TEMPLATE
        );
        assert_eq!(read_back.user_prompt_template, DEFAULT_USER_PROMPT_TEMPLATE);
        assert_eq!(
            read_back.drawio_system_prompt_template,
            DEFAULT_DRAWIO_SYSTEM_PROMPT_TEMPLATE
        );
        assert_eq!(
            read_back.drawio_user_prompt_template,
            DEFAULT_DRAWIO_USER_PROMPT_TEMPLATE
        );
        assert_eq!(
            read_back.mindmap_system_prompt_template,
            DEFAULT_MINDMAP_SYSTEM_PROMPT_TEMPLATE
        );
        assert_eq!(
            read_back.mindmap_user_prompt_template,
            DEFAULT_MINDMAP_USER_PROMPT_TEMPLATE
        );

        fs::remove_file(&settings_path).unwrap();
        fs::remove_dir_all(&temp_dir).unwrap();
    }

    #[test]
    fn settings_file_with_legacy_drawio_prompt_templates_is_migrated() {
        let temp_dir = std::env::temp_dir().join(format!(
            "mermaid-tool-ai-test-{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(&temp_dir).unwrap();
        let settings_path = temp_dir.join("ai-settings.json");
        fs::write(
            &settings_path,
            format!(
                r#"{{
  "enabled": true,
  "baseUrl": "https://example.com/v1",
  "model": "gpt-test",
  "drawioSystemPromptTemplate": {system:?},
  "drawioUserPromptTemplate": {user:?}
}}"#,
                system = LEGACY_DEFAULT_DRAWIO_SYSTEM_PROMPT_TEMPLATE,
                user = LEGACY_DEFAULT_DRAWIO_USER_PROMPT_TEMPLATE
            ),
        )
        .unwrap();

        let read_back = read_ai_settings_file(&settings_path).unwrap();

        assert_eq!(
            read_back.drawio_system_prompt_template,
            DEFAULT_DRAWIO_SYSTEM_PROMPT_TEMPLATE
        );
        assert_eq!(
            read_back.drawio_user_prompt_template,
            DEFAULT_DRAWIO_USER_PROMPT_TEMPLATE
        );

        fs::remove_file(&settings_path).unwrap();
        fs::remove_dir_all(&temp_dir).unwrap();
    }
}
