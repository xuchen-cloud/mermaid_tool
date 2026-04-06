const MERMAID_DECLARATION_PATTERN =
  /^\s*(?:flowchart|graph|sequenceDiagram|classDiagram|stateDiagram(?:-v2)?|erDiagram|journey|gantt|pie(?:\s+showData)?|mindmap|timeline|quadrantChart|requirementDiagram|gitGraph|C4Context|C4Container|C4Component|C4Dynamic|C4Deployment|architecture-beta|packet-beta|xychart-beta|kanban|block-beta|sankey-beta)\b/i;
const FLOWCHART_DECLARATION_PATTERN = /^\s*(?:flowchart|graph)\b/i;

/**
 * @typedef {import("@/types/workbench").AiExecutionStage} AiExecutionStage
 * @typedef {import("@/types/workbench").GenerateAiMermaidPayload} GenerateAiMermaidPayload
 * @typedef {import("@/types/workbench").GenerateAiDrawioPayload} GenerateAiDrawioPayload
 * @typedef {import("@/types/workbench").GenerateAiMindmapPayload} GenerateAiMindmapPayload
 */

export function normalizeAiBaseUrl(value) {
  return String(value ?? "").trim().replace(/\/+$/u, "");
}

export function sanitizeAiMermaidText(value) {
  let text = String(value ?? "").trim();
  if (!text) {
    return "";
  }

  const fencedMatch = text.match(/```(?:mermaid)?\s*([\s\S]*?)```/iu);
  if (fencedMatch?.[1]) {
    text = fencedMatch[1].trim();
  }

  const lines = text.split(/\r?\n/u);
  const startIndex = lines.findIndex((line) => MERMAID_DECLARATION_PATTERN.test(line));
  if (startIndex > 0) {
    text = lines.slice(startIndex).join("\n").trim();
  }

  return normalizeAiMermaidCompatibility(text);
}

export function findMermaidSourceStartIndex(value) {
  const text = String(value ?? "");
  const match = /(^|\n)\s*(?:flowchart|graph|sequenceDiagram|classDiagram|stateDiagram(?:-v2)?|erDiagram|journey|gantt|pie(?:\s+showData)?|mindmap|timeline|quadrantChart|requirementDiagram|gitGraph|C4Context|C4Container|C4Component|C4Dynamic|C4Deployment|architecture-beta|packet-beta|xychart-beta|kanban|block-beta|sankey-beta)\b/im.exec(
    text
  );
  if (!match) {
    return -1;
  }

  const prefix = match[1] ?? "";
  return (match.index ?? 0) + prefix.length;
}

export function sanitizeAiDrawioXml(value) {
  let text = String(value ?? "").trim();
  if (!text) {
    return "";
  }

  const fencedMatch = text.match(/```(?:xml|drawio)?\s*([\s\S]*?)```/iu);
  if (fencedMatch?.[1]) {
    text = fencedMatch[1].trim();
  }

  const startIndex = text.indexOf("<mxfile");
  if (startIndex >= 0) {
    text = text.slice(startIndex).trim();
  }

  const endIndex = text.lastIndexOf("</mxfile>");
  if (endIndex >= 0) {
    text = text.slice(0, endIndex + "</mxfile>".length).trim();
  }

  return text;
}

export function normalizeAiDrawioXmlProposal(value) {
  const xml = sanitizeAiDrawioXml(value);
  if (!xml) {
    return "";
  }

  const parser = new DOMParser();
  const document = parser.parseFromString(xml, "application/xml");
  if (document.querySelector("parsererror")) {
    return xml;
  }

  const cells = Array.from(document.querySelectorAll("mxCell"));
  for (const cell of cells) {
    const styleMap = parseDrawioStyleMap(cell.getAttribute("style") ?? "");
    const isVertex = cell.getAttribute("vertex") === "1";
    const isEdge = cell.getAttribute("edge") === "1";
    const value = cell.getAttribute("value");

    if (typeof value === "string" && /<\s*br\s*\/?>/iu.test(value)) {
      cell.setAttribute("value", value.replace(/<\s*br\s*\/?>/giu, "<br>"));
      styleMap.html = "1";
      styleMap.whiteSpace ||= "wrap";
    }

    if (isVertex) {
      styleMap.whiteSpace ||= "wrap";
    }

    if (isEdge) {
      styleMap.html ||= "1";
      styleMap.edgeStyle ||= "orthogonalEdgeStyle";
      styleMap.rounded ||= "0";
      styleMap.orthogonalLoop ||= "1";
      styleMap.jettySize ||= "auto";
    }

    const nextStyle = serializeDrawioStyleMap(styleMap);
    if (nextStyle) {
      cell.setAttribute("style", nextStyle);
    }
  }

  return new XMLSerializer().serializeToString(document);
}

export function sanitizeAiMindmapMarkdown(value) {
  let text = String(value ?? "").trim();
  if (!text) {
    return "";
  }

  const fencedMatch = text.match(/```(?:markdown|md)?\s*([\s\S]*?)```/iu);
  if (fencedMatch?.[1]) {
    text = fencedMatch[1].trim();
  }

  const lines = text.split(/\r?\n/u);
  const startIndex = lines.findIndex((line) => {
    const trimmed = line.trim();
    return (
      trimmed.startsWith("#") ||
      trimmed.startsWith("- ") ||
      trimmed.startsWith("* ") ||
      /^\d+\.\s/u.test(trimmed)
    );
  });

  if (startIndex > 0) {
    text = lines.slice(startIndex).join("\n").trim();
  }

  return text.replace(/\r\n/g, "\n");
}

export function normalizeAiMermaidCompatibility(value) {
  const text = String(value ?? "").trim();
  if (!text) {
    return "";
  }

  if (!FLOWCHART_DECLARATION_PATTERN.test(text)) {
    return text;
  }

  return text
    .split(/\r?\n/u)
    .map((line, index) => (index === 0 ? line : normalizeFlowchartNodeLabels(line)))
    .join("\n");
}

function parseDrawioStyleMap(style) {
  return String(style ?? "")
    .split(";")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .reduce((accumulator, entry) => {
      const [key, ...rest] = entry.split("=");
      if (!key) {
        return accumulator;
      }

      accumulator[key] = rest.join("=").trim();
      return accumulator;
    }, {});
}

function serializeDrawioStyleMap(styleMap) {
  return Object.entries(styleMap)
    .filter(([, value]) => String(value ?? "").trim())
    .map(([key, value]) => `${key}=${String(value).trim()}`)
    .join(";");
}

export function hasMeaningfulDiagram(source, sampleCode = "") {
  const normalizedSource = String(source ?? "").trim();
  if (!normalizedSource) {
    return false;
  }

  const normalizedSample = String(sampleCode ?? "").trim();
  return !normalizedSample || normalizedSource !== normalizedSample;
}

export function resolveAiActionMode(source) {
  return String(source ?? "").trim() ? "modify" : "new";
}

export function validateAiSettingsDraft(draft) {
  const enabled = Boolean(draft?.enabled);
  const normalized = {
    enabled,
    baseUrl: normalizeAiBaseUrl(draft?.baseUrl),
    model: String(draft?.model ?? "").trim(),
    systemPromptTemplate: String(draft?.systemPromptTemplate ?? "").trim(),
    userPromptTemplate: String(draft?.userPromptTemplate ?? "").trim(),
    drawioSystemPromptTemplate: String(draft?.drawioSystemPromptTemplate ?? "").trim(),
    drawioUserPromptTemplate: String(draft?.drawioUserPromptTemplate ?? "").trim(),
    mindmapSystemPromptTemplate: String(draft?.mindmapSystemPromptTemplate ?? "").trim(),
    mindmapUserPromptTemplate: String(draft?.mindmapUserPromptTemplate ?? "").trim(),
    token: String(draft?.token ?? "").trim(),
    tokenConfigured: Boolean(draft?.tokenConfigured),
    clearToken: Boolean(draft?.clearToken)
  };
  const missing = [];

  if (enabled && !normalized.baseUrl) {
    missing.push("baseUrl");
  }

  if (enabled && !normalized.model) {
    missing.push("model");
  }

  const hasTokenAfterSave =
    Boolean(normalized.token) || (normalized.tokenConfigured && !normalized.clearToken);

  if (enabled && !hasTokenAfterSave) {
    missing.push("token");
  }

  return {
    ...normalized,
    valid: missing.length === 0,
    missing
  };
}

/**
 * @param {{
 *   prompt: string;
 *   mode: "merge" | "new";
 *   currentCode?: string | null;
 *   previousCode?: string | null;
 *   validationError?: string | null;
 *   inputSourceIds?: string[] | null;
 *   requestToken?: number | null;
 *   executionPlanId?: string | null;
 *   executionSnapshotHash?: string | null;
 *   executionStage?: AiExecutionStage | null;
 * }} options
 * @returns {GenerateAiMermaidPayload}
 */
export function buildAiRequestPayload({
  prompt,
  mode,
  currentCode,
  previousCode,
  validationError,
  inputSourceIds,
  requestToken,
  executionPlanId,
  executionSnapshotHash,
  executionStage
}) {
  const normalizedPrompt = String(prompt ?? "").trim();
  const mergeMode = mode === "merge";
  const normalizedCurrentCode = mergeMode ? String(currentCode ?? "").trim() : "";
  const normalizedPreviousCode = sanitizeAiMermaidText(previousCode);
  const normalizedValidationError = String(validationError ?? "").trim();

  return {
    prompt: normalizedPrompt,
    mergeMode,
    currentCode: normalizedCurrentCode || null,
    previousCode: normalizedPreviousCode || null,
    validationError: normalizedValidationError || null,
    inputSourceIds: normalizeAiInputSourceIds(inputSourceIds),
    requestToken: Number.isInteger(requestToken) ? requestToken : null,
    executionPlanId: normalizeOptionalId(executionPlanId),
    executionSnapshotHash: normalizeOptionalId(executionSnapshotHash),
    executionStage: normalizeExecutionStage(executionStage)
  };
}

/**
 * @param {{
 *   prompt: string;
 *   mode: "merge" | "new";
 *   currentXml?: string | null;
 *   previousXml?: string | null;
 *   validationError?: string | null;
 *   inputSourceIds?: string[] | null;
 *   requestToken?: number | null;
 *   executionPlanId?: string | null;
 *   executionSnapshotHash?: string | null;
 *   executionStage?: AiExecutionStage | null;
 * }} options
 * @returns {GenerateAiDrawioPayload}
 */
export function buildAiDrawioRequestPayload({
  prompt,
  mode,
  currentXml,
  previousXml,
  validationError,
  inputSourceIds,
  requestToken,
  executionPlanId,
  executionSnapshotHash,
  executionStage
}) {
  const normalizedPrompt = String(prompt ?? "").trim();
  const mergeMode = mode === "merge";
  const normalizedCurrentXml = mergeMode ? sanitizeAiDrawioXml(currentXml) : "";
  const normalizedPreviousXml = sanitizeAiDrawioXml(previousXml);
  const normalizedValidationError = String(validationError ?? "").trim();

  return {
    prompt: normalizedPrompt,
    mergeMode,
    currentXml: normalizedCurrentXml || null,
    previousXml: normalizedPreviousXml || null,
    validationError: normalizedValidationError || null,
    inputSourceIds: normalizeAiInputSourceIds(inputSourceIds),
    requestToken: Number.isInteger(requestToken) ? requestToken : null,
    executionPlanId: normalizeOptionalId(executionPlanId),
    executionSnapshotHash: normalizeOptionalId(executionSnapshotHash),
    executionStage: normalizeExecutionStage(executionStage)
  };
}

/**
 * @param {{
 *   prompt: string;
 *   mode: "merge" | "new";
 *   currentMarkdown?: string | null;
 *   previousMarkdown?: string | null;
 *   validationError?: string | null;
 *   inputSourceIds?: string[] | null;
 *   requestToken?: number | null;
 *   executionPlanId?: string | null;
 *   executionSnapshotHash?: string | null;
 *   executionStage?: AiExecutionStage | null;
 * }} options
 * @returns {GenerateAiMindmapPayload}
 */
export function buildAiMindmapRequestPayload({
  prompt,
  mode,
  currentMarkdown,
  previousMarkdown,
  validationError,
  inputSourceIds,
  requestToken,
  executionPlanId,
  executionSnapshotHash,
  executionStage
}) {
  const normalizedPrompt = String(prompt ?? "").trim();
  const mergeMode = mode === "merge";
  const normalizedCurrentMarkdown = mergeMode ? sanitizeAiMindmapMarkdown(currentMarkdown) : "";
  const normalizedPreviousMarkdown = sanitizeAiMindmapMarkdown(previousMarkdown);
  const normalizedValidationError = String(validationError ?? "").trim();

  return {
    prompt: normalizedPrompt,
    mergeMode,
    currentMarkdown: normalizedCurrentMarkdown || null,
    previousMarkdown: normalizedPreviousMarkdown || null,
    validationError: normalizedValidationError || null,
    inputSourceIds: normalizeAiInputSourceIds(inputSourceIds),
    requestToken: Number.isInteger(requestToken) ? requestToken : null,
    executionPlanId: normalizeOptionalId(executionPlanId),
    executionSnapshotHash: normalizeOptionalId(executionSnapshotHash),
    executionStage: normalizeExecutionStage(executionStage)
  };
}

function normalizeAiInputSourceIds(value) {
  if (!Array.isArray(value)) {
    return null;
  }

  const ids = value
    .map((entry) => String(entry ?? "").trim())
    .filter(Boolean);

  return ids.length
    ? Array.from(new Set(ids))
    : null;
}

function normalizeOptionalId(value) {
  const normalized = String(value ?? "").trim();
  return normalized || null;
}

/**
 * @param {AiExecutionStage | string | null | undefined} value
 * @returns {AiExecutionStage | null}
 */
function normalizeExecutionStage(value) {
  return value === "repair" ? "repair" : value === "generate" ? "generate" : null;
}

export function buildLineDiffSummary(currentCode, nextCode) {
  const before = splitLines(currentCode);
  const after = splitLines(nextCode);
  let prefix = 0;

  while (prefix < before.length && prefix < after.length && before[prefix] === after[prefix]) {
    prefix += 1;
  }

  let suffix = 0;
  while (
    suffix < before.length - prefix &&
    suffix < after.length - prefix &&
    before[before.length - 1 - suffix] === after[after.length - 1 - suffix]
  ) {
    suffix += 1;
  }

  const removed = before.slice(prefix, before.length - suffix);
  const added = after.slice(prefix, after.length - suffix);
  const hasChanges = removed.length > 0 || added.length > 0;

  return {
    hasChanges,
    prefixCount: prefix,
    suffixCount: suffix,
    removedCount: removed.length,
    addedCount: added.length,
    removedBlock: removed.join("\n"),
    addedBlock: added.join("\n")
  };
}

export function buildUnifiedDiffLines(currentCode, nextCode) {
  const before = splitLines(currentCode);
  const after = splitLines(nextCode);
  const lcs = buildLcsMatrix(before, after);
  const diffLines = [];
  let beforeIndex = 0;
  let afterIndex = 0;
  let beforeLineNumber = 1;
  let afterLineNumber = 1;

  while (beforeIndex < before.length && afterIndex < after.length) {
    if (before[beforeIndex] === after[afterIndex]) {
      diffLines.push({
        type: "context",
        beforeNumber: beforeLineNumber,
        afterNumber: afterLineNumber,
        text: after[afterIndex]
      });
      beforeIndex += 1;
      afterIndex += 1;
      beforeLineNumber += 1;
      afterLineNumber += 1;
      continue;
    }

    if (lcs[beforeIndex + 1][afterIndex] >= lcs[beforeIndex][afterIndex + 1]) {
      diffLines.push({
        type: "remove",
        beforeNumber: beforeLineNumber,
        afterNumber: null,
        text: before[beforeIndex]
      });
      beforeIndex += 1;
      beforeLineNumber += 1;
      continue;
    }

    diffLines.push({
      type: "add",
      beforeNumber: null,
      afterNumber: afterLineNumber,
      text: after[afterIndex]
    });
    afterIndex += 1;
    afterLineNumber += 1;
  }

  while (beforeIndex < before.length) {
    diffLines.push({
      type: "remove",
      beforeNumber: beforeLineNumber,
      afterNumber: null,
      text: before[beforeIndex]
    });
    beforeIndex += 1;
    beforeLineNumber += 1;
  }

  while (afterIndex < after.length) {
    diffLines.push({
      type: "add",
      beforeNumber: null,
      afterNumber: afterLineNumber,
      text: after[afterIndex]
    });
    afterIndex += 1;
    afterLineNumber += 1;
  }

  return diffLines;
}

export function buildUnifiedDiffModel(currentCode, nextCode) {
  const diffLines = buildUnifiedDiffLines(currentCode, nextCode);
  const after = splitLines(nextCode);
  const draftLineDecorations = [];
  const deletionWidgets = [];
  let pendingRemoved = [];

  const flushRemoved = (anchorLine) => {
    if (!pendingRemoved.length) {
      return;
    }

    deletionWidgets.push({
      anchorDraftLine: anchorLine,
      removedLines: pendingRemoved,
      widgetKey: `${anchorLine}:${pendingRemoved
        .map((line) => `${line.beforeNumber ?? ""}:${line.text}`)
        .join("|")}`
    });
    pendingRemoved = [];
  };

  for (const line of diffLines) {
    if (line.type === "remove") {
      pendingRemoved.push({
        beforeNumber: line.beforeNumber,
        text: line.text
      });
      continue;
    }

    flushRemoved(line.afterNumber ?? after.length + 1);

    if (line.afterNumber) {
      draftLineDecorations.push({
        lineNumber: line.afterNumber,
        type: line.type
      });
    }
  }

  flushRemoved(after.length + 1);

  return {
    hasChanges: diffLines.some((line) => line.type !== "context"),
    diffLines,
    hunks: buildDiffHunks(diffLines),
    draftLineDecorations,
    deletionWidgets
  };
}

function normalizeFlowchartNodeLabels(line) {
  return line.replace(
    /(\b[A-Za-z_][A-Za-z0-9_]*\s*)\[([^\]\n"]*[()<>][^\]\n"]*)\]/gu,
    (_, prefix, label) => {
      const normalizedLabel = normalizeFlowchartLabelText(label);
      return `${prefix}["${escapeMermaidQuotedLabel(normalizedLabel)}"]`;
    }
  );
}

function normalizeFlowchartLabelText(value) {
  return String(value ?? "")
    .replace(/<br\s*\/?>/giu, " / ")
    .replace(/\s+/gu, " ")
    .trim();
}

function escapeMermaidQuotedLabel(value) {
  return String(value ?? "").replace(/\\/gu, "\\\\").replace(/"/gu, '\\"');
}

function buildDiffHunks(diffLines) {
  const hunks = [];
  let currentHunk = null;

  for (const line of diffLines) {
    if (line.type === "context") {
      if (currentHunk) {
        currentHunk.lines.push(line);
      }
      continue;
    }

    if (!currentHunk) {
      currentHunk = { lines: [] };
      hunks.push(currentHunk);
    }

    currentHunk.lines.push(line);
  }

  return hunks;
}

function buildLcsMatrix(before, after) {
  const matrix = Array.from({ length: before.length + 1 }, () =>
    Array(after.length + 1).fill(0)
  );

  for (let beforeIndex = before.length - 1; beforeIndex >= 0; beforeIndex -= 1) {
    for (let afterIndex = after.length - 1; afterIndex >= 0; afterIndex -= 1) {
      if (before[beforeIndex] === after[afterIndex]) {
        matrix[beforeIndex][afterIndex] = matrix[beforeIndex + 1][afterIndex + 1] + 1;
      } else {
        matrix[beforeIndex][afterIndex] = Math.max(
          matrix[beforeIndex + 1][afterIndex],
          matrix[beforeIndex][afterIndex + 1]
        );
      }
    }
  }

  return matrix;
}

function splitLines(value) {
  const text = String(value ?? "");
  if (!text) {
    return [];
  }

  return text.replace(/\r\n/gu, "\n").split("\n");
}
