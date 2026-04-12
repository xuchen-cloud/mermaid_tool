import type {
  AiSettingsSnapshot,
  DrawioAiSession,
  MermaidInlineAiSession,
  MindmapAiSession
} from "@/types/workbench";

export const TEMP_MERMAID_SESSION_KEY = "mermaid-file::__temporary__";
export const TEMP_DRAWIO_SESSION_KEY = "drawio-file::__temporary__";
export const TEMP_MINDMAP_SESSION_KEY = "mindmap-file::__temporary__";

export function createDefaultAiSettingsSnapshot(): AiSettingsSnapshot {
  return {
    enabled: false,
    baseUrl: "",
    model: "",
    runtimeProfile: "auto",
    systemPromptTemplate: "",
    userPromptTemplate: "",
    drawioSystemPromptTemplate: "",
    drawioUserPromptTemplate: "",
    mindmapSystemPromptTemplate: "",
    mindmapUserPromptTemplate: "",
    debugLoggingEnabled: false,
    debugLogDir: "",
    tokenConfigured: false,
    runtimeSupported: false
  };
}

export function createDefaultMermaidSession(): MermaidInlineAiSession {
  return {
    inputSources: [],
    inputBusy: false,
    inputDragActive: false,
    inputError: "",
    manualSkillIds: [],
    executionPlan: null,
    open: false,
    mode: "modify",
    conversationId: "",
    runId: "",
    userMessageId: "",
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
    composerMode: "default",
    adjustmentError: "",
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
    requestToken: 0,
    debugTraceId: ""
  };
}

export function createDefaultDrawioSession(): DrawioAiSession {
  return {
    inputSources: [],
    inputBusy: false,
    inputDragActive: false,
    inputError: "",
    manualSkillIds: [],
    executionPlan: null,
    open: false,
    mode: "modify",
    conversationId: "",
    runId: "",
    userMessageId: "",
    prompt: "",
    panelCollapsed: false,
    generating: false,
    valid: false,
    repaired: false,
    composerMode: "default",
    adjustmentError: "",
    proposalLikeContent: "",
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
    requestToken: 0,
    debugTraceId: ""
  };
}

export function createDefaultMindmapSession(): MindmapAiSession {
  return {
    inputSources: [],
    inputBusy: false,
    inputDragActive: false,
    inputError: "",
    manualSkillIds: [],
    executionPlan: null,
    open: false,
    mode: "modify",
    conversationId: "",
    runId: "",
    userMessageId: "",
    prompt: "",
    panelCollapsed: false,
    generating: false,
    valid: false,
    repaired: false,
    composerMode: "default",
    adjustmentError: "",
    proposalLikeContent: "",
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
    requestToken: 0,
    debugTraceId: ""
  };
}
