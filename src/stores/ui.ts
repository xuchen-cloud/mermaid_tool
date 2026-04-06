import { ref } from "vue";
import { defineStore } from "pinia";

import {
  loadAiDockOpen,
  loadAiDockWidth,
  loadAiCopilotPanelViewMap,
  loadAiShellModeMap,
  loadEditorPaneWidth,
  loadSettingsSection,
  loadUiLanguagePreference,
  loadSidebarCollapsed,
  loadWorkspaceSidebarWidth,
  saveAiDockOpen,
  saveAiDockWidth,
  saveAiCopilotPanelViewMap,
  saveAiShellModeMap,
  saveEditorPaneWidth,
  saveSettingsSection,
  saveWorkspaceSidebarWidth,
  saveSidebarCollapsed
} from "@/services/storage";
import { currentLanguage, setLanguage, t } from "@/services/i18n";
import type { AiCopilotPanelView, AiShellMode, SettingsSectionId, UiDensity, UiLanguage } from "@/types/workbench";

export const useUiStore = defineStore("ui", () => {
  const density = ref<UiDensity>("compact");
  const language = ref<UiLanguage>(loadUiLanguagePreference());
  const workspaceSidebarCollapsed = ref(loadSidebarCollapsed());
  const workspaceSidebarWidth = ref(loadWorkspaceSidebarWidth());
  const settingsOpen = ref(false);
  const lastSettingsSection = ref<SettingsSectionId>(loadSettingsSection());
  const aiPanelOpen = ref(false);
  const aiDockOpen = ref(loadAiDockOpen());
  const aiDockWidth = ref(loadAiDockWidth());
  const aiCopilotPanelViewByFile = ref<Record<string, AiCopilotPanelView>>(loadAiCopilotPanelViewMap());
  const aiCopilotAutoScrollStateByFile = ref<Record<string, boolean>>({});
  const aiShellModeByFile = ref<Record<string, AiShellMode>>(loadAiShellModeMap());
  const editorPaneWidth = ref(loadEditorPaneWidth());
  const workbenchMainMode = ref<"default" | "create">("default");

  function toggleWorkspaceSidebar() {
    workspaceSidebarCollapsed.value = !workspaceSidebarCollapsed.value;
    saveSidebarCollapsed(workspaceSidebarCollapsed.value);
  }

  function setWorkspaceSidebarCollapsed(nextValue: boolean) {
    workspaceSidebarCollapsed.value = nextValue;
    saveSidebarCollapsed(nextValue);
  }

  function setWorkspaceSidebarWidth(nextWidth: number) {
    workspaceSidebarWidth.value = Math.max(220, Math.min(360, Math.round(nextWidth)));
    saveWorkspaceSidebarWidth(workspaceSidebarWidth.value);
  }

  function setSettingsOpen(nextValue: boolean) {
    settingsOpen.value = nextValue;
  }

  function setLastSettingsSection(nextSection: SettingsSectionId) {
    lastSettingsSection.value = nextSection;
    saveSettingsSection(nextSection);
  }

  function setAiPanelOpen(nextValue: boolean) {
    aiPanelOpen.value = nextValue;
  }

  function setAiDockOpen(nextValue: boolean) {
    aiDockOpen.value = nextValue;
    saveAiDockOpen(nextValue);
  }

  function setAiDockWidth(nextWidth: number) {
    aiDockWidth.value = Math.max(320, Math.min(520, Math.round(nextWidth)));
    saveAiDockWidth(aiDockWidth.value);
  }

  function getAiShellMode(scopeKey: string) {
    return aiShellModeByFile.value[scopeKey] ?? "floating";
  }

  function getAiCopilotPanelView(scopeKey: string) {
    return aiCopilotPanelViewByFile.value[scopeKey] ?? "dialogue";
  }

  function setAiCopilotPanelView(scopeKey: string, view: AiCopilotPanelView) {
    if (!scopeKey) {
      return;
    }

    aiCopilotPanelViewByFile.value = {
      ...aiCopilotPanelViewByFile.value,
      [scopeKey]: view
    };
    saveAiCopilotPanelViewMap(aiCopilotPanelViewByFile.value);
  }

  function setAiShellMode(scopeKey: string, mode: AiShellMode) {
    if (!scopeKey) {
      return;
    }

    aiShellModeByFile.value = {
      ...aiShellModeByFile.value,
      [scopeKey]: mode
    };
    saveAiShellModeMap(aiShellModeByFile.value);
  }

  function getAiCopilotAutoScroll(scopeKey: string) {
    return aiCopilotAutoScrollStateByFile.value[scopeKey] ?? true;
  }

  function setAiCopilotAutoScroll(scopeKey: string, enabled: boolean) {
    if (!scopeKey) {
      return;
    }

    aiCopilotAutoScrollStateByFile.value = {
      ...aiCopilotAutoScrollStateByFile.value,
      [scopeKey]: enabled
    };
  }

  function setEditorPaneWidth(nextWidth: number) {
    editorPaneWidth.value = Math.max(400, Math.min(900, Math.round(nextWidth)));
    saveEditorPaneWidth(editorPaneWidth.value);
  }

  function setWorkbenchMainMode(nextMode: "default" | "create") {
    workbenchMainMode.value = nextMode;
  }

  function setUiLanguage(nextLanguage: UiLanguage) {
    language.value = nextLanguage;
    setLanguage(nextLanguage);
  }

  return {
    density,
    language,
    currentLanguage,
    workspaceSidebarCollapsed,
    workspaceSidebarWidth,
    settingsOpen,
    lastSettingsSection,
    aiPanelOpen,
    aiDockOpen,
    aiDockWidth,
    aiCopilotPanelViewByFile,
    aiCopilotAutoScrollStateByFile,
    aiShellModeByFile,
    editorPaneWidth,
    workbenchMainMode,
    t,
    toggleWorkspaceSidebar,
    setWorkspaceSidebarCollapsed,
    setWorkspaceSidebarWidth,
    setSettingsOpen,
    setLastSettingsSection,
    setAiPanelOpen,
    setAiDockOpen,
    setAiDockWidth,
    getAiCopilotPanelView,
    setAiCopilotPanelView,
    getAiCopilotAutoScroll,
    setAiCopilotAutoScroll,
    getAiShellMode,
    setAiShellMode,
    setEditorPaneWidth,
    setWorkbenchMainMode,
    setUiLanguage
  };
});
