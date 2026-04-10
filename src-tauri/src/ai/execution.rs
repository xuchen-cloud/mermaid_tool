use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;
use sha2::{Digest, Sha256};
use tauri::AppHandle;

use super::capability::{
    AiAction, AiExecutionSelectionMode, AiExecutionStage, AiTool, CapabilityPlanReasonItem,
    CapabilityPlanSnapshot, ResolveCapabilityPlanOptions, ResolveCapabilityPlanResult,
    ShapeLibraryPack, SkillPackageDescriptor, SkillPackageKind,
};
use super::shape_library::hydrated_builtin_shape_library_packs;
use super::skills::{activate_skill_packages, list_skill_packages};

#[derive(Default)]
pub(crate) struct CapabilityPlanState {
    next_id: AtomicU64,
    entries: Mutex<HashMap<String, CapabilityPlanSnapshot>>,
}

pub fn resolve_capability_plan(
    app: &AppHandle,
    state: &CapabilityPlanState,
    options: ResolveCapabilityPlanOptions,
) -> Result<ResolveCapabilityPlanResult, String> {
    let discovered_packages = list_skill_packages(
        app,
        Some(&options.tool),
        options.workspace_root.as_deref(),
    )?
        .into_iter()
        .filter(|descriptor| descriptor.enabled && descriptor.shadowed_by.is_none())
        .filter(|descriptor| descriptor.load_error.is_none())
        .filter(|descriptor| match descriptor.source {
            super::capability::SkillPackageSource::Project => descriptor.trusted && !descriptor.trust_required,
            super::capability::SkillPackageSource::Local | super::capability::SkillPackageSource::Builtin => true,
        })
        .collect::<Vec<_>>();
    let libraries = hydrated_builtin_shape_library_packs(Some(&options.tool))?;

    let prompt = options.prompt.trim().to_string();
    let input_source_kinds = infer_input_source_kinds(options.input_source_ids.as_deref());
    let action = resolve_execution_action(
        options.action.clone(),
        options.execution_stage.clone(),
        options.mode.as_str(),
    );
    let stage = options
        .execution_stage
        .or_else(|| {
            if action == AiAction::Repair {
                Some(AiExecutionStage::Repair)
            } else {
                None
            }
        })
        .unwrap_or(AiExecutionStage::Generate);
    let legacy_mode = legacy_mode_for_action(&action, options.mode.as_str());
    let manual_package_ids = normalize_ids(options.manual_package_ids.as_deref());
    let (
        selection_mode,
        selected_primary_candidates,
        selected_auxiliary_candidates,
        reason,
    ) = select_packages_for_prompt(
        &discovered_packages,
        &prompt,
        legacy_mode.as_str(),
        &input_source_kinds,
        &manual_package_ids,
    );

    let selected_primary_package_ids = selected_primary_candidates
        .iter()
        .map(|package| package.id.clone())
        .collect::<Vec<_>>();
    let selected_auxiliary_package_ids = selected_auxiliary_candidates
        .iter()
        .map(|package| package.id.clone())
        .collect::<Vec<_>>();
    let mut selected_package_ids = selected_primary_package_ids.clone();
    selected_package_ids.extend(selected_auxiliary_package_ids.clone());

    if !manual_package_ids.is_empty() {
        let invalid_manual_selection = list_skill_packages(
            app,
            Some(&options.tool),
            options.workspace_root.as_deref(),
        )?
        .into_iter()
        .find(|descriptor| {
            manual_package_ids.iter().any(|requested| requested == &descriptor.id)
                && (descriptor.load_error.is_some() || descriptor.trust_required)
        });
        if let Some(invalid) = invalid_manual_selection {
            return Err(invalid.load_error.unwrap_or_else(|| {
                format!(
                    "Trust the current workspace before using project skill \"{}\".",
                    invalid.id
                )
            }));
        }
    }

    let activated_packages = activate_skill_packages(
        app,
        &options.tool,
        &selected_package_ids,
        options.workspace_root.as_deref(),
    )?
        .into_iter()
        .filter(|descriptor| descriptor.enabled)
        .collect::<Vec<_>>();
    let selected_primary_packages =
        order_packages_by_id(&activated_packages, &selected_primary_package_ids);
    let selected_auxiliary_packages =
        order_packages_by_id(&activated_packages, &selected_auxiliary_package_ids);
    let selected_packages = order_packages_by_id(&activated_packages, &selected_package_ids);

    let selected_library_ids =
        resolve_library_ids(&options.tool, &prompt, &selected_packages, &libraries);
    let selected_libraries = libraries
        .iter()
        .filter(|library| selected_library_ids.iter().any(|id| id == &library.id))
        .cloned()
        .collect::<Vec<_>>();

    let snapshot = build_capability_plan_snapshot(
        state,
        &options.tool,
        &action,
        stage,
        selection_mode,
        &selected_package_ids,
        &selected_primary_package_ids,
        &selected_auxiliary_package_ids,
        &selected_library_ids,
        &reason,
    )?;

    Ok(ResolveCapabilityPlanResult {
        snapshot,
        selected_primary_packages,
        selected_auxiliary_packages,
        selected_packages,
        selected_libraries,
    })
}

pub fn find_capability_plan(
    state: &CapabilityPlanState,
    capability_plan_id: &str,
    snapshot_hash: &str,
) -> Result<Option<CapabilityPlanSnapshot>, String> {
    let entries = state
        .entries
        .lock()
        .map_err(|_| "Capability plan cache lock failed.".to_string())?;
    let Some(snapshot) = entries.get(capability_plan_id) else {
        return Ok(None);
    };
    if snapshot.snapshot_hash != snapshot_hash {
        return Err("Capability plan snapshot hash is stale.".into());
    }
    Ok(Some(snapshot.clone()))
}

fn build_capability_plan_snapshot(
    state: &CapabilityPlanState,
    tool: &AiTool,
    action: &AiAction,
    stage: AiExecutionStage,
    selection_mode: AiExecutionSelectionMode,
    selected_package_ids: &[String],
    selected_primary_package_ids: &[String],
    selected_auxiliary_package_ids: &[String],
    selected_library_ids: &[String],
    reason: &[CapabilityPlanReasonItem],
) -> Result<CapabilityPlanSnapshot, String> {
    let capability_plan_id = format!(
        "capability-plan-{}",
        state.next_id.fetch_add(1, Ordering::Relaxed) + 1
    );
    let created_at = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|error| format!("Failed to resolve current time: {error}"))?
        .as_secs() as i64;

    let snapshot_hash = build_snapshot_hash(
        tool,
        action,
        &stage,
        &selection_mode,
        selected_package_ids,
        selected_primary_package_ids,
        selected_auxiliary_package_ids,
        selected_library_ids,
        reason,
        created_at,
    );

    let snapshot = CapabilityPlanSnapshot {
        capability_plan_id: capability_plan_id.clone(),
        snapshot_hash,
        tool: tool.clone(),
        action: action.clone(),
        stage,
        selection_mode,
        selected_package_ids: selected_package_ids.to_vec(),
        selected_primary_package_ids: selected_primary_package_ids.to_vec(),
        selected_auxiliary_package_ids: selected_auxiliary_package_ids.to_vec(),
        selected_library_ids: selected_library_ids.to_vec(),
        reason: reason.to_vec(),
        compiled_protocol_profile: if *tool == AiTool::Drawio {
            "drawio-v1-guardrails".into()
        } else {
            format!("{}-compat-v1", tool.as_str())
        },
        compiled_prompt_profile_version: "skill-package-registry-v1".into(),
        created_at,
    };

    let mut entries = state
        .entries
        .lock()
        .map_err(|_| "Capability plan cache lock failed.".to_string())?;
    entries.insert(capability_plan_id, snapshot.clone());
    Ok(snapshot)
}

fn build_snapshot_hash(
    tool: &AiTool,
    action: &AiAction,
    stage: &AiExecutionStage,
    selection_mode: &AiExecutionSelectionMode,
    selected_package_ids: &[String],
    selected_primary_package_ids: &[String],
    selected_auxiliary_package_ids: &[String],
    selected_library_ids: &[String],
    reason: &[CapabilityPlanReasonItem],
    created_at: i64,
) -> String {
    #[derive(Serialize)]
    #[serde(rename_all = "camelCase")]
    struct SnapshotHashPayload<'a> {
        tool: &'a AiTool,
        action: &'a AiAction,
        stage: &'a AiExecutionStage,
        selection_mode: &'a AiExecutionSelectionMode,
        selected_package_ids: &'a [String],
        selected_primary_package_ids: &'a [String],
        selected_auxiliary_package_ids: &'a [String],
        selected_library_ids: &'a [String],
        reason: &'a [CapabilityPlanReasonItem],
        created_at: i64,
    }

    let payload = SnapshotHashPayload {
        tool,
        action,
        stage,
        selection_mode,
        selected_package_ids,
        selected_primary_package_ids,
        selected_auxiliary_package_ids,
        selected_library_ids,
        reason,
        created_at,
    };
    let text = serde_json::to_string(&payload).unwrap_or_default();
    format!("{:x}", Sha256::digest(text.as_bytes()))
}

fn resolve_execution_action(
    explicit_action: Option<AiAction>,
    explicit_stage: Option<AiExecutionStage>,
    legacy_mode: &str,
) -> AiAction {
    if matches!(explicit_stage, Some(AiExecutionStage::Repair))
        || matches!(explicit_action, Some(AiAction::Repair))
    {
        return AiAction::Repair;
    }

    if let Some(action) = explicit_action {
        return action;
    }

    if legacy_mode.eq_ignore_ascii_case("modify") {
        AiAction::Update
    } else {
        AiAction::Create
    }
}

fn legacy_mode_for_action(action: &AiAction, legacy_mode: &str) -> String {
    match action {
        AiAction::Create => "new".to_string(),
        AiAction::Update | AiAction::Repair => "modify".to_string(),
        AiAction::Assist => {
            if legacy_mode.eq_ignore_ascii_case("new") {
                "new".to_string()
            } else {
                "modify".to_string()
            }
        }
    }
}

fn is_auxiliary_package(package: &SkillPackageDescriptor) -> bool {
    matches!(
        package.config.kind,
        Some(SkillPackageKind::Layout) | Some(SkillPackageKind::Notation)
    )
}

fn select_packages_for_prompt(
    packages: &[SkillPackageDescriptor],
    prompt: &str,
    mode: &str,
    input_source_kinds: &HashSet<String>,
    manual_package_ids: &[String],
) -> (
    AiExecutionSelectionMode,
    Vec<SkillPackageDescriptor>,
    Vec<SkillPackageDescriptor>,
    Vec<CapabilityPlanReasonItem>,
) {
    if !manual_package_ids.is_empty() {
        let selected = manual_package_ids
            .iter()
            .filter_map(|package_id| {
                packages
                    .iter()
                    .find(|package| package.id == *package_id)
                    .cloned()
            })
            .collect::<Vec<_>>();
        let selected_primary_packages = selected.iter().take(1).cloned().collect::<Vec<_>>();
        let selected_auxiliary_packages = selected
            .iter()
            .skip(1)
            .filter(|package| is_auxiliary_package(package))
            .take(2)
            .cloned()
            .collect::<Vec<_>>();
        let reason = if selected_primary_packages.is_empty() {
            vec![CapabilityPlanReasonItem {
                kind: "manual-miss".into(),
                value: "Manual package selection did not match an enabled skill package.".into(),
                score: None,
            }]
        } else {
            let mut entries = selected_primary_packages
                .iter()
                .map(|package| CapabilityPlanReasonItem {
                    kind: "manual-primary".into(),
                    value: package.name.clone(),
                    score: None,
                })
                .collect::<Vec<_>>();
            entries.extend(selected_auxiliary_packages.iter().map(|package| {
                CapabilityPlanReasonItem {
                    kind: "manual-auxiliary".into(),
                    value: package.name.clone(),
                    score: None,
                }
            }));
            entries
        };
        return (
            AiExecutionSelectionMode::Manual,
            selected_primary_packages,
            selected_auxiliary_packages,
            reason,
        );
    }

    let prompt_lc = prompt.to_ascii_lowercase();
    let intent_tags = infer_intents(&prompt_lc);
    let mut scored = packages
        .iter()
        .map(|package| {
            let score = package.config.triggers.priority
                + score_package(package, &prompt_lc, &intent_tags, mode, input_source_kinds);
            (package.clone(), score)
        })
        .filter(|(_, score)| *score > 0)
        .collect::<Vec<_>>();
    scored.sort_by(|left, right| right.1.cmp(&left.1).then(left.0.id.cmp(&right.0.id)));

    if scored.is_empty() {
        return (
            AiExecutionSelectionMode::None,
            Vec::new(),
            Vec::new(),
            vec![CapabilityPlanReasonItem {
                kind: "none".into(),
                value: "No skill package matched the current tool and prompt.".into(),
                score: None,
            }],
        );
    }

    let selected_primary_packages = scored
        .iter()
        .find(|(package, _)| package.config.kind == Some(SkillPackageKind::Domain))
        .cloned()
        .or_else(|| scored.first().cloned())
        .map(|(package, _)| vec![package])
        .unwrap_or_default();
    let selected_primary_ids = selected_primary_packages
        .iter()
        .map(|package| package.id.as_str())
        .collect::<HashSet<_>>();
    let selected_auxiliary_packages = scored
        .iter()
        .filter(|(package, _)| {
            !selected_primary_ids.contains(package.id.as_str()) && is_auxiliary_package(package)
        })
        .take(2)
        .map(|(package, _)| package.clone())
        .collect::<Vec<_>>();

    let mut reason = Vec::new();
    if let Some(primary) = selected_primary_packages.first() {
        if let Some((_, score)) = scored.iter().find(|(package, _)| package.id == primary.id) {
            reason.push(CapabilityPlanReasonItem {
                kind: "auto-primary".into(),
                value: primary.name.clone(),
                score: Some(*score),
            });
        }
    }
    for auxiliary in &selected_auxiliary_packages {
        if let Some((_, score)) = scored.iter().find(|(package, _)| package.id == auxiliary.id) {
            reason.push(CapabilityPlanReasonItem {
                kind: "auto-auxiliary".into(),
                value: auxiliary.name.clone(),
                score: Some(*score),
            });
        }
    }

    (
        AiExecutionSelectionMode::Auto,
        selected_primary_packages,
        selected_auxiliary_packages,
        reason,
    )
}

fn order_packages_by_id(
    packages: &[SkillPackageDescriptor],
    package_ids: &[String],
) -> Vec<SkillPackageDescriptor> {
    let mut by_id = packages
        .iter()
        .cloned()
        .map(|package| (package.id.clone(), package))
        .collect::<HashMap<_, _>>();
    package_ids
        .iter()
        .filter_map(|package_id| by_id.remove(package_id))
        .collect::<Vec<_>>()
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

fn score_package(
    package: &SkillPackageDescriptor,
    prompt_lc: &str,
    intent_tags: &[&str],
    mode: &str,
    input_source_kinds: &HashSet<String>,
) -> i32 {
    let mut score = 0;

    for keyword in &package.config.triggers.keywords {
        if prompt_lc.contains(&keyword.to_ascii_lowercase()) {
            score += 12;
        }
    }

    for intent in &package.config.triggers.intents {
        if intent_tags
            .iter()
            .any(|tag| intent.eq_ignore_ascii_case(tag))
        {
            score += 10;
        }
    }

    if package
        .config
        .triggers
        .mode
        .iter()
        .any(|entry| entry.eq_ignore_ascii_case(mode))
    {
        score += 4;
    }

    if !package.config.triggers.input_sources.is_empty()
        && package
            .config
            .triggers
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
    selected_packages: &[SkillPackageDescriptor],
    libraries: &[ShapeLibraryPack],
) -> Vec<String> {
    let mut selected = selected_packages
        .iter()
        .flat_map(|package| package.config.libraries.clone())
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
    use super::{
        build_capability_plan_snapshot, infer_intents, resolve_execution_action,
        select_packages_for_prompt, CapabilityPlanState,
    };
    use crate::ai::capability::{
        AiAction, AiExecutionSelectionMode, AiExecutionStage, AiTool, SkillGuidance,
        SkillPackageCompatibility, SkillPackageConfig, SkillPackageDescriptor, SkillPackageKind,
        SkillPackageOutput,
        SkillPackageSource, SkillTriggerRule,
    };
    use std::collections::HashSet;

    fn create_skill_descriptor(
        id: &str,
        title: &str,
        kind: Option<SkillPackageKind>,
        keywords: &[&str],
        priority: i32,
    ) -> SkillPackageDescriptor {
        SkillPackageDescriptor {
            package_key: format!("builtin::drawio::{id}"),
            id: id.into(),
            name: title.into(),
            version: "1.0.0".into(),
            description: title.into(),
            license: None,
            enabled: true,
            config: SkillPackageConfig {
                schema_version: 1,
                tool: AiTool::Drawio,
                kind,
                triggers: SkillTriggerRule {
                    keywords: keywords.iter().map(|entry| (*entry).to_string()).collect(),
                    intents: Vec::new(),
                    mode: vec!["new".into(), "modify".into()],
                    input_sources: Vec::new(),
                    priority,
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
            summary: Some(title.into()),
            body: None,
            resource_index: None,
            compatibility: Some(SkillPackageCompatibility {
                supports_discovery_summary: true,
                supports_activation_body: true,
                supported_modes: vec!["new".into(), "modify".into()],
                supported_input_sources: Vec::new(),
            }),
            allowed_tools: vec![AiTool::Drawio],
            source: SkillPackageSource::Builtin,
            read_only: true,
            format: "agent-skill-v1".into(),
            entry_file: "SKILL.md".into(),
            trusted: true,
            trust_required: false,
            shadowed_by: None,
            workspace_root: None,
            load_error: None,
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
                Some(SkillPackageKind::Layout),
                &["sequence layout", "timeline"],
                70,
            ),
            create_skill_descriptor(
                "aws-architecture",
                "AWS Architecture",
                Some(SkillPackageKind::Domain),
                &["aws", "lambda", "architecture"],
                90,
            ),
            create_skill_descriptor(
                "label-clarity",
                "Label Clarity",
                Some(SkillPackageKind::Notation),
                &["clear labels", "readable"],
                45,
            ),
        ];

        let (selection_mode, primary, auxiliary, reason) = select_packages_for_prompt(
            &skills,
            "Draw an AWS lambda architecture and keep labels readable with a timeline layout",
            "new",
            &HashSet::new(),
            &Vec::new(),
        );

        assert_eq!(selection_mode, AiExecutionSelectionMode::Auto);
        assert_eq!(
            primary.iter().map(|skill| skill.id.as_str()).collect::<Vec<_>>(),
            vec!["aws-architecture"]
        );
        assert_eq!(
            auxiliary
                .iter()
                .map(|skill| skill.id.as_str())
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
                Some(SkillPackageKind::Domain),
                &["aws"],
                90,
            ),
            create_skill_descriptor(
                "compact-layout",
                "Compact Layout",
                Some(SkillPackageKind::Layout),
                &["compact"],
                40,
            ),
            create_skill_descriptor(
                "label-clarity",
                "Label Clarity",
                Some(SkillPackageKind::Notation),
                &["readable"],
                30,
            ),
            create_skill_descriptor(
                "minimal-style",
                "Minimal Style",
                Some(SkillPackageKind::Notation),
                &["minimal"],
                30,
            ),
        ];
        let manual_package_ids = vec![
            "aws-architecture".to_string(),
            "compact-layout".to_string(),
            "label-clarity".to_string(),
            "minimal-style".to_string(),
        ];

        let (selection_mode, primary, auxiliary, reason) = select_packages_for_prompt(
            &skills,
            "Draw something",
            "new",
            &HashSet::new(),
            &manual_package_ids,
        );

        assert_eq!(selection_mode, AiExecutionSelectionMode::Manual);
        assert_eq!(
            primary.iter().map(|skill| skill.id.as_str()).collect::<Vec<_>>(),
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

    #[test]
    fn explicit_repair_action_wins_even_without_legacy_modify_mode() {
        let action = resolve_execution_action(Some(AiAction::Repair), None, "new");

        assert_eq!(action, AiAction::Repair);
    }

    #[test]
    fn capability_plan_snapshot_freezes_action() {
        let state = CapabilityPlanState::default();
        let snapshot = build_capability_plan_snapshot(
            &state,
            &AiTool::Drawio,
            &AiAction::Update,
            AiExecutionStage::Generate,
            AiExecutionSelectionMode::Auto,
            &Vec::new(),
            &Vec::new(),
            &Vec::new(),
            &Vec::new(),
            &Vec::new(),
        )
        .unwrap();

        assert_eq!(snapshot.action, AiAction::Update);
    }
}
