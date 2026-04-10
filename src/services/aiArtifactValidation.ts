import { sanitizeAiMermaidText, sanitizeAiMindmapMarkdown } from "@/ai-utils.js";
import { t } from "@/services/i18n";
import { renderMermaidSvg } from "@/services/mermaidRenderer";
import type { ArtifactValidationDetails } from "@/services/aiArtifactOrchestration";

const MERMAID_DECLARATION_PATTERN =
  /^\s*(flowchart|graph|sequenceDiagram|classDiagram|stateDiagram(?:-v2)?|erDiagram|journey|gantt|pie(?:\s+showData)?|mindmap|timeline|quadrantChart|requirementDiagram|gitGraph|C4Context|C4Container|C4Component|C4Dynamic|C4Deployment|architecture-beta|packet-beta|xychart-beta|kanban|block-beta|sankey-beta)\b/im;
const MERMAID_TOP_LEVEL_DECLARATION_PATTERN =
  /^\s*(flowchart|graph|sequenceDiagram|classDiagram|stateDiagram(?:-v2)?|erDiagram|journey|gantt|pie(?:\s+showData)?|mindmap|timeline|quadrantChart|requirementDiagram|gitGraph|C4Context|C4Container|C4Component|C4Dynamic|C4Deployment|architecture-beta|packet-beta|xychart-beta|kanban|block-beta|sankey-beta)\b/gim;
const SUPPORTED_MERMAID_TYPES = new Set([
  "flowchart",
  "graph",
  "sequencediagram",
  "classdiagram",
  "statediagram",
  "statediagram-v2",
  "erdiagram",
  "journey",
  "gantt",
  "pie",
  "mindmap",
  "timeline",
  "quadrantchart",
  "requirementdiagram",
  "gitgraph",
  "c4context",
  "c4container",
  "c4component",
  "c4dynamic",
  "c4deployment",
  "architecture-beta",
  "packet-beta",
  "xychart-beta",
  "kanban",
  "block-beta",
  "sankey-beta"
]);
const MERMAID_UNSUPPORTED_DECLARATION_PATTERN =
  /^\s*([A-Za-z][A-Za-z0-9-]*)\b(?!\s*(?:[:{[]|-->))/m;
const MAX_MINDMAP_CHILD_DEPTH = 3;

type MermaidReasonCode =
  | "render-error"
  | "multiple-declarations"
  | "unsupported-diagram-type"
  | "empty-output"
  | "syntax-error";

type MindmapReasonCode =
  | "empty-root"
  | "parse-error"
  | "empty-structure"
  | "too-deep"
  | "invalid-outline";

function uniqueReasonCodes<T extends string>(values: T[]): T[] {
  return Array.from(new Set(values.map((value) => String(value ?? "").trim()).filter(Boolean))) as T[];
}

function buildValidationDetails(issueReasons: string[]): ArtifactValidationDetails {
  const normalizedReasons = uniqueReasonCodes(issueReasons);
  return {
    failureStage: null,
    repairTriggeredByValidator: normalizedReasons.length > 0,
    issueCount: normalizedReasons.length,
    issueReasons: normalizedReasons,
    selectedLibraries: []
  };
}

function resolveMermaidIssueMessage(reason: MermaidReasonCode, fallback = "") {
  if (reason === "empty-output") {
    return t("ai.error.emptyResponse");
  }
  if (reason === "multiple-declarations") {
    return "Mermaid output must contain exactly one top-level diagram declaration.";
  }
  if (reason === "unsupported-diagram-type") {
    return "The Mermaid draft uses an unsupported top-level diagram type for this editor.";
  }
  if (reason === "render-error") {
    return fallback || "Mermaid rendering failed.";
  }
  return fallback || "Mermaid syntax is invalid.";
}

function resolveMindmapIssueMessage(reason: MindmapReasonCode, fallback = "") {
  if (reason === "empty-root") {
    return "Mindmap outline must start with exactly one root topic.";
  }
  if (reason === "empty-structure") {
    return t("mindmap.ai.error.emptyDiagram");
  }
  if (reason === "too-deep") {
    return "Mindmap outline is too deep. Keep it within three child levels below the root.";
  }
  if (reason === "invalid-outline") {
    return fallback || "Mindmap outline contains an invalid hierarchy.";
  }
  return fallback || "Mindmap outline could not be parsed.";
}

function extractMermaidDeclarations(source: string) {
  return [...source.matchAll(MERMAID_TOP_LEVEL_DECLARATION_PATTERN)]
    .map((match) => String(match[1] ?? "").trim())
    .filter(Boolean);
}

function resolveMermaidUnsupportedReason(source: string) {
  const firstDeclaration = source.match(MERMAID_DECLARATION_PATTERN)?.[1] ?? "";
  if (firstDeclaration && !SUPPORTED_MERMAID_TYPES.has(firstDeclaration.toLowerCase())) {
    return "unsupported-diagram-type" as const;
  }

  const firstNonEmptyLine = source
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .find(Boolean);
  const unsupportedMatch = firstNonEmptyLine?.match(MERMAID_UNSUPPORTED_DECLARATION_PATTERN);
  if (unsupportedMatch?.[1] && !SUPPORTED_MERMAID_TYPES.has(unsupportedMatch[1].toLowerCase())) {
    return "unsupported-diagram-type" as const;
  }

  return null;
}

function getMindmapChildDepth(node: unknown, depth = 0): number {
  const children = Array.isArray((node as { children?: unknown[] } | null)?.children)
    ? (node as { children: unknown[] }).children
    : [];
  if (!children.length) {
    return depth;
  }

  return Math.max(...children.map((child) => getMindmapChildDepth(child, depth + 1)));
}

export async function validateMermaidArtifact(options: {
  source: string;
  config: Record<string, unknown>;
}) {
  const canonicalContent = sanitizeAiMermaidText(options.source);
  if (!canonicalContent) {
    return {
      valid: false,
      message: resolveMermaidIssueMessage("empty-output"),
      canonicalContent: "",
      validationDetails: buildValidationDetails(["empty-output" satisfies MermaidReasonCode])
    };
  }

  const declarations = extractMermaidDeclarations(canonicalContent);
  if (declarations.length > 1) {
    return {
      valid: false,
      message: resolveMermaidIssueMessage("multiple-declarations"),
      canonicalContent,
      validationDetails: buildValidationDetails(["multiple-declarations" satisfies MermaidReasonCode])
    };
  }

  const unsupportedReason = resolveMermaidUnsupportedReason(canonicalContent);
  if (unsupportedReason) {
    return {
      valid: false,
      message: resolveMermaidIssueMessage(unsupportedReason),
      canonicalContent,
      validationDetails: buildValidationDetails([unsupportedReason])
    };
  }

  try {
    await renderMermaidSvg(canonicalContent, options.config);
    return {
      valid: true,
      message: "",
      canonicalContent,
      validationDetails: buildValidationDetails([])
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    const issueReason = /parse|syntax|lexical|expect/i.test(errorMessage)
      ? ("syntax-error" satisfies MermaidReasonCode)
      : ("render-error" satisfies MermaidReasonCode);
    return {
      valid: false,
      message: resolveMermaidIssueMessage(issueReason, errorMessage),
      canonicalContent,
      validationDetails: buildValidationDetails([issueReason])
    };
  }
}

export async function validateMindmapArtifact(options: {
  source: string;
  baseDocument?: unknown | null;
}) {
  const canonicalContent = sanitizeAiMindmapMarkdown(options.source);
  const {
    isMeaningfulMindmapDocument,
    parseMindmapMarkdownText
  } = await import("@/mindmap/simple-mind-map-host.js");

  if (!canonicalContent) {
    return {
      valid: false,
      message: resolveMindmapIssueMessage("empty-root"),
      canonicalContent: "",
      document: null,
      validationDetails: buildValidationDetails(["empty-root" satisfies MindmapReasonCode])
    };
  }

  try {
    const document = (
      parseMindmapMarkdownText as (text: string, baseDocument?: unknown | null) => unknown
    )(canonicalContent, options.baseDocument ?? null);
    if (!isMeaningfulMindmapDocument(document)) {
      return {
        valid: false,
        message: resolveMindmapIssueMessage("empty-structure"),
        canonicalContent,
        document: null,
        validationDetails: buildValidationDetails(["empty-structure" satisfies MindmapReasonCode])
      };
    }

    const maxChildDepth = getMindmapChildDepth((document as { root?: unknown } | null)?.root ?? null, 0);
    if (maxChildDepth > MAX_MINDMAP_CHILD_DEPTH) {
      return {
        valid: false,
        message: resolveMindmapIssueMessage("too-deep"),
        canonicalContent,
        document: null,
        validationDetails: buildValidationDetails(["too-deep" satisfies MindmapReasonCode])
      };
    }

    return {
      valid: true,
      message: "",
      canonicalContent,
      document,
      validationDetails: buildValidationDetails([])
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    const normalizedMessage = errorMessage.toLowerCase();
    let issueReason: MindmapReasonCode = "parse-error";
    if (normalizedMessage.includes("exactly one root topic") ||
      normalizedMessage.includes("start with a root topic") ||
      normalizedMessage.includes("valid root topic")
    ) {
      issueReason = "empty-root";
    } else if (normalizedMessage.includes("invalid hierarchy")) {
      issueReason = "invalid-outline";
    }

    return {
      valid: false,
      message: resolveMindmapIssueMessage(issueReason, errorMessage),
      canonicalContent,
      document: null,
      validationDetails: buildValidationDetails([issueReason])
    };
  }
}
