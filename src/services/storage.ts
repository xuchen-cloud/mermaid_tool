import {
  clipboardFormatStorageKey,
  editorFontSizeStorageKey,
  editorPaneWidthStorageKey,
  mermaidConfigStorageKey,
  mermaidThemeModeStorageKey,
  mindmapThemePresetStorageKey,
  recentWorkspacesStorageKey,
  uiLanguageStorageKey,
  workspaceFileStorageKey,
  workspaceRootStorageKey,
  workspaceSidebarCollapsedStorageKey,
  workspaceSidebarWidthStorageKey,
  workspaceSortModeStorageKey
} from "@/app/constants.js";
import { loadUiLanguage, normalizeUiLanguage } from "@/app/i18n.js";
import type { RecentWorkspaceEntry, UiLanguage, WorkspaceSortMode } from "@/types/workbench";

export const storageKeys = {
  clipboardFormat: clipboardFormatStorageKey,
  editorFontSize: editorFontSizeStorageKey,
  editorPaneWidth: editorPaneWidthStorageKey,
  mermaidConfig: mermaidConfigStorageKey,
  mermaidThemeMode: mermaidThemeModeStorageKey,
  mindmapThemePreset: mindmapThemePresetStorageKey,
  recentWorkspaces: recentWorkspacesStorageKey,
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
