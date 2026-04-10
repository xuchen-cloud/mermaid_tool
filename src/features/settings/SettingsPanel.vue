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
  SettingsSectionId,
  SkillPackageKind,
  SkillPackageDescriptor
} from "@/types/workbench";
import AppDialog from "@/ui/components/AppDialog.vue";
import AppScrollArea from "@/ui/components/AppScrollArea.vue";
import Button from "@/ui/components/Button.vue";
import InputField from "@/ui/components/InputField.vue";
import SelectField from "@/ui/components/SelectField.vue";
import TextAreaField from "@/ui/components/TextAreaField.vue";

type ThemeEditorMode = "official" | "custom";
type InlineFeedbackTone = "success" | "error";
type NewSkillDraft = {
  name: string;
  id: string;
  description: string;
  kind: SkillPackageKind;
  keywords: string;
  workflow: string;
  generateGuidance: string;
  repairGuidance: string;
  rules: string;
  examples: string;
  libraries: string[];
};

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
const newSkillFormOpen = ref(false);
const newSkillPending = ref(false);
const newSkillDraft = reactive<NewSkillDraft>(createEmptySkillDraft());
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

const selectedSource = computed(() => {
  return aiStore.draftSettings.sources.find((source) => source.id === aiStore.draftSettings.selectedSourceId) ??
    aiStore.draftSettings.sources[0] ??
    null;
});

const sourceOptions = computed(() => {
  return aiStore.draftSettings.sources.map((source, index) => {
    const detail = source.model || source.baseUrl || t("settings.ai.sourceUntitled");
    const activeSuffix = source.id === aiStore.draftSettings.activeSourceId
      ? ` · ${t("settings.ai.sourceActive")}`
      : "";

    return {
      value: source.id,
      label: `${source.name || `${t("settings.ai.source")} ${index + 1}`} · ${detail}${activeSuffix}`
    };
  });
});

const selectedSourceName = computed({
  get: () => selectedSource.value?.name ?? "",
  set: (value: string) => {
    aiStore.updateSelectedSourceName(value);
    clearFeedback("connection");
  }
});

const selectedSourceBaseUrl = computed({
  get: () => aiStore.draftSettings.baseUrl,
  set: (value: string) => {
    aiStore.updateSelectedSourceConnection({ baseUrl: value });
    clearFeedback("connection");
  }
});

const selectedSourceModel = computed({
  get: () => aiStore.draftSettings.model,
  set: (value: string) => {
    aiStore.updateSelectedSourceConnection({ model: value });
    clearFeedback("connection");
  }
});

const selectedSourceRuntimeProfile = computed({
  get: () => aiStore.draftSettings.runtimeProfile,
  set: (value: AiProviderRuntimeProfile) => {
    aiStore.updateSelectedSourceConnection({ runtimeProfile: value });
    clearFeedback("connection");
  }
});

const editingActiveSource = computed(() => {
  return aiStore.draftSettings.selectedSourceId === aiStore.draftSettings.activeSourceId;
});

const canRemoveSource = computed(() => {
  return aiStore.draftSettings.sources.length > 1;
});

const canReplaceToken = computed(() => {
  return Boolean(aiRuntimeAvailable.value && aiStore.draftSettings.token.trim());
});

const canClearToken = computed(() => {
  return Boolean(aiRuntimeAvailable.value && aiStore.draftSettings.tokenConfigured);
});
const builtinShapeLibraries = computed(() =>
  aiStore.shapeLibraryPacks.filter((pack) => pack.tool === "drawio")
);
const drawioSkillCatalog = computed(() =>
  aiStore.skillPackages.filter((skill) => skill.tool === "drawio")
);
const workspaceTrustStatus = computed(() => aiStore.workspaceCapabilityTrustStatus);
const runtimeDiagnostics = computed(() => aiStore.draftSettings.runtimeDiagnostics ?? null);
const skillKindOptions = computed(() => {
  const values: SkillPackageKind[] = ["domain", "layout", "notation"];
  return values.map((value) => ({
    value,
    label: t(`settings.ai.skillKind.${value}`)
  }));
});

const showMaskedToken = computed(() => {
  return tokenInputValue.value === TOKEN_MASK && aiStore.hasSavedTokenMask;
});

const tokenHint = computed(() => {
  if (aiStore.draftSettings.token.trim()) {
    return t("settings.ai.tokenWillReplace");
  }

  if (aiStore.draftSettings.tokenConfigured) {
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
    void refreshCapabilityCatalog();
  }
});

watch(
  builtinShapeLibraries,
  () => {
    ensureDefaultNewSkillLibraries();
  },
  { deep: true }
);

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

function createEmptySkillDraft(): NewSkillDraft {
  return {
    name: "",
    id: "",
    description: "",
    kind: "domain",
    keywords: "",
    workflow: "",
    generateGuidance: "",
    repairGuidance: "",
    rules: "",
    examples: "",
    libraries: []
  };
}

function resetNewSkillDraft() {
  Object.assign(newSkillDraft, createEmptySkillDraft());
  ensureDefaultNewSkillLibraries();
}

function ensureDefaultNewSkillLibraries() {
  if (newSkillDraft.libraries.length) {
    return;
  }

  const defaultLibrary =
    builtinShapeLibraries.value.find((pack) => pack.id === "flowchart") ?? builtinShapeLibraries.value[0];
  if (defaultLibrary) {
    newSkillDraft.libraries = [defaultLibrary.id];
  }
}

async function initializePanelState() {
  const sequence = ++openSequence;

  themeEditorMode.value = appStore.themeMode;
  officialThemeValue.value = resolveOfficialTheme(appStore.mermaidConfig.theme ?? "default");
  customMermaidConfigText.value = appStore.mermaidConfigText;
  customConfigError.value = "";
  newSkillFormOpen.value = false;
  newSkillPending.value = false;
  resetNewSkillDraft();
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
    ensureDefaultNewSkillLibraries();
  } catch (error) {
    setFeedback("skills", "error", error instanceof Error ? error.message : String(error));
  }
}

async function installSkillPackageFromPicker() {
  clearFeedback("skills");

  try {
    const api = getDesktopApi(["openTextFile"]);
    const result = await api.openTextFile({
      filters: [{ name: "Skill package entry", extensions: ["md", "zip"] }]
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

function openNewSkillForm() {
  clearFeedback("skills");
  ensureDefaultNewSkillLibraries();
  newSkillFormOpen.value = true;
}

function closeNewSkillForm() {
  newSkillFormOpen.value = false;
  resetNewSkillDraft();
}

function normalizeCommaSeparatedText(value: string) {
  return value
    .split(/[\n,]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function normalizeLineSeparatedText(value: string) {
  return value
    .split("\n")
    .map((item) => item.trim())
    .filter(Boolean);
}

function slugifySkillId(value: string) {
  return value
    .normalize("NFKD")
    .replace(/[^\x00-\x7F]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^[-_]+|[-_]+$/g, "");
}

function resolveDraftSkillId() {
  return slugifySkillId(newSkillDraft.id.trim() || newSkillDraft.name.trim());
}

function toggleNewSkillLibrary(libraryId: string) {
  if (newSkillDraft.libraries.includes(libraryId)) {
    newSkillDraft.libraries = newSkillDraft.libraries.filter((value) => value !== libraryId);
    return;
  }

  newSkillDraft.libraries = [...newSkillDraft.libraries, libraryId];
}

async function createSkillFromDraft() {
  clearFeedback("skills");

  const packageId = resolveDraftSkillId();
  if (!packageId) {
    setFeedback("skills", "error", t("settings.ai.createSkillIdRequired"));
    return;
  }
  if (!newSkillDraft.name.trim()) {
    setFeedback("skills", "error", t("settings.ai.createSkillNameRequired"));
    return;
  }
  if (!newSkillDraft.description.trim()) {
    setFeedback("skills", "error", t("settings.ai.createSkillDescriptionRequired"));
    return;
  }
  if (!newSkillDraft.workflow.trim()) {
    setFeedback("skills", "error", t("settings.ai.createSkillWorkflowRequired"));
    return;
  }
  if (!normalizeCommaSeparatedText(newSkillDraft.keywords).length) {
    setFeedback("skills", "error", t("settings.ai.createSkillKeywordsRequired"));
    return;
  }
  if (!newSkillDraft.libraries.length) {
    setFeedback("skills", "error", t("settings.ai.createSkillLibrariesRequired"));
    return;
  }

  newSkillPending.value = true;

  try {
    await aiStore.createCapabilitySkill({
      id: packageId,
      name: newSkillDraft.name.trim(),
      description: newSkillDraft.description.trim(),
      tool: "drawio",
      kind: newSkillDraft.kind,
      keywords: normalizeCommaSeparatedText(newSkillDraft.keywords),
      mode: ["new", "modify"],
      inputSources: ["text"],
      priority: 80,
      libraries: [...newSkillDraft.libraries],
      generateGuidance: normalizeLineSeparatedText(newSkillDraft.generateGuidance),
      repairGuidance: normalizeLineSeparatedText(newSkillDraft.repairGuidance),
      rules: normalizeLineSeparatedText(newSkillDraft.rules),
      examples: normalizeLineSeparatedText(newSkillDraft.examples),
      workflow: newSkillDraft.workflow.trim()
    });
    setFeedback("skills", "success", t("settings.ai.skillCreated"));
    closeNewSkillForm();
  } catch (error) {
    setFeedback("skills", "error", error instanceof Error ? error.message : String(error));
  } finally {
    newSkillPending.value = false;
  }
}

function handleNewSkillKindChange(value: string) {
  if (value === "domain" || value === "layout" || value === "notation") {
    newSkillDraft.kind = value;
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

async function trustCurrentWorkspace() {
  clearFeedback("skills");

  try {
    await aiStore.setWorkspaceCapabilityTrust(true);
    setFeedback("skills", "success", t("settings.ai.workspaceTrusted"));
  } catch (error) {
    setFeedback("skills", "error", error instanceof Error ? error.message : String(error));
  }
}

async function revokeCurrentWorkspaceTrust() {
  clearFeedback("skills");

  try {
    await aiStore.setWorkspaceCapabilityTrust(false);
    setFeedback("skills", "success", t("settings.ai.workspaceTrustRevoked"));
  } catch (error) {
    setFeedback("skills", "error", error instanceof Error ? error.message : String(error));
  }
}

function resolveSkillSourceLabel(skill: SkillPackageDescriptor) {
  return t(`settings.ai.skillSource.${skill.source}`);
}

function resolveSkillMetaText(skill: SkillPackageDescriptor) {
  if (skill.loadError) {
    return skill.loadError;
  }

  if (skill.trustRequired) {
    return t("settings.ai.workspaceTrustRequired");
  }

  if (skill.shadowedBy) {
    return t("settings.ai.skillShadowed");
  }

  return skill.description;
}

function resolveSkillDetailText(skill: SkillPackageDescriptor) {
  const parts = [`v${skill.version}`];

  if (skill.kind) {
    parts.push(t(`settings.ai.skillKind.${skill.kind}`));
  }

  if (skill.source === "project" && skill.workspaceRoot) {
    parts.push(`${skill.workspaceRoot}/.flowdesk/skills/${skill.tool}/${skill.id}`);
  }

  return parts.join(" · ");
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

function resolveSavedSelectedSource() {
  return aiStore.settings.sources.find((source) => source.id === aiStore.draftSettings.selectedSourceId) ?? null;
}

function hasConnectionDraftChanges() {
  const savedSelectedSource = resolveSavedSelectedSource();
  const draftSelectedSource = selectedSource.value;

  if (!draftSelectedSource) {
    return false;
  }

  if (aiStore.draftSettings.enabled !== aiStore.settings.enabled) {
    return true;
  }

  if (aiStore.draftSettings.activeSourceId !== aiStore.settings.activeSourceId) {
    return true;
  }

  if (!savedSelectedSource) {
    return true;
  }

  return savedSelectedSource.name !== draftSelectedSource.name ||
    savedSelectedSource.baseUrl !== draftSelectedSource.baseUrl ||
    savedSelectedSource.model !== draftSelectedSource.model ||
    savedSelectedSource.runtimeProfile !== draftSelectedSource.runtimeProfile;
}

async function persistConnectionFeedback() {
  clearFeedback("connection");

  try {
    const saved = await aiStore.saveConnectionSettings();
    if (!saved) {
      return false;
    }
    setFeedback("connection", "success", t("settings.status.connectionSaved"));
    syncTokenInputValue();
    return true;
  } catch {
    setFeedback("connection", "error", aiStore.settingsError || t("status.settingsErrorBadge"));
    return false;
  }
}

async function saveConnectionOnBlur() {
  if (!aiRuntimeAvailable.value) {
    return;
  }

  if (!hasConnectionDraftChanges()) {
    return;
  }

  await persistConnectionFeedback();
}

async function handleAiEnabledChange() {
  await persistConnectionFeedback();
}

async function handleSelectSource(value: string) {
  aiStore.selectDraftSource(value);
  clearFeedback("connection");
  syncTokenInputValue();
}

async function handleRuntimeProfileChange(value: string) {
  selectedSourceRuntimeProfile.value = value as AiProviderRuntimeProfile;
  await saveConnectionOnBlur();
}

async function handleAddSource() {
  aiStore.addDraftSource();
  syncTokenInputValue();
  await persistConnectionFeedback();
}

async function handleRemoveSource() {
  aiStore.removeSelectedDraftSource();
  syncTokenInputValue();
  await persistConnectionFeedback();
}

async function handleUseSelectedSource() {
  aiStore.setDraftActiveSource(aiStore.draftSettings.selectedSourceId);
  await persistConnectionFeedback();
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
  if (!aiStore.draftSettings.token.trim() && aiStore.draftSettings.tokenConfigured) {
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
                  <div class="space-y-3 rounded-[var(--radius-6)] border border-border bg-bg p-3">
                    <div class="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p class="text-ui font-medium text-text">{{ t("settings.ai.sourcesTitle") }}</p>
                        <p class="text-ui text-text-muted">
                          {{ t("settings.ai.sourcesDescription") }}
                        </p>
                      </div>

                      <div class="flex flex-wrap items-center gap-2">
                        <Button
                          variant="ghost"
                          size="sm"
                          :disabled="!canRemoveSource || aiStore.savePending"
                          @click="handleRemoveSource"
                        >
                          {{ t("settings.ai.removeSource") }}
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          :disabled="aiStore.savePending"
                          @click="handleAddSource"
                        >
                          {{ t("settings.ai.addSource") }}
                        </Button>
                      </div>
                    </div>

                    <div class="space-y-2">
                      <p class="text-ui font-medium text-text">{{ t("settings.ai.source") }}</p>
                      <SelectField
                        :model-value="aiStore.draftSettings.selectedSourceId"
                        :options="sourceOptions"
                        @update:model-value="handleSelectSource"
                      />
                    </div>

                    <div class="space-y-2">
                      <p class="text-ui font-medium text-text">{{ t("settings.ai.sourceName") }}</p>
                      <InputField
                        v-model="selectedSourceName"
                        :placeholder="t('settings.ai.sourceUntitled')"
                        @blur="saveConnectionOnBlur"
                      />
                    </div>

                    <div class="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-6)] border border-border bg-bg-subtle px-3 py-2">
                      <span class="text-ui text-text-muted">
                        {{
                          editingActiveSource
                            ? t("settings.ai.sourceActive")
                            : t("settings.ai.sourceInactive")
                        }}
                      </span>
                      <Button
                        v-if="!editingActiveSource"
                        variant="ghost"
                        size="sm"
                        :disabled="aiStore.savePending"
                        @click="handleUseSelectedSource"
                      >
                        {{ t("settings.ai.useSource") }}
                      </Button>
                    </div>
                  </div>

                  <div class="space-y-2">
                    <p class="text-ui font-medium text-text">{{ t("settings.ai.baseUrl") }}</p>
                    <InputField
                      v-model="selectedSourceBaseUrl"
                      placeholder="https://api.openai.com/v1"
                      @blur="saveConnectionOnBlur"
                    />
                  </div>

                  <div class="space-y-2">
                    <p class="text-ui font-medium text-text">{{ t("settings.ai.model") }}</p>
                    <InputField
                      v-model="selectedSourceModel"
                      placeholder="gpt-4.1-mini"
                      @blur="saveConnectionOnBlur"
                    />
                  </div>

                  <div class="space-y-2">
                    <p class="text-ui font-medium text-text">{{ t("settings.ai.runtimeProfile") }}</p>
                    <SelectField
                      :model-value="selectedSourceRuntimeProfile"
                      :options="aiRuntimeProfileOptions"
                      @update:model-value="handleRuntimeProfileChange"
                    />
                    <p class="text-ui text-text-muted">
                      {{ t("settings.ai.runtimeProfileDescription") }}
                    </p>
                    <div class="rounded-[var(--radius-6)] border border-border bg-bg p-3 text-ui text-text-muted">
                      <p>{{ t("settings.ai.runtimeTruthfulNote") }}</p>
                      <p
                        v-if="runtimeDiagnostics"
                        class="mt-2"
                      >
                        requested: {{ runtimeDiagnostics.requestedRuntimeProfile }} · effective: {{ runtimeDiagnostics.effectiveRuntimeProfile }} · adapter: {{ runtimeDiagnostics.providerAdapter }}
                      </p>
                      <p
                        v-if="runtimeDiagnostics?.runtimeFallbackReason"
                        class="mt-1 text-danger"
                      >
                        {{ runtimeDiagnostics.runtimeFallbackReason }}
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
                      {{ aiStore.draftSettings.tokenConfigured ? t("settings.ai.tokenSaved") : t("settings.ai.tokenMissing") }}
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
                    :disabled="newSkillPending"
                    @click="openNewSkillForm"
                  >
                    {{ t("settings.ai.createSkill") }}
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    @click="void installSkillPackageFromPicker()"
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
                <div class="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p class="text-ui font-medium text-text">{{ t("settings.ai.createSkillTitle") }}</p>
                    <p class="text-ui text-text-muted">
                      {{ t("settings.ai.createSkillDescription") }}
                    </p>
                  </div>

                  <Button
                    v-if="newSkillFormOpen"
                    variant="ghost"
                    size="sm"
                    :disabled="newSkillPending"
                    @click="closeNewSkillForm"
                  >
                    {{ t("settings.cancel") }}
                  </Button>
                </div>

                <p class="text-ui text-text-muted">
                  {{ t("settings.ai.projectSkillHint") }}
                </p>

                <div
                  v-if="newSkillFormOpen"
                  class="space-y-3 rounded-[var(--radius-6)] border border-border bg-bg-subtle p-3"
                >
                  <div class="grid gap-3 md:grid-cols-2">
                    <div class="space-y-2">
                      <p class="text-ui font-medium text-text">{{ t("settings.ai.createSkillName") }}</p>
                      <InputField
                        v-model="newSkillDraft.name"
                        :disabled="newSkillPending"
                        :placeholder="t('settings.ai.createSkillNamePlaceholder')"
                      />
                    </div>

                    <div class="space-y-2">
                      <p class="text-ui font-medium text-text">{{ t("settings.ai.createSkillId") }}</p>
                      <InputField
                        v-model="newSkillDraft.id"
                        :disabled="newSkillPending"
                        :placeholder="t('settings.ai.createSkillIdPlaceholder')"
                      />
                      <p class="text-ui text-text-muted">
                        {{ t("settings.ai.createSkillIdHint") }}
                      </p>
                    </div>
                  </div>

                  <div class="grid gap-3 md:grid-cols-[minmax(0,1fr)_220px]">
                    <div class="space-y-2">
                      <p class="text-ui font-medium text-text">{{ t("settings.ai.createSkillDescriptionLabel") }}</p>
                      <TextAreaField
                        v-model="newSkillDraft.description"
                        :rows="3"
                        :disabled="newSkillPending"
                        :placeholder="t('settings.ai.createSkillDescriptionPlaceholder')"
                      />
                    </div>

                    <div class="space-y-2">
                      <p class="text-ui font-medium text-text">{{ t("settings.ai.createSkillKind") }}</p>
                      <SelectField
                        :model-value="newSkillDraft.kind"
                        :options="skillKindOptions"
                        @update:model-value="handleNewSkillKindChange"
                      />
                    </div>
                  </div>

                  <div class="space-y-2">
                    <p class="text-ui font-medium text-text">{{ t("settings.ai.createSkillKeywords") }}</p>
                    <TextAreaField
                      v-model="newSkillDraft.keywords"
                      :rows="2"
                      :disabled="newSkillPending"
                      :placeholder="t('settings.ai.createSkillKeywordsPlaceholder')"
                    />
                  </div>

                  <div class="space-y-2">
                    <p class="text-ui font-medium text-text">{{ t("settings.ai.createSkillLibraries") }}</p>
                    <div class="flex flex-wrap gap-2">
                      <button
                        v-for="pack in builtinShapeLibraries"
                        :key="pack.id"
                        type="button"
                        class="rounded-full border px-2 py-1 text-ui transition-colors"
                        :class="newSkillDraft.libraries.includes(pack.id)
                          ? 'border-accent bg-accent-subtle text-text'
                          : 'border-border bg-bg text-text-muted hover:bg-bg-hover'"
                        :disabled="newSkillPending"
                        @click="toggleNewSkillLibrary(pack.id)"
                      >
                        {{ pack.id }}
                      </button>
                    </div>
                  </div>

                  <div class="space-y-2">
                    <p class="text-ui font-medium text-text">{{ t("settings.ai.createSkillWorkflow") }}</p>
                    <TextAreaField
                      v-model="newSkillDraft.workflow"
                      :rows="6"
                      :disabled="newSkillPending"
                      :placeholder="t('settings.ai.createSkillWorkflowPlaceholder')"
                    />
                  </div>

                  <div class="grid gap-3 md:grid-cols-2">
                    <div class="space-y-2">
                      <p class="text-ui font-medium text-text">{{ t("settings.ai.createSkillGenerateGuidance") }}</p>
                      <TextAreaField
                        v-model="newSkillDraft.generateGuidance"
                        :rows="4"
                        :disabled="newSkillPending"
                        :placeholder="t('settings.ai.createSkillListPlaceholder')"
                      />
                    </div>

                    <div class="space-y-2">
                      <p class="text-ui font-medium text-text">{{ t("settings.ai.createSkillRepairGuidance") }}</p>
                      <TextAreaField
                        v-model="newSkillDraft.repairGuidance"
                        :rows="4"
                        :disabled="newSkillPending"
                        :placeholder="t('settings.ai.createSkillListPlaceholder')"
                      />
                    </div>
                  </div>

                  <div class="grid gap-3 md:grid-cols-2">
                    <div class="space-y-2">
                      <p class="text-ui font-medium text-text">{{ t("settings.ai.createSkillRules") }}</p>
                      <TextAreaField
                        v-model="newSkillDraft.rules"
                        :rows="3"
                        :disabled="newSkillPending"
                        :placeholder="t('settings.ai.createSkillListPlaceholder')"
                      />
                    </div>

                    <div class="space-y-2">
                      <p class="text-ui font-medium text-text">{{ t("settings.ai.createSkillExamples") }}</p>
                      <TextAreaField
                        v-model="newSkillDraft.examples"
                        :rows="3"
                        :disabled="newSkillPending"
                        :placeholder="t('settings.ai.createSkillListPlaceholder')"
                      />
                    </div>
                  </div>

                  <div class="flex flex-wrap justify-end gap-2">
                    <Button
                      variant="ghost"
                      size="sm"
                      :disabled="newSkillPending"
                      @click="closeNewSkillForm"
                    >
                      {{ t("settings.cancel") }}
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      :disabled="newSkillPending"
                      @click="void createSkillFromDraft()"
                    >
                      {{ newSkillPending ? t("settings.ai.createSkillRunning") : t("settings.ai.createSkillSubmit") }}
                    </Button>
                  </div>
                </div>
              </section>

              <section class="space-y-3 rounded-[var(--radius-6)] border border-border bg-bg p-3">
                <div>
                  <p class="text-ui font-medium text-text">{{ t("settings.ai.localSkillsTitle") }}</p>
                  <p class="text-ui text-text-muted">
                    {{ t("settings.ai.localSkillsDescription") }}
                  </p>
                </div>

                <div
                  v-if="workspaceTrustStatus?.flowdeskDiscovered"
                  class="rounded-[var(--radius-6)] border border-border bg-bg-subtle p-3"
                >
                  <p class="text-ui font-medium text-text">
                    {{ workspaceTrustStatus.trusted ? t("settings.ai.workspaceTrustedTitle") : t("settings.ai.workspaceTrustTitle") }}
                  </p>
                  <p class="mt-1 text-ui text-text-muted">
                    {{ workspaceTrustStatus.workspaceRoot }}
                  </p>
                  <p class="mt-1 text-ui text-text-muted">
                    {{ workspaceTrustStatus.hasWorkspaceRules ? t("settings.ai.workspaceRulesDetected") : t("settings.ai.workspaceSkillsDetected") }}
                    · {{ workspaceTrustStatus.projectSkillCount }} skills
                  </p>
                  <div class="mt-3 flex flex-wrap gap-2">
                    <Button
                      v-if="!workspaceTrustStatus.trusted"
                      variant="secondary"
                      size="sm"
                      :disabled="aiStore.workspaceCapabilityTrustPending"
                      @click="void trustCurrentWorkspace()"
                    >
                      {{ t("settings.ai.trustWorkspace") }}
                    </Button>
                    <Button
                      v-else
                      variant="ghost"
                      size="sm"
                      :disabled="aiStore.workspaceCapabilityTrustPending"
                      @click="void revokeCurrentWorkspaceTrust()"
                    >
                      {{ t("settings.ai.revokeWorkspaceTrust") }}
                    </Button>
                  </div>
                </div>

                <div
                  v-if="drawioSkillCatalog.length"
                  class="space-y-2"
                >
                  <div
                    v-for="skill in drawioSkillCatalog"
                    :key="skill.packageKey"
                    class="rounded-[var(--radius-6)] border border-border bg-bg-subtle p-3"
                  >
                    <div class="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                      <div class="min-w-0 flex-1 space-y-2">
                        <div class="flex flex-wrap items-center gap-2">
                          <p class="text-ui font-medium text-text">{{ skill.name }}</p>
                          <span class="rounded-full border border-border bg-bg px-2 py-0.5 text-[11px] uppercase text-text-soft">
                            {{ resolveSkillSourceLabel(skill) }}
                          </span>
                        </div>
                        <p class="break-words text-ui text-text-muted">
                          {{ resolveSkillMetaText(skill) }}
                        </p>
                        <p class="break-words text-[11px] text-text-soft">
                          {{ resolveSkillDetailText(skill) }}
                        </p>
                      </div>

                      <div class="flex flex-wrap items-center gap-2 md:justify-end">
                        <label
                          v-if="skill.source === 'local'"
                          class="flex items-center gap-2 text-ui text-text"
                        >
                          <input
                            :checked="skill.enabled"
                            type="checkbox"
                            class="h-4 w-4 rounded-[var(--radius-4)] border border-border accent-[var(--color-accent)]"
                            @change="toggleSkillEnabled(skill.id, ($event.target as HTMLInputElement).checked)"
                          >
                          {{ skill.enabled ? t("settings.ai.skillEnabled") : t("settings.ai.skillDisabled") }}
                        </label>
                        <span
                          v-else
                          class="text-ui text-text-soft"
                        >
                          {{ skill.trustRequired ? t("settings.ai.workspaceTrustRequired") : t("settings.ai.skillReadOnly") }}
                        </span>

                        <Button
                          v-if="skill.source === 'local'"
                          variant="ghost"
                          size="sm"
                          @click="void removeSkill(skill.id)"
                        >
                          {{ t("settings.ai.removeSkill") }}
                        </Button>
                      </div>
                    </div>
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
