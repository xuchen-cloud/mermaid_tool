import { computed, ref, watch } from "vue";
import { defineStore } from "pinia";

import {
  attachAiMessageInputSources,
  appendAiMessage,
  cancelAiRun,
  deleteAiAttachment,
  finalizeAiArtifact,
  startAiRun
} from "@/services/aiConversationService";
import {
  loadAiShapeLibraryPacks,
  resolveCapabilityExecutionPlan,
  validateDrawioSemantics
} from "@/services/aiCapabilityService";
import {
  appendAiDebugEvent,
  prepareAiBinarySources,
  releaseAiInputSources
} from "@/services/aiService";
import { listenToDesktopEvent } from "@/services/desktopApi";
import { t } from "@/services/i18n";
import { exportDrawioXmlPreviewDataUrl } from "@/drawio/drawio-host.js";
import { renderMermaidSvg } from "@/services/mermaidRenderer";
import { aiConversationEventName } from "@/shared/constants.js";
import { resolveAiActionMode, sanitizeAiMindmapMarkdown } from "@/ai-utils.js";
import {
  buildAiRuntimeFinalizeResult,
  resolveAiRuntimePendingBase,
  resolvePendingArtifactKind
} from "@/stores/aiRuntimeContracts";
import { useAiConfigStore } from "@/stores/aiConfig";
import { useAiComposerStore } from "@/stores/aiComposer";
import { useAiConversationStore } from "@/stores/aiConversation";
import { useAiSessionStore } from "@/stores/aiSession";
import { useAppStore } from "@/stores/app";
import { useDocumentStore } from "@/stores/document";
import { useEditorStore } from "@/stores/editor";
import { usePreviewStore } from "@/stores/preview";
import { useUiStore } from "@/stores/ui";
import type {
  AiConversationMessage,
  AiExecutionPlanSnapshot,
  AiConversationEvent,
  AiPendingArtifactBaseSource,
  AiPendingArtifactState,
  AiPendingArtifactKind,
  AiRun,
  AiShellMode,
  AiToolInvocation,
  AiTool,
  ShapeLibraryPack
} from "@/types/workbench";

type RuntimeState = {
  runId: string;
  pending: boolean;
  finalizing: boolean;
  status: string;
  stage: "generate" | "repair";
  reasoning: string;
  content: string;
  artifact: string;
  error: string;
  validationError: string;
  lastVersionId: string;
  scopeKey: string;
  tool: AiTool | "";
  shellMode: AiShellMode | "";
  baseSource: AiPendingArtifactBaseSource;
  pendingBaseKind: AiPendingArtifactKind | "";
  toolInvocations: AiToolInvocation[];
  debugTraceId: string;
  executionPlan: AiExecutionPlanSnapshot | null;
};

type RestoreUndoSnapshot = {
  scopeKey: string;
  tool: AiTool;
  content: string;
  restoredContent: string;
  versionId: string;
  createdAt: number;
};

function createDefaultRuntimeState(): RuntimeState {
  return {
    runId: "",
    pending: false,
    finalizing: false,
    status: "idle",
    stage: "generate",
    reasoning: "",
    content: "",
    artifact: "",
    error: "",
    validationError: "",
    lastVersionId: "",
    scopeKey: "",
    tool: "",
    shellMode: "",
    baseSource: "document",
    pendingBaseKind: "",
    toolInvocations: [],
    debugTraceId: "",
    executionPlan: null
  };
}

function createPendingArtifactState(
  pending: AiPendingArtifactState
): AiPendingArtifactState {
  return {
    ...pending
  };
}

function hasMeaningfulDrawioDiagram(source: string) {
  const xml = String(source ?? "").trim();
  if (!xml) {
    return false;
  }

  const document = new DOMParser().parseFromString(xml, "application/xml");
  if (document.querySelector("parsererror")) {
    return false;
  }

  const diagrams = Array.from(document.getElementsByTagName("diagram"));
  if (!diagrams.length) {
    return false;
  }

  return diagrams.some((diagram) => {
    const root = diagram.getElementsByTagName("root")[0];
    if (!root) {
      return false;
    }

    return Array.from(root.querySelectorAll("mxCell")).some((cell) => {
      const id = cell.getAttribute("id");
      if (id === "0" || id === "1") {
        return false;
      }

      if (cell.getAttribute("vertex") === "1" || cell.getAttribute("edge") === "1") {
        return true;
      }

      const geometry = cell.querySelector("mxGeometry");
      return (
        Number.parseFloat(geometry?.getAttribute("width") ?? "0") > 0 ||
        Number.parseFloat(geometry?.getAttribute("height") ?? "0") > 0
      );
    });
  });
}

function isSuccessfulDrawioPreviewStatus(status?: string | null) {
  const normalizedStatus = String(status ?? "").trim().toLowerCase();
  return normalizedStatus !== "failed" &&
    normalizedStatus !== "cancelled" &&
    normalizedStatus !== "completed-error";
}

export const useAiRuntimeStore = defineStore("aiRuntime", () => {
  const aiConfigStore = useAiConfigStore();
  const aiSessionStore = useAiSessionStore();
  const appStore = useAppStore();
  const documentStore = useDocumentStore();
  const editorStore = useEditorStore();
  const previewStore = usePreviewStore();
  const conversationStore = useAiConversationStore();
  const composerStore = useAiComposerStore();
  const uiStore = useUiStore();

  const runtimeByConversationId = ref<Record<string, RuntimeState>>({});
  const listenerReady = ref(false);
  const drawioPacks = ref<ShapeLibraryPack[]>([]);
  const autoFinalizeConversationIds = ref<Record<string, true>>({});
  const pendingRestoreUndoByFile = ref<Record<string, RestoreUndoSnapshot>>({});
  const pendingArtifactByScope = ref<Record<string, AiPendingArtifactState>>({});
  const suppressUndoInvalidation = ref(false);
  const syncingDrawioPreviewMessageIds = ref<Record<string, true>>({});
  const deletingDrawioPreviewAttachmentIds = ref<Record<string, true>>({});

  const activeRuntime = computed(() =>
    conversationStore.activeConversationId
      ? runtimeByConversationId.value[conversationStore.activeConversationId] ?? createDefaultRuntimeState()
      : createDefaultRuntimeState()
  );
  const activeTriggerState = computed(() => {
    if (activeRuntime.value.pending) {
      return "running";
    }
    if (activeRuntime.value.validationError || activeRuntime.value.error) {
      return "error";
    }
    if (activeRuntime.value.lastVersionId) {
      return "success";
    }
    return "idle";
  });
  const activeRestoreUndo = computed(() => {
    const scopeKey = buildCurrentFileRuntimeScopeKey();
    return scopeKey ? pendingRestoreUndoByFile.value[scopeKey] ?? null : null;
  });
  const activePendingArtifact = computed<AiPendingArtifactState | null>(() => {
    const scopeKey = buildCurrentFileRuntimeScopeKey();
    return scopeKey ? pendingArtifactByScope.value[scopeKey] ?? null : null;
  });

  function createAiDebugTraceId(tool: AiTool, stage: "generate" | "repair") {
    return `copilot-${tool}-${stage}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  }

  async function appendCopilotDebugEvent(options: {
    traceId?: string | null;
    tool: AiTool;
    stage?: "generate" | "repair" | null;
    event: string;
    payload?: unknown;
    conversationId?: string | null;
    runId?: string | null;
  }) {
    const traceId = String(options.traceId ?? "").trim();
    if (!aiConfigStore.settings.debugLoggingEnabled || !traceId) {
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
      console.warn("ai.copilot.debug.append_failed", error);
      return false;
    }
  }

  function resolveCopilotActionKind(options: {
    stage: "generate" | "repair";
    baseSource: AiPendingArtifactBaseSource;
    currentContent: string;
    currentState: RuntimeState;
  }) {
    if (options.stage === "repair") {
      return "repair";
    }

    if (
      options.baseSource === "pending-artifact" ||
      Boolean(options.currentState.lastVersionId) ||
      Boolean(options.currentState.artifact.trim()) ||
      Boolean(options.currentState.content.trim())
    ) {
      return "adjust";
    }

    return options.currentContent.trim() ? "adjust" : "generate";
  }

  async function startCopilotDebugTrace(options: {
    tool: AiTool;
    stage: "generate" | "repair";
    conversationId: string;
    inputSourceIds: string[];
    mergeMode: boolean;
    currentContent: string;
    currentState: RuntimeState;
    baseSource: AiPendingArtifactBaseSource;
  }) {
    const traceId = createAiDebugTraceId(options.tool, options.stage);

    await appendCopilotDebugEvent({
      traceId,
      tool: options.tool,
      stage: options.stage,
      event: "trace_started",
      payload: {
        actionKind: resolveCopilotActionKind({
          stage: options.stage,
          baseSource: options.baseSource,
          currentContent: options.currentContent,
          currentState: options.currentState
        }),
        mode: options.mergeMode ? "modify" : "new",
        documentKind: documentStore.snapshot.kind,
        filePath: documentStore.snapshot.path || null,
        inputSourceIds: options.inputSourceIds,
        conversationId: options.conversationId
      },
      conversationId: options.conversationId
    });

    return traceId;
  }

  async function appendCopilotRepairRequestedTrace(options: {
    traceId?: string | null;
    tool: AiTool;
    previousRunId?: string | null;
    validationError: string;
    baseSource: AiPendingArtifactBaseSource;
    conversationId: string;
  }) {
    await appendCopilotDebugEvent({
      traceId: options.traceId,
      tool: options.tool,
      stage: "repair",
      event: "repair_requested",
      payload: {
        auto: false,
        previousRunId: options.previousRunId ?? null,
        validationError: options.validationError,
        baseSource: options.baseSource
      },
      conversationId: options.conversationId,
      runId: options.previousRunId ?? null
    });
  }

  async function appendCopilotCancelRequestedTrace(options: {
    traceId?: string | null;
    tool: AiTool;
    stage: "generate" | "repair";
    conversationId: string;
    runId: string;
  }) {
    await appendCopilotDebugEvent({
      traceId: options.traceId,
      tool: options.tool,
      stage: options.stage,
      event: "cancel_requested",
      payload: {
        shellMode: "copilot"
      },
      conversationId: options.conversationId,
      runId: options.runId
    });
  }

  function buildCurrentFileRuntimeScopeKey() {
    const normalizedPath = documentStore.snapshot.path || "__temporary__";
    if (documentStore.snapshot.kind === "drawio-file") {
      return `drawio-file:${normalizedPath}`;
    }

    if (documentStore.snapshot.kind === "mindmap-file") {
      return `mindmap-file:${normalizedPath}`;
    }

    if (documentStore.snapshot.kind === "mermaid-file" || documentStore.snapshot.kind === "empty") {
      return `mermaid-file:${normalizedPath}`;
    }

    return "";
  }

  function resolveSessionShellMode(options: {
    shellMode?: AiShellMode | "";
    scopeKey?: string | null;
  }): AiShellMode {
    if (options.shellMode === "copilot" || options.shellMode === "floating") {
      return options.shellMode;
    }

    if (options.scopeKey) {
      return uiStore.getAiShellMode(options.scopeKey);
    }

    return "floating";
  }

  function shouldProjectPendingInFloating(scopeKey: string) {
    if (uiStore.getAiShellMode(scopeKey) !== "floating") {
      return false;
    }

    return Boolean(
      (scopeKey === aiSessionStore.mermaidBoundKey && aiSessionStore.mermaidSession.open && !aiSessionStore.mermaidSession.panelCollapsed) ||
      (scopeKey === aiSessionStore.drawioBoundKey && aiSessionStore.drawioSession.open && !aiSessionStore.drawioSession.panelCollapsed) ||
      (scopeKey === aiSessionStore.mindmapBoundKey && aiSessionStore.mindmapSession.open && !aiSessionStore.mindmapSession.panelCollapsed)
    );
  }

  async function refreshMermaidRuntimePreview() {
    if (!documentStore.isMermaidDocument) {
      previewStore.clear();
      return;
    }

    if (aiSessionStore.mermaidSession.open && !aiSessionStore.mermaidSession.panelCollapsed) {
      const nextPreviewSource =
        aiSessionStore.mermaidSession.compareShowingOriginal &&
        aiSessionStore.mermaidSession.mode === "modify" &&
        aiSessionStore.mermaidSession.sourceCode.trim()
          ? aiSessionStore.mermaidSession.sourceCode
          : aiSessionStore.mermaidSession.draft;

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

  async function replaceMindmapPreviewDocument(document: unknown) {
    if (!editorStore.mindmapHost) {
      throw new Error(t("mindmap.ai.error.applyUnavailable"));
    }

    editorStore.mindmapHost.replaceDocument(document);
  }

  function getPendingArtifactByScope(scopeKey: string | null) {
    if (!scopeKey) {
      return null;
    }

    return pendingArtifactByScope.value[scopeKey] ?? null;
  }

  function hasActionablePendingArtifact(scopeKey: string | null) {
    const pending = getPendingArtifactByScope(scopeKey);
    return Boolean(pending && !pending.supersededByRunId.trim() && pending.content.trim());
  }

  function updatePendingArtifactByScope(
    scopeKey: string,
    updater: (pending: AiPendingArtifactState | null) => AiPendingArtifactState | null
  ) {
    const nextPending = updater(getPendingArtifactByScope(scopeKey));
    if (!nextPending) {
      if (!(scopeKey in pendingArtifactByScope.value)) {
        return;
      }

      const nextMap = { ...pendingArtifactByScope.value };
      delete nextMap[scopeKey];
      pendingArtifactByScope.value = nextMap;
      return;
    }

    pendingArtifactByScope.value = {
      ...pendingArtifactByScope.value,
      [scopeKey]: nextPending
    };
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
    return createPendingArtifactState({
      conversationId: options.conversationId,
      kind: resolvePendingArtifactKind(options.valid, options.validationError),
      content: options.content,
      validationError: options.validationError,
      sourceRunId: options.runId,
      sourceVersionId: options.versionId?.trim() ?? "",
      baseSource: options.baseSource,
      projectedInFloating: options.projectedInFloating ?? false,
      supersededByRunId: ""
    });
  }

  function upsertPendingArtifactForScope(scopeKey: string | null, pending: AiPendingArtifactState | null) {
    if (!scopeKey) {
      return;
    }

    const nextPending = pending ? createPendingArtifactState(pending) : null;
    if (nextPending && !nextPending.projectedInFloating && nextPending.kind === "success" && shouldProjectPendingInFloating(scopeKey)) {
      nextPending.projectedInFloating = true;
    }
    updatePendingArtifactByScope(scopeKey, () => nextPending);
  }

  function clearPendingArtifactForScope(scopeKey: string | null) {
    if (!scopeKey) {
      return;
    }

    updatePendingArtifactByScope(scopeKey, () => null);
  }

  function clearActivePendingArtifact() {
    clearPendingArtifactForScope(buildCurrentFileRuntimeScopeKey());
  }

  function setPendingArtifactProjectedInFloating(scopeKey: string | null, projected: boolean) {
    if (!scopeKey) {
      return;
    }

    updatePendingArtifactByScope(scopeKey, (pending) =>
      pending
        ? {
            ...pending,
            projectedInFloating: projected
          }
        : null
    );
  }

  function setActivePendingProjectedInFloating(projected: boolean) {
    setPendingArtifactProjectedInFloating(buildCurrentFileRuntimeScopeKey(), projected);
  }

  function markPendingArtifactSuperseded(scopeKey: string | null, runId: string) {
    if (!scopeKey || !runId.trim()) {
      return;
    }

    updatePendingArtifactByScope(scopeKey, (pending) =>
      pending && !pending.supersededByRunId.trim()
        ? {
            ...pending,
            supersededByRunId: runId
          }
        : null
    );
  }

  function restorePendingArtifactSupersede(scopeKey: string | null, runId: string) {
    if (!scopeKey || !runId.trim()) {
      return;
    }

    updatePendingArtifactByScope(scopeKey, (pending) => {
      if (!pending || pending.supersededByRunId !== runId) {
        return pending;
      }

      return {
        ...pending,
        supersededByRunId: ""
      };
    });
  }

  function getPendingArtifactBaseForStage(
    scopeKey: string | null,
    stage: "generate" | "repair"
  ) {
    return resolveAiRuntimePendingBase({
      pendingArtifact: getPendingArtifactByScope(scopeKey),
      requestedStage: stage
    });
  }

  function clearRestoreUndo(scopeKey = buildCurrentFileRuntimeScopeKey()) {
    if (!scopeKey || !(scopeKey in pendingRestoreUndoByFile.value)) {
      return;
    }

    const nextSnapshots = { ...pendingRestoreUndoByFile.value };
    delete nextSnapshots[scopeKey];
    pendingRestoreUndoByFile.value = nextSnapshots;
  }

  function updateRuntimeState(conversationId: string, updater: (state: RuntimeState) => RuntimeState) {
    if (!conversationId) {
      return;
    }

    runtimeByConversationId.value = {
      ...runtimeByConversationId.value,
      [conversationId]: updater({
        ...(runtimeByConversationId.value[conversationId] ?? createDefaultRuntimeState())
      })
    };
  }

  function isDrawioAssistantXmlMessage(message: AiConversationMessage | null | undefined) {
    if (!message || message.role !== "assistant") {
      return false;
    }

    return /^<mxfile\b/i.test(String(message.text ?? "").trimStart());
  }

  function canPersistDrawioPreviewAttachment(message: AiConversationMessage, runStatus?: string | null) {
    return isDrawioAssistantXmlMessage(message) &&
      !String(message.error ?? "").trim() &&
      isSuccessfulDrawioPreviewStatus(runStatus);
  }

  function hasDrawioPreviewAttachment(message: AiConversationMessage) {
    return message.attachments.some((attachment) => attachment.kind === "image" && attachment.previewDataUrl);
  }

  function decodeDataUrlToBinary(dataUrl: string) {
    const [header, payload] = String(dataUrl ?? "").split(",", 2);
    if (!header || !payload || !header.startsWith("data:") || !header.includes(";base64")) {
      throw new Error("Preview export did not return a valid data URL.");
    }

    const mimeType = header.slice(5, header.indexOf(";")) || "application/octet-stream";
    const binary = atob(payload);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }

    return {
      mimeType,
      bytes
    };
  }

  function markDrawioPreviewSyncing(messageId: string, syncing: boolean) {
    if (!messageId) {
      return;
    }

    const nextSyncing = { ...syncingDrawioPreviewMessageIds.value };
    if (syncing) {
      nextSyncing[messageId] = true;
    } else {
      delete nextSyncing[messageId];
    }
    syncingDrawioPreviewMessageIds.value = nextSyncing;
  }

  function markDrawioPreviewDeleting(attachmentId: string, deleting: boolean) {
    if (!attachmentId) {
      return;
    }

    const nextDeleting = { ...deletingDrawioPreviewAttachmentIds.value };
    if (deleting) {
      nextDeleting[attachmentId] = true;
    } else {
      delete nextDeleting[attachmentId];
    }
    deletingDrawioPreviewAttachmentIds.value = nextDeleting;
  }

  async function persistDrawioPreviewAttachment(message: AiConversationMessage, runStatus?: string | null) {
    if (
      !canPersistDrawioPreviewAttachment(message, runStatus) ||
      hasDrawioPreviewAttachment(message) ||
      syncingDrawioPreviewMessageIds.value[message.id]
    ) {
      return false;
    }

    markDrawioPreviewSyncing(message.id, true);
    let preparedSourceIds: string[] = [];

    try {
      const previewDataUrl = await exportDrawioXmlPreviewDataUrl({
        xml: message.text,
        title: documentStore.snapshot.name || "draw.io Preview"
      });
      const previewBinary = decodeDataUrlToBinary(previewDataUrl);
      const prepared = await prepareAiBinarySources({
        items: [
          {
            name: "drawio-preview.png",
            mimeType: previewBinary.mimeType,
            buffer: previewBinary.bytes
          }
        ]
      });

      preparedSourceIds = prepared.sources.map((source) => source.id);
      if (!preparedSourceIds.length) {
        throw new Error(prepared.errors[0] || "Failed to prepare draw.io preview attachment.");
      }

      const updatedMessage = await attachAiMessageInputSources({
        messageId: message.id,
        inputSourceIds: preparedSourceIds
      });
      conversationStore.upsertConversationMessage(updatedMessage);
      return true;
    } catch {
      return false;
    } finally {
      markDrawioPreviewSyncing(message.id, false);
      if (preparedSourceIds.length) {
        await releaseAiInputSources({ sourceIds: preparedSourceIds });
      }
    }
  }

  async function deleteDrawioPreviewAttachment(message: AiConversationMessage) {
    const previewAttachment = message.attachments.find(
      (attachment) => attachment.kind === "image" && attachment.previewDataUrl
    );
    if (!previewAttachment || deletingDrawioPreviewAttachmentIds.value[previewAttachment.id]) {
      return false;
    }

    markDrawioPreviewDeleting(previewAttachment.id, true);
    try {
      await deleteAiAttachment({ attachmentId: previewAttachment.id });
      conversationStore.upsertConversationMessage({
        ...message,
        attachments: message.attachments.filter((attachment) => attachment.id !== previewAttachment.id)
      });
      return true;
    } catch {
      return false;
    } finally {
      markDrawioPreviewDeleting(previewAttachment.id, false);
    }
  }

  async function ensureDrawioPreviewAttachmentsForConversation(conversationId: string) {
    if (!conversationId) {
      return;
    }

    const detail = conversationStore.getConversationDetailById(conversationId);
    if (!detail?.messages.length || detail.conversation.tool !== "drawio") {
      return;
    }

    const runStatusById = new Map(detail.runs.map((run) => [run.id, run.status ?? ""]));
    const staleMessages = detail.messages.filter((message) => {
      const hasPreviewAttachment = message.attachments.some(
        (attachment) => attachment.kind === "image" && attachment.previewDataUrl
      );
      if (!hasPreviewAttachment) {
        return false;
      }

      return !canPersistDrawioPreviewAttachment(
        message,
        message.runId ? runStatusById.get(message.runId) : undefined
      );
    });

    for (const message of staleMessages) {
      await deleteDrawioPreviewAttachment(message);
    }

    const candidates = [...detail.messages]
      .reverse()
      .filter((message) =>
        canPersistDrawioPreviewAttachment(
          message,
          message.runId ? runStatusById.get(message.runId) : undefined
        ) && !hasDrawioPreviewAttachment(message)
      );

    for (const message of candidates) {
      await persistDrawioPreviewAttachment(
        message,
        message.runId ? runStatusById.get(message.runId) : undefined
      );
    }
  }

  async function ensureEventListener() {
    if (listenerReady.value) {
      return;
    }

    await listenToDesktopEvent(aiConversationEventName, (event) => {
      void handleConversationEvent((event as { payload?: unknown })?.payload as AiConversationEvent | undefined);
    });
    listenerReady.value = true;
  }

  async function handleConversationEvent(payload?: AiConversationEvent) {
    if (!payload?.conversationId) {
      return;
    }

    const previousState = runtimeByConversationId.value[payload.conversationId] ?? createDefaultRuntimeState();

    if (payload.eventType === "run_started") {
      updateRuntimeState(payload.conversationId, (state) => ({
        ...state,
        runId: payload.runId,
        pending: true,
        finalizing: false,
        status: payload.status || "running",
        stage: state.stage,
        reasoning: "",
        content: "",
        artifact: "",
        error: "",
        validationError: "",
        toolInvocations: [],
        debugTraceId: state.debugTraceId,
        executionPlan: state.executionPlan
      }));
      return;
    }

    if (payload.eventType === "delta_reasoning") {
      updateRuntimeState(payload.conversationId, (state) => ({
        ...state,
        runId: payload.runId,
        pending: true,
        reasoning: `${state.reasoning}${payload.text ?? ""}`
      }));
      return;
    }

    if (payload.eventType === "delta_content") {
      updateRuntimeState(payload.conversationId, (state) => ({
        ...state,
        runId: payload.runId,
        pending: true,
        content: `${state.content}${payload.text ?? ""}`
      }));
      return;
    }

    if (
      payload.eventType === "tool_started" ||
      payload.eventType === "tool_completed" ||
      payload.eventType === "tool_failed"
    ) {
      if (!payload.toolInvocation) {
        return;
      }

      updateRuntimeState(payload.conversationId, (state) => ({
        ...state,
        runId: payload.runId,
        pending: state.pending || payload.eventType === "tool_started",
        toolInvocations: [...state.toolInvocations, payload.toolInvocation as AiToolInvocation]
      }));
      return;
    }

    if (payload.eventType === "artifact_candidate") {
      updateRuntimeState(payload.conversationId, (state) => ({
        ...state,
        runId: payload.runId,
        artifact: payload.artifact ?? state.artifact,
        status: payload.status || state.status
      }));
      if (autoFinalizeConversationIds.value[payload.conversationId]) {
        await validateAndFinalizeArtifact(payload.conversationId, payload.runId, payload.artifact ?? "");
      }
      return;
    }

    if (payload.eventType === "run_completed") {
      updateRuntimeState(payload.conversationId, (state) => ({
        ...state,
        pending: false,
        status: payload.status || "completed"
      }));
      await conversationStore.refreshConversationDetail(payload.conversationId);
      autoFinalizeConversationIds.value = Object.fromEntries(
        Object.entries(autoFinalizeConversationIds.value).filter(([key]) => key !== payload.conversationId)
      ) as Record<string, true>;
      return;
    }

    if (payload.eventType === "run_failed" || payload.eventType === "run_cancelled") {
      updateRuntimeState(payload.conversationId, (state) => ({
        ...state,
        pending: false,
        status: payload.status || (payload.eventType === "run_cancelled" ? "cancelled" : "failed"),
        error: payload.error ?? state.error,
        content: payload.text ?? state.content
      }));
      if (previousState.baseSource === "pending-artifact" && previousState.scopeKey) {
        restorePendingArtifactSupersede(previousState.scopeKey, payload.runId);
      }
      if (previousState.scopeKey && previousState.tool) {
        const shellMode = resolveSessionShellMode({
          shellMode: previousState.shellMode,
          scopeKey: previousState.scopeKey
        });
        aiSessionStore.syncCopilotRunFailure({
          scopeKey: previousState.scopeKey,
          tool: previousState.tool,
          error: payload.error ?? previousState.error ?? "",
          preservePendingSuccess: previousState.pendingBaseKind === "success",
          shellMode
        });
      }
      await conversationStore.refreshConversationDetail(payload.conversationId);
      autoFinalizeConversationIds.value = Object.fromEntries(
        Object.entries(autoFinalizeConversationIds.value).filter(([key]) => key !== payload.conversationId)
      ) as Record<string, true>;
    }
  }

  async function validateAndFinalizeArtifact(conversationId: string, runId: string, artifact: string) {
    if (!artifact.trim()) {
      return;
    }

    const currentState = runtimeByConversationId.value[conversationId] ?? createDefaultRuntimeState();
    if (currentState.finalizing) {
      return;
    }

    updateRuntimeState(conversationId, (state) => ({
      ...state,
      finalizing: true,
      validationError: ""
    }));

    try {
      const tool = (
        conversationStore.getConversationDetailById(conversationId)?.conversation.tool ??
        conversationStore.getConversationSummaryById(conversationId)?.tool ??
        null
      ) as AiTool | null;
      if (!tool) {
        return;
      }

      const runRecord =
        conversationStore.getConversationDetailById(conversationId)?.runs.find((entry) => entry.id === runId) ??
        null;
      const validation = await validateArtifact(
        conversationId,
        tool,
        artifact,
        runRecord,
        currentState.debugTraceId || null
      );
      const version = await finalizeAiArtifact({
        conversationId,
        runId,
        content: artifact,
        canonicalContent: validation.canonicalContent,
        valid: validation.valid,
        validationError: validation.message,
        apply: false
      });
      conversationStore.prependOptimisticVersion(version);
      await conversationStore.refreshConversationDetail(conversationId);
      if (tool === "drawio") {
        void ensureDrawioPreviewAttachmentsForConversation(conversationId);
      }
      if (currentState.scopeKey && tool) {
        const shellMode = resolveSessionShellMode({
          shellMode: currentState.shellMode,
          scopeKey: currentState.scopeKey
        });
        const currentToolSession = tool === "drawio"
          ? aiSessionStore.getDrawioSessionByKey(currentState.scopeKey)
          : tool === "mindmap"
            ? aiSessionStore.getMindmapSessionByKey(currentState.scopeKey)
            : aiSessionStore.getMermaidSessionByKey(currentState.scopeKey);
        const finalizeResult = buildAiRuntimeFinalizeResult({
          conversationId,
          runId,
          versionId: version.id,
          scopeKey: currentState.scopeKey,
          tool,
          shellMode,
          open: true,
          panelCollapsed: currentToolSession?.panelCollapsed ?? false,
          valid: validation.valid,
          content: validation.canonicalContent || artifact,
          validationError: validation.message,
          baseSource: currentState.baseSource,
          pendingBaseKind: currentState.pendingBaseKind
        });

        if (finalizeResult.shouldRestoreSupersededPending) {
        restorePendingArtifactSupersede(currentState.scopeKey, runId);
          aiSessionStore.syncCopilotRunFailure({
            scopeKey: currentState.scopeKey,
            tool,
            error: validation.message,
            preservePendingSuccess: true,
            shellMode
          });
        } else {
          if (finalizeResult.pendingArtifact) {
            upsertPendingArtifactForScope(
              currentState.scopeKey,
              finalizeResult.pendingArtifact
            );
          }
          aiSessionStore.syncCopilotArtifactFinalizedState({
            scopeKey: currentState.scopeKey,
            tool,
            conversationId,
            runId,
            content: validation.canonicalContent || artifact,
            valid: validation.valid,
            validationError: validation.message,
            shellMode
          });
          if (tool === "drawio") {
            const activeSession = aiSessionStore.getDrawioSessionByKey(currentState.scopeKey);
            if (
              currentState.scopeKey === buildCurrentFileRuntimeScopeKey() &&
              activeSession &&
              finalizeResult.projection.shouldProjectResult &&
              activeSession.proposal.trim()
            ) {
              await replaceDrawioPreview(activeSession.proposal);
            }
          } else if (tool === "mindmap" && validation.previewDocument) {
            const activeSession = aiSessionStore.getMindmapSessionByKey(currentState.scopeKey);
            if (
              currentState.scopeKey === buildCurrentFileRuntimeScopeKey() &&
              activeSession &&
              finalizeResult.projection.shouldProjectResult
            ) {
              await replaceMindmapPreviewDocument(validation.previewDocument);
            }
          } else if (tool === "mermaid" && currentState.scopeKey === buildCurrentFileRuntimeScopeKey()) {
            await refreshMermaidRuntimePreview();
          }
        }
      }
      updateRuntimeState(conversationId, (state) => ({
        ...state,
        pending: false,
        finalizing: false,
        validationError: validation.valid ? "" : validation.message,
        error: validation.valid ? "" : validation.message,
        lastVersionId: version.id,
        status: validation.valid ? "completed-success" : "completed-error"
      }));
    } catch (error) {
      if (currentState.baseSource === "pending-artifact" && currentState.scopeKey) {
        restorePendingArtifactSupersede(currentState.scopeKey, runId);
      }
      if (currentState.scopeKey && currentState.tool) {
        const shellMode = resolveSessionShellMode({
          shellMode: currentState.shellMode,
          scopeKey: currentState.scopeKey
        });
        aiSessionStore.syncCopilotRunFailure({
          scopeKey: currentState.scopeKey,
          tool: currentState.tool,
          error: error instanceof Error ? error.message : String(error),
          preservePendingSuccess: currentState.pendingBaseKind === "success",
          shellMode
        });
      }
      updateRuntimeState(conversationId, (state) => ({
        ...state,
        pending: false,
        finalizing: false,
        validationError: error instanceof Error ? error.message : String(error),
        error: error instanceof Error ? error.message : String(error),
        status: "failed"
      }));
    }
  }

  async function validateArtifact(
    conversationId: string,
    tool: AiTool,
    artifact: string,
    runRecord: AiRun | null,
    debugTraceId?: string | null
  ) {
    if (tool === "mermaid") {
      await renderMermaidSvg(artifact, appStore.mermaidConfig);
      return {
        valid: true,
        message: "",
        canonicalContent: artifact,
        previewDocument: null
      };
    }

    if (tool === "drawio") {
      const { validateDrawioXml } = await import("@/drawio/drawio-host.js");
      const conversationTitle =
        conversationStore.getConversationDetailById(conversationId)?.conversation.title ??
        conversationStore.getConversationSummaryById(conversationId)?.title ??
        documentStore.snapshot.name;
      const canonicalXml = await validateDrawioXml({
        xml: artifact,
        title: conversationTitle || "draw.io Validation"
      });
      if (!hasMeaningfulDrawioDiagram(canonicalXml)) {
        return {
          valid: false,
          message: t("drawio.ai.error.emptyDiagram"),
          canonicalContent: canonicalXml,
          previewDocument: null
        };
      }

      if (!drawioPacks.value.length) {
        drawioPacks.value = await loadAiShapeLibraryPacks("drawio");
      }
      const semanticValidation = await validateDrawioSemantics(
        canonicalXml,
        (runRecord?.executionPlanSnapshot as any) ?? null,
        debugTraceId
      );
      return {
        valid: semanticValidation.valid,
        message: semanticValidation.repairMessage,
        canonicalContent: canonicalXml,
        previewDocument: null
      };
    }

    const {
      isMeaningfulMindmapDocument,
      parseMindmapMarkdownText
    } = await import("@/mindmap/simple-mind-map-host.js");
    const canonicalMarkdown = sanitizeAiMindmapMarkdown(artifact);
    const parseMarkdown = parseMindmapMarkdownText as (text: string, shellDocument?: unknown | null) => unknown;
    const nextDocument = parseMarkdown(canonicalMarkdown, null);
    const valid = isMeaningfulMindmapDocument(nextDocument);
    return {
      valid,
      message: valid ? "" : t("mindmap.ai.error.emptyDiagram"),
      canonicalContent: canonicalMarkdown,
      previewDocument: valid ? appStore.resolveMindmapDocumentTheme(nextDocument) : null
    };
  }

  async function startConversationRun(stage: "generate" | "repair" = "generate", shellMode: AiShellMode = "floating") {
    if (!aiConfigStore.isConfigured) {
      updateRuntimeState(conversationStore.activeConversationId, (state) => ({
        ...state,
        error: t("ai.runtime.error.settingsIncomplete"),
        validationError: t("ai.runtime.error.settingsIncomplete"),
        status: "failed"
      }));
      return null;
    }

    await ensureEventListener();
    await conversationStore.ensureActiveFileConversations();
    const conversationId = conversationStore.activeConversationId;
    const prompt = composerStore.prompt.trim();
    const inputSources = [...composerStore.inputSources];

    if (!conversationId || (!prompt && !inputSources.length)) {
      updateRuntimeState(conversationId, (state) => ({
        ...state,
        error: t("ai.runtime.error.inputRequired"),
        validationError: t("ai.runtime.error.inputRequired"),
        status: "failed"
      }));
      return null;
    }

    const scopeKey = buildCurrentFileRuntimeScopeKey();
    const currentState = runtimeByConversationId.value[conversationId] ?? createDefaultRuntimeState();
    const pendingBase = getPendingArtifactBaseForStage(scopeKey, stage);
    const pendingArtifact = pendingBase.pendingArtifact;
    const effectiveStage = pendingBase.effectiveStage;
    const baseSource = pendingBase.baseSource;
    const pendingBaseKind = pendingBase.pendingArtifactKind;
    let currentContent = conversationStore.activeTool
      ? await captureCurrentDocumentSnapshot(conversationStore.activeTool)
      : documentStore.snapshot.source;
    if (baseSource === "pending-artifact" && pendingArtifact?.kind === "success") {
      currentContent = pendingArtifact.content;
    }
    const mergeMode = resolveAiActionMode(currentContent) === "modify";
    const tool = conversationStore.activeTool ?? "mermaid";
    const previousArtifact =
      effectiveStage === "repair"
        ? (
            baseSource === "pending-artifact"
              ? pendingArtifact?.content ?? null
              : currentState.artifact || currentState.content
          )
        : null;
    const inputSourceIds = inputSources.map((source) => source.id);
    const debugTraceId = await startCopilotDebugTrace({
      tool,
      stage: effectiveStage,
      conversationId,
      inputSourceIds,
      mergeMode,
      currentContent,
      currentState,
      baseSource
    });
    if (effectiveStage === "repair") {
      await appendCopilotRepairRequestedTrace({
        traceId: debugTraceId,
        tool,
        previousRunId: pendingArtifact?.sourceRunId || currentState.runId || null,
        validationError: baseSource === "pending-artifact"
          ? pendingArtifact?.validationError ?? ""
          : currentState.validationError || currentState.error,
        baseSource,
        conversationId
      });
    }
    const executionPlan =
      tool === "drawio"
        ? await resolveCapabilityExecutionPlan({
            tool: "drawio",
            prompt: prompt || "Use the attached sources to continue the current drawing task.",
            mode: mergeMode ? "modify" : "new",
            inputSourceIds,
            manualSkillIds: aiSessionStore.drawioSession.manualSkillIds,
            executionStage: effectiveStage,
            debugTraceId
          })
        : null;

    const userMessage = await appendAiMessage({
      conversationId,
      role: "user",
      text: prompt,
      inputSourceIds
    });

    composerStore.setPrompt("");
    await composerStore.clearInputSources();

    updateRuntimeState(conversationId, (state) => ({
      ...state,
      pending: true,
      status: "running",
      stage: effectiveStage,
      error: "",
      validationError: "",
      toolInvocations: [],
      artifact: effectiveStage === "repair" ? state.artifact : "",
      content: "",
      reasoning: "",
      scopeKey,
      tool,
      shellMode,
      baseSource,
      pendingBaseKind,
      debugTraceId,
      executionPlan
    }));
    autoFinalizeConversationIds.value = {
      ...autoFinalizeConversationIds.value,
      [conversationId]: true
    };

    if (tool && scopeKey) {
      aiSessionStore.syncCopilotRunStart({
        scopeKey,
        tool,
        conversationId,
        stage: effectiveStage,
        pendingArtifact
      });
    }

    try {
    const run = await startAiRun({
      conversationId,
      userMessageId: userMessage.id,
      mergeMode,
      currentContent,
        previousContent: previousArtifact,
      validationError: effectiveStage === "repair"
        ? (
            baseSource === "pending-artifact"
              ? pendingArtifact?.validationError ?? null
              : activeRuntime.value.validationError || activeRuntime.value.error
          )
        : null,
      shellMode,
      runtimeProfileOverride: aiConfigStore.settings.runtimeProfile,
      executionPlanId: executionPlan?.executionPlanId ?? null,
      executionSnapshotHash: executionPlan?.snapshotHash ?? null,
      executionStage: effectiveStage,
      debugTraceId
    });

      if (baseSource === "pending-artifact") {
        markPendingArtifactSuperseded(scopeKey, run.id);
      }
      if (tool && scopeKey) {
        aiSessionStore.syncCopilotRunStart({
          scopeKey,
          tool,
          conversationId,
          runId: run.id,
          stage: effectiveStage,
          pendingArtifact
        });
      }
      await conversationStore.refreshConversationDetail(conversationId);
      return run;
    } catch (error) {
      if (scopeKey && tool) {
        aiSessionStore.syncCopilotRunFailure({
          scopeKey,
          tool,
          error: error instanceof Error ? error.message : String(error),
          preservePendingSuccess: pendingBaseKind === "success",
          shellMode
        });
      }
      updateRuntimeState(conversationId, (state) => ({
        ...state,
        pending: false,
        finalizing: false,
        status: "failed",
        error: error instanceof Error ? error.message : String(error),
        validationError: error instanceof Error ? error.message : String(error),
        debugTraceId,
        executionPlan
      }));
      autoFinalizeConversationIds.value = Object.fromEntries(
        Object.entries(autoFinalizeConversationIds.value).filter(([key]) => key !== conversationId)
      ) as Record<string, true>;
      throw error;
    }
  }

  async function applyVersionToDocument(tool: AiTool, content: string, reason = "ai-version-restore") {
    if (tool === "mermaid") {
      documentStore.applyProposal(content);
      return;
    }

    if (tool === "drawio") {
      if (editorStore.drawioHost) {
        await editorStore.drawioHost.replaceXml({
          xml: content,
          title: documentStore.snapshot.name
        });
        await editorStore.drawioHost.stageXmlForSave(content, reason);
      } else {
        await documentStore.persistExternalSource(content);
      }
      return;
    }

    const {
      parseMindmapDocumentText,
      parseMindmapMarkdownText,
      serializeMindmapDocument
    } = await import("@/mindmap/simple-mind-map-host.js");
    const baseDocument = documentStore.snapshot.source
      ? parseMindmapDocumentText(documentStore.snapshot.source)
      : null;
    const parseMarkdown = parseMindmapMarkdownText as (text: string, shellDocument?: unknown | null) => unknown;
    const nextDocument = parseMarkdown(content, baseDocument ?? null);
    if (editorStore.mindmapHost) {
      editorStore.mindmapHost.replaceDocument(appStore.resolveMindmapDocumentTheme(nextDocument));
    }
    await documentStore.persistExternalSource(serializeMindmapDocument(nextDocument));
  }

  async function captureCurrentDocumentSnapshot(tool: AiTool) {
    if (tool === "mermaid") {
      return documentStore.snapshot.source;
    }

    if (tool === "drawio") {
      if (editorStore.drawioHost?.exportXml) {
        return await editorStore.drawioHost.exportXml();
      }
      return documentStore.snapshot.source;
    }

    if (editorStore.mindmapHost?.serializeDocument) {
      return editorStore.mindmapHost.serializeDocument();
    }

    return documentStore.snapshot.source;
  }

  async function restoreVersion(versionId: string) {
    const tool = conversationStore.activeTool;
    const scopeKey = buildCurrentFileRuntimeScopeKey();
    if (!tool || !scopeKey) {
      return null;
    }

    const contentBeforeRestore = await captureCurrentDocumentSnapshot(tool);
    const version = await conversationStore.restoreVersion(versionId);
    const restoredContent = version.canonicalContent || version.content;

    suppressUndoInvalidation.value = true;
    try {
      await applyVersionToDocument(tool, restoredContent);
    } finally {
      suppressUndoInvalidation.value = false;
    }

    pendingRestoreUndoByFile.value = {
      ...pendingRestoreUndoByFile.value,
      [scopeKey]: {
        scopeKey,
        tool,
        content: contentBeforeRestore,
        restoredContent,
        versionId: version.id,
        createdAt: Date.now()
      }
    };
    updateRuntimeState(version.conversationId, (state) => ({
      ...state,
      lastVersionId: version.id,
      status: "completed-success",
      error: "",
      validationError: ""
    }));
    return version;
  }

  async function undoLastRestoreForCurrentFile() {
    const snapshot = activeRestoreUndo.value;
    if (!snapshot) {
      return false;
    }

    suppressUndoInvalidation.value = true;
    try {
      await applyVersionToDocument(snapshot.tool, snapshot.content, "ai-version-undo");
    } finally {
      suppressUndoInvalidation.value = false;
    }

    clearRestoreUndo(snapshot.scopeKey);
    return true;
  }

  watch(
    () => [documentStore.snapshot.kind, documentStore.snapshot.path],
    (_nextValue, previousValue) => {
      if (!previousValue) {
        return;
      }

      const [previousKind, previousPath] = previousValue;
      const normalizedPath = previousPath || "__temporary__";
      const previousScopeKey =
        previousKind === "drawio-file"
          ? `drawio-file:${normalizedPath}`
          : previousKind === "mindmap-file"
            ? `mindmap-file:${normalizedPath}`
            : previousKind === "mermaid-file" || previousKind === "empty"
              ? `mermaid-file:${normalizedPath}`
              : "";
      const nextScopeKey = buildCurrentFileRuntimeScopeKey();

      if (previousScopeKey && previousScopeKey !== nextScopeKey) {
        clearRestoreUndo(previousScopeKey);
      }
    }
  );

  watch(
    () => documentStore.snapshot.source,
    (nextSource, previousSource) => {
      if (suppressUndoInvalidation.value || nextSource === previousSource) {
        return;
      }

      const snapshot = activeRestoreUndo.value;
      if (!snapshot) {
        return;
      }

      if (String(nextSource ?? "").trim() !== String(snapshot.restoredContent ?? "").trim()) {
        clearRestoreUndo(snapshot.scopeKey);
      }
    }
  );

  async function cancelActiveRun() {
    const runtime = activeRuntime.value;
    if (!runtime.runId) {
      return false;
    }

    if (conversationStore.activeConversationId && runtime.tool) {
      await appendCopilotCancelRequestedTrace({
        traceId: runtime.debugTraceId,
        tool: runtime.tool,
        stage: runtime.stage,
        conversationId: conversationStore.activeConversationId,
        runId: runtime.runId
      });
    }

    await cancelAiRun({ runId: runtime.runId });
    return true;
  }

  async function ensureDrawioPreviewAttachmentsForActiveConversation() {
    if (conversationStore.activeTool !== "drawio" || !conversationStore.activeConversationId) {
      return;
    }

    await ensureDrawioPreviewAttachmentsForConversation(conversationStore.activeConversationId);
  }

  return {
    activeRuntime,
    activeTriggerState,
    activePendingArtifact,
    activeRestoreUndo,
    pendingArtifactByScope,
    pendingRestoreUndoByFile,
    ensureEventListener,
    startConversationRun,
    cancelActiveRun,
    ensureDrawioPreviewAttachmentsForActiveConversation,
    restoreVersion,
    undoLastRestoreForCurrentFile,
    clearRestoreUndo,
    getPendingArtifactByScope,
    hasActionablePendingArtifact,
    buildPendingArtifactForResult,
    upsertPendingArtifactForScope,
    clearPendingArtifactForScope,
    clearActivePendingArtifact,
    setPendingArtifactProjectedInFloating,
    setActivePendingProjectedInFloating,
    markPendingArtifactSuperseded,
    restorePendingArtifactSupersede,
    getPendingArtifactBaseForStage
  };
});
