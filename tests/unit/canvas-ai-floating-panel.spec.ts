import { flushPromises, mount } from "@vue/test-utils";
import { nextTick } from "vue";
import { createPinia, setActivePinia } from "pinia";

const {
  mockListAiConversations,
  mockCreateAiConversation,
  mockSetAiConversationActive,
  mockRenameAiConversation,
  mockArchiveAiConversation,
  mockGetAiConversation,
  mockAppendAiMessage,
  mockStartAiRun,
  mockCancelAiRun,
  mockFinalizeAiArtifact,
  mockRestoreAiVersion,
  mockListenToDesktopEvent,
  resetConversationServiceState
} = vi.hoisted(() => {
  let conversationSequence = 0;
  let messageSequence = 0;
  let conversationsById: Record<string, any> = {};
  let scopeConversationIds: Record<string, string[]> = {};

  const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const buildScopeKey = (tool: string, filePath: string) => `${tool}:${filePath}`;
  const resetConversationServiceState = () => {
    conversationSequence = 0;
    messageSequence = 0;
    conversationsById = {};
    scopeConversationIds = {};
  };
  const ensureConversation = (conversationId: string) => {
    const detail = conversationsById[conversationId];
    if (!detail) {
      throw new Error(`Unknown conversation: ${conversationId}`);
    }

    return detail;
  };

  return {
    mockListAiConversations: vi.fn(async ({ filePath, tool }: { filePath: string; tool: string }) => {
      const scopeKey = buildScopeKey(tool, filePath);
      return clone(
        (scopeConversationIds[scopeKey] ?? [])
          .map((conversationId) => conversationsById[conversationId]?.conversation)
          .filter(Boolean)
      );
    }),
    mockCreateAiConversation: vi.fn(async ({
      filePath,
      documentKind,
      tool,
      title
    }: {
      filePath: string;
      documentKind: string;
      tool: string;
      title?: string | null;
    }) => {
      const conversationId = `conversation-${++conversationSequence}`;
      const scopeKey = buildScopeKey(tool, filePath);
      const summary = {
        id: conversationId,
        title: title?.trim() || `${tool} chat`,
        tool,
        documentKind,
        filePath,
        active: true,
        archived: false,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        lastMessageAt: null
      };

      conversationsById[conversationId] = {
        conversation: summary,
        messages: [],
        runs: [],
        versions: []
      };
      scopeConversationIds[scopeKey] = [...(scopeConversationIds[scopeKey] ?? []), conversationId];
      return clone(summary);
    }),
    mockSetAiConversationActive: vi.fn(async ({ conversationId }: { conversationId: string }) => {
      return clone(ensureConversation(conversationId).conversation);
    }),
    mockRenameAiConversation: vi.fn(async ({ conversationId, title }: { conversationId: string; title: string }) => {
      const detail = ensureConversation(conversationId);
      detail.conversation.title = title;
      return clone(detail.conversation);
    }),
    mockArchiveAiConversation: vi.fn(async ({ conversationId }: { conversationId: string }) => {
      const detail = ensureConversation(conversationId);
      detail.conversation.archived = true;
      return clone(detail.conversation);
    }),
    mockGetAiConversation: vi.fn(async ({ conversationId }: { conversationId: string }) => {
      return clone(ensureConversation(conversationId));
    }),
    mockAppendAiMessage: vi.fn(async ({ conversationId, role, text }: {
      conversationId: string;
      role?: "system" | "user" | "assistant" | null;
      text: string;
    }) => {
      const detail = ensureConversation(conversationId);
      const message = {
        id: `message-${++messageSequence}`,
        conversationId,
        role: role ?? "user",
        text,
        reasoning: "",
        error: "",
        attachments: [],
        createdAt: Date.now()
      };
      detail.messages = [...detail.messages, message];
      return clone(message);
    }),
    mockStartAiRun: vi.fn(async () => ({
      id: "run-1",
      conversationId: "conversation-1",
      userMessageId: "message-1",
      assistantMessageId: null,
      tool: "mermaid",
      providerHost: "example.test",
      model: "mock-model",
      stage: "generate",
      shellMode: "floating",
      status: "completed",
      requestMeta: null,
      promptTemplateSnapshot: null,
      executionPlanSnapshot: null,
      validationErrors: null,
      partialOutput: "",
      reasoningOutput: "",
      artifactCandidate: "",
      repairAttempted: false,
      artifactApplied: false,
      error: "",
      createdAt: Date.now(),
      updatedAt: Date.now(),
      completedAt: Date.now()
    })),
    mockCancelAiRun: vi.fn(async () => true),
    mockFinalizeAiArtifact: vi.fn(async () => ({
      id: "version-1",
      conversationId: "conversation-1",
      runId: "run-1",
      tool: "mermaid",
      content: "",
      canonicalContent: "",
      valid: true,
      validationError: "",
      applied: false,
      createdAt: Date.now()
    })),
    mockRestoreAiVersion: vi.fn(async () => ({
      version: {
        id: "version-1",
        conversationId: "conversation-1",
        runId: "run-1",
        tool: "mermaid",
        content: "",
        canonicalContent: "",
        valid: true,
        validationError: "",
        applied: false,
        createdAt: Date.now()
      }
    })),
    mockListenToDesktopEvent: vi.fn(async () => () => {}),
    resetConversationServiceState
  };
});

vi.mock("@/services/aiConversationService", () => ({
  listAiConversations: mockListAiConversations,
  createAiConversation: mockCreateAiConversation,
  setAiConversationActive: mockSetAiConversationActive,
  renameAiConversation: mockRenameAiConversation,
  archiveAiConversation: mockArchiveAiConversation,
  getAiConversation: mockGetAiConversation,
  appendAiMessage: mockAppendAiMessage,
  startAiRun: mockStartAiRun,
  cancelAiRun: mockCancelAiRun,
  finalizeAiArtifact: mockFinalizeAiArtifact,
  restoreAiVersion: mockRestoreAiVersion
}));

vi.mock("@/services/desktopApi", () => ({
  listenToDesktopEvent: mockListenToDesktopEvent
}));

import CanvasAiFloatingPanel from "@/features/ai/CanvasAiFloatingPanel.vue";
import { t } from "@/services/i18n";
import { useAiStore } from "@/stores/ai";
import { useDocumentStore } from "@/stores/document";

describe("CanvasAiFloatingPanel", () => {
  let pinia: ReturnType<typeof createPinia>;
  let writeTextMock: ReturnType<typeof vi.fn>;
  let execCommandMock: ReturnType<typeof vi.fn>;
  let fallbackCopiedText: string;

  beforeEach(() => {
    pinia = createPinia();
    setActivePinia(pinia);
    resetConversationServiceState();
    writeTextMock = vi.fn(async () => undefined);
    fallbackCopiedText = "";
    execCommandMock = vi.fn(() => {
      fallbackCopiedText = document.querySelector("textarea")?.value ?? "";
      return true;
    });
    const clipboard = {
      writeText: writeTextMock
    };
    Object.defineProperty(globalThis.navigator, "clipboard", {
      configurable: true,
      value: clipboard
    });
    Object.defineProperty(window.navigator, "clipboard", {
      configurable: true,
      value: clipboard
    });
    Object.defineProperty(document, "execCommand", {
      configurable: true,
      value: execCommandMock
    });
  });

  it("renders the idle draw.io state with prompt input and generate or discard only", () => {
    const documentStore = useDocumentStore();
    const aiStore = useAiStore();

    documentStore.snapshot.kind = "drawio-file";
    aiStore.drawioSession = {
      ...aiStore.drawioSession,
      open: true,
      mode: "new",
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

    const wrapper = mount(CanvasAiFloatingPanel, {
      global: {
        plugins: [pinia]
      }
    });

    const text = wrapper.text();
    const buttons = wrapper.findAll("button").map((button) => button.text());

    expect(text).toContain(t("drawio.ai.title"));
    expect(text).toContain(t("drawio.ai.context.general"));
    expect(text).not.toContain(t("drawio.ai.status.idleMessage"));
    expect(buttons).toContain(t("ai.generate"));
    expect(buttons).toContain(t("ai.inline.reject"));
    expect(buttons).not.toContain(t("drawio.ai.mode.new"));
    expect(buttons).not.toContain(t("drawio.ai.mode.modify"));
    expect(wrapper.find("textarea").exists()).toBe(true);
  });

  it("enables generate when input sources are ready even if the prompt is empty", () => {
    const documentStore = useDocumentStore();
    const aiStore = useAiStore();

    documentStore.snapshot.kind = "drawio-file";
    aiStore.drawioSession = {
      ...aiStore.drawioSession,
      open: true,
      mode: "new",
      prompt: "",
      inputSources: [
        {
          id: "source-1",
          kind: "url",
          name: "Architecture notes",
          mimeType: "text/html",
          charCount: 128,
          sourceUri: "https://example.test/spec",
          previewDataUrl: null
        }
      ],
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

    const wrapper = mount(CanvasAiFloatingPanel, {
      global: {
        plugins: [pinia]
      }
    });

    const generateButton = wrapper
      .findAll("button")
      .find((button) => button.text().includes(t("ai.generate")));

    expect(generateButton?.attributes("disabled")).toBeUndefined();
  });

  it("renders the thinking state with a scrollable thinking panel and only discard action", () => {
    const documentStore = useDocumentStore();
    const aiStore = useAiStore();

    documentStore.snapshot.kind = "drawio-file";
    aiStore.drawioSession = {
      ...aiStore.drawioSession,
      open: true,
      mode: "modify",
      prompt: "Generate a board",
      generating: true,
      valid: false,
      repaired: false,
      proposal: "",
      originalXml: "<mxfile/>",
      previewApplied: false,
      compareShowingOriginal: false,
      repairAvailable: false,
      thinkingText: "step 1\nstep 2",
      hasStreamedContent: false,
      error: "",
      statusKey: "drawio.ai.status.generating",
      statusMessageKey: "drawio.ai.status.generatingMessage",
      model: "",
      requestToken: 1
    };

    const wrapper = mount(CanvasAiFloatingPanel, {
      global: {
        plugins: [pinia]
      }
    });

    const buttons = wrapper.findAll("button").map((button) => button.text());

    expect(wrapper.text()).toContain(t("ai.inline.thinking"));
    expect(wrapper.find("pre.scrollbar-subtle").exists()).toBe(true);
    expect(wrapper.find("pre").classes()).toContain("max-h-48");
    expect(wrapper.find("textarea").exists()).toBe(false);
    expect(buttons).toContain(t("ai.inline.reject"));
    expect(buttons).not.toContain(t("ai.generate"));
  });

  it("renders compare on the modify confirm state", () => {
    const documentStore = useDocumentStore();
    const aiStore = useAiStore();

    documentStore.snapshot.kind = "mindmap-file";
    aiStore.mindmapSession = {
      ...aiStore.mindmapSession,
      open: true,
      mode: "modify",
      prompt: "Grow the map",
      generating: false,
      valid: true,
      repaired: false,
      proposal: "# Root\n- Child",
      originalMarkdown: "# Root",
      originalSource: JSON.stringify({ root: { text: "Root" } }),
      previewApplied: true,
      compareShowingOriginal: false,
      repairAvailable: false,
      thinkingText: "",
      hasStreamedContent: true,
      error: "",
      statusKey: "mindmap.ai.status.valid",
      statusMessageKey: "mindmap.ai.status.validMessage",
      model: "mock-model",
      requestToken: 2
    };

    const wrapper = mount(CanvasAiFloatingPanel, {
      global: {
        plugins: [pinia]
      }
    });

    const buttons = wrapper.findAll("button").map((button) => button.text());

    expect(buttons).toContain(t("ai.inline.accept"));
    expect(buttons).toContain(t("ai.inline.cancel"));
    expect(buttons).toContain(t("mindmap.ai.confirm.compare"));
    expect(wrapper.find("textarea").exists()).toBe(false);
  });

  it("reopens the confirm view as an adjust composer without adding a new panel stage", async () => {
    const documentStore = useDocumentStore();
    const aiStore = useAiStore();

    documentStore.snapshot.kind = "mermaid-file";
    aiStore.mermaidSession = {
      ...aiStore.mermaidSession,
      open: true,
      mode: "modify",
      documentPath: "/ws/diagram.mmd",
      documentName: "diagram.mmd",
      draft: "flowchart TD\n  A[Pending] --> B[End]",
      prompt: "Keep the unpublished candidate",
      hasProposal: true,
      hasUnacceptedChanges: true,
      panelCollapsed: false,
      generating: false,
      valid: true,
      repaired: false,
      sourceCode: "flowchart TD\n  A[Old] --> B[End]",
      compareShowingOriginal: false,
      streamBuffer: "",
      thinkingText: "",
      hasStreamedContent: true,
      error: "",
      statusKey: "ai.status.valid",
      statusMessageKey: "ai.status.validMessage",
      requiresResolution: true,
      lastValidationError: "",
      lastGeneratedDraft: "flowchart TD\n  A[Pending] --> B[End]",
      model: "mock-model",
      requestToken: 4
    };

    const wrapper = mount(CanvasAiFloatingPanel, {
      global: {
        plugins: [pinia]
      }
    });

    const adjustButton = wrapper
      .findAll("button")
      .find((button) => button.text().includes(t("ai.inline.adjust")));

    expect(adjustButton).toBeTruthy();

    await adjustButton!.trigger("click");
    await nextTick();

    expect(aiStore.mermaidSession.composerMode).toBe("adjust-pending");
    expect(wrapper.find("textarea").exists()).toBe(true);
    expect(wrapper.text()).toContain(t("ai.generate"));
  });

  it("auto-collapses on outside pointerdown while preserving the prompt draft", async () => {
    const documentStore = useDocumentStore();
    const aiStore = useAiStore();

    documentStore.snapshot.kind = "mermaid-file";
    aiStore.mermaidSession = {
      ...aiStore.mermaidSession,
      open: true,
      mode: "modify",
      documentPath: "/ws/diagram.mmd",
      documentName: "diagram.mmd",
      draft: "flowchart TD\n  A[Old] --> B[End]",
      prompt: "Keep this prompt draft",
      hasProposal: true,
      hasUnacceptedChanges: false,
      panelCollapsed: false,
      generating: false,
      valid: false,
      repaired: false,
      sourceCode: "flowchart TD\n  A[Old] --> B[End]",
      compareShowingOriginal: false,
      streamBuffer: "",
      thinkingText: "",
      hasStreamedContent: false,
      error: "",
      statusKey: "ai.status.idle",
      statusMessageKey: "ai.status.idleMessage",
      lastValidationError: "",
      lastGeneratedDraft: "",
      model: "mock-model",
      requestToken: 0
    };

    const wrapper = mount(CanvasAiFloatingPanel, {
      global: {
        plugins: [pinia]
      }
    });

    await nextTick();
    const outsideTarget = document.createElement("div");
    document.body.appendChild(outsideTarget);
    outsideTarget.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
    await nextTick();
    outsideTarget.remove();

    expect(aiStore.mermaidSession.open).toBe(true);
    expect(aiStore.mermaidSession.panelCollapsed).toBe(true);
    expect(aiStore.mermaidSession.prompt).toBe("Keep this prompt draft");
    expect(wrapper.find("aside").exists()).toBe(false);
  });

  it("keeps the panel open after generate is clicked", async () => {
    const documentStore = useDocumentStore();
    const aiStore = useAiStore();

    documentStore.snapshot.kind = "mermaid-file";
    aiStore.mermaidSession = {
      ...aiStore.mermaidSession,
      open: true,
      mode: "modify",
      documentPath: "/ws/diagram.mmd",
      documentName: "diagram.mmd",
      draft: "flowchart TD\n  A[Old] --> B[End]",
      prompt: "Refresh the flow",
      hasProposal: false,
      hasUnacceptedChanges: false,
      panelCollapsed: false,
      generating: false,
      valid: false,
      repaired: false,
      sourceCode: "flowchart TD\n  A[Old] --> B[End]",
      compareShowingOriginal: false,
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

    vi.spyOn(aiStore, "generateMermaidInline").mockImplementation(async () => {
      aiStore.mermaidSession = {
        ...aiStore.mermaidSession,
        generating: true,
        panelCollapsed: false,
        statusKey: "ai.status.generating",
        statusMessageKey: "ai.status.generatingMessage",
        requestToken: 1
      };
    });

    const wrapper = mount(CanvasAiFloatingPanel, {
      global: {
        plugins: [pinia]
      }
    });

    const generateButton = wrapper
      .findAll("button")
      .find((button) => button.text().includes(t("ai.generate")));

    expect(generateButton).toBeTruthy();
    await generateButton!.trigger("click");
    await nextTick();

    expect(aiStore.generateMermaidInline).toHaveBeenCalledTimes(1);
    expect(aiStore.mermaidSession.generating).toBe(true);
    expect(aiStore.mermaidSession.panelCollapsed).toBe(false);
    expect(wrapper.find("aside").exists()).toBe(true);
  });

  it("toggles drag state for file drags over the panel", async () => {
    const documentStore = useDocumentStore();
    const aiStore = useAiStore();

    documentStore.snapshot.kind = "drawio-file";
    aiStore.drawioSession = {
      ...aiStore.drawioSession,
      open: true,
      mode: "new",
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

    const wrapper = mount(CanvasAiFloatingPanel, {
      global: {
        plugins: [pinia]
      }
    });

    const aside = wrapper.get("aside");
    await aside.trigger("dragenter", {
      dataTransfer: {
        types: ["Files"]
      }
    });

    expect(aiStore.drawioSession.inputDragActive).toBe(true);

    await aside.trigger("dragleave", {
      dataTransfer: {
        types: ["Files"]
      }
    });

    expect(aiStore.drawioSession.inputDragActive).toBe(false);
  });

  it("does not auto-collapse on outside pointerdown while a completed result is expanded", async () => {
    const documentStore = useDocumentStore();
    const aiStore = useAiStore();

    documentStore.snapshot.kind = "mermaid-file";
    aiStore.mermaidSession = {
      ...aiStore.mermaidSession,
      open: true,
      mode: "modify",
      documentPath: "/ws/diagram.mmd",
      documentName: "diagram.mmd",
      draft: "flowchart TD\n  A[New] --> B[End]",
      prompt: "Refresh the flow",
      hasProposal: true,
      hasUnacceptedChanges: true,
      panelCollapsed: false,
      generating: false,
      valid: true,
      repaired: false,
      sourceCode: "flowchart TD\n  A[Old] --> B[End]",
      compareShowingOriginal: false,
      streamBuffer: "",
      thinkingText: "",
      hasStreamedContent: true,
      error: "",
      statusKey: "ai.status.valid",
      statusMessageKey: "ai.status.validMessage",
      requiresResolution: true,
      lastValidationError: "",
      lastGeneratedDraft: "flowchart TD\n  A[New] --> B[End]",
      model: "mock-model",
      requestToken: 4
    };

    const wrapper = mount(CanvasAiFloatingPanel, {
      global: {
        plugins: [pinia]
      }
    });

    await nextTick();
    const outsideTarget = document.createElement("div");
    document.body.appendChild(outsideTarget);
    outsideTarget.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
    await nextTick();
    outsideTarget.remove();

    expect(aiStore.mermaidSession.panelCollapsed).toBe(false);
    expect(wrapper.find("aside").exists()).toBe(true);
  });

  it("does not render a completed Mermaid result while the panel is collapsed", () => {
    const documentStore = useDocumentStore();
    const aiStore = useAiStore();

    documentStore.snapshot.kind = "mermaid-file";
    aiStore.mermaidSession = {
      ...aiStore.mermaidSession,
      open: true,
      mode: "modify",
      documentPath: "/ws/diagram.mmd",
      documentName: "diagram.mmd",
      draft: "flowchart TD\n  A[New] --> B[End]",
      prompt: "Refresh the flow",
      hasProposal: true,
      hasUnacceptedChanges: true,
      panelCollapsed: true,
      generating: false,
      valid: true,
      repaired: false,
      sourceCode: "flowchart TD\n  A[Old] --> B[End]",
      compareShowingOriginal: false,
      streamBuffer: "",
      thinkingText: "",
      hasStreamedContent: true,
      error: "",
      statusKey: "ai.status.valid",
      statusMessageKey: "ai.status.validMessage",
      lastValidationError: "",
      lastGeneratedDraft: "flowchart TD\n  A[New] --> B[End]",
      model: "mock-model",
      requestToken: 4
    };

    const wrapper = mount(CanvasAiFloatingPanel, {
      global: {
        plugins: [pinia]
      }
    });

    expect(wrapper.find("aside").exists()).toBe(false);
    expect(wrapper.text()).not.toContain(t("ai.confirm.message"));
  });

  it("renders repair and diagnostics for repairable failures", () => {
    const documentStore = useDocumentStore();
    const aiStore = useAiStore();

    documentStore.snapshot.kind = "drawio-file";
    aiStore.drawioSession = {
      ...aiStore.drawioSession,
      open: true,
      mode: "modify",
      prompt: "Fix it",
      generating: false,
      valid: false,
      repaired: true,
      proposal: "<mxfile><broken/></mxfile>",
      originalXml: "<mxfile/>",
      previewApplied: false,
      compareShowingOriginal: false,
      repairAvailable: true,
      thinkingText: "",
      hasStreamedContent: true,
      error: "validation failed",
      statusKey: "drawio.ai.status.invalid",
      statusMessageKey: "drawio.ai.status.invalidMessage",
      model: "mock-model",
      requestToken: 3
    };

    const wrapper = mount(CanvasAiFloatingPanel, {
      global: {
        plugins: [pinia]
      }
    });

    const buttons = wrapper.findAll("button").map((button) => button.text());

    expect(buttons).toContain(t("drawio.ai.failed.repair"));
    expect(buttons).toContain(t("ai.inline.reject"));
    expect(buttons).not.toContain(t("ai.generate"));
    expect(wrapper.text()).toContain("validation failed");
    expect(wrapper.find("pre.scrollbar-subtle").exists()).toBe(true);
  });

  it("renders the raw result in a scrollable container and copies it with one click", async () => {
    const documentStore = useDocumentStore();
    const aiStore = useAiStore();

    Object.assign(documentStore.snapshot, {
      kind: "drawio-file",
      path: "/ws/architecture.drawio",
      name: "architecture.drawio"
    });

    const wrapper = mount(CanvasAiFloatingPanel, {
      global: {
        plugins: [pinia]
      }
    });

    aiStore.drawioSession = {
      ...aiStore.drawioSession,
      open: true,
      mode: "modify",
      prompt: "Fix it",
      generating: false,
      valid: false,
      repaired: true,
      proposal: "<mxfile><diagram>content</diagram></mxfile>",
      originalXml: "<mxfile/>",
      previewApplied: false,
      compareShowingOriginal: false,
      repairAvailable: true,
      thinkingText: "",
      hasStreamedContent: true,
      error: "validation failed",
      statusKey: "drawio.ai.status.invalid",
      statusMessageKey: "drawio.ai.status.invalidMessage",
      model: "mock-model",
      requestToken: 3
    };
    await nextTick();

    const rawResult = wrapper.get('[data-testid="ai-raw-result"]');
    const rawPre = rawResult.get("pre");

    expect(rawResult.classes()).toContain("flex");
    expect(rawPre.classes()).toContain("min-h-0");
    expect(rawPre.classes()).toContain("flex-1");
    expect(rawPre.classes()).toContain("overflow-auto");

    await wrapper.get('[data-testid="ai-copy-result"]').trigger("click");
    await flushPromises();

    if (writeTextMock.mock.calls.length > 0) {
      expect(writeTextMock).toHaveBeenCalledWith("<mxfile><diagram>content</diagram></mxfile>");
    } else {
      expect(execCommandMock).toHaveBeenCalledWith("copy");
      expect(fallbackCopiedText).toBe("<mxfile><diagram>content</diagram></mxfile>");
    }
    expect(wrapper.get('[data-testid="ai-copy-result"]').text()).toContain(t("ai.copied"));
  });

  it("copies the failure details with one click", async () => {
    const documentStore = useDocumentStore();
    const aiStore = useAiStore();

    Object.assign(documentStore.snapshot, {
      kind: "drawio-file",
      path: "/ws/architecture.drawio",
      name: "architecture.drawio"
    });

    const wrapper = mount(CanvasAiFloatingPanel, {
      global: {
        plugins: [pinia]
      }
    });

    aiStore.drawioSession = {
      ...aiStore.drawioSession,
      open: true,
      mode: "modify",
      prompt: "Fix it",
      generating: false,
      valid: false,
      repaired: false,
      proposal: "",
      originalXml: "<mxfile/>",
      previewApplied: false,
      compareShowingOriginal: false,
      repairAvailable: false,
      thinkingText: "",
      hasStreamedContent: false,
      error: "stream failed",
      statusKey: "drawio.ai.status.invalid",
      statusMessageKey: "drawio.ai.status.invalidMessage",
      model: "mock-model",
      requestToken: 3
    };
    await nextTick();

    await wrapper.get('[data-testid="ai-copy-error"]').trigger("click");
    await flushPromises();

    if (writeTextMock.mock.calls.length > 0) {
      expect(writeTextMock).toHaveBeenCalledWith(`${t("drawio.ai.status.invalid")}\n\nstream failed`);
    } else {
      expect(execCommandMock).toHaveBeenCalledWith("copy");
      expect(fallbackCopiedText).toBe(`${t("drawio.ai.status.invalid")}\n\nstream failed`);
    }
  });
});
