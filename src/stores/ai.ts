import { computed, ref } from "vue";
import { defineStore, storeToRefs } from "pinia";

import {
  buildUnifiedDiffModel,
  findMermaidSourceStartIndex,
  normalizeAiDrawioXmlProposal,
  resolveAiActionMode,
  sanitizeAiDrawioXml,
  sanitizeAiMermaidText,
  sanitizeAiMindmapMarkdown
} from "@/ai-utils.js";
import {
  filterSlashSkills,
  resolveCapabilityExecutionPlan,
  validateDrawioSemantics
} from "@/services/aiCapabilityService";
import { aiConversationEventName } from "@/shared/constants.js";
import {
  appendAiDebugEvent,
  generateAiDrawioStream,
  generateAiMermaidStream,
  generateAiMindmapStream,
  prepareAiBinarySources,
  prepareAiUrlSource,
  releaseAiInputSources
} from "@/services/aiService";
import {
  appendAiMessage,
  cancelAiRun,
  finalizeAiArtifact,
  startAiRun
} from "@/services/aiConversationService";
import { useAiConversationStore } from "@/stores/aiConversation";
import { listenToDesktopEvent } from "@/services/desktopApi";
import { t } from "@/services/i18n";
import { renderMermaidSvg } from "@/services/mermaidRenderer";
import { useAppStore } from "@/stores/app";
import { useDocumentStore } from "@/stores/document";
import { useEditorStore } from "@/stores/editor";
import { usePreviewStore } from "@/stores/preview";
import { useUiStore } from "@/stores/ui";
import { useAiRuntimeStore } from "@/stores/aiRuntime";
import { createDrawioDriver, createMermaidDriver, createMindmapDriver } from "@/ai-drivers";
import { useAiConfigStore } from "@/stores/aiConfig";
import {
  type ActiveInputSession,
  type AiSessionKind,
  type ConversationTarget,
  type ConversationTargetStage,
  type InputTarget,
  buildAiSessionKey as buildSessionKey,
  buildAiShellScopeKey as buildSessionShellScopeKey,
  useAiSessionStore
} from "@/stores/aiSession";
import {
  createDefaultDrawioSession,
  createDefaultMindmapSession,
  createDefaultMermaidSession,
  TEMP_MERMAID_SESSION_KEY
} from "@/stores/aiShared";
import type {
  AiConversationEvent,
  AiPendingArtifactBaseSource,
  AiPendingArtifactKind,
  AiPendingArtifactState,
  AiExecutionPlanSnapshot,
  AiSkillDescriptor,
  AiMode,
  AiBinarySourceUploadItem,
  AiShellMode,
  AiSessionStage,
  AiTool,
  AiTriggerState,
  AiPromptFamily,
  AiPromptMode,
  DrawioAiSession,
  MermaidInlineAiSession,
  MindmapAiSession
} from "@/types/workbench";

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

function resolveAiToolFromSessionKind(kind: AiSessionKind): AiTool {
  if (kind === "drawio") {
    return "drawio";
  }

  if (kind === "mindmap") {
    return "mindmap";
  }

  return "mermaid";
}

function createPendingArtifactState(
  overrides: Partial<AiPendingArtifactState> = {}
): AiPendingArtifactState {
  return {
    conversationId: "",
    kind: "success",
    content: "",
    validationError: "",
    sourceRunId: "",
    sourceVersionId: "",
    baseSource: "document",
    projectedInFloating: false,
    supersededByRunId: "",
    ...overrides
  };
}

function resolvePendingArtifactKind(valid: boolean, validationError = ""): AiPendingArtifactKind {
  if (valid) {
    return "success";
  }

  return validationError.trim() ? "repairable-error" : "nonrepairable-error";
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
  const uiStore = useUiStore();
  const conversationStore = useAiConversationStore();
  const configStore = useAiConfigStore();
  const sessionStore = useAiSessionStore();
  const {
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
    hasSavedTokenMask
  } = storeToRefs(configStore);
  const {
    requestSequence,
    mermaidSession,
    drawioSession,
    mindmapSession,
    requestTargets,
    conversationTargets,
    mermaidBoundKey,
    drawioBoundKey,
    mindmapBoundKey
  } = storeToRefs(sessionStore);
  const streamListenerReady = ref(false);
  let mermaidValidationHandle: number | null = null;
  let mermaidPreviewHandle: number | null = null;
  const mermaidDriver = createMermaidDriver({
    captureCurrent: () => mermaidSession.value.sourceCode,
    validateProposal: async (content) => {
      const validation = await runMermaidProposalValidation(content);
      return {
        valid: validation.valid,
        message: validation.message,
        canonicalContent: content
      };
    },
    projectPreview: async (content) => {
      await renderMermaidPreviewSurface(content);
    },
    applyProposal: (content) => {
      documentStore.applyProposal(content);
    },
    restoreOriginalIfNeeded: async (content) => {
      previewStore.clearCompare();
      await renderMermaidPreviewSurface(content || documentStore.snapshot.source);
    }
  });
  const drawioDriver = createDrawioDriver({
    captureCurrent: async () => await getCurrentDrawioXmlForAi(),
    validateProposal: async (content) => {
      const validation = await validateDrawioProposal(content);
      return {
        valid: validation.valid,
        message: validation.message,
        canonicalContent: validation.canonicalXml
      };
    },
    projectPreview: async (content) => {
      await replaceDrawioPreview(content);
    },
    applyProposal: async (content) => {
      await editorStore.drawioHost?.stageXmlForSave(content, "ai-apply");
    },
    restoreOriginalIfNeeded: async (content) => {
      await replaceDrawioPreview(content);
      await editorStore.drawioHost?.stageXmlForSave(content, "ai-cancel-revert");
    }
  });
  const mindmapDriver = createMindmapDriver({
    captureCurrent: async () => await getCurrentMindmapMarkdownForAi(),
    validateProposal: async (content) => {
      const validation = await validateMindmapProposal(content);
      return {
        valid: validation.valid,
        message: validation.message,
        canonicalContent: validation.canonicalMarkdown
      };
    },
    projectPreview: async (content) => {
      const validation = await validateMindmapProposal(content);
      if (validation.valid && validation.document) {
        await replaceMindmapPreviewDocument(validation.document);
      }
    },
    applyProposal: async () => {
      await documentStore.persistExternalSource(editorStore.mindmapHost?.serializeDocument() ?? "");
    },
    restoreOriginalIfNeeded: async (content) => {
      const { parseMindmapDocumentText } = await loadMindmapModule();
      await replaceMindmapPreviewDocument(parseMindmapDocumentText(content));
    }
  });

  function createAiDebugTraceId(tool: AiTool, stage: ConversationTargetStage) {
    return `${tool}-${stage}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  }

  async function appendAiDebugTraceEvent(options: {
    traceId?: string | null;
    tool: AiTool;
    stage?: ConversationTargetStage | null;
    event: string;
    payload?: unknown;
    conversationId?: string | null;
    runId?: string | null;
  }) {
    const traceId = String(options.traceId ?? "").trim();
    if (!settings.value.debugLoggingEnabled || !traceId) {
      return false;
    }

    try {
      return await appendAiDebugEvent({
        traceId,
        tool: options.tool,
        stage: options.stage ?? null,
        source: "frontend",
        event: options.event,
        payload: options.payload ?? null,
        conversationId: options.conversationId ?? null,
        runId: options.runId ?? null
      });
    } catch (error) {
      console.warn("ai.debug.append_failed", error);
      return false;
    }
  }

  function resolveAiDebugActionKind(
    session: MermaidInlineAiSession | DrawioAiSession | MindmapAiSession,
    stage: ConversationTargetStage
  ) {
    if (stage === "repair") {
      return "repair";
    }

    const hasExistingProposal = "hasProposal" in session
      ? Boolean(session.hasProposal || session.draft.trim() || session.lastGeneratedDraft.trim())
      : Boolean(session.proposal.trim());

    return session.composerMode === "adjust-pending" || hasExistingProposal || Boolean(session.userMessageId)
      ? "adjust"
      : "generate";
  }

  function resolveActiveDebugDocumentContext() {
    return {
      documentKind: documentStore.snapshot.kind,
      filePath: documentStore.snapshot.path || null
    };
  }

  function resolveGeneratingSessionStage(session: ActiveInputSession): ConversationTargetStage {
    return session.statusKey.includes("repairing") ? "repair" : "generate";
  }

  async function startAiDebugTrace(options: {
    tool: AiTool;
    stage: ConversationTargetStage;
    session: MermaidInlineAiSession | DrawioAiSession | MindmapAiSession;
    inputSourceIds: string[];
  }) {
    const traceId = createAiDebugTraceId(options.tool, options.stage);
    const { documentKind, filePath } = resolveActiveDebugDocumentContext();
    const conversationId = options.session.conversationId || conversationStore.activeConversationId || null;

    await appendAiDebugTraceEvent({
      traceId,
      tool: options.tool,
      stage: options.stage,
      event: "trace_started",
      payload: {
        actionKind: resolveAiDebugActionKind(options.session, options.stage),
        mode: options.session.mode,
        documentKind,
        filePath,
        inputSourceIds: options.inputSourceIds,
        conversationId
      },
      conversationId
    });

    return traceId;
  }

  async function appendRepairRequestedTrace(options: {
    traceId?: string | null;
    tool: AiTool;
    auto: boolean;
    previousRunId?: string | null;
    validationError: string;
    baseSource: AiPendingArtifactBaseSource;
    conversationId?: string | null;
    runId?: string | null;
  }) {
    await appendAiDebugTraceEvent({
      traceId: options.traceId,
      tool: options.tool,
      stage: "repair",
      event: "repair_requested",
      payload: {
        auto: options.auto,
        previousRunId: options.previousRunId ?? null,
        validationError: options.validationError,
        baseSource: options.baseSource
      },
      conversationId: options.conversationId ?? null,
      runId: options.runId ?? null
    });
  }

  async function appendCancelRequestedTrace(options: {
    traceId?: string | null;
    tool: AiTool;
    session: ActiveInputSession;
  }) {
    await appendAiDebugTraceEvent({
      traceId: options.traceId,
      tool: options.tool,
      stage: resolveGeneratingSessionStage(options.session),
      event: "cancel_requested",
      payload: {
        mode: options.session.mode,
        statusKey: options.session.statusKey
      },
      conversationId: options.session.conversationId || null,
      runId: options.session.runId || null
    });
  }

  const activeMermaidKey = computed(() =>
    buildSessionKey(documentStore.snapshot.kind, documentStore.snapshot.path) ?? TEMP_MERMAID_SESSION_KEY
  );
  const activeDrawioKey = computed(() => (
    documentStore.snapshot.kind === "drawio-file"
      ? buildSessionKey(documentStore.snapshot.kind, documentStore.snapshot.path)
      : null
  ));
  const activeMindmapKey = computed(() => (
    documentStore.snapshot.kind === "mindmap-file"
      ? buildSessionKey(documentStore.snapshot.kind, documentStore.snapshot.path)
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
  const activeAiScopeKey = computed(() =>
    buildSessionShellScopeKey(documentStore.snapshot.kind, documentStore.snapshot.path)
  );
  const activePendingArtifact = computed<AiPendingArtifactState | null>(() => {
    return useAiRuntimeStore().activePendingArtifact;
  });

  function createMermaidSessionForDocument() {
    return {
      ...createDefaultMermaidSession(),
      documentPath: documentStore.snapshot.path,
      documentName: documentStore.snapshot.name,
      sourceCode: documentStore.snapshot.source,
      draft: documentStore.snapshot.source
    };
  }

  function getPendingArtifactByScope(scopeKey: string | null) {
    return useAiRuntimeStore().getPendingArtifactByScope(scopeKey);
  }

  function hasActionablePendingArtifact(scopeKey: string | null) {
    return useAiRuntimeStore().hasActionablePendingArtifact(scopeKey);
  }

  function getMermaidSessionByKey(key: string | null) {
    return sessionStore.getMermaidSessionByKey(key);
  }

  function getDrawioSessionByKey(key: string | null) {
    return sessionStore.getDrawioSessionByKey(key);
  }

  function getMindmapSessionByKey(key: string | null) {
    return sessionStore.getMindmapSessionByKey(key);
  }

  function syncSessionCacheFromPendingArtifact(scopeKey: string, pending: AiPendingArtifactState) {
    sessionStore.syncSessionCacheFromPendingArtifact(scopeKey, pending);
  }

  function replaceMermaidSessionForKey(key: string, session: MermaidInlineAiSession) {
    sessionStore.replaceMermaidSessionForKey(key, session);
  }

  function replaceDrawioSessionForKey(key: string, session: DrawioAiSession) {
    sessionStore.replaceDrawioSessionForKey(key, session);
  }

  function replaceMindmapSessionForKey(key: string, session: MindmapAiSession) {
    sessionStore.replaceMindmapSessionForKey(key, session);
  }

  function updateMermaidSessionForKey(
    key: string,
    updater: (session: MermaidInlineAiSession) => MermaidInlineAiSession | null
  ) {
    sessionStore.updateMermaidSessionForKey(key, updater);
  }

  function updateDrawioSessionForKey(
    key: string,
    updater: (session: DrawioAiSession) => DrawioAiSession | null
  ) {
    sessionStore.updateDrawioSessionForKey(key, updater);
  }

  function updateMindmapSessionForKey(
    key: string,
    updater: (session: MindmapAiSession) => MindmapAiSession | null
  ) {
    sessionStore.updateMindmapSessionForKey(key, updater);
  }

  function upsertPendingArtifactForScope(
    scopeKey: string,
    pending: AiPendingArtifactState
  ) {
    const nextPending = createPendingArtifactState(pending);
    useAiRuntimeStore().upsertPendingArtifactForScope(scopeKey, nextPending);
    syncSessionCacheFromPendingArtifact(scopeKey, nextPending);
  }

  function clearPendingArtifactForScope(scopeKey: string | null) {
    useAiRuntimeStore().clearPendingArtifactForScope(scopeKey);
  }

  function clearActivePendingArtifact() {
    useAiRuntimeStore().clearActivePendingArtifact();
  }

  function setPendingArtifactProjectedInFloating(scopeKey: string | null, projected: boolean) {
    useAiRuntimeStore().setPendingArtifactProjectedInFloating(scopeKey, projected);
  }

  function setActivePendingProjectedInFloating(projected: boolean) {
    useAiRuntimeStore().setActivePendingProjectedInFloating(projected);
  }

  function markPendingArtifactSuperseded(scopeKey: string | null, runId: string) {
    useAiRuntimeStore().markPendingArtifactSuperseded(scopeKey, runId);
  }

  function restorePendingArtifactSupersede(scopeKey: string | null, runId: string) {
    useAiRuntimeStore().restorePendingArtifactSupersede(scopeKey, runId);
  }

  function getSessionByTarget(target: InputTarget | null): ActiveInputSession | null {
    return sessionStore.getSessionByTarget(target);
  }

  function updateSessionByTarget(
    target: InputTarget,
    updater: (session: ActiveInputSession) => ActiveInputSession | null
  ) {
    sessionStore.updateSessionByTarget(target, updater);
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
    await sessionStore.releaseInputSourcesForTarget(target);
  }

  async function clearActiveInputSources() {
    return await sessionStore.clearActiveInputSources();
  }

  function getActiveInputTarget(): InputTarget | null {
    return sessionStore.getActiveInputTarget();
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

  function setActiveContextualPrompt(prompt: string) {
    return setActiveInputState((session) => ({
      ...session,
      prompt: String(prompt ?? "")
    }));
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

  async function clearActiveContextualComposer() {
    setActiveContextualPrompt("");
    clearActiveInputError();
    await clearActiveInputSources();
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

  function registerConversationTarget(
    conversationId: string,
    target: ConversationTarget
  ) {
    if (!conversationId.trim()) {
      return;
    }

    conversationTargets.value = {
      ...conversationTargets.value,
      [conversationId]: target
    };
  }

  function deleteConversationTarget(conversationId: string) {
    if (!(conversationId in conversationTargets.value)) {
      return;
    }

    const nextTargets = { ...conversationTargets.value };
    delete nextTargets[conversationId];
    conversationTargets.value = nextTargets;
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

  const activeContextualSession = computed<ActiveInputSession | null>(() => {
    if (activeAiKind.value === "drawio") {
      return drawioSession.value;
    }

    if (activeAiKind.value === "mindmap") {
      return mindmapSession.value;
    }

    if (activeAiKind.value === "mermaid") {
      return mermaidSession.value;
    }

    return null;
  });

  const activeContextualSessionStage = computed<AiSessionStage>(() => getActiveSessionStage());
  const activeContextualComposerState = computed(() => {
    const session = activeContextualSession.value;
    if (!session) {
      return null;
    }

    return {
      prompt: session.prompt,
      inputSources: session.inputSources,
      inputBusy: session.inputBusy,
      inputDragActive: session.inputDragActive,
      inputError: session.inputError,
      composerMode: session.composerMode,
      adjustmentError: session.adjustmentError
    };
  });
  const activeContextualCanCompare = computed(() => {
    if (activeAiKind.value === "mermaid") {
      const session = activeContextualSession.value;
      return Boolean(
        session &&
        session.mode === "modify" &&
        "hasProposal" in session &&
        session.valid &&
        session.hasProposal &&
        session.sourceCode.trim() &&
        session.draft.trim()
      );
    }

    const session = activeContextualSession.value;
    return Boolean(
      session &&
      session.mode === "modify" &&
      "previewApplied" in session &&
      session.previewApplied &&
      session.valid
    );
  });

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

  async function persistConfigSettings(
    overrides: Record<string, unknown> = {},
    options: {
      includeToken?: boolean;
      clearToken?: boolean;
      preserveTokenInput?: boolean;
      successMessage?: string;
    } = {}
  ) {
    return await configStore.persistSettings(overrides, {
      ...options,
      beforeDisable: closeActiveContextualAi
    });
  }

  async function ensureStreamListener() {
    if (streamListenerReady.value) {
      return;
    }

    try {
      await listenToDesktopEvent(aiConversationEventName, (event) => {
        void handleConversationPayload((event as { payload?: unknown })?.payload as AiConversationEvent | undefined);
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

  async function runMermaidProposalValidation(source: string) {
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

  async function renderMermaidPreviewSurface(source: string) {
    const normalizedSource = String(source ?? "");
    if (!normalizedSource.trim()) {
      previewStore.clear();
      return;
    }

    await previewStore.renderMermaid(normalizedSource, appStore.mermaidConfig);
  }

  function resolveMermaidPreviewSource(session: MermaidInlineAiSession) {
    if (
      session.compareShowingOriginal &&
      session.mode === "modify" &&
      session.sourceCode.trim()
    ) {
      return session.sourceCode;
    }

    return session.draft;
  }

  async function refreshMermaidPreview() {
    if (!documentStore.isMermaidDocument) {
      previewStore.clear();
      return;
    }

    if (mermaidSession.value.open && !mermaidSession.value.panelCollapsed) {
      previewStore.clearCompare();
      await mermaidDriver.projectPreview(resolveMermaidPreviewSource(mermaidSession.value));
      return;
    }

    await mermaidDriver.restoreOriginalIfNeeded(documentStore.snapshot.source);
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

      const validation = await mermaidDriver.validateProposal(nextDraft);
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

  async function handleConversationPayload(payload?: AiConversationEvent) {
    if (!payload?.conversationId) {
      return;
    }

    const target = conversationTargets.value[payload.conversationId] ?? null;
    if (!target) {
      return;
    }

    const inputTarget: InputTarget = {
      kind: target.kind,
      key: target.key
    };
    const session = getSessionByTarget(inputTarget);
    if (!session) {
      if (
        payload.eventType === "run_completed" ||
        payload.eventType === "run_failed" ||
        payload.eventType === "run_cancelled"
      ) {
        deleteConversationTarget(payload.conversationId);
      }
      return;
    }

    if (payload.eventType === "run_started") {
      updateSessionByTarget(inputTarget, (currentSession) => ({
        ...currentSession,
        conversationId: payload.conversationId,
        runId: payload.runId
      }));
      return;
    }

    if (payload.eventType === "delta_reasoning") {
      const chunk = String(payload.text ?? "");
      if (!chunk) {
        return;
      }

      updateSessionByTarget(inputTarget, (currentSession) => {
        if (currentSession.hasStreamedContent) {
          return currentSession;
        }

        return {
          ...currentSession,
          thinkingText: `${currentSession.thinkingText}${chunk}`
        };
      });
      return;
    }

    if (payload.eventType === "delta_content") {
      const chunk = String(payload.text ?? "");
      if (!chunk) {
        return;
      }

      if (target.kind === "mermaid") {
        handleMermaidStreamChunk(target.key, chunk);
        return;
      }

      if (target.kind === "drawio") {
        updateDrawioSessionForKey(target.key, (currentSession) => ({
          ...currentSession,
          proposal: `${currentSession.proposal}${chunk}`,
          thinkingText: "",
          hasStreamedContent: true,
          requiresResolution: false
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
      return;
    }

    if (payload.eventType === "run_failed" || payload.eventType === "run_cancelled") {
      const errorMessage = String(payload.error ?? "");
      const partialText = String(payload.text ?? "");

      if (target.kind === "mermaid") {
        updateMermaidSessionForKey(target.key, (currentSession) => {
          const nextDraft = partialText.trim()
            ? sanitizeAiMermaidText(partialText)
            : currentSession.draft;
          return {
            ...currentSession,
            generating: false,
            draft: nextDraft,
            hasProposal: Boolean(nextDraft.trim()),
            hasUnacceptedChanges: nextDraft !== currentSession.sourceCode,
            hasStreamedContent: Boolean(nextDraft.trim()),
            thinkingText: "",
            error: errorMessage,
            lastValidationError: errorMessage,
            statusKey: "ai.status.invalid",
            statusMessageKey: "ai.status.invalidMessage"
          };
        });
      } else if (target.kind === "drawio") {
        updateDrawioSessionForKey(target.key, (currentSession) => ({
          ...currentSession,
          generating: false,
          proposal: partialText || currentSession.proposal,
          previewApplied: false,
          previewShowingProposal: false,
          compareShowingOriginal: false,
          repairAvailable: isRepairableProposalFailure(partialText || currentSession.proposal, errorMessage),
          hasStreamedContent: Boolean((partialText || currentSession.proposal).trim()),
          thinkingText: "",
          error: errorMessage,
          statusKey: "drawio.ai.status.invalid",
          statusMessageKey: "drawio.ai.status.invalidMessage"
        }));
      } else {
        updateMindmapSessionForKey(target.key, (currentSession) => ({
          ...currentSession,
          generating: false,
          proposal: partialText || currentSession.proposal,
          previewApplied: false,
          previewShowingProposal: false,
          compareShowingOriginal: false,
          repairAvailable: isRepairableProposalFailure(partialText || currentSession.proposal, errorMessage),
          hasStreamedContent: Boolean((partialText || currentSession.proposal).trim()),
          thinkingText: "",
          error: errorMessage,
          statusKey: "mindmap.ai.status.invalid",
          statusMessageKey: "mindmap.ai.status.invalidMessage"
        }));
      }

      await conversationStore.refreshConversationDetail(payload.conversationId);
      deleteConversationTarget(payload.conversationId);
      return;
    }

    if (payload.eventType === "run_completed") {
      deleteConversationTarget(payload.conversationId);
    }
  }

  async function loadSettings() {
    await configStore.loadSettingsAndCapabilities();
  }

  async function refreshCapabilityCatalog(tool?: "drawio" | "mermaid" | "mindmap") {
    await configStore.refreshCapabilityCatalog(tool);
  }

  async function importCapabilitySkill(packagePath: string) {
    return await configStore.importCapabilitySkill(packagePath);
  }

  async function removeCapabilitySkill(tool: "drawio" | "mermaid" | "mindmap", skillId: string) {
    await configStore.removeCapabilitySkill(tool, skillId);
  }

  async function setCapabilitySkillEnabled(
    tool: "drawio" | "mermaid" | "mindmap",
    skillId: string,
    enabled: boolean
  ) {
    return await configStore.setCapabilitySkillEnabled(tool, skillId, enabled);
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

  async function resolveDrawioExecutionPlan(
    stage: "generate" | "repair" = "generate",
    debugTraceId?: string | null
  ) {
    await refreshCapabilityCatalog("drawio");
    const session = drawioSession.value;
    await appendAiDebugTraceEvent({
      traceId: debugTraceId,
      tool: "drawio",
      stage,
      event: "execution_plan_requested",
      payload: {
        prompt: session.prompt.trim(),
        mode: session.mode,
        inputSourceIds: collectInputSourceIds(session),
        manualSkillIds: session.manualSkillIds
      },
      conversationId: session.conversationId || null,
      runId: session.runId || null
    });
    const result = await resolveCapabilityExecutionPlan({
      tool: "drawio",
      prompt: session.prompt.trim(),
      mode: session.mode,
      inputSourceIds: collectInputSourceIds(session),
      manualSkillIds: session.manualSkillIds,
      executionStage: stage,
      debugTraceId: debugTraceId ?? null
    });
    await appendAiDebugTraceEvent({
      traceId: debugTraceId,
      tool: "drawio",
      stage,
      event: "execution_plan_resolved",
      payload: {
        executionPlanId: result.executionPlanId,
        snapshotHash: result.snapshotHash,
        selectedSkillIds: result.selectedSkillIds,
        selectedLibraryIds: result.selectedLibraryIds,
        selectionMode: result.selectionMode,
        reason: result.reason
      },
      conversationId: session.conversationId || null,
      runId: session.runId || null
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
    ).slice(0, 3);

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
    await persistConfigSettings(
      {},
      {
        includeToken: true,
        successMessage: t("status.settingsSaved")
      }
    );
  }

  async function saveConnectionSettings(options: { includeToken?: boolean } = {}) {
    return await persistConfigSettings(
      {},
      {
        includeToken: options.includeToken,
        preserveTokenInput: !options.includeToken,
        successMessage: t("settings.status.connectionSaved")
      }
    );
  }

  async function savePromptTemplates(_family: AiPromptFamily) {
    return await persistConfigSettings(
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

    return await persistConfigSettings(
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

    return await persistConfigSettings(
      {},
      {
        includeToken: true,
        clearToken: true,
        successMessage: t("settings.status.tokenCleared")
      }
    );
  }

  async function runConnectionTest() {
    await configStore.runConnectionTest();
  }

  function setPromptFamily(family: AiPromptFamily) {
    configStore.setPromptFamily(family);
  }

  function setPromptMode(family: AiPromptFamily, mode: AiPromptMode) {
    configStore.setPromptMode(family, mode);
  }

  async function openMermaidInline(mode?: AiMode) {
    const nextMode = mode ?? resolveAiActionMode(documentStore.snapshot.source);
    const sessionKey = activeMermaidKey.value ?? TEMP_MERMAID_SESSION_KEY;
    const existingSession = getMermaidSessionByKey(sessionKey);
    const existingStage = existingSession ? resolveMermaidSessionStage(existingSession) : "idle";
    clearMermaidValidationTimer();
    clearMermaidPreviewTimer();

    mermaidBoundKey.value = sessionKey;

    if (
      existingSession &&
      (
        existingSession.open ||
        existingStage !== "idle"
      )
    ) {
      mermaidSession.value = {
        ...markMermaidResolutionIfNeeded({
          ...existingSession,
          open: true,
          panelCollapsed: false,
          mode: mode ?? existingSession.mode,
          documentPath: documentStore.snapshot.path,
          documentName: documentStore.snapshot.name,
          sourceCode: documentStore.snapshot.source,
          hasUnacceptedChanges: Boolean(existingSession.draft.trim()) &&
            existingSession.draft !== documentStore.snapshot.source,
          conversationId: existingSession.conversationId || conversationStore.activeConversationId
        })
      };
      setActivePendingProjectedInFloating(
        Boolean(mermaidSession.value.valid && mermaidSession.value.hasProposal)
      );
      await refreshMermaidPreview();
      return;
    }

    mermaidSession.value = {
      ...createMermaidSessionForDocument(),
      open: true,
      mode: nextMode,
      panelCollapsed: false,
      conversationId: conversationStore.activeConversationId
    };

    await refreshMermaidPreview();
  }

  async function closeMermaidInline(options: { restorePreview?: boolean; recordOutcome?: boolean } = {}) {
    clearMermaidValidationTimer();
    clearMermaidPreviewTimer();
    const currentSession = mermaidSession.value;
    const sourceIds = collectInputSourceIds(currentSession);
    if (currentSession.generating) {
      requestSequence.value += 1;
      deleteRequestTarget(currentSession.requestToken);
      if (currentSession.runId) {
        await appendCancelRequestedTrace({
          traceId: currentSession.debugTraceId,
          tool: "mermaid",
          session: currentSession
        });
        await cancelAiRun({ runId: currentSession.runId });
      }
    } else if (
      options.recordOutcome !== false &&
      currentSession.conversationId &&
      (currentSession.hasProposal || currentSession.error.trim())
    ) {
      await appendFloatingOutcomeTrace(currentSession.conversationId, "closed_without_apply");
    }
    clearActivePendingArtifact();
    setActivePendingProjectedInFloating(false);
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
    if (mermaidSession.value.generating) {
      return;
    }

    mermaidSession.value = {
      ...markMermaidResolutionIfNeeded({
        ...mermaidSession.value,
        open: true,
        panelCollapsed: false,
        composerMode: "adjust-pending",
        adjustmentError: ""
      })
    };
    setActivePendingProjectedInFloating(Boolean(mermaidSession.value.valid && mermaidSession.value.hasProposal));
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
    setActivePendingProjectedInFloating(false);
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
      composerMode: "default",
      adjustmentError: "",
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

    const { useAiRuntimeStore } = await import("@/stores/aiRuntime");
    useAiRuntimeStore().clearRestoreUndo();
    await mermaidDriver.applyProposal(proposal);
    await appendFloatingOutcomeTrace(mermaidSession.value.conversationId, "artifact_applied");
    await closeMermaidInline({ restorePreview: false, recordOutcome: false });
    appStore.setStatus({
      tone: "success",
      label: t("status.savedBadge"),
      message: t("ai.status.appliedMessage")
    });
  }

  async function toggleMermaidComparePreview() {
    if (
      mermaidSession.value.mode !== "modify" ||
      !mermaidSession.value.valid ||
      !mermaidSession.value.hasProposal ||
      !mermaidSession.value.sourceCode.trim() ||
      !mermaidSession.value.draft.trim()
    ) {
      return;
    }

    mermaidSession.value = {
      ...mermaidSession.value,
      open: true,
      panelCollapsed: false,
      compareShowingOriginal: !mermaidSession.value.compareShowingOriginal
    };
    await refreshMermaidPreview();
  }

  async function ensureActiveConversationIdForCurrentFile() {
    const detail = await conversationStore.ensureActiveFileConversations();
    return detail?.conversation.id ?? conversationStore.activeConversationId;
  }

  function shouldPreservePendingSuccess(
    pending: AiPendingArtifactState | null,
    baseSource: AiPendingArtifactBaseSource,
    valid: boolean
  ) {
    return Boolean(
      pending &&
        pending.kind === "success" &&
        baseSource === "pending-artifact" &&
        !valid
    );
  }

  function buildPendingArtifactForResult(options: {
    conversationId: string;
    runId: string;
    versionId?: string | null;
    valid: boolean;
    content: string;
    validationError: string;
    baseSource: AiPendingArtifactBaseSource;
    projectedInFloating?: boolean;
  }) {
    return useAiRuntimeStore().buildPendingArtifactForResult(options);
  }

  function getPendingArtifactBaseForStage(
    scopeKey: string | null,
    stage: "generate" | "repair"
  ) {
    return useAiRuntimeStore().getPendingArtifactBaseForStage(scopeKey, stage);
  }

  async function runFloatingConversationRequest(options: {
    kind: AiSessionKind;
    key: string;
    stage: ConversationTargetStage;
    debugTraceId?: string | null;
    prompt: string;
    inputSourceIds: string[];
    currentContent: string;
    previousContent: string | null;
    validationError: string | null;
    executionPlan?: AiExecutionPlanSnapshot | null;
    userMessageId?: string | null;
  }) {
    await ensureStreamListener();
    const conversationId = await ensureActiveConversationIdForCurrentFile();
    if (!conversationId) {
      throw new Error("AI conversation is unavailable for the current file.");
    }

    const userMessageId = options.userMessageId?.trim()
      ? options.userMessageId.trim()
      : (
          await appendAiMessage({
            conversationId,
            role: "user",
            text: options.prompt,
            inputSourceIds: options.inputSourceIds
          })
        ).id;

    registerConversationTarget(conversationId, {
      kind: options.kind,
      key: options.key,
      stage: options.stage
    });

    try {
      const run = await startAiRun({
        conversationId,
        userMessageId,
        mergeMode: resolveAiActionMode(options.currentContent) === "modify",
        currentContent: options.currentContent,
        previousContent: options.previousContent,
        validationError: options.validationError,
        shellMode: "floating",
        runtimeProfileOverride: settings.value.runtimeProfile,
        executionPlanId: options.executionPlan?.executionPlanId ?? null,
        executionSnapshotHash: options.executionPlan?.snapshotHash ?? null,
        executionStage: options.stage,
        debugTraceId: options.debugTraceId ?? null
      });

      await conversationStore.refreshConversationDetail(conversationId);
      return {
        conversationId,
        userMessageId,
        run
      };
    } catch (error) {
      deleteConversationTarget(conversationId);
      throw error;
    }
  }

  async function finalizeFloatingConversationArtifact(options: {
    conversationId: string;
    runId: string;
    debugTraceId?: string | null;
    tool: AiTool;
    stage?: ConversationTargetStage | null;
    content: string;
    canonicalContent: string;
    valid: boolean;
    validationError: string;
  }) {
    await appendAiDebugTraceEvent({
      traceId: options.debugTraceId,
      tool: options.tool,
      stage: options.stage ?? null,
      event: "artifact_finalized",
      payload: {
        phase: "requested",
        valid: options.valid,
        validationError: options.validationError,
        contentChars: options.content.length,
        canonicalContentChars: options.canonicalContent.length
      },
      conversationId: options.conversationId,
      runId: options.runId
    });
    const version = await finalizeAiArtifact({
      conversationId: options.conversationId,
      runId: options.runId,
      content: options.content,
      canonicalContent: options.canonicalContent,
      valid: options.valid,
      validationError: options.validationError,
      apply: false
    });
    await appendAiDebugTraceEvent({
      traceId: options.debugTraceId,
      tool: options.tool,
      stage: options.stage ?? null,
      event: "artifact_finalized",
      payload: {
        phase: "completed",
        versionId: version.id,
        valid: version.valid,
        applied: version.applied
      },
      conversationId: options.conversationId,
      runId: options.runId
    });
    await conversationStore.refreshConversationDetail(options.conversationId);
    return version;
  }

  async function appendFloatingOutcomeTrace(conversationId: string, text: string) {
    if (!conversationId.trim() || !text.trim()) {
      return;
    }

    await appendAiMessage({
      conversationId,
      role: "system",
      text
    });
    await conversationStore.refreshConversationDetail(conversationId);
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
    const requestToken = ++requestSequence.value;
    const sessionKey = activeMermaidKey.value ?? TEMP_MERMAID_SESSION_KEY;
    const scopeKey = activeAiScopeKey.value;
    const baseInfo = getPendingArtifactBaseForStage(scopeKey, "generate");
    const basePendingArtifact = baseInfo.pendingArtifact;
    const baseSource = baseInfo.baseSource;
    const preservePendingSuccess = Boolean(
      basePendingArtifact &&
      basePendingArtifact.kind === "success" &&
      baseSource === "pending-artifact"
    );
    const traceId = await startAiDebugTrace({
      tool: "mermaid",
      stage: baseInfo.effectiveStage,
      session: mermaidSession.value,
      inputSourceIds
    });
    const sourceCode = mermaidSession.value.sourceCode;
    const currentContent =
      mermaidSession.value.mode === "modify"
        ? (baseSource === "pending-artifact" && basePendingArtifact
            ? basePendingArtifact.content
            : sourceCode)
        : "";
    let supersedingRunId = "";
    mermaidSession.value = {
      ...mermaidSession.value,
      open: true,
      generating: true,
      prompt,
      hasProposal: preservePendingSuccess ? mermaidSession.value.hasProposal : false,
      panelCollapsed: mermaidSession.value.panelCollapsed,
      valid: preservePendingSuccess ? mermaidSession.value.valid : false,
      repaired: false,
      composerMode: "default",
      adjustmentError: "",
      error: "",
      compareShowingOriginal: false,
      streamBuffer: "",
      thinkingText: "",
      hasStreamedContent: preservePendingSuccess ? mermaidSession.value.hasStreamedContent : false,
      statusKey: "ai.status.generating",
      statusMessageKey: "ai.status.generatingMessage",
      lastValidationError: "",
      requiresResolution: false,
      requestToken,
      debugTraceId: traceId
    };
    await refreshMermaidPreview();

    try {
      const firstRunResult = await runFloatingConversationRequest({
        kind: "mermaid",
        key: sessionKey,
        stage: baseInfo.effectiveStage,
        debugTraceId: traceId,
        prompt,
        inputSourceIds,
        currentContent,
        previousContent: baseInfo.effectiveStage === "repair"
          ? basePendingArtifact?.content ?? null
          : null,
        validationError: baseInfo.effectiveStage === "repair"
          ? basePendingArtifact?.validationError ?? null
          : null
      });
      if (basePendingArtifact && baseSource === "pending-artifact") {
        supersedingRunId = firstRunResult.run.id;
        markPendingArtifactSuperseded(scopeKey, firstRunResult.run.id);
      }

      let finalRun = firstRunResult.run;
      let proposal = sanitizeAiMermaidText(firstRunResult.run.artifactCandidate || getMermaidSessionByKey(sessionKey)?.draft || "");
      let validation = await mermaidDriver.validateProposal(proposal);
      let repaired = false;
      if (!validation.valid && isRepairableProposalFailure(proposal, validation.message)) {
        updateMermaidSessionForKey(sessionKey, (session) => ({
          ...session,
          conversationId: firstRunResult.conversationId,
          runId: "",
          userMessageId: firstRunResult.userMessageId,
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
          requiresResolution: false,
          debugTraceId: traceId
        }));

        await appendRepairRequestedTrace({
          traceId,
          tool: "mermaid",
          auto: true,
          previousRunId: firstRunResult.run.id,
          validationError: validation.message,
          baseSource,
          conversationId: firstRunResult.conversationId,
          runId: firstRunResult.run.id
        });

        const repairRunResult = await runFloatingConversationRequest({
          kind: "mermaid",
          key: sessionKey,
          stage: "repair",
          debugTraceId: traceId,
          prompt,
          inputSourceIds,
          currentContent,
          previousContent: proposal,
          validationError: validation.message,
          userMessageId: firstRunResult.userMessageId
        });
        finalRun = repairRunResult.run;
        proposal = sanitizeAiMermaidText(repairRunResult.run.artifactCandidate || getMermaidSessionByKey(sessionKey)?.draft || "");
        validation = await mermaidDriver.validateProposal(proposal);
        repaired = true;

      }

      const finalizedVersion = await finalizeFloatingConversationArtifact({
        conversationId: firstRunResult.conversationId,
        runId: finalRun.id,
        debugTraceId: traceId,
        tool: "mermaid",
        stage: repaired ? "repair" : baseInfo.effectiveStage,
        content: proposal,
        canonicalContent: proposal,
        valid: validation.valid,
        validationError: validation.valid ? "" : validation.message
      });

      if (shouldPreservePendingSuccess(basePendingArtifact, baseSource, validation.valid)) {
        restorePendingArtifactSupersede(scopeKey, supersedingRunId);
        updateMermaidSessionForKey(sessionKey, (session) => {
          if (requestToken !== session.requestToken) {
            return session;
          }

          const restoredDraft = basePendingArtifact?.content || session.draft;
          return {
            ...session,
            conversationId: firstRunResult.conversationId,
            runId: finalRun.id,
            userMessageId: firstRunResult.userMessageId,
            open: true,
            generating: false,
            valid: true,
            repaired,
            draft: restoredDraft,
            hasProposal: Boolean(restoredDraft.trim()),
            hasUnacceptedChanges: Boolean(restoredDraft.trim()) && restoredDraft !== sourceCode,
            composerMode: "adjust-pending",
            adjustmentError: validation.message,
            compareShowingOriginal: false,
            streamBuffer: "",
            thinkingText: "",
            hasStreamedContent: true,
            error: "",
            statusKey: "ai.status.valid",
            statusMessageKey: "ai.status.validMessage",
            lastValidationError: "",
            lastGeneratedDraft: restoredDraft,
            requiresResolution: !session.panelCollapsed,
            model: finalRun.model,
            debugTraceId: traceId
          };
        });
        if (activeMermaidKey.value === sessionKey) {
          setActivePendingProjectedInFloating(true);
          await refreshMermaidPreview();
        }
        return;
      }

      updateMermaidSessionForKey(sessionKey, (session) => {
        if (requestToken !== session.requestToken) {
          return session;
        }

        return {
          ...session,
          conversationId: firstRunResult.conversationId,
          runId: finalRun.id,
          userMessageId: firstRunResult.userMessageId,
          open: true,
          generating: false,
          valid: validation.valid,
          repaired,
          composerMode: "default",
          adjustmentError: "",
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
          model: finalRun.model,
          debugTraceId: traceId
        };
      });
      upsertPendingArtifactForScope(
        scopeKey,
        buildPendingArtifactForResult({
          conversationId: firstRunResult.conversationId,
          runId: finalRun.id,
          versionId: finalizedVersion.id,
          valid: validation.valid,
          content: proposal || getMermaidSessionByKey(sessionKey)?.draft || "",
          validationError: validation.valid ? "" : validation.message,
          baseSource,
          projectedInFloating: Boolean(activeMermaidKey.value === sessionKey && !mermaidSession.value.panelCollapsed)
        })
      );
      setActivePendingProjectedInFloating(Boolean(activeMermaidKey.value === sessionKey && !mermaidSession.value.panelCollapsed));
      if (activeMermaidKey.value === sessionKey) {
        await refreshMermaidPreview();
      }
    } catch (error) {
      restorePendingArtifactSupersede(scopeKey, supersedingRunId);
      updateMermaidSessionForKey(sessionKey, (session) => {
        if (requestToken !== session.requestToken) {
          return session;
        }

        if (preservePendingSuccess) {
          const restoredDraft = basePendingArtifact?.content || session.draft;
          return {
            ...session,
            generating: false,
            draft: restoredDraft,
            hasProposal: Boolean(restoredDraft.trim()),
            hasUnacceptedChanges: Boolean(restoredDraft.trim()) && restoredDraft !== sourceCode,
            compareShowingOriginal: false,
            composerMode: "adjust-pending",
            adjustmentError: error instanceof Error ? error.message : String(error),
            error: "",
            statusKey: "ai.status.valid",
            statusMessageKey: "ai.status.validMessage",
            lastValidationError: "",
            lastGeneratedDraft: restoredDraft,
            requiresResolution: !session.panelCollapsed,
            debugTraceId: traceId
          };
        }

        return {
          ...session,
          generating: false,
          panelCollapsed: session.panelCollapsed,
          composerMode: "default",
          adjustmentError: "",
          thinkingText: "",
          compareShowingOriginal: false,
          error: error instanceof Error ? error.message : String(error),
          statusKey: "ai.status.invalid",
          statusMessageKey: "ai.status.invalidMessage",
          debugTraceId: traceId
        };
      });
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
    const requestToken = ++requestSequence.value;
    const sessionKey = activeMermaidKey.value ?? TEMP_MERMAID_SESSION_KEY;
    const scopeKey = activeAiScopeKey.value;
    const baseInfo = getPendingArtifactBaseForStage(scopeKey, "repair");
    const basePendingArtifact = baseInfo.pendingArtifact;
    const traceId = await startAiDebugTrace({
      tool: "mermaid",
      stage: "repair",
      session: mermaidSession.value,
      inputSourceIds
    });
    const sourceCode = mermaidSession.value.sourceCode;
    let supersedingRunId = "";
    mermaidSession.value = {
      ...mermaidSession.value,
      generating: true,
      panelCollapsed: mermaidSession.value.panelCollapsed,
      composerMode: "default",
      adjustmentError: "",
      error: "",
      compareShowingOriginal: false,
      streamBuffer: "",
      thinkingText: "",
      hasStreamedContent: false,
      statusKey: "ai.status.repairing",
      statusMessageKey: "ai.status.repairingMessage",
      requiresResolution: false,
      requestToken,
      debugTraceId: traceId
    };
    await refreshMermaidPreview();

    try {
      await appendRepairRequestedTrace({
        traceId,
        tool: "mermaid",
        auto: false,
        previousRunId: mermaidSession.value.runId || null,
        validationError: basePendingArtifact?.validationError || validationError,
        baseSource: baseInfo.baseSource,
        conversationId: mermaidSession.value.conversationId || null,
        runId: mermaidSession.value.runId || null
      });

      const repairRunResult = await runFloatingConversationRequest({
        kind: "mermaid",
        key: sessionKey,
        stage: "repair",
        debugTraceId: traceId,
        prompt,
        inputSourceIds,
        currentContent: mermaidSession.value.mode === "modify" ? sourceCode : "",
        previousContent: basePendingArtifact?.content || previousCode,
        validationError: basePendingArtifact?.validationError || validationError,
        userMessageId: mermaidSession.value.userMessageId || null
      });
      if (basePendingArtifact) {
        supersedingRunId = repairRunResult.run.id;
        markPendingArtifactSuperseded(scopeKey, repairRunResult.run.id);
      }
      const proposal = sanitizeAiMermaidText(repairRunResult.run.artifactCandidate || getMermaidSessionByKey(sessionKey)?.draft || "");
      const validation = await mermaidDriver.validateProposal(proposal);

      const finalizedVersion = await finalizeFloatingConversationArtifact({
        conversationId: repairRunResult.conversationId,
        runId: repairRunResult.run.id,
        debugTraceId: traceId,
        tool: "mermaid",
        stage: "repair",
        content: proposal,
        canonicalContent: proposal,
        valid: validation.valid,
        validationError: validation.valid ? "" : validation.message
      });

      updateMermaidSessionForKey(sessionKey, (session) => {
        if (requestToken !== session.requestToken) {
          return session;
        }

        return {
          ...session,
          conversationId: repairRunResult.conversationId,
          runId: repairRunResult.run.id,
          userMessageId: repairRunResult.userMessageId,
          generating: false,
          valid: validation.valid,
          repaired: true,
          composerMode: "default",
          adjustmentError: "",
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
          model: repairRunResult.run.model,
          debugTraceId: traceId
        };
      });
      upsertPendingArtifactForScope(
        scopeKey,
        buildPendingArtifactForResult({
          conversationId: repairRunResult.conversationId,
          runId: repairRunResult.run.id,
          versionId: finalizedVersion.id,
          valid: validation.valid,
          content: proposal || getMermaidSessionByKey(sessionKey)?.draft || "",
          validationError: validation.valid ? "" : validation.message,
          baseSource: baseInfo.baseSource,
          projectedInFloating: Boolean(activeMermaidKey.value === sessionKey && !mermaidSession.value.panelCollapsed)
        })
      );
      setActivePendingProjectedInFloating(Boolean(activeMermaidKey.value === sessionKey && !mermaidSession.value.panelCollapsed));
      if (activeMermaidKey.value === sessionKey) {
        await refreshMermaidPreview();
      }
    } catch (error) {
      restorePendingArtifactSupersede(scopeKey, supersedingRunId);
      updateMermaidSessionForKey(sessionKey, (session) => {
        if (requestToken !== session.requestToken) {
          return session;
        }

        return {
          ...session,
          generating: false,
          panelCollapsed: session.panelCollapsed,
          composerMode: "default",
          adjustmentError: "",
          compareShowingOriginal: false,
          error: error instanceof Error ? error.message : String(error),
          statusKey: "ai.status.invalid",
          statusMessageKey: "ai.status.invalidMessage",
          debugTraceId: traceId
        };
      });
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
    const existingStage = existingSession ? resolveDrawioSessionStage(existingSession) : "idle";

    drawioBoundKey.value = sessionKey;

    if (
      existingSession &&
      (
        existingSession.open ||
        existingStage !== "idle"
      )
    ) {
      drawioSession.value = {
        ...markDrawioResolutionIfNeeded({
          ...existingSession,
          open: true,
          panelCollapsed: false,
          mode: mode ?? existingSession.mode,
          originalXml: existingSession.originalXml || currentXml,
          conversationId: existingSession.conversationId || conversationStore.activeConversationId
        })
      };
      if (drawioSession.value.previewApplied) {
        if (drawioSession.value.compareShowingOriginal) {
          await drawioDriver.projectPreview(drawioSession.value.originalXml);
          drawioSession.value = {
            ...drawioSession.value,
            previewShowingProposal: false
          };
        } else {
          await drawioDriver.projectPreview(drawioSession.value.proposal);
          drawioSession.value = {
            ...drawioSession.value,
            previewShowingProposal: true
          };
        }
        setActivePendingProjectedInFloating(true);
      } else {
        setActivePendingProjectedInFloating(false);
      }
      return;
    }

    drawioSession.value = {
      ...createDefaultDrawioSession(),
      open: true,
      panelCollapsed: false,
      mode: nextMode,
      originalXml: currentXml,
      conversationId: conversationStore.activeConversationId
    };
  }

  async function closeDrawioSession(options: { restorePreview?: boolean } = {}) {
    const session = drawioSession.value;
    const sourceIds = collectInputSourceIds(session);

    if (session.generating) {
      requestSequence.value += 1;
      deleteRequestTarget(session.requestToken);
      if (session.runId) {
        await appendCancelRequestedTrace({
          traceId: session.debugTraceId,
          tool: "drawio",
          session
        });
        await cancelAiRun({ runId: session.runId });
      }
    } else if (session.conversationId && (session.proposal.trim() || session.error.trim())) {
      await appendFloatingOutcomeTrace(session.conversationId, "closed_without_apply");
    }
    clearActivePendingArtifact();
    setActivePendingProjectedInFloating(false);

    if (
      options.restorePreview !== false &&
      session.originalXml &&
      editorStore.drawioHost &&
      (shouldRestoreVisualSession(session) || session.previewApplied)
    ) {
      await drawioDriver.restoreOriginalIfNeeded(session.originalXml);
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
      await drawioDriver.restoreOriginalIfNeeded(drawioSession.value.originalXml);
    }

    drawioSession.value = {
      ...drawioSession.value,
      panelCollapsed: true,
      previewShowingProposal: false
    };
    setActivePendingProjectedInFloating(false);
    return true;
  }

  function reopenDrawioSessionPrompt() {
    if (drawioSession.value.generating) {
      return;
    }

    drawioSession.value = {
      ...markDrawioResolutionIfNeeded({
        ...drawioSession.value,
        open: true,
        panelCollapsed: false,
        composerMode: "adjust-pending",
        adjustmentError: ""
      })
    };
    setActivePendingProjectedInFloating(Boolean(drawioSession.value.previewApplied && drawioSession.value.valid));
  }

  async function validateDrawioProposal(
    source: string,
    executionPlan: AiExecutionPlanSnapshot | null = drawioSession.value.executionPlan,
    debugTraceId?: string | null
  ) {
    const nextXml = normalizeAiDrawioXmlProposal(source);
    if (!nextXml) {
      await appendAiDebugTraceEvent({
        traceId: debugTraceId,
        tool: "drawio",
        stage: executionPlan?.stage ?? null,
        event: "semantic_validation_completed",
        payload: {
          valid: false,
          message: t("drawio.ai.error.applyUnavailable"),
          canonicalXmlChars: 0
        },
        conversationId: drawioSession.value.conversationId || null,
        runId: drawioSession.value.runId || null
      });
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
        await appendAiDebugTraceEvent({
          traceId: debugTraceId,
          tool: "drawio",
          stage: executionPlan?.stage ?? null,
          event: "semantic_validation_completed",
          payload: {
            valid: false,
            message: t("drawio.ai.error.emptyDiagram"),
            canonicalXmlChars: canonicalXml.length
          },
          conversationId: drawioSession.value.conversationId || null,
          runId: drawioSession.value.runId || null
        });
        return {
          valid: false,
          message: t("drawio.ai.error.emptyDiagram"),
          canonicalXml: ""
        };
      }

      const semanticValidation = await validateDrawioSemantics(
        canonicalXml,
        executionPlan,
        debugTraceId
      );
      await appendAiDebugTraceEvent({
        traceId: debugTraceId,
        tool: "drawio",
        stage: executionPlan?.stage ?? null,
        event: "semantic_validation_completed",
        payload: {
          valid: semanticValidation.valid,
          message: semanticValidation.repairMessage,
          selectedLibraries: semanticValidation.selectedLibraries,
          issues: semanticValidation.issues,
          canonicalXmlChars: canonicalXml.length
        },
        conversationId: drawioSession.value.conversationId || null,
        runId: drawioSession.value.runId || null
      });
      if (!semanticValidation.valid) {
        return {
          valid: false,
          message: semanticValidation.repairMessage,
          canonicalXml: ""
        };
      }

      return {
        valid: true,
        message: "",
        canonicalXml
      };
    } catch (error) {
      await appendAiDebugTraceEvent({
        traceId: debugTraceId,
        tool: "drawio",
        stage: executionPlan?.stage ?? null,
        event: "semantic_validation_completed",
        payload: {
          valid: false,
          message: error instanceof Error ? error.message : String(error),
          canonicalXmlChars: 0
        },
        conversationId: drawioSession.value.conversationId || null,
        runId: drawioSession.value.runId || null
      });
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
      title: documentStore.snapshot.name,
      waitForChromeReady: false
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
        composerMode: "default",
        adjustmentError: "",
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

    setActivePendingProjectedInFloating(true);
    await drawioDriver.projectPreview(activeSession.proposal);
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
    debugTraceId?: string | null;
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
      requestToken: options.requestToken,
      debugTraceId: options.debugTraceId ?? session.debugTraceId
    }));

    const repairPayload = drawioDriver.buildGeneratePayload({
      prompt: options.prompt,
      mode: getDrawioSessionByKey(options.sessionKey)?.mode ?? "modify",
      currentContent: options.currentXml,
      previousContent: options.previousXml,
      validationError: options.validationError,
      inputSourceIds: options.inputSourceIds,
      requestToken: options.requestToken,
      executionPlan: options.executionPlan,
      executionStage: "repair",
      debugTraceId: options.debugTraceId ?? null
    });
    const result = await generateAiDrawioStream(repairPayload);
    const proposal = drawioDriver.sanitizeResult(
      result.drawioXml || getDrawioSessionByKey(options.sessionKey)?.proposal || ""
    );
    const validation = await validateDrawioProposal(
      proposal,
      options.executionPlan,
      options.debugTraceId
    );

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

    const scopeKey = activeAiScopeKey.value;
    const baseInfo = getPendingArtifactBaseForStage(scopeKey, "generate");
    const basePendingArtifact = baseInfo.pendingArtifact;
    const baseSource = baseInfo.baseSource;
    const preservePendingSuccess = Boolean(
      basePendingArtifact &&
      basePendingArtifact.kind === "success" &&
      baseSource === "pending-artifact"
    );
    const currentXml = drawioSession.value.mode === "modify"
      ? (
          baseSource === "pending-artifact" && basePendingArtifact
            ? basePendingArtifact.content
            : drawioSession.value.originalXml
        )
      : "";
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
    const traceId = await startAiDebugTrace({
      tool: "drawio",
      stage: baseInfo.effectiveStage,
      session: drawioSession.value,
      inputSourceIds
    });
    let supersedingRunId = "";

    drawioSession.value = {
      ...drawioSession.value,
      open: true,
      panelCollapsed: drawioSession.value.panelCollapsed,
      generating: true,
      error: "",
      composerMode: "default",
      adjustmentError: "",
      prompt,
      proposal: preservePendingSuccess ? drawioSession.value.proposal : "",
      thinkingText: "",
      hasStreamedContent: preservePendingSuccess ? drawioSession.value.hasStreamedContent : false,
      previewApplied: preservePendingSuccess ? drawioSession.value.previewApplied : false,
      previewShowingProposal: preservePendingSuccess ? drawioSession.value.previewShowingProposal : false,
      compareShowingOriginal: false,
      repairAvailable: preservePendingSuccess ? drawioSession.value.repairAvailable : false,
      statusKey: "drawio.ai.status.generating",
      statusMessageKey: "drawio.ai.status.generatingMessage",
      requiresResolution: false,
      requestToken,
      debugTraceId: traceId
    };

    try {
      const executionPlan = await resolveDrawioExecutionPlan(baseInfo.effectiveStage, traceId);
      const firstRunResult = await runFloatingConversationRequest({
        kind: "drawio",
        key: sessionKey,
        stage: baseInfo.effectiveStage,
        debugTraceId: traceId,
        prompt,
        inputSourceIds,
        currentContent: currentXml,
        previousContent: baseInfo.effectiveStage === "repair"
          ? basePendingArtifact?.content ?? null
          : null,
        validationError: baseInfo.effectiveStage === "repair"
          ? basePendingArtifact?.validationError ?? null
          : null,
        executionPlan
      });
      if (basePendingArtifact && baseSource === "pending-artifact") {
        supersedingRunId = firstRunResult.run.id;
        markPendingArtifactSuperseded(scopeKey, firstRunResult.run.id);
      }
      let finalRun = firstRunResult.run;
      let proposal = normalizeAiDrawioXmlProposal(firstRunResult.run.artifactCandidate || drawioSession.value.proposal);
      let validation = await validateDrawioProposal(proposal, executionPlan, traceId);
      let repaired = false;

      if (!validation.valid) {
        drawioSession.value = {
          ...drawioSession.value,
          conversationId: firstRunResult.conversationId,
          runId: "",
          userMessageId: firstRunResult.userMessageId,
          debugTraceId: traceId
        };

        await appendRepairRequestedTrace({
          traceId,
          tool: "drawio",
          auto: true,
          previousRunId: firstRunResult.run.id,
          validationError: validation.message,
          baseSource,
          conversationId: firstRunResult.conversationId,
          runId: firstRunResult.run.id
        });

        const repairRunResult = await runFloatingConversationRequest({
          kind: "drawio",
          key: sessionKey,
          stage: "repair",
          debugTraceId: traceId,
          prompt,
          inputSourceIds,
          currentContent: currentXml,
          previousContent: proposal,
          validationError: validation.message,
          executionPlan,
          userMessageId: firstRunResult.userMessageId
        });
        finalRun = repairRunResult.run;
        proposal = normalizeAiDrawioXmlProposal(repairRunResult.run.artifactCandidate || getDrawioSessionByKey(sessionKey)?.proposal || "");
        validation = await validateDrawioProposal(proposal, executionPlan, traceId);
        repaired = true;

      }

      const finalizedVersion = await finalizeFloatingConversationArtifact({
        conversationId: firstRunResult.conversationId,
        runId: finalRun.id,
        debugTraceId: traceId,
        tool: "drawio",
        stage: repaired ? "repair" : baseInfo.effectiveStage,
        content: proposal,
        canonicalContent: validation.canonicalXml || proposal,
        valid: validation.valid,
        validationError: validation.valid ? "" : validation.message
      });

      if (shouldPreservePendingSuccess(basePendingArtifact, baseSource, validation.valid)) {
        restorePendingArtifactSupersede(scopeKey, supersedingRunId);
        updateDrawioSessionForKey(sessionKey, (session) => {
          if (requestToken !== session.requestToken) {
            return session;
          }

          return {
            ...session,
            conversationId: firstRunResult.conversationId,
            runId: finalRun.id,
            userMessageId: firstRunResult.userMessageId,
            generating: false,
            valid: true,
            previewApplied: true,
            previewShowingProposal: !session.panelCollapsed,
            repairAvailable: false,
            composerMode: "adjust-pending",
            adjustmentError: validation.message,
            error: "",
            statusKey: "drawio.ai.status.valid",
            statusMessageKey: "drawio.ai.status.validMessage",
            requiresResolution: !session.panelCollapsed,
            model: finalRun.model,
            debugTraceId: traceId
          };
        });
        setActivePendingProjectedInFloating(!drawioSession.value.panelCollapsed);
        return;
      }

      drawioSession.value = {
        ...drawioSession.value,
        conversationId: firstRunResult.conversationId,
        runId: finalRun.id,
        userMessageId: firstRunResult.userMessageId,
        debugTraceId: traceId
      };
      await finalizeDrawioPreviewSession({
        sessionKey,
        requestToken,
        proposal,
        validation,
        model: finalRun.model,
        repaired
      });
      upsertPendingArtifactForScope(
        scopeKey,
        buildPendingArtifactForResult({
          conversationId: firstRunResult.conversationId,
          runId: finalRun.id,
          versionId: finalizedVersion.id,
          valid: validation.valid,
          content: validation.valid ? validation.canonicalXml : proposal,
          validationError: validation.valid ? "" : validation.message,
          baseSource,
          projectedInFloating: Boolean(activeDrawioKey.value === sessionKey && !drawioSession.value.panelCollapsed && validation.valid)
        })
      );
      setActivePendingProjectedInFloating(Boolean(activeDrawioKey.value === sessionKey && !drawioSession.value.panelCollapsed && validation.valid));
    } catch (error) {
      restorePendingArtifactSupersede(scopeKey, supersedingRunId);
      updateDrawioSessionForKey(sessionKey, (session) => {
        if (requestToken !== session.requestToken) {
          return session;
        }

        if (preservePendingSuccess) {
          return {
            ...session,
            generating: false,
            previewApplied: true,
            previewShowingProposal: !session.panelCollapsed,
            repairAvailable: false,
            composerMode: "adjust-pending",
            adjustmentError: error instanceof Error ? error.message : String(error),
            error: "",
            statusKey: "drawio.ai.status.valid",
            statusMessageKey: "drawio.ai.status.validMessage",
            requiresResolution: !session.panelCollapsed,
            debugTraceId: traceId
          };
        }

        return {
          ...session,
          generating: false,
          valid: false,
          previewApplied: false,
          previewShowingProposal: false,
          compareShowingOriginal: false,
          repairAvailable: false,
          composerMode: "default",
          adjustmentError: "",
          error: error instanceof Error ? error.message : String(error),
          thinkingText: "",
          statusKey: "drawio.ai.status.invalid",
          statusMessageKey: "drawio.ai.status.invalidMessage",
          debugTraceId: traceId
        };
      });
    }
  }

  async function toggleDrawioComparePreview() {
    const session = drawioSession.value;

    if (
      session.mode !== "modify" ||
      !session.previewApplied ||
      !session.valid ||
      !session.proposal
    ) {
      return;
    }

    const nextShowingOriginal = !session.compareShowingOriginal;
    await drawioDriver.projectPreview(nextShowingOriginal ? session.originalXml : session.proposal);
    drawioSession.value = {
      ...drawioSession.value,
      compareShowingOriginal: nextShowingOriginal,
      previewShowingProposal: !nextShowingOriginal
    };
  }

  async function repairDrawioSession() {
    const session = drawioSession.value;
    if (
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
    const scopeKey = activeAiScopeKey.value;
    const inputSourceIds = collectInputSourceIds(session);
    let supersedingRunId = "";
    if (!sessionKey) {
      return;
    }
    const traceId = await startAiDebugTrace({
      tool: "drawio",
      stage: "repair",
      session,
      inputSourceIds
    });

    drawioSession.value = {
      ...drawioSession.value,
      panelCollapsed: drawioSession.value.panelCollapsed,
      generating: true,
      composerMode: "default",
      adjustmentError: "",
      requiresResolution: false,
      debugTraceId: traceId
    };

    try {
      const executionPlan = session.executionPlan ?? await resolveDrawioExecutionPlan("repair", traceId);
      await appendRepairRequestedTrace({
        traceId,
        tool: "drawio",
        auto: false,
        previousRunId: session.runId || null,
        validationError: session.error,
        baseSource: "pending-artifact",
        conversationId: session.conversationId || null,
        runId: session.runId || null
      });
      const repairRunResult = await runFloatingConversationRequest({
        kind: "drawio",
        key: sessionKey,
        stage: "repair",
        debugTraceId: traceId,
        prompt: session.prompt.trim(),
        inputSourceIds,
        currentContent: currentXml,
        previousContent: session.proposal,
        validationError: session.error,
        executionPlan,
        userMessageId: session.userMessageId || null
      });
      supersedingRunId = repairRunResult.run.id;
      markPendingArtifactSuperseded(scopeKey, repairRunResult.run.id);
      const proposal = normalizeAiDrawioXmlProposal(repairRunResult.run.artifactCandidate || getDrawioSessionByKey(sessionKey)?.proposal || "");
      const validation = await validateDrawioProposal(proposal, executionPlan, traceId);

      const finalizedVersion = await finalizeFloatingConversationArtifact({
        conversationId: repairRunResult.conversationId,
        runId: repairRunResult.run.id,
        debugTraceId: traceId,
        tool: "drawio",
        stage: "repair",
        content: proposal,
        canonicalContent: validation.canonicalXml || proposal,
        valid: validation.valid,
        validationError: validation.valid ? "" : validation.message
      });

      drawioSession.value = {
        ...drawioSession.value,
        conversationId: repairRunResult.conversationId,
        runId: repairRunResult.run.id,
        userMessageId: repairRunResult.userMessageId,
        debugTraceId: traceId
      };

      await finalizeDrawioPreviewSession({
        sessionKey,
        requestToken,
        proposal,
        validation,
        model: repairRunResult.run.model,
        repaired: true
      });
      upsertPendingArtifactForScope(
        scopeKey,
        buildPendingArtifactForResult({
          conversationId: repairRunResult.conversationId,
          runId: repairRunResult.run.id,
          versionId: finalizedVersion.id,
          valid: validation.valid,
          content: validation.valid ? validation.canonicalXml : proposal,
          validationError: validation.valid ? "" : validation.message,
          baseSource: "pending-artifact",
          projectedInFloating: Boolean(activeDrawioKey.value === sessionKey && !drawioSession.value.panelCollapsed && validation.valid)
        })
      );
      setActivePendingProjectedInFloating(Boolean(activeDrawioKey.value === sessionKey && !drawioSession.value.panelCollapsed && validation.valid));
    } catch (error) {
      restorePendingArtifactSupersede(scopeKey, supersedingRunId);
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
          composerMode: "default",
          adjustmentError: "",
          error: error instanceof Error ? error.message : String(error),
          thinkingText: "",
          statusKey: "drawio.ai.status.invalid",
          statusMessageKey: "drawio.ai.status.invalidMessage",
          requestToken,
          debugTraceId: traceId
        };
      });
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
      await drawioDriver.projectPreview(drawioSession.value.proposal);
    }

    const { useAiRuntimeStore } = await import("@/stores/aiRuntime");
    useAiRuntimeStore().clearRestoreUndo();
    await drawioDriver.applyProposal(drawioSession.value.proposal);
    await appendFloatingOutcomeTrace(drawioSession.value.conversationId, "artifact_applied");
    await releaseSourceIds(collectInputSourceIds(drawioSession.value));
    clearActivePendingArtifact();
    setActivePendingProjectedInFloating(false);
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
    const existingStage = existingSession ? resolveMindmapSessionStage(existingSession) : "idle";

    mindmapBoundKey.value = sessionKey;

    if (
      existingSession &&
      (
        existingSession.open ||
        existingStage !== "idle"
      )
    ) {
      mindmapSession.value = {
        ...markMindmapResolutionIfNeeded({
          ...existingSession,
          open: true,
          panelCollapsed: false,
          mode: mode ?? existingSession.mode,
          originalMarkdown: existingSession.originalMarkdown || originalMarkdown,
          originalSource: existingSession.originalSource || originalSource || documentStore.snapshot.source,
          conversationId: existingSession.conversationId || conversationStore.activeConversationId
        })
      };
      if (mindmapSession.value.previewApplied) {
        if (mindmapSession.value.compareShowingOriginal) {
          await mindmapDriver.restoreOriginalIfNeeded(mindmapSession.value.originalSource);
          mindmapSession.value = {
            ...mindmapSession.value,
            previewShowingProposal: false
          };
        } else {
          await mindmapDriver.projectPreview(mindmapSession.value.proposal);
          mindmapSession.value = {
            ...mindmapSession.value,
            previewShowingProposal: true
          };
        }
        setActivePendingProjectedInFloating(true);
      } else {
        setActivePendingProjectedInFloating(false);
      }
      return;
    }

    mindmapSession.value = {
      ...createDefaultMindmapSession(),
      open: true,
      panelCollapsed: false,
      mode: nextMode,
      originalMarkdown,
      originalSource: originalSource || documentStore.snapshot.source,
      conversationId: conversationStore.activeConversationId
    };
  }

  async function closeMindmapSession(options: { restorePreview?: boolean } = {}) {
    const session = mindmapSession.value;
    const sourceIds = collectInputSourceIds(session);
    const { parseMindmapDocumentText } = await loadMindmapModule();

    if (session.generating) {
      requestSequence.value += 1;
      deleteRequestTarget(session.requestToken);
      if (session.runId) {
        await appendCancelRequestedTrace({
          traceId: session.debugTraceId,
          tool: "mindmap",
          session
        });
        await cancelAiRun({ runId: session.runId });
      }
    } else if (session.conversationId && (session.proposal.trim() || session.error.trim())) {
      await appendFloatingOutcomeTrace(session.conversationId, "closed_without_apply");
    }
    clearActivePendingArtifact();
    setActivePendingProjectedInFloating(false);

    if (
      options.restorePreview !== false &&
      shouldRestoreVisualSession(session) &&
      session.originalSource &&
      editorStore.mindmapHost
    ) {
      await mindmapDriver.restoreOriginalIfNeeded(session.originalSource);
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
      await mindmapDriver.restoreOriginalIfNeeded(mindmapSession.value.originalSource);
    }

    mindmapSession.value = {
      ...mindmapSession.value,
      panelCollapsed: true,
      previewShowingProposal: false
    };
    setActivePendingProjectedInFloating(false);
    return true;
  }

  function reopenMindmapSessionPrompt() {
    if (mindmapSession.value.generating) {
      return;
    }

    mindmapSession.value = {
      ...markMindmapResolutionIfNeeded({
        ...mindmapSession.value,
        open: true,
        panelCollapsed: false,
        composerMode: "adjust-pending",
        adjustmentError: ""
      })
    };
    setActivePendingProjectedInFloating(Boolean(mindmapSession.value.previewApplied && mindmapSession.value.valid));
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
        composerMode: "default",
        adjustmentError: "",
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

    setActivePendingProjectedInFloating(true);
    await mindmapDriver.projectPreview(activeSession.proposal);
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
    debugTraceId?: string | null;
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
      requestToken: options.requestToken,
      debugTraceId: options.debugTraceId ?? session.debugTraceId
    }));

    const repairPayload = mindmapDriver.buildGeneratePayload({
      prompt: options.prompt,
      mode: getMindmapSessionByKey(options.sessionKey)?.mode ?? "modify",
      currentContent: options.currentMarkdown,
      previousContent: options.previousMarkdown,
      validationError: options.validationError,
      inputSourceIds: options.inputSourceIds,
      requestToken: options.requestToken,
      debugTraceId: options.debugTraceId ?? null
    });
    const result = await generateAiMindmapStream(repairPayload);
    const proposal = mindmapDriver.sanitizeResult(
      result.mindmapMarkdown || getMindmapSessionByKey(options.sessionKey)?.proposal || ""
    );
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
    const scopeKey = activeAiScopeKey.value;
    const baseInfo = getPendingArtifactBaseForStage(scopeKey, "generate");
    const basePendingArtifact = baseInfo.pendingArtifact;
    const baseSource = baseInfo.baseSource;
    const preservePendingSuccess = Boolean(
      basePendingArtifact &&
      basePendingArtifact.kind === "success" &&
      baseSource === "pending-artifact"
    );
    const currentMarkdown = mindmapSession.value.mode === "modify"
      ? (
          baseSource === "pending-artifact" && basePendingArtifact
            ? basePendingArtifact.content
            : mindmapSession.value.originalMarkdown
        )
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
    const traceId = await startAiDebugTrace({
      tool: "mindmap",
      stage: baseInfo.effectiveStage,
      session: mindmapSession.value,
      inputSourceIds
    });
    let supersedingRunId = "";

    mindmapSession.value = {
      ...mindmapSession.value,
      open: true,
      panelCollapsed: mindmapSession.value.panelCollapsed,
      generating: true,
      error: "",
      composerMode: "default",
      adjustmentError: "",
      prompt,
      proposal: preservePendingSuccess ? mindmapSession.value.proposal : "",
      thinkingText: "",
      hasStreamedContent: preservePendingSuccess ? mindmapSession.value.hasStreamedContent : false,
      previewApplied: preservePendingSuccess ? mindmapSession.value.previewApplied : false,
      previewShowingProposal: preservePendingSuccess ? mindmapSession.value.previewShowingProposal : false,
      compareShowingOriginal: false,
      repairAvailable: preservePendingSuccess ? mindmapSession.value.repairAvailable : false,
      statusKey: "mindmap.ai.status.generating",
      statusMessageKey: "mindmap.ai.status.generatingMessage",
      requiresResolution: false,
      requestToken,
      debugTraceId: traceId
    };

    try {
      const firstRunResult = await runFloatingConversationRequest({
        kind: "mindmap",
        key: sessionKey,
        stage: baseInfo.effectiveStage,
        debugTraceId: traceId,
        prompt,
        inputSourceIds,
        currentContent: currentMarkdown,
        previousContent: baseInfo.effectiveStage === "repair"
          ? basePendingArtifact?.content ?? null
          : null,
        validationError: baseInfo.effectiveStage === "repair"
          ? basePendingArtifact?.validationError ?? null
          : null
      });
      if (basePendingArtifact && baseSource === "pending-artifact") {
        supersedingRunId = firstRunResult.run.id;
        markPendingArtifactSuperseded(scopeKey, firstRunResult.run.id);
      }
      let finalRun = firstRunResult.run;
      let proposal = sanitizeAiMindmapMarkdown(firstRunResult.run.artifactCandidate || mindmapSession.value.proposal);
      let validation = await validateMindmapProposal(proposal, originalDocument);
      let repaired = false;

      if (!validation.valid) {
        mindmapSession.value = {
          ...mindmapSession.value,
          conversationId: firstRunResult.conversationId,
          runId: "",
          userMessageId: firstRunResult.userMessageId,
          debugTraceId: traceId
        };

        await appendRepairRequestedTrace({
          traceId,
          tool: "mindmap",
          auto: true,
          previousRunId: firstRunResult.run.id,
          validationError: validation.message,
          baseSource,
          conversationId: firstRunResult.conversationId,
          runId: firstRunResult.run.id
        });

        const repairRunResult = await runFloatingConversationRequest({
          kind: "mindmap",
          key: sessionKey,
          stage: "repair",
          debugTraceId: traceId,
          prompt,
          inputSourceIds,
          currentContent: currentMarkdown,
          previousContent: proposal,
          validationError: validation.message,
          userMessageId: firstRunResult.userMessageId
        });
        finalRun = repairRunResult.run;
        proposal = sanitizeAiMindmapMarkdown(repairRunResult.run.artifactCandidate || getMindmapSessionByKey(sessionKey)?.proposal || "");
        validation = await validateMindmapProposal(proposal, originalDocument);
        repaired = true;

      }

      const finalizedVersion = await finalizeFloatingConversationArtifact({
        conversationId: firstRunResult.conversationId,
        runId: finalRun.id,
        debugTraceId: traceId,
        tool: "mindmap",
        stage: repaired ? "repair" : baseInfo.effectiveStage,
        content: proposal,
        canonicalContent: validation.canonicalMarkdown || proposal,
        valid: validation.valid,
        validationError: validation.valid ? "" : validation.message
      });

      if (shouldPreservePendingSuccess(basePendingArtifact, baseSource, validation.valid)) {
        restorePendingArtifactSupersede(scopeKey, supersedingRunId);
        updateMindmapSessionForKey(sessionKey, (session) => {
          if (requestToken !== session.requestToken) {
            return session;
          }

          return {
            ...session,
            conversationId: firstRunResult.conversationId,
            runId: finalRun.id,
            userMessageId: firstRunResult.userMessageId,
            generating: false,
            valid: true,
            previewApplied: true,
            previewShowingProposal: !session.panelCollapsed,
            repairAvailable: false,
            composerMode: "adjust-pending",
            adjustmentError: validation.message,
            error: "",
            statusKey: "mindmap.ai.status.valid",
            statusMessageKey: "mindmap.ai.status.validMessage",
            requiresResolution: !session.panelCollapsed,
            model: finalRun.model,
            debugTraceId: traceId
          };
        });
        setActivePendingProjectedInFloating(!mindmapSession.value.panelCollapsed);
        return;
      }

      mindmapSession.value = {
        ...mindmapSession.value,
        conversationId: firstRunResult.conversationId,
        runId: finalRun.id,
        userMessageId: firstRunResult.userMessageId,
        debugTraceId: traceId
      };
      await finalizeMindmapPreviewSession({
        sessionKey,
        requestToken,
        proposal,
        validation,
        model: finalRun.model,
        repaired
      });
      upsertPendingArtifactForScope(
        scopeKey,
        buildPendingArtifactForResult({
          conversationId: firstRunResult.conversationId,
          runId: finalRun.id,
          versionId: finalizedVersion.id,
          valid: validation.valid,
          content: validation.valid ? validation.canonicalMarkdown : proposal,
          validationError: validation.valid ? "" : validation.message,
          baseSource,
          projectedInFloating: Boolean(activeMindmapKey.value === sessionKey && !mindmapSession.value.panelCollapsed && validation.valid)
        })
      );
      setActivePendingProjectedInFloating(Boolean(activeMindmapKey.value === sessionKey && !mindmapSession.value.panelCollapsed && validation.valid));
    } catch (error) {
      restorePendingArtifactSupersede(scopeKey, supersedingRunId);
      updateMindmapSessionForKey(sessionKey, (session) => {
        if (requestToken !== session.requestToken) {
          return session;
        }

        if (preservePendingSuccess) {
          return {
            ...session,
            generating: false,
            previewApplied: true,
            previewShowingProposal: !session.panelCollapsed,
            repairAvailable: false,
            composerMode: "adjust-pending",
            adjustmentError: error instanceof Error ? error.message : String(error),
            error: "",
            statusKey: "mindmap.ai.status.valid",
            statusMessageKey: "mindmap.ai.status.validMessage",
            requiresResolution: !session.panelCollapsed,
            debugTraceId: traceId
          };
        }

        return {
          ...session,
          generating: false,
          valid: false,
          previewApplied: false,
          previewShowingProposal: false,
          compareShowingOriginal: false,
          repairAvailable: false,
          composerMode: "default",
          adjustmentError: "",
          error: error instanceof Error ? error.message : String(error),
          thinkingText: "",
          statusKey: "mindmap.ai.status.invalid",
          statusMessageKey: "mindmap.ai.status.invalidMessage",
          debugTraceId: traceId
        };
      });
    }
  }

  async function toggleMindmapComparePreview() {
    const session = mindmapSession.value;

    if (
      session.mode !== "modify" ||
      !session.previewApplied ||
      !session.valid ||
      !session.proposal
    ) {
      return;
    }

    const nextShowingOriginal = !session.compareShowingOriginal;

    if (nextShowingOriginal) {
      await mindmapDriver.restoreOriginalIfNeeded(session.originalSource);
    } else {
      await mindmapDriver.projectPreview(session.proposal);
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
    const scopeKey = activeAiScopeKey.value;
    const inputSourceIds = collectInputSourceIds(session);
    let supersedingRunId = "";
    if (!sessionKey) {
      return;
    }
    const traceId = await startAiDebugTrace({
      tool: "mindmap",
      stage: "repair",
      session,
      inputSourceIds
    });

    mindmapSession.value = {
      ...mindmapSession.value,
      panelCollapsed: mindmapSession.value.panelCollapsed,
      generating: true,
      composerMode: "default",
      adjustmentError: "",
      requiresResolution: false,
      debugTraceId: traceId
    };

    try {
      await appendRepairRequestedTrace({
        traceId,
        tool: "mindmap",
        auto: false,
        previousRunId: session.runId || null,
        validationError: session.error,
        baseSource: "pending-artifact",
        conversationId: session.conversationId || null,
        runId: session.runId || null
      });

      const repairRunResult = await runFloatingConversationRequest({
        kind: "mindmap",
        key: sessionKey,
        stage: "repair",
        debugTraceId: traceId,
        prompt: session.prompt.trim(),
        inputSourceIds,
        currentContent: currentMarkdown,
        previousContent: session.proposal,
        validationError: session.error,
        userMessageId: session.userMessageId || null
      });
      supersedingRunId = repairRunResult.run.id;
      markPendingArtifactSuperseded(scopeKey, repairRunResult.run.id);
      const proposal = sanitizeAiMindmapMarkdown(repairRunResult.run.artifactCandidate || getMindmapSessionByKey(sessionKey)?.proposal || "");
      const validation = await validateMindmapProposal(proposal, originalDocument);

      const finalizedVersion = await finalizeFloatingConversationArtifact({
        conversationId: repairRunResult.conversationId,
        runId: repairRunResult.run.id,
        debugTraceId: traceId,
        tool: "mindmap",
        stage: "repair",
        content: proposal,
        canonicalContent: validation.canonicalMarkdown || proposal,
        valid: validation.valid,
        validationError: validation.valid ? "" : validation.message
      });

      mindmapSession.value = {
        ...mindmapSession.value,
        conversationId: repairRunResult.conversationId,
        runId: repairRunResult.run.id,
        userMessageId: repairRunResult.userMessageId,
        debugTraceId: traceId
      };

      await finalizeMindmapPreviewSession({
        sessionKey,
        requestToken,
        proposal,
        validation,
        model: repairRunResult.run.model,
        repaired: true
      });
      upsertPendingArtifactForScope(
        scopeKey,
        buildPendingArtifactForResult({
          conversationId: repairRunResult.conversationId,
          runId: repairRunResult.run.id,
          versionId: finalizedVersion.id,
          valid: validation.valid,
          content: validation.valid ? validation.canonicalMarkdown : proposal,
          validationError: validation.valid ? "" : validation.message,
          baseSource: "pending-artifact",
          projectedInFloating: Boolean(activeMindmapKey.value === sessionKey && !mindmapSession.value.panelCollapsed && validation.valid)
        })
      );
      setActivePendingProjectedInFloating(Boolean(activeMindmapKey.value === sessionKey && !mindmapSession.value.panelCollapsed && validation.valid));
    } catch (error) {
      restorePendingArtifactSupersede(scopeKey, supersedingRunId);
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
          composerMode: "default",
          adjustmentError: "",
          error: error instanceof Error ? error.message : String(error),
          thinkingText: "",
          statusKey: "mindmap.ai.status.invalid",
          statusMessageKey: "mindmap.ai.status.invalidMessage",
          requestToken,
          debugTraceId: traceId
        };
      });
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
      await mindmapDriver.projectPreview(mindmapSession.value.proposal);
    }

    const { useAiRuntimeStore } = await import("@/stores/aiRuntime");
    useAiRuntimeStore().clearRestoreUndo();
    await mindmapDriver.applyProposal(mindmapSession.value.proposal);
    await appendFloatingOutcomeTrace(mindmapSession.value.conversationId, "artifact_applied");
    await releaseSourceIds(collectInputSourceIds(mindmapSession.value));
    clearActivePendingArtifact();
    setActivePendingProjectedInFloating(false);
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

  function getCurrentAiShellScopeKey() {
    return buildSessionShellScopeKey(documentStore.snapshot.kind, documentStore.snapshot.path);
  }

  async function openActiveContextualAi() {
    const scopeKey = getCurrentAiShellScopeKey();
    uiStore.setAiShellMode(scopeKey, "floating");
    uiStore.setAiDockOpen(false);
    uiStore.setAiPanelOpen(true);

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

  async function openAiForCurrentFile() {
    if (!isConfigured.value) {
      return;
    }

    const scopeKey = getCurrentAiShellScopeKey();
    if (uiStore.getAiShellMode(scopeKey) === "copilot") {
      await conversationStore.ensureActiveFileConversations();
      if (getActiveSessionStage() !== "idle") {
        uiStore.setAiCopilotPanelView(scopeKey, "dialogue");
      }
      uiStore.setAiDockOpen(true);
      uiStore.setAiPanelOpen(false);
      return;
    }

    await openActiveContextualAi();
  }

  async function switchAiShellForCurrentFile(mode: AiShellMode) {
    const scopeKey = getCurrentAiShellScopeKey();
    uiStore.setAiShellMode(scopeKey, mode);

    if (mode === "copilot") {
      await conversationStore.ensureActiveFileConversations();
      if (getActiveSessionStage() !== "idle") {
        uiStore.setAiCopilotPanelView(scopeKey, "dialogue");
      }
      uiStore.setAiDockOpen(true);
      uiStore.setAiPanelOpen(false);
      return true;
    }

    uiStore.setAiDockOpen(false);
    uiStore.setAiPanelOpen(true);
    await openActiveContextualAi();
    return true;
  }

  async function acceptActiveContextualSession() {
    if (activeAiKind.value === "drawio") {
      await applyDrawioSession();
      return true;
    }

    if (activeAiKind.value === "mindmap") {
      await applyMindmapSession();
      return true;
    }

    if (activeAiKind.value === "mermaid") {
      await acceptMermaidInline();
      return true;
    }

    return false;
  }

  async function rejectActiveContextualSession() {
    if (activeAiKind.value === "drawio") {
      await closeDrawioSession();
      return true;
    }

    if (activeAiKind.value === "mindmap") {
      await closeMindmapSession();
      return true;
    }

    if (activeAiKind.value === "mermaid") {
      await closeMermaidInline();
      return true;
    }

    return false;
  }

  async function repairActiveContextualSession() {
    if (activeAiKind.value === "drawio") {
      await repairDrawioSession();
      return true;
    }

    if (activeAiKind.value === "mindmap") {
      await repairMindmapSession();
      return true;
    }

    if (activeAiKind.value === "mermaid") {
      await repairMermaidInline();
      return true;
    }

    return false;
  }

  function adjustActiveContextualSession() {
    if (activeAiKind.value === "drawio") {
      reopenDrawioSessionPrompt();
      return true;
    }

    if (activeAiKind.value === "mindmap") {
      reopenMindmapSessionPrompt();
      return true;
    }

    if (activeAiKind.value === "mermaid") {
      reopenMermaidInlinePrompt();
      return true;
    }

    return false;
  }

  async function toggleActiveContextualComparePreview() {
    if (activeAiKind.value === "drawio") {
      await toggleDrawioComparePreview();
      return true;
    }

    if (activeAiKind.value === "mindmap") {
      await toggleMindmapComparePreview();
      return true;
    }

    if (activeAiKind.value === "mermaid") {
      await toggleMermaidComparePreview();
      return true;
    }

    return false;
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
      uiStore.setAiPanelOpen(false);
      return true;
    }

    if (mindmapSession.value.open) {
      await closeMindmapSession();
      uiStore.setAiPanelOpen(false);
      return true;
    }

    const closed = await confirmOrCloseMermaidInline({ focusButton: false });
    if (closed) {
      uiStore.setAiPanelOpen(false);
    }
    return closed;
  }

  function closeDockAiForCurrentFile() {
    uiStore.setAiDockOpen(false);
  }

  async function closeFloatingAiForCurrentFile() {
    return await closeActiveContextualAi();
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
    activeContextualSession,
    activeContextualSessionStage,
    activeContextualComposerState,
    activeContextualCanCompare,
    activePendingArtifact,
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
    clearActiveInputSources,
    removeActiveInputSource,
    setActiveContextualPrompt,
    setActiveInputDragActive,
    setActiveInputError,
    clearActiveInputError,
    clearActiveContextualComposer,
    openAiForCurrentFile,
    openActiveContextualAi,
    switchAiShellForCurrentFile,
    acceptActiveContextualSession,
    rejectActiveContextualSession,
    repairActiveContextualSession,
    adjustActiveContextualSession,
    toggleActiveContextualComparePreview,
    collapseActiveContextualAiPanel,
    prepareActiveContextualAiForNavigation,
    openMermaidInline,
    closeMermaidInline,
    confirmOrCloseMermaidInline,
    discardMermaidInline,
    reopenMermaidInlinePrompt,
    upsertPendingArtifactForScope,
    buildPendingArtifactForResult,
    markPendingArtifactSuperseded,
    markPendingArtifactSupersededForCurrentFile: (runId: string) =>
      markPendingArtifactSuperseded(activeAiScopeKey.value, runId),
    restorePendingArtifactSupersede,
    syncCopilotRunStart: sessionStore.syncCopilotRunStart,
    syncCopilotArtifactFinalized: sessionStore.syncCopilotArtifactFinalizedState,
    syncCopilotRunFailure: sessionStore.syncCopilotRunFailure,
    collapseMermaidInline,
    handleMermaidDraftChange,
    acceptMermaidInline,
    toggleMermaidComparePreview,
    generateMermaidInline,
    repairMermaidInline,
    refreshMermaidPreview,
    closeActiveContextualAi,
    closeFloatingAiForCurrentFile,
    closeDockAiForCurrentFile,
    openDrawioSession,
    closeDrawioSession,
    collapseDrawioSession,
    reopenDrawioSessionPrompt,
    generateDrawioSession,
    repairDrawioSession,
    toggleDrawioComparePreview,
    applyDrawioSession,
    openMindmapSession,
    closeMindmapSession,
    collapseMindmapSession,
    reopenMindmapSessionPrompt,
    generateMindmapSession,
    repairMindmapSession,
    toggleMindmapComparePreview,
    applyMindmapSession
  };
});
