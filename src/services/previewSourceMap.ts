import { getVisiblePieSections } from "@/ppt/pie/layout.js";
import { createMermaidDocumentCache } from "@/shared/mermaid-document.js";
import type { PreviewSourceSelection } from "@/types/workbench";

const mermaidDocumentCache = createMermaidDocumentCache();

export function resolveMermaidSourceDocument(source: string) {
  const document = mermaidDocumentCache.resolve(source);
  return document?.type === "unknown" ? null : document;
}

export function annotatePreviewSourceMap(root: Element, sourceMap: any) {
  if (!root || !sourceMap) {
    return;
  }

  clearPreviewAnnotations(root);

  if (sourceMap.type === "flowchart") {
    annotateFlowchartPreviewSourceMap(root, sourceMap.parsed);
    return;
  }

  if (sourceMap.type === "sequence") {
    annotateSequencePreviewSourceMap(root, sourceMap.parsed);
    return;
  }

  if (sourceMap.type === "pie") {
    annotatePiePreviewSourceMap(root, sourceMap.parsed);
    return;
  }

  if (sourceMap.type === "journey") {
    annotateJourneyPreviewSourceMap(root, sourceMap.parsed);
    return;
  }

  if (sourceMap.type === "class") {
    annotateClassPreviewSourceMap(root, sourceMap.parsed);
    return;
  }

  if (sourceMap.type === "er") {
    annotateErPreviewSourceMap(root, sourceMap.parsed);
    return;
  }

  if (sourceMap.type === "state") {
    annotateStatePreviewSourceMap(root, sourceMap.parsed);
  }
}

export function resolvePreviewSourceSelection(target: Element, sourceMap: any): PreviewSourceSelection | null {
  if (!sourceMap) {
    return null;
  }

  const annotatedElement = target.closest("[data-source-kind]");
  if (!annotatedElement) {
    return null;
  }

  switch (annotatedElement.getAttribute("data-source-kind")) {
    case "flowchart-node":
      return buildFlowchartNodeSelection(sourceMap, annotatedElement.getAttribute("data-source-key"));
    case "flowchart-edge":
      return buildFlowchartEdgeSelection(
        sourceMap,
        annotatedElement.getAttribute("data-source-from"),
        annotatedElement.getAttribute("data-source-to")
      );
    case "sequence-participant":
      return buildSequenceParticipantSelection(sourceMap, annotatedElement.getAttribute("data-source-key"));
    case "sequence-message":
      return buildSequenceMessageSelection(sourceMap, Number.parseInt(annotatedElement.getAttribute("data-source-index") ?? "", 10));
    case "sequence-note":
      return buildSequenceNoteSelection(sourceMap, Number.parseInt(annotatedElement.getAttribute("data-source-index") ?? "", 10));
    case "pie-section":
      return buildPieSectionSelection(sourceMap, annotatedElement.getAttribute("data-source-key"));
    case "journey-section":
      return buildJourneySectionSelection(sourceMap, annotatedElement.getAttribute("data-source-key"));
    case "journey-task":
      return buildJourneyTaskSelection(sourceMap, annotatedElement.getAttribute("data-source-key"));
    case "class-node":
      return buildClassNodeSelection(sourceMap, annotatedElement.getAttribute("data-source-key"));
    case "class-edge":
      return buildClassEdgeSelection(sourceMap, Number.parseInt(annotatedElement.getAttribute("data-source-index") ?? "", 10));
    case "er-node":
      return buildErNodeSelection(sourceMap, annotatedElement.getAttribute("data-source-key"));
    case "er-edge":
      return buildErEdgeSelection(sourceMap, Number.parseInt(annotatedElement.getAttribute("data-source-index") ?? "", 10));
    case "state-node":
      return buildStateNodeSelection(sourceMap, annotatedElement.getAttribute("data-source-key"));
    case "state-note":
      return buildStateNoteSelection(sourceMap, annotatedElement.getAttribute("data-source-key"));
    case "state-group":
      return buildStateGroupSelection(sourceMap, annotatedElement.getAttribute("data-source-key"));
    case "state-edge":
      return buildStateEdgeSelection(sourceMap, Number.parseInt(annotatedElement.getAttribute("data-source-index") ?? "", 10));
    default:
      return null;
  }
}

function clearPreviewAnnotations(root: Element) {
  for (const element of root.querySelectorAll("[data-source-kind]")) {
    element.removeAttribute("data-source-kind");
    element.removeAttribute("data-source-key");
    element.removeAttribute("data-source-from");
    element.removeAttribute("data-source-to");
    element.removeAttribute("data-source-index");
  }
}

function annotatePreviewElement(element: Element | null | undefined, options: Record<string, string>) {
  if (!(element instanceof Element)) {
    return;
  }

  for (const [key, value] of Object.entries(options)) {
    element.setAttribute(`data-${key}`, value);
  }
}

function annotatePreviewIndexedElement(element: Element | null | undefined, kind: string, index: number) {
  if (!(element instanceof Element)) {
    return;
  }

  element.setAttribute("data-source-kind", kind);
  element.setAttribute("data-source-index", String(index));
}

function annotateFlowchartPreviewSourceMap(root: Element, parsed: any) {
  for (const nodeElement of root.querySelectorAll("g.node[id]")) {
    const nodeId = resolveFlowchartNodeKey(nodeElement as Element, parsed);
    if (!nodeId) {
      continue;
    }

    annotatePreviewElement(nodeElement as Element, {
      "source-kind": "flowchart-node",
      "source-key": nodeId
    });
    annotatePreviewElement((nodeElement as Element).querySelector(".nodeLabel, .label"), {
      "source-kind": "flowchart-node",
      "source-key": nodeId
    });
  }

  for (const edgePath of root.querySelectorAll("path.flowchart-link")) {
    const edgeInfo = extractFlowchartEdgeInfo(edgePath as Element);
    if (!edgeInfo) {
      continue;
    }

    annotatePreviewElement(edgePath as Element, {
      "source-kind": "flowchart-edge",
      "source-from": edgeInfo.from,
      "source-to": edgeInfo.to
    });
  }

  for (const edgeLabel of root.querySelectorAll(".edgeLabel")) {
    const edgeId = (edgeLabel as Element).querySelector(".label[data-id]")?.getAttribute("data-id");
    if (!edgeId) {
      continue;
    }

    const edgePath = root.querySelector(`path.flowchart-link#${CSS.escape(edgeId)}`);
    const edgeInfo = edgePath ? extractFlowchartEdgeInfo(edgePath as Element) : null;
    if (!edgeInfo) {
      continue;
    }

    annotatePreviewElement(edgeLabel as Element, {
      "source-kind": "flowchart-edge",
      "source-from": edgeInfo.from,
      "source-to": edgeInfo.to
    });
  }
}

function annotateSequencePreviewSourceMap(root: Element, parsed: any) {
  for (const namedElement of root.querySelectorAll("[name]")) {
    const participantId = resolveSequenceParticipantKey(
      (namedElement as Element).getAttribute("name"),
      parsed
    );
    if (!participantId) {
      continue;
    }

    annotatePreviewElement(namedElement as Element, {
      "source-kind": "sequence-participant",
      "source-key": participantId
    });
    annotatePreviewElement((namedElement as Element).parentElement, {
      "source-kind": "sequence-participant",
      "source-key": participantId
    });
  }

  const messageEvents = parsed.events.filter((event: any) => event.type === "message");
  const messageLines = Array.from(root.querySelectorAll(".messageLine0, .messageLine1"));
  const messageTexts = Array.from(root.querySelectorAll(".messageText"));

  for (const [index] of messageEvents.entries()) {
    annotatePreviewIndexedElement(messageLines[index] as Element, "sequence-message", index);
    annotatePreviewIndexedElement(messageTexts[index] as Element, "sequence-message", index);
  }

  const noteEvents = parsed.events.filter((event: any) => event.type === "note");
  const noteRects = Array.from(root.querySelectorAll("rect.note"));
  const noteTexts = Array.from(root.querySelectorAll(".noteText"));

  for (const [index] of noteEvents.entries()) {
    annotatePreviewIndexedElement(noteRects[index] as Element, "sequence-note", index);
    annotatePreviewIndexedElement(noteTexts[index] as Element, "sequence-note", index);
    annotatePreviewIndexedElement(noteRects[index]?.parentElement as Element, "sequence-note", index);
  }
}

function annotatePiePreviewSourceMap(root: Element, parsed: any) {
  const visibleSections = getVisiblePieSections(parsed);
  const slicePaths = Array.from(root.querySelectorAll("path.pieCircle"));
  const sliceTexts = Array.from(root.querySelectorAll("text.slice"));
  const legends = Array.from(root.querySelectorAll("g.legend"));

  for (const [index, section] of visibleSections.entries()) {
    annotatePreviewElement(slicePaths[index] as Element, {
      "source-kind": "pie-section",
      "source-key": section.id
    });
    annotatePreviewElement(sliceTexts[index] as Element, {
      "source-kind": "pie-section",
      "source-key": section.id
    });
  }

  for (const [index, section] of parsed.sections.entries()) {
    annotatePreviewElement(legends[index] as Element, {
      "source-kind": "pie-section",
      "source-key": section.id
    });
  }
}

function annotateJourneyPreviewSourceMap(root: Element, parsed: any) {
  const sections = Array.from(root.querySelectorAll("rect.journey-section"));
  const tasks = Array.from(root.querySelectorAll("rect.task"));

  for (const [index, section] of parsed.sections.entries()) {
    annotatePreviewElement(sections[index] as Element, {
      "source-kind": "journey-section",
      "source-key": section.id
    });
    annotatePreviewElement(sections[index]?.parentElement as Element, {
      "source-kind": "journey-section",
      "source-key": section.id
    });
  }

  for (const [index, task] of parsed.tasks.entries()) {
    annotatePreviewElement(tasks[index] as Element, {
      "source-kind": "journey-task",
      "source-key": task.id
    });
    annotatePreviewElement(tasks[index]?.parentElement as Element, {
      "source-kind": "journey-task",
      "source-key": task.id
    });
  }
}

function annotateClassPreviewSourceMap(root: Element, parsed: any) {
  const nodeElements = Array.from(root.querySelectorAll("g.node, g.classGroup"));

  for (const element of nodeElements) {
    const nodeId = resolveClassNodeKey(element as Element, parsed);
    if (!nodeId) {
      continue;
    }

    annotatePreviewElement(element as Element, {
      "source-kind": "class-node",
      "source-key": nodeId
    });
    annotatePreviewElement((element as Element).querySelector(".label, .nodeLabel, foreignObject, text"), {
      "source-kind": "class-node",
      "source-key": nodeId
    });
  }

  const relationPaths = Array.from(root.querySelectorAll("path.relation"));
  const relationLabels = Array.from(root.querySelectorAll(".edgeLabel"));

  for (const [index, path] of relationPaths.entries()) {
    annotatePreviewIndexedElement(path as Element, "class-edge", index);
  }

  for (const [index, label] of relationLabels.entries()) {
    annotatePreviewIndexedElement(label as Element, "class-edge", index);
  }
}

function annotateErPreviewSourceMap(root: Element, parsed: any) {
  const nodeElements = Array.from(root.querySelectorAll("g.node"));

  for (const element of nodeElements) {
    const nodeId = resolveErNodeKey(element as Element, parsed);
    if (!nodeId) {
      continue;
    }

    annotatePreviewElement(element as Element, {
      "source-kind": "er-node",
      "source-key": nodeId
    });
    annotatePreviewElement((element as Element).querySelector(".entityBox, foreignObject, text"), {
      "source-kind": "er-node",
      "source-key": nodeId
    });
  }

  const edgePaths = Array.from(root.querySelectorAll("path.er"));
  const edgeLabels = Array.from(root.querySelectorAll(".edgeLabel"));

  for (const [index, element] of edgePaths.entries()) {
    if (parsed.edges[index]) {
      annotatePreviewIndexedElement(element as Element, "er-edge", index);
    }
  }

  for (const [index, element] of edgeLabels.entries()) {
    if (parsed.edges[index]) {
      annotatePreviewIndexedElement(element as Element, "er-edge", index);
    }
  }
}

function annotateStatePreviewSourceMap(root: Element, parsed: any) {
  const stateElements = Array.from(root.querySelectorAll("g.state, g[data-id].stateGroup"));
  const noteElements = Array.from(root.querySelectorAll("g.note, g[class*=note]"));
  const groupElements = Array.from(root.querySelectorAll("g.stateGroup"));
  const stateNodes = parsed.states.filter((node: any) => node.type !== "group");
  const groups = parsed.states.filter((node: any) => node.type === "group");

  for (const [index, element] of stateElements.entries()) {
    const node = stateNodes[index];
    if (!node) {
      continue;
    }
    annotatePreviewElement(element as Element, {
      "source-kind": "state-node",
      "source-key": node.id
    });
  }

  for (const [index, element] of noteElements.entries()) {
    const note = parsed.notes[index];
    if (!note) {
      continue;
    }
    annotatePreviewElement(element as Element, {
      "source-kind": "state-note",
      "source-key": note.id
    });
  }

  for (const [index, element] of groupElements.entries()) {
    const group = groups[index];
    if (!group) {
      continue;
    }
    annotatePreviewElement(element as Element, {
      "source-kind": "state-group",
      "source-key": group.id
    });
  }

  const edgePaths = Array.from(root.querySelectorAll("path.transition"));
  const edgeLabels = Array.from(root.querySelectorAll(".edgeLabel"));

  for (const [index, element] of edgePaths.entries()) {
    if (parsed.edges[index]) {
      annotatePreviewIndexedElement(element as Element, "state-edge", index);
    }
  }

  for (const [index, element] of edgeLabels.entries()) {
    if (parsed.edges[index]) {
      annotatePreviewIndexedElement(element as Element, "state-edge", index);
    }
  }
}

function resolveFlowchartNodeKey(nodeElement: Element, parsed: any) {
  const rawIdCandidates = [nodeElement.getAttribute("data-id"), nodeElement.getAttribute("id")]
    .map((value) => value?.trim())
    .filter((value): value is string => Boolean(value));

  for (const candidate of rawIdCandidates) {
    const directMatch = parsed.nodes.find((node: any) => node.id === candidate);
    if (directMatch) {
      return directMatch.id;
    }

    const suffixMatch = parsed.nodes.find(
      (node: any) => candidate.endsWith(`-${node.id}`) || candidate.includes(`-${node.id}-`)
    );
    if (suffixMatch) {
      return suffixMatch.id;
    }
  }

  const labelText = normalizePreviewText(
    nodeElement.querySelector(".nodeLabel, .label")?.textContent ?? ""
  );
  if (!labelText) {
    return null;
  }

  const matches = parsed.nodes.filter(
    (node: any) => normalizePreviewText(node.text) === labelText
  );
  return matches.length === 1 ? matches[0].id : null;
}

function extractFlowchartEdgeInfo(edgePath: Element) {
  const fromClass = [...edgePath.classList].find((value) => value.startsWith("LS-"));
  const toClass = [...edgePath.classList].find((value) => value.startsWith("LE-"));

  if (!fromClass || !toClass) {
    return null;
  }

  return {
    from: fromClass.slice(3),
    to: toClass.slice(3)
  };
}

function resolveSequenceParticipantKey(rawValue: string | null, parsed: any) {
  if (!rawValue) {
    return null;
  }

  const participant = parsed.participants.find(
    (item: any) => item.id === rawValue || item.text === rawValue
  );
  return participant?.id ?? null;
}

function resolveClassNodeKey(nodeElement: Element, parsed: any) {
  const rawIdCandidates = [nodeElement.getAttribute("data-id"), nodeElement.getAttribute("id")]
    .map((value) => value?.trim())
    .filter(Boolean);

  for (const candidate of rawIdCandidates) {
    const directMatch = parsed.nodes.find((node: any) => node.id === candidate);
    if (directMatch) {
      return directMatch.id;
    }
  }

  const text = normalizePreviewText(nodeElement.textContent ?? "");
  if (!text) {
    return null;
  }

  const matches = parsed.nodes.filter((node: any) => {
    const title = normalizePreviewText(node.title ?? node.id);
    return title && text.includes(title);
  });
  return matches.length === 1 ? matches[0].id : null;
}

function resolveErNodeKey(nodeElement: Element, parsed: any) {
  const text = normalizePreviewText(nodeElement.textContent ?? "");
  if (!text) {
    return null;
  }

  const matches = parsed.nodes.filter((node: any) => {
    const title = normalizePreviewText(node.title ?? node.id);
    return title && text.includes(title);
  });
  return matches.length === 1 ? matches[0].id : null;
}

function buildFlowchartNodeSelection(sourceMap: any, nodeId: string | null) {
  const node = sourceMap?.type === "flowchart"
    ? sourceMap.parsed?.nodes.find((item: any) => item.id === nodeId)
    : null;
  return createPreviewSelection(node?.sourceLines ?? []);
}

function buildFlowchartEdgeSelection(sourceMap: any, from: string | null, to: string | null) {
  const parsed = sourceMap?.type === "flowchart" ? sourceMap.parsed : null;
  if (!parsed || !from || !to) {
    return null;
  }

  const lines = new Set<number>();
  for (const edge of parsed.edges) {
    if (edge.from === from && edge.to === to) {
      addLineRange(lines, edge.lineStart, edge.lineEnd);
    }
  }
  return createPreviewSelection(lines);
}

function buildSequenceParticipantSelection(sourceMap: any, participantId: string | null) {
  const parsed = sourceMap?.type === "sequence" ? sourceMap.parsed : null;
  if (!parsed || !participantId) {
    return null;
  }

  const participant = parsed.participants.find((item: any) => item.id === participantId);
  const lines = new Set<number>(participant?.sourceLines ?? []);
  for (const event of parsed.events) {
    if (sequenceEventIncludesParticipant(event, participantId)) {
      addLineRange(lines, event.lineStart, event.lineEnd);
    }
  }
  return createPreviewSelection(lines);
}

function buildSequenceMessageSelection(sourceMap: any, index: number) {
  const parsed = sourceMap?.type === "sequence" ? sourceMap.parsed : null;
  if (!parsed || !Number.isInteger(index)) {
    return null;
  }

  const messages = parsed.events.filter((event: any) => event.type === "message");
  const target = messages[index];
  if (!target) {
    return null;
  }

  const lines = new Set<number>();
  for (const message of messages) {
    if (message.from === target.from && message.to === target.to && message.text === target.text) {
      addLineRange(lines, message.lineStart, message.lineEnd);
    }
  }

  return createPreviewSelection(lines);
}

function buildSequenceNoteSelection(sourceMap: any, index: number) {
  const parsed = sourceMap?.type === "sequence" ? sourceMap.parsed : null;
  if (!parsed || !Number.isInteger(index)) {
    return null;
  }

  const notes = parsed.events.filter((event: any) => event.type === "note");
  const target = notes[index];
  if (!target) {
    return null;
  }

  const targetKey = buildSequenceNoteKey(target);
  const lines = new Set<number>();
  for (const note of notes) {
    if (buildSequenceNoteKey(note) === targetKey) {
      addLineRange(lines, note.lineStart, note.lineEnd);
    }
  }
  return createPreviewSelection(lines);
}

function buildPieSectionSelection(sourceMap: any, sectionId: string | null) {
  const parsed = sourceMap?.type === "pie" ? sourceMap.parsed : null;
  const section = parsed?.sections.find((item: any) => item.id === sectionId);
  return section ? createPreviewSelection([section.lineStart]) : null;
}

function buildJourneySectionSelection(sourceMap: any, sectionId: string | null) {
  const parsed = sourceMap?.type === "journey" ? sourceMap.parsed : null;
  if (!parsed || !sectionId) {
    return null;
  }

  const section = parsed.sections.find((item: any) => item.id === sectionId);
  if (!section) {
    return null;
  }

  const lines = new Set<number>(section.sourceLines ?? []);
  for (const task of parsed.tasks) {
    if (task.sectionId === sectionId) {
      addLineRange(lines, task.lineStart, task.lineEnd);
    }
  }
  return createPreviewSelection(lines);
}

function buildJourneyTaskSelection(sourceMap: any, taskId: string | null) {
  const parsed = sourceMap?.type === "journey" ? sourceMap.parsed : null;
  const task = parsed?.tasks.find((item: any) => item.id === taskId);
  return task ? createPreviewSelection([task.lineStart]) : null;
}

function buildClassNodeSelection(sourceMap: any, nodeId: string | null) {
  const parsed = sourceMap?.type === "class" ? sourceMap.parsed : null;
  const node = parsed?.nodes.find((item: any) => item.id === nodeId);
  return createPreviewSelection(node?.sourceLines ?? []);
}

function buildClassEdgeSelection(sourceMap: any, index: number) {
  const parsed = sourceMap?.type === "class" ? sourceMap.parsed : null;
  const edge = Number.isInteger(index) ? parsed?.edges[index] : null;
  return edge ? createPreviewSelection([edge.lineStart]) : null;
}

function buildErNodeSelection(sourceMap: any, nodeId: string | null) {
  const parsed = sourceMap?.type === "er" ? sourceMap.parsed : null;
  const node = parsed?.nodes.find((item: any) => item.id === nodeId);
  return createPreviewSelection(node?.sourceLines ?? []);
}

function buildErEdgeSelection(sourceMap: any, index: number) {
  const parsed = sourceMap?.type === "er" ? sourceMap.parsed : null;
  const edge = Number.isInteger(index) ? parsed?.edges[index] : null;
  return edge ? createPreviewSelection([edge.lineStart]) : null;
}

function buildStateNodeSelection(sourceMap: any, nodeId: string | null) {
  const parsed = sourceMap?.type === "state" ? sourceMap.parsed : null;
  const node = parsed?.states.find((item: any) => item.id === nodeId);
  return createPreviewSelection(node?.sourceLines ?? []);
}

function buildStateNoteSelection(sourceMap: any, noteId: string | null) {
  const parsed = sourceMap?.type === "state" ? sourceMap.parsed : null;
  const note = parsed?.notes.find((item: any) => item.id === noteId);
  if (!note) {
    return null;
  }

  const lines = new Set<number>();
  addLineRange(lines, note.lineStart, note.lineEnd);
  return createPreviewSelection(lines);
}

function buildStateGroupSelection(sourceMap: any, groupId: string | null) {
  const parsed = sourceMap?.type === "state" ? sourceMap.parsed : null;
  const group = parsed?.states.find((item: any) => item.id === groupId && item.type === "group");
  if (!group) {
    return null;
  }

  const lines = new Set<number>(group.sourceLines ?? []);
  addLineRange(lines, group.lineStart, group.lineEnd);
  return createPreviewSelection(lines);
}

function buildStateEdgeSelection(sourceMap: any, index: number) {
  const parsed = sourceMap?.type === "state" ? sourceMap.parsed : null;
  const edge = Number.isInteger(index) ? parsed?.edges[index] : null;
  return edge ? createPreviewSelection([edge.lineStart]) : null;
}

function normalizePreviewText(value: string) {
  return String(value || "")
    .replace(/\s+/g, " ")
    .replace(/\u00A0/g, " ")
    .trim();
}

function buildSequenceNoteKey(note: any) {
  return `${note.placement}|${[...(note.targets ?? [])].sort().join(",")}|${note.text}`;
}

function sequenceEventIncludesParticipant(event: any, participantId: string) {
  if (event.type === "message") {
    return event.from === participantId || event.to === participantId;
  }
  if (event.type === "note") {
    return event.targets?.includes(participantId);
  }
  if (event.type === "activate" || event.type === "deactivate") {
    return event.participant === participantId;
  }
  return false;
}

function createPreviewSelection(lines: Iterable<number>) {
  const normalizedLines = [...new Set([...lines].filter((line) => Number.isInteger(line) && line > 0))].sort(
    (left, right) => left - right
  );
  if (!normalizedLines.length) {
    return null;
  }

  return {
    lines: normalizedLines,
    primaryLine: normalizedLines[0] ?? null
  };
}

function addLineRange(target: Set<number>, lineStart: number, lineEnd = lineStart) {
  if (!Number.isInteger(lineStart) || !Number.isInteger(lineEnd)) {
    return;
  }

  for (let line = lineStart; line <= lineEnd; line += 1) {
    target.add(line);
  }
}
