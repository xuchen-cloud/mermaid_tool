import {
  defaultAiDrawioSystemPromptTemplate,
  defaultAiDrawioUserPromptTemplate,
  defaultAiMindmapSystemPromptTemplate,
  defaultAiMindmapUserPromptTemplate,
  defaultAiSystemPromptTemplate,
  defaultAiUserPromptTemplate,
  defaultPreviewDimensions
} from "./constants.js";
import {
  buildPptThemeFromMermaidConfig,
  createDefaultMermaidConfig,
  normalizeMermaidConfig,
  stringifyMermaidConfig
} from "../mermaid-config.js";
import { isTauriEnvironment } from "../platform/desktop-api.js";

export function createDraftDocumentState() {
  return {
    name: "scratch.mmd",
    path: null,
    kind: "draft",
    dirty: false
  };
}

export function createEmptyWorkspaceState(sortMode = "name") {
  return {
    rootPath: null,
    rootNode: null,
    nodesByPath: new Map(),
    childrenByPath: new Map(),
    loadedPaths: new Set(),
    expandedPaths: new Set(),
    selectedPath: null,
    sortMode
  };
}

export function createDefaultAiSettingsState() {
  return {
    enabled: false,
    baseUrl: "",
    model: "",
    systemPromptTemplate: defaultAiSystemPromptTemplate,
    userPromptTemplate: defaultAiUserPromptTemplate,
    drawioSystemPromptTemplate: defaultAiDrawioSystemPromptTemplate,
    drawioUserPromptTemplate: defaultAiDrawioUserPromptTemplate,
    mindmapSystemPromptTemplate: defaultAiMindmapSystemPromptTemplate,
    mindmapUserPromptTemplate: defaultAiMindmapUserPromptTemplate,
    token: "",
    tokenConfigured: false,
    clearToken: false,
    runtimeSupported: isTauriEnvironment(),
    loaded: false,
    loadError: ""
  };
}

export function createDefaultAiDialogState() {
  return {
    mode: "new",
    isGenerating: false,
    isValid: false,
    repaired: false,
    hasResult: false,
    resultCode: "",
    model: "",
    error: "",
    diff: { added: 0, removed: 0 },
    statusKey: "ai.status.idle",
    statusMessageKey: "ai.status.idleMessage",
    requestToken: 0
  };
}

export function createDefaultDrawioAiDialogState() {
  return {
    isOpen: false,
    mode: "new",
    isGenerating: false,
    isValid: false,
    repaired: false,
    hasResult: false,
    hasPreviewApplied: false,
    originalXml: "",
    streamText: "",
    thinkingText: "",
    hasStreamedContent: false,
    resultXml: "",
    model: "",
    error: "",
    statusKey: "drawio.ai.status.idle",
    statusMessageKey: "drawio.ai.status.idleMessage",
    requestToken: 0
  };
}

export function createDefaultMindmapAiDialogState() {
  return {
    isOpen: false,
    mode: "new",
    isGenerating: false,
    isValid: false,
    repaired: false,
    hasResult: false,
    hasPreviewApplied: false,
    originalDocument: null,
    streamText: "",
    thinkingText: "",
    hasStreamedContent: false,
    resultMarkdown: "",
    resultDocument: null,
    model: "",
    error: "",
    statusKey: "mindmap.ai.status.idle",
    statusMessageKey: "mindmap.ai.status.idleMessage",
    requestToken: 0
  };
}

export function createDefaultAiInlineState() {
  return {
    isOpen: false,
    mode: "new",
    sourceCode: "",
    prompt: "",
    proposalCode: "",
    hasProposal: false,
    hasUnacceptedChanges: false,
    panelCollapsed: false,
    isGenerating: false,
    isValid: false,
    repaired: false,
    thinkingText: "",
    hasStreamedContent: false,
    model: "",
    error: "",
    diff: { added: 0, removed: 0 },
    statusKey: "ai.status.idle",
    statusMessageKey: "ai.status.idleMessage",
    requestToken: 0
  };
}

export function createDefaultPreviewCompareItemState() {
  return {
    svg: "",
    dimensions: { ...defaultPreviewDimensions },
    error: "",
    scale: 1,
    fitScale: 1,
    autoFit: true
  };
}

export function createDefaultPreviewCompareState() {
  return {
    isActive: false,
    layout: "rows",
    before: createDefaultPreviewCompareItemState(),
    after: createDefaultPreviewCompareItemState()
  };
}

export function createAppState({ uiLanguage, workspaceSortMode, editorFontSize, sidebarCollapsed, editorPaneWidth }) {
  const mermaidConfig = normalizeMermaidConfig(createDefaultMermaidConfig());
  return {
    timers: {
      render: null,
      autoSave: null,
      settingsModalClose: null,
      aiModalClose: null,
      drawioAiModalClose: null,
      aiInlineValidation: null
    },
    status: {
      descriptor: {
        type: "key",
        state: "idle",
        badgeKey: "status.readyBadge",
        messageKey: "status.idleMessage",
        vars: {}
      }
    },
    currentUiLanguage: uiLanguage,
    currentThemeMode: "official",
    currentMermaidConfig: mermaidConfig,
    currentPptTheme: buildPptThemeFromMermaidConfig(mermaidConfig),
    lastValidConfigText: stringifyMermaidConfig(createDefaultMermaidConfig()),
    currentDocument: createDraftDocumentState(),
    currentWorkspace: createEmptyWorkspaceState(workspaceSortMode),
    currentMermaidDocument: null,
    latestSvg: "",
    latestSvgDimensions: { ...defaultPreviewDimensions },
    previewSourceMap: null,
    previewScale: 1,
    previewFitScale: 1,
    previewAutoFit: true,
    previewIsHovered: false,
    previewSpacePressed: false,
    previewPanMode: false,
    previewPanState: null,
    previewHighlightedLines: new Set(),
    previewPrimaryHighlightedLine: null,
    previewCompareState: createDefaultPreviewCompareState(),
    drawioEditor: null,
    mindmapEditor: null,
    mindmapContextMenuState: null,
    contextMenuTarget: null,
    workspaceDropTarget: null,
    workspaceDragState: null,
    workspaceSuppressClickUntil: 0,
    menuDismissGuardUntil: 0,
    inlineRenameState: null,
    editorFontSize,
    workspaceSidebarCollapsed: sidebarCollapsed,
    editorPaneWidth,
    paneResizeState: null,
    editorDocumentNameMeasureContext: null,
    clipboardRasterCache: {
      key: "",
      blob: null,
      bytes: null
    },
    settingsDraftThemeMode: "official",
    settingsDraftUiLanguage: uiLanguage,
    settingsActiveTab: "general",
    settingsAiPromptFamily: "mermaid",
    settingsAiMermaidPromptMode: "default",
    settingsAiDrawioPromptMode: "default",
    settingsAiMindmapPromptMode: "default",
    settingsAiTestState: {
      running: false,
      tone: "idle",
      message: ""
    },
    aiSettingsState: createDefaultAiSettingsState(),
    settingsDraftAi: createDefaultAiSettingsState(),
    aiRequestSequence: 0,
    aiDialogState: createDefaultAiDialogState(),
    drawioAiDialogState: createDefaultDrawioAiDialogState(),
    mindmapAiDialogState: createDefaultMindmapAiDialogState(),
    aiInlineState: createDefaultAiInlineState(),
    aiInlineValidationSequence: 0,
    aiStreamListenerPromise: null
  };
}
