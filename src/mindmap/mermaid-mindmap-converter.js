import { getMermaidContentLinesAfterDeclaration, isMermaidDiagramType, isSkippableMermaidLine } from "../mermaid-source.js";
import { createEmptyMindmapDocument, normalizeMindmapDocument } from "./mindmap-document.js";

function stripMindmapDecorators(value) {
  let nextValue = String(value ?? "").trim();

  while (true) {
    const previousValue = nextValue;
    nextValue = nextValue
      .replace(/::icon\([^)]*\)\s*$/u, "")
      .replace(/:::[\w-]+(?:\s+[\w-]+)*\s*$/u, "")
      .trim();
    if (nextValue === previousValue) {
      return nextValue;
    }
  }
}

function stripWrappingQuotes(value) {
  const trimmed = String(value ?? "").trim();
  if (!trimmed) {
    return "";
  }

  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'")) ||
    (trimmed.startsWith("`") && trimmed.endsWith("`"))
  ) {
    return trimmed.slice(1, -1).trim();
  }

  return trimmed;
}

function parseMindmapNodeText(lineText) {
  const value = stripMindmapDecorators(lineText);
  if (!value) {
    return "";
  }

  const shapePatterns = [
    /^[A-Za-z0-9_:-]+\s*\(\(\s*([\s\S]+?)\s*\)\)$/u,
    /^[A-Za-z0-9_:-]+\s*\[\(\s*([\s\S]+?)\s*\)\]$/u,
    /^[A-Za-z0-9_:-]+\s*\(\[\s*([\s\S]+?)\s*\]\)$/u,
    /^[A-Za-z0-9_:-]+\s*\[\[\s*([\s\S]+?)\s*\]\]$/u,
    /^[A-Za-z0-9_:-]+\s*\[\s*([\s\S]+?)\s*\]$/u,
    /^[A-Za-z0-9_:-]+\s*\(\s*([\s\S]+?)\s*\)$/u,
    /^[A-Za-z0-9_:-]+\s*\{\{\s*([\s\S]+?)\s*\}\}$/u,
    /^[A-Za-z0-9_:-]+\s*\{\s*([\s\S]+?)\s*\}$/u,
    /^[A-Za-z0-9_:-]+\s*>\s*([\s\S]+?)\s*\]$/u,
    /^[A-Za-z0-9_:-]+\s*\)\s*([\s\S]+?)\s*\($/u,
    /^[A-Za-z0-9_:-]+\s*\)\)\s*([\s\S]+?)\s*\(\($/u
  ];

  for (const pattern of shapePatterns) {
    const match = value.match(pattern);
    if (match?.[1]) {
      return stripWrappingQuotes(match[1]);
    }
  }

  const unnamedShapePatterns = [
    /^\(\(\s*([\s\S]+?)\s*\)\)$/u,
    /^\[\(\s*([\s\S]+?)\s*\)\]$/u,
    /^\(\[\s*([\s\S]+?)\s*\]\)$/u,
    /^\[\[\s*([\s\S]+?)\s*\]\]$/u,
    /^\[\s*([\s\S]+?)\s*\]$/u,
    /^\(\s*([\s\S]+?)\s*\)$/u,
    /^\{\{\s*([\s\S]+?)\s*\}\}$/u,
    /^\{\s*([\s\S]+?)\s*\}$/u,
    /^\)\s*([\s\S]+?)\s*\($/u,
    /^\)\)\s*([\s\S]+?)\s*\(\($/u
  ];

  for (const pattern of unnamedShapePatterns) {
    const match = value.match(pattern);
    if (match?.[1]) {
      return stripWrappingQuotes(match[1]);
    }
  }

  return stripWrappingQuotes(value);
}

function createMindmapNode(text) {
  return {
    data: {
      text,
      expand: true
    },
    children: []
  };
}

export function convertMermaidMindmapToDocument(source) {
  if (!isMermaidDiagramType(source, "mindmap")) {
    throw new Error("Only Mermaid mindmap diagrams can be exported as mindmap files.");
  }

  const lines = getMermaidContentLinesAfterDeclaration(source);
  const stack = [];
  let root = null;
  let rootIndent = 0;

  for (const line of lines) {
    if (isSkippableMermaidLine(line.trimmed)) {
      continue;
    }

    const text = parseMindmapNodeText(line.trimmed);
    if (!text) {
      continue;
    }

    const node = createMindmapNode(text);
    if (!root) {
      root = node;
      rootIndent = line.indent;
      stack.push(node);
      continue;
    }

    const relativeIndent = Math.max(1, line.indent - rootIndent);
    const requestedDepth = Math.max(1, Math.round(relativeIndent / 2));
    const depth = Math.min(requestedDepth, stack.length);

    while (stack.length > depth) {
      stack.pop();
    }

    const parent = stack[stack.length - 1] ?? root;
    parent.children.push(node);
    stack.push(node);
  }

  if (!root) {
    throw new Error("The Mermaid mindmap source does not contain a valid root node.");
  }

  return normalizeMindmapDocument({
    ...createEmptyMindmapDocument(),
    root
  });
}
