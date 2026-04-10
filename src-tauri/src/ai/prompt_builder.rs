use tauri::AppHandle;

use super::capability::{
    AiExecutionStage, AiTool, CapabilityPlanSnapshot, ShapeLibraryPack,
    SkillPackageDescriptor,
};
use super::shape_library::{hydrated_builtin_shape_library_packs, summarize_shape_library_matches};
use super::skills::activate_skill_packages;

const DRAWIO_PROTOCOL_RULES: &str = "FlowDesk draw.io protocol rules:\n- Only use registered draw.io library syntax from the selected libraries.\n- Do not guess `shape=` prefixes, `resIcon=`, `prIcon=`, or `image=img/lib/...` paths.\n- Prefer the safest built-in shapes first: rectangle, rounded box, ellipse, rhombus, container, or swimlane.\n- Do not use experimental or nonessential style keys such as `animation`, `glass`, `sketch`, undocumented image settings, or decorative flags unless they are explicitly required and known to work.\n- If exact vendor syntax is uncertain, degrade to a standard rectangle, rounded box, container, or swimlane with a visible label.\n- A label may contain line breaks only when the cell style includes `html=1`. Otherwise keep the label plain text without literal `<br>` tags.\n- Keep the output to one complete mxfile document with visible content.\n- During repair, if the previous draft may have loaded but ended up blank or empty after import/export, simplify styles aggressively before changing layout.";
const SKILL_BODY_EXCERPT_MAX_CHARS: usize = 900;

pub fn compile_system_prompt(
    tool: &AiTool,
    base_system_prompt: String,
    workspace_rules: Option<&str>,
    _capability_plan: Option<&CapabilityPlanSnapshot>,
) -> String {
    let mut sections = vec![base_system_prompt.trim().to_string()];

    if let Some(rules) = workspace_rules.map(str::trim).filter(|value| !value.is_empty()) {
        sections.push(format!("Trusted workspace rules:\n{rules}"));
    }

    if *tool == AiTool::Drawio {
        sections.push(DRAWIO_PROTOCOL_RULES.to_string());
    }

    sections
        .into_iter()
        .filter(|section| !section.trim().is_empty())
        .collect::<Vec<_>>()
        .join("\n\n")
}

pub fn compile_user_prompt(
    app: &AppHandle,
    rendered_user_prompt: String,
    query_text: &str,
    capability_plan: Option<&CapabilityPlanSnapshot>,
    workspace_root: Option<&str>,
) -> Result<String, String> {
    let Some(capability_plan) = capability_plan else {
        return Ok(rendered_user_prompt);
    };

    let selected_packages =
        activate_skill_packages(
            app,
            &capability_plan.tool,
            &capability_plan.selected_package_ids,
            workspace_root,
        )?;
    let selected_libraries = if capability_plan.tool == AiTool::Drawio {
        hydrated_builtin_shape_library_packs(Some(&AiTool::Drawio))?
            .iter()
            .filter(|pack| {
                capability_plan
                    .selected_library_ids
                    .iter()
                    .any(|library_id| library_id == &pack.id)
            })
            .cloned()
            .collect::<Vec<_>>()
    } else {
        Vec::new()
    };

    Ok(compile_user_prompt_with_context(
        rendered_user_prompt,
        query_text,
        capability_plan,
        &selected_packages,
        &selected_libraries,
    ))
}

fn compile_user_prompt_with_context(
    rendered_user_prompt: String,
    query_text: &str,
    capability_plan: &CapabilityPlanSnapshot,
    selected_packages: &[SkillPackageDescriptor],
    selected_libraries: &[ShapeLibraryPack],
) -> String {
    let stage_key = match capability_plan.stage {
        AiExecutionStage::Generate => "generate",
        AiExecutionStage::Repair => "repair",
    };
    let mut sections = vec![rendered_user_prompt];

    let mut capability_plan_lines = vec![
        format!(
            "- selection mode: {}",
            match capability_plan.selection_mode {
                super::capability::AiExecutionSelectionMode::Manual => "manual",
                super::capability::AiExecutionSelectionMode::Auto => "auto",
                super::capability::AiExecutionSelectionMode::None => "none",
            }
        ),
        format!(
            "- selected skill packages: {}",
            if capability_plan.selected_package_ids.is_empty() {
                "none".into()
            } else {
                capability_plan.selected_package_ids.join(", ")
            }
        ),
        format!(
            "- protocol profile: {}",
            capability_plan.compiled_protocol_profile
        ),
        format!(
            "- prompt profile: {}",
            capability_plan.compiled_prompt_profile_version
        ),
    ];
    if capability_plan.tool == AiTool::Drawio {
        capability_plan_lines.push(format!(
            "- selected libraries: {}",
            if capability_plan.selected_library_ids.is_empty() {
                "none".into()
            } else {
                capability_plan.selected_library_ids.join(", ")
            }
        ));
    }
    sections.push(format!(
        "Capability plan:\n{}",
        capability_plan_lines.join("\n")
    ));

    if !selected_packages.is_empty() {
        append_skill_package_sections(&mut sections, &selected_packages, stage_key);

        let fragments = selected_packages
            .iter()
            .flat_map(|skill| match stage_key {
                "repair" => skill.config.guidance.repair.clone(),
                _ => skill.config.guidance.generate.clone(),
            })
            .collect::<Vec<_>>();
        if !fragments.is_empty() {
            sections.push(format!(
                "Selected skill package guidance:\n- {}",
                fragments.join("\n- ")
            ));
        }

        let protocol_rules = selected_packages
            .iter()
            .flat_map(|skill| skill.config.rules.clone())
            .collect::<Vec<_>>();
        if !protocol_rules.is_empty() {
            sections.push(format!(
                "Skill package rules:\n- {}",
                protocol_rules.join("\n- ")
            ));
        }

        let examples = selected_packages
            .iter()
            .flat_map(|skill| skill.config.examples.clone())
            .fold(Vec::<String>::new(), |mut acc: Vec<String>, example| {
                if !acc.iter().any(|existing| existing == &example) && acc.len() < 4 {
                    acc.push(example);
                }
                acc
            });
        if !examples.is_empty() {
            sections.push(format!(
                "Selected skill package examples:\n- {}",
                examples.join("\n- ")
            ));
        }
    }

    if capability_plan.tool == AiTool::Drawio && !selected_libraries.is_empty() {
        let snippets = selected_libraries
            .iter()
            .filter_map(|pack| pack.snippet_templates.get(stage_key).cloned())
            .collect::<Vec<_>>();
        if !snippets.is_empty() {
            sections.push(format!(
                "Selected library guidance:\n- {}",
                snippets.join("\n- ")
            ));
        }

        let match_summaries = selected_libraries
            .iter()
            .flat_map(|pack| {
                summarize_shape_library_matches(pack, query_text, 10).unwrap_or_default()
            })
            .collect::<Vec<_>>();
        if !match_summaries.is_empty() {
            sections.push(format!(
                "Matched library tokens:\n- {}",
                match_summaries.join("\n- ")
            ));
        }
    }

    sections.join("\n\n").trim().to_string()
}

fn append_skill_package_sections(
    sections: &mut Vec<String>,
    selected_packages: &[SkillPackageDescriptor],
    stage_key: &str,
) {
    let summaries = selected_packages
        .iter()
        .filter_map(|skill| {
            skill.summary
                .as_ref()
                .map(|summary| format!("{}: {}", skill.name, summary.trim()))
        })
        .collect::<Vec<_>>();
    if !summaries.is_empty() {
        sections.push(format!(
            "Selected skill package summaries:\n- {}",
            summaries.join("\n- ")
        ));
    }

    let body_sections = selected_packages
        .iter()
        .filter_map(|skill| {
            let excerpt = build_skill_body_excerpt(skill.body.as_deref().unwrap_or_default());
            if excerpt.is_empty() {
                return None;
            }

            Some(format!("## {}\n{}", skill.name, excerpt))
        })
        .collect::<Vec<_>>();
    if !body_sections.is_empty() {
        sections.push(format!(
            "Selected SKILL.md workflow excerpts:\n{}",
            body_sections.join("\n\n")
        ));
    }

    let resource_sections = selected_packages
        .iter()
        .filter_map(|skill| {
            let resource_index = skill.resource_index.as_ref()?;
            let mut entries = Vec::new();
            if !resource_index.references.is_empty() {
                entries.push(format!("references={}", resource_index.references.join(", ")));
            }
            if !resource_index.examples.is_empty() {
                entries.push(format!("examples={}", resource_index.examples.join(", ")));
            }
            if !resource_index.assets.is_empty() {
                entries.push(format!("assets={}", resource_index.assets.join(", ")));
            }
            if !resource_index.scripts.is_empty() {
                entries.push(format!("scripts={}", resource_index.scripts.join(", ")));
            }
            if entries.is_empty() {
                return None;
            }

            Some(format!("{} [{}]: {}", skill.name, stage_key, entries.join(" | ")))
        })
        .collect::<Vec<_>>();
    if !resource_sections.is_empty() {
        sections.push(format!(
            "Selected skill package resources:\n- {}",
            resource_sections.join("\n- ")
        ));
    }
}

fn build_skill_body_excerpt(body: &str) -> String {
    let normalized = body.replace("\r\n", "\n").trim().to_string();
    if normalized.is_empty() {
        return String::new();
    }

    let mut excerpt = normalized
        .chars()
        .take(SKILL_BODY_EXCERPT_MAX_CHARS)
        .collect::<String>();
    if normalized.chars().count() > SKILL_BODY_EXCERPT_MAX_CHARS {
        excerpt.push_str("\n...");
    }
    excerpt
}

#[cfg(test)]
mod tests {
    use std::collections::HashMap;

    use super::{
        append_skill_package_sections, build_skill_body_excerpt,
        compile_system_prompt, compile_user_prompt_with_context,
    };
    use crate::ai::capability::{
        AiAction, AiExecutionSelectionMode, AiExecutionStage, AiTool,
        CapabilityPlanSnapshot, ShapeLibraryPack, SkillGuidance, SkillPackageConfig,
        SkillPackageDescriptor, SkillPackageKind, SkillPackageOutput,
        SkillPackageResourceIndex, SkillPackageSource, SkillTriggerRule,
    };

    fn create_skill_descriptor(tool: AiTool) -> SkillPackageDescriptor {
        SkillPackageDescriptor {
            package_key: format!("builtin::{tool:?}::diagram-skill").to_lowercase(),
            id: format!("{tool:?}-diagram-skill").to_lowercase(),
            name: format!("{tool:?} Diagram Skill"),
            version: "1.0.0".into(),
            description: "Diagram helper".into(),
            license: None,
            enabled: true,
            config: SkillPackageConfig {
                schema_version: 1,
                tool: tool.clone(),
                kind: Some(SkillPackageKind::Notation),
                triggers: SkillTriggerRule {
                    keywords: vec!["diagram".into()],
                    intents: vec!["visualize".into()],
                    mode: vec!["new".into(), "modify".into()],
                    input_sources: vec!["text".into()],
                    priority: 90,
                },
                guidance: SkillGuidance {
                    generate: vec!["Keep the hierarchy readable.".into()],
                    repair: vec!["Repair the diagram without dropping unaffected nodes.".into()],
                },
                libraries: vec![],
                rules: vec!["Keep the output concise and valid.".into()],
                output: SkillPackageOutput {
                    prefer_visible_labels: true,
                    fallback_to_standard_shapes: true,
                },
                examples: vec!["Preserve the main structure while improving clarity.".into()],
            },
            summary: Some("Use when the task needs diagram-specific structure.".into()),
            body: Some(
                "## Workflow\nChoose the right diagram type.\nPreserve readable hierarchy and labels."
                    .into(),
            ),
            resource_index: Some(SkillPackageResourceIndex {
                examples: vec!["examples/diagram.md".into()],
                references: vec!["references/guide.md".into()],
                ..SkillPackageResourceIndex::default()
            }),
            compatibility: None,
            allowed_tools: vec![tool],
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

    fn create_capability_plan(tool: AiTool) -> CapabilityPlanSnapshot {
        CapabilityPlanSnapshot {
            capability_plan_id: format!("{tool:?}-plan").to_lowercase(),
            snapshot_hash: "hash-1".into(),
            tool,
            action: AiAction::Create,
            stage: AiExecutionStage::Generate,
            selection_mode: AiExecutionSelectionMode::Auto,
            selected_package_ids: vec!["diagram-skill".into()],
            selected_primary_package_ids: vec!["diagram-skill".into()],
            selected_auxiliary_package_ids: vec![],
            selected_library_ids: vec![],
            reason: vec![],
            compiled_protocol_profile: "profile-v1".into(),
            compiled_prompt_profile_version: "skills-v1".into(),
            created_at: 1,
        }
    }

    fn create_drawio_library() -> ShapeLibraryPack {
        ShapeLibraryPack {
            id: "aws4".into(),
            tool: AiTool::Drawio,
            syntax_kind: "drawio-style".into(),
            vendor_revision: "2026-04".into(),
            source_revision: None,
            extracted_at: None,
            aliases: vec![],
            search_tags: vec![],
            style_prefixes: vec![],
            allowed_shapes: vec![],
            allowed_params: HashMap::new(),
            usage_templates: vec![],
            degrade_to: vec![],
            safe_fallback_hints: vec![],
            snippet_templates: HashMap::from([(
                "generate".into(),
                "Use registered aws4 tokens only.".into(),
            )]),
            asset_refs: vec![],
            coverage_metadata: None,
        }
    }

    #[test]
    fn activation_sections_include_skill_summary_body_and_resources() {
        let skill = create_skill_descriptor(AiTool::Drawio);
        let mut sections = Vec::new();

        append_skill_package_sections(&mut sections, &[skill], "generate");

        let joined = sections.join("\n\n");
        assert!(joined.contains("Selected skill package summaries:"));
        assert!(joined.contains("Use when the task needs diagram-specific structure."));
        assert!(joined.contains("Selected SKILL.md workflow excerpts:"));
        assert!(joined.contains("Preserve readable hierarchy and labels."));
        assert!(joined.contains("Selected skill package resources:"));
        assert!(joined.contains("examples/diagram.md"));
    }

    #[test]
    fn skill_body_excerpt_truncates_large_skill_documents() {
        let body = "a".repeat(1_200);

        let excerpt = build_skill_body_excerpt(&body);

        assert!(excerpt.len() < body.len());
        assert!(excerpt.ends_with("\n..."));
    }

    #[test]
    fn system_prompt_injects_trusted_workspace_rules_before_drawio_protocol_rules() {
        let compiled = compile_system_prompt(
            &AiTool::Drawio,
            "Base system prompt".into(),
            Some("Keep internal names out of exported diagrams."),
            None,
        );

        let workspace_rules_index = compiled
            .find("Trusted workspace rules:")
            .expect("workspace rules should be injected");
        let protocol_rules_index = compiled
            .find("FlowDesk draw.io protocol rules:")
            .expect("draw.io rules should be injected");

        assert!(compiled.starts_with("Base system prompt"));
        assert!(compiled.contains("Keep internal names out of exported diagrams."));
        assert!(workspace_rules_index < protocol_rules_index);
    }

    #[test]
    fn mermaid_prompt_context_includes_capability_plan_and_skill_resources() {
        let plan = create_capability_plan(AiTool::Mermaid);
        let skill = create_skill_descriptor(AiTool::Mermaid);

        let compiled = compile_user_prompt_with_context(
            "Base prompt".into(),
            "diagram request",
            &plan,
            &[skill],
            &[],
        );

        assert!(compiled.contains("Capability plan:"));
        assert!(compiled.contains("selected skill packages: diagram-skill"));
        assert!(compiled.contains("protocol profile: profile-v1"));
        assert!(compiled.contains("prompt profile: skills-v1"));
        assert!(compiled.contains("Selected skill package summaries:"));
        assert!(compiled.contains("Selected SKILL.md workflow excerpts:"));
        assert!(compiled.contains("Selected skill package resources:"));
        assert!(!compiled.contains("Selected library guidance:"));
    }

    #[test]
    fn drawio_prompt_context_keeps_library_guidance_tool_specific() {
        let mut plan = create_capability_plan(AiTool::Drawio);
        plan.selected_library_ids = vec!["aws4".into()];
        let skill = create_skill_descriptor(AiTool::Drawio);
        let library = create_drawio_library();

        let compiled = compile_user_prompt_with_context(
            "Base prompt".into(),
            "aws architecture",
            &plan,
            &[skill],
            &[library],
        );

        assert!(compiled.contains("selected libraries: aws4"));
        assert!(compiled.contains("Selected library guidance:"));
    }
}
