import {
  aiActiveConversationStorageKey,
  aiCopilotPanelViewStorageKey,
  aiDockOpenStorageKey,
  aiDockWidthStorageKey,
  aiShellModeStorageKey,
  clipboardFormatStorageKey,
  editorFontSizeStorageKey,
  editorPaneWidthStorageKey,
  mindmapDefaultLayoutStorageKey,
  mindmapDefaultLineStyleStorageKey,
  mindmapInspectorOpenStorageKey,
  mindmapInspectorWidthStorageKey,
  mermaidConfigStorageKey,
  mermaidThemeModeStorageKey,
  mindmapThemePresetStorageKey,
  recentWorkspacesStorageKey,
  settingsSectionStorageKey,
  uiLanguageStorageKey,
  workspaceFileStorageKey,
  workspaceRootStorageKey,
  workspaceSidebarCollapsedStorageKey,
  workspaceSidebarWidthStorageKey,
  workspaceSortModeStorageKey
} from "@/shared/constants.js";
import { loadUiLanguage, normalizeUiLanguage } from "@/shared/i18n.js";
import type {
  AiCopilotPanelView,
  AiShellMode,
  RecentWorkspaceEntry,
  SettingsSectionId,
  UiLanguage,
  WorkspaceSortMode
} from "@/types/workbench";

export const storageKeys = {
  clipboardFormat: clipboardFormatStorageKey,
  editorFontSize: editorFontSizeStorageKey,
  editorPaneWidth: editorPaneWidthStorageKey,
  mindmapDefaultLayout: mindmapDefaultLayoutStorageKey,
  mindmapDefaultLineStyle: mindmapDefaultLineStyleStorageKey,
  mindmapInspectorOpen: mindmapInspectorOpenStorageKey,
  mindmapInspectorWidth: mindmapInspectorWidthStorageKey,
  mermaidConfig: mermaidConfigStorageKey,
  mermaidThemeMode: mermaidThemeModeStorageKey,
  aiDockOpen: aiDockOpenStorageKey,
  aiDockWidth: aiDockWidthStorageKey,
  aiActiveConversations: aiActiveConversationStorageKey,
  aiCopilotPanelViews: aiCopilotPanelViewStorageKey,
  aiShellModes: aiShellModeStorageKey,
  mindmapThemePreset: mindmapThemePresetStorageKey,
  recentWorkspaces: recentWorkspacesStorageKey,
  settingsSection: settingsSectionStorageKey,
  uiLanguage: uiLanguageStorageKey,
  workspaceFile: workspaceFileStorageKey,
  workspaceRoot: workspaceRootStorageKey,
  workspaceSidebarCollapsed: workspaceSidebarCollapsedStorageKey,
  workspaceSidebarWidth: workspaceSidebarWidthStorageKey,
  workspaceSortMode: workspaceSortModeStorageKey
} as const;

export function loadUiLanguagePreference(): UiLanguage {
  return normalizeUiLanguage(loadUiLanguage());
}

export function saveUiLanguagePreference(language: UiLanguage) {
  window.localStorage.setItem(storageKeys.uiLanguage, normalizeUiLanguage(language));
}

export function loadWorkspaceRoot() {
  return window.localStorage.getItem(storageKeys.workspaceRoot);
}

export function saveWorkspaceRoot(rootPath: string | null) {
  if (rootPath) {
    window.localStorage.setItem(storageKeys.workspaceRoot, rootPath);
    return;
  }

  window.localStorage.removeItem(storageKeys.workspaceRoot);
}

export function loadWorkspaceFile() {
  return window.localStorage.getItem(storageKeys.workspaceFile);
}

export function saveWorkspaceFile(filePath: string | null) {
  if (filePath) {
    window.localStorage.setItem(storageKeys.workspaceFile, filePath);
    return;
  }

  window.localStorage.removeItem(storageKeys.workspaceFile);
}

export function loadRecentWorkspaces(): RecentWorkspaceEntry[] {
  const raw = window.localStorage.getItem(storageKeys.recentWorkspaces);
  if (!raw) {
    return [];
  }

  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }

    return parsed
      .map((entry) => ({
        rootPath: String(entry?.rootPath ?? "").trim(),
        label: String(entry?.label ?? "").trim(),
        lastOpenedAt: Number(entry?.lastOpenedAt ?? 0)
      }))
      .filter((entry) => entry.rootPath)
      .slice(0, 8);
  } catch {
    return [];
  }
}

export function saveRecentWorkspaces(entries: RecentWorkspaceEntry[]) {
  window.localStorage.setItem(
    storageKeys.recentWorkspaces,
    JSON.stringify(entries.slice(0, 8))
  );
}

export function loadWorkspaceSortMode(): WorkspaceSortMode {
  const saved = window.localStorage.getItem(storageKeys.workspaceSortMode);
  return saved === "updated" || saved === "created" ? saved : "name";
}

export function saveWorkspaceSortMode(sortMode: WorkspaceSortMode) {
  window.localStorage.setItem(storageKeys.workspaceSortMode, sortMode);
}

export function loadSidebarCollapsed() {
  return window.localStorage.getItem(storageKeys.workspaceSidebarCollapsed) === "true";
}

export function saveSidebarCollapsed(collapsed: boolean) {
  window.localStorage.setItem(storageKeys.workspaceSidebarCollapsed, String(collapsed));
}

export function loadWorkspaceSidebarWidth() {
  const value = Number.parseInt(
    window.localStorage.getItem(storageKeys.workspaceSidebarWidth) ?? "",
    10
  );
  return Number.isFinite(value) ? Math.max(220, Math.min(360, value)) : 280;
}

export function saveWorkspaceSidebarWidth(width: number) {
  window.localStorage.setItem(storageKeys.workspaceSidebarWidth, String(width));
}

export function loadEditorPaneWidth() {
  const value = Number.parseInt(
    window.localStorage.getItem(storageKeys.editorPaneWidth) ?? "",
    10
  );
  return Number.isFinite(value) ? Math.max(360, Math.min(960, value)) : 560;
}

export function saveEditorPaneWidth(width: number) {
  window.localStorage.setItem(storageKeys.editorPaneWidth, String(width));
}

export function loadAiDockOpen() {
  return window.localStorage.getItem(storageKeys.aiDockOpen) === "true";
}

export function saveAiDockOpen(open: boolean) {
  window.localStorage.setItem(storageKeys.aiDockOpen, String(open));
}

export function loadAiDockWidth() {
  const value = Number.parseInt(
    window.localStorage.getItem(storageKeys.aiDockWidth) ?? "",
    10
  );
  return Number.isFinite(value) ? Math.max(320, Math.min(520, value)) : 380;
}

export function saveAiDockWidth(width: number) {
  window.localStorage.setItem(storageKeys.aiDockWidth, String(width));
}

export function loadAiActiveConversationMap(): Record<string, string> {
  const raw = window.localStorage.getItem(storageKeys.aiActiveConversations);
  if (!raw) {
    return {};
  }

  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }

    return Object.entries(parsed).reduce<Record<string, string>>((accumulator, [key, value]) => {
      const normalizedKey = String(key ?? "").trim();
      const normalizedValue = String(value ?? "").trim();
      if (normalizedKey && normalizedValue) {
        accumulator[normalizedKey] = normalizedValue;
      }
      return accumulator;
    }, {});
  } catch {
    return {};
  }
}

export function saveAiActiveConversationMap(map: Record<string, string>) {
  window.localStorage.setItem(storageKeys.aiActiveConversations, JSON.stringify(map));
}

export function loadAiCopilotPanelViewMap(): Record<string, AiCopilotPanelView> {
  const raw = window.localStorage.getItem(storageKeys.aiCopilotPanelViews);
  if (!raw) {
    return {};
  }

  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }

    return Object.entries(parsed).reduce<Record<string, AiCopilotPanelView>>((accumulator, [key, value]) => {
      const normalizedKey = String(key ?? "").trim();
      const normalizedValue = value === "versions" ? "versions" : "dialogue";
      if (normalizedKey) {
        accumulator[normalizedKey] = normalizedValue;
      }
      return accumulator;
    }, {});
  } catch {
    return {};
  }
}

export function saveAiCopilotPanelViewMap(map: Record<string, AiCopilotPanelView>) {
  window.localStorage.setItem(storageKeys.aiCopilotPanelViews, JSON.stringify(map));
}

export function loadAiShellModeMap(): Record<string, AiShellMode> {
  const raw = window.localStorage.getItem(storageKeys.aiShellModes);
  if (!raw) {
    return {};
  }

  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }

    return Object.entries(parsed).reduce<Record<string, AiShellMode>>((accumulator, [key, value]) => {
      const normalizedKey = String(key ?? "").trim();
      const normalizedValue = value === "copilot" ? "copilot" : "floating";
      if (normalizedKey) {
        accumulator[normalizedKey] = normalizedValue;
      }
      return accumulator;
    }, {});
  } catch {
    return {};
  }
}

export function saveAiShellModeMap(map: Record<string, AiShellMode>) {
  window.localStorage.setItem(storageKeys.aiShellModes, JSON.stringify(map));
}

export function loadMindmapInspectorOpen() {
  return window.localStorage.getItem(storageKeys.mindmapInspectorOpen) === "true";
}

export function saveMindmapInspectorOpen(open: boolean) {
  window.localStorage.setItem(storageKeys.mindmapInspectorOpen, String(open));
}

export function loadMindmapInspectorWidth() {
  const value = Number.parseInt(
    window.localStorage.getItem(storageKeys.mindmapInspectorWidth) ?? "",
    10
  );
  return Number.isFinite(value) ? Math.max(280, Math.min(420, value)) : 332;
}

export function saveMindmapInspectorWidth(width: number) {
  window.localStorage.setItem(storageKeys.mindmapInspectorWidth, String(width));
}

export function loadMindmapDefaultLayout() {
  const saved = window.localStorage.getItem(storageKeys.mindmapDefaultLayout);
  switch (saved) {
    case "logicalStructure":
    case "organizationStructure":
      return saved;
    default:
      return "mindMap";
  }
}

export function saveMindmapDefaultLayout(layout: string) {
  window.localStorage.setItem(storageKeys.mindmapDefaultLayout, layout);
}

export function loadMindmapDefaultLineStyle() {
  const saved = window.localStorage.getItem(storageKeys.mindmapDefaultLineStyle);
  switch (saved) {
    case "curve":
    case "direct":
      return saved;
    default:
      return "straight";
  }
}

export function saveMindmapDefaultLineStyle(lineStyle: string) {
  window.localStorage.setItem(storageKeys.mindmapDefaultLineStyle, lineStyle);
}

export function loadSettingsSection(): SettingsSectionId {
  const saved = window.localStorage.getItem(storageKeys.settingsSection);
  switch (saved) {
    case "diagram-defaults":
    case "ai-connection":
    case "ai-prompts":
    case "ai-skills":
      return saved;
    case "editor-appearance":
      return "diagram-defaults";
    default:
      return "workspace";
  }
}

export function saveSettingsSection(section: SettingsSectionId) {
  window.localStorage.setItem(storageKeys.settingsSection, section);
}

export function loadEditorFontSize() {
  const value = Number.parseInt(
    window.localStorage.getItem(storageKeys.editorFontSize) ?? "",
    10
  );
  return Number.isFinite(value) ? Math.max(12, Math.min(24, value)) : 14;
}

export function saveEditorFontSize(fontSize: number) {
  window.localStorage.setItem(storageKeys.editorFontSize, String(fontSize));
}

export function loadClipboardFormat() {
  const saved = window.localStorage.getItem(storageKeys.clipboardFormat);
  return saved === "jpeg" ? "jpeg" : "png";
}

export function saveClipboardFormat(format: "png" | "jpeg") {
  window.localStorage.setItem(storageKeys.clipboardFormat, format);
}

export function loadMermaidThemeMode() {
  const saved = window.localStorage.getItem(storageKeys.mermaidThemeMode);
  return saved === "custom" ? "custom" : "official";
}

export function saveMermaidThemeMode(mode: "official" | "custom") {
  window.localStorage.setItem(storageKeys.mermaidThemeMode, mode);
}

export function loadMermaidConfigText() {
  return window.localStorage.getItem(storageKeys.mermaidConfig);
}

export function saveMermaidConfigText(configText: string) {
  window.localStorage.setItem(storageKeys.mermaidConfig, configText);
}

export function loadMindmapThemePreset() {
  const saved = window.localStorage.getItem(storageKeys.mindmapThemePreset);
  return saved ?? "default";
}

export function saveMindmapThemePreset(preset: string) {
  window.localStorage.setItem(storageKeys.mindmapThemePreset, preset);
}
