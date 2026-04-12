import type {
  AppendAiDebugEventPayload,
  AiSkillDescriptor,
  AiSemanticValidationResult,
  AiInputSourceSummary,
  AiSettingsSnapshot,
  GetAiShapeLibraryDetailPayload,
  GetAiShapeLibraryDetailResult,
  ImportAiSkillPackagePayload,
  ListAiShapeLibraryPacksPayload,
  ListAiSkillsPayload,
  PrepareAiBinarySourcesPayload,
  PrepareAiBinarySourcesResult,
  PrepareAiUrlSourcePayload,
  ReleaseAiInputSourcesPayload,
  RemoveAiSkillPayload,
  ResolveAiExecutionPlanPayload,
  ResolveAiExecutionPlanResult,
  SetAiSkillEnabledPayload,
  ShapeLibraryPack,
  ValidateAiDrawioSemanticsPayload,
  GenerateAiDrawioPayload,
  GenerateAiMindmapPayload,
  GenerateAiMermaidPayload,
  GenerateAiMermaidResult,
  GenerateAiDrawioResult,
  GenerateAiMindmapResult,
  SaveAiSettingsPayload,
  TestAiConnectionPayload
} from "@/types/workbench";
import { getDesktopApi } from "@/services/desktopApi";

export async function loadAiSettings() {
  const api = getDesktopApi(["loadAiSettings"]);
  return api.loadAiSettings();
}

export async function saveAiSettings(payload: SaveAiSettingsPayload) {
  const api = getDesktopApi(["saveAiSettings"]);
  return api.saveAiSettings(payload);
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

export async function listAiSkills(
  payload: ListAiSkillsPayload = {}
): Promise<AiSkillDescriptor[]> {
  const api = getDesktopApi(["listAiSkills"]);
  return api.listAiSkills(payload);
}

export async function importAiSkillPackage(
  payload: ImportAiSkillPackagePayload
): Promise<AiSkillDescriptor> {
  const api = getDesktopApi(["importAiSkillPackage"]);
  return api.importAiSkillPackage(payload);
}

export async function removeAiSkill(payload: RemoveAiSkillPayload) {
  const api = getDesktopApi(["removeAiSkill"]);
  return api.removeAiSkill(payload);
}

export async function setAiSkillEnabled(
  payload: SetAiSkillEnabledPayload
): Promise<AiSkillDescriptor> {
  const api = getDesktopApi(["setAiSkillEnabled"]);
  return api.setAiSkillEnabled(payload);
}

export async function resolveAiExecutionPlan(
  payload: ResolveAiExecutionPlanPayload
): Promise<ResolveAiExecutionPlanResult> {
  const api = getDesktopApi(["resolveAiExecutionPlan"]);
  return api.resolveAiExecutionPlan(payload);
}

export async function validateAiDrawioSemantics(
  payload: ValidateAiDrawioSemanticsPayload
): Promise<AiSemanticValidationResult> {
  const api = getDesktopApi(["validateAiDrawioSemantics"]);
  return api.validateAiDrawioSemantics(payload);
}

export async function appendAiDebugEvent(payload: AppendAiDebugEventPayload) {
  const api = getDesktopApi(["appendAiDebugEvent"]);
  return api.appendAiDebugEvent(payload);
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
  return {
    ...settings
  };
}
