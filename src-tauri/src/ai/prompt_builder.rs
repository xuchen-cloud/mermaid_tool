use tauri::AppHandle;

use super::builtins::builtin_shape_library_packs;
use super::capability::{AiExecutionPlanSnapshot, AiExecutionStage, AiTool, ShapeLibraryPack};
use super::skills::list_skill_descriptors;

const DRAWIO_PROTOCOL_RULES: &str = "FlowDesk draw.io protocol rules:\n- Only use registered draw.io library syntax from the selected libraries.\n- Do not guess `shape=` prefixes, `resIcon=`, `prIcon=`, or `image=img/lib/...` paths.\n- Prefer the safest built-in shapes first: rectangle, rounded box, ellipse, rhombus, container, or swimlane.\n- Do not use experimental or nonessential style keys such as `animation`, `glass`, `sketch`, undocumented image settings, or decorative flags unless they are explicitly required and known to work.\n- If exact vendor syntax is uncertain, degrade to a standard rectangle, rounded box, container, or swimlane with a visible label.\n- A label may contain line breaks only when the cell style includes `html=1`. Otherwise keep the label plain text without literal `<br>` tags.\n- Keep the output to one complete mxfile document with visible content.\n- During repair, if the previous draft may have loaded but ended up blank or empty after import/export, simplify styles aggressively before changing layout.";

pub fn compile_system_prompt(
    tool: &AiTool,
    base_system_prompt: String,
    execution_plan: Option<&AiExecutionPlanSnapshot>,
) -> String {
    if *tool == AiTool::Drawio && execution_plan.is_some() {
        format!("{base_system_prompt}\n\n{DRAWIO_PROTOCOL_RULES}")
    } else {
        base_system_prompt
    }
}

pub fn compile_user_prompt(
    app: &AppHandle,
    rendered_user_prompt: String,
    execution_plan: Option<&AiExecutionPlanSnapshot>,
) -> Result<String, String> {
    let Some(execution_plan) = execution_plan else {
        return Ok(rendered_user_prompt);
    };

    if execution_plan.tool != AiTool::Drawio {
        return Ok(rendered_user_prompt);
    }

    let selected_skills = list_skill_descriptors(app, Some(&AiTool::Drawio))?
        .into_iter()
        .filter(|descriptor| {
            execution_plan
                .selected_skill_ids
                .iter()
                .any(|skill_id| skill_id == &descriptor.manifest.id)
        })
        .collect::<Vec<_>>();
    let selected_libraries = builtin_shape_library_packs()?
        .iter()
        .filter(|pack| {
            execution_plan
                .selected_library_ids
                .iter()
                .any(|library_id| library_id == &pack.id)
        })
        .cloned()
        .collect::<Vec<_>>();

    let stage_key = match execution_plan.stage {
        AiExecutionStage::Generate => "generate",
        AiExecutionStage::Repair => "repair",
    };
    let mut sections = vec![rendered_user_prompt];

    sections.push(format!(
        "Execution plan:\n- selection mode: {}\n- selected skills: {}\n- selected libraries: {}\n- protocol profile: {}",
        match execution_plan.selection_mode {
            super::capability::AiExecutionSelectionMode::Manual => "manual",
            super::capability::AiExecutionSelectionMode::Auto => "auto",
            super::capability::AiExecutionSelectionMode::None => "none",
        },
        if execution_plan.selected_skill_ids.is_empty() {
            "none".into()
        } else {
            execution_plan.selected_skill_ids.join(", ")
        },
        if execution_plan.selected_library_ids.is_empty() {
            "none".into()
        } else {
            execution_plan.selected_library_ids.join(", ")
        },
        execution_plan.compiled_protocol_profile
    ));

    if !selected_skills.is_empty() {
        let fragments = selected_skills
            .iter()
            .flat_map(|skill| match stage_key {
                "repair" => skill.manifest.prompt_fragments.repair.clone(),
                _ => skill.manifest.prompt_fragments.generate.clone(),
            })
            .collect::<Vec<_>>();
        if !fragments.is_empty() {
            sections.push(format!("Selected skill guidance:\n- {}", fragments.join("\n- ")));
        }

        let protocol_rules = selected_skills
            .iter()
            .flat_map(|skill| skill.manifest.protocol_rules.clone())
            .collect::<Vec<_>>();
        if !protocol_rules.is_empty() {
            sections.push(format!("Skill protocol rules:\n- {}", protocol_rules.join("\n- ")));
        }
    }

    if !selected_libraries.is_empty() {
        let snippets = selected_libraries
            .iter()
            .filter_map(|pack| pack.snippet_templates.get(stage_key).cloned())
            .collect::<Vec<_>>();
        if !snippets.is_empty() {
            sections.push(format!("Selected library guidance:\n- {}", snippets.join("\n- ")));
        }

        let usage_hints = selected_libraries
            .iter()
            .flat_map(|pack| summarize_library_constraints(pack))
            .collect::<Vec<_>>();
        if !usage_hints.is_empty() {
            sections.push(format!("Allowed library syntax summary:\n- {}", usage_hints.join("\n- ")));
        }
    }

    Ok(sections.join("\n\n").trim().to_string())
}

fn summarize_library_constraints(pack: &ShapeLibraryPack) -> Vec<String> {
    let mut lines = Vec::new();
    if !pack.style_prefixes.is_empty() {
        lines.push(format!("{} prefixes: {}", pack.id, pack.style_prefixes.join(", ")));
    }
    if !pack.allowed_shapes.is_empty() {
        lines.push(format!(
            "{} shapes: {}",
            pack.id,
            pack.allowed_shapes.iter().take(10).cloned().collect::<Vec<_>>().join(", ")
        ));
    }
    if !pack.allowed_params.is_empty() {
        for (key, values) in &pack.allowed_params {
            if !values.is_empty() {
                lines.push(format!(
                    "{} {}: {}",
                    pack.id,
                    key,
                    values.iter().take(10).cloned().collect::<Vec<_>>().join(", ")
                ));
            }
        }
    }
    if !pack.degrade_to.is_empty() {
        lines.push(format!("{} fallback: {}", pack.id, pack.degrade_to.join(", ")));
    }
    lines
}
