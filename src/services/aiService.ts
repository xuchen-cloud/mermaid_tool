import type {
  AiDrawioArtifactValidationResult,
  SkillPackageDescriptor,
  AiSemanticValidationResult,
  AiInputSourceSummary,
  AiProviderRuntimeProfile,
  AiSourceSettingsPayload,
  AiSourceSettingsSnapshot,
  AiSettingsSnapshot,
  CreateSkillPackagePayload,
  GetAiShapeLibraryDetailPayload,
  GetAiShapeLibraryDetailResult,
  InstallSkillPackagePayload,
  ListAiShapeLibraryPacksPayload,
  ListSkillPackagesPayload,
  PrepareAiBinarySourcesPayload,
  PrepareAiBinarySourcesResult,
  PrepareAiUrlSourcePayload,
  ReleaseAiInputSourcesPayload,
  UninstallSkillPackagePayload,
  ResolveCapabilityPlanPayload,
  ResolveCapabilityPlanResult,
  SetSkillPackageEnabledPayload,
  ShapeLibraryPack,
  ValidateAiDrawioArtifactPayload,
  ValidateAiDrawioSemanticsPayload,
  GenerateAiDrawioPayload,
  GenerateAiMindmapPayload,
  GenerateAiMermaidPayload,
  GenerateAiMermaidResult,
  GenerateAiDrawioResult,
  GenerateAiMindmapResult,
  SaveAiSettingsPayload,
  SetWorkspaceCapabilityTrustPayload,
  TestAiConnectionPayload,
  WorkspaceCapabilityTrustPayload,
  WorkspaceCapabilityTrustStatus
} from "@/types/workbench";
import { getDesktopApi } from "@/services/desktopApi";

const DEFAULT_AI_SOURCE_ID = "default";
const DEFAULT_AI_SOURCE_NAME = "Default Source";

function normalizeSourceId(value: unknown, fallback = DEFAULT_AI_SOURCE_ID) {
  const normalized = String(value ?? "").trim();
  return normalized || fallback;
}

function normalizeSourceName(value: unknown, index = 0) {
  const normalized = String(value ?? "").trim();
  return normalized || (index === 0 ? DEFAULT_AI_SOURCE_NAME : `Source ${index + 1}`);
}

function normalizeSourceRuntimeProfile(value: unknown): AiProviderRuntimeProfile {
  return value === "text_only" || value === "structured_json" || value === "native_tools"
    ? value
    : "auto";
}

function normalizeSourceSnapshot(
  value: Partial<AiSourceSettingsSnapshot> | Partial<AiSourceSettingsPayload> | null | undefined,
  index = 0,
  fallbackId = index === 0 ? DEFAULT_AI_SOURCE_ID : `source-${index + 1}`
): AiSourceSettingsSnapshot {
  const sourceSnapshot = value as Partial<AiSourceSettingsSnapshot> | null | undefined;
  const tokenConfigured =
    sourceSnapshot && typeof sourceSnapshot === "object" && "tokenConfigured" in sourceSnapshot
      ? Boolean(sourceSnapshot.tokenConfigured)
      : false;
  const runtimeDiagnostics =
    sourceSnapshot && typeof sourceSnapshot === "object" && "runtimeDiagnostics" in sourceSnapshot
      ? sourceSnapshot.runtimeDiagnostics ?? null
      : null;

  return {
    id: normalizeSourceId(value?.id, fallbackId),
    name: normalizeSourceName(value?.name, index),
    baseUrl: String(value?.baseUrl ?? "").trim(),
    model: String(value?.model ?? "").trim(),
    runtimeProfile: normalizeSourceRuntimeProfile(value?.runtimeProfile),
    tokenConfigured,
    runtimeDiagnostics
  };
}

function dedupeSources(sources: AiSourceSettingsSnapshot[]) {
  const seen = new Set<string>();

  return sources.map((source, index) => {
    let nextId = normalizeSourceId(source.id, index === 0 ? DEFAULT_AI_SOURCE_ID : `source-${index + 1}`);
    if (seen.has(nextId)) {
      let suffix = 2;
      while (seen.has(`${nextId}-${suffix}`)) {
        suffix += 1;
      }
      nextId = `${nextId}-${suffix}`;
    }
    seen.add(nextId);

    return {
      ...source,
      id: nextId,
      name: normalizeSourceName(source.name, index)
    };
  });
}

export function normalizeAiSettingsSnapshot(
  settings: Partial<AiSettingsSnapshot> | null | undefined
): AiSettingsSnapshot {
  const rawSources = Array.isArray(settings?.sources) ? settings.sources : [];
  const requestedActiveSourceId = normalizeSourceId(
    settings?.activeSourceId,
    rawSources[0]?.id ? String(rawSources[0].id) : DEFAULT_AI_SOURCE_ID
  );
  const normalizedSources = dedupeSources(
    (rawSources.length
      ? rawSources
      : [{
          id: DEFAULT_AI_SOURCE_ID,
          name: DEFAULT_AI_SOURCE_NAME,
          baseUrl: settings?.baseUrl,
          model: settings?.model,
          runtimeProfile: settings?.runtimeProfile,
          tokenConfigured: settings?.tokenConfigured,
          runtimeDiagnostics: settings?.runtimeDiagnostics
        }]
    ).map((source, index) => {
      const normalized = normalizeSourceSnapshot(source, index);
      if (normalized.id === requestedActiveSourceId) {
        return {
          ...normalized,
          tokenConfigured: normalized.tokenConfigured || Boolean(settings?.tokenConfigured),
          runtimeDiagnostics: normalized.runtimeDiagnostics ?? settings?.runtimeDiagnostics ?? null
        };
      }

      return normalized;
    })
  );
  const activeSource =
    normalizedSources.find((source) => source.id === requestedActiveSourceId) ??
    normalizedSources[0] ??
    normalizeSourceSnapshot(null);

  return {
    enabled: Boolean(settings?.enabled),
    activeSourceId: activeSource.id,
    sources: normalizedSources,
    baseUrl: activeSource.baseUrl,
    model: activeSource.model,
    runtimeProfile: activeSource.runtimeProfile,
    systemPromptTemplate: String(settings?.systemPromptTemplate ?? ""),
    userPromptTemplate: String(settings?.userPromptTemplate ?? ""),
    drawioSystemPromptTemplate: String(settings?.drawioSystemPromptTemplate ?? ""),
    drawioUserPromptTemplate: String(settings?.drawioUserPromptTemplate ?? ""),
    mindmapSystemPromptTemplate: String(settings?.mindmapSystemPromptTemplate ?? ""),
    mindmapUserPromptTemplate: String(settings?.mindmapUserPromptTemplate ?? ""),
    tokenConfigured: activeSource.tokenConfigured,
    runtimeSupported: Boolean(settings?.runtimeSupported),
    runtimeDiagnostics: activeSource.runtimeDiagnostics ?? null
  };
}

export async function loadAiSettings() {
  const api = getDesktopApi(["loadAiSettings"]);
  return normalizeAiSettingsSnapshot(await api.loadAiSettings());
}

export async function saveAiSettings(payload: SaveAiSettingsPayload) {
  const api = getDesktopApi(["saveAiSettings"]);
  return normalizeAiSettingsSnapshot(await api.saveAiSettings(payload));
}

export async function prepareAiBinarySources(
  payload: PrepareAiBinarySourcesPayload
): Promise<PrepareAiBinarySourcesResult> {
  const api = getDesktopApi(["prepareAiBinarySources"]);
  return api.prepareAiBinarySources(payload);
}

export async function prepareAiUrlSource(
  payload: PrepareAiUrlSourcePayload
): Promise<AiInputSourceSummary> {
  const api = getDesktopApi(["prepareAiUrlSource"]);
  return api.prepareAiUrlSource(payload);
}

export async function releaseAiInputSources(payload: ReleaseAiInputSourcesPayload) {
  const api = getDesktopApi(["releaseAiInputSources"]);
  return api.releaseAiInputSources(payload);
}

export async function listAiShapeLibraryPacks(
  payload: ListAiShapeLibraryPacksPayload = {}
): Promise<ShapeLibraryPack[]> {
  const api = getDesktopApi(["listAiShapeLibraryPacks"]);
  return api.listAiShapeLibraryPacks(payload);
}

export async function getAiShapeLibraryDetail(
  payload: GetAiShapeLibraryDetailPayload
): Promise<GetAiShapeLibraryDetailResult> {
  const api = getDesktopApi(["getAiShapeLibraryDetail"]);
  return api.getAiShapeLibraryDetail(payload);
}

export async function listSkillPackages(
  payload: ListSkillPackagesPayload = {}
): Promise<SkillPackageDescriptor[]> {
  const api = getDesktopApi(["listSkillPackages"]);
  return api.listSkillPackages(payload);
}

export async function getWorkspaceCapabilityTrustStatus(
  payload: WorkspaceCapabilityTrustPayload
): Promise<WorkspaceCapabilityTrustStatus> {
  const api = getDesktopApi(["getWorkspaceCapabilityTrustStatus"]);
  return api.getWorkspaceCapabilityTrustStatus(payload);
}

export async function createSkillPackage(
  payload: CreateSkillPackagePayload
): Promise<SkillPackageDescriptor> {
  const api = getDesktopApi(["createSkillPackage"]);
  return api.createSkillPackage(payload);
}

export async function installSkillPackage(
  payload: InstallSkillPackagePayload
): Promise<SkillPackageDescriptor> {
  const api = getDesktopApi(["installSkillPackage"]);
  return api.installSkillPackage(payload);
}

export async function uninstallSkillPackage(payload: UninstallSkillPackagePayload) {
  const api = getDesktopApi(["uninstallSkillPackage"]);
  return api.uninstallSkillPackage(payload);
}

export async function setSkillPackageEnabled(
  payload: SetSkillPackageEnabledPayload
): Promise<SkillPackageDescriptor> {
  const api = getDesktopApi(["setSkillPackageEnabled"]);
  return api.setSkillPackageEnabled(payload);
}

export async function setWorkspaceCapabilityTrustStatus(
  payload: SetWorkspaceCapabilityTrustPayload
): Promise<WorkspaceCapabilityTrustStatus> {
  const api = getDesktopApi(["setWorkspaceCapabilityTrustStatus"]);
  return api.setWorkspaceCapabilityTrustStatus(payload);
}

export async function resolveCapabilityPlan(
  payload: ResolveCapabilityPlanPayload
): Promise<ResolveCapabilityPlanResult> {
  const api = getDesktopApi(["resolveCapabilityPlan"]);
  return api.resolveCapabilityPlan(payload);
}

export async function validateAiDrawioSemantics(
  payload: ValidateAiDrawioSemanticsPayload
): Promise<AiSemanticValidationResult> {
  const api = getDesktopApi(["validateAiDrawioSemantics"]);
  return api.validateAiDrawioSemantics(payload);
}

export async function validateAiDrawioArtifact(
  payload: ValidateAiDrawioArtifactPayload
): Promise<AiDrawioArtifactValidationResult> {
  const api = getDesktopApi(["validateAiDrawioArtifact"]);
  return api.validateAiDrawioArtifact(payload);
}

export async function generateAiMermaid(payload: GenerateAiMermaidPayload) {
  const api = getDesktopApi(["generateAiMermaid"]);
  return api.generateAiMermaid(payload);
}

export async function generateAiMermaidStream(payload: GenerateAiMermaidPayload): Promise<GenerateAiMermaidResult> {
  const api = getDesktopApi(["generateAiMermaidStream"]);
  return api.generateAiMermaidStream(payload);
}

export async function generateAiDrawioStream(payload: GenerateAiDrawioPayload): Promise<GenerateAiDrawioResult> {
  const api = getDesktopApi(["generateAiDrawioStream"]);
  return api.generateAiDrawioStream(payload);
}

export async function generateAiMindmapStream(payload: GenerateAiMindmapPayload): Promise<GenerateAiMindmapResult> {
  const api = getDesktopApi(["generateAiMindmapStream"]);
  return api.generateAiMindmapStream(payload);
}

export async function testAiConnection(payload: TestAiConnectionPayload) {
  const api = getDesktopApi(["testAiConnection"]);
  return api.testAiConnection(payload);
}

export function cloneAiSettings(settings: AiSettingsSnapshot): AiSettingsSnapshot {
  return normalizeAiSettingsSnapshot({
    ...settings,
    sources: Array.isArray(settings?.sources)
      ? settings.sources.map((source) => ({
          ...source,
          runtimeDiagnostics: source.runtimeDiagnostics ?? null
        }))
      : []
  });
}
