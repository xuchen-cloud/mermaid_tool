use std::io::Cursor;

use serde::Deserialize;
use serde_json::{json, Map, Value};
use xmltree::{Element, EmitterConfig, XMLNode};

use super::capability::{AiExecutionPlanSnapshot, AiToolInvocation, GetAiShapeLibraryDetailPayload};
use super::shape_library::get_shape_library_detail;

#[derive(Debug)]
pub(crate) struct DrawioToolRuntimeOptions<'a> {
    pub raw_response: &'a str,
    pub current_xml: Option<&'a str>,
    pub execution_plan: Option<&'a AiExecutionPlanSnapshot>,
    pub query: &'a str,
}

#[derive(Debug, Clone)]
pub(crate) struct DrawioToolRuntimeResult {
    pub drawio_xml: String,
    pub tool_invocations: Vec<AiToolInvocation>,
    pub used_tool_protocol: bool,
}

#[derive(Debug, Clone)]
struct DrawioToolCall {
    tool: String,
    reason: Option<String>,
    arguments: Value,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DrawioCellEdit {
    op: String,
    #[serde(default)]
    target_id: Option<String>,
    #[serde(default)]
    id: Option<String>,
    #[serde(default)]
    cell_xml: Option<String>,
}

pub(crate) fn build_preflight_lookup_invocations(
    execution_plan: Option<&AiExecutionPlanSnapshot>,
    query: &str,
) -> Vec<AiToolInvocation> {
    let Some(plan) = execution_plan else {
        return Vec::new();
    };
    let normalized_query = query.trim();

    plan.selected_library_ids
        .iter()
        .map(|pack_id| build_lookup_invocation(pack_id, normalized_query, "Execution-plan preflight"))
        .collect::<Vec<_>>()
}

pub(crate) fn resolve_drawio_tool_runtime(
    options: DrawioToolRuntimeOptions<'_>,
) -> Result<DrawioToolRuntimeResult, String> {
    let raw_response = options.raw_response.trim();
    let fallback_xml = sanitize_ai_drawio_response_text(raw_response);
    let Some(tool_calls) = parse_tool_calls(raw_response) else {
        return Ok(DrawioToolRuntimeResult {
            drawio_xml: fallback_xml,
            tool_invocations: Vec::new(),
            used_tool_protocol: false,
        });
    };

    let mut working_xml = options.current_xml.unwrap_or("").trim().to_string();
    let mut tool_invocations = Vec::new();
    let mut mutated_xml = false;

    for call in tool_calls {
        match execute_tool_call(
            &call,
            &mut working_xml,
            options.execution_plan,
            options.query,
        ) {
            Ok((invocation, did_mutate_xml)) => {
                mutated_xml = mutated_xml || did_mutate_xml;
                tool_invocations.push(invocation);
            }
            Err(error) => {
                tool_invocations.push(AiToolInvocation {
                    tool: call.tool.clone(),
                    status: "failed".into(),
                    reason: call.reason.clone(),
                    arguments: Some(summarize_tool_arguments(&call)),
                    result: None,
                    error: Some(error.clone()),
                });
                if looks_like_complete_drawio_document(&fallback_xml) {
                    return Ok(DrawioToolRuntimeResult {
                        drawio_xml: fallback_xml,
                        tool_invocations,
                        used_tool_protocol: false,
                    });
                }
                return Err(error);
            }
        }
    }

    let resolved_xml = sanitize_ai_drawio_response_text(&working_xml);
    if mutated_xml && !resolved_xml.trim().is_empty() {
        return Ok(DrawioToolRuntimeResult {
            drawio_xml: resolved_xml,
            tool_invocations,
            used_tool_protocol: true,
        });
    }

    if !fallback_xml.trim().is_empty() {
        return Ok(DrawioToolRuntimeResult {
            drawio_xml: fallback_xml,
            tool_invocations,
            used_tool_protocol: false,
        });
    }

    if !resolved_xml.trim().is_empty() {
        return Ok(DrawioToolRuntimeResult {
            drawio_xml: resolved_xml,
            tool_invocations,
            used_tool_protocol: true,
        });
    }

    Err("Draw.io tool runtime did not produce any XML output.".into())
}

fn parse_tool_calls(raw_response: &str) -> Option<Vec<DrawioToolCall>> {
    let json_candidate = extract_json_candidate(raw_response)?;
    let value = serde_json::from_str::<Value>(&json_candidate).ok()?;

    if let Some(items) = value
        .get("toolCalls")
        .or_else(|| value.get("calls"))
        .and_then(Value::as_array)
    {
        let calls = items
            .iter()
            .filter_map(drawio_tool_call_from_value)
            .collect::<Vec<_>>();
        if !calls.is_empty() {
            return Some(calls);
        }
    }

    drawio_tool_call_from_value(&value).map(|call| vec![call])
}

fn drawio_tool_call_from_value(value: &Value) -> Option<DrawioToolCall> {
    let object = value.as_object()?;
    let tool = object
        .get("tool")
        .or_else(|| object.get("toolName"))
        .or_else(|| object.get("name"))
        .and_then(Value::as_str)?
        .trim()
        .to_string();
    if tool.is_empty() {
        return None;
    }

    let arguments = object
        .get("arguments")
        .cloned()
        .unwrap_or_else(|| {
            let mut map = Map::new();
            for (key, value) in object {
                if matches!(
                    key.as_str(),
                    "tool" | "toolName" | "name" | "reason" | "calls" | "toolCalls"
                ) {
                    continue;
                }
                map.insert(key.clone(), value.clone());
            }
            Value::Object(map)
        });

    Some(DrawioToolCall {
        tool,
        reason: object
            .get("reason")
            .and_then(Value::as_str)
            .map(|value| value.trim().to_string())
            .filter(|value| !value.is_empty()),
        arguments,
    })
}

fn extract_json_candidate(raw_response: &str) -> Option<String> {
    let trimmed = raw_response.trim();
    if trimmed.is_empty() {
        return None;
    }

    if trimmed.starts_with("```") {
        let fenced = trimmed.split("```").collect::<Vec<_>>();
        if fenced.len() >= 3 {
            let candidate = fenced[1]
                .lines()
                .skip_while(|line| {
                    let line = line.trim();
                    line.eq_ignore_ascii_case("json") || line.eq_ignore_ascii_case("javascript")
                })
                .collect::<Vec<_>>()
                .join("\n")
                .trim()
                .to_string();
            if !candidate.is_empty() {
                return Some(candidate);
            }
        }
    }

    if trimmed.starts_with('{') || trimmed.starts_with('[') {
        return Some(trimmed.to_string());
    }

    let start = trimmed.find('{')?;
    let end = trimmed.rfind('}')?;
    if end <= start {
        return None;
    }
    Some(trimmed[start..=end].to_string())
}

fn execute_tool_call(
    call: &DrawioToolCall,
    working_xml: &mut String,
    execution_plan: Option<&AiExecutionPlanSnapshot>,
    query: &str,
) -> Result<(AiToolInvocation, bool), String> {
    match normalize_tool_name(&call.tool).as_str() {
        "lookup_shape_library" => execute_lookup_shape_library(call, execution_plan, query),
        "replace_diagram_xml" => execute_replace_diagram_xml(call, working_xml),
        "edit_diagram_cells" => execute_edit_diagram_cells(call, working_xml),
        "append_diagram_fragment" => execute_append_diagram_fragment(call, working_xml),
        _ => Err(format!("Unsupported draw.io tool \"{}\".", call.tool)),
    }
}

fn execute_lookup_shape_library(
    call: &DrawioToolCall,
    execution_plan: Option<&AiExecutionPlanSnapshot>,
    query: &str,
) -> Result<(AiToolInvocation, bool), String> {
    let pack_ids = resolve_lookup_pack_ids(&call.arguments, execution_plan);
    if pack_ids.is_empty() {
        return Err("lookup_shape_library requires at least one registered pack.".into());
    }
    let query = call
        .arguments
        .get("query")
        .and_then(Value::as_str)
        .unwrap_or(query)
        .trim()
        .to_string();
    let limit = call
        .arguments
        .get("limit")
        .and_then(Value::as_u64)
        .unwrap_or(6)
        .clamp(1, 12) as usize;

    let packs = pack_ids
        .iter()
        .map(|pack_id| {
            let detail = get_shape_library_detail(&GetAiShapeLibraryDetailPayload {
                pack_id: pack_id.clone(),
                query: Some(query.clone()),
                limit: Some(limit),
            })?;
            Ok(json!({
                "packId": pack_id,
                "matchCount": detail.matches.len(),
                "matches": detail.matches.iter().map(|item| {
                    json!({
                        "kind": item.kind,
                        "key": item.key,
                        "value": item.value
                    })
                }).collect::<Vec<_>>(),
                "usageTemplates": detail.usage_templates
            }))
        })
        .collect::<Result<Vec<_>, String>>()?;

    Ok((
        AiToolInvocation {
            tool: "lookup_shape_library".into(),
            status: "completed".into(),
            reason: call.reason.clone(),
            arguments: Some(json!({
                "packIds": pack_ids,
                "query": query,
                "limit": limit
            })),
            result: Some(json!({
                "packs": packs
            })),
            error: None,
        },
        false,
    ))
}

fn execute_replace_diagram_xml(
    call: &DrawioToolCall,
    working_xml: &mut String,
) -> Result<(AiToolInvocation, bool), String> {
    let xml = resolve_xml_argument(&call.arguments, &["xml", "drawioXml", "diagramXml"])
        .ok_or_else(|| "replace_diagram_xml requires an xml argument.".to_string())?;
    let next_xml = sanitize_ai_drawio_response_text(&xml);
    if !looks_like_complete_drawio_document(&next_xml) {
        return Err("replace_diagram_xml requires a complete mxfile document.".into());
    }

    *working_xml = next_xml.clone();
    Ok((
        AiToolInvocation {
            tool: "replace_diagram_xml".into(),
            status: "completed".into(),
            reason: call.reason.clone(),
            arguments: Some(json!({
                "xmlChars": xml.chars().count(),
                "completeDocument": looks_like_complete_drawio_document(&xml)
            })),
            result: Some(json!({
                "drawioChars": next_xml.chars().count(),
                "completeDocument": true
            })),
            error: None,
        },
        true,
    ))
}

fn execute_edit_diagram_cells(
    call: &DrawioToolCall,
    working_xml: &mut String,
) -> Result<(AiToolInvocation, bool), String> {
    if working_xml.trim().is_empty() {
        return Err("edit_diagram_cells requires current draw.io XML as context.".into());
    }

    let edits = resolve_edits_argument(&call.arguments)?;
    if edits.is_empty() {
        return Err("edit_diagram_cells requires at least one edit operation.".into());
    }

    let mut document = parse_drawio_document(working_xml)?;
    let root = find_root_element_mut(&mut document)?;
    let mut touched_ids = Vec::new();

    for edit in &edits {
        let op = edit.op.trim().to_ascii_lowercase();
        match op.as_str() {
            "add" => {
                let cell_xml = edit
                    .cell_xml
                    .as_deref()
                    .ok_or_else(|| "Add edit requires cellXml.".to_string())?;
                let mut cell = parse_element(cell_xml)?;
                let target_id = resolve_edit_target_id(edit, &cell)?;
                if cell.attributes.get("id").is_none() {
                    cell.attributes.insert("id".into(), target_id.clone());
                }
                if cell_id_exists(root, &target_id) {
                    return Err(format!("Cannot add duplicate mxCell id \"{target_id}\"."));
                }
                root.children.push(XMLNode::Element(cell));
                touched_ids.push(target_id);
            }
            "update" => {
                let cell_xml = edit
                    .cell_xml
                    .as_deref()
                    .ok_or_else(|| "Update edit requires cellXml.".to_string())?;
                let mut cell = parse_element(cell_xml)?;
                let target_id = resolve_edit_target_id(edit, &cell)?;
                if cell.attributes.get("id").is_none() {
                    cell.attributes.insert("id".into(), target_id.clone());
                }
                replace_cell_by_id(root, &target_id, cell)?;
                touched_ids.push(target_id);
            }
            "delete" => {
                let target_id = resolve_edit_target_id(edit, &Element::new("mxCell"))?;
                delete_cell_by_id(root, &target_id)?;
                touched_ids.push(target_id);
            }
            _ => {
                return Err(format!("Unsupported edit operation \"{}\".", edit.op));
            }
        }
    }

    *working_xml = serialize_document(&document)?;
    Ok((
        AiToolInvocation {
            tool: "edit_diagram_cells".into(),
            status: "completed".into(),
            reason: call.reason.clone(),
            arguments: Some(json!({
                "editCount": edits.len(),
                "ops": edits.iter().map(|edit| edit.op.clone()).collect::<Vec<_>>(),
                "targetIds": touched_ids
            })),
            result: Some(json!({
                "drawioChars": working_xml.chars().count(),
                "completeDocument": looks_like_complete_drawio_document(working_xml)
            })),
            error: None,
        },
        true,
    ))
}

fn execute_append_diagram_fragment(
    call: &DrawioToolCall,
    working_xml: &mut String,
) -> Result<(AiToolInvocation, bool), String> {
    if working_xml.trim().is_empty() {
        return Err("append_diagram_fragment requires current draw.io XML as context.".into());
    }

    let fragment = resolve_xml_argument(&call.arguments, &["fragment", "fragmentXml", "xmlFragment"])
        .ok_or_else(|| "append_diagram_fragment requires a fragment argument.".to_string())?;
    let wrapper = parse_element(&format!("<fragment>{fragment}</fragment>"))?;
    let mut appended_ids = Vec::new();
    let mut document = parse_drawio_document(working_xml)?;
    let root = find_root_element_mut(&mut document)?;

    for child in wrapper.children {
        let XMLNode::Element(element) = child else {
            continue;
        };
        let target_id = element
            .attributes
            .get("id")
            .cloned()
            .ok_or_else(|| "append_diagram_fragment requires mxCell elements with ids.".to_string())?;
        if cell_id_exists(root, &target_id) {
            return Err(format!(
                "append_diagram_fragment would duplicate mxCell id \"{target_id}\"."
            ));
        }
        root.children.push(XMLNode::Element(element));
        appended_ids.push(target_id);
    }

    *working_xml = serialize_document(&document)?;
    Ok((
        AiToolInvocation {
            tool: "append_diagram_fragment".into(),
            status: "completed".into(),
            reason: call.reason.clone(),
            arguments: Some(json!({
                "fragmentChars": fragment.chars().count()
            })),
            result: Some(json!({
                "appendedIds": appended_ids,
                "drawioChars": working_xml.chars().count(),
                "completeDocument": looks_like_complete_drawio_document(working_xml)
            })),
            error: None,
        },
        true,
    ))
}

fn resolve_lookup_pack_ids(
    arguments: &Value,
    execution_plan: Option<&AiExecutionPlanSnapshot>,
) -> Vec<String> {
    let mut pack_ids = arguments
        .get("packIds")
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter_map(Value::as_str)
                .map(|item| item.trim().to_string())
                .filter(|item| !item.is_empty())
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();

    if pack_ids.is_empty() {
        if let Some(pack_id) = arguments.get("packId").and_then(Value::as_str) {
            let pack_id = pack_id.trim();
            if !pack_id.is_empty() {
                pack_ids.push(pack_id.to_string());
            }
        }
    }

    if pack_ids.is_empty() {
        pack_ids.extend(
            execution_plan
                .map(|plan| plan.selected_library_ids.clone())
                .unwrap_or_default(),
        );
    }

    pack_ids.sort();
    pack_ids.dedup();
    pack_ids
}

fn build_lookup_invocation(pack_id: &str, query: &str, reason: &str) -> AiToolInvocation {
    match get_shape_library_detail(&GetAiShapeLibraryDetailPayload {
        pack_id: pack_id.to_string(),
        query: Some(query.to_string()),
        limit: Some(6),
    }) {
        Ok(detail) => AiToolInvocation {
            tool: "lookup_shape_library".into(),
            status: "completed".into(),
            reason: Some(reason.into()),
            arguments: Some(json!({
                "packId": pack_id,
                "query": query,
                "limit": 6
            })),
            result: Some(json!({
                "packId": pack_id,
                "matchCount": detail.matches.len(),
                "matches": detail.matches.iter().map(|item| {
                    json!({
                        "kind": item.kind,
                        "key": item.key,
                        "value": item.value
                    })
                }).collect::<Vec<_>>(),
                "usageTemplates": detail.usage_templates
            })),
            error: None,
        },
        Err(error) => AiToolInvocation {
            tool: "lookup_shape_library".into(),
            status: "failed".into(),
            reason: Some(reason.into()),
            arguments: Some(json!({
                "packId": pack_id,
                "query": query,
                "limit": 6
            })),
            result: None,
            error: Some(error),
        },
    }
}

fn resolve_edits_argument(arguments: &Value) -> Result<Vec<DrawioCellEdit>, String> {
    let edits_value = arguments
        .get("edits")
        .cloned()
        .unwrap_or_else(|| Value::Array(Vec::new()));
    serde_json::from_value::<Vec<DrawioCellEdit>>(edits_value)
        .map_err(|error| format!("Failed to parse edit_diagram_cells edits: {error}"))
}

fn resolve_xml_argument(arguments: &Value, keys: &[&str]) -> Option<String> {
    keys.iter().find_map(|key| {
        arguments
            .get(*key)
            .and_then(Value::as_str)
            .map(|value| value.trim().to_string())
            .filter(|value| !value.is_empty())
    })
}

fn resolve_edit_target_id(edit: &DrawioCellEdit, element: &Element) -> Result<String, String> {
    edit.target_id
        .as_deref()
        .or(edit.id.as_deref())
        .or_else(|| element.attributes.get("id").map(|value| value.as_str()))
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
        .ok_or_else(|| "Edit operation requires a target id.".to_string())
}

fn parse_drawio_document(xml: &str) -> Result<Element, String> {
    let document = parse_element(xml)?;
    if document.name != "mxfile" {
        return Err("Draw.io tool runtime expected an mxfile document.".into());
    }
    Ok(document)
}

fn parse_element(xml: &str) -> Result<Element, String> {
    Element::parse(Cursor::new(xml.as_bytes()))
        .map_err(|error| format!("Failed to parse draw.io XML: {error}"))
}

fn serialize_document(document: &Element) -> Result<String, String> {
    let mut output = Vec::new();
    document
        .write_with_config(
            &mut output,
            EmitterConfig::new()
                .perform_indent(false)
                .write_document_declaration(false),
        )
        .map_err(|error| format!("Failed to serialize draw.io XML: {error}"))?;
    String::from_utf8(output).map_err(|error| format!("Draw.io XML serialization was not UTF-8: {error}"))
}

fn find_root_element_mut(document: &mut Element) -> Result<&mut Element, String> {
    let diagram = find_first_child_mut(document, "diagram")
        .ok_or_else(|| "Draw.io document did not contain a <diagram> page.".to_string())?;
    let graph_model = find_first_child_mut(diagram, "mxGraphModel")
        .ok_or_else(|| "Draw.io diagram did not contain <mxGraphModel>.".to_string())?;
    find_first_child_mut(graph_model, "root")
        .ok_or_else(|| "Draw.io graph model did not contain <root>.".to_string())
}

fn find_first_child_mut<'a>(element: &'a mut Element, name: &str) -> Option<&'a mut Element> {
    element.children.iter_mut().find_map(|child| match child {
        XMLNode::Element(child) if child.name == name => Some(child),
        _ => None,
    })
}

fn cell_id_exists(root: &Element, target_id: &str) -> bool {
    root.children.iter().any(|child| match child {
        XMLNode::Element(child) => child
            .attributes
            .get("id")
            .map(|value| value == target_id)
            .unwrap_or(false),
        _ => false,
    })
}

fn replace_cell_by_id(root: &mut Element, target_id: &str, cell: Element) -> Result<(), String> {
    let Some(index) = root.children.iter().position(|child| match child {
        XMLNode::Element(child) => child
            .attributes
            .get("id")
            .map(|value| value == target_id)
            .unwrap_or(false),
        _ => false,
    }) else {
        return Err(format!("Could not find mxCell id \"{target_id}\" to update."));
    };
    root.children[index] = XMLNode::Element(cell);
    Ok(())
}

fn delete_cell_by_id(root: &mut Element, target_id: &str) -> Result<(), String> {
    if !cell_id_exists(root, target_id) {
        return Err(format!("Could not find mxCell id \"{target_id}\" to delete."));
    }

    let mut removed_any = false;
    loop {
        let before = root.children.len();
        root.children.retain(|child| match child {
            XMLNode::Element(child) => {
                let child_id = child.attributes.get("id").map(|value| value.as_str()).unwrap_or("");
                let parent = child.attributes.get("parent").map(|value| value.as_str()).unwrap_or("");
                let source = child.attributes.get("source").map(|value| value.as_str()).unwrap_or("");
                let target = child.attributes.get("target").map(|value| value.as_str()).unwrap_or("");

                child_id != target_id && parent != target_id && source != target_id && target != target_id
            }
            _ => true,
        });
        let after = root.children.len();
        removed_any = removed_any || after < before;
        if after == before {
            break;
        }
    }

    if !removed_any {
        return Err(format!("Could not remove mxCell id \"{target_id}\"."));
    }
    Ok(())
}

fn normalize_tool_name(value: &str) -> String {
    value.trim().to_ascii_lowercase().replace('-', "_")
}

fn summarize_tool_arguments(call: &DrawioToolCall) -> Value {
    match normalize_tool_name(&call.tool).as_str() {
        "replace_diagram_xml" => json!({
            "xmlChars": resolve_xml_argument(&call.arguments, &["xml", "drawioXml", "diagramXml"])
                .map(|value| value.chars().count())
                .unwrap_or_default()
        }),
        "edit_diagram_cells" => json!({
            "editCount": call.arguments.get("edits").and_then(Value::as_array).map(Vec::len).unwrap_or_default()
        }),
        "append_diagram_fragment" => json!({
            "fragmentChars": resolve_xml_argument(&call.arguments, &["fragment", "fragmentXml", "xmlFragment"])
                .map(|value| value.chars().count())
                .unwrap_or_default()
        }),
        "lookup_shape_library" => json!({
            "packIds": call.arguments.get("packIds").cloned().unwrap_or(Value::Array(Vec::new())),
            "query": call.arguments.get("query").cloned().unwrap_or(Value::String(String::new()))
        }),
        _ => json!({}),
    }
}

fn sanitize_ai_drawio_response_text(value: &str) -> String {
    let trimmed = value.trim();
    let fenced = trimmed.split("```").collect::<Vec<_>>();

    let mut text = if fenced.len() >= 3 {
        fenced[1]
            .lines()
            .skip_while(|line| {
                let trimmed = line.trim();
                trimmed.eq_ignore_ascii_case("xml")
                    || trimmed.eq_ignore_ascii_case("drawio")
                    || trimmed.eq_ignore_ascii_case("json")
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

#[cfg(test)]
mod tests {
    use super::{
        build_preflight_lookup_invocations, resolve_drawio_tool_runtime, DrawioToolRuntimeOptions,
    };
    use crate::ai::capability::{
        AiExecutionPlanReasonItem, AiExecutionPlanSnapshot, AiExecutionSelectionMode,
        AiExecutionStage, AiTool,
    };

    fn create_execution_plan() -> AiExecutionPlanSnapshot {
        AiExecutionPlanSnapshot {
            execution_plan_id: "plan-1".into(),
            snapshot_hash: "hash-1".into(),
            tool: AiTool::Drawio,
            stage: AiExecutionStage::Generate,
            selection_mode: AiExecutionSelectionMode::Auto,
            selected_skill_ids: vec!["aws-architecture".into()],
            selected_primary_skill_ids: vec!["aws-architecture".into()],
            selected_auxiliary_skill_ids: vec!["compact-layout".into()],
            selected_library_ids: vec!["aws4".into()],
            reason: vec![AiExecutionPlanReasonItem {
                kind: "auto-primary".into(),
                value: "AWS Architecture".into(),
                score: Some(90),
            }],
            compiled_protocol_profile: "drawio-tool-runtime-v1".into(),
            compiled_prompt_profile_version: "capability-platform-v2".into(),
            created_at: 0,
        }
    }

    #[test]
    fn applies_replace_diagram_xml_envelope() {
        let result = resolve_drawio_tool_runtime(DrawioToolRuntimeOptions {
            raw_response: r#"{"tool":"replace_diagram_xml","xml":"<mxfile compressed=\"false\"><diagram id=\"page-1\" name=\"Page-1\"><mxGraphModel><root><mxCell id=\"0\"/><mxCell id=\"1\" parent=\"0\"/><mxCell id=\"2\" value=\"API\" parent=\"1\" vertex=\"1\"><mxGeometry x=\"10\" y=\"10\" width=\"120\" height=\"60\" as=\"geometry\"/></mxCell></root></mxGraphModel></diagram></mxfile>"}"#,
            current_xml: None,
            execution_plan: Some(&create_execution_plan()),
            query: "aws api",
        })
        .unwrap();

        assert!(result.used_tool_protocol);
        assert!(result.drawio_xml.contains("value=\"API\""));
        assert_eq!(result.tool_invocations[0].tool, "replace_diagram_xml");
    }

    #[test]
    fn applies_edit_diagram_cells_to_current_xml() {
        let current_xml = "<mxfile compressed=\"false\"><diagram id=\"page-1\" name=\"Page-1\"><mxGraphModel><root><mxCell id=\"0\"/><mxCell id=\"1\" parent=\"0\"/><mxCell id=\"2\" value=\"Old\" parent=\"1\" vertex=\"1\"><mxGeometry x=\"10\" y=\"10\" width=\"120\" height=\"60\" as=\"geometry\"/></mxCell></root></mxGraphModel></diagram></mxfile>";
        let result = resolve_drawio_tool_runtime(DrawioToolRuntimeOptions {
            raw_response: r#"{"tool":"edit_diagram_cells","edits":[{"op":"update","targetId":"2","cellXml":"<mxCell id=\"2\" value=\"New\" parent=\"1\" vertex=\"1\"><mxGeometry x=\"10\" y=\"10\" width=\"140\" height=\"60\" as=\"geometry\"/></mxCell>"},{"op":"add","cellXml":"<mxCell id=\"3\" value=\"Queue\" parent=\"1\" vertex=\"1\"><mxGeometry x=\"200\" y=\"10\" width=\"120\" height=\"60\" as=\"geometry\"/></mxCell>"}]}"#,
            current_xml: Some(current_xml),
            execution_plan: Some(&create_execution_plan()),
            query: "aws queue",
        })
        .unwrap();

        assert!(result.drawio_xml.contains("value=\"New\""));
        assert!(result.drawio_xml.contains("id=\"3\""));
        assert_eq!(result.tool_invocations[0].tool, "edit_diagram_cells");
    }

    #[test]
    fn falls_back_to_raw_xml_when_tool_protocol_is_missing() {
        let result = resolve_drawio_tool_runtime(DrawioToolRuntimeOptions {
            raw_response: "<mxfile compressed=\"false\"><diagram id=\"page-1\" name=\"Page-1\"><mxGraphModel><root><mxCell id=\"0\"/><mxCell id=\"1\" parent=\"0\"/></root></mxGraphModel></diagram></mxfile>",
            current_xml: None,
            execution_plan: None,
            query: "",
        })
        .unwrap();

        assert!(!result.used_tool_protocol);
        assert!(result.drawio_xml.starts_with("<mxfile"));
    }

    #[test]
    fn builds_lookup_preflight_from_selected_libraries() {
        let invocations = build_preflight_lookup_invocations(Some(&create_execution_plan()), "lambda api gateway");

        assert_eq!(invocations.len(), 1);
        assert_eq!(invocations[0].tool, "lookup_shape_library");
        assert_eq!(invocations[0].status, "completed");
    }
}
