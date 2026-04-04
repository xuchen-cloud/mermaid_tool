const MERMAID_DIAGRAM_DECLARATION_PATTERN =
  /^(flowchart|graph|sequenceDiagram|classDiagram|stateDiagram(?:-v2)?|erDiagram|journey|gantt|pie(?:\s+showData)?|mindmap|timeline|quadrantChart|requirementDiagram|gitGraph|C4Context|C4Container|C4Component|C4Dynamic|C4Deployment|architecture-beta|packet-beta|xychart-beta|kanban|block-beta|sankey-beta)\b/i;

function normalizeLineIndent(rawLine) {
  let indent = 0;
  for (const char of String(rawLine ?? "")) {
    if (char === " ") {
      indent += 1;
      continue;
    }
    if (char === "\t") {
      indent += 2;
      continue;
    }
    break;
  }
  return indent;
}

function isSkippableMermaidPreambleLine(trimmedLine) {
  return (
    !trimmedLine ||
    trimmedLine.startsWith("%%")
  );
}

function stripMermaidFrontmatter(lines) {
  let index = 0;
  while (index < lines.length && !lines[index].trim()) {
    index += 1;
  }

  if (lines[index]?.trim() !== "---") {
    return lines;
  }

  index += 1;
  while (index < lines.length) {
    if (lines[index].trim() === "---") {
      return lines.slice(index + 1);
    }
    index += 1;
  }

  return lines;
}

export function getFirstMermaidDiagramDeclaration(source) {
  const lines = stripMermaidFrontmatter(String(source ?? "").replace(/\r\n/g, "\n").split("\n"));

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const trimmed = line.trim();
    if (isSkippableMermaidPreambleLine(trimmed)) {
      continue;
    }

    const match = trimmed.match(MERMAID_DIAGRAM_DECLARATION_PATTERN);
    if (!match) {
      return {
        type: null,
        declaration: "",
        lineIndex: index,
        sourceLine: line
      };
    }

    const declaration = match[1] ?? "";
    const normalizedType = declaration.toLowerCase() === "graph" ? "flowchart" : declaration;
    return {
      type: normalizedType,
      declaration,
      lineIndex: index,
      sourceLine: line
    };
  }

  return {
    type: null,
    declaration: "",
    lineIndex: -1,
    sourceLine: ""
  };
}

export function getMermaidDiagramType(source) {
  return getFirstMermaidDiagramDeclaration(source).type;
}

export function isMermaidDiagramType(source, expectedType) {
  return getMermaidDiagramType(source) === String(expectedType ?? "").trim();
}

export function getMermaidContentLinesAfterDeclaration(source) {
  const lines = stripMermaidFrontmatter(String(source ?? "").replace(/\r\n/g, "\n").split("\n"));
  const declaration = getFirstMermaidDiagramDeclaration(source);
  if (declaration.lineIndex < 0) {
    return [];
  }

  return lines.slice(declaration.lineIndex + 1).map((line) => ({
    raw: line,
    trimmed: line.trim(),
    indent: normalizeLineIndent(line)
  }));
}

export function isSkippableMermaidLine(line) {
  const trimmed = String(line ?? "").trim();
  return !trimmed || trimmed.startsWith("%%");
}
