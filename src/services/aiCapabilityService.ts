import {
  createSkillPackage,
  getAiShapeLibraryDetail,
  getWorkspaceCapabilityTrustStatus,
  installSkillPackage,
  listAiShapeLibraryPacks,
  listSkillPackages,
  resolveCapabilityPlan,
  setWorkspaceCapabilityTrustStatus,
  setSkillPackageEnabled,
  uninstallSkillPackage,
  validateAiDrawioArtifact as validateAiDrawioArtifactRemote,
  validateAiDrawioSemantics as validateAiDrawioSemanticsRemote
} from "@/services/aiService";
import { isTauriEnvironment } from "@/services/desktopApi";
import type {
  AiDrawioArtifactValidationResult,
  AiSemanticValidationResult,
  AiArtifactFailureStage,
  CapabilityPlanSnapshot,
  SkillPackageDescriptor,
  AiTool,
  CreateSkillPackagePayload,
  GetAiShapeLibraryDetailPayload,
  GetAiShapeLibraryDetailResult,
  InstallSkillPackagePayload,
  UninstallSkillPackagePayload,
  ResolveCapabilityPlanPayload,
  ResolveCapabilityPlanResult,
  SetSkillPackageEnabledPayload,
  SetWorkspaceCapabilityTrustPayload,
  ShapeLibraryPack,
  WorkspaceCapabilityTrustPayload,
  WorkspaceCapabilityTrustStatus
} from "@/types/workbench";

export async function loadAiShapeLibraryPacks(tool?: AiTool | null) {
  return listAiShapeLibraryPacks({ tool: tool ?? null });
}

export async function loadAiShapeLibraryDetail(
  payload: GetAiShapeLibraryDetailPayload
): Promise<GetAiShapeLibraryDetailResult> {
  return getAiShapeLibraryDetail(payload);
}

export async function loadSkillPackages(tool?: AiTool | null, workspaceRoot?: string | null) {
  return listSkillPackages({ tool: tool ?? null, workspaceRoot: workspaceRoot ?? null });
}

export async function loadWorkspaceCapabilityTrustStatus(
  payload: WorkspaceCapabilityTrustPayload
): Promise<WorkspaceCapabilityTrustStatus> {
  return getWorkspaceCapabilityTrustStatus(payload);
}

export async function createLocalSkillPackage(payload: CreateSkillPackagePayload) {
  return createSkillPackage(payload);
}

export async function updateWorkspaceCapabilityTrustStatus(
  payload: SetWorkspaceCapabilityTrustPayload
): Promise<WorkspaceCapabilityTrustStatus> {
  return setWorkspaceCapabilityTrustStatus(payload);
}

export async function installLocalSkillPackage(payload: InstallSkillPackagePayload) {
  return installSkillPackage(payload);
}

export async function uninstallLocalSkillPackage(payload: UninstallSkillPackagePayload) {
  return uninstallSkillPackage(payload);
}

export async function updateSkillPackageEnabled(payload: SetSkillPackageEnabledPayload) {
  return setSkillPackageEnabled(payload);
}

export async function resolveCapabilityPlanSnapshot(
  payload: ResolveCapabilityPlanPayload
): Promise<ResolveCapabilityPlanResult> {
  return resolveCapabilityPlan(payload);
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
  capabilityPlan: CapabilityPlanSnapshot | null,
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
  const selectedPacks = (capabilityPlan?.selectedLibraryIds ?? [])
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
    selectedLibraries: capabilityPlan?.selectedLibraryIds ?? []
  };
}

export async function validateDrawioSemantics(
  xml: string,
  capabilityPlan: CapabilityPlanSnapshot | null
): Promise<AiSemanticValidationResult> {
  const artifactValidation = await validateDrawioArtifact(xml, capabilityPlan);
  return {
    valid: artifactValidation.valid,
    issues: artifactValidation.issues.map((issue) => ({
      cellId: issue.cellId,
      key: issue.key,
      value: issue.value,
      packId: String(issue.packId ?? ""),
      reason: issue.reason,
      allowedValues: issue.allowedValues,
      fallbackValues: issue.fallbackValues,
      legalCandidates: issue.legalCandidates
    })),
    repairMessage: artifactValidation.repairMessage,
    selectedLibraries: artifactValidation.selectedLibraries
  };
}

export async function validateDrawioArtifact(
  xml: string,
  capabilityPlan: CapabilityPlanSnapshot | null
): Promise<AiDrawioArtifactValidationResult> {
  const normalizedXml = String(xml ?? "").trim();
  if (!normalizedXml) {
    return {
      valid: false,
      canonicalXml: "",
      issues: [],
      repairMessage: "The draw.io XML is empty. Rebuild a complete <mxfile> document before adding diagram details.",
      failureStage: "structure",
      selectedLibraries: capabilityPlan?.selectedLibraryIds ?? []
    };
  }

  const tauriEnvironment =
    typeof isTauriEnvironment === "function" && isTauriEnvironment();
  const canUseArtifactValidator =
    tauriEnvironment ||
    typeof window !== "undefined" &&
      typeof window.__MERMAID_TOOL_DESKTOP_API__?.validateAiDrawioArtifact === "function";
  const canUseSemanticValidator =
    typeof window !== "undefined" &&
    typeof window.__MERMAID_TOOL_DESKTOP_API__?.validateAiDrawioSemantics === "function";

  if (canUseArtifactValidator || canUseSemanticValidator) {
    try {
      if (canUseArtifactValidator) {
        return await validateAiDrawioArtifactRemote({
          xml: normalizedXml,
          capabilityPlan
        });
      }

      const semanticResult = await validateAiDrawioSemanticsRemote({
        xml: normalizedXml,
        capabilityPlan
      });
      return {
        valid: semanticResult.valid,
        canonicalXml: normalizedXml,
        issues: semanticResult.issues.map((issue) => ({
          stage: "semantic",
          cellId: issue.cellId,
          key: issue.key,
          value: issue.value,
          packId: issue.packId,
          reason: issue.reason,
          allowedValues: issue.allowedValues,
          fallbackValues: issue.fallbackValues,
          legalCandidates: issue.legalCandidates
        })),
        repairMessage: semanticResult.repairMessage,
        failureStage: semanticResult.valid ? null : "semantic",
        selectedLibraries: semanticResult.selectedLibraries
      };
    } catch (error) {
      console.warn("validateAiDrawioArtifact fallback", error);
    }
  }

  try {
    const { validateDrawioXml } = await import("@/drawio/drawio-host.js");
    const canonicalXml = await validateDrawioXml({
      xml: normalizedXml,
      title: "draw.io Validation"
    });

    if (!hasMeaningfulDrawioDiagram(canonicalXml)) {
      return {
        valid: false,
        canonicalXml,
        issues: [
          buildArtifactIssue(
            "structure",
            "xml",
            canonicalXml,
            "empty-diagram",
            "draw.io imported the XML but the graph is still empty after canonicalization."
          )
        ],
        repairMessage: "The previous draw.io draft still resolves to an empty diagram. Restore a non-empty graph with visible shapes or connectors and keep the XML loadable by draw.io.",
        failureStage: "structure",
        selectedLibraries: capabilityPlan?.selectedLibraryIds ?? []
      };
    }

    const packs = await loadAiShapeLibraryPacks("drawio");
    const localResult = validateDrawioSemanticTokens(canonicalXml, capabilityPlan, packs);
    return {
      valid: localResult.valid,
      canonicalXml,
      issues: localResult.issues.map((issue) => ({
        stage: "semantic",
        cellId: issue.cellId,
        key: issue.key,
        value: issue.value,
        packId: issue.packId,
        reason: issue.reason,
        allowedValues: issue.allowedValues,
        fallbackValues: issue.fallbackValues,
        legalCandidates: issue.legalCandidates ?? []
      })),
      repairMessage: localResult.repairMessage ?? localResult.message,
      failureStage: localResult.valid ? null : "semantic",
      selectedLibraries: localResult.selectedLibraries ?? capabilityPlan?.selectedLibraryIds ?? []
    };
  } catch (error) {
    return {
      valid: false,
      canonicalXml: normalizedXml,
      issues: [
        buildArtifactIssue(
          "structure",
          "xml",
          normalizedXml,
          "xml-parse-error",
          error instanceof Error ? error.message : String(error)
        )
      ],
      repairMessage: error instanceof Error ? error.message : String(error),
      failureStage: "structure",
      selectedLibraries: capabilityPlan?.selectedLibraryIds ?? []
    };
  }
}

export function buildDrawioArtifactValidationDetails(
  artifactValidation: AiDrawioArtifactValidationResult
) {
  const issueReasons = Array.from(
    new Set(
      artifactValidation.issues
        .map((issue) => String(issue.reason ?? "").trim())
        .filter(Boolean)
    )
  ).sort((left, right) => left.localeCompare(right));
  const selectedLibraries = Array.from(
    new Set(
      (artifactValidation.selectedLibraries ?? [])
        .map((entry) => String(entry ?? "").trim())
        .filter(Boolean)
    )
  ).sort((left, right) => left.localeCompare(right));

  return {
    failureStage: artifactValidation.failureStage ?? null,
    repairTriggeredByValidator: !artifactValidation.valid && Boolean(artifactValidation.failureStage),
    issueCount: artifactValidation.issues.length,
    issueReasons,
    selectedLibraries
  };
}

export function extractSlashSkillQuery(prompt: string) {
  const text = String(prompt ?? "");
  const match = text.match(/(?:^|\s)\/([a-z0-9-]*)$/iu);
  return match?.[1]?.toLowerCase() ?? "";
}

export function filterSlashSkills(skills: SkillPackageDescriptor[], prompt: string) {
  const query = extractSlashSkillQuery(prompt);
  if (!query) {
    return [];
  }

  return skills.filter((skill) => {
    const haystack = [
      skill.id,
      skill.name,
      ...skill.triggers.keywords,
      ...skill.libraries
    ]
      .join(" ")
      .toLowerCase();
    return haystack.includes(query);
  });
}

export function applySlashSkillSelection(
  prompt: string,
  skill: SkillPackageDescriptor,
  currentManualPackageIds: string[] = []
) {
  const text = String(prompt ?? "");
  const nextPrompt = text.replace(/(?:^|\s)\/([a-z0-9-]*)$/iu, " ").replace(/\s+/gu, " ").trimStart();
  return {
    prompt: nextPrompt,
    manualPackageIds: Array.from(
      new Set([
        ...currentManualPackageIds.map((entry) => String(entry ?? "").trim()).filter(Boolean),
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

function hasMeaningfulDrawioDiagram(source: string) {
  const xml = String(source ?? "").trim();
  if (!xml) {
    return false;
  }

  const document = new DOMParser().parseFromString(xml, "application/xml");
  if (document.querySelector("parsererror")) {
    return false;
  }

  const diagrams = Array.from(document.getElementsByTagName("diagram"));
  if (!diagrams.length) {
    return false;
  }

  return diagrams.some((diagram) => {
    const root = diagram.getElementsByTagName("root")[0];
    if (!root) {
      return false;
    }

    return Array.from(root.querySelectorAll("mxCell")).some((cell) => {
      const id = cell.getAttribute("id");
      if (id === "0" || id === "1") {
        return false;
      }

      if (cell.getAttribute("vertex") === "1" || cell.getAttribute("edge") === "1") {
        return true;
      }

      const geometry = cell.querySelector("mxGeometry");
      return (
        Number.parseFloat(geometry?.getAttribute("width") ?? "0") > 0 ||
        Number.parseFloat(geometry?.getAttribute("height") ?? "0") > 0
      );
    });
  });
}

function buildArtifactIssue(
  stage: AiArtifactFailureStage,
  key: string,
  value: string,
  reason: string,
  detail: string
) {
  return {
    stage,
    cellId: "",
    key,
    value,
    packId: null,
    reason,
    allowedValues: [],
    fallbackValues: [],
    legalCandidates: detail ? [detail] : []
  };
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
