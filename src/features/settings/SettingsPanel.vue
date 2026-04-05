<script setup lang="ts">
import { computed, reactive, ref, watch } from "vue";
import { TabsContent, TabsList, TabsRoot, TabsTrigger } from "reka-ui";

import {
  parseMermaidConfigText,
  resolveOfficialTheme
} from "@/mermaid-config.js";
import { mindmapThemePresetIds, mindmapThemePresets } from "@/mindmap/theme-presets";
import { t } from "@/services/i18n";
import { useAiStore } from "@/stores/ai";
import { useAppStore } from "@/stores/app";
import { useDocumentStore } from "@/stores/document";
import { useEditorStore } from "@/stores/editor";
import { useUiStore } from "@/stores/ui";
import type { AiPromptFamily, AiPromptMode } from "@/types/workbench";
import AppDialog from "@/ui/components/AppDialog.vue";
import AppScrollArea from "@/ui/components/AppScrollArea.vue";
import Button from "@/ui/components/Button.vue";
import InputField from "@/ui/components/InputField.vue";
import SelectField from "@/ui/components/SelectField.vue";
import TextAreaField from "@/ui/components/TextAreaField.vue";

type SettingsTab = "general" | "ai";
type ThemeEditorMode = "official" | "custom";

const open = defineModel<boolean>({
  default: false
});

const appStore = useAppStore();
const editorStore = useEditorStore();
const aiStore = useAiStore();
const uiStore = useUiStore();
const documentStore = useDocumentStore();

const activeTab = ref<SettingsTab>("general");
const lastTab = ref<SettingsTab>("general");
const themeEditorMode = ref<ThemeEditorMode>("official");
const officialThemeValue = ref("default");
const customMermaidConfigText = ref("");

const promptEditorOpen = reactive<Record<AiPromptFamily, boolean>>({
  mermaid: false,
  drawio: false,
  mindmap: false
});

let openSequence = 0;

const aiTabVisible = computed(() => {
  return aiStore.settings.runtimeSupported || aiStore.draftSettings.runtimeSupported;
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
    clearAiFeedback();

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
    clearAiFeedback();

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

const promptFamilyDescription = computed(() => {
  if (aiStore.promptFamily === "drawio") {
    return t("settings.ai.promptDescription.drawio");
  }

  if (aiStore.promptFamily === "mindmap") {
    return t("settings.ai.promptDescription.mindmap");
  }

  return t("settings.ai.promptDescription.mermaid");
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

const promptEditorVisible = computed(() => {
  return promptEditorOpen[aiStore.promptFamily] || resolvePromptMode(aiStore.promptFamily) === "custom";
});

watch(activeTab, (nextTab) => {
  if (nextTab === "ai" && !aiTabVisible.value) {
    activeTab.value = "general";
    return;
  }

  lastTab.value = nextTab;
});

watch(
  () => open.value,
  (nextOpen) => {
    if (nextOpen) {
      void initializePanelState();
    }
  }
);

watch(aiTabVisible, (visible) => {
  if (!visible && activeTab.value === "ai") {
    activeTab.value = "general";
  }
});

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

  return aiStore.promptFamily;
}

function resolvePreferredTab(): SettingsTab {
  const prefersAi =
    aiTabVisible.value &&
    (documentStore.snapshot.kind === "drawio-file" || documentStore.snapshot.kind === "mindmap-file");

  if (prefersAi) {
    return "ai";
  }

  return lastTab.value === "ai" && aiTabVisible.value ? "ai" : "general";
}

async function initializePanelState() {
  const sequence = ++openSequence;

  themeEditorMode.value = appStore.themeMode;
  officialThemeValue.value = resolveOfficialTheme(appStore.mermaidConfig.theme ?? "default");
  customMermaidConfigText.value = appStore.mermaidConfigText;

  try {
    await aiStore.loadSettings();
  } catch {
    // Keep the current panel usable even if AI settings fail to load.
  }

  if (sequence !== openSequence || !open.value) {
    return;
  }

  syncPromptEditorState();
  aiStore.setPromptFamily(resolvePreferredPromptFamily());
  activeTab.value = resolvePreferredTab();
}

function handleTabChange(value: string) {
  if (value === "general") {
    activeTab.value = "general";
    return;
  }

  if (value === "ai" && aiTabVisible.value) {
    activeTab.value = "ai";
  }
}

function clearAiFeedback() {
  aiStore.testMessage = "";
  aiStore.settingsError = "";
}

function setThemeEditorMode(mode: ThemeEditorMode) {
  themeEditorMode.value = mode;

  if (mode === "official") {
    void appStore.applyOfficialTheme(officialThemeValue.value);
  }
}

function updateOfficialTheme(value: string) {
  officialThemeValue.value = value;
  themeEditorMode.value = "official";
  void appStore.applyOfficialTheme(value);
}

async function saveCustomConfig() {
  try {
    parseMermaidConfigText(customMermaidConfigText.value);
    await appStore.applyCustomMermaidConfig(customMermaidConfigText.value);
    themeEditorMode.value = "custom";
    customMermaidConfigText.value = appStore.mermaidConfigText;
  } catch (error) {
    appStore.setStatus({
      tone: "error",
      label: t("status.settingsErrorBadge"),
      message: error instanceof Error ? error.message : String(error)
    });
  }
}

async function resetCustomConfig() {
  await appStore.resetMermaidConfig();
  themeEditorMode.value = "official";
  officialThemeValue.value = resolveOfficialTheme(appStore.mermaidConfig.theme ?? "default");
  customMermaidConfigText.value = appStore.mermaidConfigText;
}

function updateClipboardFormat(value: string) {
  if (value === "png" || value === "jpeg") {
    appStore.setClipboardFormat(value);
  }
}

function syncPromptEditorState() {
  promptEditorOpen.mermaid = aiStore.mermaidPromptMode === "custom";
  promptEditorOpen.drawio = aiStore.drawioPromptMode === "custom";
  promptEditorOpen.mindmap = aiStore.mindmapPromptMode === "custom";
}

async function reloadAiSettings() {
  await aiStore.loadSettings();
  syncPromptEditorState();
}

function setPromptFamily(family: AiPromptFamily) {
  aiStore.setPromptFamily(family);
}

function setPromptMode(family: AiPromptFamily, mode: AiPromptMode) {
  aiStore.setPromptFamily(family);
  clearAiFeedback();

  if (mode === "default") {
    aiStore.setPromptMode(family, "default");
    promptEditorOpen[family] = false;
    return;
  }

  promptEditorOpen[family] = true;
}

function toggleClearToken() {
  aiStore.draftSettings.clearToken = !aiStore.draftSettings.clearToken;

  if (aiStore.draftSettings.clearToken) {
    aiStore.draftSettings.token = "";
  }

  clearAiFeedback();
}
</script>

<template>
  <AppDialog
    v-model="open"
    :kicker="t('settings.label')"
    :title="t('settings.title')"
    :show-close="true"
    :close-label="t('settings.closeAria')"
    width-class="w-[min(760px,calc(100vw-2rem))]"
    content-class="h-[min(840px,calc(100vh-2rem))]"
  >
    <TabsRoot
      class="flex h-full min-h-0 flex-col"
      :model-value="activeTab"
      @update:model-value="handleTabChange"
    >
      <div class="border-b border-border px-5 py-3">
        <TabsList class="inline-flex items-center gap-1 rounded-[var(--radius-8)] bg-bg-muted p-1">
          <TabsTrigger
            value="general"
            class="rounded-[var(--radius-6)] px-3 py-1.5 text-ui text-text-muted outline-none transition-[background-color,color] duration-120 ease-[var(--ease-soft)] data-[state=active]:bg-bg data-[state=active]:text-text"
          >
            {{ t("settings.tabs.general") }}
          </TabsTrigger>
          <TabsTrigger
            v-if="aiTabVisible"
            value="ai"
            class="rounded-[var(--radius-6)] px-3 py-1.5 text-ui text-text-muted outline-none transition-[background-color,color] duration-120 ease-[var(--ease-soft)] data-[state=active]:bg-bg data-[state=active]:text-text"
          >
            {{ t("settings.tabs.ai") }}
          </TabsTrigger>
        </TabsList>
      </div>

      <AppScrollArea
        root-class="min-h-0 flex-1"
        viewport-class="px-5 py-5"
      >
        <TabsContent
          value="general"
          class="space-y-5 outline-none"
        >
          <section class="space-y-4 rounded-[var(--radius-8)] border border-border bg-bg-subtle p-4">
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

          <section class="space-y-4 rounded-[var(--radius-8)] border border-border bg-bg-subtle p-4">
            <div>
              <p class="text-body font-medium text-text">{{ t("settings.theme.title") }}</p>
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
                @click="setThemeEditorMode('custom')"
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

              <div class="flex items-center justify-end gap-2">
                <Button
                  variant="ghost"
                  size="md"
                  @click="resetCustomConfig"
                >
                  {{ t("settings.cancel") }}
                </Button>
                <Button
                  variant="primary"
                  size="md"
                  @click="saveCustomConfig"
                >
                  {{ t("settings.save") }}
                </Button>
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

            <p class="text-ui text-text-muted">
              {{
                isMindmapDocumentActive
                  ? t("settings.mindmapTheme.activeDocument")
                  : t("settings.mindmapTheme.newDocuments")
              }}
            </p>
          </section>

          <div class="grid gap-5 lg:grid-cols-2">
            <section class="space-y-4 rounded-[var(--radius-8)] border border-border bg-bg-subtle p-4">
              <div>
                <p class="text-body font-medium text-text">{{ t("settings.editorFontSize.title") }}</p>
                <p class="text-ui text-text-muted">
                  {{ t("settings.editorFontSize.description") }}
                </p>
              </div>

              <SelectField
                v-model="editorFontSize"
                :options="[
                  { label: '12 px', value: '12' },
                  { label: '14 px', value: '14' },
                  { label: '16 px', value: '16' },
                  { label: '18 px', value: '18' }
                ]"
              />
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
          </div>
        </TabsContent>

        <TabsContent
          v-if="aiTabVisible"
          value="ai"
          class="space-y-5 outline-none"
        >
          <section class="space-y-4 rounded-[var(--radius-8)] border border-border bg-bg-subtle p-4">
            <div>
              <p class="text-body font-medium text-text">{{ t("settings.ai.connectionTitle") }}</p>
              <p class="text-ui text-text-muted">
                {{ t("settings.ai.connectionDescription") }}
              </p>
            </div>

            <label class="flex items-center gap-2 text-body text-text">
              <input
                v-model="aiStore.draftSettings.enabled"
                type="checkbox"
                class="h-4 w-4 rounded-[var(--radius-4)] border border-border accent-[var(--color-accent)]"
                @change="clearAiFeedback"
              />
              {{ t("settings.ai.enabled") }}
            </label>

            <div
              v-if="aiStore.draftSettings.enabled"
              class="space-y-3"
            >
              <div class="space-y-2">
                <p class="text-ui font-medium text-text">{{ t("settings.ai.baseUrl") }}</p>
                <InputField
                  v-model="aiStore.draftSettings.baseUrl"
                  placeholder="https://api.openai.com/v1"
                  @update:model-value="clearAiFeedback"
                />
              </div>

              <div class="space-y-2">
                <p class="text-ui font-medium text-text">{{ t("settings.ai.model") }}</p>
                <InputField
                  v-model="aiStore.draftSettings.model"
                  placeholder="gpt-4.1-mini"
                  @update:model-value="clearAiFeedback"
                />
              </div>

              <div class="space-y-2">
                <div class="flex items-center justify-between gap-3">
                  <p class="text-ui font-medium text-text">{{ t("settings.ai.token") }}</p>
                  <Button
                    variant="ghost"
                    size="sm"
                    :disabled="
                      !aiStore.draftSettings.tokenConfigured &&
                      !aiStore.draftSettings.token.trim() &&
                      !aiStore.draftSettings.clearToken
                    "
                    @click="toggleClearToken"
                  >
                    {{ aiStore.draftSettings.clearToken ? t("settings.ai.clearTokenUndo") : t("settings.ai.clearToken") }}
                  </Button>
                </div>

                <InputField
                  v-model="aiStore.draftSettings.token"
                  type="password"
                  placeholder="sk-..."
                  @update:model-value="clearAiFeedback"
                />

                <p class="text-ui text-text-muted">
                  {{
                    aiStore.draftSettings.clearToken
                      ? t("settings.ai.tokenWillClear")
                      : aiStore.draftSettings.token.trim()
                        ? t("settings.ai.tokenWillReplace")
                        : aiStore.settings.tokenConfigured
                          ? t("settings.ai.tokenSaved")
                          : t("settings.ai.tokenMissing")
                  }}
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

              <p
                v-if="aiStore.testMessage"
                class="text-ui text-success"
              >
                {{ aiStore.testMessage }}
              </p>
              <p
                v-if="aiStore.settingsError"
                class="text-ui text-danger"
              >
                {{ aiStore.settingsError }}
              </p>
            </div>
          </section>

          <section
            v-if="aiStore.draftSettings.enabled"
            class="space-y-4 rounded-[var(--radius-8)] border border-border bg-bg-subtle p-4"
          >
            <div>
              <p class="text-body font-medium text-text">{{ t("settings.ai.promptsTitle") }}</p>
              <p class="text-ui text-text-muted">
                {{ promptFamilyDescription }}
              </p>
            </div>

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

            <div class="flex flex-wrap items-center gap-2">
              <Button
                :variant="isPromptModeActive(aiStore.promptFamily, 'default') ? 'secondary' : 'subtle'"
                size="sm"
                @click="setPromptMode(aiStore.promptFamily, 'default')"
              >
                {{ t("settings.ai.promptPresetDefault") }}
              </Button>
              <Button
                :variant="isPromptModeActive(aiStore.promptFamily, 'custom') ? 'secondary' : 'subtle'"
                size="sm"
                @click="setPromptMode(aiStore.promptFamily, 'custom')"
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
                  @update:model-value="clearAiFeedback"
                />
              </div>

              <div class="space-y-2">
                <p class="text-ui font-medium text-text">{{ activeUserPromptLabel }}</p>
                <TextAreaField
                  v-model="activeUserPrompt"
                  :rows="6"
                  class="font-mono text-ui"
                  @update:model-value="clearAiFeedback"
                />
              </div>

              <p class="text-ui text-text-muted">
                {{ t("settings.ai.promptNote") }}
              </p>
            </div>
          </section>

          <div class="flex items-center justify-end gap-2">
            <Button
              variant="ghost"
              size="md"
              @click="reloadAiSettings"
            >
              {{ t("settings.reload") }}
            </Button>
            <Button
              variant="primary"
              size="md"
              :disabled="aiStore.savePending"
              @click="aiStore.saveSettings()"
            >
              {{ t("settings.save") }}
            </Button>
          </div>
        </TabsContent>
      </AppScrollArea>
    </TabsRoot>
  </AppDialog>
</template>
