use serde::{Deserialize, Serialize};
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
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolveAiExecutionPlanResult {
    #[serde(flatten)]
    pub snapshot: AiExecutionPlanSnapshot,
    pub selected_skills: Vec<AiSkillDescriptor>,
    pub selected_libraries: Vec<ShapeLibraryPack>,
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
