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

    if (typeof value === "string") {
      const normalizedLabel = normalizeDrawioCellLabelValue(value);
      if (normalizedLabel.value !== value) {
        cell.setAttribute("value", normalizedLabel.value);
      }

      if (normalizedLabel.usesHtmlBreaks) {
        styleMap.html = "1";
        styleMap.whiteSpace ||= "wrap";
      }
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

  repairCollapsedSequenceDiagramLayouts(document);

  return new XMLSerializer().serializeToString(document);
}

function normalizeDrawioCellLabelValue(value) {
  const normalizedValue = String(value ?? "");
  if (!normalizedValue) {
    return {
      value: "",
      usesHtmlBreaks: false
    };
  }

  let nextValue = normalizedValue;
  let usesHtmlBreaks = false;

  if (/<\s*br\s*\/?>/iu.test(nextValue)) {
    nextValue = nextValue.replace(/<\s*br\s*\/?>/giu, "<br>");
    usesHtmlBreaks = true;
  }

  if (/\\r\\n|\\n|\\r/u.test(nextValue)) {
    nextValue = nextValue
      .replace(/\\r\\n/gu, "<br>")
      .replace(/\\n/gu, "<br>")
      .replace(/\\r/gu, "<br>");
    usesHtmlBreaks = true;
  }

  if (/\r?\n/u.test(nextValue)) {
    nextValue = nextValue.replace(/\r?\n/gu, "<br>");
    usesHtmlBreaks = true;
  }

  return {
    value: nextValue,
    usesHtmlBreaks
  };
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

function repairCollapsedSequenceDiagramLayouts(document) {
  const diagrams = Array.from(document.getElementsByTagName("diagram"));
  for (const diagram of diagrams) {
    repairCollapsedSequenceDiagram(diagram);
  }
}

function repairCollapsedSequenceDiagram(diagramElement) {
  const graphModel = diagramElement.getElementsByTagName("mxGraphModel")[0];
  const root = graphModel?.getElementsByTagName("root")[0];
  if (!graphModel || !root) {
    return;
  }

  const cells = Array.from(root.childNodes).filter(
    (node) => node.nodeType === 1 && node.tagName === "mxCell"
  );
  if (!cells.length) {
    return;
  }

  const topParticipants = collectTopRowParticipants(cells);
  if (topParticipants.length < 2) {
    return;
  }

  const topParticipantById = new Map(topParticipants.map((participant) => [participant.id, participant]));
  const detectedLifelines = collectSequenceLifelines(cells, topParticipantById);
  if (detectedLifelines.size < Math.min(2, topParticipants.length)) {
    return;
  }

  let messages = collectCollapsedSequenceMessages(cells, topParticipantById, detectedLifelines);
  if (messages.length < 2) {
    return;
  }

  const activeParticipantIds = new Set([...detectedLifelines.keys()]);
  for (const message of messages) {
    activeParticipantIds.add(message.sourceParticipant.id);
    activeParticipantIds.add(message.targetParticipant.id);
  }

  const participants = topParticipants.filter((participant) => activeParticipantIds.has(participant.id));
  if (participants.length < 2) {
    return;
  }

  const participantById = new Map(participants.map((participant) => [participant.id, participant]));
  const lifelines = collectSequenceLifelines(cells, participantById);
  messages = collectCollapsedSequenceMessages(cells, participantById, lifelines);
  if (messages.length < 2) {
    return;
  }

  const participantBandBottom = Math.max(
    ...participants.map((participant) => participant.geometry.y + participant.geometry.height)
  );
  const hasRowHints = messages.some((message) => {
    return Number.isFinite(message.hintY) && message.hintY > participantBandBottom + 20;
  });
  if (!hasRowHints) {
    return;
  }

  const nextId = createDrawioIdFactory(cells);
  const orderedMessages = sortSequenceMessages(messages);
  const rowGap = 40;
  const selfLoopHeight = 26;
  const startY = Math.max(
    participantBandBottom + 40,
    Number.isFinite(orderedMessages[0]?.hintY) ? orderedMessages[0].hintY : participantBandBottom + 40
  );
  let nextRowBaseY = startY;

  for (const message of orderedMessages) {
    const rowY = Math.max(
      nextRowBaseY,
      Number.isFinite(message.hintY) ? Math.max(startY, message.hintY) : nextRowBaseY
    );

    if (message.selfEdge) {
      const startPort = appendSequencePort(
        root,
        diagramElement.ownerDocument,
        nextId,
        message.sourceParticipant,
        rowY
      );
      const endPort = appendSequencePort(
        root,
        diagramElement.ownerDocument,
        nextId,
        message.targetParticipant,
        rowY + selfLoopHeight
      );
      retargetSequenceMessage(message.cell, startPort, endPort);
      applySequenceMessageAnchorStyle(message.cell);
      const loopX =
        message.sourceParticipant.centerX +
        Math.max(message.sourceParticipant.geometry.width * 0.45, 46);
      setEdgeWaypoints(message.cell, diagramElement.ownerDocument, [
        { x: loopX, y: rowY },
        { x: loopX, y: rowY + selfLoopHeight }
      ]);
      nextRowBaseY = rowY + selfLoopHeight + rowGap;
      continue;
    }

    const sourcePort = appendSequencePort(
      root,
      diagramElement.ownerDocument,
      nextId,
      message.sourceParticipant,
      rowY
    );
    const targetPort = appendSequencePort(
      root,
      diagramElement.ownerDocument,
      nextId,
      message.targetParticipant,
      rowY
    );
    retargetSequenceMessage(message.cell, sourcePort, targetPort);
    applySequenceMessageAnchorStyle(message.cell);
    clearEdgeWaypoints(message.cell);
    nextRowBaseY = rowY + rowGap;
  }

  const lifelineBottomY = Math.max(startY + 160, nextRowBaseY + 40);
  for (const participant of participants) {
    ensureSequenceLifeline(
      root,
      diagramElement.ownerDocument,
      nextId,
      participant,
      lifelines.get(participant.id),
      lifelineBottomY
    );
  }

  const currentPageHeight = parseDrawioNumber(graphModel.getAttribute("pageHeight"));
  const desiredPageHeight = Math.max(lifelineBottomY + 80, currentPageHeight || 0);
  if (desiredPageHeight > 0) {
    graphModel.setAttribute("pageHeight", `${Math.ceil(desiredPageHeight)}`);
  }
}

function collectTopRowParticipants(cells) {
  const visibleVertices = cells
    .filter((cell) => cell.getAttribute("vertex") === "1")
    .map((cell) => {
      const geometry = readDrawioGeometry(cell);
      return geometry ? { cell, id: cell.getAttribute("id") ?? "", geometry } : null;
    })
    .filter((entry) => {
      return (
        entry &&
        entry.id &&
        !isInvisibleDrawioCell(entry.cell) &&
        entry.geometry.width >= 70 &&
        entry.geometry.height >= 24
      );
    });

  if (!visibleVertices.length) {
    return [];
  }

  const topBandY = Math.min(...visibleVertices.map((entry) => entry.geometry.y));
  return visibleVertices
    .filter((entry) => entry.geometry.y <= topBandY + 60)
    .map((entry) => ({
      ...entry,
      centerX: entry.geometry.x + entry.geometry.width / 2
    }))
    .sort((left, right) => left.centerX - right.centerX);
}

function collectSequenceLifelines(cells, participantById) {
  const verticesById = new Map(
    cells
      .filter((cell) => cell.getAttribute("vertex") === "1")
      .map((cell) => {
        const geometry = readDrawioGeometry(cell);
        const id = cell.getAttribute("id") ?? "";
        return geometry && id ? [id, { cell, geometry }] : null;
      })
      .filter(Boolean)
  );

  const invisiblePoints = new Map(
    [...verticesById.entries()].filter(([, entry]) => isInvisibleDrawioCell(entry.cell))
  );

  const lifelines = new Map();
  for (const cell of cells) {
    if (cell.getAttribute("edge") !== "1") {
      continue;
    }

    const sourceId = cell.getAttribute("source") ?? "";
    const targetId = cell.getAttribute("target") ?? "";
    if (!participantById.has(sourceId) || !invisiblePoints.has(targetId)) {
      continue;
    }

    const styleMap = parseDrawioStyleMap(cell.getAttribute("style") ?? "");
    if (styleMap.endArrow !== "none" && styleMap.dashed !== "1") {
      continue;
    }

    const point = invisiblePoints.get(targetId);
    const participant = participantById.get(sourceId);
    if (!point || !participant || point.geometry.y <= participant.geometry.y + participant.geometry.height + 40) {
      continue;
    }

    lifelines.set(sourceId, {
      edge: cell,
      point: point.cell
    });
  }

  const participantBandBottom = Math.max(
    0,
    ...Array.from(participantById.values()).map((participant) => participant.geometry.y + participant.geometry.height)
  );
  const candidateTerminalIds = new Set();
  for (const cell of cells) {
    if (cell.getAttribute("edge") !== "1") {
      continue;
    }

    const sourceId = cell.getAttribute("source") ?? "";
    const targetId = cell.getAttribute("target") ?? "";
    if (sourceId && !participantById.has(sourceId)) {
      candidateTerminalIds.add(sourceId);
    }
    if (targetId && !participantById.has(targetId)) {
      candidateTerminalIds.add(targetId);
    }
  }

  for (const terminalId of candidateTerminalIds) {
    const candidate = verticesById.get(terminalId);
    if (!candidate || isInvisibleDrawioCell(candidate.cell)) {
      continue;
    }

    const participant = resolveLegacySequenceLifelineParticipant(
      candidate.geometry,
      participantById,
      participantBandBottom
    );
    if (!participant) {
      continue;
    }

    const existing = lifelines.get(participant.id) ?? {};
    lifelines.set(participant.id, {
      ...existing,
      legacyVertex: candidate.cell
    });
  }

  return lifelines;
}

function resolveLegacySequenceLifelineParticipant(geometry, participantById, participantBandBottom) {
  const width = Math.max(geometry.width, 1);
  const height = geometry.height;
  const centerX = geometry.x + width / 2;
  if (width > 8 || height < 120 || geometry.y > participantBandBottom + 24 || geometry.y < participantBandBottom - 24) {
    return null;
  }

  let bestParticipant = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const participant of participantById.values()) {
    const horizontalTolerance = Math.max(18, participant.geometry.width * 0.2);
    const distance = Math.abs(participant.centerX - centerX);
    if (distance > horizontalTolerance || distance >= bestDistance) {
      continue;
    }

    const participantBottom = participant.geometry.y + participant.geometry.height;
    if (Math.abs(geometry.y - participantBottom) > 24) {
      continue;
    }

    bestParticipant = participant;
    bestDistance = distance;
  }

  return bestParticipant;
}

function collectCollapsedSequenceMessages(cells, participantById, lifelines = new Map()) {
  const participantIdByTerminalId = buildSequenceParticipantTerminalMap(participantById, lifelines);
  return cells
    .map((cell, index) => {
      if (cell.getAttribute("edge") !== "1") {
        return null;
      }

      const sourceId = cell.getAttribute("source") ?? "";
      const targetId = cell.getAttribute("target") ?? "";
      const sourceParticipantId = participantIdByTerminalId.get(sourceId);
      const targetParticipantId = participantIdByTerminalId.get(targetId);
      if (!sourceParticipantId || !targetParticipantId) {
        return null;
      }

      return {
        cell,
        id: cell.getAttribute("id") ?? "",
        index,
        hintY: resolveEdgeHintY(cell),
        stepNumber: resolveSequenceStepNumber(cell.getAttribute("value")),
        sourceParticipant: participantById.get(sourceParticipantId),
        targetParticipant: participantById.get(targetParticipantId),
        selfEdge: sourceParticipantId === targetParticipantId
      };
    })
    .filter(Boolean);
}

function buildSequenceParticipantTerminalMap(participantById, lifelines) {
  const participantIdByTerminalId = new Map();

  for (const participantId of participantById.keys()) {
    participantIdByTerminalId.set(participantId, participantId);
  }

  for (const [participantId, lifeline] of lifelines.entries()) {
    const legacyVertexId = lifeline?.legacyVertex?.getAttribute("id") ?? "";
    if (legacyVertexId) {
      participantIdByTerminalId.set(legacyVertexId, participantId);
    }

    const pointId = lifeline?.point?.getAttribute("id") ?? "";
    if (pointId) {
      participantIdByTerminalId.set(pointId, participantId);
    }
  }

  return participantIdByTerminalId;
}

function sortSequenceMessages(messages) {
  const useStepNumbers =
    messages.filter((message) => Number.isFinite(message.stepNumber)).length >=
    Math.ceil(messages.length / 2);

  return [...messages].sort((left, right) => {
    if (useStepNumbers) {
      const leftStep = Number.isFinite(left.stepNumber) ? left.stepNumber : Number.POSITIVE_INFINITY;
      const rightStep = Number.isFinite(right.stepNumber) ? right.stepNumber : Number.POSITIVE_INFINITY;
      if (leftStep !== rightStep) {
        return leftStep - rightStep;
      }
    }

    const leftHint = Number.isFinite(left.hintY) ? left.hintY : Number.POSITIVE_INFINITY;
    const rightHint = Number.isFinite(right.hintY) ? right.hintY : Number.POSITIVE_INFINITY;
    if (leftHint !== rightHint) {
      return leftHint - rightHint;
    }

    return left.index - right.index;
  });
}

function resolveEdgeHintY(cell) {
  const geometry = cell.querySelector("mxGeometry");
  if (!geometry) {
    return Number.NaN;
  }

  const candidates = [];
  for (const child of Array.from(geometry.childNodes)) {
    if (child.nodeType !== 1) {
      continue;
    }

    if (child.tagName === "mxPoint") {
      const y = parseDrawioNumber(child.getAttribute("y"));
      if (Number.isFinite(y)) {
        candidates.push(y);
      }
      continue;
    }

    if (child.tagName === "Array" && child.getAttribute("as") === "points") {
      for (const point of Array.from(child.childNodes)) {
        if (point.nodeType !== 1 || point.tagName !== "mxPoint") {
          continue;
        }
        const y = parseDrawioNumber(point.getAttribute("y"));
        if (Number.isFinite(y)) {
          candidates.push(y);
        }
      }
    }
  }

  return candidates.length ? Math.min(...candidates) : Number.NaN;
}

function resolveSequenceStepNumber(value) {
  const text = String(value ?? "").replace(/<[^>]+>/gu, " ").trim();
  const match = /^(\d+)\s*[\.\):：、-]?/u.exec(text);
  return match ? Number.parseInt(match[1], 10) : Number.NaN;
}

function readDrawioGeometry(cell) {
  const geometry = cell.querySelector("mxGeometry");
  if (!geometry) {
    return null;
  }

  const x = parseDrawioNumber(geometry.getAttribute("x"));
  const y = parseDrawioNumber(geometry.getAttribute("y"));
  const width = parseDrawioNumber(geometry.getAttribute("width"));
  const height = parseDrawioNumber(geometry.getAttribute("height"));

  return {
    x: Number.isFinite(x) ? x : 0,
    y: Number.isFinite(y) ? y : 0,
    width: Number.isFinite(width) ? width : 0,
    height: Number.isFinite(height) ? height : 0
  };
}

function parseDrawioNumber(value) {
  const parsed = Number.parseFloat(String(value ?? "").trim());
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

function isInvisibleDrawioCell(cell) {
  const styleMap = parseDrawioStyleMap(cell.getAttribute("style") ?? "");
  return styleMap.opacity === "0" || (styleMap.fillOpacity === "0" && styleMap.strokeOpacity === "0");
}

function createDrawioIdFactory(cells) {
  const used = new Set(
    cells
      .map((cell) => cell.getAttribute("id") ?? "")
      .filter(Boolean)
  );
  let sequence = 1;

  return (prefix = "seq") => {
    let nextId = "";
    do {
      nextId = `${prefix}_${sequence++}`;
    } while (used.has(nextId));
    used.add(nextId);
    return nextId;
  };
}

function appendSequencePort(root, document, nextId, participant, y) {
  const port = document.createElement("mxCell");
  port.setAttribute("id", nextId("seqport"));
  port.setAttribute("parent", participant.cell.getAttribute("parent") ?? "1");
  port.setAttribute("vertex", "1");
  port.setAttribute("style", "opacity=0;outlineConnect=0;whiteSpace=wrap");

  const geometry = document.createElement("mxGeometry");
  geometry.setAttribute("x", `${Math.round(participant.centerX)}`);
  geometry.setAttribute("y", `${Math.round(y)}`);
  geometry.setAttribute("as", "geometry");
  port.appendChild(geometry);

  root.appendChild(port);
  return port;
}

function retargetSequenceMessage(cell, sourcePort, targetPort) {
  cell.setAttribute("source", sourcePort.getAttribute("id") ?? "");
  cell.setAttribute("target", targetPort.getAttribute("id") ?? "");
}

function applySequenceMessageAnchorStyle(cell) {
  const styleMap = parseDrawioStyleMap(cell.getAttribute("style") ?? "");
  styleMap.html = "1";
  styleMap.edgeStyle = "orthogonalEdgeStyle";
  styleMap.rounded = "0";
  styleMap.orthogonalLoop = "1";
  styleMap.jettySize = "auto";
  styleMap.exitX = "0.5";
  styleMap.exitY = "0.5";
  styleMap.entryX = "0.5";
  styleMap.entryY = "0.5";
  styleMap.exitPerimeter = "0";
  styleMap.entryPerimeter = "0";
  delete styleMap.loopStyle;
  delete styleMap.curved;
  cell.setAttribute("style", serializeDrawioStyleMap(styleMap));
}

function ensureEdgeGeometry(cell, document) {
  let geometry = cell.querySelector("mxGeometry");
  if (!geometry) {
    geometry = document.createElement("mxGeometry");
    cell.appendChild(geometry);
  }

  geometry.setAttribute("relative", "1");
  geometry.setAttribute("as", "geometry");
  return geometry;
}

function clearEdgeGeometryChildren(geometry) {
  for (const child of Array.from(geometry.childNodes)) {
    geometry.removeChild(child);
  }
}

function clearEdgeWaypoints(cell) {
  const geometry = cell.querySelector("mxGeometry");
  if (!geometry) {
    return;
  }

  clearEdgeGeometryChildren(geometry);
}

function setEdgeWaypoints(cell, document, points) {
  const geometry = ensureEdgeGeometry(cell, document);
  clearEdgeGeometryChildren(geometry);
  if (!points.length) {
    return;
  }

  const array = document.createElement("Array");
  array.setAttribute("as", "points");
  for (const point of points) {
    const mxPoint = document.createElement("mxPoint");
    mxPoint.setAttribute("x", `${Math.round(point.x)}`);
    mxPoint.setAttribute("y", `${Math.round(point.y)}`);
    array.appendChild(mxPoint);
  }
  geometry.appendChild(array);
}

function ensureSequenceLifeline(root, document, nextId, participant, existingLifeline, bottomY) {
  if (existingLifeline?.legacyVertex) {
    hideLegacySequenceLifelineVertex(existingLifeline.legacyVertex);
  }

  const point = existingLifeline?.point ?? appendSequenceLifelinePoint(root, document, nextId, participant, bottomY);
  updateSequencePointGeometry(point, participant.centerX, bottomY);

  const edge = existingLifeline?.edge ?? appendSequenceLifelineEdge(root, document, nextId, participant, point);
  edge.setAttribute("source", participant.id);
  edge.setAttribute("target", point.getAttribute("id") ?? "");
  applySequenceLifelineStyle(edge);
  clearEdgeWaypoints(edge);
}

function appendSequenceLifelinePoint(root, document, nextId, participant, bottomY) {
  const point = document.createElement("mxCell");
  point.setAttribute("id", nextId("seqlifeline"));
  point.setAttribute("parent", participant.cell.getAttribute("parent") ?? "1");
  point.setAttribute("vertex", "1");
  point.setAttribute("style", "opacity=0;outlineConnect=0;whiteSpace=wrap");

  const geometry = document.createElement("mxGeometry");
  geometry.setAttribute("x", `${Math.round(participant.centerX)}`);
  geometry.setAttribute("y", `${Math.round(bottomY)}`);
  geometry.setAttribute("as", "geometry");
  point.appendChild(geometry);

  root.appendChild(point);
  return point;
}

function hideLegacySequenceLifelineVertex(cell) {
  const styleMap = parseDrawioStyleMap(cell.getAttribute("style") ?? "");
  styleMap.opacity = "0";
  styleMap.strokeOpacity = "0";
  styleMap.fillOpacity = "0";
  styleMap.outlineConnect = "0";
  styleMap.connectable = "0";
  styleMap.whiteSpace ||= "wrap";
  cell.setAttribute("style", serializeDrawioStyleMap(styleMap));
}

function updateSequencePointGeometry(point, x, y) {
  const geometry = point.querySelector("mxGeometry");
  if (!geometry) {
    return;
  }

  geometry.setAttribute("x", `${Math.round(x)}`);
  geometry.setAttribute("y", `${Math.round(y)}`);
  geometry.setAttribute("as", "geometry");
}

function appendSequenceLifelineEdge(root, document, nextId, participant, point) {
  const edge = document.createElement("mxCell");
  edge.setAttribute("id", nextId("seqlifelineedge"));
  edge.setAttribute("edge", "1");
  edge.setAttribute("parent", participant.cell.getAttribute("parent") ?? "1");
  edge.setAttribute("source", participant.id);
  edge.setAttribute("target", point.getAttribute("id") ?? "");
  edge.setAttribute("style", "");
  ensureEdgeGeometry(edge, document);
  root.appendChild(edge);
  return edge;
}

function applySequenceLifelineStyle(edge) {
  const styleMap = parseDrawioStyleMap(edge.getAttribute("style") ?? "");
  styleMap.endArrow = "none";
  styleMap.dashed = "1";
  styleMap.strokeWidth ||= "1.5";
  styleMap.strokeColor ||= "#333333";
  styleMap.html = "1";
  styleMap.edgeStyle = "orthogonalEdgeStyle";
  styleMap.rounded = "0";
  styleMap.orthogonalLoop = "1";
  styleMap.jettySize = "auto";
  delete styleMap.loopStyle;
  edge.setAttribute("style", serializeDrawioStyleMap(styleMap));
}

export function hasMeaningfulDiagram(source, sampleCode = "") {
  const normalizedSource = String(source ?? "").trim();
  if (!normalizedSource) {
    return false;
  }

  const normalizedSample = String(sampleCode ?? "").trim();
  return !normalizedSample || normalizedSource !== normalizedSample;
}

export function normalizeAiAction(value) {
  const normalized = String(value ?? "").trim().toLowerCase();
  if (normalized === "create" || normalized === "update" || normalized === "repair" || normalized === "assist") {
    return normalized;
  }

  return null;
}

export function resolveAiAction(source, options = {}) {
  const explicitAction = normalizeAiAction(options?.action);
  if (options?.executionStage === "repair" || explicitAction === "repair") {
    return "repair";
  }

  if (explicitAction) {
    return explicitAction;
  }

  return String(source ?? "").trim() ? "update" : "create";
}

export function resolveAiActionMode(source, options = {}) {
  return resolveAiAction(source, options) === "create" ? "new" : "modify";
}

export function validateAiSettingsDraft(draft) {
  const enabled = Boolean(draft?.enabled);
  const normalized = {
    enabled,
    baseUrl: normalizeAiBaseUrl(draft?.baseUrl),
    model: String(draft?.model ?? "").trim(),
    runtimeProfile: String(draft?.runtimeProfile ?? "auto").trim() || "auto",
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
 *   action?: AiAction | null;
 *   currentCode?: string | null;
 *   previousCode?: string | null;
 *   validationError?: string | null;
 *   inputSourceIds?: string[] | null;
 *   requestToken?: number | null;
 *   capabilityPlanId?: string | null;
 *   capabilitySnapshotHash?: string | null;
 *   executionStage?: AiExecutionStage | null;
 * }} options
 * @returns {GenerateAiMermaidPayload}
 */
export function buildAiRequestPayload({
  prompt,
  mode,
  action,
  currentCode,
  previousCode,
  validationError,
  inputSourceIds,
  requestToken,
  capabilityPlanId,
  capabilitySnapshotHash,
  executionStage
}) {
  const normalizedPrompt = String(prompt ?? "").trim();
  const resolvedAction =
    normalizeAiAction(action) ||
    (executionStage === "repair" ? "repair" : mode === "merge" ? "update" : "create");
  const mergeMode = resolvedAction === "update" || resolvedAction === "repair";
  const normalizedCurrentCode = mergeMode ? String(currentCode ?? "").trim() : "";
  const normalizedPreviousCode = sanitizeAiMermaidText(previousCode);
  const normalizedValidationError = String(validationError ?? "").trim();

  return {
    prompt: normalizedPrompt,
    action: resolvedAction,
    mergeMode,
    currentCode: normalizedCurrentCode || null,
    previousCode: normalizedPreviousCode || null,
    validationError: normalizedValidationError || null,
    inputSourceIds: normalizeAiInputSourceIds(inputSourceIds),
    requestToken: Number.isInteger(requestToken) ? requestToken : null,
    capabilityPlanId: normalizeOptionalId(capabilityPlanId),
    capabilitySnapshotHash: normalizeOptionalId(capabilitySnapshotHash),
    executionStage: normalizeExecutionStage(executionStage)
  };
}

/**
 * @param {{
 *   prompt: string;
 *   mode: "merge" | "new";
 *   action?: AiAction | null;
 *   currentXml?: string | null;
 *   previousXml?: string | null;
 *   validationError?: string | null;
 *   inputSourceIds?: string[] | null;
 *   requestToken?: number | null;
 *   capabilityPlanId?: string | null;
 *   capabilitySnapshotHash?: string | null;
 *   executionStage?: AiExecutionStage | null;
 * }} options
 * @returns {GenerateAiDrawioPayload}
 */
export function buildAiDrawioRequestPayload({
  prompt,
  mode,
  action,
  currentXml,
  previousXml,
  validationError,
  inputSourceIds,
  requestToken,
  capabilityPlanId,
  capabilitySnapshotHash,
  executionStage
}) {
  const normalizedPrompt = String(prompt ?? "").trim();
  const resolvedAction =
    normalizeAiAction(action) ||
    (executionStage === "repair" ? "repair" : mode === "merge" ? "update" : "create");
  const mergeMode = resolvedAction === "update" || resolvedAction === "repair";
  const normalizedCurrentXml = mergeMode ? sanitizeAiDrawioXml(currentXml) : "";
  const normalizedPreviousXml = sanitizeAiDrawioXml(previousXml);
  const normalizedValidationError = String(validationError ?? "").trim();

  return {
    prompt: normalizedPrompt,
    action: resolvedAction,
    mergeMode,
    currentXml: normalizedCurrentXml || null,
    previousXml: normalizedPreviousXml || null,
    validationError: normalizedValidationError || null,
    inputSourceIds: normalizeAiInputSourceIds(inputSourceIds),
    requestToken: Number.isInteger(requestToken) ? requestToken : null,
    capabilityPlanId: normalizeOptionalId(capabilityPlanId),
    capabilitySnapshotHash: normalizeOptionalId(capabilitySnapshotHash),
    executionStage: normalizeExecutionStage(executionStage)
  };
}

/**
 * @param {{
 *   prompt: string;
 *   mode: "merge" | "new";
 *   action?: AiAction | null;
 *   currentMarkdown?: string | null;
 *   previousMarkdown?: string | null;
 *   validationError?: string | null;
 *   inputSourceIds?: string[] | null;
 *   requestToken?: number | null;
 *   capabilityPlanId?: string | null;
 *   capabilitySnapshotHash?: string | null;
 *   executionStage?: AiExecutionStage | null;
 * }} options
 * @returns {GenerateAiMindmapPayload}
 */
export function buildAiMindmapRequestPayload({
  prompt,
  mode,
  action,
  currentMarkdown,
  previousMarkdown,
  validationError,
  inputSourceIds,
  requestToken,
  capabilityPlanId,
  capabilitySnapshotHash,
  executionStage
}) {
  const normalizedPrompt = String(prompt ?? "").trim();
  const resolvedAction =
    normalizeAiAction(action) ||
    (executionStage === "repair" ? "repair" : mode === "merge" ? "update" : "create");
  const mergeMode = resolvedAction === "update" || resolvedAction === "repair";
  const normalizedCurrentMarkdown = mergeMode ? sanitizeAiMindmapMarkdown(currentMarkdown) : "";
  const normalizedPreviousMarkdown = sanitizeAiMindmapMarkdown(previousMarkdown);
  const normalizedValidationError = String(validationError ?? "").trim();

  return {
    prompt: normalizedPrompt,
    action: resolvedAction,
    mergeMode,
    currentMarkdown: normalizedCurrentMarkdown || null,
    previousMarkdown: normalizedPreviousMarkdown || null,
    validationError: normalizedValidationError || null,
    inputSourceIds: normalizeAiInputSourceIds(inputSourceIds),
    requestToken: Number.isInteger(requestToken) ? requestToken : null,
    capabilityPlanId: normalizeOptionalId(capabilityPlanId),
    capabilitySnapshotHash: normalizeOptionalId(capabilitySnapshotHash),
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
