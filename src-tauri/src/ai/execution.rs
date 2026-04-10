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
    AiExecutionStage, AiSkillDescriptor, AiSkillKind, AiTool, ResolveAiExecutionPlanOptions,
    ResolveAiExecutionPlanResult, ShapeLibraryPack,
};
use super::shape_library::hydrate_shape_library_pack;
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
    let stage = options
        .execution_stage
        .unwrap_or(AiExecutionStage::Generate);
    let manual_skill_ids = normalize_ids(options.manual_skill_ids.as_deref());
    let (selection_mode, selected_primary_skills, selected_auxiliary_skills, reason) =
        select_skills_for_prompt(
            &skills,
            &prompt,
            &options.mode,
            &input_source_kinds,
            &manual_skill_ids,
        );
    let mut selected_skills = selected_primary_skills.clone();
    selected_skills.extend(selected_auxiliary_skills.clone());

    let selected_library_ids =
        resolve_library_ids(&options.tool, &prompt, &selected_skills, &libraries);
    let selected_libraries = libraries
        .iter()
        .filter(|library| selected_library_ids.iter().any(|id| id == &library.id))
        .map(hydrate_shape_library_pack)
        .collect::<Result<Vec<_>, _>>()?;
    let selected_skill_ids = selected_skills
        .iter()
        .map(|skill| skill.manifest.id.clone())
        .collect::<Vec<_>>();
    let selected_primary_skill_ids = selected_primary_skills
        .iter()
        .map(|skill| skill.manifest.id.clone())
        .collect::<Vec<_>>();
    let selected_auxiliary_skill_ids = selected_auxiliary_skills
        .iter()
        .map(|skill| skill.manifest.id.clone())
        .collect::<Vec<_>>();

    let snapshot = build_execution_plan_snapshot(
        state,
        &options.tool,
        stage,
        selection_mode,
        &selected_skill_ids,
        &selected_primary_skill_ids,
        &selected_auxiliary_skill_ids,
        &selected_library_ids,
        &reason,
    )?;

    Ok(ResolveAiExecutionPlanResult {
        snapshot,
        selected_primary_skills,
        selected_auxiliary_skills,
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
    selected_primary_skill_ids: &[String],
    selected_auxiliary_skill_ids: &[String],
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
        selected_primary_skill_ids,
        selected_auxiliary_skill_ids,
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
        selected_primary_skill_ids: selected_primary_skill_ids.to_vec(),
        selected_auxiliary_skill_ids: selected_auxiliary_skill_ids.to_vec(),
        selected_library_ids: selected_library_ids.to_vec(),
        reason: reason.to_vec(),
        compiled_protocol_profile: if *tool == AiTool::Drawio {
            "drawio-tool-runtime-v1".into()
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
    selected_primary_skill_ids: &[String],
    selected_auxiliary_skill_ids: &[String],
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
        selected_primary_skill_ids: &'a [String],
        selected_auxiliary_skill_ids: &'a [String],
        selected_library_ids: &'a [String],
        reason: &'a [AiExecutionPlanReasonItem],
        created_at: i64,
    }

    let payload = SnapshotHashPayload {
        tool,
        stage,
        selection_mode,
        selected_skill_ids,
        selected_primary_skill_ids,
        selected_auxiliary_skill_ids,
        selected_library_ids,
        reason,
        created_at,
    };
    let text = serde_json::to_string(&payload).unwrap_or_default();
    format!("{:x}", Sha256::digest(text.as_bytes()))
}

fn is_auxiliary_skill(skill: &AiSkillDescriptor) -> bool {
    matches!(
        skill.manifest.kind,
        Some(AiSkillKind::Layout) | Some(AiSkillKind::Notation)
    )
}

fn select_skills_for_prompt(
    skills: &[AiSkillDescriptor],
    prompt: &str,
    mode: &str,
    input_source_kinds: &HashSet<String>,
    manual_skill_ids: &[String],
) -> (
    AiExecutionSelectionMode,
    Vec<AiSkillDescriptor>,
    Vec<AiSkillDescriptor>,
    Vec<AiExecutionPlanReasonItem>,
) {
    if !manual_skill_ids.is_empty() {
        let selected = manual_skill_ids
            .iter()
            .filter_map(|skill_id| {
                skills
                    .iter()
                    .find(|skill| skill.manifest.id == *skill_id)
                    .cloned()
            })
            .collect::<Vec<_>>();
        let selected_primary_skills = selected.iter().take(1).cloned().collect::<Vec<_>>();
        let selected_auxiliary_skills = selected
            .iter()
            .skip(1)
            .filter(|skill| is_auxiliary_skill(skill))
            .take(2)
            .cloned()
            .collect::<Vec<_>>();
        let reason = if selected_primary_skills.is_empty() {
            vec![AiExecutionPlanReasonItem {
                kind: "manual-miss".into(),
                value: "Manual skill selection did not match an enabled skill.".into(),
                score: None,
            }]
        } else {
            let mut entries = selected_primary_skills
                .iter()
                .map(|skill| AiExecutionPlanReasonItem {
                    kind: "manual-primary".into(),
                    value: skill.manifest.title.clone(),
                    score: None,
                })
                .collect::<Vec<_>>();
            entries.extend(selected_auxiliary_skills.iter().map(|skill| {
                AiExecutionPlanReasonItem {
                    kind: "manual-auxiliary".into(),
                    value: skill.manifest.title.clone(),
                    score: None,
                }
            }));
            entries
        };
        return (
            AiExecutionSelectionMode::Manual,
            selected_primary_skills,
            selected_auxiliary_skills,
            reason,
        );
    }

    let prompt_lc = prompt.to_ascii_lowercase();
    let intent_tags = infer_intents(&prompt_lc);
    let mut scored = skills
        .iter()
        .map(|skill| {
            let score = skill.manifest.match_.priority
                + score_skill(skill, &prompt_lc, &intent_tags, mode, input_source_kinds);
            (skill.clone(), score)
        })
        .filter(|(_, score)| *score > 0)
        .collect::<Vec<_>>();
    scored.sort_by(|left, right| {
        right
            .1
            .cmp(&left.1)
            .then(left.0.manifest.id.cmp(&right.0.manifest.id))
    });

    if scored.is_empty() {
        return (
            AiExecutionSelectionMode::None,
            Vec::new(),
            Vec::new(),
            vec![AiExecutionPlanReasonItem {
                kind: "none".into(),
                value: "No skill matched the current tool and prompt.".into(),
                score: None,
            }],
        );
    }

    let selected_primary_skills = scored
        .iter()
        .find(|(skill, _)| skill.manifest.kind == Some(AiSkillKind::Domain))
        .cloned()
        .or_else(|| scored.first().cloned())
        .map(|(skill, _)| vec![skill])
        .unwrap_or_default();
    let selected_primary_ids = selected_primary_skills
        .iter()
        .map(|skill| skill.manifest.id.as_str())
        .collect::<HashSet<_>>();
    let selected_auxiliary_skills = scored
        .iter()
        .filter(|(skill, _)| {
            !selected_primary_ids.contains(skill.manifest.id.as_str()) && is_auxiliary_skill(skill)
        })
        .take(2)
        .map(|(skill, _)| skill.clone())
        .collect::<Vec<_>>();

    let mut reason = Vec::new();
    if let Some(primary) = selected_primary_skills.first() {
        if let Some((_, score)) = scored
            .iter()
            .find(|(skill, _)| skill.manifest.id == primary.manifest.id)
        {
            reason.push(AiExecutionPlanReasonItem {
                kind: "auto-primary".into(),
                value: primary.manifest.title.clone(),
                score: Some(*score),
            });
        }
    }
    for auxiliary in &selected_auxiliary_skills {
        if let Some((_, score)) = scored
            .iter()
            .find(|(skill, _)| skill.manifest.id == auxiliary.manifest.id)
        {
            reason.push(AiExecutionPlanReasonItem {
                kind: "auto-auxiliary".into(),
                value: auxiliary.manifest.title.clone(),
                score: Some(*score),
            });
        }
    }

    (
        AiExecutionSelectionMode::Auto,
        selected_primary_skills,
        selected_auxiliary_skills,
        reason,
    )
}

fn normalize_ids(value: Option<&[String]>) -> Vec<String> {
    let mut seen = HashSet::new();
    value
        .unwrap_or(&[])
        .iter()
        .map(|entry| entry.trim().to_string())
        .filter(|entry| !entry.is_empty())
        .filter(|entry| seen.insert(entry.clone()))
        .collect::<Vec<_>>()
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
        if intent_tags
            .iter()
            .any(|tag| intent.eq_ignore_ascii_case(tag))
        {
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
    if [
        "workflow", "approval", "process", "swimlane", "gateway", "event", "task",
    ]
    .iter()
    .any(|keyword| prompt_lc.contains(keyword))
    {
        intents.push("process");
        intents.push("workflow");
    }

    if [
        "architecture",
        "deployment",
        "topology",
        "system",
        "cloud",
        "cluster",
    ]
    .iter()
    .any(|keyword| prompt_lc.contains(keyword))
    {
        intents.push("architecture");
        intents.push("cloud");
        intents.push("topology");
    }

    if [
        "sequence diagram",
        "sequencediagram",
        "lifeline",
        "participant",
        "request/response",
        "request-response",
        "interaction diagram",
        "call flow",
        "时序图",
        "序列图",
        "交互时序",
        "调用时序",
        "请求响应",
        "回调时序",
    ]
    .iter()
    .any(|keyword| prompt_lc.contains(keyword))
    {
        intents.push("sequence");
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
    let library_ids = libraries
        .iter()
        .map(|library| library.id.as_str())
        .collect::<HashSet<_>>();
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

#[cfg(test)]
mod tests {
    use super::{infer_intents, select_skills_for_prompt};
    use crate::ai::capability::{
        AiExecutionSelectionMode, AiSkillDescriptor, AiSkillKind, AiSkillSource, AiTool,
        SkillManifest, SkillMatchRule, SkillOutputPolicy, SkillPromptFragments,
    };
    use std::collections::HashSet;

    fn create_skill_descriptor(
        id: &str,
        title: &str,
        kind: Option<AiSkillKind>,
        keywords: &[&str],
        priority: i32,
    ) -> AiSkillDescriptor {
        AiSkillDescriptor {
            manifest: SkillManifest {
                schema_version: 1,
                id: id.into(),
                tool: AiTool::Drawio,
                title: title.into(),
                version: "1.0.0".into(),
                description: title.into(),
                enabled: true,
                match_: SkillMatchRule {
                    keywords: keywords.iter().map(|entry| (*entry).to_string()).collect(),
                    intents: Vec::new(),
                    mode: vec!["new".into(), "modify".into()],
                    input_sources: Vec::new(),
                    priority,
                },
                kind,
                prompt_fragments: SkillPromptFragments::default(),
                library_refs: vec!["flowchart".into()],
                protocol_rules: Vec::new(),
                output_policy: SkillOutputPolicy {
                    prefer_visible_labels: true,
                    fallback_to_standard_shapes: true,
                },
                examples: Vec::new(),
            },
            source: AiSkillSource::Builtin,
            read_only: true,
        }
    }

    #[test]
    fn infer_intents_detects_sequence_prompts_in_english() {
        let intents = infer_intents("draw a payment sequence diagram with request/response steps");

        assert!(intents.contains(&"sequence"));
    }

    #[test]
    fn infer_intents_detects_sequence_prompts_in_chinese() {
        let intents = infer_intents("帮我生成支付回调时序图，展示请求响应顺序");

        assert!(intents.contains(&"sequence"));
    }

    #[test]
    fn infer_intents_does_not_mark_architecture_as_sequence() {
        let intents = infer_intents("draw a payment system architecture with cloud deployment");

        assert!(!intents.contains(&"sequence"));
        assert!(intents.contains(&"architecture"));
    }

    #[test]
    fn auto_selection_prefers_domain_primary_and_layout_auxiliary() {
        let skills = vec![
            create_skill_descriptor(
                "sequence-layout",
                "Sequence Layout",
                Some(AiSkillKind::Layout),
                &["sequence layout", "timeline"],
                70,
            ),
            create_skill_descriptor(
                "aws-architecture",
                "AWS Architecture",
                Some(AiSkillKind::Domain),
                &["aws", "lambda", "architecture"],
                90,
            ),
            create_skill_descriptor(
                "label-clarity",
                "Label Clarity",
                Some(AiSkillKind::Notation),
                &["clear labels", "readable"],
                45,
            ),
        ];

        let (selection_mode, primary, auxiliary, reason) = select_skills_for_prompt(
            &skills,
            "Draw an AWS lambda architecture and keep labels readable with a timeline layout",
            "new",
            &HashSet::new(),
            &Vec::new(),
        );

        assert_eq!(selection_mode, AiExecutionSelectionMode::Auto);
        assert_eq!(
            primary.iter().map(|skill| skill.manifest.id.as_str()).collect::<Vec<_>>(),
            vec!["aws-architecture"]
        );
        assert_eq!(
            auxiliary
                .iter()
                .map(|skill| skill.manifest.id.as_str())
                .collect::<Vec<_>>(),
            vec!["sequence-layout", "label-clarity"]
        );
        assert!(reason.iter().any(|entry| entry.kind == "auto-primary"));
        assert!(reason.iter().any(|entry| entry.kind == "auto-auxiliary"));
    }

    #[test]
    fn manual_selection_keeps_first_skill_primary_and_limits_auxiliary_to_two() {
        let skills = vec![
            create_skill_descriptor(
                "aws-architecture",
                "AWS Architecture",
                Some(AiSkillKind::Domain),
                &["aws"],
                90,
            ),
            create_skill_descriptor(
                "compact-layout",
                "Compact Layout",
                Some(AiSkillKind::Layout),
                &["compact"],
                40,
            ),
            create_skill_descriptor(
                "label-clarity",
                "Label Clarity",
                Some(AiSkillKind::Notation),
                &["readable"],
                30,
            ),
            create_skill_descriptor(
                "minimal-style",
                "Minimal Style",
                Some(AiSkillKind::Notation),
                &["minimal"],
                30,
            ),
        ];
        let manual_skill_ids = vec![
            "aws-architecture".to_string(),
            "compact-layout".to_string(),
            "label-clarity".to_string(),
            "minimal-style".to_string(),
        ];

        let (selection_mode, primary, auxiliary, reason) = select_skills_for_prompt(
            &skills,
            "Draw something",
            "new",
            &HashSet::new(),
            &manual_skill_ids,
        );

        assert_eq!(selection_mode, AiExecutionSelectionMode::Manual);
        assert_eq!(
            primary.iter().map(|skill| skill.manifest.id.as_str()).collect::<Vec<_>>(),
            vec!["aws-architecture"]
        );
        assert_eq!(auxiliary.len(), 2);
        assert!(reason.iter().any(|entry| entry.kind == "manual-primary"));
        assert_eq!(
            reason
                .iter()
                .filter(|entry| entry.kind == "manual-auxiliary")
                .count(),
            2
        );
    }
}
