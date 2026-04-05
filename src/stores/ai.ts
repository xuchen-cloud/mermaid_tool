import { computed, ref } from "vue";
import { defineStore } from "pinia";

import {
  buildAiDrawioRequestPayload,
  buildAiMindmapRequestPayload,
  buildAiRequestPayload,
  buildUnifiedDiffModel,
  findMermaidSourceStartIndex,
  resolveAiActionMode,
  sanitizeAiDrawioXml,
  sanitizeAiMermaidText,
  sanitizeAiMindmapMarkdown
} from "@/ai-utils.js";
import {
  aiStreamEventName,
  defaultAiDrawioSystemPromptTemplate,
  defaultAiDrawioUserPromptTemplate,
  defaultAiMindmapSystemPromptTemplate,
  defaultAiMindmapUserPromptTemplate,
  defaultAiSystemPromptTemplate,
  defaultAiUserPromptTemplate
} from "@/app/constants.js";
import {
  cloneAiSettings,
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
  AiMode,
  AiPromptFamily,
  AiPromptMode,
  DrawioAiSession,
  MermaidInlineAiSession,
  MindmapAiSession
} from "@/types/workbench";

function createDefaultMermaidSession(): MermaidInlineAiSession {
  return {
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
    streamBuffer: "",
    thinkingText: "",
    hasStreamedContent: false,
    error: "",
    statusKey: "ai.status.idle",
    statusMessageKey: "ai.status.idleMessage",
    lastValidationError: "",
    lastGeneratedDraft: "",
    model: "",
    requestToken: 0
  };
}

function createDefaultDrawioSession(): DrawioAiSession {
  return {
    open: false,
    mode: "modify",
    prompt: "",
    generating: false,
    valid: false,
    repaired: false,
    proposal: "",
    originalXml: "",
    previewApplied: false,
    compareShowingOriginal: false,
    repairAvailable: false,
    thinkingText: "",
    hasStreamedContent: false,
    error: "",
    statusKey: "drawio.ai.status.idle",
    statusMessageKey: "drawio.ai.status.idleMessage",
    model: "",
    requestToken: 0
  };
}

function createDefaultMindmapSession(): MindmapAiSession {
  return {
    open: false,
    mode: "modify",
    prompt: "",
    generating: false,
    valid: false,
    repaired: false,
    proposal: "",
    originalMarkdown: "",
    originalSource: "",
    previewApplied: false,
    compareShowingOriginal: false,
    repairAvailable: false,
    thinkingText: "",
    hasStreamedContent: false,
    error: "",
    statusKey: "mindmap.ai.status.idle",
    statusMessageKey: "mindmap.ai.status.idleMessage",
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
        session.hasUnacceptedChanges ||
        session.hasProposal
      )
  );
}

function shouldRestoreVisualSession(session: DrawioAiSession | MindmapAiSession) {
  return Boolean(session.previewApplied);
}

function isRepairableProposalFailure(proposal: string, error: string) {
  return Boolean(String(proposal ?? "").trim() && String(error ?? "").trim());
}

export const useAiStore = defineStore("ai", () => {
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
  const mermaidDisplayedSource = computed(() => {
    const documentStore = useDocumentStore();
    if (!mermaidSession.value.open) {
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
        mermaidSession.value.sourceCode.trim() &&
        mermaidSession.value.draft.trim()
    );
  });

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
    const appStore = useAppStore();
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
    const previewStore = usePreviewStore();
    const appStore = useAppStore();
    const documentStore = useDocumentStore();

    if (!documentStore.isMermaidDocument) {
      previewStore.clear();
      return;
    }

    if (
      mermaidSession.value.open &&
      shouldShowMermaidComparePreview.value
    ) {
      await previewStore.renderMermaidCompare(
        mermaidSession.value.sourceCode,
        mermaidSession.value.draft,
        appStore.mermaidConfig
      );
      return;
    }

    if (mermaidSession.value.open && mermaidSession.value.draft.trim()) {
      previewStore.clearCompare();
      await previewStore.renderMermaid(mermaidSession.value.draft, appStore.mermaidConfig);
      return;
    }

    if (mermaidSession.value.open) {
      previewStore.clear();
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

  function handleMermaidStreamChunk(chunk: string) {
    if (!chunk) {
      return;
    }

    if (mermaidSession.value.hasStreamedContent) {
      const nextDraft = `${mermaidSession.value.draft}${chunk}`;
      mermaidSession.value = {
        ...mermaidSession.value,
        draft: nextDraft,
        hasProposal: true,
        hasUnacceptedChanges: nextDraft !== mermaidSession.value.sourceCode,
        thinkingText: "",
        error: "",
        lastValidationError: ""
      };
      scheduleMermaidPreviewRefresh();
      return;
    }

    const combinedText = `${mermaidSession.value.streamBuffer}${chunk}`;
    const mermaidStartIndex = findMermaidSourceStartIndex(combinedText);
    if (mermaidStartIndex < 0) {
      mermaidSession.value = {
        ...mermaidSession.value,
        streamBuffer: combinedText,
        thinkingText: `${mermaidSession.value.thinkingText}${chunk}`
      };
      return;
    }

    const nextDraft = combinedText.slice(mermaidStartIndex);
    mermaidSession.value = {
      ...mermaidSession.value,
      draft: nextDraft,
      streamBuffer: "",
      hasProposal: true,
      hasUnacceptedChanges: nextDraft !== mermaidSession.value.sourceCode,
      hasStreamedContent: true,
      thinkingText: "",
      error: "",
      lastValidationError: ""
    };
    scheduleMermaidPreviewRefresh();
  }

  function handleStreamPayload(payload: any) {
    const requestToken = Number(payload?.requestToken);
    const kind = payload?.kind === "thinking" ? "thinking" : "content";
    const chunk = String(payload?.chunk ?? "");

    if (!chunk || !Number.isInteger(requestToken)) {
      return;
    }

    if (
      mermaidSession.value.open &&
      mermaidSession.value.generating &&
      requestToken === mermaidSession.value.requestToken
    ) {
      if (kind === "thinking" && !mermaidSession.value.hasStreamedContent) {
        mermaidSession.value = {
          ...mermaidSession.value,
          thinkingText: `${mermaidSession.value.thinkingText}${chunk}`
        };
        return;
      }

      if (kind === "content") {
        handleMermaidStreamChunk(chunk);
      }
      return;
    }

    if (
      drawioSession.value.open &&
      drawioSession.value.generating &&
      requestToken === drawioSession.value.requestToken
    ) {
      if (kind === "thinking" && !drawioSession.value.hasStreamedContent) {
        drawioSession.value = {
          ...drawioSession.value,
          thinkingText: `${drawioSession.value.thinkingText}${chunk}`
        };
        return;
      }

      drawioSession.value = {
        ...drawioSession.value,
        proposal: `${drawioSession.value.proposal}${chunk}`,
        thinkingText: "",
        hasStreamedContent: true
      };
      return;
    }

    if (
      mindmapSession.value.open &&
      mindmapSession.value.generating &&
      requestToken === mindmapSession.value.requestToken
    ) {
      if (kind === "thinking" && !mindmapSession.value.hasStreamedContent) {
        mindmapSession.value = {
          ...mindmapSession.value,
          thinkingText: `${mindmapSession.value.thinkingText}${chunk}`
        };
        return;
      }

      mindmapSession.value = {
        ...mindmapSession.value,
        proposal: `${mindmapSession.value.proposal}${chunk}`,
        thinkingText: "",
        hasStreamedContent: true
      };
    }
  }

  async function loadSettings() {
    loadPending.value = true;

    try {
      const snapshot = await loadAiSettings();
      settings.value = cloneAiSettings(snapshot);
      draftSettings.value = {
        ...cloneAiSettings(snapshot),
        token: "",
        clearToken: false
      };
      settingsError.value = "";
    } catch (error) {
      settingsError.value = error instanceof Error ? error.message : String(error);
      throw error;
    } finally {
      loadPending.value = false;
    }
  }

  async function saveSettings() {
    savePending.value = true;
    settingsError.value = "";

    try {
      if (mermaidSession.value.open && !draftSettings.value.enabled) {
        const discarded = await confirmOrCloseMermaidInline({ focusButton: false });
        if (!discarded) {
          return;
        }
      }

      const snapshot = await saveAiSettings({
        enabled: draftSettings.value.enabled,
        baseUrl: draftSettings.value.baseUrl,
        model: draftSettings.value.model,
        systemPromptTemplate: draftSettings.value.systemPromptTemplate,
        userPromptTemplate: draftSettings.value.userPromptTemplate,
        drawioSystemPromptTemplate: draftSettings.value.drawioSystemPromptTemplate,
        drawioUserPromptTemplate: draftSettings.value.drawioUserPromptTemplate,
        mindmapSystemPromptTemplate: draftSettings.value.mindmapSystemPromptTemplate,
        mindmapUserPromptTemplate: draftSettings.value.mindmapUserPromptTemplate,
        token: draftSettings.value.token,
        clearToken: draftSettings.value.clearToken
      });

      settings.value = cloneAiSettings(snapshot);
      draftSettings.value = {
        ...cloneAiSettings(snapshot),
        token: "",
        clearToken: false
      };
      useAppStore().setStatus({
        tone: "success",
        label: t("status.settingsSavedBadge"),
        message: t("status.settingsSaved")
      });
    } catch (error) {
      settingsError.value = error instanceof Error ? error.message : String(error);
      useAppStore().setStatus({
        tone: "error",
        label: t("status.settingsErrorBadge"),
        message: settingsError.value
      });
      throw error;
    } finally {
      savePending.value = false;
    }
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
    const documentStore = useDocumentStore();
    const nextMode = mode ?? resolveAiActionMode(documentStore.snapshot.source);
    clearMermaidValidationTimer();
    clearMermaidPreviewTimer();

    mermaidSession.value = {
      ...createDefaultMermaidSession(),
      open: true,
      mode: nextMode,
      documentPath: documentStore.snapshot.path,
      documentName: documentStore.snapshot.name,
      sourceCode: documentStore.snapshot.source,
      draft: documentStore.snapshot.source
    };

    await refreshMermaidPreview();
  }

  async function closeMermaidInline(options: { restorePreview?: boolean } = {}) {
    clearMermaidValidationTimer();
    clearMermaidPreviewTimer();
    mermaidSession.value = createDefaultMermaidSession();

    if (options.restorePreview !== false) {
      await refreshMermaidPreview();
      return;
    }

    usePreviewStore().clearCompare();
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

    if (options.confirm !== false && isMermaidSessionDirty(mermaidSession.value)) {
      const shouldDiscard = window.confirm(t("ai.inline.discardConfirm"));
      if (!shouldDiscard) {
        return false;
      }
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
      ...mermaidSession.value,
      panelCollapsed: false
    };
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
      error: "",
      lastValidationError: "",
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

    useDocumentStore().applyProposal(proposal);
    await closeMermaidInline({ restorePreview: false });
    useAppStore().setStatus({
      tone: "success",
      label: t("status.savedBadge"),
      message: t("ai.status.appliedMessage")
    });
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
    if (!prompt) {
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
    const sourceCode = mermaidSession.value.sourceCode;
    mermaidSession.value = {
      ...mermaidSession.value,
      open: true,
      generating: true,
      prompt,
      hasProposal: false,
      panelCollapsed: true,
      valid: false,
      repaired: false,
      error: "",
      streamBuffer: "",
      thinkingText: "",
      hasStreamedContent: false,
      statusKey: "ai.status.generating",
      statusMessageKey: "ai.status.generatingMessage",
      lastValidationError: "",
      requestToken
    };

    try {
      const firstPayload = buildAiRequestPayload({
        prompt,
        mode: mermaidSession.value.mode === "modify" ? "merge" : "new",
        currentCode: mermaidSession.value.mode === "modify" ? sourceCode : "",
        previousCode: null,
        validationError: null,
        requestToken
      });
      let result = await generateAiMermaidStream(firstPayload);
      let proposal = sanitizeAiMermaidText(result.mermaidText || mermaidSession.value.draft);
      let validation = await validateMermaidProposal(proposal);
      let repaired = false;

      if (!validation.valid) {
        mermaidSession.value = {
          ...mermaidSession.value,
          draft: proposal || mermaidSession.value.draft,
          hasProposal: Boolean(proposal.trim()),
          hasUnacceptedChanges: (proposal || mermaidSession.value.draft) !== sourceCode,
          generating: true,
          panelCollapsed: true,
          streamBuffer: "",
          thinkingText: "",
          hasStreamedContent: false,
          statusKey: "ai.status.repairing",
          statusMessageKey: "ai.status.repairingMessage",
          lastGeneratedDraft: proposal
        };
        scheduleMermaidPreviewRefresh(0);

        const repairPayload = buildAiRequestPayload({
          prompt,
          mode: mermaidSession.value.mode === "modify" ? "merge" : "new",
          currentCode: mermaidSession.value.mode === "modify" ? sourceCode : "",
          previousCode: proposal,
          validationError: validation.message,
          requestToken
        });
        result = await generateAiMermaidStream(repairPayload);
        proposal = sanitizeAiMermaidText(result.mermaidText || mermaidSession.value.draft);
        validation = await validateMermaidProposal(proposal);
        repaired = true;
      }

      if (requestToken !== mermaidSession.value.requestToken) {
        return;
      }

      mermaidSession.value = {
        ...mermaidSession.value,
        open: true,
        generating: false,
        valid: validation.valid,
        repaired,
        draft: proposal || mermaidSession.value.draft,
        hasProposal: Boolean(proposal.trim()),
        hasUnacceptedChanges: (proposal || mermaidSession.value.draft) !== sourceCode,
        streamBuffer: "",
        thinkingText: "",
        hasStreamedContent: Boolean(proposal.trim()),
        error: validation.valid ? "" : validation.message,
        statusKey: validation.valid ? "ai.status.valid" : "ai.status.invalid",
        statusMessageKey: validation.valid
          ? "ai.status.validMessage"
          : "ai.status.invalidMessage",
        lastValidationError: validation.valid ? "" : validation.message,
        lastGeneratedDraft: proposal || mermaidSession.value.lastGeneratedDraft,
        model: result.model
      };

      await refreshMermaidPreview();
    } catch (error) {
      if (requestToken !== mermaidSession.value.requestToken) {
        return;
      }

      mermaidSession.value = {
        ...mermaidSession.value,
        generating: false,
        panelCollapsed: true,
        thinkingText: "",
        error: error instanceof Error ? error.message : String(error),
        statusKey: "ai.status.invalid",
        statusMessageKey: "ai.status.invalidMessage"
      };
    }
  }

  async function repairMermaidInline() {
    if (!isConfigured.value || mermaidSession.value.generating) {
      return;
    }

    const prompt = mermaidSession.value.prompt.trim();
    const previousCode = mermaidSession.value.lastGeneratedDraft || mermaidSession.value.draft;
    const validationError = mermaidSession.value.lastValidationError || mermaidSession.value.error;
    if (!prompt || !previousCode.trim() || !validationError.trim()) {
      return;
    }

    clearMermaidValidationTimer();
    clearMermaidPreviewTimer();
    await ensureStreamListener();
    const requestToken = ++requestSequence.value;
    const sourceCode = mermaidSession.value.sourceCode;
    mermaidSession.value = {
      ...mermaidSession.value,
      generating: true,
      panelCollapsed: true,
      error: "",
      streamBuffer: "",
      thinkingText: "",
      hasStreamedContent: false,
      statusKey: "ai.status.repairing",
      statusMessageKey: "ai.status.repairingMessage",
      requestToken
    };

    try {
      const repairPayload = buildAiRequestPayload({
        prompt,
        mode: mermaidSession.value.mode === "modify" ? "merge" : "new",
        currentCode: mermaidSession.value.mode === "modify" ? sourceCode : "",
        previousCode,
        validationError,
        requestToken
      });
      const result = await generateAiMermaidStream(repairPayload);
      const proposal = sanitizeAiMermaidText(result.mermaidText || mermaidSession.value.draft);
      const validation = await validateMermaidProposal(proposal);

      if (requestToken !== mermaidSession.value.requestToken) {
        return;
      }

      mermaidSession.value = {
        ...mermaidSession.value,
        generating: false,
        valid: validation.valid,
        repaired: true,
        draft: proposal || mermaidSession.value.draft,
        hasProposal: Boolean(proposal.trim()),
        hasUnacceptedChanges: (proposal || mermaidSession.value.draft) !== sourceCode,
        streamBuffer: "",
        thinkingText: "",
        hasStreamedContent: Boolean(proposal.trim()),
        error: validation.valid ? "" : validation.message,
        statusKey: validation.valid ? "ai.status.valid" : "ai.status.invalid",
        statusMessageKey: validation.valid
          ? "ai.status.validMessage"
          : "ai.status.invalidMessage",
        lastValidationError: validation.valid ? "" : validation.message,
        lastGeneratedDraft: proposal || mermaidSession.value.lastGeneratedDraft,
        model: result.model
      };

      await refreshMermaidPreview();
    } catch (error) {
      if (requestToken !== mermaidSession.value.requestToken) {
        return;
      }

      mermaidSession.value = {
        ...mermaidSession.value,
        generating: false,
        panelCollapsed: true,
        error: error instanceof Error ? error.message : String(error),
        statusKey: "ai.status.invalid",
        statusMessageKey: "ai.status.invalidMessage"
      };
    }
  }

  async function getCurrentDrawioXmlForAi() {
    const documentStore = useDocumentStore();
    const editorStore = useEditorStore();

    if (documentStore.snapshot.kind !== "drawio-file") {
      return "";
    }

    if (editorStore.drawioHost?.exportXml) {
      return sanitizeAiDrawioXml(await editorStore.drawioHost.exportXml());
    }

    return sanitizeAiDrawioXml(documentStore.snapshot.source);
  }

  async function openDrawioSession(mode?: AiMode) {
    const currentXml = await getCurrentDrawioXmlForAi();
    const nextMode = mode ?? (isMeaningfulDrawioDiagram(currentXml) ? "modify" : "new");

    drawioSession.value = {
      ...createDefaultDrawioSession(),
      open: true,
      mode: nextMode,
      originalXml: currentXml
    };
  }

  async function closeDrawioSession(options: { restorePreview?: boolean } = {}) {
    const editorStore = useEditorStore();
    const session = drawioSession.value;

    if (session.generating) {
      requestSequence.value += 1;
    }

    if (
      options.restorePreview !== false &&
      shouldRestoreVisualSession(session) &&
      session.originalXml &&
      editorStore.drawioHost
    ) {
      await replaceDrawioPreview(session.originalXml);
      await editorStore.drawioHost.stageXmlForSave(session.originalXml, "ai-cancel-revert");
    }

    drawioSession.value = createDefaultDrawioSession();
  }

  async function validateDrawioProposal(source: string) {
    const nextXml = sanitizeAiDrawioXml(source);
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
        title: useDocumentStore().snapshot.name
      });

      if (!isMeaningfulDrawioDiagram(canonicalXml)) {
        return {
          valid: false,
          message: t("drawio.ai.error.emptyDiagram"),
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
    const editorStore = useEditorStore();
    const documentStore = useDocumentStore();

    if (!editorStore.drawioHost) {
      throw new Error(t("drawio.ai.error.applyUnavailable"));
    }

    await editorStore.drawioHost.replaceXml({
      xml,
      title: documentStore.snapshot.name
    });
  }

  async function finalizeDrawioPreviewSession(options: {
    requestToken: number;
    proposal: string;
    validation: Awaited<ReturnType<typeof validateDrawioProposal>>;
    model: string;
    repaired: boolean;
    currentXml: string;
  }) {
    const {
      requestToken,
      proposal,
      validation,
      model,
      repaired,
      currentXml
    } = options;

    if (requestToken !== drawioSession.value.requestToken) {
      return;
    }

    if (validation.valid) {
      drawioSession.value = {
        ...drawioSession.value,
        open: true,
        generating: true,
        valid: true,
        repaired,
        proposal: validation.canonicalXml,
        previewApplied: false,
        compareShowingOriginal: false,
        repairAvailable: false,
        thinkingText: "",
        hasStreamedContent: true,
        error: "",
        statusKey: "drawio.ai.status.rendering",
        statusMessageKey: "drawio.ai.status.renderingMessage",
        model
      };

      await replaceDrawioPreview(validation.canonicalXml);

      if (requestToken !== drawioSession.value.requestToken) {
        await replaceDrawioPreview(currentXml);
        await useEditorStore().drawioHost?.stageXmlForSave(currentXml, "ai-cancel-revert");
        return;
      }
    }

    drawioSession.value = {
      ...drawioSession.value,
      open: true,
      generating: false,
      valid: validation.valid,
      repaired,
      proposal: validation.valid ? validation.canonicalXml : proposal,
      previewApplied: validation.valid,
      compareShowingOriginal: false,
      repairAvailable: !validation.valid && isRepairableProposalFailure(proposal, validation.message),
      thinkingText: "",
      hasStreamedContent: Boolean((validation.valid ? validation.canonicalXml : proposal).trim()),
      error: validation.valid ? "" : validation.message,
      statusKey: validation.valid ? "drawio.ai.status.valid" : "drawio.ai.status.invalid",
      statusMessageKey: validation.valid
        ? "drawio.ai.status.validMessage"
        : "drawio.ai.status.invalidMessage",
      model
    };
  }

  async function runDrawioRepairAttempt(options: {
    prompt: string;
    currentXml: string;
    previousXml: string;
    validationError: string;
    requestToken: number;
  }) {
    drawioSession.value = {
      ...drawioSession.value,
      open: true,
      generating: true,
      valid: false,
      proposal: "",
      previewApplied: false,
      compareShowingOriginal: false,
      repairAvailable: false,
      thinkingText: "",
      hasStreamedContent: false,
      error: "",
      statusKey: "drawio.ai.status.repairing",
      statusMessageKey: "drawio.ai.status.repairingMessage",
      requestToken: options.requestToken
    };

    const repairPayload = buildAiDrawioRequestPayload({
      prompt: options.prompt,
      mode: drawioSession.value.mode === "modify" ? "merge" : "new",
      currentXml: options.currentXml,
      previousXml: options.previousXml,
      validationError: options.validationError,
      requestToken: options.requestToken
    });
    const result = await generateAiDrawioStream(repairPayload);
    const proposal = sanitizeAiDrawioXml(result.drawioXml || drawioSession.value.proposal);
    const validation = await validateDrawioProposal(proposal);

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
    if (!prompt) {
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

    await ensureStreamListener();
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

    drawioSession.value = {
      ...drawioSession.value,
      open: true,
      generating: true,
      error: "",
      prompt,
      proposal: "",
      thinkingText: "",
      hasStreamedContent: false,
      previewApplied: false,
      compareShowingOriginal: false,
      repairAvailable: false,
      statusKey: "drawio.ai.status.generating",
      statusMessageKey: "drawio.ai.status.generatingMessage",
      requestToken
    };

    try {
      const firstPayload = buildAiDrawioRequestPayload({
        prompt,
        mode: drawioSession.value.mode === "modify" ? "merge" : "new",
        currentXml,
        previousXml: null,
        validationError: null,
        requestToken
      });
      let result = await generateAiDrawioStream(firstPayload);
      let proposal = sanitizeAiDrawioXml(result.drawioXml || drawioSession.value.proposal);
      let validation = await validateDrawioProposal(proposal);
      let repaired = false;

      if (!validation.valid) {
        ({ result, proposal, validation, repaired } = await runDrawioRepairAttempt({
          prompt,
          currentXml,
          previousXml: proposal,
          validationError: validation.message,
          requestToken
        }));
      }

      await finalizeDrawioPreviewSession({
        requestToken,
        proposal,
        validation,
        model: result.model,
        repaired,
        currentXml
      });
    } catch (error) {
      if (requestToken !== drawioSession.value.requestToken) {
        return;
      }

      drawioSession.value = {
        ...drawioSession.value,
        generating: false,
        valid: false,
        previewApplied: false,
        compareShowingOriginal: false,
        repairAvailable: false,
        error: error instanceof Error ? error.message : String(error),
        thinkingText: "",
        statusKey: "drawio.ai.status.invalid",
        statusMessageKey: "drawio.ai.status.invalidMessage"
      };
    }
  }

  async function toggleDrawioComparePreview() {
    const session = drawioSession.value;

    if (
      !session.open ||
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
      compareShowingOriginal: nextShowingOriginal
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

    try {
      const {
        result,
        proposal,
        validation,
        repaired
      } = await runDrawioRepairAttempt({
        prompt: session.prompt.trim(),
        currentXml,
        previousXml: session.proposal,
        validationError: session.error,
        requestToken
      });

      await finalizeDrawioPreviewSession({
        requestToken,
        proposal,
        validation,
        model: result.model,
        repaired,
        currentXml
      });
    } catch (error) {
      if (requestToken !== drawioSession.value.requestToken) {
        return;
      }

      drawioSession.value = {
        ...drawioSession.value,
        generating: false,
        valid: false,
        previewApplied: false,
        compareShowingOriginal: false,
        repairAvailable: false,
        error: error instanceof Error ? error.message : String(error),
        thinkingText: "",
        statusKey: "drawio.ai.status.invalid",
        statusMessageKey: "drawio.ai.status.invalidMessage",
        requestToken
      };
    }
  }

  async function applyDrawioSession() {
    if (!drawioSession.value.previewApplied || !drawioSession.value.valid || !drawioSession.value.proposal) {
      return;
    }

    const editorStore = useEditorStore();
    if (!editorStore.drawioHost) {
      return;
    }

    if (drawioSession.value.compareShowingOriginal) {
      await replaceDrawioPreview(drawioSession.value.proposal);
    }

    await editorStore.drawioHost.stageXmlForSave(drawioSession.value.proposal, "ai-apply");
    drawioSession.value = createDefaultDrawioSession();
    useAppStore().setStatus({
      tone: "success",
      label: t("status.savedBadge"),
      message: t("drawio.ai.status.appliedMessage")
    });
  }

  async function getCurrentMindmapSourceForAi() {
    const documentStore = useDocumentStore();
    const editorStore = useEditorStore();

    if (documentStore.snapshot.kind !== "mindmap-file") {
      return "";
    }

    if (editorStore.mindmapHost?.serializeDocument) {
      return String(editorStore.mindmapHost.serializeDocument() ?? "");
    }

    return String(documentStore.snapshot.source ?? "");
  }

  async function getCurrentMindmapMarkdownForAi() {
    const documentStore = useDocumentStore();
    const editorStore = useEditorStore();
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
    const documentStore = useDocumentStore();
    const editorStore = useEditorStore();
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
    const documentStore = useDocumentStore();
    const { isMeaningfulMindmapDocument } = await loadMindmapModule();
    const originalDocument = await getCurrentMindmapDocumentForAi();
    const originalMarkdown = await getCurrentMindmapMarkdownForAi();
    const originalSource = await getCurrentMindmapSourceForAi();
    const nextMode = mode ?? (isMeaningfulMindmapDocument(originalDocument) ? "modify" : "new");

    mindmapSession.value = {
      ...createDefaultMindmapSession(),
      open: true,
      mode: nextMode,
      originalMarkdown,
      originalSource: originalSource || documentStore.snapshot.source
    };
  }

  async function closeMindmapSession(options: { restorePreview?: boolean } = {}) {
    const editorStore = useEditorStore();
    const session = mindmapSession.value;
    const { parseMindmapDocumentText } = await loadMindmapModule();

    if (session.generating) {
      requestSequence.value += 1;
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
    const editorStore = useEditorStore();

    if (!editorStore.mindmapHost) {
      throw new Error(t("mindmap.ai.error.applyUnavailable"));
    }

    editorStore.mindmapHost.replaceDocument(document);
  }

  async function finalizeMindmapPreviewSession(options: {
    requestToken: number;
    proposal: string;
    validation: Awaited<ReturnType<typeof validateMindmapProposal>>;
    model: string;
    repaired: boolean;
    originalSource: string;
  }) {
    const {
      requestToken,
      proposal,
      validation,
      model,
      repaired,
      originalSource
    } = options;

    if (requestToken !== mindmapSession.value.requestToken) {
      return;
    }

    if (validation.valid && validation.document) {
      mindmapSession.value = {
        ...mindmapSession.value,
        open: true,
        generating: true,
        valid: true,
        repaired,
        proposal: validation.canonicalMarkdown,
        previewApplied: false,
        compareShowingOriginal: false,
        repairAvailable: false,
        thinkingText: "",
        hasStreamedContent: true,
        error: "",
        statusKey: "mindmap.ai.status.rendering",
        statusMessageKey: "mindmap.ai.status.renderingMessage",
        model
      };

      await replaceMindmapPreviewDocument(validation.document);

      if (requestToken !== mindmapSession.value.requestToken) {
        if (originalSource) {
          const { parseMindmapDocumentText } = await loadMindmapModule();
          await replaceMindmapPreviewDocument(parseMindmapDocumentText(originalSource));
        }
        return;
      }
    } else if (validation.valid) {
      throw new Error(t("mindmap.ai.error.applyUnavailable"));
    }

    mindmapSession.value = {
      ...mindmapSession.value,
      open: true,
      generating: false,
      valid: validation.valid,
      repaired,
      proposal: validation.valid ? validation.canonicalMarkdown : proposal,
      previewApplied: validation.valid,
      compareShowingOriginal: false,
      repairAvailable: !validation.valid && isRepairableProposalFailure(proposal, validation.message),
      thinkingText: "",
      hasStreamedContent: Boolean((validation.valid ? validation.canonicalMarkdown : proposal).trim()),
      error: validation.valid ? "" : validation.message,
      statusKey: validation.valid ? "mindmap.ai.status.valid" : "mindmap.ai.status.invalid",
      statusMessageKey: validation.valid
        ? "mindmap.ai.status.validMessage"
        : "mindmap.ai.status.invalidMessage",
      model
    };
  }

  async function runMindmapRepairAttempt(options: {
    prompt: string;
    currentMarkdown: string;
    previousMarkdown: string;
    validationError: string;
    requestToken: number;
    originalDocument: unknown | null;
  }) {
    mindmapSession.value = {
      ...mindmapSession.value,
      open: true,
      generating: true,
      valid: false,
      proposal: "",
      previewApplied: false,
      compareShowingOriginal: false,
      repairAvailable: false,
      thinkingText: "",
      hasStreamedContent: false,
      error: "",
      statusKey: "mindmap.ai.status.repairing",
      statusMessageKey: "mindmap.ai.status.repairingMessage",
      requestToken: options.requestToken
    };

    const repairPayload = buildAiMindmapRequestPayload({
      prompt: options.prompt,
      mode: mindmapSession.value.mode === "modify" ? "merge" : "new",
      currentMarkdown: options.currentMarkdown,
      previousMarkdown: options.previousMarkdown,
      validationError: options.validationError,
      requestToken: options.requestToken
    });
    const result = await generateAiMindmapStream(repairPayload);
    const proposal = sanitizeAiMindmapMarkdown(result.mindmapMarkdown || mindmapSession.value.proposal);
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
    if (!prompt) {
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

    mindmapSession.value = {
      ...mindmapSession.value,
      open: true,
      generating: true,
      error: "",
      prompt,
      proposal: "",
      thinkingText: "",
      hasStreamedContent: false,
      previewApplied: false,
      compareShowingOriginal: false,
      repairAvailable: false,
      statusKey: "mindmap.ai.status.generating",
      statusMessageKey: "mindmap.ai.status.generatingMessage",
      requestToken
    };

    try {
      const firstPayload = buildAiMindmapRequestPayload({
        prompt,
        mode: mindmapSession.value.mode === "modify" ? "merge" : "new",
        currentMarkdown,
        previousMarkdown: null,
        validationError: null,
        requestToken
      });
      let result = await generateAiMindmapStream(firstPayload);
      let proposal = sanitizeAiMindmapMarkdown(result.mindmapMarkdown || mindmapSession.value.proposal);
      let validation = await validateMindmapProposal(proposal, originalDocument);
      let repaired = false;

      if (!validation.valid) {
        ({ result, proposal, validation, repaired } = await runMindmapRepairAttempt({
          prompt,
          currentMarkdown,
          previousMarkdown: proposal,
          validationError: validation.message,
          requestToken,
          originalDocument
        }));
      }

      await finalizeMindmapPreviewSession({
        requestToken,
        proposal,
        validation,
        model: result.model,
        repaired,
        originalSource
      });
    } catch (error) {
      if (requestToken !== mindmapSession.value.requestToken) {
        return;
      }

      mindmapSession.value = {
        ...mindmapSession.value,
        generating: false,
        valid: false,
        previewApplied: false,
        compareShowingOriginal: false,
        repairAvailable: false,
        error: error instanceof Error ? error.message : String(error),
        thinkingText: "",
        statusKey: "mindmap.ai.status.invalid",
        statusMessageKey: "mindmap.ai.status.invalidMessage"
      };
    }
  }

  async function toggleMindmapComparePreview() {
    const session = mindmapSession.value;

    if (
      !session.open ||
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
      compareShowingOriginal: nextShowingOriginal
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

    try {
      const {
        result,
        proposal,
        validation,
        repaired
      } = await runMindmapRepairAttempt({
        prompt: session.prompt.trim(),
        currentMarkdown,
        previousMarkdown: session.proposal,
        validationError: session.error,
        requestToken,
        originalDocument
      });

      await finalizeMindmapPreviewSession({
        requestToken,
        proposal,
        validation,
        model: result.model,
        repaired,
        originalSource: session.originalSource
      });
    } catch (error) {
      if (requestToken !== mindmapSession.value.requestToken) {
        return;
      }

      mindmapSession.value = {
        ...mindmapSession.value,
        generating: false,
        valid: false,
        previewApplied: false,
        compareShowingOriginal: false,
        repairAvailable: false,
        error: error instanceof Error ? error.message : String(error),
        thinkingText: "",
        statusKey: "mindmap.ai.status.invalid",
        statusMessageKey: "mindmap.ai.status.invalidMessage",
        requestToken
      };
    }
  }

  async function applyMindmapSession() {
    if (!mindmapSession.value.previewApplied || !mindmapSession.value.valid) {
      return;
    }

    const editorStore = useEditorStore();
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

    await useDocumentStore().persistExternalSource(editorStore.mindmapHost.serializeDocument());
    mindmapSession.value = createDefaultMindmapSession();
    useAppStore().setStatus({
      tone: "success",
      label: t("status.savedBadge"),
      message: t("mindmap.ai.status.appliedMessage")
    });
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
    mermaidSession,
    drawioSession,
    mindmapSession,
    isConfigured,
    mermaidPromptMode,
    drawioPromptMode,
    mindmapPromptMode,
    mermaidDisplayedSource,
    mermaidDiffModel,
    shouldShowMermaidComparePreview,
    loadSettings,
    saveSettings,
    runConnectionTest,
    setPromptFamily,
    setPromptMode,
    openMermaidInline,
    closeMermaidInline,
    confirmOrCloseMermaidInline,
    discardMermaidInline,
    reopenMermaidInlinePrompt,
    handleMermaidDraftChange,
    acceptMermaidInline,
    generateMermaidInline,
    repairMermaidInline,
    refreshMermaidPreview,
    closeActiveContextualAi,
    openDrawioSession,
    closeDrawioSession,
    generateDrawioSession,
    repairDrawioSession,
    toggleDrawioComparePreview,
    applyDrawioSession,
    openMindmapSession,
    closeMindmapSession,
    generateMindmapSession,
    repairMindmapSession,
    toggleMindmapComparePreview,
    applyMindmapSession
  };
});
