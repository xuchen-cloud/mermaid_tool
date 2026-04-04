const DEFAULT_LAYOUT = "mindMap";
const DEFAULT_ROOT_TEXT = "Central Topic";

function cloneSerializable(value) {
  return JSON.parse(JSON.stringify(value));
}

function normalizeNode(node, fallbackText = "Topic") {
  const normalized = node && typeof node === "object" ? cloneSerializable(node) : {};
  normalized.data = normalized.data && typeof normalized.data === "object" ? normalized.data : {};

  const text = String(normalized.data.text ?? "").trim();
  normalized.data.text = text || fallbackText;
  normalized.children = Array.isArray(normalized.children)
    ? normalized.children.map((child) => normalizeNode(child))
    : [];

  return normalized;
}

function createMindmapNode(text) {
  return {
    data: {
      text: String(text ?? "").trim() || "Topic",
      expand: true
    },
    children: []
  };
}

function applyShellDocument(targetDocument, shellDocument) {
  const nextDocument = normalizeMindmapDocument(targetDocument);
  if (!shellDocument || typeof shellDocument !== "object") {
    return nextDocument;
  }

  const shell = normalizeMindmapDocument(shellDocument);
  nextDocument.layout = shell.layout || nextDocument.layout;

  if (shell.theme) {
    nextDocument.theme = cloneSerializable(shell.theme);
  }

  if (shell.view) {
    nextDocument.view = cloneSerializable(shell.view);
  }

  return nextDocument;
}

function normalizeMarkdownIndent(rawIndent) {
  let width = 0;
  for (const char of String(rawIndent ?? "")) {
    width += char === "\t" ? 2 : 1;
  }
  return Math.max(0, Math.floor(width / 2));
}

function extractMarkdownNode(rawLine) {
  const line = String(rawLine ?? "").replace(/\r/g, "");
  const headingMatch = line.match(/^(#{1,6})\s+(.+?)\s*$/u);
  if (headingMatch?.[2]) {
    return {
      depth: headingMatch[1].length - 1,
      kind: "heading",
      text: headingMatch[2].trim()
    };
  }

  const listMatch = line.match(/^([ \t]*)([-*+]|\d+\.)\s+(.+?)\s*$/u);
  if (listMatch?.[3]) {
    return {
      depth: normalizeMarkdownIndent(listMatch[1]),
      kind: "list",
      text: listMatch[3].trim()
    };
  }

  return null;
}

export function createEmptyMindmapDocument() {
  return {
    layout: DEFAULT_LAYOUT,
    root: normalizeNode(
      {
        data: {
          text: DEFAULT_ROOT_TEXT,
          expand: true
        },
        children: []
      },
      DEFAULT_ROOT_TEXT
    )
  };
}

export function normalizeMindmapDocument(value) {
  const fallback = createEmptyMindmapDocument();
  if (!value || typeof value !== "object") {
    return fallback;
  }

  const candidate = cloneSerializable(value);
  const rootSource =
    candidate.root && typeof candidate.root === "object"
      ? candidate.root
      : candidate.data && typeof candidate.data === "object"
        ? candidate
        : fallback.root;

  const normalized = {
    layout: typeof candidate.layout === "string" && candidate.layout.trim() ? candidate.layout : DEFAULT_LAYOUT,
    root: normalizeNode(rootSource, DEFAULT_ROOT_TEXT)
  };

  normalized.root.data.expand = true;

  if (candidate.theme && typeof candidate.theme === "object") {
    normalized.theme = cloneSerializable(candidate.theme);
  }

  if (candidate.view && typeof candidate.view === "object") {
    normalized.view = cloneSerializable(candidate.view);
  }

  return normalized;
}

export function isMeaningfulMindmapDocument(document) {
  const normalized = normalizeMindmapDocument(document);
  return Boolean(
    normalized.root.children.length ||
      String(normalized.root.data.text ?? "").trim() !== DEFAULT_ROOT_TEXT
  );
}

export function parseMindmapMarkdownText(text, shellDocument = null) {
  const normalizedText = String(text ?? "").trim();
  if (!normalizedText) {
    throw new Error("Mindmap Markdown is empty.");
  }

  const tokens = normalizedText
    .split("\n")
    .map((line) => extractMarkdownNode(line))
    .filter(Boolean);

  if (!tokens.length) {
    throw new Error("Mindmap Markdown does not describe a valid root topic.");
  }

  let root = null;
  const stack = [];
  let currentHeadingDepth = -1;

  for (const token of tokens) {
    const textValue = String(token.text ?? "").trim();
    if (!textValue) {
      continue;
    }

    const absoluteDepth =
      token.kind === "heading"
        ? token.depth
        : currentHeadingDepth >= 0
          ? currentHeadingDepth + 1 + token.depth
          : token.depth;
    const node = createMindmapNode(textValue);

    if (token.kind === "heading") {
      currentHeadingDepth = token.depth;
    }

    if (absoluteDepth === 0) {
      if (root) {
        throw new Error("Mindmap Markdown must contain exactly one root topic.");
      }
      root = node;
      stack.length = 0;
      stack.push({ depth: 0, node });
      continue;
    }

    if (!root) {
      throw new Error("Mindmap Markdown must start with a root topic.");
    }

    while (stack.length && absoluteDepth <= stack[stack.length - 1].depth) {
      stack.pop();
    }

    const parent = stack[stack.length - 1]?.node;
    if (!parent) {
      throw new Error("Mindmap Markdown contains an invalid hierarchy.");
    }

    parent.children.push(node);
    stack.push({ depth: absoluteDepth, node });
  }

  if (!root) {
    throw new Error("Mindmap Markdown does not describe a valid root topic.");
  }

  return applyShellDocument(
    {
      ...createEmptyMindmapDocument(),
      root
    },
    shellDocument
  );
}

export function serializeMindmapMarkdown(document) {
  const normalized = normalizeMindmapDocument(document);
  const rootText = String(normalized.root?.data?.text ?? "").trim();
  if (!rootText) {
    return "";
  }

  const lines = [`# ${rootText}`];
  appendMarkdownChildren(lines, normalized.root.children, 1);
  return `${lines.join("\n").trim()}\n`;
}

function appendMarkdownChildren(lines, children, depth) {
  for (const child of children ?? []) {
    const text = String(child?.data?.text ?? "").trim();
    if (!text) {
      continue;
    }

    lines.push(`${"  ".repeat(Math.max(0, depth - 1))}- ${text}`);
    appendMarkdownChildren(lines, child.children, depth + 1);
  }
}

export {
  DEFAULT_LAYOUT,
  DEFAULT_ROOT_TEXT,
  cloneSerializable
};
