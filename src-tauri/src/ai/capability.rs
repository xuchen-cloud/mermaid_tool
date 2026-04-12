use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum AiTool {
    Mermaid,
    Drawio,
    Mindmap,
}

impl AiTool {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Mermaid => "mermaid",
            Self::Drawio => "drawio",
            Self::Mindmap => "mindmap",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum AiExecutionStage {
    Generate,
    Repair,
}

impl Default for AiExecutionStage {
    fn default() -> Self {
        Self::Generate
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum AiExecutionSelectionMode {
    Manual,
    Auto,
    None,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum AiSkillSource {
    Builtin,
    Local,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum AiSkillKind {
    Domain,
    Layout,
    Notation,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum AiProviderAdapter {
    LegacyText,
    JsonActions,
    OpenaiTools,
    ResponsesTools,
}

impl AiProviderAdapter {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::LegacyText => "legacy_text",
            Self::JsonActions => "json_actions",
            Self::OpenaiTools => "openai_tools",
            Self::ResponsesTools => "responses_tools",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum AiProviderRuntimeProfile {
    Auto,
    TextOnly,
    StructuredJson,
    NativeTools,
}

impl Default for AiProviderRuntimeProfile {
    fn default() -> Self {
        Self::Auto
    }
}

impl AiProviderRuntimeProfile {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Auto => "auto",
            Self::TextOnly => "text_only",
            Self::StructuredJson => "structured_json",
            Self::NativeTools => "native_tools",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct AiProviderCapabilities {
    #[serde(default)]
    pub image_input: bool,
    #[serde(default)]
    pub json_schema: bool,
    #[serde(default)]
    pub native_tool_calling: bool,
    #[serde(default)]
    pub responses_api: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ShapeLibraryCoverageMetadata {
    #[serde(default)]
    pub vendor_count: u32,
    #[serde(default)]
    pub runtime_allowed_count: u32,
    #[serde(default)]
    pub curation_delta: i32,
    #[serde(default)]
    pub last_extracted_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShapeLibraryPack {
    pub id: String,
    pub tool: AiTool,
    pub syntax_kind: String,
    pub vendor_revision: String,
    #[serde(default)]
    pub aliases: Vec<String>,
    #[serde(default)]
    pub search_tags: Vec<String>,
    #[serde(default)]
    pub style_prefixes: Vec<String>,
    #[serde(default)]
    pub allowed_shapes: Vec<String>,
    #[serde(default)]
    pub allowed_params: HashMap<String, Vec<String>>,
    #[serde(default)]
    pub usage_templates: Vec<String>,
    #[serde(default)]
    pub degrade_to: Vec<String>,
    #[serde(default)]
    pub snippet_templates: HashMap<String, String>,
    #[serde(default)]
    pub asset_refs: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub coverage_metadata: Option<ShapeLibraryCoverageMetadata>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillMatchRule {
    #[serde(default)]
    pub keywords: Vec<String>,
    #[serde(default)]
    pub intents: Vec<String>,
    #[serde(default)]
    pub mode: Vec<String>,
    #[serde(default)]
    pub input_sources: Vec<String>,
    #[serde(default)]
    pub priority: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SkillPromptFragments {
    #[serde(default)]
    pub generate: Vec<String>,
    #[serde(default)]
    pub repair: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SkillOutputPolicy {
    #[serde(default)]
    pub prefer_visible_labels: bool,
    #[serde(default)]
    pub fallback_to_standard_shapes: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillManifest {
    pub schema_version: u32,
    pub id: String,
    pub tool: AiTool,
    pub title: String,
    pub version: String,
    pub description: String,
    pub enabled: bool,
    #[serde(rename = "match")]
    pub match_: SkillMatchRule,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kind: Option<AiSkillKind>,
    pub prompt_fragments: SkillPromptFragments,
    #[serde(default)]
    pub library_refs: Vec<String>,
    #[serde(default)]
    pub protocol_rules: Vec<String>,
    #[serde(default)]
    pub output_policy: SkillOutputPolicy,
    #[serde(default)]
    pub examples: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiSkillDescriptor {
    #[serde(flatten)]
    pub manifest: SkillManifest,
    pub source: AiSkillSource,
    pub read_only: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiExecutionPlanReasonItem {
    pub kind: String,
    pub value: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub score: Option<i32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiExecutionPlanSnapshot {
    pub execution_plan_id: String,
    pub snapshot_hash: String,
    pub tool: AiTool,
    pub stage: AiExecutionStage,
    pub selection_mode: AiExecutionSelectionMode,
    pub selected_skill_ids: Vec<String>,
    #[serde(default)]
    pub selected_primary_skill_ids: Vec<String>,
    #[serde(default)]
    pub selected_auxiliary_skill_ids: Vec<String>,
    pub selected_library_ids: Vec<String>,
    pub reason: Vec<AiExecutionPlanReasonItem>,
    pub compiled_protocol_profile: String,
    pub compiled_prompt_profile_version: String,
    pub created_at: i64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolveAiExecutionPlanOptions {
    pub tool: AiTool,
    pub prompt: String,
    pub mode: String,
    pub input_source_ids: Option<Vec<String>>,
    pub manual_skill_ids: Option<Vec<String>>,
    pub execution_stage: Option<AiExecutionStage>,
    pub debug_trace_id: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolveAiExecutionPlanResult {
    #[serde(flatten)]
    pub snapshot: AiExecutionPlanSnapshot,
    pub selected_primary_skills: Vec<AiSkillDescriptor>,
    pub selected_auxiliary_skills: Vec<AiSkillDescriptor>,
    pub selected_skills: Vec<AiSkillDescriptor>,
    pub selected_libraries: Vec<ShapeLibraryPack>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct AiToolInvocation {
    pub tool: String,
    pub status: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub arguments: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub result: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ListAiShapeLibraryPacksOptions {
    pub tool: Option<AiTool>,
}

#[derive(Debug, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ListAiSkillsOptions {
    pub tool: Option<AiTool>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GetAiShapeLibraryDetailPayload {
    pub pack_id: String,
    pub query: Option<String>,
    pub limit: Option<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiShapeLibraryMatchItem {
    pub kind: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub key: Option<String>,
    pub value: String,
    pub score: i32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GetAiShapeLibraryDetailResult {
    pub pack: ShapeLibraryPack,
    pub query: String,
    pub matches: Vec<AiShapeLibraryMatchItem>,
    pub usage_templates: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiSemanticValidationIssue {
    pub cell_id: String,
    pub key: String,
    pub value: String,
    pub pack_id: String,
    pub reason: String,
    #[serde(default)]
    pub allowed_values: Vec<String>,
    #[serde(default)]
    pub fallback_values: Vec<String>,
    #[serde(default)]
    pub legal_candidates: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiSemanticValidationResult {
    pub valid: bool,
    pub issues: Vec<AiSemanticValidationIssue>,
    pub repair_message: String,
    #[serde(default)]
    pub selected_libraries: Vec<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ValidateAiDrawioSemanticsOptions {
    pub xml: String,
    pub execution_plan: Option<AiExecutionPlanSnapshot>,
    pub debug_trace_id: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportAiSkillPackageOptions {
    pub package_path: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoveAiSkillOptions {
    pub tool: AiTool,
    pub skill_id: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetAiSkillEnabledOptions {
    pub tool: AiTool,
    pub skill_id: String,
    pub enabled: bool,
}

#[derive(Debug, Deserialize)]
pub struct BuiltinShapeLibraryPackFile {
    pub packs: Vec<ShapeLibraryPack>,
}

#[derive(Debug, Deserialize)]
pub struct BuiltinSkillManifestFile {
    pub skills: Vec<SkillManifest>,
}
