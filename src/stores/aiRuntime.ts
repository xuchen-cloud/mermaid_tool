import { computed, ref, watch } from "vue";
import { defineStore } from "pinia";

import {
  appendAiMessage,
  cancelAiRun,
  finalizeAiArtifact,
  startAiRun
} from "@/services/aiConversationService";
import {
  loadAiShapeLibraryPacks,
  resolveCapabilityExecutionPlan,
  validateDrawioSemanticTokens
} from "@/services/aiCapabilityService";
import { listenToDesktopEvent } from "@/services/desktopApi";
import { renderMermaidSvg } from "@/services/mermaidRenderer";
import { aiConversationEventName } from "@/shared/constants.js";
import { resolveAiActionMode, sanitizeAiMindmapMarkdown } from "@/ai-utils.js";
import { useAiStore } from "@/stores/ai";
import { useAiComposerStore } from "@/stores/aiComposer";
import { useAiConversationStore } from "@/stores/aiConversation";
import { useAppStore } from "@/stores/app";
import { useDocumentStore } from "@/stores/document";
import { useEditorStore } from "@/stores/editor";
import type { AiConversationEvent, AiRun, AiShellMode, AiTool, ShapeLibraryPack } from "@/types/workbench";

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
    lastVersionId: ""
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
      return `drawio:${normalizedPath}`;
    }

    if (documentStore.snapshot.kind === "mindmap-file") {
      return `mindmap:${normalizedPath}`;
    }

    if (documentStore.snapshot.kind === "mermaid-file" || documentStore.snapshot.kind === "empty") {
      return `mermaid:${normalizedPath}`;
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
        validationError: ""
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
          message: "draw.io XML loaded but did not contain visible diagram content.",
          canonicalContent: canonicalXml
        };
      }

      if (!drawioPacks.value.length) {
        drawioPacks.value = await loadAiShapeLibraryPacks("drawio");
      }
      const semanticValidation = validateDrawioSemanticTokens(
        canonicalXml,
        (runRecord?.executionPlanSnapshot as any) ?? null,
        drawioPacks.value
      );
      return {
        valid: semanticValidation.valid,
        message: semanticValidation.message,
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
        : "Mindmap output did not contain a meaningful rooted tree.",
      canonicalContent: canonicalMarkdown
    };
  }

  async function startConversationRun(stage: "generate" | "repair" = "generate", shellMode: AiShellMode = "floating") {
    if (!aiStore.isConfigured) {
      updateRuntimeState(conversationStore.activeConversationId, (state) => ({
        ...state,
        error: "AI settings are incomplete.",
        validationError: "AI settings are incomplete.",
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
        error: "Prompt or input sources are required.",
        validationError: "Prompt or input sources are required.",
        status: "failed"
      }));
      return null;
    }

    const currentContent = conversationStore.activeTool
      ? await captureCurrentDocumentSnapshot(conversationStore.activeTool)
      : documentStore.snapshot.source;
    const mergeMode = resolveAiActionMode(currentContent) === "modify";
    const previousArtifact = stage === "repair" ? activeRuntime.value.artifact || activeRuntime.value.content : null;
    const executionPlan =
      conversationStore.activeTool === "drawio"
        ? await resolveCapabilityExecutionPlan({
            tool: "drawio",
            prompt: prompt || "Use the attached sources to continue the current drawing task.",
            mode: mergeMode ? "modify" : "new",
            inputSourceIds: inputSources.map((source) => source.id),
            manualSkillIds: [],
            executionStage: stage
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
      artifact: stage === "repair" ? state.artifact : "",
      content: "",
      reasoning: ""
    }));
    autoFinalizeConversationIds.value = {
      ...autoFinalizeConversationIds.value,
      [conversationId]: true
    };

    const run = await startAiRun({
      conversationId,
      userMessageId: userMessage.id,
      mergeMode,
      currentContent,
      previousContent: previousArtifact,
      validationError: stage === "repair" ? activeRuntime.value.validationError || activeRuntime.value.error : null,
      shellMode,
      executionPlanId: executionPlan?.executionPlanId ?? null,
      executionSnapshotHash: executionPlan?.snapshotHash ?? null,
      executionStage: stage
    });

    await conversationStore.refreshConversationDetail(conversationId);
    return run;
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
          ? `drawio:${normalizedPath}`
          : previousKind === "mindmap-file"
            ? `mindmap:${normalizedPath}`
            : previousKind === "mermaid-file" || previousKind === "empty"
              ? `mermaid:${normalizedPath}`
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

  return {
    activeRuntime,
    activeTriggerState,
    activeRestoreUndo,
    pendingRestoreUndoByFile,
    ensureEventListener,
    startConversationRun,
    cancelActiveRun,
    restoreVersion,
    undoLastRestoreForCurrentFile,
    clearRestoreUndo
  };
});
