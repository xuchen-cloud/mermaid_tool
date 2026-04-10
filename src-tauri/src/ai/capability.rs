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
pub enum AiAction {
    Create,
    Update,
    Repair,
    Assist,
}

impl AiAction {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Create => "create",
            Self::Update => "update",
            Self::Repair => "repair",
            Self::Assist => "assist",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum SkillPackageSource {
    Builtin,
    Local,
    Project,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum SkillPackageKind {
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

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum AiArtifactFailureStage {
    Structure,
    Style,
    Semantic,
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
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source_revision: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub extracted_at: Option<String>,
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
    pub safe_fallback_hints: Vec<String>,
    #[serde(default)]
    pub snippet_templates: HashMap<String, String>,
    #[serde(default)]
    pub asset_refs: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub coverage_metadata: Option<ShapeLibraryCoverageMetadata>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SkillTriggerRule {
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
pub struct SkillGuidance {
    #[serde(default)]
    pub generate: Vec<String>,
    #[serde(default)]
    pub repair: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SkillPackageOutput {
    #[serde(default)]
    pub prefer_visible_labels: bool,
    #[serde(default)]
    pub fallback_to_standard_shapes: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillPackageConfig {
    pub schema_version: u32,
    pub tool: AiTool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kind: Option<SkillPackageKind>,
    #[serde(default)]
    pub triggers: SkillTriggerRule,
    #[serde(default)]
    pub guidance: SkillGuidance,
    #[serde(default)]
    pub libraries: Vec<String>,
    #[serde(default)]
    pub rules: Vec<String>,
    #[serde(default)]
    pub output: SkillPackageOutput,
    #[serde(default)]
    pub examples: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SkillPackageResourceIndex {
    #[serde(default)]
    pub references: Vec<String>,
    #[serde(default)]
    pub examples: Vec<String>,
    #[serde(default)]
    pub assets: Vec<String>,
    #[serde(default)]
    pub scripts: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillPackageCompatibility {
    pub supports_discovery_summary: bool,
    pub supports_activation_body: bool,
    #[serde(default)]
    pub supported_modes: Vec<String>,
    #[serde(default)]
    pub supported_input_sources: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillPackageDescriptor {
    pub package_key: String,
    pub id: String,
    pub name: String,
    pub version: String,
    pub description: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub license: Option<String>,
    pub enabled: bool,
    #[serde(flatten)]
    pub config: SkillPackageConfig,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub summary: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub body: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub resource_index: Option<SkillPackageResourceIndex>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub compatibility: Option<SkillPackageCompatibility>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub allowed_tools: Vec<AiTool>,
    pub source: SkillPackageSource,
    pub read_only: bool,
    pub format: String,
    pub entry_file: String,
    #[serde(default)]
    pub trusted: bool,
    #[serde(default)]
    pub trust_required: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub shadowed_by: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub workspace_root: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub load_error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CapabilityPlanReasonItem {
    pub kind: String,
    pub value: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub score: Option<i32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CapabilityPlanSnapshot {
    pub capability_plan_id: String,
    pub snapshot_hash: String,
    pub tool: AiTool,
    pub action: AiAction,
    pub stage: AiExecutionStage,
    pub selection_mode: AiExecutionSelectionMode,
    pub selected_package_ids: Vec<String>,
    #[serde(default)]
    pub selected_primary_package_ids: Vec<String>,
    #[serde(default)]
    pub selected_auxiliary_package_ids: Vec<String>,
    pub selected_library_ids: Vec<String>,
    pub reason: Vec<CapabilityPlanReasonItem>,
    pub compiled_protocol_profile: String,
    pub compiled_prompt_profile_version: String,
    pub created_at: i64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolveCapabilityPlanOptions {
    pub tool: AiTool,
    pub prompt: String,
    pub mode: String,
    pub action: Option<AiAction>,
    pub input_source_ids: Option<Vec<String>>,
    pub manual_package_ids: Option<Vec<String>>,
    pub execution_stage: Option<AiExecutionStage>,
    pub workspace_root: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolveCapabilityPlanResult {
    #[serde(flatten)]
    pub snapshot: CapabilityPlanSnapshot,
    pub selected_primary_packages: Vec<SkillPackageDescriptor>,
    pub selected_auxiliary_packages: Vec<SkillPackageDescriptor>,
    pub selected_packages: Vec<SkillPackageDescriptor>,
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
pub struct ListSkillPackagesOptions {
    pub tool: Option<AiTool>,
    pub workspace_root: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceCapabilityTrustStatus {
    pub workspace_root: String,
    pub trusted: bool,
    pub trust_required: bool,
    pub flowdesk_discovered: bool,
    pub has_workspace_rules: bool,
    pub project_skill_count: usize,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceCapabilityTrustOptions {
    pub workspace_root: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetWorkspaceCapabilityTrustOptions {
    pub workspace_root: String,
    pub trusted: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiRuntimeDiagnostics {
    pub requested_runtime_profile: AiProviderRuntimeProfile,
    pub effective_runtime_profile: AiProviderRuntimeProfile,
    pub provider_adapter: AiProviderAdapter,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub runtime_fallback_reason: Option<String>,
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

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiDrawioArtifactValidationIssue {
    pub stage: AiArtifactFailureStage,
    pub cell_id: String,
    pub key: String,
    pub value: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pack_id: Option<String>,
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
pub struct AiDrawioArtifactValidationResult {
    pub valid: bool,
    pub canonical_xml: String,
    pub issues: Vec<AiDrawioArtifactValidationIssue>,
    pub repair_message: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub failure_stage: Option<AiArtifactFailureStage>,
    #[serde(default)]
    pub selected_libraries: Vec<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ValidateAiDrawioArtifactOptions {
    pub xml: String,
    pub capability_plan: Option<CapabilityPlanSnapshot>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ValidateAiDrawioSemanticsOptions {
    pub xml: String,
    pub capability_plan: Option<CapabilityPlanSnapshot>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateSkillPackageOptions {
    pub id: String,
    pub name: String,
    pub description: String,
    pub tool: AiTool,
    pub kind: Option<SkillPackageKind>,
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
    #[serde(default)]
    pub libraries: Vec<String>,
    #[serde(default)]
    pub generate_guidance: Vec<String>,
    #[serde(default)]
    pub repair_guidance: Vec<String>,
    #[serde(default)]
    pub rules: Vec<String>,
    #[serde(default)]
    pub examples: Vec<String>,
    pub workflow: String,
    #[serde(default)]
    pub license: Option<String>,
    #[serde(default)]
    pub version: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallSkillPackageOptions {
    pub package_path: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UninstallSkillPackageOptions {
    pub tool: AiTool,
    pub package_id: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetSkillPackageEnabledOptions {
    pub tool: AiTool,
    pub package_id: String,
    pub enabled: bool,
}

#[derive(Debug, Deserialize)]
pub struct BuiltinShapeLibraryPackFile {
    pub packs: Vec<ShapeLibraryPack>,
}
