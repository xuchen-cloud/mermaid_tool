use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;
use sha2::{Digest, Sha256};
use tauri::AppHandle;

use super::builtins::builtin_shape_library_packs;
use super::capability::{
    AiExecutionPlanReasonItem, AiExecutionPlanSnapshot, AiExecutionSelectionMode,
    AiExecutionStage, AiSkillDescriptor, AiTool, ResolveAiExecutionPlanOptions,
    ResolveAiExecutionPlanResult, ShapeLibraryPack,
};
use super::skills::list_skill_descriptors;

#[derive(Default)]
pub(crate) struct AiExecutionPlanState {
    next_id: AtomicU64,
    entries: Mutex<HashMap<String, AiExecutionPlanSnapshot>>,
}

pub fn resolve_execution_plan(
    app: &AppHandle,
    state: &AiExecutionPlanState,
    options: ResolveAiExecutionPlanOptions,
) -> Result<ResolveAiExecutionPlanResult, String> {
    let skills = list_skill_descriptors(app, Some(&options.tool))?
        .into_iter()
        .filter(|descriptor| descriptor.manifest.enabled)
        .collect::<Vec<_>>();
    let libraries = builtin_shape_library_packs()?
        .iter()
        .filter(|pack| pack.tool == options.tool)
        .cloned()
        .collect::<Vec<_>>();

    let prompt = options.prompt.trim().to_string();
    let input_source_kinds = infer_input_source_kinds(options.input_source_ids.as_deref());
    let stage = options.execution_stage.unwrap_or(AiExecutionStage::Generate);
    let manual_skill_ids = normalize_ids(options.manual_skill_ids.as_deref());

    let (selection_mode, selected_skills, reason) = if !manual_skill_ids.is_empty() {
        let selected = skills
            .iter()
            .filter(|skill| manual_skill_ids.contains(skill.manifest.id.as_str()))
            .cloned()
            .take(1)
            .collect::<Vec<_>>();
        let reason = if selected.is_empty() {
            vec![AiExecutionPlanReasonItem {
                kind: "manual-miss".into(),
                value: "Manual skill selection did not match an enabled skill.".into(),
                score: None,
            }]
        } else {
            selected
                .iter()
                .map(|skill| AiExecutionPlanReasonItem {
                    kind: "manual".into(),
                    value: skill.manifest.title.clone(),
                    score: None,
                })
                .collect::<Vec<_>>()
        };
        (AiExecutionSelectionMode::Manual, selected, reason)
    } else {
        let prompt_lc = prompt.to_ascii_lowercase();
        let intent_tags = infer_intents(&prompt_lc);
        let mut scored = skills
            .iter()
            .map(|skill| {
                let score =
                    skill.manifest.match_.priority + score_skill(skill, &prompt_lc, &intent_tags, &options.mode, &input_source_kinds);
                (skill.clone(), score)
            })
            .filter(|(_, score)| *score > 0)
            .collect::<Vec<_>>();
        scored.sort_by(|left, right| right.1.cmp(&left.1).then(left.0.manifest.id.cmp(&right.0.manifest.id)));

        if let Some((skill, score)) = scored.into_iter().next() {
            (
                AiExecutionSelectionMode::Auto,
                vec![skill.clone()],
                vec![AiExecutionPlanReasonItem {
                    kind: "auto".into(),
                    value: skill.manifest.title,
                    score: Some(score),
                }],
            )
        } else {
            (
                AiExecutionSelectionMode::None,
                Vec::new(),
                vec![AiExecutionPlanReasonItem {
                    kind: "none".into(),
                    value: "No skill matched the current tool and prompt.".into(),
                    score: None,
                }],
            )
        }
    };

    let selected_library_ids = resolve_library_ids(&options.tool, &prompt, &selected_skills, &libraries);
    let selected_libraries = libraries
        .iter()
        .filter(|library| selected_library_ids.iter().any(|id| id == &library.id))
        .cloned()
        .collect::<Vec<_>>();
    let selected_skill_ids = selected_skills
        .iter()
        .map(|skill| skill.manifest.id.clone())
        .collect::<Vec<_>>();

    let snapshot = build_execution_plan_snapshot(
        state,
        &options.tool,
        stage,
        selection_mode,
        &selected_skill_ids,
        &selected_library_ids,
        &reason,
    )?;

    Ok(ResolveAiExecutionPlanResult {
        snapshot,
        selected_skills,
        selected_libraries,
    })
}

pub fn find_execution_plan(
    state: &AiExecutionPlanState,
    execution_plan_id: &str,
    snapshot_hash: &str,
) -> Result<Option<AiExecutionPlanSnapshot>, String> {
    let entries = state
        .entries
        .lock()
        .map_err(|_| "AI execution plan cache lock failed.".to_string())?;
    let Some(snapshot) = entries.get(execution_plan_id) else {
        return Ok(None);
    };
    if snapshot.snapshot_hash != snapshot_hash {
        return Err("AI execution plan snapshot hash is stale.".into());
    }
    Ok(Some(snapshot.clone()))
}

fn build_execution_plan_snapshot(
    state: &AiExecutionPlanState,
    tool: &AiTool,
    stage: AiExecutionStage,
    selection_mode: AiExecutionSelectionMode,
    selected_skill_ids: &[String],
    selected_library_ids: &[String],
    reason: &[AiExecutionPlanReasonItem],
) -> Result<AiExecutionPlanSnapshot, String> {
    let execution_plan_id = format!(
        "ai-plan-{}",
        state.next_id.fetch_add(1, Ordering::Relaxed) + 1
    );
    let created_at = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|error| format!("Failed to resolve current time: {error}"))?
        .as_secs() as i64;

    let snapshot_hash = build_snapshot_hash(
        tool,
        &stage,
        &selection_mode,
        selected_skill_ids,
        selected_library_ids,
        reason,
        created_at,
    );

    let snapshot = AiExecutionPlanSnapshot {
        execution_plan_id: execution_plan_id.clone(),
        snapshot_hash,
        tool: tool.clone(),
        stage,
        selection_mode,
        selected_skill_ids: selected_skill_ids.to_vec(),
        selected_library_ids: selected_library_ids.to_vec(),
        reason: reason.to_vec(),
        compiled_protocol_profile: if *tool == AiTool::Drawio {
            "drawio-v1-guardrails".into()
        } else {
            format!("{}-compat-v1", tool.as_str())
        },
        compiled_prompt_profile_version: "capability-platform-v2".into(),
        created_at,
    };

    let mut entries = state
        .entries
        .lock()
        .map_err(|_| "AI execution plan cache lock failed.".to_string())?;
    entries.insert(execution_plan_id, snapshot.clone());
    Ok(snapshot)
}

fn build_snapshot_hash(
    tool: &AiTool,
    stage: &AiExecutionStage,
    selection_mode: &AiExecutionSelectionMode,
    selected_skill_ids: &[String],
    selected_library_ids: &[String],
    reason: &[AiExecutionPlanReasonItem],
    created_at: i64,
) -> String {
    #[derive(Serialize)]
    #[serde(rename_all = "camelCase")]
    struct SnapshotHashPayload<'a> {
        tool: &'a AiTool,
        stage: &'a AiExecutionStage,
        selection_mode: &'a AiExecutionSelectionMode,
        selected_skill_ids: &'a [String],
        selected_library_ids: &'a [String],
        reason: &'a [AiExecutionPlanReasonItem],
        created_at: i64,
    }

    let payload = SnapshotHashPayload {
        tool,
        stage,
        selection_mode,
        selected_skill_ids,
        selected_library_ids,
        reason,
        created_at,
    };
    let text = serde_json::to_string(&payload).unwrap_or_default();
    format!("{:x}", Sha256::digest(text.as_bytes()))
}

fn normalize_ids(value: Option<&[String]>) -> HashSet<&str> {
    value
        .unwrap_or(&[])
        .iter()
        .map(|entry| entry.trim())
        .filter(|entry| !entry.is_empty())
        .collect::<HashSet<_>>()
}

fn score_skill(
    skill: &AiSkillDescriptor,
    prompt_lc: &str,
    intent_tags: &[&str],
    mode: &str,
    input_source_kinds: &HashSet<String>,
) -> i32 {
    let mut score = 0;

    for keyword in &skill.manifest.match_.keywords {
        if prompt_lc.contains(&keyword.to_ascii_lowercase()) {
            score += 12;
        }
    }

    for intent in &skill.manifest.match_.intents {
        if intent_tags.iter().any(|tag| intent.eq_ignore_ascii_case(tag)) {
            score += 10;
        }
    }

    if skill
        .manifest
        .match_
        .mode
        .iter()
        .any(|entry| entry.eq_ignore_ascii_case(mode))
    {
        score += 4;
    }

    if !skill.manifest.match_.input_sources.is_empty()
        && skill
            .manifest
            .match_
            .input_sources
            .iter()
            .any(|entry| input_source_kinds.contains(&entry.to_ascii_lowercase()))
    {
        score += 2;
    }

    score
}

fn infer_intents(prompt_lc: &str) -> Vec<&'static str> {
    let mut intents = Vec::new();
    if ["workflow", "approval", "process", "swimlane", "gateway", "event", "task"]
        .iter()
        .any(|keyword| prompt_lc.contains(keyword))
    {
        intents.push("process");
        intents.push("workflow");
    }

    if ["architecture", "deployment", "topology", "system", "cloud", "cluster"]
        .iter()
        .any(|keyword| prompt_lc.contains(keyword))
    {
        intents.push("architecture");
        intents.push("cloud");
        intents.push("topology");
    }

    intents
}

fn infer_input_source_kinds(input_source_ids: Option<&[String]>) -> HashSet<String> {
    input_source_ids
        .unwrap_or(&[])
        .iter()
        .filter_map(|entry| entry.split(':').next())
        .map(|entry| entry.to_ascii_lowercase())
        .collect::<HashSet<_>>()
}

fn resolve_library_ids(
    tool: &AiTool,
    prompt: &str,
    selected_skills: &[AiSkillDescriptor],
    libraries: &[ShapeLibraryPack],
) -> Vec<String> {
    let mut selected = selected_skills
        .iter()
        .flat_map(|skill| skill.manifest.library_refs.clone())
        .collect::<Vec<_>>();

    if *tool != AiTool::Drawio {
        return selected;
    }

    let prompt_lc = prompt.to_ascii_lowercase();
    let library_ids = libraries.iter().map(|library| library.id.as_str()).collect::<HashSet<_>>();
    if selected.is_empty()
        && ["flowchart", "workflow", "process", "decision", "approval"]
            .iter()
            .any(|keyword| prompt_lc.contains(keyword))
        && library_ids.contains("flowchart")
    {
        selected.push("flowchart".into());
    }

    selected.sort();
    selected.dedup();
    selected
}
