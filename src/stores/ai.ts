import { computed, ref, watch } from "vue";
import { defineStore } from "pinia";

import {
  buildAiDrawioRequestPayload,
  buildAiMindmapRequestPayload,
  buildAiRequestPayload,
  buildUnifiedDiffModel,
  findMermaidSourceStartIndex,
  normalizeAiDrawioXmlProposal,
  resolveAiActionMode,
  sanitizeAiDrawioXml,
  sanitizeAiMermaidText,
  sanitizeAiMindmapMarkdown
} from "@/ai-utils.js";
import {
  deleteLocalAiSkill,
  filterSlashSkills,
  importLocalAiSkill,
  loadAiShapeLibraryPacks,
  loadAiSkills,
  resolveCapabilityExecutionPlan,
  updateAiSkillEnabled,
  validateDrawioSemanticTokens
} from "@/services/aiCapabilityService";
import {
  aiStreamEventName,
  defaultAiDrawioSystemPromptTemplate,
  defaultAiDrawioUserPromptTemplate,
  defaultAiMindmapSystemPromptTemplate,
  defaultAiMindmapUserPromptTemplate,
  defaultAiSystemPromptTemplate,
  defaultAiUserPromptTemplate
} from "@/shared/constants.js";
import {
  cloneAiSettings,
  prepareAiBinarySources,
  prepareAiUrlSource,
  releaseAiInputSources,
  generateAiDrawioStream,
  generateAiMermaidStream,
  generateAiMindmapStream,
  loadAiSettings,
  saveAiSettings,
  testAiConnection
} from "@/services/aiService";
import { listenToDesktopEvent } from "@/services/desktopApi";
import { t } from "@/services/i18n";
import { renderMermaidSvg } from "@/services/mermaidRenderer";
import { useAppStore } from "@/stores/app";
import { useDocumentStore } from "@/stores/document";
import { useEditorStore } from "@/stores/editor";
import { usePreviewStore } from "@/stores/preview";
import type {
  AiExecutionPlanSnapshot,
  AiSkillDescriptor,
  AiMode,
  AiBinarySourceUploadItem,
  AiSessionStage,
  AiTriggerState,
  AiPromptFamily,
  AiPromptMode,
  DocumentKind,
  DrawioAiSession,
  MermaidInlineAiSession,
  MindmapAiSession,
  SaveAiSettingsPayload,
  ShapeLibraryPack
} from "@/types/workbench";

type AiSessionKind = "mermaid" | "drawio" | "mindmap";
type ActiveInputSession = MermaidInlineAiSession | DrawioAiSession | MindmapAiSession;
type InputTarget = {
  kind: AiSessionKind;
  key: string;
};

const TEMP_MERMAID_SESSION_KEY = "mermaid-file::__temporary__";
const TEMP_DRAWIO_SESSION_KEY = "drawio-file::__temporary__";
const TEMP_MINDMAP_SESSION_KEY = "mindmap-file::__temporary__";

function createDefaultMermaidSession(): MermaidInlineAiSession {
  return {
    inputSources: [],
    inputBusy: false,
    inputDragActive: false,
    inputError: "",
    manualSkillIds: [],
    executionPlan: null,
    open: false,
    mode: "modify",
    documentPath: null,
    documentName: "",
    draft: "",
    prompt: "",
    hasProposal: false,
    hasUnacceptedChanges: false,
    panelCollapsed: false,
    generating: false,
    valid: false,
    repaired: false,
    sourceCode: "",
    compareShowingOriginal: false,
    streamBuffer: "",
    thinkingText: "",
    hasStreamedContent: false,
    error: "",
    statusKey: "ai.status.idle",
    statusMessageKey: "ai.status.idleMessage",
    requiresResolution: false,
    lastValidationError: "",
    lastGeneratedDraft: "",
    model: "",
    requestToken: 0
  };
}

function createDefaultDrawioSession(): DrawioAiSession {
  return {
    inputSources: [],
    inputBusy: false,
    inputDragActive: false,
    inputError: "",
    manualSkillIds: [],
    executionPlan: null,
    open: false,
    mode: "modify",
    prompt: "",
    panelCollapsed: false,
    generating: false,
    valid: false,
    repaired: false,
    proposal: "",
    originalXml: "",
    previewApplied: false,
    previewShowingProposal: false,
    compareShowingOriginal: false,
    repairAvailable: false,
    thinkingText: "",
    hasStreamedContent: false,
    error: "",
    statusKey: "drawio.ai.status.idle",
    statusMessageKey: "drawio.ai.status.idleMessage",
    requiresResolution: false,
    model: "",
    requestToken: 0
  };
}

function createDefaultMindmapSession(): MindmapAiSession {
  return {
    inputSources: [],
    inputBusy: false,
    inputDragActive: false,
    inputError: "",
    manualSkillIds: [],
    executionPlan: null,
    open: false,
    mode: "modify",
    prompt: "",
    panelCollapsed: false,
    generating: false,
    valid: false,
    repaired: false,
    proposal: "",
    originalMarkdown: "",
    originalSource: "",
    previewApplied: false,
    previewShowingProposal: false,
    compareShowingOriginal: false,
    repairAvailable: false,
    thinkingText: "",
    hasStreamedContent: false,
    error: "",
    statusKey: "mindmap.ai.status.idle",
    statusMessageKey: "mindmap.ai.status.idleMessage",
    requiresResolution: false,
    model: "",
    requestToken: 0
  };
}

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

function cloneMindmapDocument<T>(document: T): T {
  return JSON.parse(JSON.stringify(document));
}

function parseDrawioXmlDocument(xml: string) {
  const nextXml = String(xml ?? "").trim();
  if (!nextXml) {
    return null;
  }

  const parser = new DOMParser();
  const document = parser.parseFromString(nextXml, "application/xml");
  if (document.querySelector("parsererror")) {
    return null;
  }

  return document;
}

function hasDrawableDrawioCells(diagramElement: Element) {
  const graphModel = diagramElement.getElementsByTagName("mxGraphModel")[0];
  const modelRoot = graphModel?.getElementsByTagName("root")[0];
  if (!modelRoot) {
    return true;
  }

  const cells = Array.from(modelRoot.querySelectorAll("mxCell"));
  return cells.some((cell) => {
    const id = cell.getAttribute("id");
    if (id === "0" || id === "1") {
      return false;
    }

    const isVertex = cell.getAttribute("vertex") === "1";
    const isEdge = cell.getAttribute("edge") === "1";
    const geometry = cell.querySelector("mxGeometry");
    const hasSize =
      Number.parseFloat(geometry?.getAttribute("width") ?? "0") > 0 ||
      Number.parseFloat(geometry?.getAttribute("height") ?? "0") > 0;

    return isEdge || isVertex || hasSize;
  });
}

function isMeaningfulDrawioDiagram(source: string) {
  const xml = String(source ?? "").trim();
  if (!xml) {
    return false;
  }

  const document = parseDrawioXmlDocument(xml);
  if (!document) {
    return true;
  }

  const root = document.documentElement;
  if (!root || root.tagName !== "mxfile") {
    return true;
  }

  const diagrams = Array.from(root.getElementsByTagName("diagram"));
  if (!diagrams.length) {
    return false;
  }

  return diagrams.some((diagram) => hasDrawableDrawioCells(diagram));
}

async function loadDrawioModule() {
  return import("@/drawio/drawio-host.js");
}

async function loadMindmapModule() {
  return import("@/mindmap/simple-mind-map-host.js");
}

function isMermaidSessionDirty(session: MermaidInlineAiSession) {
  return Boolean(
    session.open &&
      (
        session.generating ||
        session.prompt.trim() ||
        session.inputSources.length ||
        session.inputBusy ||
        session.inputError.trim() ||
        session.hasUnacceptedChanges ||
        session.hasProposal
      )
  );
}

function collectInputSourceIds(
  session:
    | Pick<MermaidInlineAiSession, "inputSources">
    | Pick<DrawioAiSession, "inputSources">
    | Pick<MindmapAiSession, "inputSources">
    | null
) {
  if (!session?.inputSources?.length) {
    return [];
  }

  return session.inputSources
    .map((source) => String(source?.id ?? "").trim())
    .filter(Boolean);
}

function shouldRestoreVisualSession(session: DrawioAiSession | MindmapAiSession) {
  return Boolean(session.previewShowingProposal);
}

function isRepairableProposalFailure(proposal: string, error: string) {
  return Boolean(String(proposal ?? "").trim() && String(error ?? "").trim());
}

function buildAiSessionKey(kind: DocumentKind, path: string | null) {
  if (kind === "mermaid-file" || kind === "empty") {
    return path ? `mermaid-file:${path}` : TEMP_MERMAID_SESSION_KEY;
  }

  if (kind === "drawio-file" && path) {
    return `drawio-file:${path}`;
  }

  if (kind === "drawio-file") {
    return TEMP_DRAWIO_SESSION_KEY;
  }

  if (kind === "mindmap-file" && path) {
    return `mindmap-file:${path}`;
  }

  if (kind === "mindmap-file") {
    return TEMP_MINDMAP_SESSION_KEY;
  }

  return null;
}

function isMermaidSessionCompletedSuccess(session: MermaidInlineAiSession) {
  return Boolean(
    session.requestToken > 0 &&
      !session.generating &&
      session.valid &&
      session.hasProposal
  );
}

function isMermaidSessionCompletedError(session: MermaidInlineAiSession) {
  return Boolean(
    session.requestToken > 0 &&
      !session.generating &&
      !session.valid &&
      Boolean(
        session.error.trim() ||
          session.lastValidationError.trim() ||
          session.lastGeneratedDraft.trim()
      )
  );
}

function isDrawioSessionCompletedSuccess(session: DrawioAiSession) {
  return Boolean(
    session.requestToken > 0 &&
      !session.generating &&
      session.valid &&
      session.previewApplied &&
      session.proposal.trim()
  );
}

function isDrawioSessionCompletedError(session: DrawioAiSession) {
  return Boolean(
    session.requestToken > 0 &&
      !session.generating &&
      !session.valid &&
      Boolean(session.error.trim() || session.proposal.trim())
  );
}

function isMindmapSessionCompletedSuccess(session: MindmapAiSession) {
  return Boolean(
    session.requestToken > 0 &&
      !session.generating &&
      session.valid &&
      session.previewApplied &&
      session.proposal.trim()
  );
}

function isMindmapSessionCompletedError(session: MindmapAiSession) {
  return Boolean(
    session.requestToken > 0 &&
      !session.generating &&
      !session.valid &&
      Boolean(session.error.trim() || session.proposal.trim())
  );
}

function resolveMermaidSessionStage(session: MermaidInlineAiSession): AiSessionStage {
  if (session.generating) {
    return "running";
  }

  if (isMermaidSessionCompletedSuccess(session)) {
    return "completed-success";
  }

  if (isMermaidSessionCompletedError(session)) {
    return "completed-error";
  }

  if (
    session.prompt.trim() ||
    session.hasProposal ||
    session.inputSources.length ||
    session.inputBusy ||
    session.inputError.trim()
  ) {
    return "drafting";
  }

  return "idle";
}

function resolveDrawioSessionStage(session: DrawioAiSession): AiSessionStage {
  if (session.generating) {
    return "running";
  }

  if (isDrawioSessionCompletedSuccess(session)) {
    return "completed-success";
  }

  if (isDrawioSessionCompletedError(session)) {
    return "completed-error";
  }

  if (
    session.prompt.trim() ||
    session.proposal.trim() ||
    session.inputSources.length ||
    session.inputBusy ||
    session.inputError.trim()
  ) {
    return "drafting";
  }

  return "idle";
}

function resolveMindmapSessionStage(session: MindmapAiSession): AiSessionStage {
  if (session.generating) {
    return "running";
  }

  if (isMindmapSessionCompletedSuccess(session)) {
    return "completed-success";
  }

  if (isMindmapSessionCompletedError(session)) {
    return "completed-error";
  }

  if (
    session.prompt.trim() ||
    session.proposal.trim() ||
    session.inputSources.length ||
    session.inputBusy ||
    session.inputError.trim()
  ) {
    return "drafting";
  }

  return "idle";
}

function resolveTriggerState(stage: AiSessionStage): AiTriggerState {
  if (stage === "running") {
    return "running";
  }

  if (stage === "completed-success") {
    return "success";
  }

  if (stage === "completed-error") {
    return "error";
  }

  return "idle";
}

export const useAiStore = defineStore("ai", () => {
  const appStore = useAppStore();
  const documentStore = useDocumentStore();
  const editorStore = useEditorStore();
  const previewStore = usePreviewStore();
  const settings = ref({
    enabled: false,
    baseUrl: "",
    model: "",
    systemPromptTemplate: defaultAiSystemPromptTemplate,
    userPromptTemplate: defaultAiUserPromptTemplate,
    drawioSystemPromptTemplate: defaultAiDrawioSystemPromptTemplate,
    drawioUserPromptTemplate: defaultAiDrawioUserPromptTemplate,
    mindmapSystemPromptTemplate: defaultAiMindmapSystemPromptTemplate,
    mindmapUserPromptTemplate: defaultAiMindmapUserPromptTemplate,
    tokenConfigured: false,
    runtimeSupported: false
  });
  const draftSettings = ref({
    ...settings.value,
    token: "",
    clearToken: false
  });
  const promptFamily = ref<AiPromptFamily>("mermaid");
  const loadPending = ref(false);
  const savePending = ref(false);
  const testPending = ref(false);
  const testMessage = ref("");
  const settingsError = ref("");
  const requestSequence = ref(0);
  const mermaidSession = ref<MermaidInlineAiSession>(createDefaultMermaidSession());
  const drawioSession = ref<DrawioAiSession>(createDefaultDrawioSession());
  const mindmapSession = ref<MindmapAiSession>(createDefaultMindmapSession());
  const shapeLibraryPacks = ref<ShapeLibraryPack[]>([]);
  const aiSkills = ref<AiSkillDescriptor[]>([]);
  const capabilitiesPending = ref(false);
  const capabilitiesError = ref("");
  const mermaidSessionCache = ref<Record<string, MermaidInlineAiSession>>({});
  const drawioSessionCache = ref<Record<string, DrawioAiSession>>({});
  const mindmapSessionCache = ref<Record<string, MindmapAiSession>>({});
  const requestTargets = ref<Record<number, { kind: AiSessionKind; key: string }>>({});
  const mermaidBoundKey = ref<string | null>(TEMP_MERMAID_SESSION_KEY);
  const drawioBoundKey = ref<string | null>(null);
  const mindmapBoundKey = ref<string | null>(null);
  const streamListenerReady = ref(false);
  let mermaidValidationHandle: number | null = null;
  let mermaidPreviewHandle: number | null = null;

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
  const activeMermaidKey = computed(() => buildAiSessionKey(documentStore.snapshot.kind, documentStore.snapshot.path));
  const activeDrawioKey = computed(() => (
    documentStore.snapshot.kind === "drawio-file"
      ? buildAiSessionKey(documentStore.snapshot.kind, documentStore.snapshot.path)
      : null
  ));
  const activeMindmapKey = computed(() => (
    documentStore.snapshot.kind === "mindmap-file"
      ? buildAiSessionKey(documentStore.snapshot.kind, documentStore.snapshot.path)
      : null
  ));
  const drawioAvailableSkills = computed(() =>
    aiSkills.value.filter((skill) => skill.tool === "drawio" && skill.enabled)
  );
  const drawioAppliedSkillDescriptors = computed(() => {
    const selected = new Set(drawioSession.value.executionPlan?.selectedSkillIds ?? []);
    return drawioAvailableSkills.value.filter((skill) => selected.has(skill.id));
  });
  const drawioAppliedLibraries = computed(() => {
    const selected = new Set(drawioSession.value.executionPlan?.selectedLibraryIds ?? []);
    return shapeLibraryPacks.value.filter((pack) => pack.tool === "drawio" && selected.has(pack.id));
  });
  const drawioSlashSkillSuggestions = computed(() =>
    filterSlashSkills(drawioAvailableSkills.value, drawioSession.value.prompt)
  );
  const activeAiKind = computed<AiSessionKind | null>(() => {
    if (documentStore.snapshot.kind === "drawio-file") {
      return "drawio";
    }

    if (documentStore.snapshot.kind === "mindmap-file") {
      return "mindmap";
    }

    if (documentStore.snapshot.kind === "mermaid-file" || documentStore.snapshot.kind === "empty") {
      return "mermaid";
    }

    return null;
  });

  function shouldPersistMermaidSession(session: MermaidInlineAiSession) {
    return Boolean(
      session.open ||
        session.prompt.trim() ||
        session.inputSources.length ||
        session.inputBusy ||
        session.inputError.trim() ||
        session.generating ||
        session.hasProposal ||
        session.requiresResolution
    );
  }

  function shouldPersistDrawioSession(session: DrawioAiSession) {
    return Boolean(
      session.open ||
        session.prompt.trim() ||
        session.inputSources.length ||
        session.inputBusy ||
        session.inputError.trim() ||
        session.generating ||
        session.proposal.trim() ||
        session.previewApplied ||
        session.requiresResolution
    );
  }

  function shouldPersistMindmapSession(session: MindmapAiSession) {
    return Boolean(
      session.open ||
        session.prompt.trim() ||
        session.inputSources.length ||
        session.inputBusy ||
        session.inputError.trim() ||
        session.generating ||
        session.proposal.trim() ||
        session.previewApplied ||
        session.requiresResolution
    );
  }

  function createMermaidSessionForDocument() {
    return {
      ...createDefaultMermaidSession(),
      documentPath: documentStore.snapshot.path,
      documentName: documentStore.snapshot.name,
      sourceCode: documentStore.snapshot.source,
      draft: documentStore.snapshot.source
    };
  }

  function setMermaidCacheEntry(key: string, session: MermaidInlineAiSession) {
    if (shouldPersistMermaidSession(session)) {
      mermaidSessionCache.value = {
        ...mermaidSessionCache.value,
        [key]: { ...session }
      };
      return;
    }

    if (!(key in mermaidSessionCache.value)) {
      return;
    }

    const nextCache = { ...mermaidSessionCache.value };
    delete nextCache[key];
    mermaidSessionCache.value = nextCache;
  }

  function setDrawioCacheEntry(key: string, session: DrawioAiSession) {
    if (shouldPersistDrawioSession(session)) {
      drawioSessionCache.value = {
        ...drawioSessionCache.value,
        [key]: { ...session }
      };
      return;
    }

    if (!(key in drawioSessionCache.value)) {
      return;
    }

    const nextCache = { ...drawioSessionCache.value };
    delete nextCache[key];
    drawioSessionCache.value = nextCache;
  }

  function setMindmapCacheEntry(key: string, session: MindmapAiSession) {
    if (shouldPersistMindmapSession(session)) {
      mindmapSessionCache.value = {
        ...mindmapSessionCache.value,
        [key]: { ...session }
      };
      return;
    }

    if (!(key in mindmapSessionCache.value)) {
      return;
    }

    const nextCache = { ...mindmapSessionCache.value };
    delete nextCache[key];
    mindmapSessionCache.value = nextCache;
  }

  function getMermaidSessionByKey(key: string | null) {
    if (!key) {
      return null;
    }

    if (mermaidBoundKey.value === key) {
      return mermaidSession.value;
    }

    return mermaidSessionCache.value[key] ?? null;
  }

  function getDrawioSessionByKey(key: string | null) {
    if (!key) {
      return null;
    }

    if (drawioBoundKey.value === key) {
      return drawioSession.value;
    }

    return drawioSessionCache.value[key] ?? null;
  }

  function getMindmapSessionByKey(key: string | null) {
    if (!key) {
      return null;
    }

    if (mindmapBoundKey.value === key) {
      return mindmapSession.value;
    }

    return mindmapSessionCache.value[key] ?? null;
  }

  function replaceMermaidSessionForKey(key: string, session: MermaidInlineAiSession) {
    if (mermaidBoundKey.value === key) {
      mermaidSession.value = { ...session };
    }
    setMermaidCacheEntry(key, session);
  }

  function replaceDrawioSessionForKey(key: string, session: DrawioAiSession) {
    if (drawioBoundKey.value === key) {
      drawioSession.value = { ...session };
    }
    setDrawioCacheEntry(key, session);
  }

  function replaceMindmapSessionForKey(key: string, session: MindmapAiSession) {
    if (mindmapBoundKey.value === key) {
      mindmapSession.value = { ...session };
    }
    setMindmapCacheEntry(key, session);
  }

  function updateMermaidSessionForKey(
    key: string,
    updater: (session: MermaidInlineAiSession) => MermaidInlineAiSession | null
  ) {
    const currentSession = getMermaidSessionByKey(key);
    if (!currentSession) {
      return;
    }

    const nextSession = updater({ ...currentSession });
    if (!nextSession) {
      replaceMermaidSessionForKey(key, createDefaultMermaidSession());
      return;
    }

    replaceMermaidSessionForKey(key, nextSession);
  }

  function updateDrawioSessionForKey(
    key: string,
    updater: (session: DrawioAiSession) => DrawioAiSession | null
  ) {
    const currentSession = getDrawioSessionByKey(key);
    if (!currentSession) {
      return;
    }

    const nextSession = updater({ ...currentSession });
    if (!nextSession) {
      replaceDrawioSessionForKey(key, createDefaultDrawioSession());
      return;
    }

    replaceDrawioSessionForKey(key, nextSession);
  }

  function updateMindmapSessionForKey(
    key: string,
    updater: (session: MindmapAiSession) => MindmapAiSession | null
  ) {
    const currentSession = getMindmapSessionByKey(key);
    if (!currentSession) {
      return;
    }

    const nextSession = updater({ ...currentSession });
    if (!nextSession) {
      replaceMindmapSessionForKey(key, createDefaultMindmapSession());
      return;
    }

    replaceMindmapSessionForKey(key, nextSession);
  }

  function getSessionByTarget(target: InputTarget | null): ActiveInputSession | null {
    if (!target) {
      return null;
    }

    if (target.kind === "drawio") {
      return getDrawioSessionByKey(target.key);
    }

    if (target.kind === "mindmap") {
      return getMindmapSessionByKey(target.key);
    }

    return getMermaidSessionByKey(target.key);
  }

  function updateSessionByTarget(
    target: InputTarget,
    updater: (session: ActiveInputSession) => ActiveInputSession | null
  ) {
    if (target.kind === "drawio") {
      updateDrawioSessionForKey(target.key, (session) =>
        updater(session as ActiveInputSession) as DrawioAiSession | null
      );
      return;
    }

    if (target.kind === "mindmap") {
      updateMindmapSessionForKey(target.key, (session) =>
        updater(session as ActiveInputSession) as MindmapAiSession | null
      );
      return;
    }

    updateMermaidSessionForKey(target.key, (session) =>
      updater(session as ActiveInputSession) as MermaidInlineAiSession | null
    );
  }

  function clearSessionInputState<T extends ActiveInputSession>(session: T): T {
    return {
      ...session,
      inputSources: [],
      inputBusy: false,
      inputDragActive: false,
      inputError: ""
    };
  }

  async function releaseSourceIds(sourceIds: string[]) {
    if (!sourceIds.length) {
      return;
    }

    try {
      await releaseAiInputSources({ sourceIds });
    } catch {
      // Ignore release failures so local session cleanup still completes.
    }
  }

  async function releaseInputSourcesForTarget(target: InputTarget | null) {
    if (!target) {
      return;
    }

    const session = getSessionByTarget(target);
    if (!session) {
      return;
    }

    const sourceIds = collectInputSourceIds(session);
    if (!sourceIds.length && !session.inputBusy && !session.inputError.trim() && !session.inputDragActive) {
      return;
    }

    updateSessionByTarget(target, (currentSession) => clearSessionInputState(currentSession));
    await releaseSourceIds(sourceIds);
  }

  function getActiveInputTarget(): InputTarget | null {
    if (activeAiKind.value === "drawio") {
      return activeDrawioKey.value
        ? {
            kind: "drawio",
            key: activeDrawioKey.value
          }
        : null;
    }

    if (activeAiKind.value === "mindmap") {
      return activeMindmapKey.value
        ? {
            kind: "mindmap",
            key: activeMindmapKey.value
          }
        : null;
    }

    if (activeAiKind.value === "mermaid") {
      return {
        kind: "mermaid",
        key: activeMermaidKey.value ?? TEMP_MERMAID_SESSION_KEY
      };
    }

    return null;
  }

  function setActiveInputState(
    updater: (session: ActiveInputSession) => ActiveInputSession
  ) {
    const target = getActiveInputTarget();
    if (!target) {
      return false;
    }

    updateSessionByTarget(target, (session) => updater(session));
    return true;
  }

  function setActiveInputError(message: string) {
    return setActiveInputState((session) => ({
      ...session,
      inputError: String(message ?? "").trim()
    }));
  }

  function clearActiveInputError() {
    return setActiveInputError("");
  }

  function setActiveInputDragActive(active: boolean) {
    return setActiveInputState((session) => ({
      ...session,
      inputDragActive: active
    }));
  }

  function deleteRequestTarget(requestToken: number) {
    if (!(requestToken in requestTargets.value)) {
      return;
    }

    const nextTargets = { ...requestTargets.value };
    delete nextTargets[requestToken];
    requestTargets.value = nextTargets;
  }

  function registerRequestTarget(requestToken: number, kind: AiSessionKind, key: string) {
    requestTargets.value = {
      ...requestTargets.value,
      [requestToken]: {
        kind,
        key
      }
    };
  }

  function getActiveSessionStage() {
    if (activeAiKind.value === "drawio") {
      return resolveDrawioSessionStage(drawioSession.value);
    }

    if (activeAiKind.value === "mindmap") {
      return resolveMindmapSessionStage(mindmapSession.value);
    }

    if (activeAiKind.value === "mermaid") {
      return resolveMermaidSessionStage(mermaidSession.value);
    }

    return "idle" as AiSessionStage;
  }

  function markMermaidResolutionIfNeeded(session: MermaidInlineAiSession) {
    const stage = resolveMermaidSessionStage(session);
    if (stage !== "completed-success" && stage !== "completed-error") {
      return session;
    }

    if (session.panelCollapsed) {
      return session;
    }

    if (session.requiresResolution) {
      return session;
    }

    return {
      ...session,
      requiresResolution: true
    };
  }

  function markDrawioResolutionIfNeeded(session: DrawioAiSession) {
    const stage = resolveDrawioSessionStage(session);
    if (stage !== "completed-success" && stage !== "completed-error") {
      return session;
    }

    if (session.panelCollapsed) {
      return session;
    }

    if (session.requiresResolution) {
      return session;
    }

    return {
      ...session,
      requiresResolution: true
    };
  }

  function markMindmapResolutionIfNeeded(session: MindmapAiSession) {
    const stage = resolveMindmapSessionStage(session);
    if (stage !== "completed-success" && stage !== "completed-error") {
      return session;
    }

    if (session.panelCollapsed) {
      return session;
    }

    if (session.requiresResolution) {
      return session;
    }

    return {
      ...session,
      requiresResolution: true
    };
  }

  function loadSessionForActiveDocument() {
    const previousMermaidTarget = mermaidBoundKey.value
      ? {
          kind: "mermaid" as const,
          key: mermaidBoundKey.value
        }
      : null;
    const previousDrawioTarget = drawioBoundKey.value
      ? {
          kind: "drawio" as const,
          key: drawioBoundKey.value
        }
      : null;
    const previousMindmapTarget = mindmapBoundKey.value
      ? {
          kind: "mindmap" as const,
          key: mindmapBoundKey.value
        }
      : null;
    const mermaidKey =
      documentStore.snapshot.kind === "mermaid-file" || documentStore.snapshot.kind === "empty"
        ? buildAiSessionKey(documentStore.snapshot.kind, documentStore.snapshot.path)
        : null;
    const drawioKey =
      documentStore.snapshot.kind === "drawio-file"
        ? buildAiSessionKey(documentStore.snapshot.kind, documentStore.snapshot.path)
        : null;
    const mindmapKey =
      documentStore.snapshot.kind === "mindmap-file"
        ? buildAiSessionKey(documentStore.snapshot.kind, documentStore.snapshot.path)
        : null;

    if (previousMermaidTarget?.key && previousMermaidTarget.key !== mermaidKey) {
      void releaseInputSourcesForTarget(previousMermaidTarget);
    }

    if (previousDrawioTarget?.key && previousDrawioTarget.key !== drawioKey) {
      void releaseInputSourcesForTarget(previousDrawioTarget);
    }

    if (previousMindmapTarget?.key && previousMindmapTarget.key !== mindmapKey) {
      void releaseInputSourcesForTarget(previousMindmapTarget);
    }

    mermaidBoundKey.value = mermaidKey;
    drawioBoundKey.value = drawioKey;
    mindmapBoundKey.value = mindmapKey;

    mermaidSession.value = mermaidKey
      ? {
          ...createMermaidSessionForDocument(),
          ...(mermaidSessionCache.value[mermaidKey] ?? {})
        }
      : createDefaultMermaidSession();
    drawioSession.value = drawioKey
      ? {
          ...createDefaultDrawioSession(),
          ...(drawioSessionCache.value[drawioKey] ?? {})
        }
      : createDefaultDrawioSession();
    mindmapSession.value = mindmapKey
      ? {
          ...createDefaultMindmapSession(),
          ...(mindmapSessionCache.value[mindmapKey] ?? {})
        }
      : createDefaultMindmapSession();
  }

  const activeAiTriggerState = computed<AiTriggerState>(() => resolveTriggerState(getActiveSessionStage()));
  const hasOpenAiSession = computed(() => {
    if (activeAiKind.value === "drawio") {
      return drawioSession.value.open;
    }

    if (activeAiKind.value === "mindmap") {
      return mindmapSession.value.open;
    }

    if (activeAiKind.value === "mermaid") {
      return mermaidSession.value.open;
    }

    return false;
  });
  const mermaidDisplayedSource = computed(() => {
    if (!mermaidSession.value.open || mermaidSession.value.panelCollapsed) {
      return documentStore.snapshot.source;
    }

    return mermaidSession.value.draft;
  });
  const mermaidDiffModel = computed(() => {
    if (!mermaidSession.value.open || !mermaidSession.value.hasProposal) {
      return null;
    }

    return buildUnifiedDiffModel(
      mermaidSession.value.sourceCode,
      mermaidSession.value.draft
    );
  });
  const shouldShowMermaidComparePreview = computed(() => {
    return Boolean(
      mermaidSession.value.open &&
        mermaidSession.value.mode === "modify" &&
        mermaidSession.value.valid &&
        mermaidSession.value.hasProposal &&
        mermaidSession.value.sourceCode.trim() &&
        mermaidSession.value.draft.trim()
    );
  });
  const hasSavedTokenMask = computed(() => {
    return settings.value.tokenConfigured && !draftSettings.value.token.trim();
  });

  watch(
    mermaidSession,
    (session) => {
      if (mermaidBoundKey.value) {
        setMermaidCacheEntry(mermaidBoundKey.value, session);
      }
    },
    { deep: true }
  );

  watch(
    drawioSession,
    (session) => {
      if (drawioBoundKey.value) {
        setDrawioCacheEntry(drawioBoundKey.value, session);
      }
    },
    { deep: true }
  );

  watch(
    mindmapSession,
    (session) => {
      if (mindmapBoundKey.value) {
        setMindmapCacheEntry(mindmapBoundKey.value, session);
      }
    },
    { deep: true }
  );

  watch(
    () => [documentStore.snapshot.kind, documentStore.snapshot.path],
    () => {
      loadSessionForActiveDocument();
    },
    {
      immediate: true
    }
  );

  async function addActiveInputFiles(files: File[]) {
    const target = getActiveInputTarget();
    const candidates = Array.isArray(files)
      ? files.filter((file) => file instanceof File)
      : [];

    if (!target || !candidates.length) {
      setActiveInputError(t("ai.input.error.noFiles"));
      return [];
    }

    updateSessionByTarget(target, (session) => ({
      ...session,
      inputBusy: true,
      inputDragActive: false,
      inputError: ""
    }));

    try {
      const items = await Promise.all(
        candidates.map(async (file): Promise<AiBinarySourceUploadItem> => ({
          name: file.name || "upload",
          mimeType: file.type || null,
          buffer: await file.arrayBuffer()
        }))
      );
      const result = await prepareAiBinarySources({ items });

      let stale = false;
      updateSessionByTarget(target, (session) => {
        if (!session.inputBusy) {
          stale = true;
          return session;
        }

        return {
          ...session,
          inputBusy: false,
          inputDragActive: false,
          inputSources: [...session.inputSources, ...result.sources],
          inputError: result.errors.join("\n").trim()
        };
      });

      if (stale) {
        await releaseSourceIds(result.sources.map((source) => source.id));
        return [];
      }

      return result.sources;
    } catch (error) {
      updateSessionByTarget(target, (session) => ({
        ...session,
        inputBusy: false,
        inputDragActive: false,
        inputError: error instanceof Error ? error.message : String(error)
      }));
      return [];
    }
  }

  async function addActiveInputUrl(url: string) {
    const target = getActiveInputTarget();
    const normalizedUrl = String(url ?? "").trim();

    if (!target) {
      return null;
    }

    if (!normalizedUrl) {
      setActiveInputError(t("ai.input.error.urlRequired"));
      return null;
    }

    updateSessionByTarget(target, (session) => ({
      ...session,
      inputBusy: true,
      inputError: ""
    }));

    try {
      const source = await prepareAiUrlSource({ url: normalizedUrl });
      let stale = false;

      updateSessionByTarget(target, (session) => {
        if (!session.inputBusy) {
          stale = true;
          return session;
        }

        return {
          ...session,
          inputBusy: false,
          inputSources: [...session.inputSources, source],
          inputError: ""
        };
      });

      if (stale) {
        await releaseSourceIds([source.id]);
        return null;
      }

      return source;
    } catch (error) {
      updateSessionByTarget(target, (session) => ({
        ...session,
        inputBusy: false,
        inputError: error instanceof Error ? error.message : String(error)
      }));
      return null;
    }
  }

  async function removeActiveInputSource(sourceId: string) {
    const target = getActiveInputTarget();
    const normalizedId = String(sourceId ?? "").trim();

    if (!target || !normalizedId) {
      return;
    }

    let removed = false;
    updateSessionByTarget(target, (session) => {
      const nextSources = session.inputSources.filter((source) => source.id !== normalizedId);
      removed = nextSources.length !== session.inputSources.length;
      if (!removed) {
        return session;
      }

      return {
        ...session,
        inputSources: nextSources,
        inputError: ""
      };
    });

    if (removed) {
      await releaseSourceIds([normalizedId]);
    }
  }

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
      systemPromptTemplate: draftSettings.value.systemPromptTemplate,
      userPromptTemplate: draftSettings.value.userPromptTemplate,
      drawioSystemPromptTemplate: draftSettings.value.drawioSystemPromptTemplate,
      drawioUserPromptTemplate: draftSettings.value.drawioUserPromptTemplate,
      mindmapSystemPromptTemplate: draftSettings.value.mindmapSystemPromptTemplate,
      mindmapUserPromptTemplate: draftSettings.value.mindmapUserPromptTemplate,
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
    } = {}
  ) {
    savePending.value = true;
    settingsError.value = "";

    try {
      const nextEnabled = overrides.enabled ?? draftSettings.value.enabled;
      if (!nextEnabled) {
        const discarded = await closeActiveContextualAi();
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

  async function ensureStreamListener() {
    if (streamListenerReady.value) {
      return;
    }

    try {
      await listenToDesktopEvent(aiStreamEventName, (event) => {
        handleStreamPayload((event as { payload?: unknown })?.payload);
      });
      streamListenerReady.value = true;
    } catch {
      streamListenerReady.value = false;
    }
  }

  function clearMermaidValidationTimer() {
    if (mermaidValidationHandle) {
      window.clearTimeout(mermaidValidationHandle);
      mermaidValidationHandle = null;
    }
  }

  function clearMermaidPreviewTimer() {
    if (mermaidPreviewHandle) {
      window.clearTimeout(mermaidPreviewHandle);
      mermaidPreviewHandle = null;
    }
  }

  async function validateMermaidProposal(source: string) {
    try {
      await renderMermaidSvg(source, appStore.mermaidConfig);
      return {
        valid: true,
        message: ""
      };
    } catch (error) {
      return {
        valid: false,
        message: error instanceof Error ? error.message : String(error)
      };
    }
  }

  async function refreshMermaidPreview() {
    if (!documentStore.isMermaidDocument) {
      previewStore.clear();
      return;
    }

    if (mermaidSession.value.open && !mermaidSession.value.panelCollapsed) {
      const nextPreviewSource =
        mermaidSession.value.compareShowingOriginal &&
        mermaidSession.value.mode === "modify" &&
        mermaidSession.value.sourceCode.trim()
          ? mermaidSession.value.sourceCode
          : mermaidSession.value.draft;

      if (!nextPreviewSource.trim()) {
        previewStore.clear();
        return;
      }

      previewStore.clearCompare();
      await previewStore.renderMermaid(nextPreviewSource, appStore.mermaidConfig);
      return;
    }

    previewStore.clearCompare();
    await previewStore.renderMermaid(documentStore.snapshot.source, appStore.mermaidConfig);
  }

  function scheduleMermaidPreviewRefresh(delayMs = 120) {
    clearMermaidPreviewTimer();
    mermaidPreviewHandle = window.setTimeout(() => {
      void refreshMermaidPreview();
    }, delayMs);
  }

  function scheduleMermaidValidation() {
    clearMermaidValidationTimer();

    mermaidValidationHandle = window.setTimeout(async () => {
      if (!mermaidSession.value.open || mermaidSession.value.generating) {
        return;
      }

      const nextDraft = mermaidSession.value.draft;
      if (!nextDraft.trim()) {
        mermaidSession.value = {
          ...mermaidSession.value,
          valid: false,
          hasProposal: false,
          error: "",
          statusKey: "ai.status.idle",
          statusMessageKey: "ai.status.idleMessage",
          lastValidationError: ""
        };
        return;
      }

      const validation = await validateMermaidProposal(nextDraft);
      if (!mermaidSession.value.open || mermaidSession.value.generating) {
        return;
      }

      mermaidSession.value = {
        ...mermaidSession.value,
        valid: validation.valid,
        error: validation.valid ? "" : validation.message,
        statusKey: validation.valid ? "ai.status.valid" : "ai.status.invalid",
        statusMessageKey: validation.valid ? "ai.status.validMessage" : "ai.status.invalidMessage",
        lastValidationError: validation.valid ? "" : validation.message,
        lastGeneratedDraft: mermaidSession.value.hasProposal
          ? mermaidSession.value.lastGeneratedDraft || mermaidSession.value.draft
          : mermaidSession.value.lastGeneratedDraft
      };
    }, 180);
  }

  function handleMermaidStreamChunk(sessionKey: string, chunk: string) {
    if (!chunk) {
      return;
    }

    updateMermaidSessionForKey(sessionKey, (session) => {
      if (session.hasStreamedContent) {
        const nextDraft = `${session.draft}${chunk}`;
        return {
          ...session,
          draft: nextDraft,
          hasProposal: true,
          hasUnacceptedChanges: nextDraft !== session.sourceCode,
          thinkingText: "",
          error: "",
          lastValidationError: "",
          requiresResolution: false
        };
      }

      const combinedText = `${session.streamBuffer}${chunk}`;
      const mermaidStartIndex = findMermaidSourceStartIndex(combinedText);
      if (mermaidStartIndex < 0) {
        return {
          ...session,
          streamBuffer: combinedText,
          thinkingText: `${session.thinkingText}${chunk}`
        };
      }

      const nextDraft = combinedText.slice(mermaidStartIndex);
      return {
        ...session,
        draft: nextDraft,
        streamBuffer: "",
        hasProposal: true,
        hasUnacceptedChanges: nextDraft !== session.sourceCode,
        hasStreamedContent: true,
        thinkingText: "",
        error: "",
        lastValidationError: "",
        requiresResolution: false
      };
    });

    if (activeMermaidKey.value === sessionKey) {
      scheduleMermaidPreviewRefresh();
    }
  }

  function handleStreamPayload(payload: any) {
    const requestToken = Number(payload?.requestToken);
    const kind = payload?.kind === "thinking" ? "thinking" : "content";
    const chunk = String(payload?.chunk ?? "");
    const target = requestTargets.value[requestToken] ?? null;

    if (!chunk || !Number.isInteger(requestToken) || !target) {
      return;
    }

    if (target.kind === "mermaid") {
      const session = getMermaidSessionByKey(target.key);
      if (!session?.open || !session.generating || requestToken !== session.requestToken) {
        return;
      }

      if (kind === "thinking" && !session.hasStreamedContent) {
        updateMermaidSessionForKey(target.key, (currentSession) => ({
          ...currentSession,
          thinkingText: `${currentSession.thinkingText}${chunk}`
        }));
        return;
      }

      if (kind === "content") {
        handleMermaidStreamChunk(target.key, chunk);
      }
      return;
    }

    if (target.kind === "drawio") {
      const session = getDrawioSessionByKey(target.key);
      if (!session?.open || !session.generating || requestToken !== session.requestToken) {
        return;
      }

      if (kind === "thinking" && !session.hasStreamedContent) {
        updateDrawioSessionForKey(target.key, (currentSession) => ({
          ...currentSession,
          thinkingText: `${currentSession.thinkingText}${chunk}`
        }));
        return;
      }

      updateDrawioSessionForKey(target.key, (currentSession) => ({
        ...currentSession,
        proposal: `${currentSession.proposal}${chunk}`,
        thinkingText: "",
        hasStreamedContent: true,
        requiresResolution: false
      }));
      return;
    }

    if (target.kind === "mindmap") {
      const session = getMindmapSessionByKey(target.key);
      if (!session?.open || !session.generating || requestToken !== session.requestToken) {
        return;
      }

      if (kind === "thinking" && !session.hasStreamedContent) {
        updateMindmapSessionForKey(target.key, (currentSession) => ({
          ...currentSession,
          thinkingText: `${currentSession.thinkingText}${chunk}`
        }));
        return;
      }

      updateMindmapSessionForKey(target.key, (currentSession) => ({
        ...currentSession,
        proposal: `${currentSession.proposal}${chunk}`,
        thinkingText: "",
        hasStreamedContent: true,
        requiresResolution: false
      }));
    }
  }

  async function loadSettings() {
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

  function updateSessionExecutionPlan<T extends MermaidInlineAiSession | DrawioAiSession | MindmapAiSession>(
    session: T,
    executionPlan: AiExecutionPlanSnapshot | null
  ): T {
    return {
      ...session,
      executionPlan
    } as T;
  }

  async function resolveDrawioExecutionPlan(stage: "generate" | "repair" = "generate") {
    await refreshCapabilityCatalog("drawio");
    const session = drawioSession.value;
    const result = await resolveCapabilityExecutionPlan({
      tool: "drawio",
      prompt: session.prompt.trim(),
      mode: session.mode,
      inputSourceIds: collectInputSourceIds(session),
      manualSkillIds: session.manualSkillIds,
      executionStage: stage
    });
    drawioSession.value = updateSessionExecutionPlan(drawioSession.value, result);
    return result;
  }

  function setDrawioManualSkills(skillIds: string[]) {
    const normalized = Array.from(
      new Set(
        skillIds
          .map((entry) => String(entry ?? "").trim())
          .filter(Boolean)
      )
    ).slice(0, 1);

    drawioSession.value = {
      ...drawioSession.value,
      manualSkillIds: normalized,
      executionPlan: null
    };
  }

  function clearDrawioManualSkills() {
    setDrawioManualSkills([]);
  }

  async function saveSettings() {
    await persistSettings(
      {},
      {
        includeToken: true,
        successMessage: t("status.settingsSaved")
      }
    );
  }

  async function saveConnectionSettings(options: { includeToken?: boolean } = {}) {
    return await persistSettings(
      {},
      {
        includeToken: options.includeToken,
        preserveTokenInput: !options.includeToken,
        successMessage: t("settings.status.connectionSaved")
      }
    );
  }

  async function savePromptTemplates(_family: AiPromptFamily) {
    return await persistSettings(
      {},
      {
        preserveTokenInput: true,
        successMessage: t("settings.status.promptsSaved")
      }
    );
  }

  async function replaceToken() {
    if (!draftSettings.value.token.trim()) {
      return false;
    }

    return await persistSettings(
      {},
      {
        includeToken: true,
        successMessage: t("settings.status.tokenReplaced")
      }
    );
  }

  async function clearToken() {
    if (!settings.value.tokenConfigured) {
      return false;
    }

    draftSettings.value.token = "";
    draftSettings.value.clearToken = true;

    return await persistSettings(
      {},
      {
        includeToken: true,
        clearToken: true,
        successMessage: t("settings.status.tokenCleared")
      }
    );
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
    }
  }

  async function openMermaidInline(mode?: AiMode) {
    const nextMode = mode ?? resolveAiActionMode(documentStore.snapshot.source);
    const sessionKey = activeMermaidKey.value ?? TEMP_MERMAID_SESSION_KEY;
    const existingSession = getMermaidSessionByKey(sessionKey);
    clearMermaidValidationTimer();
    clearMermaidPreviewTimer();

    mermaidBoundKey.value = sessionKey;

    if (existingSession?.open) {
      mermaidSession.value = {
        ...markMermaidResolutionIfNeeded({
          ...existingSession,
          open: true,
          panelCollapsed: false,
          mode: mode ?? existingSession.mode,
          documentPath: documentStore.snapshot.path,
          documentName: documentStore.snapshot.name
        })
      };
      await refreshMermaidPreview();
      return;
    }

    mermaidSession.value = {
      ...createMermaidSessionForDocument(),
      open: true,
      mode: nextMode,
      panelCollapsed: false
    };

    await refreshMermaidPreview();
  }

  async function closeMermaidInline(options: { restorePreview?: boolean } = {}) {
    clearMermaidValidationTimer();
    clearMermaidPreviewTimer();
    const sourceIds = collectInputSourceIds(mermaidSession.value);
    if (mermaidSession.value.generating) {
      requestSequence.value += 1;
      deleteRequestTarget(mermaidSession.value.requestToken);
    }
    mermaidSession.value = createDefaultMermaidSession();
    await releaseSourceIds(sourceIds);

    if (options.restorePreview !== false) {
      await refreshMermaidPreview();
      return;
    }

    previewStore.clearCompare();
  }

  async function confirmOrCloseMermaidInline(
    options: {
      confirm?: boolean;
      restorePreview?: boolean;
      focusButton?: boolean;
    } = {}
  ) {
    if (!mermaidSession.value.open) {
      return true;
    }

    await closeMermaidInline({
      restorePreview: options.restorePreview
    });
    return true;
  }

  async function discardMermaidInline() {
    await confirmOrCloseMermaidInline();
  }

  function reopenMermaidInlinePrompt() {
    if (!mermaidSession.value.open || mermaidSession.value.generating) {
      return;
    }

    mermaidSession.value = {
      ...markMermaidResolutionIfNeeded({
        ...mermaidSession.value,
        panelCollapsed: false
      })
    };
    void refreshMermaidPreview();
  }

  async function collapseMermaidInline() {
    if (!mermaidSession.value.open || mermaidSession.value.panelCollapsed) {
      return true;
    }

    if (mermaidSession.value.requiresResolution) {
      appStore.setStatus({
        tone: "error",
        label: t("status.errorBadge"),
        message: t("ai.navigation.locked")
      });
      return false;
    }

    mermaidSession.value = {
      ...mermaidSession.value,
      panelCollapsed: true
    };
    await refreshMermaidPreview();
    return true;
  }

  function handleMermaidDraftChange(nextDraft: string) {
    if (!mermaidSession.value.open) {
      return;
    }

    const normalizedDraft = String(nextDraft ?? "");
    mermaidSession.value = {
      ...mermaidSession.value,
      draft: normalizedDraft,
      hasProposal: Boolean(normalizedDraft.trim()),
      hasUnacceptedChanges: normalizedDraft !== mermaidSession.value.sourceCode,
      compareShowingOriginal: mermaidSession.value.compareShowingOriginal,
      panelCollapsed: false,
      error: "",
      lastValidationError: "",
      requiresResolution: false,
      statusKey: normalizedDraft.trim() ? mermaidSession.value.statusKey : "ai.status.idle",
      statusMessageKey: normalizedDraft.trim()
        ? mermaidSession.value.statusMessageKey
        : "ai.status.idleMessage"
    };

    scheduleMermaidValidation();
    scheduleMermaidPreviewRefresh();
  }

  async function acceptMermaidInline() {
    const proposal = String(mermaidSession.value.draft ?? "");
    const canAccept = Boolean(
      mermaidSession.value.valid &&
        proposal.trim() &&
        (mermaidSession.value.mode === "new" || mermaidSession.value.hasUnacceptedChanges)
    );
    if (!canAccept) {
      return;
    }

    documentStore.applyProposal(proposal);
    await closeMermaidInline({ restorePreview: false });
    appStore.setStatus({
      tone: "success",
      label: t("status.savedBadge"),
      message: t("ai.status.appliedMessage")
    });
  }

  async function toggleMermaidComparePreview() {
    if (!shouldShowMermaidComparePreview.value) {
      return;
    }

    mermaidSession.value = {
      ...mermaidSession.value,
      compareShowingOriginal: !mermaidSession.value.compareShowingOriginal
    };
    await refreshMermaidPreview();
  }

  async function generateMermaidInline() {
    if (!isConfigured.value) {
      mermaidSession.value = {
        ...mermaidSession.value,
        error: t("ai.error.settingsIncomplete"),
        statusKey: "ai.status.invalid",
        statusMessageKey: "ai.status.invalidMessage"
      };
      return;
    }

    const prompt = mermaidSession.value.prompt.trim();
    const inputSourceIds = collectInputSourceIds(mermaidSession.value);
    if (!prompt && !inputSourceIds.length) {
      mermaidSession.value = {
        ...mermaidSession.value,
        error: t("ai.error.emptyPrompt"),
        statusKey: "ai.status.invalid",
        statusMessageKey: "ai.status.invalidMessage"
      };
      return;
    }

    clearMermaidValidationTimer();
    clearMermaidPreviewTimer();
    await ensureStreamListener();
    const requestToken = ++requestSequence.value;
    const sessionKey = activeMermaidKey.value ?? TEMP_MERMAID_SESSION_KEY;
    const sourceCode = mermaidSession.value.sourceCode;
    registerRequestTarget(requestToken, "mermaid", sessionKey);
    mermaidSession.value = {
      ...mermaidSession.value,
      open: true,
      generating: true,
      prompt,
      hasProposal: false,
      panelCollapsed: mermaidSession.value.panelCollapsed,
      valid: false,
      repaired: false,
      error: "",
      compareShowingOriginal: false,
      streamBuffer: "",
      thinkingText: "",
      hasStreamedContent: false,
      statusKey: "ai.status.generating",
      statusMessageKey: "ai.status.generatingMessage",
      lastValidationError: "",
      requiresResolution: false,
      requestToken
    };
    await refreshMermaidPreview();

    try {
      const firstPayload = buildAiRequestPayload({
        prompt,
        mode: mermaidSession.value.mode === "modify" ? "merge" : "new",
        currentCode: mermaidSession.value.mode === "modify" ? sourceCode : "",
        previousCode: null,
        validationError: null,
        inputSourceIds,
        requestToken
      });
      let result = await generateAiMermaidStream(firstPayload);
      let proposal = sanitizeAiMermaidText(result.mermaidText || getMermaidSessionByKey(sessionKey)?.draft || "");
      let validation = await validateMermaidProposal(proposal);
      let repaired = false;

      if (!validation.valid) {
        updateMermaidSessionForKey(sessionKey, (session) => ({
          ...session,
          draft: proposal || session.draft,
          hasProposal: Boolean(proposal.trim()),
          hasUnacceptedChanges: (proposal || session.draft) !== sourceCode,
          compareShowingOriginal: false,
          generating: true,
          panelCollapsed: session.panelCollapsed,
          streamBuffer: "",
          thinkingText: "",
          hasStreamedContent: false,
          statusKey: "ai.status.repairing",
          statusMessageKey: "ai.status.repairingMessage",
          lastGeneratedDraft: proposal,
          requiresResolution: false
        }));

        const repairPayload = buildAiRequestPayload({
          prompt,
          mode: (getMermaidSessionByKey(sessionKey)?.mode ?? "modify") === "modify" ? "merge" : "new",
          currentCode: mermaidSession.value.mode === "modify" ? sourceCode : "",
          previousCode: proposal,
          validationError: validation.message,
          inputSourceIds,
          requestToken
        });
        result = await generateAiMermaidStream(repairPayload);
        proposal = sanitizeAiMermaidText(result.mermaidText || getMermaidSessionByKey(sessionKey)?.draft || "");
        validation = await validateMermaidProposal(proposal);
        repaired = true;
      }

      updateMermaidSessionForKey(sessionKey, (session) => {
        if (requestToken !== session.requestToken) {
          return session;
        }

        return {
          ...session,
          open: true,
          generating: false,
          valid: validation.valid,
          repaired,
          draft: proposal || session.draft,
          hasProposal: Boolean(proposal.trim()),
          hasUnacceptedChanges: (proposal || session.draft) !== sourceCode,
          compareShowingOriginal: false,
          streamBuffer: "",
          thinkingText: "",
          hasStreamedContent: Boolean(proposal.trim()),
          error: validation.valid ? "" : validation.message,
          statusKey: validation.valid ? "ai.status.valid" : "ai.status.invalid",
          statusMessageKey: validation.valid
            ? "ai.status.validMessage"
            : "ai.status.invalidMessage",
          lastValidationError: validation.valid ? "" : validation.message,
          lastGeneratedDraft: proposal || session.lastGeneratedDraft,
          requiresResolution: !session.panelCollapsed,
          model: result.model
        };
      });
      deleteRequestTarget(requestToken);
      if (activeMermaidKey.value === sessionKey && !mermaidSession.value.panelCollapsed) {
        await refreshMermaidPreview();
      } else if (activeMermaidKey.value === sessionKey) {
        await refreshMermaidPreview();
      }
    } catch (error) {
      updateMermaidSessionForKey(sessionKey, (session) => {
        if (requestToken !== session.requestToken) {
          return session;
        }

        return {
          ...session,
          generating: false,
          panelCollapsed: session.panelCollapsed,
          thinkingText: "",
          compareShowingOriginal: false,
          error: error instanceof Error ? error.message : String(error),
          statusKey: "ai.status.invalid",
          statusMessageKey: "ai.status.invalidMessage"
        };
      });
      deleteRequestTarget(requestToken);
      if (activeMermaidKey.value === sessionKey) {
        await refreshMermaidPreview();
      }
    }
  }

  async function repairMermaidInline() {
    if (!isConfigured.value || mermaidSession.value.generating) {
      return;
    }

    const prompt = mermaidSession.value.prompt.trim();
    const inputSourceIds = collectInputSourceIds(mermaidSession.value);
    const previousCode = mermaidSession.value.lastGeneratedDraft || mermaidSession.value.draft;
    const validationError = mermaidSession.value.lastValidationError || mermaidSession.value.error;
    if ((!prompt && !inputSourceIds.length) || !previousCode.trim() || !validationError.trim()) {
      return;
    }

    clearMermaidValidationTimer();
    clearMermaidPreviewTimer();
    await ensureStreamListener();
    const requestToken = ++requestSequence.value;
    const sessionKey = activeMermaidKey.value ?? TEMP_MERMAID_SESSION_KEY;
    const sourceCode = mermaidSession.value.sourceCode;
    registerRequestTarget(requestToken, "mermaid", sessionKey);
    mermaidSession.value = {
      ...mermaidSession.value,
      generating: true,
      panelCollapsed: mermaidSession.value.panelCollapsed,
      error: "",
      compareShowingOriginal: false,
      streamBuffer: "",
      thinkingText: "",
      hasStreamedContent: false,
      statusKey: "ai.status.repairing",
      statusMessageKey: "ai.status.repairingMessage",
      requiresResolution: false,
      requestToken
    };
    await refreshMermaidPreview();

    try {
      const repairPayload = buildAiRequestPayload({
        prompt,
        mode: (getMermaidSessionByKey(sessionKey)?.mode ?? "modify") === "modify" ? "merge" : "new",
        currentCode: mermaidSession.value.mode === "modify" ? sourceCode : "",
        previousCode,
        validationError,
        inputSourceIds,
        requestToken
      });
      const result = await generateAiMermaidStream(repairPayload);
      const proposal = sanitizeAiMermaidText(result.mermaidText || getMermaidSessionByKey(sessionKey)?.draft || "");
      const validation = await validateMermaidProposal(proposal);

      updateMermaidSessionForKey(sessionKey, (session) => {
        if (requestToken !== session.requestToken) {
          return session;
        }

        return {
          ...session,
          generating: false,
          valid: validation.valid,
          repaired: true,
          draft: proposal || session.draft,
          hasProposal: Boolean(proposal.trim()),
          hasUnacceptedChanges: (proposal || session.draft) !== sourceCode,
          compareShowingOriginal: false,
          streamBuffer: "",
          thinkingText: "",
          hasStreamedContent: Boolean(proposal.trim()),
          error: validation.valid ? "" : validation.message,
          statusKey: validation.valid ? "ai.status.valid" : "ai.status.invalid",
          statusMessageKey: validation.valid
            ? "ai.status.validMessage"
            : "ai.status.invalidMessage",
          lastValidationError: validation.valid ? "" : validation.message,
          lastGeneratedDraft: proposal || session.lastGeneratedDraft,
          requiresResolution: !session.panelCollapsed,
          model: result.model
        };
      });
      deleteRequestTarget(requestToken);
      if (activeMermaidKey.value === sessionKey) {
        await refreshMermaidPreview();
      }
    } catch (error) {
      updateMermaidSessionForKey(sessionKey, (session) => {
        if (requestToken !== session.requestToken) {
          return session;
        }

        return {
          ...session,
          generating: false,
          panelCollapsed: session.panelCollapsed,
          compareShowingOriginal: false,
          error: error instanceof Error ? error.message : String(error),
          statusKey: "ai.status.invalid",
          statusMessageKey: "ai.status.invalidMessage"
        };
      });
      deleteRequestTarget(requestToken);
      if (activeMermaidKey.value === sessionKey) {
        await refreshMermaidPreview();
      }
    }
  }

  async function getCurrentDrawioXmlForAi() {
    if (documentStore.snapshot.kind !== "drawio-file") {
      return "";
    }

    if (editorStore.drawioHost?.exportXml) {
      return sanitizeAiDrawioXml(await editorStore.drawioHost.exportXml());
    }

    return sanitizeAiDrawioXml(documentStore.snapshot.source);
  }

  async function openDrawioSession(mode?: AiMode) {
    const sessionKey = activeDrawioKey.value;
    if (!sessionKey) {
      return;
    }

    const currentXml = await getCurrentDrawioXmlForAi();
    const nextMode = mode ?? (isMeaningfulDrawioDiagram(currentXml) ? "modify" : "new");
    const existingSession = getDrawioSessionByKey(sessionKey);

    drawioBoundKey.value = sessionKey;

    if (existingSession?.open) {
      drawioSession.value = {
        ...markDrawioResolutionIfNeeded({
          ...existingSession,
          open: true,
          panelCollapsed: false,
          mode: mode ?? existingSession.mode,
          originalXml: existingSession.originalXml || currentXml
        })
      };
      if (drawioSession.value.previewApplied) {
        if (drawioSession.value.compareShowingOriginal) {
          await replaceDrawioPreview(drawioSession.value.originalXml);
          drawioSession.value = {
            ...drawioSession.value,
            previewShowingProposal: false
          };
        } else {
          await replaceDrawioPreview(drawioSession.value.proposal);
          drawioSession.value = {
            ...drawioSession.value,
            previewShowingProposal: true
          };
        }
      }
      return;
    }

    drawioSession.value = {
      ...createDefaultDrawioSession(),
      open: true,
      panelCollapsed: false,
      mode: nextMode,
      originalXml: currentXml
    };
  }

  async function closeDrawioSession(options: { restorePreview?: boolean } = {}) {
    const session = drawioSession.value;
    const sourceIds = collectInputSourceIds(session);

    if (session.generating) {
      requestSequence.value += 1;
      deleteRequestTarget(session.requestToken);
    }

    if (
      options.restorePreview !== false &&
      session.originalXml &&
      editorStore.drawioHost &&
      (shouldRestoreVisualSession(session) || session.previewApplied)
    ) {
      await replaceDrawioPreview(session.originalXml);
      await editorStore.drawioHost.stageXmlForSave(session.originalXml, "ai-cancel-revert");
    }

    drawioSession.value = createDefaultDrawioSession();
    await releaseSourceIds(sourceIds);
  }

  async function collapseDrawioSession() {
    if (!drawioSession.value.open || drawioSession.value.panelCollapsed) {
      return true;
    }

    if (drawioSession.value.requiresResolution) {
      appStore.setStatus({
        tone: "error",
        label: t("status.errorBadge"),
        message: t("ai.navigation.locked")
      });
      return false;
    }

    if (
      drawioSession.value.originalXml &&
      editorStore.drawioHost
    ) {
      await replaceDrawioPreview(drawioSession.value.originalXml);
      await editorStore.drawioHost.stageXmlForSave(drawioSession.value.originalXml, "ai-cancel-revert");
    }

    drawioSession.value = {
      ...drawioSession.value,
      panelCollapsed: true,
      previewShowingProposal: false
    };
    return true;
  }

  async function validateDrawioProposal(
    source: string,
    executionPlan: AiExecutionPlanSnapshot | null = drawioSession.value.executionPlan
  ) {
    const nextXml = normalizeAiDrawioXmlProposal(source);
    if (!nextXml) {
      return {
        valid: false,
        message: t("drawio.ai.error.applyUnavailable"),
        canonicalXml: ""
      };
    }

    try {
      const { validateDrawioXml } = await loadDrawioModule();
      const canonicalXml = await validateDrawioXml({
        xml: nextXml,
        title: documentStore.snapshot.name
      });

      if (!isMeaningfulDrawioDiagram(canonicalXml)) {
        return {
          valid: false,
          message: t("drawio.ai.error.emptyDiagram"),
          canonicalXml: ""
        };
      }

      const semanticValidation = validateDrawioSemanticTokens(
        canonicalXml,
        executionPlan,
        shapeLibraryPacks.value.filter((pack) => pack.tool === "drawio")
      );
      if (!semanticValidation.valid) {
        return {
          valid: false,
          message: semanticValidation.message,
          canonicalXml: ""
        };
      }

      return {
        valid: true,
        message: "",
        canonicalXml
      };
    } catch (error) {
      return {
        valid: false,
        message: error instanceof Error ? error.message : String(error),
        canonicalXml: ""
      };
    }
  }

  async function replaceDrawioPreview(xml: string) {
    if (!editorStore.drawioHost) {
      throw new Error(t("drawio.ai.error.applyUnavailable"));
    }

    await editorStore.drawioHost.replaceXml({
      xml,
      title: documentStore.snapshot.name
    });
  }

  async function finalizeDrawioPreviewSession(options: {
    sessionKey: string;
    requestToken: number;
    proposal: string;
    validation: Awaited<ReturnType<typeof validateDrawioProposal>>;
    model: string;
    repaired: boolean;
  }) {
    const {
      sessionKey,
      requestToken,
      proposal,
      validation,
      model,
      repaired
    } = options;

    let shouldProjectProposal = false;

    updateDrawioSessionForKey(sessionKey, (session) => {
      if (requestToken !== session.requestToken) {
        return session;
      }

      shouldProjectProposal = Boolean(validation.valid && !session.panelCollapsed);

      return {
        ...session,
        open: true,
        generating: false,
        valid: validation.valid,
        repaired,
        proposal: validation.valid ? validation.canonicalXml : proposal,
        previewApplied: validation.valid,
        previewShowingProposal: shouldProjectProposal,
        compareShowingOriginal: false,
        repairAvailable: !validation.valid && isRepairableProposalFailure(proposal, validation.message),
        thinkingText: "",
        hasStreamedContent: Boolean((validation.valid ? validation.canonicalXml : proposal).trim()),
        error: validation.valid ? "" : validation.message,
        statusKey: validation.valid ? "drawio.ai.status.valid" : "drawio.ai.status.invalid",
        statusMessageKey: validation.valid
          ? "drawio.ai.status.validMessage"
          : "drawio.ai.status.invalidMessage",
        requiresResolution: !session.panelCollapsed,
        model
      };
    });
    deleteRequestTarget(requestToken);

    if (!shouldProjectProposal || activeDrawioKey.value !== sessionKey) {
      return;
    }

    const activeSession = getDrawioSessionByKey(sessionKey);
    if (!activeSession?.open || activeSession.panelCollapsed || !activeSession.valid || !activeSession.proposal) {
      return;
    }

    await replaceDrawioPreview(activeSession.proposal);
  }

  async function runDrawioRepairAttempt(options: {
    sessionKey: string;
    prompt: string;
    currentXml: string;
    previousXml: string;
    validationError: string;
    inputSourceIds: string[];
    requestToken: number;
    executionPlan: AiExecutionPlanSnapshot | null;
  }) {
    updateDrawioSessionForKey(options.sessionKey, (session) => ({
      ...session,
      open: true,
      panelCollapsed: session.panelCollapsed,
      generating: true,
      valid: false,
      proposal: "",
      previewApplied: false,
      previewShowingProposal: false,
      compareShowingOriginal: false,
      repairAvailable: false,
      thinkingText: "",
      hasStreamedContent: false,
      error: "",
      statusKey: "drawio.ai.status.repairing",
      statusMessageKey: "drawio.ai.status.repairingMessage",
      requiresResolution: false,
      requestToken: options.requestToken
    }));

    const repairPayload = buildAiDrawioRequestPayload({
      prompt: options.prompt,
      mode: (getDrawioSessionByKey(options.sessionKey)?.mode ?? "modify") === "modify" ? "merge" : "new",
      currentXml: options.currentXml,
      previousXml: options.previousXml,
      validationError: options.validationError,
      inputSourceIds: options.inputSourceIds,
      requestToken: options.requestToken,
      executionPlanId: options.executionPlan?.executionPlanId,
      executionSnapshotHash: options.executionPlan?.snapshotHash,
      executionStage: "repair"
    });
    const result = await generateAiDrawioStream(repairPayload);
    const proposal = normalizeAiDrawioXmlProposal(
      result.drawioXml || getDrawioSessionByKey(options.sessionKey)?.proposal || ""
    );
    const validation = await validateDrawioProposal(proposal, options.executionPlan);

    return {
      result,
      proposal,
      validation,
      repaired: true
    };
  }

  async function generateDrawioSession() {
    if (!isConfigured.value) {
      drawioSession.value = {
        ...drawioSession.value,
        valid: false,
        proposal: "",
        previewApplied: false,
        compareShowingOriginal: false,
        repairAvailable: false,
        thinkingText: "",
        hasStreamedContent: false,
        error: t("drawio.ai.error.settingsIncomplete"),
        statusKey: "drawio.ai.status.invalid",
        statusMessageKey: "drawio.ai.status.invalidMessage"
      };
      return;
    }

    const prompt = drawioSession.value.prompt.trim();
    const inputSourceIds = collectInputSourceIds(drawioSession.value);
    if (!prompt && !inputSourceIds.length) {
      drawioSession.value = {
        ...drawioSession.value,
        valid: false,
        proposal: "",
        previewApplied: false,
        compareShowingOriginal: false,
        repairAvailable: false,
        thinkingText: "",
        hasStreamedContent: false,
        error: t("drawio.ai.error.emptyPrompt"),
        statusKey: "drawio.ai.status.invalid",
        statusMessageKey: "drawio.ai.status.invalidMessage"
      };
      return;
    }

    const currentXml = drawioSession.value.mode === "modify" ? drawioSession.value.originalXml : "";
    if (drawioSession.value.mode === "modify" && !isMeaningfulDrawioDiagram(currentXml)) {
      drawioSession.value = {
        ...drawioSession.value,
        valid: false,
        proposal: "",
        previewApplied: false,
        compareShowingOriginal: false,
        repairAvailable: false,
        thinkingText: "",
        hasStreamedContent: false,
        error: t("drawio.ai.error.mergeUnavailable"),
        statusKey: "drawio.ai.status.invalid",
        statusMessageKey: "drawio.ai.status.invalidMessage"
      };
      return;
    }

    const requestToken = ++requestSequence.value;
    const sessionKey = activeDrawioKey.value;
    if (!sessionKey) {
      return;
    }

    registerRequestTarget(requestToken, "drawio", sessionKey);
    drawioSession.value = {
      ...drawioSession.value,
      open: true,
      panelCollapsed: drawioSession.value.panelCollapsed,
      generating: true,
      error: "",
      prompt,
      proposal: "",
      thinkingText: "",
      hasStreamedContent: false,
      previewApplied: false,
      previewShowingProposal: false,
      compareShowingOriginal: false,
      repairAvailable: false,
      statusKey: "drawio.ai.status.generating",
      statusMessageKey: "drawio.ai.status.generatingMessage",
      requiresResolution: false,
      requestToken
    };

    try {
      await ensureStreamListener();
      const executionPlan = await resolveDrawioExecutionPlan("generate");
      const firstPayload = buildAiDrawioRequestPayload({
        prompt,
        mode: drawioSession.value.mode === "modify" ? "merge" : "new",
        currentXml,
        previousXml: null,
        validationError: null,
        inputSourceIds,
        requestToken,
        executionPlanId: executionPlan.executionPlanId,
        executionSnapshotHash: executionPlan.snapshotHash,
        executionStage: "generate"
      });
      let result = await generateAiDrawioStream(firstPayload);
      let proposal = normalizeAiDrawioXmlProposal(result.drawioXml || drawioSession.value.proposal);
      let validation = await validateDrawioProposal(proposal, executionPlan);
      let repaired = false;

      if (!validation.valid) {
        ({ result, proposal, validation, repaired } = await runDrawioRepairAttempt({
          sessionKey,
          prompt,
          currentXml,
          previousXml: proposal,
          validationError: validation.message,
          inputSourceIds,
          requestToken,
          executionPlan
        }));
      }

      await finalizeDrawioPreviewSession({
        sessionKey,
        requestToken,
        proposal,
        validation,
        model: result.model,
        repaired
      });
    } catch (error) {
      updateDrawioSessionForKey(sessionKey, (session) => {
        if (requestToken !== session.requestToken) {
          return session;
        }

        return {
          ...session,
          generating: false,
          valid: false,
          previewApplied: false,
          previewShowingProposal: false,
          compareShowingOriginal: false,
          repairAvailable: false,
          error: error instanceof Error ? error.message : String(error),
          thinkingText: "",
          statusKey: "drawio.ai.status.invalid",
          statusMessageKey: "drawio.ai.status.invalidMessage"
        };
      });
      deleteRequestTarget(requestToken);
    }
  }

  async function toggleDrawioComparePreview() {
    const session = drawioSession.value;

    if (
      !session.open ||
      session.panelCollapsed ||
      session.mode !== "modify" ||
      !session.previewApplied ||
      !session.valid ||
      !session.proposal
    ) {
      return;
    }

    const nextShowingOriginal = !session.compareShowingOriginal;
    await replaceDrawioPreview(nextShowingOriginal ? session.originalXml : session.proposal);
    drawioSession.value = {
      ...drawioSession.value,
      compareShowingOriginal: nextShowingOriginal,
      previewShowingProposal: !nextShowingOriginal
    };
  }

  async function repairDrawioSession() {
    const session = drawioSession.value;
    if (
      !session.open ||
      session.generating ||
      !session.repairAvailable ||
      !session.proposal.trim() ||
      !session.error.trim()
    ) {
      return;
    }

    const requestToken = ++requestSequence.value;
    const currentXml = session.mode === "modify" ? session.originalXml : "";
    const sessionKey = activeDrawioKey.value;
    if (!sessionKey) {
      return;
    }

    registerRequestTarget(requestToken, "drawio", sessionKey);
    drawioSession.value = {
      ...drawioSession.value,
      panelCollapsed: drawioSession.value.panelCollapsed,
      requiresResolution: false
    };

    try {
      const executionPlan = session.executionPlan ?? await resolveDrawioExecutionPlan("repair");
      const {
        result,
        proposal,
        validation,
        repaired
      } = await runDrawioRepairAttempt({
        sessionKey,
        prompt: session.prompt.trim(),
        currentXml,
        previousXml: session.proposal,
        validationError: session.error,
        inputSourceIds: collectInputSourceIds(session),
        requestToken,
        executionPlan
      });

      await finalizeDrawioPreviewSession({
        sessionKey,
        requestToken,
        proposal,
        validation,
        model: result.model,
        repaired
      });
    } catch (error) {
      updateDrawioSessionForKey(sessionKey, (currentSession) => {
        if (requestToken !== currentSession.requestToken) {
          return currentSession;
        }

        return {
          ...currentSession,
          generating: false,
          valid: false,
          previewApplied: false,
          previewShowingProposal: false,
          compareShowingOriginal: false,
          repairAvailable: false,
          error: error instanceof Error ? error.message : String(error),
          thinkingText: "",
          statusKey: "drawio.ai.status.invalid",
          statusMessageKey: "drawio.ai.status.invalidMessage",
          requestToken
        };
      });
      deleteRequestTarget(requestToken);
    }
  }

  async function applyDrawioSession() {
    if (!drawioSession.value.previewApplied || !drawioSession.value.valid || !drawioSession.value.proposal) {
      return;
    }

    if (!editorStore.drawioHost) {
      return;
    }

    if (drawioSession.value.compareShowingOriginal) {
      await replaceDrawioPreview(drawioSession.value.proposal);
    }

    await editorStore.drawioHost.stageXmlForSave(drawioSession.value.proposal, "ai-apply");
    await releaseSourceIds(collectInputSourceIds(drawioSession.value));
    drawioSession.value = createDefaultDrawioSession();
    appStore.setStatus({
      tone: "success",
      label: t("status.savedBadge"),
      message: t("drawio.ai.status.appliedMessage")
    });
  }

  async function getCurrentMindmapSourceForAi() {
    if (documentStore.snapshot.kind !== "mindmap-file") {
      return "";
    }

    if (editorStore.mindmapHost?.serializeDocument) {
      return String(editorStore.mindmapHost.serializeDocument() ?? "");
    }

    return String(documentStore.snapshot.source ?? "");
  }

  async function getCurrentMindmapMarkdownForAi() {
    const {
      parseMindmapDocumentText,
      serializeMindmapMarkdown
    } = await loadMindmapModule();

    if (documentStore.snapshot.kind !== "mindmap-file") {
      return "";
    }

    if (editorStore.mindmapHost?.serializeMarkdown) {
      return sanitizeAiMindmapMarkdown(editorStore.mindmapHost.serializeMarkdown());
    }

    try {
      return sanitizeAiMindmapMarkdown(
        serializeMindmapMarkdown(parseMindmapDocumentText(documentStore.snapshot.source))
      );
    } catch {
      return "";
    }
  }

  async function getCurrentMindmapDocumentForAi() {
    const { normalizeMindmapDocument } = await loadMindmapModule();

    if (documentStore.snapshot.kind !== "mindmap-file") {
      return null;
    }

    if (editorStore.mindmapHost?.getDocumentData) {
      return cloneMindmapDocument(editorStore.mindmapHost.getDocumentData());
    }

    try {
      return cloneMindmapDocument(normalizeMindmapDocument(JSON.parse(documentStore.snapshot.source)));
    } catch {
      return null;
    }
  }

  async function openMindmapSession(mode?: AiMode) {
    const sessionKey = activeMindmapKey.value;
    if (!sessionKey) {
      return;
    }

    const { isMeaningfulMindmapDocument } = await loadMindmapModule();
    const originalDocument = await getCurrentMindmapDocumentForAi();
    const originalMarkdown = await getCurrentMindmapMarkdownForAi();
    const originalSource = await getCurrentMindmapSourceForAi();
    const nextMode = mode ?? (isMeaningfulMindmapDocument(originalDocument) ? "modify" : "new");
    const existingSession = getMindmapSessionByKey(sessionKey);

    mindmapBoundKey.value = sessionKey;

    if (existingSession?.open) {
      mindmapSession.value = {
        ...markMindmapResolutionIfNeeded({
          ...existingSession,
          open: true,
          panelCollapsed: false,
          mode: mode ?? existingSession.mode,
          originalMarkdown: existingSession.originalMarkdown || originalMarkdown,
          originalSource: existingSession.originalSource || originalSource || documentStore.snapshot.source
        })
      };
      if (mindmapSession.value.previewApplied) {
        const { parseMindmapDocumentText } = await loadMindmapModule();
        if (mindmapSession.value.compareShowingOriginal) {
          await replaceMindmapPreviewDocument(parseMindmapDocumentText(mindmapSession.value.originalSource));
          mindmapSession.value = {
            ...mindmapSession.value,
            previewShowingProposal: false
          };
        } else {
          const previewValidation = await validateMindmapProposal(
            mindmapSession.value.proposal,
            mindmapSession.value.originalSource
              ? parseMindmapDocumentText(mindmapSession.value.originalSource)
              : null
          );
          if (previewValidation.valid && previewValidation.document) {
            await replaceMindmapPreviewDocument(previewValidation.document);
            mindmapSession.value = {
              ...mindmapSession.value,
              previewShowingProposal: true
            };
          }
        }
      }
      return;
    }

    mindmapSession.value = {
      ...createDefaultMindmapSession(),
      open: true,
      panelCollapsed: false,
      mode: nextMode,
      originalMarkdown,
      originalSource: originalSource || documentStore.snapshot.source
    };
  }

  async function closeMindmapSession(options: { restorePreview?: boolean } = {}) {
    const session = mindmapSession.value;
    const sourceIds = collectInputSourceIds(session);
    const { parseMindmapDocumentText } = await loadMindmapModule();

    if (session.generating) {
      requestSequence.value += 1;
      deleteRequestTarget(session.requestToken);
    }

    if (
      options.restorePreview !== false &&
      shouldRestoreVisualSession(session) &&
      session.originalSource &&
      editorStore.mindmapHost
    ) {
      await replaceMindmapPreviewDocument(parseMindmapDocumentText(session.originalSource));
    }

    mindmapSession.value = createDefaultMindmapSession();
    await releaseSourceIds(sourceIds);
  }

  async function collapseMindmapSession() {
    if (!mindmapSession.value.open || mindmapSession.value.panelCollapsed) {
      return true;
    }

    if (mindmapSession.value.requiresResolution) {
      appStore.setStatus({
        tone: "error",
        label: t("status.errorBadge"),
        message: t("ai.navigation.locked")
      });
      return false;
    }

    if (
      mindmapSession.value.originalSource &&
      editorStore.mindmapHost
    ) {
      const { parseMindmapDocumentText } = await loadMindmapModule();
      await replaceMindmapPreviewDocument(parseMindmapDocumentText(mindmapSession.value.originalSource));
    }

    mindmapSession.value = {
      ...mindmapSession.value,
      panelCollapsed: true,
      previewShowingProposal: false
    };
    return true;
  }

  async function validateMindmapProposal(source: string, baseDocument?: unknown | null) {
    const nextMarkdown = sanitizeAiMindmapMarkdown(source);
    const { isMeaningfulMindmapDocument, parseMindmapMarkdownText } = await loadMindmapModule();
    const originalDocument = baseDocument === undefined
      ? await getCurrentMindmapDocumentForAi()
      : baseDocument;

    if (!nextMarkdown) {
      return {
        valid: false,
        message: t("mindmap.ai.error.applyUnavailable"),
        canonicalMarkdown: "",
        document: null
      };
    }

    try {
      const document = parseMindmapMarkdownText(nextMarkdown, originalDocument ?? null);
      if (!isMeaningfulMindmapDocument(document)) {
        return {
          valid: false,
          message: t("mindmap.ai.error.emptyDiagram"),
          canonicalMarkdown: "",
          document: null
        };
      }

      return {
        valid: true,
        message: "",
        canonicalMarkdown: nextMarkdown,
        document
      };
    } catch (error) {
      return {
        valid: false,
        message: error instanceof Error ? error.message : String(error),
        canonicalMarkdown: "",
        document: null
      };
    }
  }

  async function replaceMindmapPreviewDocument(document: unknown) {
    if (!editorStore.mindmapHost) {
      throw new Error(t("mindmap.ai.error.applyUnavailable"));
    }

    editorStore.mindmapHost.replaceDocument(document);
  }

  async function finalizeMindmapPreviewSession(options: {
    sessionKey: string;
    requestToken: number;
    proposal: string;
    validation: Awaited<ReturnType<typeof validateMindmapProposal>>;
    model: string;
    repaired: boolean;
  }) {
    const {
      sessionKey,
      requestToken,
      proposal,
      validation,
      model,
      repaired
    } = options;

    if (validation.valid && !validation.document) {
      throw new Error(t("mindmap.ai.error.applyUnavailable"));
    }

    let shouldProjectProposal = false;

    updateMindmapSessionForKey(sessionKey, (session) => {
      if (requestToken !== session.requestToken) {
        return session;
      }

      shouldProjectProposal = Boolean(validation.valid && !session.panelCollapsed);

      return {
        ...session,
        open: true,
        generating: false,
        valid: validation.valid,
        repaired,
        proposal: validation.valid ? validation.canonicalMarkdown : proposal,
        previewApplied: validation.valid,
        previewShowingProposal: shouldProjectProposal,
        compareShowingOriginal: false,
        repairAvailable: !validation.valid && isRepairableProposalFailure(proposal, validation.message),
        thinkingText: "",
        hasStreamedContent: Boolean((validation.valid ? validation.canonicalMarkdown : proposal).trim()),
        error: validation.valid ? "" : validation.message,
        statusKey: validation.valid ? "mindmap.ai.status.valid" : "mindmap.ai.status.invalid",
        statusMessageKey: validation.valid
          ? "mindmap.ai.status.validMessage"
          : "mindmap.ai.status.invalidMessage",
        requiresResolution: !session.panelCollapsed,
        model
      };
    });
    deleteRequestTarget(requestToken);

    if (!shouldProjectProposal || activeMindmapKey.value !== sessionKey || !validation.document) {
      return;
    }

    const activeSession = getMindmapSessionByKey(sessionKey);
    if (!activeSession?.open || activeSession.panelCollapsed || !activeSession.valid) {
      return;
    }

    await replaceMindmapPreviewDocument(validation.document);
  }

  async function runMindmapRepairAttempt(options: {
    sessionKey: string;
    prompt: string;
    currentMarkdown: string;
    previousMarkdown: string;
    validationError: string;
    inputSourceIds: string[];
    requestToken: number;
    originalDocument: unknown | null;
  }) {
    updateMindmapSessionForKey(options.sessionKey, (session) => ({
      ...session,
      open: true,
      panelCollapsed: session.panelCollapsed,
      generating: true,
      valid: false,
      proposal: "",
      previewApplied: false,
      previewShowingProposal: false,
      compareShowingOriginal: false,
      repairAvailable: false,
      thinkingText: "",
      hasStreamedContent: false,
      error: "",
      statusKey: "mindmap.ai.status.repairing",
      statusMessageKey: "mindmap.ai.status.repairingMessage",
      requiresResolution: false,
      requestToken: options.requestToken
    }));

    const repairPayload = buildAiMindmapRequestPayload({
      prompt: options.prompt,
      mode: (getMindmapSessionByKey(options.sessionKey)?.mode ?? "modify") === "modify" ? "merge" : "new",
      currentMarkdown: options.currentMarkdown,
      previousMarkdown: options.previousMarkdown,
      validationError: options.validationError,
      inputSourceIds: options.inputSourceIds,
      requestToken: options.requestToken
    });
    const result = await generateAiMindmapStream(repairPayload);
    const proposal = sanitizeAiMindmapMarkdown(result.mindmapMarkdown || getMindmapSessionByKey(options.sessionKey)?.proposal || "");
    const validation = await validateMindmapProposal(proposal, options.originalDocument);

    return {
      result,
      proposal,
      validation,
      repaired: true
    };
  }

  async function generateMindmapSession() {
    if (!isConfigured.value) {
      mindmapSession.value = {
        ...mindmapSession.value,
        valid: false,
        proposal: "",
        previewApplied: false,
        compareShowingOriginal: false,
        repairAvailable: false,
        thinkingText: "",
        hasStreamedContent: false,
        error: t("mindmap.ai.error.settingsIncomplete"),
        statusKey: "mindmap.ai.status.invalid",
        statusMessageKey: "mindmap.ai.status.invalidMessage"
      };
      return;
    }

    const prompt = mindmapSession.value.prompt.trim();
    const inputSourceIds = collectInputSourceIds(mindmapSession.value);
    if (!prompt && !inputSourceIds.length) {
      mindmapSession.value = {
        ...mindmapSession.value,
        valid: false,
        proposal: "",
        previewApplied: false,
        compareShowingOriginal: false,
        repairAvailable: false,
        thinkingText: "",
        hasStreamedContent: false,
        error: t("mindmap.ai.error.emptyPrompt"),
        statusKey: "mindmap.ai.status.invalid",
        statusMessageKey: "mindmap.ai.status.invalidMessage"
      };
      return;
    }

    await ensureStreamListener();
    const { isMeaningfulMindmapDocument, parseMindmapDocumentText } = await loadMindmapModule();
    const currentMarkdown = mindmapSession.value.mode === "modify"
      ? mindmapSession.value.originalMarkdown
      : "";
    const originalSource = mindmapSession.value.originalSource;
    const originalDocument = originalSource ? parseMindmapDocumentText(originalSource) : null;
    if (mindmapSession.value.mode === "modify" && !isMeaningfulMindmapDocument(originalDocument)) {
      mindmapSession.value = {
        ...mindmapSession.value,
        valid: false,
        proposal: "",
        previewApplied: false,
        compareShowingOriginal: false,
        repairAvailable: false,
        thinkingText: "",
        hasStreamedContent: false,
        error: t("mindmap.ai.error.mergeUnavailable"),
        statusKey: "mindmap.ai.status.invalid",
        statusMessageKey: "mindmap.ai.status.invalidMessage"
      };
      return;
    }

    const requestToken = ++requestSequence.value;
    const sessionKey = activeMindmapKey.value;
    if (!sessionKey) {
      return;
    }

    registerRequestTarget(requestToken, "mindmap", sessionKey);
    mindmapSession.value = {
      ...mindmapSession.value,
      open: true,
      panelCollapsed: mindmapSession.value.panelCollapsed,
      generating: true,
      error: "",
      prompt,
      proposal: "",
      thinkingText: "",
      hasStreamedContent: false,
      previewApplied: false,
      previewShowingProposal: false,
      compareShowingOriginal: false,
      repairAvailable: false,
      statusKey: "mindmap.ai.status.generating",
      statusMessageKey: "mindmap.ai.status.generatingMessage",
      requiresResolution: false,
      requestToken
    };

    try {
      const firstPayload = buildAiMindmapRequestPayload({
        prompt,
        mode: mindmapSession.value.mode === "modify" ? "merge" : "new",
        currentMarkdown,
        previousMarkdown: null,
        validationError: null,
        inputSourceIds,
        requestToken
      });
      let result = await generateAiMindmapStream(firstPayload);
      let proposal = sanitizeAiMindmapMarkdown(result.mindmapMarkdown || mindmapSession.value.proposal);
      let validation = await validateMindmapProposal(proposal, originalDocument);
      let repaired = false;

      if (!validation.valid) {
        ({ result, proposal, validation, repaired } = await runMindmapRepairAttempt({
          sessionKey,
          prompt,
          currentMarkdown,
          previousMarkdown: proposal,
          validationError: validation.message,
          inputSourceIds,
          requestToken,
          originalDocument
        }));
      }

      await finalizeMindmapPreviewSession({
        sessionKey,
        requestToken,
        proposal,
        validation,
        model: result.model,
        repaired
      });
    } catch (error) {
      updateMindmapSessionForKey(sessionKey, (session) => {
        if (requestToken !== session.requestToken) {
          return session;
        }

        return {
          ...session,
          generating: false,
          valid: false,
          previewApplied: false,
          previewShowingProposal: false,
          compareShowingOriginal: false,
          repairAvailable: false,
          error: error instanceof Error ? error.message : String(error),
          thinkingText: "",
          statusKey: "mindmap.ai.status.invalid",
          statusMessageKey: "mindmap.ai.status.invalidMessage"
        };
      });
      deleteRequestTarget(requestToken);
    }
  }

  async function toggleMindmapComparePreview() {
    const session = mindmapSession.value;

    if (
      !session.open ||
      session.panelCollapsed ||
      session.mode !== "modify" ||
      !session.previewApplied ||
      !session.valid ||
      !session.proposal
    ) {
      return;
    }

    const { parseMindmapDocumentText } = await loadMindmapModule();
    const nextShowingOriginal = !session.compareShowingOriginal;

    if (nextShowingOriginal) {
      await replaceMindmapPreviewDocument(parseMindmapDocumentText(session.originalSource));
    } else {
      const originalDocument = session.originalSource
        ? parseMindmapDocumentText(session.originalSource)
        : null;
      const validation = await validateMindmapProposal(session.proposal, originalDocument);
      if (!validation.valid || !validation.document) {
        throw new Error(validation.message || t("mindmap.ai.error.applyUnavailable"));
      }
      await replaceMindmapPreviewDocument(validation.document);
    }

    mindmapSession.value = {
      ...mindmapSession.value,
      compareShowingOriginal: nextShowingOriginal,
      previewShowingProposal: !nextShowingOriginal
    };
  }

  async function repairMindmapSession() {
    const session = mindmapSession.value;
    if (
      !session.open ||
      session.generating ||
      !session.repairAvailable ||
      !session.proposal.trim() ||
      !session.error.trim()
    ) {
      return;
    }

    const { parseMindmapDocumentText } = await loadMindmapModule();
    const requestToken = ++requestSequence.value;
    const currentMarkdown = session.mode === "modify" ? session.originalMarkdown : "";
    const originalDocument = session.originalSource
      ? parseMindmapDocumentText(session.originalSource)
      : null;
    const sessionKey = activeMindmapKey.value;
    if (!sessionKey) {
      return;
    }

    registerRequestTarget(requestToken, "mindmap", sessionKey);
    mindmapSession.value = {
      ...mindmapSession.value,
      panelCollapsed: mindmapSession.value.panelCollapsed,
      requiresResolution: false
    };

    try {
      const {
        result,
        proposal,
        validation,
        repaired
      } = await runMindmapRepairAttempt({
        sessionKey,
        prompt: session.prompt.trim(),
        currentMarkdown,
        previousMarkdown: session.proposal,
        validationError: session.error,
        inputSourceIds: collectInputSourceIds(session),
        requestToken,
        originalDocument
      });

      await finalizeMindmapPreviewSession({
        sessionKey,
        requestToken,
        proposal,
        validation,
        model: result.model,
        repaired
      });
    } catch (error) {
      updateMindmapSessionForKey(sessionKey, (currentSession) => {
        if (requestToken !== currentSession.requestToken) {
          return currentSession;
        }

        return {
          ...currentSession,
          generating: false,
          valid: false,
          previewApplied: false,
          previewShowingProposal: false,
          compareShowingOriginal: false,
          repairAvailable: false,
          error: error instanceof Error ? error.message : String(error),
          thinkingText: "",
          statusKey: "mindmap.ai.status.invalid",
          statusMessageKey: "mindmap.ai.status.invalidMessage",
          requestToken
        };
      });
      deleteRequestTarget(requestToken);
    }
  }

  async function applyMindmapSession() {
    if (!mindmapSession.value.previewApplied || !mindmapSession.value.valid) {
      return;
    }

    if (!editorStore.mindmapHost) {
      return;
    }

    if (mindmapSession.value.compareShowingOriginal) {
      const { parseMindmapDocumentText } = await loadMindmapModule();
      const originalDocument = mindmapSession.value.originalSource
        ? parseMindmapDocumentText(mindmapSession.value.originalSource)
        : null;
      const validation = await validateMindmapProposal(mindmapSession.value.proposal, originalDocument);
      if (!validation.valid || !validation.document) {
        return;
      }
      await replaceMindmapPreviewDocument(validation.document);
    }

    await documentStore.persistExternalSource(editorStore.mindmapHost.serializeDocument());
    await releaseSourceIds(collectInputSourceIds(mindmapSession.value));
    mindmapSession.value = createDefaultMindmapSession();
    appStore.setStatus({
      tone: "success",
      label: t("status.savedBadge"),
      message: t("mindmap.ai.status.appliedMessage")
    });
  }

  const activeAiRequiresResolution = computed(() => {
    if (activeAiKind.value === "drawio") {
      return drawioSession.value.requiresResolution;
    }

    if (activeAiKind.value === "mindmap") {
      return mindmapSession.value.requiresResolution;
    }

    if (activeAiKind.value === "mermaid") {
      return mermaidSession.value.requiresResolution;
    }

    return false;
  });

  async function openActiveContextualAi() {
    if (activeAiKind.value === "drawio") {
      await openDrawioSession();
      return;
    }

    if (activeAiKind.value === "mindmap") {
      await openMindmapSession();
      return;
    }

    if (activeAiKind.value === "mermaid") {
      await openMermaidInline();
    }
  }

  async function collapseActiveContextualAiPanel() {
    if (activeAiKind.value === "drawio") {
      return await collapseDrawioSession();
    }

    if (activeAiKind.value === "mindmap") {
      return await collapseMindmapSession();
    }

    if (activeAiKind.value === "mermaid") {
      return await collapseMermaidInline();
    }

    return true;
  }

  async function prepareActiveContextualAiForNavigation() {
    if (activeAiRequiresResolution.value) {
      appStore.setStatus({
        tone: "error",
        label: t("status.errorBadge"),
        message: t("ai.navigation.locked")
      });
      return false;
    }

    if (activeAiKind.value === "drawio" && drawioSession.value.open && !drawioSession.value.panelCollapsed) {
      await collapseDrawioSession();
      return true;
    }

    if (activeAiKind.value === "mindmap" && mindmapSession.value.open && !mindmapSession.value.panelCollapsed) {
      await collapseMindmapSession();
      return true;
    }

    if (activeAiKind.value === "mermaid" && mermaidSession.value.open && !mermaidSession.value.panelCollapsed) {
      await collapseMermaidInline();
    }

    return true;
  }

  async function closeActiveContextualAi() {
    if (drawioSession.value.open) {
      await closeDrawioSession();
      return true;
    }

    if (mindmapSession.value.open) {
      await closeMindmapSession();
      return true;
    }

    return await confirmOrCloseMermaidInline({ focusButton: false });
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
    capabilitiesPending,
    capabilitiesError,
    mermaidSession,
    drawioSession,
    mindmapSession,
    shapeLibraryPacks,
    aiSkills,
    drawioAvailableSkills,
    drawioAppliedSkillDescriptors,
    drawioAppliedLibraries,
    drawioSlashSkillSuggestions,
    isConfigured,
    activeAiKind,
    activeAiTriggerState,
    activeAiRequiresResolution,
    hasOpenAiSession,
    mermaidPromptMode,
    drawioPromptMode,
    mindmapPromptMode,
    mermaidDisplayedSource,
    mermaidDiffModel,
    shouldShowMermaidComparePreview,
    hasSavedTokenMask,
    loadSettings,
    saveSettings,
    saveConnectionSettings,
    savePromptTemplates,
    replaceToken,
    clearToken,
    runConnectionTest,
    refreshCapabilityCatalog,
    importCapabilitySkill,
    removeCapabilitySkill,
    setCapabilitySkillEnabled,
    setPromptFamily,
    setPromptMode,
    setDrawioManualSkills,
    clearDrawioManualSkills,
    resolveDrawioExecutionPlan,
    addActiveInputFiles,
    addActiveInputUrl,
    removeActiveInputSource,
    setActiveInputDragActive,
    setActiveInputError,
    clearActiveInputError,
    openActiveContextualAi,
    collapseActiveContextualAiPanel,
    prepareActiveContextualAiForNavigation,
    openMermaidInline,
    closeMermaidInline,
    confirmOrCloseMermaidInline,
    discardMermaidInline,
    reopenMermaidInlinePrompt,
    collapseMermaidInline,
    handleMermaidDraftChange,
    acceptMermaidInline,
    toggleMermaidComparePreview,
    generateMermaidInline,
    repairMermaidInline,
    refreshMermaidPreview,
    closeActiveContextualAi,
    openDrawioSession,
    closeDrawioSession,
    collapseDrawioSession,
    generateDrawioSession,
    repairDrawioSession,
    toggleDrawioComparePreview,
    applyDrawioSession,
    openMindmapSession,
    closeMindmapSession,
    collapseMindmapSession,
    generateMindmapSession,
    repairMindmapSession,
    toggleMindmapComparePreview,
    applyMindmapSession
  };
});
