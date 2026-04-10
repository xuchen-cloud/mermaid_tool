use std::collections::{HashMap, HashSet};
use std::sync::OnceLock;

use regex::Regex;
use roxmltree::Document;

use super::builtins::builtin_shape_library_packs;
use super::capability::{
    AiExecutionPlanSnapshot, AiSemanticValidationIssue, AiSemanticValidationResult,
    AiShapeLibraryMatchItem, GetAiShapeLibraryDetailPayload, GetAiShapeLibraryDetailResult,
    ShapeLibraryCoverageMetadata, ShapeLibraryPack,
};

const LAST_EXTRACTED_AT: &str = "2026-04-06";
const AWS4_STENCILS_XML: &str = include_str!("../../../vendor/drawio/stencils/aws4.xml");
const GCP2_STENCILS_XML: &str = include_str!("../../../vendor/drawio/stencils/gcp2.xml");
const KUBERNETES_STENCILS_XML: &str =
    include_str!("../../../vendor/drawio/stencils/kubernetes.xml");
const FLOWCHART_STENCILS_XML: &str = include_str!("../../../vendor/drawio/stencils/flowchart.xml");
const BPMN_STENCILS_XML: &str = include_str!("../../../vendor/drawio/stencils/bpmn.xml");
const AWS4_SIDEBAR_JS: &str =
    include_str!("../../../vendor/drawio/js/diagramly/sidebar/Sidebar-AWS4.js");
const AZURE2_SIDEBAR_JS: &str =
    include_str!("../../../vendor/drawio/js/diagramly/sidebar/Sidebar-Azure2.js");

#[derive(Debug, Clone, Default)]
struct ResolvedShapeLibraryPack {
    vendor_shapes: Vec<String>,
    vendor_params: HashMap<String, Vec<String>>,
}

pub fn hydrate_shape_library_pack(pack: &ShapeLibraryPack) -> Result<ShapeLibraryPack, String> {
    let Some(resolved) = resolved_shape_library_pack(pack.id.as_str())? else {
        let mut hydrated = pack.clone();
        hydrated.coverage_metadata = Some(base_coverage_metadata(pack));
        return Ok(hydrated);
    };

    let mut hydrated = pack.clone();
    let vendor_count =
        resolved.vendor_shapes.len() + resolved.vendor_params.values().map(Vec::len).sum::<usize>();
    let runtime_allowed_count = runtime_shape_values(pack)?.len()
        + runtime_param_values(pack)?
            .values()
            .map(Vec::len)
            .sum::<usize>();
    hydrated.coverage_metadata = Some(ShapeLibraryCoverageMetadata {
        vendor_count: vendor_count as u32,
        runtime_allowed_count: runtime_allowed_count as u32,
        curation_delta: runtime_allowed_count as i32 - vendor_count as i32,
        last_extracted_at: Some(LAST_EXTRACTED_AT.to_string()),
    });
    Ok(hydrated)
}

pub fn get_shape_library_detail(
    options: &GetAiShapeLibraryDetailPayload,
) -> Result<GetAiShapeLibraryDetailResult, String> {
    let pack = builtin_shape_library_packs()?
        .iter()
        .find(|pack| pack.id == options.pack_id.trim())
        .ok_or_else(|| format!("Unknown shape library pack \"{}\".", options.pack_id.trim()))?;
    let query = options.query.as_deref().unwrap_or("").trim().to_string();
    let limit = options.limit.unwrap_or(12).clamp(1, 50);

    Ok(GetAiShapeLibraryDetailResult {
        pack: hydrate_shape_library_pack(pack)?,
        query: query.clone(),
        matches: search_pack_matches(pack, &query, limit)?,
        usage_templates: pack.usage_templates.clone(),
    })
}

pub fn summarize_shape_library_matches(
    pack: &ShapeLibraryPack,
    query: &str,
    limit: usize,
) -> Result<Vec<String>, String> {
    let matches = search_pack_matches(pack, query, limit)?;
    if matches.is_empty() {
        return Ok(Vec::new());
    }

    let mut shapes = Vec::new();
    let mut params_by_key: HashMap<String, Vec<String>> = HashMap::new();

    for item in matches {
        match item.kind.as_str() {
            "shape" => {
                if shapes.len() < 6 && !shapes.iter().any(|entry| entry == &item.value) {
                    shapes.push(item.value);
                }
            }
            "param" => {
                let Some(key) = item.key else {
                    continue;
                };
                let values = params_by_key.entry(key).or_default();
                if values.len() < 6 && !values.iter().any(|entry| entry == &item.value) {
                    values.push(item.value);
                }
            }
            _ => {}
        }
    }

    let mut lines = Vec::new();
    if !shapes.is_empty() {
        lines.push(format!(
            "{} matching shapes: {}",
            pack.id,
            shapes.join(", ")
        ));
    }
    let mut param_keys = params_by_key.keys().cloned().collect::<Vec<_>>();
    param_keys.sort();
    for key in param_keys {
        let values = params_by_key.get(&key).cloned().unwrap_or_default();
        if !values.is_empty() {
            lines.push(format!(
                "{} matching {} values: {}",
                pack.id,
                key,
                values.join(", ")
            ));
        }
    }
    if lines.is_empty() && !pack.usage_templates.is_empty() {
        lines.push(format!("{} usage: {}", pack.id, pack.usage_templates[0]));
    }
    Ok(lines)
}

pub fn validate_drawio_semantics(
    xml: &str,
    execution_plan: Option<&AiExecutionPlanSnapshot>,
) -> Result<AiSemanticValidationResult, String> {
    let trimmed_xml = xml.trim();
    if trimmed_xml.is_empty() {
        return Ok(AiSemanticValidationResult {
            valid: true,
            issues: Vec::new(),
            repair_message: String::new(),
            selected_libraries: execution_plan
                .map(|plan| plan.selected_library_ids.clone())
                .unwrap_or_default(),
        });
    }

    let document = match Document::parse(trimmed_xml) {
        Ok(document) => document,
        Err(_) => {
            return Ok(AiSemanticValidationResult {
                valid: true,
                issues: Vec::new(),
                repair_message: String::new(),
                selected_libraries: execution_plan
                    .map(|plan| plan.selected_library_ids.clone())
                    .unwrap_or_default(),
            });
        }
    };

    let packs = builtin_shape_library_packs()?;
    let selected_library_ids = execution_plan
        .map(|plan| plan.selected_library_ids.clone())
        .unwrap_or_default();
    let selected_library_set = selected_library_ids
        .iter()
        .map(|entry| entry.as_str())
        .collect::<HashSet<_>>();
    let mut issues = Vec::new();

    for node in document
        .descendants()
        .filter(|node| node.has_tag_name("mxCell"))
    {
        let Some(style) = node.attribute("style") else {
            continue;
        };
        let cell_id = node.attribute("id").unwrap_or("").to_string();
        let style_map = parse_style_map(style);

        for (key, value) in style_map {
            let Some(pack) = detect_pack_for_style_token(key.as_str(), value.as_str(), packs)
            else {
                continue;
            };
            if let Some(issue) = validate_style_token(
                cell_id.as_str(),
                key.as_str(),
                value.as_str(),
                pack,
                &selected_library_set,
            )? {
                issues.push(issue);
            }
        }
    }

    let repair_message = if issues.is_empty() {
        String::new()
    } else {
        build_repair_message(&issues, &selected_library_ids)
    };

    Ok(AiSemanticValidationResult {
        valid: issues.is_empty(),
        issues,
        repair_message,
        selected_libraries: selected_library_ids,
    })
}

fn base_coverage_metadata(pack: &ShapeLibraryPack) -> ShapeLibraryCoverageMetadata {
    let runtime_allowed_count =
        pack.allowed_shapes.len() + pack.allowed_params.values().map(Vec::len).sum::<usize>();
    ShapeLibraryCoverageMetadata {
        vendor_count: runtime_allowed_count as u32,
        runtime_allowed_count: runtime_allowed_count as u32,
        curation_delta: 0,
        last_extracted_at: Some(LAST_EXTRACTED_AT.to_string()),
    }
}

fn search_pack_matches(
    pack: &ShapeLibraryPack,
    query: &str,
    limit: usize,
) -> Result<Vec<AiShapeLibraryMatchItem>, String> {
    let normalized_query = normalize_search_text(query);
    let query_tokens = tokenize_search_text(&normalized_query);
    if query_tokens.is_empty() {
        return Ok(Vec::new());
    }

    let mut matches = Vec::new();
    for shape in runtime_shape_values(pack)? {
        let score = score_candidate(&normalized_query, &query_tokens, &shape);
        if score > 0 {
            matches.push(AiShapeLibraryMatchItem {
                kind: "shape".into(),
                key: None,
                value: shape,
                score,
            });
        }
    }
    for (key, values) in runtime_param_values(pack)? {
        for value in values {
            let score = score_candidate(&normalized_query, &query_tokens, &value);
            if score > 0 {
                matches.push(AiShapeLibraryMatchItem {
                    kind: "param".into(),
                    key: Some(key.clone()),
                    value,
                    score,
                });
            }
        }
    }
    for value in &pack.aliases {
        let score = score_candidate(&normalized_query, &query_tokens, value);
        if score > 0 {
            matches.push(AiShapeLibraryMatchItem {
                kind: "alias".into(),
                key: None,
                value: value.clone(),
                score,
            });
        }
    }
    for value in &pack.search_tags {
        let score = score_candidate(&normalized_query, &query_tokens, value);
        if score > 0 {
            matches.push(AiShapeLibraryMatchItem {
                kind: "searchTag".into(),
                key: None,
                value: value.clone(),
                score,
            });
        }
    }
    for value in &pack.usage_templates {
        let score = score_candidate(&normalized_query, &query_tokens, value);
        if score > 0 {
            matches.push(AiShapeLibraryMatchItem {
                kind: "usageTemplate".into(),
                key: None,
                value: value.clone(),
                score,
            });
        }
    }

    matches.sort_by(|left, right| {
        right
            .score
            .cmp(&left.score)
            .then(left.kind.cmp(&right.kind))
            .then(left.value.cmp(&right.value))
    });
    matches.dedup_by(|left, right| {
        left.kind == right.kind && left.key == right.key && left.value == right.value
    });
    matches.truncate(limit);
    Ok(matches)
}

fn validate_style_token(
    cell_id: &str,
    key: &str,
    value: &str,
    pack: &ShapeLibraryPack,
    selected_library_set: &HashSet<&str>,
) -> Result<Option<AiSemanticValidationIssue>, String> {
    let allowed_values = if key.eq_ignore_ascii_case("shape") {
        runtime_shape_values(pack)?
    } else {
        runtime_param_values(pack)?.remove(key).unwrap_or_default()
    };

    if allowed_values.is_empty() {
        return Ok(None);
    }

    let reason = if !selected_library_set.contains(pack.id.as_str()) {
        Some("library-not-selected".to_string())
    } else if !value_matches_allowed(key, value, &allowed_values) {
        Some(format!("{key}-not-registered"))
    } else {
        None
    };

    Ok(reason.map(|reason| AiSemanticValidationIssue {
        cell_id: cell_id.to_string(),
        key: key.to_string(),
        value: value.to_string(),
        pack_id: pack.id.clone(),
        reason,
        allowed_values: allowed_values.clone(),
        fallback_values: pack.degrade_to.clone(),
        legal_candidates: suggest_legal_candidates(key, value, &allowed_values),
    }))
}

fn build_repair_message(
    issues: &[AiSemanticValidationIssue],
    selected_library_ids: &[String],
) -> String {
    let mut lines =
        vec!["The previous draw.io draft failed registry-aware semantic validation.".to_string()];

    for issue in issues {
        lines.push(format!(
            "- Cell {} has illegal {}=\"{}\" for {} because {}.",
            if issue.cell_id.trim().is_empty() {
                "(unknown)"
            } else {
                issue.cell_id.as_str()
            },
            issue.key,
            issue.value,
            issue.pack_id,
            issue.reason
        ));
        if !issue.legal_candidates.is_empty() {
            lines.push(format!(
                "  Legal candidates: {}",
                issue.legal_candidates.join(", ")
            ));
        } else if !issue.allowed_values.is_empty() {
            lines.push(format!(
                "  Allowed values: {}",
                issue
                    .allowed_values
                    .iter()
                    .take(20)
                    .cloned()
                    .collect::<Vec<_>>()
                    .join(", ")
            ));
        }
        if !issue.fallback_values.is_empty() {
            lines.push(format!("  Fallback: {}", issue.fallback_values.join(", ")));
        }
    }

    if selected_library_ids.is_empty() {
        lines.push(
            "No vendor library was selected. Replace vendor-specific tokens with standard draw.io shapes."
                .to_string(),
        );
    } else {
        lines.push(format!(
            "Selected libraries: {}. Only use tokens from those libraries.",
            selected_library_ids.join(", ")
        ));
    }
    lines.push(
        "Repair the XML without prose, preserve valid geometry and connections, and stop guessing unknown vendor syntax."
            .to_string(),
    );
    lines.join("\n")
}

fn detect_pack_for_style_token<'a>(
    key: &str,
    value: &str,
    packs: &'a [ShapeLibraryPack],
) -> Option<&'a ShapeLibraryPack> {
    let key_lc = key.to_ascii_lowercase();
    let value_lc = value.to_ascii_lowercase();

    for pack in packs {
        for prefix in &pack.style_prefixes {
            let Some((prefix_key, prefix_value)) = prefix.split_once('=') else {
                continue;
            };
            if !prefix_key.eq_ignore_ascii_case(&key_lc) {
                continue;
            }
            if prefix_value.is_empty() || value_lc.starts_with(&prefix_value.to_ascii_lowercase()) {
                return Some(pack);
            }
        }
    }

    let candidates = packs
        .iter()
        .filter(|pack| {
            !key.eq_ignore_ascii_case("shape")
                && pack
                    .allowed_params
                    .keys()
                    .any(|entry| entry.eq_ignore_ascii_case(key))
        })
        .collect::<Vec<_>>();
    if candidates.len() == 1 {
        return candidates.into_iter().next();
    }

    None
}

fn parse_style_map(style: &str) -> HashMap<String, String> {
    style
        .split(';')
        .filter_map(|entry| {
            let trimmed = entry.trim();
            if trimmed.is_empty() {
                return None;
            }
            let (key, value) = trimmed.split_once('=')?;
            let key = key.trim();
            let value = value.trim();
            if key.is_empty() || value.is_empty() {
                return None;
            }
            Some((key.to_string(), value.to_string()))
        })
        .collect::<HashMap<_, _>>()
}

fn runtime_shape_values(pack: &ShapeLibraryPack) -> Result<Vec<String>, String> {
    let mut values = pack.allowed_shapes.clone();
    if let Some(resolved) = resolved_shape_library_pack(pack.id.as_str())? {
        values.extend(resolved.vendor_shapes.clone());
    }
    sort_and_dedup(&mut values);
    Ok(values)
}

fn runtime_param_values(pack: &ShapeLibraryPack) -> Result<HashMap<String, Vec<String>>, String> {
    let mut values = pack.allowed_params.clone();
    if let Some(resolved) = resolved_shape_library_pack(pack.id.as_str())? {
        for (key, vendor_values) in &resolved.vendor_params {
            values
                .entry(key.clone())
                .or_default()
                .extend(vendor_values.clone());
        }
    }
    for entry in values.values_mut() {
        sort_and_dedup(entry);
    }
    Ok(values)
}

fn resolved_shape_library_pack(
    pack_id: &str,
) -> Result<Option<&'static ResolvedShapeLibraryPack>, String> {
    static CACHE: OnceLock<Result<HashMap<String, ResolvedShapeLibraryPack>, String>> =
        OnceLock::new();
    let registry = CACHE
        .get_or_init(build_resolved_shape_library_registry)
        .as_ref()
        .map_err(Clone::clone)?;
    Ok(registry.get(pack_id))
}

fn build_resolved_shape_library_registry(
) -> Result<HashMap<String, ResolvedShapeLibraryPack>, String> {
    let mut registry = HashMap::new();
    registry.insert(
        "aws4".into(),
        ResolvedShapeLibraryPack {
            vendor_shapes: extract_xml_shape_names(AWS4_STENCILS_XML, "mxgraph.aws4")?,
            vendor_params: HashMap::from([(
                "resIcon".into(),
                extract_regex_values(
                    AWS4_SIDEBAR_JS,
                    r#"resIcon=[^;]+\.(?P<value>[A-Za-z0-9_]+);"#,
                    false,
                )?,
            )]),
        },
    );
    registry.insert(
        "gcp2".into(),
        ResolvedShapeLibraryPack {
            vendor_shapes: extract_xml_shape_names(GCP2_STENCILS_XML, "mxgraph.gcp2")?,
            vendor_params: HashMap::new(),
        },
    );
    registry.insert(
        "azure2".into(),
        ResolvedShapeLibraryPack {
            vendor_shapes: Vec::new(),
            vendor_params: HashMap::from([(
                "image".into(),
                extract_regex_values(
                    AZURE2_SIDEBAR_JS,
                    r#"image=(?P<value>img/lib/azure2/[^;"']+\.svg)"#,
                    true,
                )?,
            )]),
        },
    );
    registry.insert(
        "kubernetes".into(),
        ResolvedShapeLibraryPack {
            vendor_shapes: Vec::new(),
            vendor_params: HashMap::from([(
                "prIcon".into(),
                extract_xml_shape_names(KUBERNETES_STENCILS_XML, "mxgraph.kubernetes")?
                    .into_iter()
                    .filter(|value| value != "frame")
                    .collect::<Vec<_>>(),
            )]),
        },
    );
    registry.insert(
        "flowchart".into(),
        ResolvedShapeLibraryPack {
            vendor_shapes: extract_xml_shape_names(FLOWCHART_STENCILS_XML, "mxgraph.flowchart")
                .or_else(|_| {
                    extract_xml_shape_names(FLOWCHART_STENCILS_XML, "mxgraph_flowchart")
                })?,
            vendor_params: HashMap::new(),
        },
    );
    registry.insert(
        "bpmn".into(),
        ResolvedShapeLibraryPack {
            vendor_shapes: extract_xml_shape_names(BPMN_STENCILS_XML, "mxgraph.bpmn")?,
            vendor_params: HashMap::new(),
        },
    );
    Ok(registry)
}

fn extract_xml_shape_names(xml: &str, namespace_marker: &str) -> Result<Vec<String>, String> {
    let regex = Regex::new(r#"<shape[^>]*name="(?P<name>[^"]+)""#)
        .map_err(|error| format!("Failed to compile shape name regex: {error}"))?;
    let namespace_token = normalize_vendor_token(namespace_marker);
    let mut values = regex
        .captures_iter(xml)
        .filter_map(|capture| {
            capture
                .name("name")
                .map(|value| normalize_vendor_token(value.as_str()))
        })
        .filter(|value| !value.is_empty() && value != &namespace_token)
        .collect::<Vec<_>>();
    sort_and_dedup(&mut values);
    Ok(values)
}

fn extract_regex_values(
    text: &str,
    pattern: &str,
    preserve_case: bool,
) -> Result<Vec<String>, String> {
    let regex = Regex::new(pattern)
        .map_err(|error| format!("Failed to compile library extraction regex: {error}"))?;
    let mut values = regex
        .captures_iter(text)
        .filter_map(|capture| {
            capture
                .name("value")
                .map(|value| value.as_str().trim().to_string())
        })
        .map(|value| {
            if preserve_case {
                value
            } else {
                normalize_vendor_token(&value)
            }
        })
        .filter(|value| !value.is_empty())
        .collect::<Vec<_>>();
    sort_and_dedup(&mut values);
    Ok(values)
}

fn sort_and_dedup(values: &mut Vec<String>) {
    values.sort();
    values.dedup();
}

fn value_matches_allowed(key: &str, value: &str, allowed_values: &[String]) -> bool {
    let normalized_value = canonical_allowed_value(key, value);
    allowed_values
        .iter()
        .any(|entry| canonical_allowed_value(key, entry) == normalized_value)
}

fn suggest_legal_candidates(key: &str, value: &str, allowed_values: &[String]) -> Vec<String> {
    let normalized_target = canonical_allowed_value(key, value);
    let target_tokens = tokenize_search_text(&normalize_search_text(&normalized_target))
        .into_iter()
        .collect::<HashSet<_>>();
    let mut candidates = allowed_values
        .iter()
        .map(|entry| {
            let normalized_entry = canonical_allowed_value(key, entry);
            let mut score = 0;
            if normalized_entry == normalized_target {
                score += 100;
            }
            if normalized_entry.contains(&normalized_target)
                || normalized_target.contains(&normalized_entry)
            {
                score += 40;
            }
            let entry_tokens = tokenize_search_text(&normalize_search_text(&normalized_entry))
                .into_iter()
                .collect::<HashSet<_>>();
            score += target_tokens.intersection(&entry_tokens).count() as i32 * 12;
            (entry.clone(), score)
        })
        .filter(|(_, score)| *score > 0)
        .collect::<Vec<_>>();
    candidates.sort_by(|left, right| right.1.cmp(&left.1).then(left.0.cmp(&right.0)));
    candidates.dedup_by(|left, right| left.0 == right.0);
    candidates
        .into_iter()
        .take(5)
        .map(|(value, _)| value)
        .collect::<Vec<_>>()
}

fn canonical_allowed_value(key: &str, value: &str) -> String {
    if key.eq_ignore_ascii_case("image") {
        return value.trim().to_ascii_lowercase();
    }

    let trimmed = value.trim();
    let tail = trimmed
        .rsplit_once('/')
        .map(|(_, tail)| tail)
        .unwrap_or(trimmed)
        .rsplit_once('.')
        .map(|(_, tail)| tail)
        .unwrap_or(trimmed);
    normalize_vendor_token(tail)
}

fn normalize_vendor_token(value: &str) -> String {
    let mut normalized = String::new();
    let mut previous_was_separator = false;
    for ch in value.trim().chars() {
        if ch.is_ascii_alphanumeric() {
            normalized.push(ch.to_ascii_lowercase());
            previous_was_separator = false;
        } else if !previous_was_separator {
            normalized.push('_');
            previous_was_separator = true;
        }
    }
    normalized.trim_matches('_').to_string()
}

fn normalize_search_text(value: &str) -> String {
    let mut normalized = String::new();
    let mut previous_was_separator = false;
    for ch in value.trim().chars() {
        if ch.is_ascii_alphanumeric() {
            normalized.push(ch.to_ascii_lowercase());
            previous_was_separator = false;
        } else if !previous_was_separator {
            normalized.push(' ');
            previous_was_separator = true;
        }
    }
    normalized.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn tokenize_search_text(value: &str) -> Vec<String> {
    value
        .split_whitespace()
        .map(str::trim)
        .filter(|entry| !entry.is_empty())
        .map(ToString::to_string)
        .collect::<Vec<_>>()
}

fn score_candidate(normalized_query: &str, query_tokens: &[String], candidate: &str) -> i32 {
    let normalized_candidate = normalize_search_text(candidate);
    if normalized_candidate.is_empty() {
        return 0;
    }

    let mut score = 0;
    if normalized_candidate == normalized_query {
        score += 100;
    }
    if normalized_candidate.contains(normalized_query)
        || normalized_query.contains(&normalized_candidate)
    {
        score += 40;
    }

    let candidate_tokens = tokenize_search_text(&normalized_candidate)
        .into_iter()
        .collect::<HashSet<_>>();
    let query_token_set = query_tokens.iter().cloned().collect::<HashSet<_>>();
    score += query_token_set.intersection(&candidate_tokens).count() as i32 * 15;
    score
}

#[cfg(test)]
mod tests {
    use super::{get_shape_library_detail, hydrate_shape_library_pack, validate_drawio_semantics};
    use crate::ai::builtins::builtin_shape_library_packs;
    use crate::ai::capability::{
        AiExecutionPlanSnapshot, AiExecutionSelectionMode, AiExecutionStage, AiTool,
        GetAiShapeLibraryDetailPayload,
    };

    #[test]
    fn hydrates_shape_library_coverage_metadata() {
        let pack = builtin_shape_library_packs()
            .unwrap()
            .iter()
            .find(|pack| pack.id == "aws4")
            .unwrap();
        let hydrated = hydrate_shape_library_pack(pack).unwrap();

        assert!(hydrated.coverage_metadata.is_some());
        assert!(
            hydrated
                .coverage_metadata
                .as_ref()
                .unwrap()
                .runtime_allowed_count
                > pack.allowed_shapes.len() as u32
        );
    }

    #[test]
    fn returns_shape_library_detail_matches_for_aws_queries() {
        let detail = get_shape_library_detail(&GetAiShapeLibraryDetailPayload {
            pack_id: "aws4".into(),
            query: Some("lambda api gateway".into()),
            limit: Some(8),
        })
        .unwrap();

        assert!(detail
            .matches
            .iter()
            .any(|item| item.value.contains("lambda")));
        assert!(detail
            .matches
            .iter()
            .any(|item| item.value.contains("api_gateway")));
    }

    #[test]
    fn validates_unselected_vendor_tokens() {
        let result = validate_drawio_semantics(
            "<mxfile><diagram id=\"page-1\"><mxGraphModel><root><mxCell id=\"0\"/><mxCell id=\"1\" parent=\"0\"/><mxCell id=\"2\" parent=\"1\" vertex=\"1\" style=\"shape=mxgraph.aws4.resourceIcon;resIcon=mxgraph.aws4.lambda;\"><mxGeometry x=\"0\" y=\"0\" width=\"120\" height=\"60\" as=\"geometry\"/></mxCell></root></mxGraphModel></diagram></mxfile>",
            Some(&AiExecutionPlanSnapshot {
                execution_plan_id: "plan-1".into(),
                snapshot_hash: "hash-1".into(),
                tool: AiTool::Drawio,
                stage: AiExecutionStage::Generate,
                selection_mode: AiExecutionSelectionMode::Auto,
                selected_skill_ids: Vec::new(),
                selected_primary_skill_ids: Vec::new(),
                selected_auxiliary_skill_ids: Vec::new(),
                selected_library_ids: Vec::new(),
                reason: Vec::new(),
                compiled_protocol_profile: "drawio-tool-runtime-v1".into(),
                compiled_prompt_profile_version: "capability-platform-v2".into(),
                created_at: 0,
            }),
        )
        .unwrap();

        assert!(!result.valid);
        assert!(result
            .issues
            .iter()
            .any(|issue| issue.reason == "library-not-selected"));
        assert!(result.repair_message.contains("Legal candidates"));
    }
}
