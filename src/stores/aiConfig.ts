import { computed, ref } from "vue";
import { defineStore } from "pinia";

import {
  deleteLocalAiSkill,
  importLocalAiSkill,
  loadAiShapeLibraryPacks,
  loadAiSkills,
  updateAiSkillEnabled
} from "@/services/aiCapabilityService";
import {
  cloneAiSettings,
  loadAiSettings,
  saveAiSettings,
  testAiConnection
} from "@/services/aiService";
import {
  defaultAiDrawioSystemPromptTemplate,
  defaultAiDrawioUserPromptTemplate,
  defaultAiMindmapSystemPromptTemplate,
  defaultAiMindmapUserPromptTemplate,
  defaultAiSystemPromptTemplate,
  defaultAiUserPromptTemplate
} from "@/shared/constants.js";
import { t } from "@/services/i18n";
import { useAppStore } from "@/stores/app";
import { createDefaultAiSettingsSnapshot } from "@/stores/aiShared";
import type {
  AiPromptFamily,
  AiPromptMode,
  AiSettingsSnapshot,
  AiSkillDescriptor,
  SaveAiSettingsPayload,
  ShapeLibraryPack
} from "@/types/workbench";

type AiDraftSettings = AiSettingsSnapshot & {
  token: string;
  clearToken: boolean;
};

function resolvePromptMode(
  systemPrompt: string,
  userPrompt: string,
  defaultSystemPrompt: string,
  defaultUserPrompt: string
): AiPromptMode {
  return systemPrompt === defaultSystemPrompt && userPrompt === defaultUserPrompt
    ? "default"
    : "custom";
}

export const useAiConfigStore = defineStore("aiConfig", () => {
  const appStore = useAppStore();
  const defaultSettings = createDefaultAiSettingsSnapshot();
  defaultSettings.systemPromptTemplate = defaultAiSystemPromptTemplate;
  defaultSettings.userPromptTemplate = defaultAiUserPromptTemplate;
  defaultSettings.drawioSystemPromptTemplate = defaultAiDrawioSystemPromptTemplate;
  defaultSettings.drawioUserPromptTemplate = defaultAiDrawioUserPromptTemplate;
  defaultSettings.mindmapSystemPromptTemplate = defaultAiMindmapSystemPromptTemplate;
  defaultSettings.mindmapUserPromptTemplate = defaultAiMindmapUserPromptTemplate;

  const settings = ref<AiSettingsSnapshot>(defaultSettings);
  const draftSettings = ref<AiDraftSettings>({
    ...defaultSettings,
    token: "",
    clearToken: false
  });
  const promptFamily = ref<AiPromptFamily>("mermaid");
  const loadPending = ref(false);
  const savePending = ref(false);
  const testPending = ref(false);
  const testMessage = ref("");
  const settingsError = ref("");
  const shapeLibraryPacks = ref<ShapeLibraryPack[]>([]);
  const aiSkills = ref<AiSkillDescriptor[]>([]);
  const capabilitiesPending = ref(false);
  const capabilitiesError = ref("");

  const isConfigured = computed(() => {
    return settings.value.enabled && Boolean(settings.value.baseUrl && settings.value.model);
  });
  const mermaidPromptMode = computed<AiPromptMode>(() =>
    resolvePromptMode(
      draftSettings.value.systemPromptTemplate,
      draftSettings.value.userPromptTemplate,
      defaultAiSystemPromptTemplate,
      defaultAiUserPromptTemplate
    )
  );
  const drawioPromptMode = computed<AiPromptMode>(() =>
    resolvePromptMode(
      draftSettings.value.drawioSystemPromptTemplate,
      draftSettings.value.drawioUserPromptTemplate,
      defaultAiDrawioSystemPromptTemplate,
      defaultAiDrawioUserPromptTemplate
    )
  );
  const mindmapPromptMode = computed<AiPromptMode>(() =>
    resolvePromptMode(
      draftSettings.value.mindmapSystemPromptTemplate,
      draftSettings.value.mindmapUserPromptTemplate,
      defaultAiMindmapSystemPromptTemplate,
      defaultAiMindmapUserPromptTemplate
    )
  );
  const hasSavedTokenMask = computed(() => {
    return settings.value.tokenConfigured && !draftSettings.value.token.trim();
  });

  function buildSettingsPayload(
    overrides: Partial<SaveAiSettingsPayload> = {},
    options: {
      includeToken?: boolean;
      clearToken?: boolean;
    } = {}
  ): SaveAiSettingsPayload {
    const payload: SaveAiSettingsPayload = {
      enabled: draftSettings.value.enabled,
      baseUrl: draftSettings.value.baseUrl,
      model: draftSettings.value.model,
      runtimeProfile: draftSettings.value.runtimeProfile,
      systemPromptTemplate: draftSettings.value.systemPromptTemplate,
      userPromptTemplate: draftSettings.value.userPromptTemplate,
      drawioSystemPromptTemplate: draftSettings.value.drawioSystemPromptTemplate,
      drawioUserPromptTemplate: draftSettings.value.drawioUserPromptTemplate,
      mindmapSystemPromptTemplate: draftSettings.value.mindmapSystemPromptTemplate,
      mindmapUserPromptTemplate: draftSettings.value.mindmapUserPromptTemplate,
      debugLoggingEnabled: draftSettings.value.debugLoggingEnabled,
      ...overrides
    };

    if (options.includeToken) {
      payload.token = draftSettings.value.token;
      payload.clearToken = options.clearToken ?? false;
    }

    return payload;
  }

  function applyLoadedSnapshot(
    snapshot: ReturnType<typeof cloneAiSettings>,
    options: {
      preserveTokenInput?: boolean;
    } = {}
  ) {
    const nextSettings = cloneAiSettings(snapshot);
    const preservedToken = options.preserveTokenInput ? draftSettings.value.token : "";
    settings.value = nextSettings;
    draftSettings.value = {
      ...nextSettings,
      token: preservedToken,
      clearToken: false
    };
  }

  async function persistSettings(
    overrides: Partial<SaveAiSettingsPayload> = {},
    options: {
      includeToken?: boolean;
      clearToken?: boolean;
      preserveTokenInput?: boolean;
      successMessage?: string;
      beforeDisable?: (() => Promise<boolean>) | null;
    } = {}
  ) {
    savePending.value = true;
    settingsError.value = "";

    try {
      const nextEnabled = overrides.enabled ?? draftSettings.value.enabled;
      if (!nextEnabled && options.beforeDisable) {
        const discarded = await options.beforeDisable();
        if (!discarded) {
          return false;
        }
      }

      const snapshot = await saveAiSettings(
        buildSettingsPayload(overrides, {
          includeToken: options.includeToken,
          clearToken: options.clearToken
        })
      );

      applyLoadedSnapshot(snapshot, {
        preserveTokenInput: options.preserveTokenInput
      });

      if (options.successMessage) {
        appStore.setStatus({
          tone: "success",
          label: t("status.settingsSavedBadge"),
          message: options.successMessage
        });
      }

      return true;
    } catch (error) {
      settingsError.value = error instanceof Error ? error.message : String(error);
      appStore.setStatus({
        tone: "error",
        label: t("status.settingsErrorBadge"),
        message: settingsError.value
      });
      throw error;
    } finally {
      savePending.value = false;
    }
  }

  async function loadSettingsAndCapabilities() {
    loadPending.value = true;

    try {
      const snapshot = await loadAiSettings();
      applyLoadedSnapshot(snapshot);
      await refreshCapabilityCatalog();
      settingsError.value = "";
    } catch (error) {
      settingsError.value = error instanceof Error ? error.message : String(error);
      throw error;
    } finally {
      loadPending.value = false;
    }
  }

  async function refreshCapabilityCatalog(tool?: "drawio" | "mermaid" | "mindmap") {
    capabilitiesPending.value = true;

    try {
      const [libraries, skills] = await Promise.all([
        loadAiShapeLibraryPacks(tool ?? null),
        loadAiSkills(tool ?? null)
      ]);

      if (tool) {
        const retainedLibraries = shapeLibraryPacks.value.filter((pack) => pack.tool !== tool);
        const retainedSkills = aiSkills.value.filter((skill) => skill.tool !== tool);
        shapeLibraryPacks.value = [...retainedLibraries, ...libraries];
        aiSkills.value = [...retainedSkills, ...skills];
      } else {
        shapeLibraryPacks.value = libraries;
        aiSkills.value = skills;
      }

      capabilitiesError.value = "";
    } catch (error) {
      capabilitiesError.value = error instanceof Error ? error.message : String(error);
      throw error;
    } finally {
      capabilitiesPending.value = false;
    }
  }

  async function importCapabilitySkill(packagePath: string) {
    const skill = await importLocalAiSkill({ packagePath });
    await refreshCapabilityCatalog(skill.tool);
    return skill;
  }

  async function removeCapabilitySkill(tool: "drawio" | "mermaid" | "mindmap", skillId: string) {
    await deleteLocalAiSkill({ tool, skillId });
    await refreshCapabilityCatalog(tool);
  }

  async function setCapabilitySkillEnabled(
    tool: "drawio" | "mermaid" | "mindmap",
    skillId: string,
    enabled: boolean
  ) {
    const descriptor = await updateAiSkillEnabled({ tool, skillId, enabled });
    await refreshCapabilityCatalog(tool);
    return descriptor;
  }

  async function runConnectionTest() {
    testPending.value = true;
    testMessage.value = "";
    settingsError.value = "";

    try {
      const result = await testAiConnection({
        baseUrl: draftSettings.value.baseUrl,
        model: draftSettings.value.model,
        token: draftSettings.value.token || undefined,
        useSavedToken: !draftSettings.value.token
      });

      testMessage.value = result.message;
    } catch (error) {
      testMessage.value = "";
      settingsError.value = error instanceof Error ? error.message : String(error);
    } finally {
      testPending.value = false;
    }
  }

  function setPromptFamily(family: AiPromptFamily) {
    promptFamily.value = family;
  }

  function setPromptMode(family: AiPromptFamily, mode: AiPromptMode) {
    if (mode === "default") {
      if (family === "drawio") {
        draftSettings.value.drawioSystemPromptTemplate = defaultAiDrawioSystemPromptTemplate;
        draftSettings.value.drawioUserPromptTemplate = defaultAiDrawioUserPromptTemplate;
        return;
      }

      if (family === "mindmap") {
        draftSettings.value.mindmapSystemPromptTemplate = defaultAiMindmapSystemPromptTemplate;
        draftSettings.value.mindmapUserPromptTemplate = defaultAiMindmapUserPromptTemplate;
        return;
      }

      draftSettings.value.systemPromptTemplate = defaultAiSystemPromptTemplate;
      draftSettings.value.userPromptTemplate = defaultAiUserPromptTemplate;
      return;
    }

    if (family === "drawio" && drawioPromptMode.value === "default") {
      draftSettings.value.drawioSystemPromptTemplate = "";
      draftSettings.value.drawioUserPromptTemplate = "";
      return;
    }

    if (family === "mindmap" && mindmapPromptMode.value === "default") {
      draftSettings.value.mindmapSystemPromptTemplate = "";
      draftSettings.value.mindmapUserPromptTemplate = "";
      return;
    }

    if (family === "mermaid" && mermaidPromptMode.value === "default") {
      draftSettings.value.systemPromptTemplate = "";
      draftSettings.value.userPromptTemplate = "";
    }
  }

  return {
    settings,
    draftSettings,
    promptFamily,
    loadPending,
    savePending,
    testPending,
    testMessage,
    settingsError,
    shapeLibraryPacks,
    aiSkills,
    capabilitiesPending,
    capabilitiesError,
    isConfigured,
    mermaidPromptMode,
    drawioPromptMode,
    mindmapPromptMode,
    hasSavedTokenMask,
    buildSettingsPayload,
    applyLoadedSnapshot,
    persistSettings,
    loadSettingsAndCapabilities,
    refreshCapabilityCatalog,
    importCapabilitySkill,
    removeCapabilitySkill,
    setCapabilitySkillEnabled,
    runConnectionTest,
    setPromptFamily,
    setPromptMode
  };
});
