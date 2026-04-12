import {
  getAiShapeLibraryDetail,
  importAiSkillPackage,
  listAiShapeLibraryPacks,
  listAiSkills,
  removeAiSkill,
  resolveAiExecutionPlan,
  setAiSkillEnabled,
  validateAiDrawioSemantics as validateAiDrawioSemanticsRemote
} from "@/services/aiService";
import { isTauriEnvironment } from "@/services/desktopApi";
import type {
  AiSemanticValidationResult,
  AiExecutionPlanSnapshot,
  AiSkillDescriptor,
  AiTool,
  GetAiShapeLibraryDetailPayload,
  GetAiShapeLibraryDetailResult,
  ImportAiSkillPackagePayload,
  RemoveAiSkillPayload,
  ResolveAiExecutionPlanPayload,
  ResolveAiExecutionPlanResult,
  SetAiSkillEnabledPayload,
  ShapeLibraryPack
} from "@/types/workbench";

export async function loadAiShapeLibraryPacks(tool?: AiTool | null) {
  return listAiShapeLibraryPacks({ tool: tool ?? null });
}

export async function loadAiShapeLibraryDetail(
  payload: GetAiShapeLibraryDetailPayload
): Promise<GetAiShapeLibraryDetailResult> {
  return getAiShapeLibraryDetail(payload);
}

export async function loadAiSkills(tool?: AiTool | null) {
  return listAiSkills({ tool: tool ?? null });
}

export async function importLocalAiSkill(payload: ImportAiSkillPackagePayload) {
  return importAiSkillPackage(payload);
}

export async function deleteLocalAiSkill(payload: RemoveAiSkillPayload) {
  return removeAiSkill(payload);
}

export async function updateAiSkillEnabled(payload: SetAiSkillEnabledPayload) {
  return setAiSkillEnabled(payload);
}

export async function resolveCapabilityExecutionPlan(
  payload: ResolveAiExecutionPlanPayload
): Promise<ResolveAiExecutionPlanResult> {
  return resolveAiExecutionPlan(payload);
}

export interface DrawioSemanticIssue {
  cellId: string;
  key: string;
  value: string;
  packId: string;
  reason: string;
  allowedValues: string[];
  fallbackValues: string[];
  legalCandidates?: string[];
}

export interface DrawioSemanticValidationResult {
  valid: boolean;
  issues: DrawioSemanticIssue[];
  message: string;
  repairMessage?: string;
  selectedLibraries?: string[];
}

const VENDOR_SHAPE_PACKS = [
  ["mxgraph.aws4.", "aws4"],
  ["mxgraph.gcp2.", "gcp2"],
  ["mxgraph.kubernetes.", "kubernetes"],
  ["mxgraph.bpmn.", "bpmn"],
  ["mxgraph.flowchart.", "flowchart"],
  ["mxGraph.flowchart.", "flowchart"]
] as const;

export function validateDrawioSemanticTokens(
  xml: string,
  executionPlan: AiExecutionPlanSnapshot | null,
  packs: ShapeLibraryPack[]
): DrawioSemanticValidationResult {
  const document = new DOMParser().parseFromString(String(xml ?? "").trim(), "application/xml");
  if (document.querySelector("parsererror")) {
    return {
      valid: true,
      issues: [],
      message: ""
    };
  }

  const packIndex = new Map(packs.map((pack) => [pack.id, pack]));
  const selectedPacks = (executionPlan?.selectedLibraryIds ?? [])
    .map((packId) => packIndex.get(packId))
    .filter((pack): pack is ShapeLibraryPack => Boolean(pack));
  const selectedPackIds = new Set(selectedPacks.map((pack) => pack.id));
  const cells = Array.from(document.querySelectorAll("mxCell[style]"));
  const issues: DrawioSemanticIssue[] = [];

  for (const cell of cells) {
    const cellId = cell.getAttribute("id") ?? "";
    const styleMap = parseDrawioStyleMap(cell.getAttribute("style") ?? "");
    const shapeValue = styleMap.shape ?? "";
    const shapePackId = resolveShapePackId(shapeValue);

    if (shapePackId) {
      const issue = validateShapeStyleToken(cellId, shapePackId, shapeValue, selectedPackIds, packIndex);
      if (issue) {
        issues.push(issue);
      }
    }

    if (styleMap.resIcon?.startsWith("mxgraph.aws4.")) {
      const issue = validateParamToken(cellId, "resIcon", "aws4", styleMap.resIcon, selectedPackIds, packIndex);
      if (issue) {
        issues.push(issue);
      }
    }

    if (styleMap.prIcon) {
      const issue = validateParamToken(cellId, "prIcon", "kubernetes", styleMap.prIcon, selectedPackIds, packIndex);
      if (issue) {
        issues.push(issue);
      }
    }

    if (styleMap.image?.startsWith("img/lib/azure2/")) {
      const issue = validateParamToken(cellId, "image", "azure2", styleMap.image, selectedPackIds, packIndex);
      if (issue) {
        issues.push(issue);
      }
    }

    if (shapeValue.startsWith("mxgraph.bpmn.") || styleMap.symbol || styleMap.background || styleMap.outline) {
      for (const key of ["symbol", "background", "outline"] as const) {
        const value = styleMap[key];
        if (!value) {
          continue;
        }
        const issue = validateParamToken(cellId, key, "bpmn", value, selectedPackIds, packIndex);
        if (issue) {
          issues.push(issue);
        }
      }
    }
  }

  return {
    valid: issues.length === 0,
    issues,
    message: issues.length ? buildSemanticRepairMessage(issues, selectedPacks) : "",
    repairMessage: issues.length ? buildSemanticRepairMessage(issues, selectedPacks) : "",
    selectedLibraries: executionPlan?.selectedLibraryIds ?? []
  };
}

export async function validateDrawioSemantics(
  xml: string,
  executionPlan: AiExecutionPlanSnapshot | null,
  debugTraceId?: string | null
): Promise<AiSemanticValidationResult> {
  const normalizedXml = String(xml ?? "").trim();
  if (!normalizedXml) {
    return {
      valid: true,
      issues: [],
      repairMessage: "",
      selectedLibraries: executionPlan?.selectedLibraryIds ?? []
    };
  }

  const tauriEnvironment =
    typeof isTauriEnvironment === "function" && isTauriEnvironment();
  const canUseDesktopValidator =
    tauriEnvironment ||
    typeof window !== "undefined" &&
      typeof window.__MERMAID_TOOL_DESKTOP_API__?.validateAiDrawioSemantics === "function";

  if (canUseDesktopValidator) {
    try {
      return await validateAiDrawioSemanticsRemote({
        xml: normalizedXml,
        executionPlan,
        debugTraceId: debugTraceId ?? null
      });
    } catch (error) {
      console.warn("validateAiDrawioSemantics fallback", error);
    }
  }

  const packs = await loadAiShapeLibraryPacks("drawio");
  const localResult = validateDrawioSemanticTokens(normalizedXml, executionPlan, packs);
  return {
    valid: localResult.valid,
    issues: localResult.issues.map((issue) => ({
      ...issue,
      legalCandidates: []
    })),
    repairMessage: localResult.repairMessage ?? localResult.message,
    selectedLibraries: localResult.selectedLibraries ?? executionPlan?.selectedLibraryIds ?? []
  };
}

export function extractSlashSkillQuery(prompt: string) {
  const text = String(prompt ?? "");
  const match = text.match(/(?:^|\s)\/([a-z0-9-]*)$/iu);
  return match?.[1]?.toLowerCase() ?? "";
}

export function filterSlashSkills(skills: AiSkillDescriptor[], prompt: string) {
  const query = extractSlashSkillQuery(prompt);
  if (!query) {
    return [];
  }

  return skills.filter((skill) => {
    const haystack = [
      skill.id,
      skill.title,
      ...skill.match.keywords,
      ...skill.libraryRefs
    ]
      .join(" ")
      .toLowerCase();
    return haystack.includes(query);
  });
}

export function applySlashSkillSelection(
  prompt: string,
  skill: AiSkillDescriptor,
  currentManualSkillIds: string[] = []
) {
  const text = String(prompt ?? "");
  const nextPrompt = text.replace(/(?:^|\s)\/([a-z0-9-]*)$/iu, " ").replace(/\s+/gu, " ").trimStart();
  return {
    prompt: nextPrompt,
    manualSkillIds: Array.from(
      new Set([
        ...currentManualSkillIds.map((entry) => String(entry ?? "").trim()).filter(Boolean),
        skill.id
      ])
    ).slice(0, 3)
  };
}

function parseDrawioStyleMap(style: string) {
  return String(style ?? "")
    .split(";")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .reduce<Record<string, string>>((accumulator, entry) => {
      const [key, ...rest] = entry.split("=");
      if (!key) {
        return accumulator;
      }
      accumulator[key] = rest.join("=").trim();
      return accumulator;
    }, {});
}

function resolveShapePackId(shapeValue: string) {
  for (const [prefix, packId] of VENDOR_SHAPE_PACKS) {
    if (shapeValue.startsWith(prefix)) {
      return packId;
    }
  }

  return "";
}

function validateShapeStyleToken(
  cellId: string,
  packId: string,
  value: string,
  selectedPackIds: Set<string>,
  packIndex: Map<string, ShapeLibraryPack>
) {
  const pack = packIndex.get(packId);
  if (!pack) {
    return null;
  }

  if (!selectedPackIds.has(packId)) {
    return buildIssue(cellId, "shape", value, packId, "library-not-selected", pack);
  }

  const normalizedShapeName = resolvePackValueTail(value, packId);
  if (!normalizedShapeName || !pack.allowedShapes.some((shape) => shape.toLowerCase() === normalizedShapeName.toLowerCase())) {
    return buildIssue(cellId, "shape", value, packId, "shape-not-registered", pack);
  }

  return null;
}

function validateParamToken(
  cellId: string,
  key: string,
  packId: string,
  value: string,
  selectedPackIds: Set<string>,
  packIndex: Map<string, ShapeLibraryPack>
) {
  const pack = packIndex.get(packId);
  if (!pack) {
    return null;
  }

  if (!selectedPackIds.has(packId)) {
    return buildIssue(cellId, key, value, packId, "library-not-selected", pack);
  }

  const allowedValues = pack.allowedParams[key] ?? [];
  const normalizedValue =
    key === "resIcon"
      ? resolvePackValueTail(value, packId)
      : key === "image"
        ? value
        : value;

  if (allowedValues.length && !allowedValues.some((entry) => entry.toLowerCase() === normalizedValue.toLowerCase())) {
    return buildIssue(cellId, key, value, packId, `${key}-not-registered`, pack);
  }

  return null;
}

function resolvePackValueTail(value: string, packId: string) {
  if (packId === "aws4" && value.startsWith("mxgraph.aws4.")) {
    return value.slice("mxgraph.aws4.".length);
  }

  if (packId === "gcp2" && value.startsWith("mxgraph.gcp2.")) {
    return value.slice("mxgraph.gcp2.".length);
  }

  if (packId === "kubernetes" && value.startsWith("mxgraph.kubernetes.")) {
    return value.slice("mxgraph.kubernetes.".length);
  }

  if (packId === "bpmn" && value.startsWith("mxgraph.bpmn.")) {
    return value.slice("mxgraph.bpmn.".length);
  }

  if (packId === "flowchart" && value.toLowerCase().startsWith("mxgraph.flowchart.")) {
    return value.slice(value.indexOf(".flowchart.") + ".flowchart.".length);
  }

  return value;
}

function buildIssue(
  cellId: string,
  key: string,
  value: string,
  packId: string,
  reason: string,
  pack: ShapeLibraryPack
): DrawioSemanticIssue {
  const allowedValues =
    key === "shape"
      ? pack.allowedShapes
      : (pack.allowedParams[key] ?? []);

  return {
    cellId,
    key,
    value,
    packId,
    reason,
    allowedValues,
    fallbackValues: pack.degradeTo
  };
}

function buildSemanticRepairMessage(issues: DrawioSemanticIssue[], selectedPacks: ShapeLibraryPack[]) {
  const lines = ["The previous draw.io draft failed registry-aware semantic validation."];

  for (const issue of issues) {
    lines.push(
      `- Cell ${issue.cellId || "(unknown)"} has illegal ${issue.key}="${issue.value}" for ${issue.packId} because ${issue.reason}.`
    );
    if (issue.allowedValues.length) {
      lines.push(`  Allowed ${issue.key} values: ${issue.allowedValues.slice(0, 20).join(", ")}`);
    }
    if (issue.fallbackValues.length) {
      lines.push(`  Fallback: ${issue.fallbackValues.join(", ")}`);
    }
  }

  if (selectedPacks.length) {
    lines.push(
      `Selected libraries: ${selectedPacks.map((pack) => pack.id).join(", ")}. Only use tokens from those libraries.`
    );
  } else {
    lines.push("No vendor library was selected. Replace vendor-specific tokens with standard draw.io shapes.");
  }

  lines.push("Repair the XML without prose, preserve valid geometry and connections, and stop guessing unknown vendor syntax.");
  return lines.join("\n");
}
