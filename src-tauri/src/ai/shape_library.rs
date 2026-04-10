use std::collections::{HashMap, HashSet};
use std::sync::OnceLock;

use regex::Regex;
use roxmltree::Document;
use xmltree::{Element, EmitterConfig, XMLNode};

use super::builtins::builtin_shape_library_packs;
use super::capability::{
    AiArtifactFailureStage, AiDrawioArtifactValidationIssue, AiDrawioArtifactValidationResult,
    AiSemanticValidationIssue, AiSemanticValidationResult, AiShapeLibraryMatchItem, AiTool,
    CapabilityPlanSnapshot, GetAiShapeLibraryDetailPayload, GetAiShapeLibraryDetailResult,
    ShapeLibraryCoverageMetadata, ShapeLibraryPack,
};

const LAST_EXTRACTED_AT: &str = "2026-04-06";
const DEFAULT_PACK_SOURCE_REVISION: &str = "drawio-vendor-2026-04";
const GENERIC_SAFE_FALLBACK_HINTS: [&str; 3] = [
    "Replace uncertain vendor-specific tokens with standard rectangles.",
    "Prefer rounded containers or swimlanes when vendor icon syntax is uncertain.",
    "Preserve labels and layout before adding library-specific styling back.",
];
const DISALLOWED_STYLE_KEYS: [&str; 4] = ["animation", "glass", "sketch", "comic"];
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

#[derive(Debug, Clone)]
struct DrawioArtifactValidationIssue {
    stage: AiArtifactFailureStage,
    cell_id: String,
    key: String,
    value: String,
    pack_id: Option<String>,
    reason: String,
    allowed_values: Vec<String>,
    fallback_values: Vec<String>,
    legal_candidates: Vec<String>,
}

#[derive(Debug, Clone)]
struct DrawioArtifactValidationOutcome {
    valid: bool,
    canonical_xml: String,
    issues: Vec<DrawioArtifactValidationIssue>,
    repair_message: String,
    failure_stage: Option<AiArtifactFailureStage>,
    selected_libraries: Vec<String>,
}

impl DrawioArtifactValidationOutcome {
    fn into_public(self) -> AiDrawioArtifactValidationResult {
        AiDrawioArtifactValidationResult {
            valid: self.valid,
            canonical_xml: self.canonical_xml,
            issues: self
                .issues
                .into_iter()
                .map(|issue| AiDrawioArtifactValidationIssue {
                    stage: issue.stage,
                    cell_id: issue.cell_id,
                    key: issue.key,
                    value: issue.value,
                    pack_id: issue.pack_id,
                    reason: issue.reason,
                    allowed_values: issue.allowed_values,
                    fallback_values: issue.fallback_values,
                    legal_candidates: issue.legal_candidates,
                })
                .collect::<Vec<_>>(),
            repair_message: self.repair_message,
            failure_stage: self.failure_stage,
            selected_libraries: self.selected_libraries,
        }
    }

    fn into_semantic(self) -> AiSemanticValidationResult {
        AiSemanticValidationResult {
            valid: self.valid,
            issues: self
                .issues
                .into_iter()
                .map(|issue| AiSemanticValidationIssue {
                    cell_id: issue.cell_id,
                    key: issue.key,
                    value: issue.value,
                    pack_id: issue.pack_id.unwrap_or_default(),
                    reason: issue.reason,
                    allowed_values: issue.allowed_values,
                    fallback_values: issue.fallback_values,
                    legal_candidates: issue.legal_candidates,
                })
                .collect::<Vec<_>>(),
            repair_message: self.repair_message,
            selected_libraries: self.selected_libraries,
        }
    }
}

pub fn hydrate_shape_library_pack(pack: &ShapeLibraryPack) -> Result<ShapeLibraryPack, String> {
    let Some(resolved) = resolved_shape_library_pack(pack.id.as_str())? else {
        let mut hydrated = pack.clone();
        hydrated.source_revision = Some(
            hydrated
                .source_revision
                .clone()
                .unwrap_or_else(|| {
                    if hydrated.vendor_revision.trim().is_empty() {
                        DEFAULT_PACK_SOURCE_REVISION.to_string()
                    } else {
                        hydrated.vendor_revision.clone()
                    }
                }),
        );
        hydrated.extracted_at = Some(
            hydrated
                .extracted_at
                .clone()
                .unwrap_or_else(|| LAST_EXTRACTED_AT.to_string()),
        );
        if hydrated.safe_fallback_hints.is_empty() {
            hydrated.safe_fallback_hints = pack_safe_fallback_hints(pack);
        }
        hydrated.coverage_metadata = Some(base_coverage_metadata(pack));
        validate_hydrated_shape_library_pack(&hydrated)?;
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
    hydrated.source_revision = Some(
        hydrated
            .source_revision
            .clone()
            .unwrap_or_else(|| {
                if hydrated.vendor_revision.trim().is_empty() {
                    DEFAULT_PACK_SOURCE_REVISION.to_string()
                } else {
                    hydrated.vendor_revision.clone()
                }
            }),
    );
    hydrated.extracted_at = Some(
        hydrated
            .extracted_at
            .clone()
            .unwrap_or_else(|| LAST_EXTRACTED_AT.to_string()),
    );
    if hydrated.safe_fallback_hints.is_empty() {
        hydrated.safe_fallback_hints = pack_safe_fallback_hints(pack);
    }
    validate_hydrated_shape_library_pack(&hydrated)?;
    Ok(hydrated)
}

pub fn hydrated_builtin_shape_library_packs(
    tool_filter: Option<&AiTool>,
) -> Result<Vec<ShapeLibraryPack>, String> {
    builtin_shape_library_packs()?
        .iter()
        .filter(|pack| tool_filter.map(|tool| tool == &pack.tool).unwrap_or(true))
        .map(hydrate_shape_library_pack)
        .collect::<Result<Vec<_>, _>>()
}

pub fn validate_hydrated_shape_library_pack(pack: &ShapeLibraryPack) -> Result<(), String> {
    if pack.source_revision.as_deref().unwrap_or("").trim().is_empty() {
        return Err(format!(
            "Shape library pack \"{}\" is missing source_revision after hydration.",
            pack.id
        ));
    }
    if pack.extracted_at.as_deref().unwrap_or("").trim().is_empty() {
        return Err(format!(
            "Shape library pack \"{}\" is missing extracted_at after hydration.",
            pack.id
        ));
    }
    if pack.safe_fallback_hints.is_empty() {
        return Err(format!(
            "Shape library pack \"{}\" is missing safe_fallback_hints after hydration.",
            pack.id
        ));
    }
    if pack.coverage_metadata.is_none() {
        return Err(format!(
            "Shape library pack \"{}\" is missing coverage_metadata after hydration.",
            pack.id
        ));
    }
    Ok(())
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

pub fn validate_drawio_artifact(
    xml: &str,
    execution_plan: Option<&CapabilityPlanSnapshot>,
) -> Result<AiDrawioArtifactValidationResult, String> {
    validate_drawio_artifact_outcome(xml, execution_plan).map(DrawioArtifactValidationOutcome::into_public)
}

pub fn validate_drawio_semantics(
    xml: &str,
    execution_plan: Option<&CapabilityPlanSnapshot>,
) -> Result<AiSemanticValidationResult, String> {
    validate_drawio_artifact_outcome(xml, execution_plan).map(DrawioArtifactValidationOutcome::into_semantic)
}

fn validate_drawio_artifact_outcome(
    xml: &str,
    execution_plan: Option<&CapabilityPlanSnapshot>,
) -> Result<DrawioArtifactValidationOutcome, String> {
    let trimmed_xml = xml.trim();
    if trimmed_xml.is_empty() {
        return Ok(build_outcome(
            String::new(),
            vec![build_issue(
                AiArtifactFailureStage::Structure,
                "",
                "xml",
                "",
                None,
                "xml-empty",
                Vec::new(),
                Vec::new(),
                vec!["Return one complete draw.io <mxfile> document.".into()],
            )],
            selected_library_ids(execution_plan),
        ));
    }

    let canonical_xml = match canonicalize_drawio_xml(trimmed_xml) {
        Ok(canonical_xml) => canonical_xml,
        Err(_) => {
            return Ok(build_outcome(
                trimmed_xml.to_string(),
                vec![build_issue(
                    AiArtifactFailureStage::Structure,
                    "",
                    "xml",
                    trimmed_xml,
                    None,
                    "xml-parse-error",
                    Vec::new(),
                    Vec::new(),
                    vec![
                        "Ensure the document parses as XML and uses <mxfile> as the root element."
                            .into(),
                    ],
                )],
                selected_library_ids(execution_plan),
            ));
        }
    };
    let document = match Document::parse(&canonical_xml) {
        Ok(document) => document,
        Err(error) => {
            return Ok(build_outcome(
                canonical_xml,
                vec![build_issue(
                    AiArtifactFailureStage::Structure,
                    "",
                    "xml",
                    "",
                    None,
                    "canonical-xml-parse-error",
                    Vec::new(),
                    Vec::new(),
                    vec![format!("Canonical draw.io XML failed to parse: {error}")],
                )],
                selected_library_ids(execution_plan),
            ))
        }
    };

    let packs = hydrated_builtin_shape_library_packs(Some(&AiTool::Drawio))?;
    let selected_library_ids = selected_library_ids(execution_plan);
    let selected_library_set = selected_library_ids
        .iter()
        .map(|entry| entry.as_str())
        .collect::<HashSet<_>>();
    let mut issues = Vec::new();

    issues.extend(validate_structure(&document));
    issues.extend(validate_style(&document, &packs));
    issues.extend(validate_semantic(&document, &packs, &selected_library_set)?);
    sort_artifact_issues(&mut issues);

    Ok(build_outcome(canonical_xml, issues, selected_library_ids))
}

fn pack_safe_fallback_hints(pack: &ShapeLibraryPack) -> Vec<String> {
    if !pack.safe_fallback_hints.is_empty() {
        return pack.safe_fallback_hints.clone();
    }

    if !pack.degrade_to.is_empty() {
        return pack.degrade_to.clone();
    }

    GENERIC_SAFE_FALLBACK_HINTS
        .iter()
        .map(|value| (*value).to_string())
        .collect::<Vec<_>>()
}

fn selected_library_ids(execution_plan: Option<&CapabilityPlanSnapshot>) -> Vec<String> {
    execution_plan
        .map(|plan| plan.selected_library_ids.clone())
        .unwrap_or_default()
}

fn build_outcome(
    canonical_xml: String,
    issues: Vec<DrawioArtifactValidationIssue>,
    selected_library_ids: Vec<String>,
) -> DrawioArtifactValidationOutcome {
    let failure_stage = issues.first().map(|issue| issue.stage.clone());
    let repair_message = if issues.is_empty() {
        String::new()
    } else {
        build_repair_message(&issues, &selected_library_ids)
    };

    DrawioArtifactValidationOutcome {
        valid: issues.is_empty(),
        canonical_xml,
        issues,
        repair_message,
        failure_stage,
        selected_libraries: selected_library_ids,
    }
}

fn build_issue(
    stage: AiArtifactFailureStage,
    cell_id: &str,
    key: &str,
    value: &str,
    pack_id: Option<String>,
    reason: &str,
    allowed_values: Vec<String>,
    fallback_values: Vec<String>,
    legal_candidates: Vec<String>,
) -> DrawioArtifactValidationIssue {
    DrawioArtifactValidationIssue {
        stage,
        cell_id: cell_id.to_string(),
        key: key.to_string(),
        value: value.to_string(),
        pack_id,
        reason: reason.to_string(),
        allowed_values,
        fallback_values,
        legal_candidates,
    }
}

fn sort_artifact_issues(issues: &mut Vec<DrawioArtifactValidationIssue>) {
    issues.sort_by(|left, right| {
        issue_stage_priority(&left.stage)
            .cmp(&issue_stage_priority(&right.stage))
            .then(left.cell_id.cmp(&right.cell_id))
            .then(left.key.cmp(&right.key))
            .then(left.reason.cmp(&right.reason))
    });
}

fn issue_stage_priority(stage: &AiArtifactFailureStage) -> u8 {
    match stage {
        AiArtifactFailureStage::Structure => 0,
        AiArtifactFailureStage::Style => 1,
        AiArtifactFailureStage::Semantic => 2,
    }
}

fn validate_structure(document: &Document<'_>) -> Vec<DrawioArtifactValidationIssue> {
    let mut issues = Vec::new();
    let root = document.root_element();
    if !root.has_tag_name("mxfile") {
        issues.push(build_issue(
            AiArtifactFailureStage::Structure,
            "",
            "root",
            root.tag_name().name(),
            None,
            "root-not-mxfile",
            Vec::new(),
            Vec::new(),
            vec!["Use <mxfile> as the top-level root element.".into()],
        ));
        return issues;
    }

    let diagrams = root
        .children()
        .filter(|node| node.is_element() && node.has_tag_name("diagram"))
        .collect::<Vec<_>>();
    if diagrams.is_empty() {
        issues.push(build_issue(
            AiArtifactFailureStage::Structure,
            "",
            "diagram",
            "",
            None,
            "missing-diagram",
            Vec::new(),
            Vec::new(),
            vec!["Include at least one <diagram> page inside <mxfile>.".into()],
        ));
        return issues;
    }

    let mut meaningful_cells = 0usize;
    for diagram in diagrams {
        let diagram_id = diagram.attribute("id").unwrap_or("");
        let Some(graph_model) = diagram
            .children()
            .find(|node| node.is_element() && node.has_tag_name("mxGraphModel"))
        else {
            issues.push(build_issue(
                AiArtifactFailureStage::Structure,
                diagram_id,
                "mxGraphModel",
                "",
                None,
                "missing-graph-model",
                Vec::new(),
                Vec::new(),
                vec!["Each <diagram> must contain one <mxGraphModel> element.".into()],
            ));
            continue;
        };
        let Some(root_node) = graph_model
            .children()
            .find(|node| node.is_element() && node.has_tag_name("root"))
        else {
            issues.push(build_issue(
                AiArtifactFailureStage::Structure,
                diagram_id,
                "root",
                "",
                None,
                "missing-root",
                Vec::new(),
                Vec::new(),
                vec!["Each <mxGraphModel> must contain a <root> element.".into()],
            ));
            continue;
        };

        let cells = root_node
            .children()
            .filter(|node| node.is_element() && node.has_tag_name("mxCell"))
            .collect::<Vec<_>>();
        let has_zero = cells
            .iter()
            .any(|cell| cell.attribute("id").unwrap_or("") == "0");
        let has_one = cells
            .iter()
            .any(|cell| cell.attribute("id").unwrap_or("") == "1");
        if !has_zero {
            issues.push(build_issue(
                AiArtifactFailureStage::Structure,
                diagram_id,
                "mxCell",
                "0",
                None,
                "missing-root-cell-zero",
                Vec::new(),
                Vec::new(),
                vec!["Include <mxCell id=\"0\"/> in the graph root.".into()],
            ));
        }
        if !has_one {
            issues.push(build_issue(
                AiArtifactFailureStage::Structure,
                diagram_id,
                "mxCell",
                "1",
                None,
                "missing-root-cell-one",
                Vec::new(),
                Vec::new(),
                vec!["Include <mxCell id=\"1\" parent=\"0\"/> in the graph root.".into()],
            ));
        }

        for cell in cells {
            let cell_id = cell.attribute("id").unwrap_or("");
            if cell_id != "0" && cell_id != "1" && cell_is_meaningful(cell) {
                meaningful_cells += 1;
            }

            if cell.attribute("vertex") == Some("1") {
                if cell.attribute("parent").unwrap_or("").trim().is_empty() {
                    issues.push(build_issue(
                        AiArtifactFailureStage::Structure,
                        cell_id,
                        "parent",
                        "",
                        None,
                        "missing-parent",
                        Vec::new(),
                        Vec::new(),
                        vec!["Every vertex cell needs a parent reference.".into()],
                    ));
                }
                match cell
                    .children()
                    .find(|node| node.is_element() && node.has_tag_name("mxGeometry"))
                {
                    Some(geometry) => {
                        for key in ["x", "y", "width", "height"] {
                            if geometry.attribute(key).is_none() {
                                issues.push(build_issue(
                                    AiArtifactFailureStage::Structure,
                                    cell_id,
                                    key,
                                    "",
                                    None,
                                    "missing-geometry-attribute",
                                    Vec::new(),
                                    Vec::new(),
                                    vec![format!("Vertex geometry must include {key}.")],
                                ));
                            }
                        }
                    }
                    None => issues.push(build_issue(
                        AiArtifactFailureStage::Structure,
                        cell_id,
                        "mxGeometry",
                        "",
                        None,
                        "missing-geometry",
                        Vec::new(),
                        Vec::new(),
                        vec!["Every vertex cell needs an <mxGeometry ... as=\"geometry\"/> child.".into()],
                    )),
                }
            }

            if cell.attribute("edge") == Some("1") {
                for key in ["parent", "source", "target"] {
                    if cell.attribute(key).unwrap_or("").trim().is_empty() {
                        issues.push(build_issue(
                            AiArtifactFailureStage::Structure,
                            cell_id,
                            key,
                            "",
                            None,
                            "missing-edge-reference",
                            Vec::new(),
                            Vec::new(),
                            vec![format!("Every edge cell needs a {key} reference.")],
                        ));
                    }
                }

                match cell
                    .children()
                    .find(|node| node.is_element() && node.has_tag_name("mxGeometry"))
                {
                    Some(geometry) => {
                        if geometry.attribute("relative").unwrap_or("") != "1" {
                            issues.push(build_issue(
                                AiArtifactFailureStage::Structure,
                                cell_id,
                                "relative",
                                geometry.attribute("relative").unwrap_or(""),
                                None,
                                "edge-geometry-not-relative",
                                Vec::new(),
                                Vec::new(),
                                vec!["Edge geometry should use relative=\"1\".".into()],
                            ));
                        }
                    }
                    None => issues.push(build_issue(
                        AiArtifactFailureStage::Structure,
                        cell_id,
                        "mxGeometry",
                        "",
                        None,
                        "missing-edge-geometry",
                        Vec::new(),
                        Vec::new(),
                        vec!["Every edge cell needs an <mxGeometry relative=\"1\" as=\"geometry\"/> child.".into()],
                    )),
                }
            }
        }
    }

    if meaningful_cells == 0 {
        issues.push(build_issue(
            AiArtifactFailureStage::Structure,
            "",
            "diagram",
            "",
            None,
            "empty-diagram",
            Vec::new(),
            Vec::new(),
            vec!["Return a non-empty diagram with at least one visible shape or connector.".into()],
        ));
    }

    issues
}

fn cell_is_meaningful(cell: roxmltree::Node<'_, '_>) -> bool {
    if cell.attribute("vertex") == Some("1") || cell.attribute("edge") == Some("1") {
        return true;
    }

    cell.children()
        .find(|node| node.is_element() && node.has_tag_name("mxGeometry"))
        .map(|geometry| {
            geometry
                .attribute("width")
                .and_then(|value| value.parse::<f64>().ok())
                .unwrap_or_default()
                > 0.0
                || geometry
                    .attribute("height")
                    .and_then(|value| value.parse::<f64>().ok())
                    .unwrap_or_default()
                    > 0.0
        })
        .unwrap_or(false)
}

fn validate_style(
    document: &Document<'_>,
    packs: &[ShapeLibraryPack],
) -> Vec<DrawioArtifactValidationIssue> {
    let mut issues = Vec::new();

    for node in document
        .descendants()
        .filter(|node| node.has_tag_name("mxCell"))
    {
        let cell_id = node.attribute("id").unwrap_or("").to_string();
        let style_map = parse_style_map(node.attribute("style").unwrap_or(""));
        let is_edge = node.attribute("edge") == Some("1");
        let is_vertex = node.attribute("vertex") == Some("1");

        if is_edge && style_map.contains_key("perimeter") {
            issues.push(build_issue(
                AiArtifactFailureStage::Style,
                cell_id.as_str(),
                "perimeter",
                style_map.get("perimeter").map(String::as_str).unwrap_or(""),
                None,
                "perimeter-not-valid-on-edge",
                Vec::new(),
                generic_style_fallbacks(),
                Vec::new(),
            ));
        }
        if is_vertex && style_map.contains_key("edgeStyle") {
            issues.push(build_issue(
                AiArtifactFailureStage::Style,
                cell_id.as_str(),
                "edgeStyle",
                style_map.get("edgeStyle").map(String::as_str).unwrap_or(""),
                None,
                "edge-style-not-valid-on-vertex",
                Vec::new(),
                generic_style_fallbacks(),
                Vec::new(),
            ));
        }

        for (key, value) in style_map {
            if DISALLOWED_STYLE_KEYS
                .iter()
                .any(|entry| entry.eq_ignore_ascii_case(key.as_str()))
            {
                issues.push(build_issue(
                    AiArtifactFailureStage::Style,
                    cell_id.as_str(),
                    key.as_str(),
                    value.as_str(),
                    None,
                    "style-key-not-supported",
                    Vec::new(),
                    generic_style_fallbacks(),
                    Vec::new(),
                ));
            }

            if key.eq_ignore_ascii_case("shape")
                && value.to_ascii_lowercase().starts_with("mxgraph.")
                && detect_pack_for_style_token(key.as_str(), value.as_str(), packs).is_none()
            {
                issues.push(build_issue(
                    AiArtifactFailureStage::Style,
                    cell_id.as_str(),
                    key.as_str(),
                    value.as_str(),
                    None,
                    "unknown-shape-prefix",
                    Vec::new(),
                    generic_style_fallbacks(),
                    Vec::new(),
                ));
            }

            if key.eq_ignore_ascii_case("image")
                && (value.starts_with("http://") || value.starts_with("https://"))
            {
                issues.push(build_issue(
                    AiArtifactFailureStage::Style,
                    cell_id.as_str(),
                    key.as_str(),
                    value.as_str(),
                    None,
                    "external-image-url-not-supported",
                    Vec::new(),
                    generic_style_fallbacks(),
                    Vec::new(),
                ));
            }
        }
    }

    issues
}

fn generic_style_fallbacks() -> Vec<String> {
    vec![
        "rectangle".into(),
        "rounded=1".into(),
        "swimlane".into(),
    ]
}

fn canonicalize_drawio_xml(xml: &str) -> Result<String, String> {
    let mut root = parse_drawio_root(xml)?;
    normalize_mxfile_structure(&mut root);
    normalize_drawio_styles(&mut root);

    let mut output = Vec::new();
    root.write_with_config(
        &mut output,
        EmitterConfig::new()
            .perform_indent(false)
            .write_document_declaration(false),
    )
    .map_err(|error| format!("Failed to serialize canonical draw.io XML: {error}"))?;
    String::from_utf8(output)
        .map_err(|error| format!("Canonical draw.io XML is not valid UTF-8: {error}"))
}

fn parse_drawio_root(xml: &str) -> Result<Element, String> {
    let root = Element::parse(xml.as_bytes())
        .map_err(|error| format!("Failed to parse draw.io XML: {error}"))?;

    match root.name.as_str() {
        "mxfile" => Ok(root),
        "diagram" => {
            let mut wrapped = Element::new("mxfile");
            wrapped
                .attributes
                .insert("compressed".to_string(), "false".to_string());
            wrapped.children.push(XMLNode::Element(root));
            Ok(wrapped)
        }
        "mxGraphModel" => {
            let mut diagram = default_diagram("page-1", "Page-1");
            diagram.children = vec![XMLNode::Element(root)];
            let mut wrapped = Element::new("mxfile");
            wrapped
                .attributes
                .insert("compressed".to_string(), "false".to_string());
            wrapped.children.push(XMLNode::Element(diagram));
            Ok(wrapped)
        }
        "root" => {
            let mut graph_model = Element::new("mxGraphModel");
            graph_model.children.push(XMLNode::Element(root));
            let mut diagram = default_diagram("page-1", "Page-1");
            diagram.children = vec![XMLNode::Element(graph_model)];
            let mut wrapped = Element::new("mxfile");
            wrapped
                .attributes
                .insert("compressed".to_string(), "false".to_string());
            wrapped.children.push(XMLNode::Element(diagram));
            Ok(wrapped)
        }
        other => Err(format!("Unsupported draw.io root element \"{other}\".")),
    }
}

fn normalize_mxfile_structure(root: &mut Element) {
    if root.attributes.get("compressed").map(|value| value.trim()).unwrap_or("").is_empty() {
        root.attributes
            .insert("compressed".to_string(), "false".to_string());
    }

    if child_indices(root, "diagram").is_empty() {
        root.children
            .push(XMLNode::Element(default_diagram("page-1", "Page-1")));
    }

    for (index, child_index) in child_indices(root, "diagram").into_iter().enumerate() {
        if let Some(diagram) = child_element_mut(root, child_index) {
            normalize_diagram(diagram, index);
        }
    }
}

fn normalize_diagram(diagram: &mut Element, index: usize) {
    if diagram
        .attributes
        .get("id")
        .map(|value| value.trim())
        .unwrap_or("")
        .is_empty()
    {
        diagram
            .attributes
            .insert("id".to_string(), format!("page-{}", index + 1));
    }
    if diagram
        .attributes
        .get("name")
        .map(|value| value.trim())
        .unwrap_or("")
        .is_empty()
    {
        diagram
            .attributes
            .insert("name".to_string(), format!("Page-{}", index + 1));
    }

    let graph_index = child_indices(diagram, "mxGraphModel").into_iter().next();
    let graph_index = match graph_index {
        Some(child_index) => child_index,
        None => {
            diagram
                .children
                .push(XMLNode::Element(default_graph_model()));
            diagram.children.len() - 1
        }
    };

    if let Some(graph_model) = child_element_mut(diagram, graph_index) {
        normalize_graph_model(graph_model);
    }
}

fn normalize_graph_model(graph_model: &mut Element) {
    let root_index = child_indices(graph_model, "root").into_iter().next();
    let root_index = match root_index {
        Some(child_index) => child_index,
        None => {
            graph_model.children.push(XMLNode::Element(default_root()));
            graph_model.children.len() - 1
        }
    };

    if let Some(root) = child_element_mut(graph_model, root_index) {
        normalize_root(root);
    }
}

fn normalize_root(root: &mut Element) {
    if !has_root_cell(root, "0") {
        root.children.push(XMLNode::Element(root_cell_zero()));
    }
    if !has_root_cell(root, "1") {
        root.children.push(XMLNode::Element(root_cell_one()));
    }

    for child in root.children.iter_mut() {
        let XMLNode::Element(cell) = child else {
            continue;
        };
        if cell.name != "mxCell" {
            continue;
        }
        if cell.attributes.get("id").map(String::as_str) == Some("1") {
            cell.attributes
                .insert("parent".to_string(), "0".to_string());
        }
    }
}

fn normalize_drawio_styles(element: &mut Element) {
    if element.name == "mxCell" {
        normalize_mxcell_style(element);
    }

    for child in element.children.iter_mut() {
        if let XMLNode::Element(next) = child {
            normalize_drawio_styles(next);
        }
    }
}

fn normalize_mxcell_style(cell: &mut Element) {
    let mut style_map = parse_style_map(cell.attributes.get("style").map(String::as_str).unwrap_or(""));
    let is_vertex = cell.attributes.get("vertex").map(String::as_str) == Some("1");
    let is_edge = cell.attributes.get("edge").map(String::as_str) == Some("1");

    if let Some(value) = cell.attributes.get_mut("value") {
        if value.contains("<br/>") || value.contains("<br />") {
            *value = value.replace("<br/>", "<br>").replace("<br />", "<br>");
            style_map.entry("html".to_string()).or_insert_with(|| "1".to_string());
            style_map
                .entry("whiteSpace".to_string())
                .or_insert_with(|| "wrap".to_string());
        }
    }

    if is_vertex {
        style_map
            .entry("whiteSpace".to_string())
            .or_insert_with(|| "wrap".to_string());
    }
    if is_edge {
        style_map
            .entry("html".to_string())
            .or_insert_with(|| "1".to_string());
        style_map
            .entry("edgeStyle".to_string())
            .or_insert_with(|| "orthogonalEdgeStyle".to_string());
        style_map
            .entry("rounded".to_string())
            .or_insert_with(|| "0".to_string());
        style_map
            .entry("orthogonalLoop".to_string())
            .or_insert_with(|| "1".to_string());
        style_map
            .entry("jettySize".to_string())
            .or_insert_with(|| "auto".to_string());
    }

    let next_style = serialize_style_map(&style_map);
    if next_style.is_empty() {
        cell.attributes.remove("style");
    } else {
        cell.attributes.insert("style".to_string(), next_style);
    }
}

fn serialize_style_map(style_map: &HashMap<String, String>) -> String {
    let mut entries = style_map
        .iter()
        .filter_map(|(key, value)| {
            let key = key.trim();
            let value = value.trim();
            if key.is_empty() || value.is_empty() {
                None
            } else {
                Some((key.to_string(), value.to_string()))
            }
        })
        .collect::<Vec<_>>();
    entries.sort_by(|left, right| left.0.cmp(&right.0));
    entries
        .into_iter()
        .map(|(key, value)| format!("{key}={value}"))
        .collect::<Vec<_>>()
        .join(";")
}

fn child_indices(element: &Element, name: &str) -> Vec<usize> {
    element
        .children
        .iter()
        .enumerate()
        .filter_map(|(index, child)| match child {
            XMLNode::Element(element) if element.name == name => Some(index),
            _ => None,
        })
        .collect::<Vec<_>>()
}

fn child_element_mut(element: &mut Element, index: usize) -> Option<&mut Element> {
    match element.children.get_mut(index) {
        Some(XMLNode::Element(child)) => Some(child),
        _ => None,
    }
}

fn has_root_cell(root: &Element, cell_id: &str) -> bool {
    root.children.iter().any(|child| match child {
        XMLNode::Element(cell) if cell.name == "mxCell" => {
            cell.attributes.get("id").map(String::as_str) == Some(cell_id)
        }
        _ => false,
    })
}

fn default_diagram(id: &str, name: &str) -> Element {
    let mut diagram = Element::new("diagram");
    diagram.attributes.insert("id".to_string(), id.to_string());
    diagram
        .attributes
        .insert("name".to_string(), name.to_string());
    diagram.children.push(XMLNode::Element(default_graph_model()));
    diagram
}

fn default_graph_model() -> Element {
    let mut graph_model = Element::new("mxGraphModel");
    graph_model.children.push(XMLNode::Element(default_root()));
    graph_model
}

fn default_root() -> Element {
    let mut root = Element::new("root");
    root.children.push(XMLNode::Element(root_cell_zero()));
    root.children.push(XMLNode::Element(root_cell_one()));
    root
}

fn root_cell_zero() -> Element {
    let mut cell = Element::new("mxCell");
    cell.attributes.insert("id".to_string(), "0".to_string());
    cell
}

fn root_cell_one() -> Element {
    let mut cell = Element::new("mxCell");
    cell.attributes.insert("id".to_string(), "1".to_string());
    cell.attributes
        .insert("parent".to_string(), "0".to_string());
    cell
}

fn validate_semantic(
    document: &Document<'_>,
    packs: &[ShapeLibraryPack],
    selected_library_set: &HashSet<&str>,
) -> Result<Vec<DrawioArtifactValidationIssue>, String> {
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
            if let Some(issue) = validate_semantic_token(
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
    Ok(issues)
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

fn validate_semantic_token(
    cell_id: &str,
    key: &str,
    value: &str,
    pack: &ShapeLibraryPack,
    selected_library_set: &HashSet<&str>,
) -> Result<Option<DrawioArtifactValidationIssue>, String> {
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

    Ok(reason.map(|reason| {
        build_issue(
            AiArtifactFailureStage::Semantic,
            cell_id,
            key,
            value,
            Some(pack.id.clone()),
            reason.as_str(),
            allowed_values.clone(),
            pack_safe_fallback_hints(pack),
            suggest_legal_candidates(key, value, &allowed_values),
        )
    }))
}

fn build_repair_message(
    issues: &[DrawioArtifactValidationIssue],
    selected_library_ids: &[String],
) -> String {
    let headline = match issues
        .first()
        .map(|issue| issue.stage.clone())
        .unwrap_or(AiArtifactFailureStage::Semantic)
    {
        AiArtifactFailureStage::Structure => {
            "The previous draw.io draft failed structural validation. Repair the document skeleton first while preserving the requested intent."
        }
        AiArtifactFailureStage::Style => {
            "The previous draw.io draft failed style validation. Replace unsupported styling before adding more detail."
        }
        AiArtifactFailureStage::Semantic => {
            "The previous draw.io draft failed registry-aware semantic validation. Keep valid layout, but stop using illegal vendor-specific tokens."
        }
    };
    let mut lines = vec![headline.to_string()];

    for issue in issues {
        lines.push(format!(
            "- [{}] Cell {} has illegal {}=\"{}\"{} because {}.",
            match issue.stage {
                AiArtifactFailureStage::Structure => "structure",
                AiArtifactFailureStage::Style => "style",
                AiArtifactFailureStage::Semantic => "semantic",
            },
            if issue.cell_id.trim().is_empty() {
                "(unknown)"
            } else {
                issue.cell_id.as_str()
            },
            issue.key,
            issue.value,
            issue
                .pack_id
                .as_ref()
                .map(|pack_id| format!(" for {pack_id}"))
                .unwrap_or_default(),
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
        "Repair the XML without prose, preserve valid geometry and connections, and make the smallest safe fix that keeps the diagram editable."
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
    use super::{
        canonicalize_drawio_xml, get_shape_library_detail, hydrate_shape_library_pack,
        hydrated_builtin_shape_library_packs, validate_drawio_artifact,
        validate_drawio_semantics,
    };
    use crate::ai::builtins::builtin_shape_library_packs;
    use crate::ai::capability::{
        AiAction, AiArtifactFailureStage, AiDrawioArtifactValidationResult,
        AiExecutionSelectionMode, AiExecutionStage, AiTool, CapabilityPlanSnapshot,
        GetAiShapeLibraryDetailPayload,
    };
    use serde::Deserialize;
    use std::fs;
    use std::path::{Path, PathBuf};

    #[derive(Debug, Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct DrawioFixtureExpectation {
        valid: bool,
        failure_stage: Option<String>,
        has_canonical_xml: bool,
        issue_reasons: Vec<String>,
        repair_message_keywords: Vec<String>,
    }

    #[derive(Debug, Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct DrawioFixtureSpec {
        #[serde(default)]
        selected_library_ids: Vec<String>,
        expected: DrawioFixtureExpectation,
        #[serde(default)]
        repaired_expected: Option<DrawioFixtureExpectation>,
    }

    #[derive(Debug)]
    struct DrawioFixtureCase {
        name: String,
        selected_library_ids: Vec<String>,
        input_xml: String,
        expected: DrawioFixtureExpectation,
        repaired_xml: Option<String>,
        repaired_expected: Option<DrawioFixtureExpectation>,
    }

    fn drawio_fixture_root() -> PathBuf {
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/ai/drawio")
    }

    fn collect_fixture_specs(dir: &Path, files: &mut Vec<PathBuf>) {
        let entries = fs::read_dir(dir).unwrap_or_else(|error| {
            panic!("Failed to read draw.io fixture directory {}: {error}", dir.display())
        });
        for entry in entries {
            let path = entry.unwrap().path();
            if path.is_dir() {
                collect_fixture_specs(path.as_path(), files);
            } else if path.file_name().and_then(|value| value.to_str()) == Some("fixture.json") {
                files.push(path);
            }
        }
    }

    fn load_drawio_fixture_cases() -> Vec<DrawioFixtureCase> {
        let mut files = Vec::new();
        collect_fixture_specs(drawio_fixture_root().as_path(), &mut files);
        files.sort();

        files
            .into_iter()
            .map(|fixture_path| {
                let case_dir = fixture_path.parent().unwrap();
                let spec = serde_json::from_str::<DrawioFixtureSpec>(
                    fs::read_to_string(&fixture_path)
                        .unwrap_or_else(|error| {
                            panic!(
                                "Failed to read draw.io fixture spec {}: {error}",
                                fixture_path.display()
                            )
                        })
                        .as_str(),
                )
                .unwrap_or_else(|error| {
                    panic!(
                        "Failed to parse draw.io fixture spec {}: {error}",
                        fixture_path.display()
                    )
                });

                let input_xml = fs::read_to_string(case_dir.join("input.xml")).unwrap_or_else(
                    |error| {
                        panic!(
                            "Failed to read draw.io fixture input {}: {error}",
                            case_dir.join("input.xml").display()
                        )
                    },
                );
                let repaired_path = case_dir.join("repaired.xml");
                let repaired_xml = if repaired_path.exists() {
                    Some(fs::read_to_string(&repaired_path).unwrap_or_else(|error| {
                        panic!(
                            "Failed to read draw.io repaired fixture {}: {error}",
                            repaired_path.display()
                        )
                    }))
                } else {
                    None
                };

                DrawioFixtureCase {
                    name: case_dir
                        .strip_prefix(drawio_fixture_root())
                        .unwrap()
                        .display()
                        .to_string(),
                    selected_library_ids: spec.selected_library_ids,
                    input_xml,
                    expected: spec.expected,
                    repaired_xml,
                    repaired_expected: spec.repaired_expected,
                }
            })
            .collect::<Vec<_>>()
    }

    fn fixture_execution_plan(selected_library_ids: &[String]) -> CapabilityPlanSnapshot {
        CapabilityPlanSnapshot {
            capability_plan_id: "fixture-plan".into(),
            snapshot_hash: "fixture-hash".into(),
            tool: AiTool::Drawio,
            action: AiAction::Create,
            stage: AiExecutionStage::Generate,
            selection_mode: AiExecutionSelectionMode::Auto,
            selected_package_ids: Vec::new(),
            selected_primary_package_ids: Vec::new(),
            selected_auxiliary_package_ids: Vec::new(),
            selected_library_ids: selected_library_ids.to_vec(),
            reason: Vec::new(),
            compiled_protocol_profile: "drawio-v1-guardrails".into(),
            compiled_prompt_profile_version: "skill-package-registry-v1".into(),
            created_at: 0,
        }
    }

    fn parse_fixture_failure_stage(value: Option<&str>) -> Option<AiArtifactFailureStage> {
        match value {
            Some("structure") => Some(AiArtifactFailureStage::Structure),
            Some("style") => Some(AiArtifactFailureStage::Style),
            Some("semantic") => Some(AiArtifactFailureStage::Semantic),
            Some(other) => panic!("Unsupported fixture failure stage: {other}"),
            None => None,
        }
    }

    fn issue_reason_set(result: &AiDrawioArtifactValidationResult) -> Vec<String> {
        let mut reasons = result
            .issues
            .iter()
            .map(|issue| issue.reason.clone())
            .collect::<Vec<_>>();
        reasons.sort();
        reasons.dedup();
        reasons
    }

    fn assert_fixture_result(
        case_name: &str,
        selected_library_ids: &[String],
        result: &AiDrawioArtifactValidationResult,
        expected: &DrawioFixtureExpectation,
    ) {
        assert_eq!(result.valid, expected.valid, "{case_name}: valid mismatch");
        assert_eq!(
            result.failure_stage,
            parse_fixture_failure_stage(expected.failure_stage.as_deref()),
            "{case_name}: failure stage mismatch"
        );
        assert_eq!(
            issue_reason_set(result),
            {
                let mut reasons = expected.issue_reasons.clone();
                reasons.sort();
                reasons.dedup();
                reasons
            },
            "{case_name}: issue reason set mismatch"
        );
        assert_eq!(
            result.selected_libraries,
            selected_library_ids,
            "{case_name}: selected library ids mismatch"
        );
        if expected.has_canonical_xml {
            assert!(
                !result.canonical_xml.trim().is_empty(),
                "{case_name}: canonical xml should be present"
            );
            let execution_plan = fixture_execution_plan(selected_library_ids);
            let stable_result =
                validate_drawio_artifact(result.canonical_xml.as_str(), Some(&execution_plan))
                    .unwrap();
            assert_eq!(
                result.canonical_xml, stable_result.canonical_xml,
                "{case_name}: canonical xml should be stable across repeated validation"
            );
        } else {
            assert!(
                result.canonical_xml.trim().is_empty(),
                "{case_name}: canonical xml should be empty"
            );
        }

        let repair_message = result.repair_message.to_ascii_lowercase();
        for keyword in &expected.repair_message_keywords {
            assert!(
                repair_message.contains(keyword.to_ascii_lowercase().as_str()),
                "{case_name}: missing repair keyword {keyword}"
            );
        }
    }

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
            Some(&CapabilityPlanSnapshot {
                capability_plan_id: "plan-1".into(),
                snapshot_hash: "hash-1".into(),
                tool: AiTool::Drawio,
                action: AiAction::Create,
                stage: AiExecutionStage::Generate,
                selection_mode: AiExecutionSelectionMode::Auto,
                selected_package_ids: Vec::new(),
                selected_primary_package_ids: Vec::new(),
                selected_auxiliary_package_ids: Vec::new(),
                selected_library_ids: Vec::new(),
                reason: Vec::new(),
                compiled_protocol_profile: "drawio-v1-guardrails".into(),
                compiled_prompt_profile_version: "skill-package-registry-v1".into(),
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

    #[test]
    fn canonicalizes_drawio_xml_stably() {
        let input = "<mxGraphModel><root><mxCell id=\"0\"/><mxCell id=\"2\" parent=\"1\" value=\"Line 1&lt;br/&gt;Line 2\" style=\"rounded=1;\" vertex=\"1\"><mxGeometry x=\"40\" y=\"20\" width=\"120\" height=\"60\" as=\"geometry\"/></mxCell><mxCell id=\"3\" edge=\"1\" parent=\"1\" source=\"2\" target=\"2\" style=\"endArrow=block;\"><mxGeometry relative=\"1\" as=\"geometry\"/></mxCell></root></mxGraphModel>";

        let first = canonicalize_drawio_xml(input).unwrap();
        let second = canonicalize_drawio_xml(first.as_str()).unwrap();

        assert_eq!(first, second);
        assert!(first.contains("<mxfile"));
        assert!(first.contains("html=1"));
        assert!(first.contains("whiteSpace=wrap"));
        assert!(first.contains("edgeStyle=orthogonalEdgeStyle"));
    }

    #[test]
    fn canonicalizes_missing_skeleton_before_reporting_empty_diagram() {
        let result =
            validate_drawio_artifact("<mxfile><diagram id=\"page-1\"/></mxfile>", None).unwrap();

        assert!(!result.valid);
        assert_eq!(result.failure_stage, Some(crate::ai::capability::AiArtifactFailureStage::Structure));
        assert!(result.canonical_xml.contains("<mxGraphModel>"));
        assert!(result.canonical_xml.contains("<root>"));
        assert!(result.canonical_xml.contains("<mxCell id=\"0\""));
        assert!(result.canonical_xml.contains("<mxCell id=\"1\" parent=\"0\""));
    }

    #[test]
    fn reports_structure_failures_for_broken_edges() {
        let result = validate_drawio_artifact(
            "<mxfile><diagram id=\"page-1\"><mxGraphModel><root><mxCell id=\"0\"/><mxCell id=\"1\" parent=\"0\"/><mxCell id=\"2\" value=\"A\" vertex=\"1\" parent=\"1\"><mxGeometry x=\"0\" y=\"0\" width=\"100\" height=\"40\" as=\"geometry\"/></mxCell><mxCell id=\"3\" edge=\"1\" parent=\"1\" source=\"2\"><mxGeometry relative=\"1\" as=\"geometry\"/></mxCell></root></mxGraphModel></diagram></mxfile>",
            None,
        )
        .unwrap();

        assert!(!result.valid);
        assert_eq!(
            result.failure_stage,
            Some(crate::ai::capability::AiArtifactFailureStage::Structure)
        );
        assert!(result
            .issues
            .iter()
            .any(|issue| issue.reason == "missing-edge-reference" && issue.key == "target"));
    }

    #[test]
    fn reports_style_failures_for_unknown_vendor_prefixes() {
        let result = validate_drawio_artifact(
            "<mxfile><diagram id=\"page-1\"><mxGraphModel><root><mxCell id=\"0\"/><mxCell id=\"1\" parent=\"0\"/><mxCell id=\"2\" value=\"A\" vertex=\"1\" parent=\"1\" style=\"shape=mxgraph.unknown.service;\"><mxGeometry x=\"0\" y=\"0\" width=\"100\" height=\"40\" as=\"geometry\"/></mxCell></root></mxGraphModel></diagram></mxfile>",
            None,
        )
        .unwrap();

        assert!(!result.valid);
        assert_eq!(
            result.failure_stage,
            Some(crate::ai::capability::AiArtifactFailureStage::Style)
        );
        assert!(result
            .issues
            .iter()
            .any(|issue| issue.reason == "unknown-shape-prefix"));
    }

    #[test]
    fn reports_semantic_failures_for_unselected_vendor_tokens() {
        let result = validate_drawio_artifact(
            "<mxfile><diagram id=\"page-1\"><mxGraphModel><root><mxCell id=\"0\"/><mxCell id=\"1\" parent=\"0\"/><mxCell id=\"2\" parent=\"1\" vertex=\"1\" style=\"shape=mxgraph.aws4.resourceIcon;resIcon=mxgraph.aws4.lambda;\"><mxGeometry x=\"0\" y=\"0\" width=\"120\" height=\"60\" as=\"geometry\"/></mxCell></root></mxGraphModel></diagram></mxfile>",
            Some(&CapabilityPlanSnapshot {
                capability_plan_id: "plan-1".into(),
                snapshot_hash: "hash-1".into(),
                tool: AiTool::Drawio,
                action: AiAction::Create,
                stage: AiExecutionStage::Generate,
                selection_mode: AiExecutionSelectionMode::Auto,
                selected_package_ids: Vec::new(),
                selected_primary_package_ids: Vec::new(),
                selected_auxiliary_package_ids: Vec::new(),
                selected_library_ids: Vec::new(),
                reason: Vec::new(),
                compiled_protocol_profile: "drawio-v1-guardrails".into(),
                compiled_prompt_profile_version: "skill-package-registry-v1".into(),
                created_at: 0,
            }),
        )
        .unwrap();

        assert!(!result.valid);
        assert_eq!(
            result.failure_stage,
            Some(crate::ai::capability::AiArtifactFailureStage::Semantic)
        );
        assert!(result
            .issues
            .iter()
            .any(|issue| issue.reason == "library-not-selected"));
    }

    #[test]
    fn builds_repair_message_with_structure_before_semantic() {
        let result = validate_drawio_artifact(
            "<mxfile><diagram id=\"page-1\"><mxGraphModel><root><mxCell id=\"0\"/><mxCell id=\"1\" parent=\"0\"/><mxCell id=\"2\" parent=\"1\" vertex=\"1\" style=\"shape=mxgraph.aws4.resourceIcon;resIcon=mxgraph.aws4.lambda;\"/></root></mxGraphModel></diagram></mxfile>",
            Some(&CapabilityPlanSnapshot {
                capability_plan_id: "plan-1".into(),
                snapshot_hash: "hash-1".into(),
                tool: AiTool::Drawio,
                action: AiAction::Create,
                stage: AiExecutionStage::Generate,
                selection_mode: AiExecutionSelectionMode::Auto,
                selected_package_ids: Vec::new(),
                selected_primary_package_ids: Vec::new(),
                selected_auxiliary_package_ids: Vec::new(),
                selected_library_ids: Vec::new(),
                reason: Vec::new(),
                compiled_protocol_profile: "drawio-v1-guardrails".into(),
                compiled_prompt_profile_version: "skill-package-registry-v1".into(),
                created_at: 0,
            }),
        )
        .unwrap();

        let structure_index = result.repair_message.find("[structure]").unwrap();
        let semantic_index = result.repair_message.find("[semantic]").unwrap();

        assert!(result
            .repair_message
            .contains("failed structural validation"));
        assert!(structure_index < semantic_index);
    }

    #[test]
    fn fixture_corpus_validates_drawio_artifacts_consistently() {
        let cases = load_drawio_fixture_cases();
        assert!(!cases.is_empty(), "draw.io fixture corpus should not be empty");

        for case in cases
            .iter()
            .filter(|case| case.repaired_expected.is_none())
        {
            let execution_plan = fixture_execution_plan(&case.selected_library_ids);
            let result =
                validate_drawio_artifact(case.input_xml.as_str(), Some(&execution_plan)).unwrap();
            assert_fixture_result(
                case.name.as_str(),
                &case.selected_library_ids,
                &result,
                &case.expected,
            );
        }
    }

    #[test]
    fn repair_fixture_corpus_revalidates_successfully() {
        for case in load_drawio_fixture_cases()
            .into_iter()
            .filter(|case| case.repaired_expected.is_some())
        {
            let execution_plan = fixture_execution_plan(&case.selected_library_ids);
            let initial_result =
                validate_drawio_artifact(case.input_xml.as_str(), Some(&execution_plan)).unwrap();
            assert_fixture_result(
                case.name.as_str(),
                &case.selected_library_ids,
                &initial_result,
                &case.expected,
            );

            let repaired_xml = case
                .repaired_xml
                .as_deref()
                .unwrap_or_else(|| panic!("{} is missing repaired.xml", case.name));
            let repaired_expected = case
                .repaired_expected
                .as_ref()
                .unwrap_or_else(|| panic!("{} is missing repairedExpected", case.name));
            let repaired_result =
                validate_drawio_artifact(repaired_xml, Some(&execution_plan)).unwrap();
            assert_fixture_result(
                case.name.as_str(),
                &case.selected_library_ids,
                &repaired_result,
                repaired_expected,
            );
        }
    }

    #[test]
    fn repair_fixture_corpus_covers_structure_style_and_semantic_failures() {
        let mut covered = std::collections::HashSet::new();
        for case in load_drawio_fixture_cases()
            .into_iter()
            .filter(|case| case.repaired_expected.is_some())
        {
            if let Some(stage) = case.expected.failure_stage.as_deref() {
                covered.insert(stage.to_string());
            }
        }

        assert!(covered.contains("structure"));
        assert!(covered.contains("style"));
        assert!(covered.contains("semantic"));
    }

    #[test]
    fn builtin_drawio_shape_library_packs_have_required_hydrated_metadata() {
        let packs = hydrated_builtin_shape_library_packs(Some(&AiTool::Drawio)).unwrap();
        assert!(!packs.is_empty());

        for pack in packs {
            assert!(pack.source_revision.as_deref().unwrap_or("").trim().len() > 0);
            assert!(pack.extracted_at.as_deref().unwrap_or("").trim().len() > 0);
            assert!(!pack.safe_fallback_hints.is_empty());
            assert!(pack.coverage_metadata.is_some());
        }
    }
}
