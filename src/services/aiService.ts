import type {
  AiSettingsSnapshot,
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
