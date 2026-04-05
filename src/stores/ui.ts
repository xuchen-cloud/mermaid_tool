import { ref } from "vue";
import { defineStore } from "pinia";

import {
  loadEditorPaneWidth,
  loadUiLanguagePreference,
  loadSidebarCollapsed,
  loadWorkspaceSidebarWidth,
  saveEditorPaneWidth,
  saveWorkspaceSidebarWidth,
  saveSidebarCollapsed
} from "@/services/storage";
import { currentLanguage, setLanguage, t } from "@/services/i18n";
import type { UiDensity, UiLanguage } from "@/types/workbench";

export const useUiStore = defineStore("ui", () => {
  const density = ref<UiDensity>("compact");
  const language = ref<UiLanguage>(loadUiLanguagePreference());
  const workspaceSidebarCollapsed = ref(loadSidebarCollapsed());
  const workspaceSidebarWidth = ref(loadWorkspaceSidebarWidth());
  const settingsOpen = ref(false);
  const aiPanelOpen = ref(false);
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

  function setAiPanelOpen(nextValue: boolean) {
    aiPanelOpen.value = nextValue;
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
    aiPanelOpen,
    editorPaneWidth,
    workbenchMainMode,
    t,
    toggleWorkspaceSidebar,
    setWorkspaceSidebarCollapsed,
    setWorkspaceSidebarWidth,
    setSettingsOpen,
    setAiPanelOpen,
    setEditorPaneWidth,
    setWorkbenchMainMode,
    setUiLanguage
  };
});
