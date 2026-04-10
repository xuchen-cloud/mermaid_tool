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
  prepareAiBinarySources,
  releaseAiInputSources
} from "@/services/aiService";
import { listenToDesktopEvent } from "@/services/desktopApi";
import { t } from "@/services/i18n";
import { exportDrawioXmlPreviewDataUrl } from "@/drawio/drawio-host.js";
import { renderMermaidSvg } from "@/services/mermaidRenderer";
import { aiConversationEventName } from "@/shared/constants.js";
import { resolveAiActionMode, sanitizeAiMindmapMarkdown } from "@/ai-utils.js";
import { useAiStore } from "@/stores/ai";
import { useAiComposerStore } from "@/stores/aiComposer";
import { useAiConversationStore } from "@/stores/aiConversation";
import { useAppStore } from "@/stores/app";
import { useDocumentStore } from "@/stores/document";
import { useEditorStore } from "@/stores/editor";
import type {
  AiConversationMessage,
  AiConversationEvent,
  AiPendingArtifactBaseSource,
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
    toolInvocations: []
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
  const aiStore = useAiStore();
  const appStore = useAppStore();
  const documentStore = useDocumentStore();
  const editorStore = useEditorStore();
  const conversationStore = useAiConversationStore();
  const composerStore = useAiComposerStore();

  const runtimeByConversationId = ref<Record<string, RuntimeState>>({});
  const listenerReady = ref(false);
  const drawioPacks = ref<ShapeLibraryPack[]>([]);
  const autoFinalizeConversationIds = ref<Record<string, true>>({});
  const pendingRestoreUndoByFile = ref<Record<string, RestoreUndoSnapshot>>({});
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
        reasoning: "",
        content: "",
        artifact: "",
        error: "",
        validationError: "",
        toolInvocations: []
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
        aiStore.restorePendingArtifactSupersede(previousState.scopeKey, payload.runId);
      }
      if (previousState.scopeKey && previousState.tool) {
        aiStore.syncCopilotRunFailure({
          scopeKey: previousState.scopeKey,
          tool: previousState.tool,
          error: payload.error ?? previousState.error ?? "",
          preservePendingSuccess: previousState.pendingBaseKind === "success"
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
      const validation = await validateArtifact(conversationId, tool, artifact, runRecord);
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
      const shouldPreservePendingSuccess = Boolean(
        currentState.baseSource === "pending-artifact" &&
        currentState.pendingBaseKind === "success" &&
        !validation.valid
      );
      if (shouldPreservePendingSuccess && currentState.scopeKey) {
        aiStore.restorePendingArtifactSupersede(currentState.scopeKey, runId);
        if (currentState.tool) {
          aiStore.syncCopilotRunFailure({
            scopeKey: currentState.scopeKey,
            tool: currentState.tool,
            error: validation.message,
            preservePendingSuccess: true
          });
        }
      } else if (currentState.scopeKey && tool) {
        aiStore.upsertPendingArtifactForScope(
          currentState.scopeKey,
          aiStore.buildPendingArtifactForResult({
            conversationId,
            runId,
            versionId: version.id,
            valid: validation.valid,
            content: validation.canonicalContent || artifact,
            validationError: validation.message,
            baseSource: currentState.baseSource,
            projectedInFloating: false
          })
        );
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
        aiStore.restorePendingArtifactSupersede(currentState.scopeKey, runId);
      }
      if (currentState.scopeKey && currentState.tool) {
        aiStore.syncCopilotRunFailure({
          scopeKey: currentState.scopeKey,
          tool: currentState.tool,
          error: error instanceof Error ? error.message : String(error),
          preservePendingSuccess: currentState.pendingBaseKind === "success"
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
    runRecord: AiRun | null
  ) {
    if (tool === "mermaid") {
      await renderMermaidSvg(artifact, appStore.mermaidConfig);
      return {
        valid: true,
        message: "",
        canonicalContent: artifact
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
          canonicalContent: canonicalXml
        };
      }

      if (!drawioPacks.value.length) {
        drawioPacks.value = await loadAiShapeLibraryPacks("drawio");
      }
      const semanticValidation = await validateDrawioSemantics(
        canonicalXml,
        (runRecord?.executionPlanSnapshot as any) ?? null
      );
      return {
        valid: semanticValidation.valid,
        message: semanticValidation.repairMessage,
        canonicalContent: canonicalXml
      };
    }

    const {
      isMeaningfulMindmapDocument,
      parseMindmapMarkdownText
    } = await import("@/mindmap/simple-mind-map-host.js");
    const canonicalMarkdown = sanitizeAiMindmapMarkdown(artifact);
    const parseMarkdown = parseMindmapMarkdownText as (text: string, shellDocument?: unknown | null) => unknown;
    const nextDocument = parseMarkdown(canonicalMarkdown, null);
    return {
      valid: isMeaningfulMindmapDocument(nextDocument),
      message: isMeaningfulMindmapDocument(nextDocument)
        ? ""
        : t("mindmap.ai.error.emptyDiagram"),
      canonicalContent: canonicalMarkdown
    };
  }

  async function startConversationRun(stage: "generate" | "repair" = "generate", shellMode: AiShellMode = "floating") {
    if (!aiStore.isConfigured) {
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
    const pendingArtifact = aiStore.activePendingArtifact;
    const effectiveStage =
      pendingArtifact && !pendingArtifact.supersededByRunId && pendingArtifact.kind === "repairable-error"
        ? "repair"
        : stage;
    const baseSource: AiPendingArtifactBaseSource =
      pendingArtifact && !pendingArtifact.supersededByRunId && (
        pendingArtifact.kind === "success" || pendingArtifact.kind === "repairable-error"
      )
        ? "pending-artifact"
        : "document";
    const pendingBaseKind: AiPendingArtifactKind | "" =
      pendingArtifact && !pendingArtifact.supersededByRunId
        ? pendingArtifact.kind
        : "";
    let currentContent = conversationStore.activeTool
      ? await captureCurrentDocumentSnapshot(conversationStore.activeTool)
      : documentStore.snapshot.source;
    if (baseSource === "pending-artifact" && pendingArtifact?.kind === "success") {
      currentContent = pendingArtifact.content;
    }
    const mergeMode = resolveAiActionMode(currentContent) === "modify";
    const previousArtifact =
      effectiveStage === "repair"
        ? (
            baseSource === "pending-artifact"
              ? pendingArtifact?.content ?? null
              : activeRuntime.value.artifact || activeRuntime.value.content
          )
        : null;
    const executionPlan =
      conversationStore.activeTool === "drawio"
        ? await resolveCapabilityExecutionPlan({
            tool: "drawio",
            prompt: prompt || "Use the attached sources to continue the current drawing task.",
            mode: mergeMode ? "modify" : "new",
            inputSourceIds: inputSources.map((source) => source.id),
            manualSkillIds: aiStore.drawioSession.manualSkillIds,
            executionStage: effectiveStage
          })
        : null;

    const userMessage = await appendAiMessage({
      conversationId,
      role: "user",
      text: prompt,
      inputSourceIds: inputSources.map((source) => source.id)
    });

    composerStore.setPrompt("");
    await composerStore.clearInputSources();

    updateRuntimeState(conversationId, (state) => ({
      ...state,
      pending: true,
      status: "running",
      error: "",
      validationError: "",
      toolInvocations: [],
      artifact: effectiveStage === "repair" ? state.artifact : "",
      content: "",
      reasoning: "",
      scopeKey,
      tool: conversationStore.activeTool ?? "",
      shellMode,
      baseSource,
      pendingBaseKind
    }));
    autoFinalizeConversationIds.value = {
      ...autoFinalizeConversationIds.value,
      [conversationId]: true
    };

    if (conversationStore.activeTool && scopeKey) {
      aiStore.syncCopilotRunStart({
        scopeKey,
        tool: conversationStore.activeTool,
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
      runtimeProfileOverride: aiStore.settings.runtimeProfile,
      executionPlanId: executionPlan?.executionPlanId ?? null,
      executionSnapshotHash: executionPlan?.snapshotHash ?? null,
      executionStage: effectiveStage
    });

      if (baseSource === "pending-artifact") {
        aiStore.markPendingArtifactSupersededForCurrentFile(run.id);
      }
      if (conversationStore.activeTool && scopeKey) {
        aiStore.syncCopilotRunStart({
          scopeKey,
          tool: conversationStore.activeTool,
          conversationId,
          runId: run.id,
          stage: effectiveStage,
          pendingArtifact
        });
      }
      await conversationStore.refreshConversationDetail(conversationId);
      return run;
    } catch (error) {
      if (scopeKey && conversationStore.activeTool) {
        aiStore.syncCopilotRunFailure({
          scopeKey,
          tool: conversationStore.activeTool,
          error: error instanceof Error ? error.message : String(error),
          preservePendingSuccess: pendingBaseKind === "success"
        });
      }
      updateRuntimeState(conversationId, (state) => ({
        ...state,
        pending: false,
        finalizing: false,
        status: "failed",
        error: error instanceof Error ? error.message : String(error),
        validationError: error instanceof Error ? error.message : String(error)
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
    const runId = activeRuntime.value.runId;
    if (!runId) {
      return false;
    }

    await cancelAiRun({ runId });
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
    activeRestoreUndo,
    pendingRestoreUndoByFile,
    ensureEventListener,
    startConversationRun,
    cancelActiveRun,
    ensureDrawioPreviewAttachmentsForActiveConversation,
    restoreVersion,
    undoLastRestoreForCurrentFile,
    clearRestoreUndo
  };
});
