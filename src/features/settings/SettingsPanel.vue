<script setup lang="ts">
import { computed, reactive, ref, watch } from "vue";

import {
  parseMermaidConfigText,
  resolveOfficialTheme
} from "@/mermaid-config.js";
import {
  mindmapInspectorLayouts,
  mindmapInspectorLineStylesByLayout
} from "@/mindmap/inspector.js";
import { mindmapThemePresetIds, mindmapThemePresets } from "@/mindmap/theme-presets";
import { getDesktopApi } from "@/services/desktopApi";
import { t } from "@/services/i18n";
import { useAiStore } from "@/stores/ai";
import { useAppStore } from "@/stores/app";
import { useDocumentStore } from "@/stores/document";
import { useEditorStore } from "@/stores/editor";
import { useUiStore } from "@/stores/ui";
import type {
  AiPromptFamily,
  AiPromptMode,
  AiProviderRuntimeProfile,
  SettingsSectionId
} from "@/types/workbench";
import AppDialog from "@/ui/components/AppDialog.vue";
import AppScrollArea from "@/ui/components/AppScrollArea.vue";
import Button from "@/ui/components/Button.vue";
import InputField from "@/ui/components/InputField.vue";
import SelectField from "@/ui/components/SelectField.vue";
import TextAreaField from "@/ui/components/TextAreaField.vue";

type ThemeEditorMode = "official" | "custom";
type InlineFeedbackTone = "success" | "error";

const TOKEN_MASK = "************";

const open = defineModel<boolean>({
  default: false
});

const appStore = useAppStore();
const editorStore = useEditorStore();
const aiStore = useAiStore();
const uiStore = useUiStore();
const documentStore = useDocumentStore();

const activeSection = ref<SettingsSectionId>("workspace");
const themeEditorMode = ref<ThemeEditorMode>("official");
const officialThemeValue = ref("default");
const customMermaidConfigText = ref("");
const customConfigError = ref("");
const tokenInputValue = ref("");
const promptFamilyInitialized = ref(false);
const promptEditorOpen = reactive<Record<AiPromptFamily, boolean>>({
  mermaid: false,
  drawio: false,
  mindmap: false
});
const sectionFeedback = reactive<Record<string, { tone: InlineFeedbackTone; message: string } | null>>({
  connection: null,
  prompts: null,
  skills: null
});

let openSequence = 0;

const sections: Array<{
  id: SettingsSectionId;
  titleKey: string;
  descriptionKey: string;
}> = [
  {
    id: "workspace",
    titleKey: "settings.sections.workspace",
    descriptionKey: "settings.sections.workspace.description"
  },
  {
    id: "diagram-defaults",
    titleKey: "settings.sections.diagramDefaults",
    descriptionKey: "settings.sections.diagramDefaults.description"
  },
  {
    id: "ai-connection",
    titleKey: "settings.sections.aiConnection",
    descriptionKey: "settings.sections.aiConnection.description"
  },
  {
    id: "ai-prompts",
    titleKey: "settings.sections.aiPrompts",
    descriptionKey: "settings.sections.aiPrompts.description"
  },
  {
    id: "ai-skills",
    titleKey: "settings.sections.aiSkills",
    descriptionKey: "settings.sections.aiSkills.description"
  }
];

const currentSectionMeta = computed(() => {
  return sections.find((section) => section.id === activeSection.value) ?? sections[0];
});

const aiRuntimeAvailable = computed(() => {
  return aiStore.settings.runtimeSupported || aiStore.draftSettings.runtimeSupported;
});

const aiRuntimeProfileOptions = computed(() => {
  const values: AiProviderRuntimeProfile[] = [
    "auto",
    "text_only",
    "structured_json",
    "native_tools"
  ];
  return values.map((value) => ({
    value,
    label: t(`settings.ai.runtimeProfile.${value}`)
  }));
});

const uiLanguage = computed({
  get: () => uiStore.language,
  set: (value: string) => {
    if (value === "zh-CN" || value === "en") {
      uiStore.setUiLanguage(value);
    }
  }
});

const editorFontSize = computed({
  get: () => String(editorStore.fontSize),
  set: (value: string) => editorStore.setFontSize(Number(value))
});

const mindmapThemePreset = computed({
  get: () => appStore.mindmapThemePreset,
  set: (value: string) => appStore.applyMindmapThemePreset(value)
});

const mindmapThemeOptions = computed(() => {
  return mindmapThemePresetIds.map((preset) => ({
    label: t(mindmapThemePresets[preset].labelKey),
    value: preset
  }));
});

const mindmapDefaultLayout = computed({
  get: () => appStore.mindmapDefaultLayout,
  set: (value: string) => appStore.applyMindmapDefaultLayout(value)
});

const mindmapDefaultLineStyle = computed({
  get: () => appStore.mindmapDefaultLineStyle,
  set: (value: string) => appStore.applyMindmapDefaultLineStyle(value)
});

const mindmapLayoutOptions = computed(() => {
  return mindmapInspectorLayouts.map((layout) => ({
    label: t(`mindmap.inspector.layout.${layout}`),
    value: layout
  }));
});

const mindmapLineStyleOptions = computed(() => {
  const layoutKey =
    mindmapDefaultLayout.value in mindmapInspectorLineStylesByLayout
      ? (mindmapDefaultLayout.value as keyof typeof mindmapInspectorLineStylesByLayout)
      : "mindMap";
  const supported =
    mindmapInspectorLineStylesByLayout[layoutKey] ?? mindmapInspectorLineStylesByLayout.mindMap;

  return supported.map((lineStyle: string) => ({
    label: t(`mindmap.inspector.lineStyle.${lineStyle}`),
    value: lineStyle
  }));
});

const isMindmapDocumentActive = computed(() => documentStore.snapshot.kind === "mindmap-file");

const activeSystemPrompt = computed({
  get: () => {
    if (aiStore.promptFamily === "drawio") {
      return aiStore.draftSettings.drawioSystemPromptTemplate;
    }

    if (aiStore.promptFamily === "mindmap") {
      return aiStore.draftSettings.mindmapSystemPromptTemplate;
    }

    return aiStore.draftSettings.systemPromptTemplate;
  },
  set: (value: string) => {
    promptEditorOpen[aiStore.promptFamily] = true;
    clearFeedback("prompts");

    if (aiStore.promptFamily === "drawio") {
      aiStore.draftSettings.drawioSystemPromptTemplate = value;
      return;
    }

    if (aiStore.promptFamily === "mindmap") {
      aiStore.draftSettings.mindmapSystemPromptTemplate = value;
      return;
    }

    aiStore.draftSettings.systemPromptTemplate = value;
  }
});

const activeUserPrompt = computed({
  get: () => {
    if (aiStore.promptFamily === "drawio") {
      return aiStore.draftSettings.drawioUserPromptTemplate;
    }

    if (aiStore.promptFamily === "mindmap") {
      return aiStore.draftSettings.mindmapUserPromptTemplate;
    }

    return aiStore.draftSettings.userPromptTemplate;
  },
  set: (value: string) => {
    promptEditorOpen[aiStore.promptFamily] = true;
    clearFeedback("prompts");

    if (aiStore.promptFamily === "drawio") {
      aiStore.draftSettings.drawioUserPromptTemplate = value;
      return;
    }

    if (aiStore.promptFamily === "mindmap") {
      aiStore.draftSettings.mindmapUserPromptTemplate = value;
      return;
    }

    aiStore.draftSettings.userPromptTemplate = value;
  }
});

const activeSystemPromptLabel = computed(() => {
  if (aiStore.promptFamily === "drawio") {
    return t("settings.ai.drawioSystemPrompt");
  }

  if (aiStore.promptFamily === "mindmap") {
    return t("settings.ai.mindmapSystemPrompt");
  }

  return t("settings.ai.systemPrompt");
});

const activeUserPromptLabel = computed(() => {
  if (aiStore.promptFamily === "drawio") {
    return t("settings.ai.drawioUserPrompt");
  }

  if (aiStore.promptFamily === "mindmap") {
    return t("settings.ai.mindmapUserPrompt");
  }

  return t("settings.ai.userPrompt");
});

const promptFamilyDescription = computed(() => {
  if (aiStore.promptFamily === "drawio") {
    return t("settings.ai.promptDescription.drawio");
  }

  if (aiStore.promptFamily === "mindmap") {
    return t("settings.ai.promptDescription.mindmap");
  }

  return t("settings.ai.promptDescription.mermaid");
});

const promptEditorVisible = computed(() => {
  return promptEditorOpen[aiStore.promptFamily] || resolvePromptMode(aiStore.promptFamily) === "custom";
});

const canReplaceToken = computed(() => {
  return Boolean(aiRuntimeAvailable.value && aiStore.draftSettings.token.trim());
});

const canClearToken = computed(() => {
  return Boolean(aiRuntimeAvailable.value && aiStore.settings.tokenConfigured);
});
const builtinShapeLibraries = computed(() =>
  aiStore.shapeLibraryPacks.filter((pack) => pack.tool === "drawio")
);
const builtinAiSkills = computed(() =>
  aiStore.aiSkills.filter((skill) => skill.source === "builtin")
);
const localAiSkills = computed(() =>
  aiStore.aiSkills.filter((skill) => skill.source === "local")
);

const showMaskedToken = computed(() => {
  return tokenInputValue.value === TOKEN_MASK && aiStore.hasSavedTokenMask;
});

const tokenHint = computed(() => {
  if (aiStore.draftSettings.token.trim()) {
    return t("settings.ai.tokenWillReplace");
  }

  if (aiStore.settings.tokenConfigured) {
    return t("settings.ai.tokenMaskedHint");
  }

  return t("settings.ai.tokenMissing");
});

watch(activeSection, (nextSection) => {
  uiStore.setLastSettingsSection(nextSection);

  if (nextSection === "ai-prompts") {
    ensurePromptFamilySelection();
  }

  if (nextSection === "ai-skills") {
    void aiStore.refreshCapabilityCatalog();
  }
});

watch(
  () => open.value,
  (nextOpen) => {
    if (nextOpen) {
      void initializePanelState();
    }
  }
);

function resolvePromptMode(family: AiPromptFamily): AiPromptMode {
  if (family === "drawio") {
    return aiStore.drawioPromptMode;
  }

  if (family === "mindmap") {
    return aiStore.mindmapPromptMode;
  }

  return aiStore.mermaidPromptMode;
}

function isPromptModeActive(family: AiPromptFamily, mode: AiPromptMode) {
  if (mode === "custom") {
    return promptEditorOpen[family] || resolvePromptMode(family) === "custom";
  }

  return !promptEditorOpen[family] && resolvePromptMode(family) === "default";
}

function resolvePreferredPromptFamily(): AiPromptFamily {
  if (documentStore.snapshot.kind === "drawio-file") {
    return "drawio";
  }

  if (documentStore.snapshot.kind === "mindmap-file") {
    return "mindmap";
  }

  return "mermaid";
}

function syncPromptEditorState() {
  promptEditorOpen.mermaid = aiStore.mermaidPromptMode === "custom";
  promptEditorOpen.drawio = aiStore.drawioPromptMode === "custom";
  promptEditorOpen.mindmap = aiStore.mindmapPromptMode === "custom";
}

function syncTokenInputValue() {
  tokenInputValue.value = aiStore.hasSavedTokenMask ? TOKEN_MASK : aiStore.draftSettings.token;
}

function clearFeedback(key: "connection" | "prompts" | "skills") {
  sectionFeedback[key] = null;
}

function setFeedback(
  key: "connection" | "prompts" | "skills",
  tone: InlineFeedbackTone,
  message: string
) {
  sectionFeedback[key] = {
    tone,
    message
  };
}

function ensurePromptFamilySelection() {
  if (promptFamilyInitialized.value) {
    return;
  }

  aiStore.setPromptFamily(resolvePreferredPromptFamily());
  promptFamilyInitialized.value = true;
}

async function initializePanelState() {
  const sequence = ++openSequence;

  themeEditorMode.value = appStore.themeMode;
  officialThemeValue.value = resolveOfficialTheme(appStore.mermaidConfig.theme ?? "default");
  customMermaidConfigText.value = appStore.mermaidConfigText;
  customConfigError.value = "";
  clearFeedback("connection");
  clearFeedback("prompts");
  clearFeedback("skills");

  try {
    await aiStore.loadSettings();
  } catch {
    // Keep the current panel usable even if AI settings fail to load.
  }

  if (sequence !== openSequence || !open.value) {
    return;
  }

  syncPromptEditorState();
  syncTokenInputValue();
  activeSection.value =
    uiStore.lastSettingsSection === "editor-appearance"
      ? "diagram-defaults"
      : uiStore.lastSettingsSection;

  if (activeSection.value === "ai-prompts") {
    ensurePromptFamilySelection();
  }
}

async function refreshCapabilityCatalog() {
  clearFeedback("skills");
  try {
    await aiStore.refreshCapabilityCatalog();
  } catch (error) {
    setFeedback("skills", "error", error instanceof Error ? error.message : String(error));
  }
}

async function importSkillManifest() {
  clearFeedback("skills");

  try {
    const api = getDesktopApi(["openTextFile"]);
    const result = await api.openTextFile({
      filters: [{ name: "Skill manifest", extensions: ["json"] }]
    });

    if (result.canceled || !result.filePath) {
      return;
    }

    await aiStore.importCapabilitySkill(result.filePath);
    setFeedback("skills", "success", t("settings.ai.skillsImported"));
  } catch (error) {
    setFeedback("skills", "error", error instanceof Error ? error.message : String(error));
  }
}

async function toggleSkillEnabled(skillId: string, enabled: boolean) {
  clearFeedback("skills");

  try {
    await aiStore.setCapabilitySkillEnabled("drawio", skillId, enabled);
  } catch (error) {
    setFeedback("skills", "error", error instanceof Error ? error.message : String(error));
  }
}

async function removeSkill(skillId: string) {
  clearFeedback("skills");

  try {
    await aiStore.removeCapabilitySkill("drawio", skillId);
  } catch (error) {
    setFeedback("skills", "error", error instanceof Error ? error.message : String(error));
  }
}

function setThemeEditorMode(mode: ThemeEditorMode) {
  themeEditorMode.value = mode;
  customConfigError.value = "";

  if (mode === "official") {
    void appStore.applyOfficialTheme(officialThemeValue.value);
  }
}

function updateOfficialTheme(value: string) {
  officialThemeValue.value = value;
  themeEditorMode.value = "official";
  customConfigError.value = "";
  void appStore.applyOfficialTheme(value);
}

async function saveCustomConfig() {
  customConfigError.value = "";

  try {
    parseMermaidConfigText(customMermaidConfigText.value);
    await appStore.applyCustomMermaidConfig(customMermaidConfigText.value);
    themeEditorMode.value = "custom";
    customMermaidConfigText.value = appStore.mermaidConfigText;
  } catch (error) {
    customConfigError.value = error instanceof Error ? error.message : String(error);
  }
}

function resetCustomConfig() {
  customConfigError.value = "";
  themeEditorMode.value = appStore.themeMode;
  officialThemeValue.value = resolveOfficialTheme(appStore.mermaidConfig.theme ?? "default");
  customMermaidConfigText.value = appStore.mermaidConfigText;
}

function updateClipboardFormat(value: string) {
  if (value === "png" || value === "jpeg") {
    appStore.setClipboardFormat(value);
  }
}

async function saveConnectionOnBlur() {
  if (!aiRuntimeAvailable.value) {
    return;
  }

  const changed =
    aiStore.draftSettings.baseUrl !== aiStore.settings.baseUrl ||
    aiStore.draftSettings.model !== aiStore.settings.model ||
    aiStore.draftSettings.runtimeProfile !== aiStore.settings.runtimeProfile ||
    aiStore.draftSettings.debugLoggingEnabled !== aiStore.settings.debugLoggingEnabled;

  if (!changed) {
    return;
  }

  clearFeedback("connection");

  try {
    const saved = await aiStore.saveConnectionSettings();
    if (!saved) {
      return;
    }
    setFeedback("connection", "success", t("settings.status.connectionSaved"));
    syncTokenInputValue();
  } catch {
    setFeedback("connection", "error", aiStore.settingsError || t("status.settingsErrorBadge"));
  }
}

async function handleAiEnabledChange() {
  clearFeedback("connection");

  try {
    const saved = await aiStore.saveConnectionSettings();
    if (!saved) {
      return;
    }
    setFeedback("connection", "success", t("settings.status.connectionSaved"));
    syncTokenInputValue();
  } catch {
    setFeedback("connection", "error", aiStore.settingsError || t("status.settingsErrorBadge"));
  }
}

function handleTokenFocus() {
  if (showMaskedToken.value) {
    tokenInputValue.value = "";
  }
}

function handleTokenInput(value: string | number) {
  const nextValue = String(value ?? "");
  tokenInputValue.value = nextValue;
  aiStore.draftSettings.token = nextValue === TOKEN_MASK ? "" : nextValue;
  clearFeedback("connection");
  aiStore.settingsError = "";
}

function handleTokenBlur() {
  if (!aiStore.draftSettings.token.trim() && aiStore.settings.tokenConfigured) {
    tokenInputValue.value = TOKEN_MASK;
  }
}

async function handleReplaceToken() {
  clearFeedback("connection");

  try {
    const saved = await aiStore.replaceToken();
    if (!saved) {
      return;
    }
    syncTokenInputValue();
    setFeedback("connection", "success", t("settings.status.tokenReplaced"));
  } catch {
    setFeedback("connection", "error", aiStore.settingsError || t("status.settingsErrorBadge"));
  }
}

async function handleClearToken() {
  clearFeedback("connection");

  try {
    const saved = await aiStore.clearToken();
    if (!saved) {
      return;
    }
    syncTokenInputValue();
    setFeedback("connection", "success", t("settings.status.tokenCleared"));
  } catch {
    setFeedback("connection", "error", aiStore.settingsError || t("status.settingsErrorBadge"));
  }
}

function getSavedPromptPair(family: AiPromptFamily) {
  if (family === "drawio") {
    return {
      system: aiStore.settings.drawioSystemPromptTemplate,
      user: aiStore.settings.drawioUserPromptTemplate
    };
  }

  if (family === "mindmap") {
    return {
      system: aiStore.settings.mindmapSystemPromptTemplate,
      user: aiStore.settings.mindmapUserPromptTemplate
    };
  }

  return {
    system: aiStore.settings.systemPromptTemplate,
    user: aiStore.settings.userPromptTemplate
  };
}

async function savePromptsOnBlur() {
  if (!aiRuntimeAvailable.value) {
    return;
  }

  const savedPair = getSavedPromptPair(aiStore.promptFamily);
  if (savedPair.system === activeSystemPrompt.value && savedPair.user === activeUserPrompt.value) {
    return;
  }

  clearFeedback("prompts");

  try {
    const saved = await aiStore.savePromptTemplates(aiStore.promptFamily);
    if (!saved) {
      return;
    }
    syncPromptEditorState();
    setFeedback("prompts", "success", t("settings.status.promptsSaved"));
  } catch {
    setFeedback("prompts", "error", aiStore.settingsError || t("status.settingsErrorBadge"));
  }
}

function setPromptFamily(family: AiPromptFamily) {
  promptFamilyInitialized.value = true;
  aiStore.setPromptFamily(family);
  clearFeedback("prompts");
}

async function setPromptMode(mode: AiPromptMode) {
  clearFeedback("prompts");

  if (mode === "default") {
    aiStore.setPromptMode(aiStore.promptFamily, "default");
    promptEditorOpen[aiStore.promptFamily] = false;

    try {
      const saved = await aiStore.savePromptTemplates(aiStore.promptFamily);
      if (!saved) {
        return;
      }
      setFeedback("prompts", "success", t("settings.status.promptsSaved"));
    } catch {
      setFeedback("prompts", "error", aiStore.settingsError || t("status.settingsErrorBadge"));
    }
    return;
  }

  promptEditorOpen[aiStore.promptFamily] = true;
}
</script>

<template>
  <AppDialog
    v-model="open"
    :kicker="t('settings.label')"
    :title="t('settings.title')"
    :description="t(currentSectionMeta.descriptionKey)"
    :show-close="true"
    :close-label="t('settings.closeAria')"
    width-class="w-[min(980px,calc(100vw-2rem))]"
    content-class="h-[min(840px,calc(100vh-2rem))]"
  >
    <div class="flex h-full min-h-0 bg-bg">
      <aside class="flex w-[228px] shrink-0 flex-col border-r border-border bg-bg-subtle">
        <div class="border-b border-border px-4 py-4">
          <p class="text-caption uppercase tracking-[0.12em] text-text-soft">
            {{ t("settings.sections.label") }}
          </p>
        </div>

        <nav class="flex flex-col gap-1 px-3 py-3">
          <button
            v-for="section in sections"
            :key="section.id"
            type="button"
            class="rounded-[var(--radius-8)] border px-3 py-2 text-left transition-[background-color,border-color,color] duration-160 ease-[var(--ease-soft)]"
            :class="
              activeSection === section.id
                ? 'border-border-strong bg-bg text-text shadow-sm'
                : 'border-transparent bg-transparent text-text-muted hover:border-border hover:bg-bg hover:text-text'
            "
            :data-testid="`settings-section-${section.id}`"
            @click="activeSection = section.id"
          >
            <p class="text-ui font-medium">{{ t(section.titleKey) }}</p>
            <p class="mt-1 text-[12px] leading-5 text-text-soft">
              {{ t(section.descriptionKey) }}
            </p>
          </button>
        </nav>
      </aside>

      <AppScrollArea
        root-class="min-h-0 flex-1"
        viewport-class="h-full"
        content-class="px-6 py-5"
      >
        <section class="space-y-5">
          <header class="space-y-2">
            <h2 class="text-title font-medium text-text">
              {{ t(currentSectionMeta.titleKey) }}
            </h2>
            <p class="max-w-[58ch] text-ui text-text-muted">
              {{ t(currentSectionMeta.descriptionKey) }}
            </p>
          </header>

          <section
            v-if="activeSection === 'workspace'"
            class="space-y-4 rounded-[var(--radius-8)] border border-border bg-bg-subtle p-4"
          >
            <div>
              <p class="text-body font-medium text-text">{{ t("settings.language.title") }}</p>
              <p class="text-ui text-text-muted">
                {{ t("settings.language.label") }}
              </p>
            </div>

            <SelectField
              v-model="uiLanguage"
              :options="[
                { label: t('settings.language.en'), value: 'en' },
                { label: t('settings.language.zh-CN'), value: 'zh-CN' }
              ]"
            />
          </section>

          <template v-else-if="activeSection === 'diagram-defaults'">
            <section class="space-y-4 rounded-[var(--radius-8)] border border-border bg-bg-subtle p-4">
              <div>
                <p class="text-body font-medium text-text">{{ t("settings.markdownDefaults.title") }}</p>
                <p class="text-ui text-text-muted">
                  {{ t("settings.markdownDefaults.description") }}
                </p>
              </div>

              <div class="space-y-2">
                <p class="text-ui font-medium text-text">{{ t("settings.editorFontSize.title") }}</p>
                <SelectField
                  v-model="editorFontSize"
                  :options="[
                    { label: '12 px', value: '12' },
                    { label: '14 px', value: '14' },
                    { label: '16 px', value: '16' },
                    { label: '18 px', value: '18' }
                  ]"
                />
                <p class="text-ui text-text-muted">
                  {{ t("settings.editorFontSize.description") }}
                </p>
              </div>

              <div class="space-y-3 rounded-[var(--radius-6)] border border-border bg-bg p-3">
                <div>
                  <p class="text-ui font-medium text-text">{{ t("settings.theme.title") }}</p>
                  <p class="text-ui text-text-muted">
                    {{ t("settings.theme.description") }}
                  </p>
                </div>

                <div class="flex flex-wrap items-center gap-2">
                  <Button
                    :variant="themeEditorMode === 'official' ? 'secondary' : 'subtle'"
                    size="sm"
                    @click="setThemeEditorMode('official')"
                  >
                    {{ t("settings.theme.official") }}
                  </Button>
                  <Button
                    :variant="themeEditorMode === 'custom' ? 'secondary' : 'subtle'"
                    size="sm"
                    @click="themeEditorMode = 'custom'"
                  >
                    {{ t("settings.theme.custom") }}
                  </Button>
                </div>

                <div
                  v-if="themeEditorMode === 'official'"
                  class="space-y-2"
                >
                  <p class="text-ui font-medium text-text">{{ t("settings.theme.label") }}</p>
                  <SelectField
                    :model-value="officialThemeValue"
                    :options="[
                      { label: 'default', value: 'default' },
                      { label: 'neutral', value: 'neutral' },
                      { label: 'dark', value: 'dark' },
                      { label: 'forest', value: 'forest' },
                      { label: 'base', value: 'base' }
                    ]"
                    @update:model-value="updateOfficialTheme"
                  />
                </div>

                <div
                  v-else
                  class="space-y-3"
                >
                  <div>
                    <p class="text-ui font-medium text-text">{{ t("settings.customConfig.label") }}</p>
                    <p class="text-ui text-text-muted">
                      {{ t("settings.customConfig.description") }}
                    </p>
                  </div>

                  <TextAreaField
                    v-model="customMermaidConfigText"
                    :rows="12"
                    class="font-mono text-ui"
                  />

                  <p
                    v-if="customConfigError"
                    class="text-ui text-danger"
                  >
                    {{ customConfigError }}
                  </p>

                  <div class="flex items-center justify-end gap-2">
                    <Button
                      variant="ghost"
                      size="md"
                      @click="resetCustomConfig"
                    >
                      {{ t("settings.reset") }}
                    </Button>
                    <Button
                      variant="primary"
                      size="md"
                      @click="saveCustomConfig"
                    >
                      {{ t("settings.apply") }}
                    </Button>
                  </div>
                </div>
              </div>
            </section>

            <section class="space-y-4 rounded-[var(--radius-8)] border border-border bg-bg-subtle p-4">
              <div>
                <p class="text-body font-medium text-text">{{ t("settings.mindmapTheme.title") }}</p>
                <p class="text-ui text-text-muted">
                  {{ t("settings.mindmapTheme.description") }}
                </p>
              </div>

              <div class="space-y-2">
                <p class="text-ui font-medium text-text">{{ t("settings.mindmapTheme.label") }}</p>
                <SelectField
                  v-model="mindmapThemePreset"
                  :options="mindmapThemeOptions"
                />
              </div>

              <div class="space-y-2">
                <p class="text-ui font-medium text-text">
                  {{ t("settings.mindmapTheme.layoutLabel") }}
                </p>
                <SelectField
                  v-model="mindmapDefaultLayout"
                  :options="mindmapLayoutOptions"
                />
              </div>

              <div class="space-y-2">
                <p class="text-ui font-medium text-text">
                  {{ t("settings.mindmapTheme.lineStyleLabel") }}
                </p>
                <SelectField
                  v-model="mindmapDefaultLineStyle"
                  :options="mindmapLineStyleOptions"
                />
              </div>

              <p class="text-ui text-text-muted">
                {{
                  isMindmapDocumentActive
                    ? t("settings.mindmapTheme.activeDocument")
                    : t("settings.mindmapTheme.newDocuments")
                }}
              </p>
            </section>

            <section class="space-y-4 rounded-[var(--radius-8)] border border-border bg-bg-subtle p-4">
              <div>
                <p class="text-body font-medium text-text">{{ t("settings.clipboard.title") }}</p>
                <p class="text-ui text-text-muted">
                  {{ t("settings.clipboard.description") }}
                </p>
              </div>

              <SelectField
                :model-value="appStore.clipboardFormat"
                :options="[
                  { label: 'PNG', value: 'png' },
                  { label: 'JPG', value: 'jpeg' }
                ]"
                @update:model-value="updateClipboardFormat"
              />
            </section>
          </template>

          <template v-else-if="activeSection === 'ai-connection'">
            <section class="space-y-4 rounded-[var(--radius-8)] border border-border bg-bg-subtle p-4">
              <div>
                <p class="text-body font-medium text-text">{{ t("settings.ai.connectionTitle") }}</p>
                <p class="text-ui text-text-muted">
                  {{ t("settings.ai.connectionDescription") }}
                </p>
              </div>

              <div
                v-if="!aiRuntimeAvailable"
                class="rounded-[var(--radius-6)] border border-border bg-bg p-4"
              >
                <p class="text-body font-medium text-text">{{ t("settings.ai.unavailableTitle") }}</p>
                <p class="mt-1 text-ui text-text-muted">
                  {{ t("settings.ai.unavailableBody") }}
                </p>
              </div>

              <template v-else>
                <label class="flex items-center gap-2 text-body text-text">
                  <input
                    v-model="aiStore.draftSettings.enabled"
                    type="checkbox"
                    class="h-4 w-4 rounded-[var(--radius-4)] border border-border accent-[var(--color-accent)]"
                    @change="handleAiEnabledChange"
                  />
                  {{ t("settings.ai.enabled") }}
                </label>

                <p
                  v-if="!aiStore.draftSettings.enabled"
                  class="text-ui text-text-muted"
                >
                  {{ t("settings.ai.disabledNote") }}
                </p>

                <template v-else>
                  <div class="space-y-2">
                    <p class="text-ui font-medium text-text">{{ t("settings.ai.baseUrl") }}</p>
                    <InputField
                      v-model="aiStore.draftSettings.baseUrl"
                      placeholder="https://api.openai.com/v1"
                      @blur="saveConnectionOnBlur"
                      @update:model-value="clearFeedback('connection')"
                    />
                  </div>

                  <div class="space-y-2">
                    <p class="text-ui font-medium text-text">{{ t("settings.ai.model") }}</p>
                    <InputField
                      v-model="aiStore.draftSettings.model"
                      placeholder="gpt-4.1-mini"
                      @blur="saveConnectionOnBlur"
                      @update:model-value="clearFeedback('connection')"
                    />
                  </div>

                  <div class="space-y-2">
                    <p class="text-ui font-medium text-text">{{ t("settings.ai.runtimeProfile") }}</p>
                    <SelectField
                      v-model="aiStore.draftSettings.runtimeProfile"
                      :options="aiRuntimeProfileOptions"
                      @blur="saveConnectionOnBlur"
                      @update:model-value="clearFeedback('connection')"
                    />
                    <p class="text-ui text-text-muted">
                      {{ t("settings.ai.runtimeProfileDescription") }}
                    </p>
                  </div>

                  <div class="space-y-3 rounded-[var(--radius-6)] border border-border bg-bg p-3">
                    <label class="flex items-center gap-2 text-body text-text">
                      <input
                        v-model="aiStore.draftSettings.debugLoggingEnabled"
                        type="checkbox"
                        class="h-4 w-4 rounded-[var(--radius-4)] border border-border accent-[var(--color-accent)]"
                        @change="saveConnectionOnBlur"
                      />
                      {{ t("settings.ai.debugLogging") }}
                    </label>
                    <p class="text-ui text-text-muted">
                      {{ t("settings.ai.debugLoggingDescription") }}
                    </p>
                    <div class="space-y-1">
                      <p class="text-ui font-medium text-text">{{ t("settings.ai.debugLogDir") }}</p>
                      <p class="rounded-[var(--radius-4)] border border-border bg-bg-subtle px-3 py-2 font-mono text-[12px] text-text-muted break-all">
                        {{ aiStore.settings.debugLogDir }}
                      </p>
                    </div>
                  </div>

                  <div class="space-y-2 rounded-[var(--radius-6)] border border-border bg-bg p-3">
                    <div class="flex flex-wrap items-center justify-between gap-3">
                      <p class="text-ui font-medium text-text">{{ t("settings.ai.token") }}</p>
                      <div class="flex flex-wrap items-center gap-2">
                        <Button
                          variant="ghost"
                          size="sm"
                          :disabled="!canClearToken || aiStore.savePending"
                          @click="handleClearToken"
                        >
                          {{ t("settings.ai.clearToken") }}
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          :disabled="!canReplaceToken || aiStore.savePending"
                          @click="handleReplaceToken"
                        >
                          {{ t("settings.ai.replaceToken") }}
                        </Button>
                      </div>
                    </div>

                    <InputField
                      :model-value="tokenInputValue"
                      :type="showMaskedToken ? 'text' : 'password'"
                      placeholder="sk-..."
                      class="font-mono"
                      @focus="handleTokenFocus"
                      @blur="handleTokenBlur"
                      @update:model-value="handleTokenInput"
                    />

                    <p class="text-ui text-text-muted">
                      {{ tokenHint }}
                    </p>
                  </div>

                  <div class="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-6)] border border-border bg-bg px-3 py-2">
                    <span class="text-ui text-text-muted">
                      {{ aiStore.settings.tokenConfigured ? t("settings.ai.tokenSaved") : t("settings.ai.tokenMissing") }}
                    </span>
                    <Button
                      variant="ghost"
                      size="sm"
                      :disabled="aiStore.testPending"
                      @click="aiStore.runConnectionTest()"
                    >
                      {{ aiStore.testPending ? t("settings.ai.testRunning") : t("settings.ai.test") }}
                    </Button>
                  </div>
                </template>

                <p
                  v-if="sectionFeedback.connection"
                  class="text-ui"
                  :class="sectionFeedback.connection.tone === 'success' ? 'text-success' : 'text-danger'"
                >
                  {{ sectionFeedback.connection.message }}
                </p>

                <p
                  v-if="aiStore.testMessage"
                  class="text-ui text-success"
                >
                  {{ aiStore.testMessage }}
                </p>
                <p
                  v-if="aiStore.settingsError && !sectionFeedback.connection"
                  class="text-ui text-danger"
                >
                  {{ aiStore.settingsError }}
                </p>
              </template>
            </section>
          </template>

          <template v-else-if="activeSection === 'ai-prompts'">
            <section class="space-y-4 rounded-[var(--radius-8)] border border-border bg-bg-subtle p-4">
              <div>
                <p class="text-body font-medium text-text">{{ t("settings.ai.promptsTitle") }}</p>
                <p class="text-ui text-text-muted">
                  {{ t("settings.ai.promptsDescription") }}
                </p>
              </div>

              <div
                v-if="!aiRuntimeAvailable"
                class="rounded-[var(--radius-6)] border border-border bg-bg p-4"
              >
                <p class="text-body font-medium text-text">{{ t("settings.ai.unavailableTitle") }}</p>
                <p class="mt-1 text-ui text-text-muted">
                  {{ t("settings.ai.promptsUnavailableBody") }}
                </p>
              </div>

              <template v-else>
                <div class="flex flex-wrap items-center gap-2">
                  <Button
                    :variant="aiStore.promptFamily === 'mermaid' ? 'secondary' : 'subtle'"
                    size="sm"
                    @click="setPromptFamily('mermaid')"
                  >
                    Mermaid
                  </Button>
                  <Button
                    :variant="aiStore.promptFamily === 'drawio' ? 'secondary' : 'subtle'"
                    size="sm"
                    @click="setPromptFamily('drawio')"
                  >
                    draw.io
                  </Button>
                  <Button
                    :variant="aiStore.promptFamily === 'mindmap' ? 'secondary' : 'subtle'"
                    size="sm"
                    @click="setPromptFamily('mindmap')"
                  >
                    Mindmap
                  </Button>
                </div>

                <p class="text-ui text-text-muted">
                  {{ promptFamilyDescription }}
                </p>

                <div class="flex flex-wrap items-center gap-2">
                  <Button
                    :variant="isPromptModeActive(aiStore.promptFamily, 'default') ? 'secondary' : 'subtle'"
                    size="sm"
                    @click="void setPromptMode('default')"
                  >
                    {{ t("settings.ai.promptPresetDefault") }}
                  </Button>
                  <Button
                    :variant="isPromptModeActive(aiStore.promptFamily, 'custom') ? 'secondary' : 'subtle'"
                    size="sm"
                    @click="void setPromptMode('custom')"
                  >
                    {{ t("settings.ai.promptPresetCustom") }}
                  </Button>
                </div>

                <div
                  v-if="promptEditorVisible"
                  class="space-y-3 rounded-[var(--radius-6)] border border-border bg-bg p-3"
                >
                  <div class="space-y-2">
                    <p class="text-ui font-medium text-text">{{ activeSystemPromptLabel }}</p>
                    <TextAreaField
                      v-model="activeSystemPrompt"
                      :rows="8"
                      class="font-mono text-ui"
                      @blur="savePromptsOnBlur"
                    />
                  </div>

                  <div class="space-y-2">
                    <p class="text-ui font-medium text-text">{{ activeUserPromptLabel }}</p>
                    <TextAreaField
                      v-model="activeUserPrompt"
                      :rows="6"
                      class="font-mono text-ui"
                      @blur="savePromptsOnBlur"
                    />
                  </div>

                  <p class="text-ui text-text-muted">
                    {{ t("settings.ai.promptNote") }}
                  </p>
                </div>

                <p
                  v-if="sectionFeedback.prompts"
                  class="text-ui"
                  :class="sectionFeedback.prompts.tone === 'success' ? 'text-success' : 'text-danger'"
                >
                  {{ sectionFeedback.prompts.message }}
                </p>

                <p
                  v-if="aiStore.settingsError && !sectionFeedback.prompts"
                  class="text-ui text-danger"
                >
                  {{ aiStore.settingsError }}
                </p>
              </template>
            </section>
          </template>

          <template v-else-if="activeSection === 'ai-skills'">
            <section class="space-y-4 rounded-[var(--radius-8)] border border-border bg-bg-subtle p-4">
              <div class="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p class="text-body font-medium text-text">{{ t("settings.ai.skillsTitle") }}</p>
                  <p class="text-ui text-text-muted">
                    {{ t("settings.ai.skillsDescription") }}
                  </p>
                </div>

                <div class="flex flex-wrap items-center gap-2">
                  <Button
                    variant="ghost"
                    size="sm"
                    :disabled="aiStore.capabilitiesPending"
                    @click="void refreshCapabilityCatalog()"
                  >
                    {{ t("settings.ai.reloadSkills") }}
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    @click="void importSkillManifest()"
                  >
                    {{ t("settings.ai.importSkill") }}
                  </Button>
                </div>
              </div>

              <p class="text-ui text-text-muted">
                {{ t("settings.ai.guardrailNote") }}
              </p>

              <section class="space-y-3 rounded-[var(--radius-6)] border border-border bg-bg p-3">
                <div>
                  <p class="text-ui font-medium text-text">{{ t("settings.ai.builtinsTitle") }}</p>
                  <p class="text-ui text-text-muted">
                    {{ t("settings.ai.builtinsDescription") }}
                  </p>
                </div>

                <div
                  v-if="builtinShapeLibraries.length"
                  class="flex flex-wrap gap-2"
                >
                  <span
                    v-for="pack in builtinShapeLibraries"
                    :key="pack.id"
                    class="rounded-full border border-border bg-bg-subtle px-2 py-1 text-ui text-text"
                  >
                    {{ pack.id }}
                  </span>
                </div>
                <p
                  v-else
                  class="text-ui text-text-muted"
                >
                  {{ t("settings.ai.noLibraries") }}
                </p>
              </section>

              <section class="space-y-3 rounded-[var(--radius-6)] border border-border bg-bg p-3">
                <div>
                  <p class="text-ui font-medium text-text">{{ t("settings.ai.builtinSkillsTitle") }}</p>
                  <p class="text-ui text-text-muted">
                    {{ t("settings.ai.builtinSkillsDescription") }}
                  </p>
                </div>

                <div
                  v-if="builtinAiSkills.length"
                  class="space-y-2"
                >
                  <div
                    v-for="skill in builtinAiSkills"
                    :key="skill.id"
                    class="flex flex-wrap items-center gap-3 rounded-[var(--radius-6)] border border-border bg-bg-subtle px-3 py-2"
                  >
                    <div class="min-w-0 flex-1">
                      <div class="flex flex-wrap items-center gap-2">
                        <p class="text-ui font-medium text-text">{{ skill.title }}</p>
                        <span class="rounded-full border border-border px-2 py-0.5 text-[11px] font-medium uppercase tracking-[0.08em] text-text-muted">
                          {{ skill.tool }}
                        </span>
                      </div>
                      <p class="truncate text-ui text-text-muted">
                        {{ skill.description }}
                      </p>
                    </div>

                    <span class="text-ui text-text-muted">
                      {{ t("settings.ai.readOnlySkill") }}
                    </span>
                  </div>
                </div>
                <p
                  v-else
                  class="text-ui text-text-muted"
                >
                  {{ t("settings.ai.noBuiltinSkills") }}
                </p>
              </section>

              <section class="space-y-3 rounded-[var(--radius-6)] border border-border bg-bg p-3">
                <div>
                  <p class="text-ui font-medium text-text">{{ t("settings.ai.localSkillsTitle") }}</p>
                  <p class="text-ui text-text-muted">
                    {{ t("settings.ai.localSkillsDescription") }}
                  </p>
                </div>

                <div
                  v-if="localAiSkills.length"
                  class="space-y-2"
                >
                  <div
                    v-for="skill in localAiSkills"
                    :key="skill.id"
                    class="flex flex-wrap items-center gap-3 rounded-[var(--radius-6)] border border-border bg-bg-subtle px-3 py-2"
                  >
                    <div class="min-w-0 flex-1">
                      <p class="text-ui font-medium text-text">{{ skill.title }}</p>
                      <p class="truncate text-ui text-text-muted">
                        {{ skill.description }}
                      </p>
                    </div>

                    <label class="flex items-center gap-2 text-ui text-text">
                      <input
                        :checked="skill.enabled"
                        type="checkbox"
                        class="h-4 w-4 rounded-[var(--radius-4)] border border-border accent-[var(--color-accent)]"
                        @change="toggleSkillEnabled(skill.id, ($event.target as HTMLInputElement).checked)"
                      >
                      {{ skill.enabled ? t("settings.ai.skillEnabled") : t("settings.ai.skillDisabled") }}
                    </label>

                    <Button
                      variant="ghost"
                      size="sm"
                      @click="void removeSkill(skill.id)"
                    >
                      {{ t("settings.ai.removeSkill") }}
                    </Button>
                  </div>
                </div>
                <p
                  v-else
                  class="text-ui text-text-muted"
                >
                  {{ t("settings.ai.noSkills") }}
                </p>
              </section>

              <p
                v-if="sectionFeedback.skills"
                class="text-ui"
                :class="sectionFeedback.skills.tone === 'success' ? 'text-success' : 'text-danger'"
              >
                {{ sectionFeedback.skills.message }}
              </p>
              <p
                v-if="aiStore.capabilitiesError && !sectionFeedback.skills"
                class="text-ui text-danger"
              >
                {{ aiStore.capabilitiesError }}
              </p>
            </section>
          </template>
        </section>
      </AppScrollArea>
    </div>
  </AppDialog>
</template>
