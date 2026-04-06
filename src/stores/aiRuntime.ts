import { computed, ref } from "vue";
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
  const managedConversationIds = ref<Record<string, true>>({});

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

    if (!managedConversationIds.value[payload.conversationId]) {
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
      await validateAndFinalizeArtifact(payload.conversationId, payload.runId, payload.artifact ?? "");
      return;
    }

    if (payload.eventType === "run_completed") {
      updateRuntimeState(payload.conversationId, (state) => ({
        ...state,
        pending: false,
        status: payload.status || "completed"
      }));
      await conversationStore.refreshConversationDetail(payload.conversationId);
      managedConversationIds.value = Object.fromEntries(
        Object.entries(managedConversationIds.value).filter(([key]) => key !== payload.conversationId)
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
      managedConversationIds.value = Object.fromEntries(
        Object.entries(managedConversationIds.value).filter(([key]) => key !== payload.conversationId)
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

    const mergeMode = resolveAiActionMode(documentStore.snapshot.source) === "modify";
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
    managedConversationIds.value = {
      ...managedConversationIds.value,
      [conversationId]: true
    };

    const run = await startAiRun({
      conversationId,
      userMessageId: userMessage.id,
      mergeMode,
      currentContent: documentStore.snapshot.source,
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

  async function applyVersionToDocument(content: string) {
    const tool = conversationStore.activeTool;
    if (!tool) {
      return;
    }

    if (tool === "mermaid") {
      documentStore.applyProposal(content);
      return;
    }

    if (tool === "drawio") {
      if (editorStore.drawioHost) {
        await editorStore.drawioHost.stageXmlForSave(content, "ai-version-restore");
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

  async function restoreVersion(versionId: string) {
    const version = await conversationStore.restoreVersion(versionId);
    await applyVersionToDocument(version.canonicalContent || version.content);
    updateRuntimeState(version.conversationId, (state) => ({
      ...state,
      lastVersionId: version.id,
      status: "completed-success",
      error: "",
      validationError: ""
    }));
    return version;
  }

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
    ensureEventListener,
    startConversationRun,
    cancelActiveRun,
    restoreVersion
  };
});
