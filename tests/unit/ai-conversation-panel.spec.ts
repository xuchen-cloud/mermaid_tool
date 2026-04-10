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
  mockAttachAiMessageInputSources,
  mockDeleteAiAttachment,
  mockStartAiRun,
  mockCancelAiRun,
  mockFinalizeAiArtifact,
  mockRestoreAiVersion,
  mockPrepareAiBinarySources,
  mockPrepareAiUrlSource,
  mockReleaseAiInputSources,
  mockExportDrawioXmlPreviewDataUrl,
  mockListenToDesktopEvent,
  emitDesktopEvent,
  resetConversationServiceState
} = vi.hoisted(() => {
  let conversationSequence = 0;
  let messageSequence = 0;
  let conversationsById: Record<string, any> = {};
  let scopeConversationIds: Record<string, string[]> = {};
  const desktopEventListeners = new Map<string, Array<(event: { payload?: unknown }) => void>>();

  const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const buildScopeKey = (tool: string, filePath: string) => `${tool}:${filePath}`;
  const resetConversationServiceState = () => {
    conversationSequence = 0;
    messageSequence = 0;
    conversationsById = {};
    scopeConversationIds = {};
    desktopEventListeners.clear();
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
    mockAttachAiMessageInputSources: vi.fn(async ({ messageId }: {
      messageId: string;
      inputSourceIds?: string[] | null;
    }) => {
      for (const detail of Object.values(conversationsById)) {
        const messageIndex = detail.messages.findIndex((message: any) => message.id === messageId);
        if (messageIndex === -1) {
          continue;
        }

        const updatedMessage = {
          ...detail.messages[messageIndex],
          attachments: [
            ...detail.messages[messageIndex].attachments,
            {
              id: `attachment-${messageId}`,
              messageId,
              kind: "image",
              name: "drawio-preview.png",
              mimeType: "image/png",
              sourceUri: null,
              charCount: null,
              previewDataUrl: "data:image/png;base64,AAA",
              sha256: "preview-sha",
              filePath: "/tmp/drawio-preview.png",
              createdAt: Date.now()
            }
          ]
        };
        detail.messages.splice(messageIndex, 1, updatedMessage);
        return clone(updatedMessage);
      }

      throw new Error(`Unknown message: ${messageId}`);
    }),
    mockDeleteAiAttachment: vi.fn(async () => true),
    mockStartAiRun: vi.fn(async () => ({
      id: "run-1",
      conversationId: "conversation-1",
      userMessageId: "message-1",
      assistantMessageId: null,
      tool: "mermaid",
      providerHost: "example.test",
      model: "mock-model",
      stage: "generate",
      shellMode: "copilot",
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
    mockPrepareAiBinarySources: vi.fn(async () => ({
      sources: [
        {
          id: "prepared-image-1",
          kind: "image",
          name: "drawio-preview.png",
          mimeType: "image/png",
          charCount: null,
          sourceUri: null,
          previewDataUrl: "data:image/png;base64,AAA"
        }
      ],
      errors: []
    })),
    mockPrepareAiUrlSource: vi.fn(async ({ url }: { url: string }) => ({
      id: "prepared-url-1",
      kind: "url",
      name: url,
      mimeType: "text/html",
      charCount: 120,
      sourceUri: url,
      previewDataUrl: null
    })),
    mockReleaseAiInputSources: vi.fn(async () => true),
    mockExportDrawioXmlPreviewDataUrl: vi.fn(async () => "data:image/png;base64,AAA"),
    mockListenToDesktopEvent: vi.fn(async (eventName: string, callback: (event: { payload?: unknown }) => void) => {
      const listeners = desktopEventListeners.get(eventName) ?? [];
      listeners.push(callback);
      desktopEventListeners.set(eventName, listeners);
      return () => {
        desktopEventListeners.set(
          eventName,
          (desktopEventListeners.get(eventName) ?? []).filter((entry) => entry !== callback)
        );
      };
    }),
    emitDesktopEvent: (eventName: string, payload: unknown) => {
      for (const listener of desktopEventListeners.get(eventName) ?? []) {
        listener({ payload });
      }
    },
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
  attachAiMessageInputSources: mockAttachAiMessageInputSources,
  deleteAiAttachment: mockDeleteAiAttachment,
  startAiRun: mockStartAiRun,
  cancelAiRun: mockCancelAiRun,
  finalizeAiArtifact: mockFinalizeAiArtifact,
  restoreAiVersion: mockRestoreAiVersion
}));

vi.mock("@/services/aiService", () => ({
  cloneAiSettings: (value: unknown) => JSON.parse(JSON.stringify(value)),
  listAiShapeLibraryPacks: vi.fn(async () => []),
  listSkillPackages: vi.fn(async () => []),
  getWorkspaceCapabilityTrustStatus: vi.fn(async () => ({
    workspaceRoot: "/ws",
    trusted: false,
    trustRequired: false,
    flowdeskDiscovered: false,
    hasWorkspaceRules: false,
    projectSkillCount: 0
  })),
  loadAiSettings: vi.fn(async () => ({
    enabled: true,
    activeSourceId: "default",
    sources: [
      {
        id: "default",
        name: "Default Source",
        baseUrl: "https://api.openai.com/v1",
        model: "gpt-4.1-mini",
        runtimeProfile: "auto",
        tokenConfigured: true,
        runtimeDiagnostics: null
      }
    ],
    baseUrl: "https://api.openai.com/v1",
    model: "gpt-4.1-mini",
    runtimeProfile: "auto",
    systemPromptTemplate: "system",
    userPromptTemplate: "user",
    drawioSystemPromptTemplate: "drawio-system",
    drawioUserPromptTemplate: "drawio-user",
    mindmapSystemPromptTemplate: "mindmap-system",
    mindmapUserPromptTemplate: "mindmap-user",
    tokenConfigured: true,
    runtimeSupported: true,
    runtimeDiagnostics: null
  })),
  prepareAiBinarySources: mockPrepareAiBinarySources,
  prepareAiUrlSource: mockPrepareAiUrlSource,
  releaseAiInputSources: mockReleaseAiInputSources
}));

vi.mock("@/services/desktopApi", () => ({
  listenToDesktopEvent: mockListenToDesktopEvent
}));

vi.mock("@/drawio/drawio-host.js", async () => {
  const actual = await vi.importActual<typeof import("@/drawio/drawio-host.js")>("@/drawio/drawio-host.js");
  return {
    ...actual,
    exportDrawioXmlPreviewDataUrl: mockExportDrawioXmlPreviewDataUrl
  };
});

import AiConversationPanel from "@/features/ai/AiConversationPanel.vue";
import { aiConversationEventName } from "@/shared/constants.js";
import { t } from "@/services/i18n";
import { useAiStore } from "@/stores/ai";
import { useAiConversationStore } from "@/stores/aiConversation";
import { useDocumentStore } from "@/stores/document";

describe("AiConversationPanel", () => {
  let pinia: ReturnType<typeof createPinia>;

  function defineScrollableBox(element: Element, scrollHeight: number, clientHeight: number) {
    Object.defineProperty(element, "scrollHeight", {
      configurable: true,
      value: scrollHeight
    });
    Object.defineProperty(element, "clientHeight", {
      configurable: true,
      value: clientHeight
    });
    Object.defineProperty(element, "scrollTop", {
      configurable: true,
      writable: true,
      value: 0
    });
  }

  beforeEach(() => {
    pinia = createPinia();
    setActivePinia(pinia);
    resetConversationServiceState();
    vi.clearAllMocks();
  });

  it("shows localized URL import errors in the composer input area", async () => {
    const documentStore = useDocumentStore();

    mockPrepareAiUrlSource.mockRejectedValueOnce(
      new Error(
        "This page is protected by a security verification challenge. Public webpage import cannot access it directly. Upload a PDF, screenshot, or copied text instead."
      )
    );

    documentStore.snapshot.kind = "mermaid-file";
    documentStore.snapshot.path = "/ws/url-panel.mmd";
    documentStore.snapshot.name = "url-panel.mmd";
    documentStore.snapshot.source = "flowchart TD\n  A[Doc] --> B[Base]";
    await nextTick();

    const wrapper = mount(AiConversationPanel, {
      props: {
        mode: "dock"
      },
      global: {
        plugins: [pinia]
      }
    });

    await flushPromises();

    const urlToggle = wrapper
      .findAll("button")
      .find((button) => button.text().trim() === "URL");
    expect(urlToggle).toBeTruthy();
    await urlToggle!.trigger("click");

    const urlInput = wrapper.get('input[type="url"]');
    await urlInput.setValue("https://example.test/protected");
    await wrapper
      .findAll("button")
      .find((button) => button.text().trim() === t("ai.copilot.urlAdd"))!
      .trigger("click");
    await flushPromises();

    expect(mockPrepareAiUrlSource).toHaveBeenCalledWith({
      url: "https://example.test/protected"
    });
    expect(wrapper.text()).toContain(t("ai.input.error.urlProtectedPage"));
  });

  it("renders the shared confirm state card at the end of the dock dialogue flow", async () => {
    const documentStore = useDocumentStore();
    const aiStore = useAiStore();
    const conversationStore = useAiConversationStore();

    documentStore.snapshot.kind = "mermaid-file";
    documentStore.snapshot.path = "/ws/dock-confirm.mmd";
    documentStore.snapshot.name = "dock-confirm.mmd";
    documentStore.snapshot.source = "flowchart TD\n  A[Doc] --> B[Base]";
    await nextTick();

    aiStore.mermaidSession = {
      ...aiStore.mermaidSession,
      open: false,
      mode: "modify",
      draft: "flowchart TD\n  A[Pending] --> B[Candidate]",
      prompt: "Keep the pending candidate",
      hasProposal: true,
      hasUnacceptedChanges: true,
      panelCollapsed: true,
      generating: false,
      valid: true,
      repaired: false,
      composerMode: "default",
      adjustmentError: "",
      sourceCode: "flowchart TD\n  A[Doc] --> B[Base]",
      compareShowingOriginal: false,
      streamBuffer: "",
      thinkingText: "",
      hasStreamedContent: true,
      error: "",
      statusKey: "ai.status.valid",
      statusMessageKey: "ai.status.validMessage",
      requiresResolution: false,
      lastValidationError: "",
      lastGeneratedDraft: "flowchart TD\n  A[Pending] --> B[Candidate]",
      model: "mock-model",
      requestToken: 1
    };

    const wrapper = mount(AiConversationPanel, {
      props: {
        mode: "dock"
      },
      global: {
        plugins: [pinia]
      }
    });

    await flushPromises();
    mockDeleteAiAttachment.mockClear();

    const detail = conversationStore.activeConversation;
    expect(detail).toBeTruthy();
    conversationStore.upsertConversationDetail({
      ...detail!,
      messages: [
        {
          id: "assistant-message-1",
          conversationId: detail!.conversation.id,
          role: "assistant",
          text: "flowchart TD\n  A[Assistant] --> B[Preview]",
          reasoning: "",
          error: "",
          attachments: [],
          createdAt: Date.now()
        }
      ]
    });
    await nextTick();

    expect(wrapper.get('[data-testid="ai-current-state-card"]').text()).toContain(t("ai.status.valid"));
    expect(wrapper.get('[data-testid="ai-current-state-stage"]').text()).toContain("confirm");
    const articles = wrapper.findAll("article");
    expect(articles.at(-1)?.attributes("data-testid")).toBe("ai-current-state-card");

    const buttons = wrapper.findAll("button").map((button) => button.text());
    expect(buttons).toContain(t("ai.inline.accept"));
    expect(buttons).toContain(t("ai.inline.adjust"));
    expect(buttons).toContain(t("ai.inline.cancel"));
    expect(buttons).toContain(t("ai.confirm.compare"));
    expect(wrapper.get("textarea").attributes("disabled")).toBeDefined();
  });

  it("switches the shared session into adjust-pending mode and unlocks the dock composer", async () => {
    const documentStore = useDocumentStore();
    const aiStore = useAiStore();

    documentStore.snapshot.kind = "mermaid-file";
    documentStore.snapshot.path = "/ws/dock-adjust.mmd";
    documentStore.snapshot.name = "dock-adjust.mmd";
    documentStore.snapshot.source = "flowchart TD\n  A[Doc] --> B[Base]";
    await nextTick();

    aiStore.mermaidSession = {
      ...aiStore.mermaidSession,
      open: false,
      mode: "modify",
      draft: "flowchart TD\n  A[Pending] --> B[Candidate]",
      prompt: "Keep the pending candidate",
      hasProposal: true,
      hasUnacceptedChanges: true,
      panelCollapsed: true,
      generating: false,
      valid: true,
      repaired: false,
      composerMode: "default",
      adjustmentError: "",
      sourceCode: "flowchart TD\n  A[Doc] --> B[Base]",
      compareShowingOriginal: false,
      streamBuffer: "",
      thinkingText: "",
      hasStreamedContent: true,
      error: "",
      statusKey: "ai.status.valid",
      statusMessageKey: "ai.status.validMessage",
      requiresResolution: false,
      lastValidationError: "",
      lastGeneratedDraft: "flowchart TD\n  A[Pending] --> B[Candidate]",
      model: "mock-model",
      requestToken: 2
    };

    const wrapper = mount(AiConversationPanel, {
      props: {
        mode: "dock"
      },
      global: {
        plugins: [pinia]
      }
    });

    await flushPromises();

    const adjustButton = wrapper
      .findAll("button")
      .find((button) => button.text().includes(t("ai.inline.adjust")));

    expect(adjustButton).toBeTruthy();

    await adjustButton!.trigger("click");
    await nextTick();

    expect(aiStore.mermaidSession.composerMode).toBe("adjust-pending");
    expect(wrapper.get('[data-testid="ai-current-state-stage"]').text()).toContain("adjust-pending");
    expect(wrapper.get("textarea").attributes("disabled")).toBeUndefined();
  });

  it("renders repairable shared errors in dock and dispatches the shared repair action", async () => {
    const documentStore = useDocumentStore();
    const aiStore = useAiStore();

    documentStore.snapshot.kind = "drawio-file";
    documentStore.snapshot.path = "/ws/dock-repair.drawio";
    documentStore.snapshot.name = "dock-repair.drawio";
    documentStore.snapshot.source = "<mxfile><diagram name=\"Page-1\"/></mxfile>";
    await nextTick();

    aiStore.drawioSession = {
      ...aiStore.drawioSession,
      open: false,
      mode: "modify",
      prompt: "Fix the candidate",
      panelCollapsed: true,
      generating: false,
      valid: false,
      repaired: false,
      composerMode: "default",
      adjustmentError: "",
      proposal: "<mxfile><diagram id=\"p1\" name=\"Page-1\"/></mxfile>",
      originalXml: "<mxfile><diagram name=\"Page-1\"/></mxfile>",
      previewApplied: false,
      previewShowingProposal: false,
      compareShowingOriginal: false,
      repairAvailable: true,
      thinkingText: "",
      hasStreamedContent: true,
      error: "semantic mismatch",
      statusKey: "drawio.ai.status.invalid",
      statusMessageKey: "drawio.ai.status.invalidMessage",
      requiresResolution: false,
      model: "mock-model",
      requestToken: 3
    };

    const repairSpy = vi.spyOn(aiStore, "repairActiveContextualSession").mockResolvedValue(true);
    const wrapper = mount(AiConversationPanel, {
      props: {
        mode: "dock"
      },
      global: {
        plugins: [pinia]
      }
    });

    await flushPromises();

    expect(wrapper.get('[data-testid="ai-current-state-stage"]').text()).toContain("failed-repairable");
    expect(wrapper.text()).toContain("semantic mismatch");

    const repairButton = wrapper
      .findAll("button")
      .find((button) => button.text().includes(t("drawio.ai.failed.repair")));

    expect(repairButton).toBeTruthy();

    await repairButton!.trigger("click");

    expect(repairSpy).toHaveBeenCalled();
  });

  it("shows the shared running state card in dock for Copilot-originated generation", async () => {
    const documentStore = useDocumentStore();
    const aiStore = useAiStore();

    documentStore.snapshot.kind = "drawio-file";
    documentStore.snapshot.path = "/ws/dock-running.drawio";
    documentStore.snapshot.name = "dock-running.drawio";
    documentStore.snapshot.source = "<mxfile><diagram name=\"Page-1\"/></mxfile>";
    await nextTick();

    aiStore.drawioSession = {
      ...aiStore.drawioSession,
      open: false,
      mode: "modify",
      prompt: "",
      panelCollapsed: true,
      generating: true,
      valid: false,
      repaired: false,
      composerMode: "default",
      adjustmentError: "",
      proposal: "",
      originalXml: "<mxfile><diagram name=\"Page-1\"/></mxfile>",
      previewApplied: false,
      previewShowingProposal: false,
      compareShowingOriginal: false,
      repairAvailable: false,
      thinkingText: "",
      hasStreamedContent: false,
      error: "",
      statusKey: "drawio.ai.status.generating",
      statusMessageKey: "drawio.ai.status.generatingMessage",
      requiresResolution: false,
      model: "mock-model",
      requestToken: 4
    };

    const wrapper = mount(AiConversationPanel, {
      props: {
        mode: "dock"
      },
      global: {
        plugins: [pinia]
      }
    });

    await flushPromises();

    expect(wrapper.get('[data-testid="ai-current-state-card"]').text()).toContain(t("drawio.ai.status.generating"));
    expect(wrapper.get('[data-testid="ai-current-state-stage"]').text()).toContain("rendering");
    expect(wrapper.text()).toContain(t("ai.inline.reject"));
  });

  it("lets draw.io Copilot apply slash skill suggestions into shared manual skill state", async () => {
    const documentStore = useDocumentStore();
    const aiStore = useAiStore();

    documentStore.snapshot.kind = "drawio-file";
    documentStore.snapshot.path = "/ws/dock-slash-skills.drawio";
    documentStore.snapshot.name = "dock-slash-skills.drawio";
    documentStore.snapshot.source = "<mxfile><diagram name=\"Page-1\"/></mxfile>";
    await nextTick();

    aiStore.skillPackages = [
      {
        schemaVersion: 1,
        id: "aws-architecture",
        tool: "drawio",
        name: "AWS Architecture",
        title: "AWS Architecture",
        version: "1.0.0",
        description: "AWS draw.io helper",
        enabled: true,
        triggers: {
          keywords: ["aws"],
          intents: ["cloud"],
          mode: ["new", "modify"],
          inputSources: [],
          priority: 100
        },
        match: {
          keywords: ["aws"],
          intents: ["cloud"],
          mode: ["new", "modify"],
          inputSources: [],
          priority: 100
        },
        guidance: {
          generate: [],
          repair: []
        },
        promptFragments: {
          generate: [],
          repair: []
        },
        libraries: ["aws4"],
        libraryRefs: ["aws4"],
        rules: [],
        protocolRules: [],
        output: {
          preferVisibleLabels: true,
          fallbackToStandardShapes: true
        },
        outputPolicy: {
          preferVisibleLabels: true,
          fallbackToStandardShapes: true
        },
        examples: [],
        source: "local",
        readOnly: false,
        format: "agent-skill-v1",
        entryFile: "SKILL.md"
      }
    ];
    aiStore.drawioSession = {
      ...aiStore.drawioSession,
      prompt: "Need /aws",
      manualPackageIds: [],
      capabilityPlan: null
    };

    const wrapper = mount(AiConversationPanel, {
      props: {
        mode: "dock"
      },
      global: {
        plugins: [pinia]
      }
    });

    await flushPromises();
    aiStore.skillPackages = [
      {
        id: "aws-architecture",
        packageKey: "local::drawio::aws-architecture",
        name: "AWS Architecture",
        version: "1.0.0",
        description: "AWS diagrams",
        enabled: true,
        schemaVersion: 1,
        tool: "drawio",
        kind: "domain",
        triggers: {
          keywords: ["aws"],
          intents: ["cloud"],
          mode: ["new", "modify"],
          inputSources: [],
          priority: 90
        },
        guidance: {
          generate: [],
          repair: []
        },
        promptFragments: {
          generate: [],
          repair: []
        },
        libraries: ["aws4"],
        libraryRefs: ["aws4"],
        rules: [],
        protocolRules: [],
        output: {
          preferVisibleLabels: true,
          fallbackToStandardShapes: true
        },
        outputPolicy: {
          preferVisibleLabels: true,
          fallbackToStandardShapes: true
        },
        examples: [],
        source: "local",
        readOnly: false,
        format: "agent-skill-v1",
        entryFile: "SKILL.md"
      }
    ];
    await nextTick();

    const slashButton = wrapper
      .findAll("button")
      .find((button) => button.text().includes("/aws-architecture"));

    expect(slashButton).toBeTruthy();

    await slashButton!.trigger("click");
    await nextTick();

    expect(aiStore.drawioSession.manualPackageIds).toEqual(["aws-architecture"]);
    expect(aiStore.drawioSession.prompt.trim()).toBe("Need");
    expect(wrapper.text()).toContain("manual · /aws-architecture");
  });

  it("auto-scrolls live reasoning and artifact blocks as streaming content grows", async () => {
    const documentStore = useDocumentStore();
    const conversationStore = useAiConversationStore();

    documentStore.snapshot.kind = "drawio-file";
    documentStore.snapshot.path = "/ws/dock-live-scroll.drawio";
    documentStore.snapshot.name = "dock-live-scroll.drawio";
    documentStore.snapshot.source = "<mxfile><diagram name=\"Page-1\"/></mxfile>";
    await nextTick();

    const wrapper = mount(AiConversationPanel, {
      props: {
        mode: "dock"
      },
      global: {
        plugins: [pinia]
      }
    });

    await flushPromises();

    const detail = conversationStore.activeConversation;
    expect(detail).toBeTruthy();

    emitDesktopEvent(aiConversationEventName, {
      conversationId: detail!.conversation.id,
      runId: "run-live-scroll-1",
      sequence: 1,
      createdAt: Date.now(),
      eventType: "run_started",
      status: "running"
    });
    emitDesktopEvent(aiConversationEventName, {
      conversationId: detail!.conversation.id,
      runId: "run-live-scroll-1",
      sequence: 2,
      createdAt: Date.now(),
      eventType: "delta_reasoning",
      text: Array.from({ length: 20 }, () => "thinking line").join("\n")
    });
    emitDesktopEvent(aiConversationEventName, {
      conversationId: detail!.conversation.id,
      runId: "run-live-scroll-1",
      sequence: 3,
      createdAt: Date.now(),
      eventType: "delta_content",
      text: Array.from({ length: 20 }, () => "<mxCell id=\"node\" vertex=\"1\"/>").join("\n")
    });
    await flushPromises();

    const reasoningPre = wrapper.get('[data-testid="ai-live-reasoning"]').element;
    const artifactPre = wrapper.get('[data-testid="ai-live-artifact"]').element;
    defineScrollableBox(reasoningPre, 240, 96);
    defineScrollableBox(artifactPre, 260, 96);

    emitDesktopEvent(aiConversationEventName, {
      conversationId: detail!.conversation.id,
      runId: "run-live-scroll-1",
      sequence: 4,
      createdAt: Date.now(),
      eventType: "delta_reasoning",
      text: "\nmore reasoning"
    });
    emitDesktopEvent(aiConversationEventName, {
      conversationId: detail!.conversation.id,
      runId: "run-live-scroll-1",
      sequence: 5,
      createdAt: Date.now(),
      eventType: "delta_content",
      text: "\n<mxCell id=\"node-2\" vertex=\"1\"/>"
    });
    await flushPromises();

    expect((reasoningPre as HTMLElement).scrollTop).toBe(240);
    expect((artifactPre as HTMLElement).scrollTop).toBe(260);
  });

  it("keeps draw.io XML messages fully collapsed by default in dock dialogue", async () => {
    const documentStore = useDocumentStore();
    const conversationStore = useAiConversationStore();
    const largeXml = [
      "<mxfile compressed=\"false\">",
      ...Array.from({ length: 28 }, (_, index) => `  <diagram id="page-${index + 1}" name="Demo ${index + 1}"/>`),
      "</mxfile>"
    ].join("\n");

    documentStore.snapshot.kind = "drawio-file";
    documentStore.snapshot.path = "/ws/dock-xml.drawio";
    documentStore.snapshot.name = "dock-xml.drawio";
    documentStore.snapshot.source = "<mxfile><diagram name=\"Page-1\"/></mxfile>";
    await nextTick();

    const wrapper = mount(AiConversationPanel, {
      props: {
        mode: "dock"
      },
      global: {
        plugins: [pinia]
      }
    });

    await flushPromises();

    const detail = conversationStore.activeConversation;
    expect(detail).toBeTruthy();
    conversationStore.upsertConversationDetail({
      ...detail!,
      messages: [
        {
          id: "assistant-xml-1",
          conversationId: detail!.conversation.id,
          role: "assistant",
          text: largeXml,
          reasoning: "",
          error: "",
          attachments: [],
          createdAt: Date.now()
        }
      ]
    });
    await nextTick();

    expect(wrapper.text()).toContain(t("ai.copilot.assistant.drawio"));
    expect(wrapper.text()).not.toContain("PREVIEW");
    expect(wrapper.html()).not.toContain("&lt;mxfile");
  });

  it("renders persisted draw.io preview images inside assistant XML cards", async () => {
    const documentStore = useDocumentStore();
    const conversationStore = useAiConversationStore();

    documentStore.snapshot.kind = "drawio-file";
    documentStore.snapshot.path = "/ws/dock-preview.drawio";
    documentStore.snapshot.name = "dock-preview.drawio";
    documentStore.snapshot.source = "<mxfile><diagram name=\"Page-1\"/></mxfile>";
    await nextTick();

    const wrapper = mount(AiConversationPanel, {
      props: {
        mode: "dock"
      },
      global: {
        plugins: [pinia]
      }
    });

    await flushPromises();

    const detail = conversationStore.activeConversation;
    expect(detail).toBeTruthy();
    conversationStore.upsertConversationDetail({
      ...detail!,
      messages: [
        {
          id: "assistant-preview-1",
          conversationId: detail!.conversation.id,
          runId: "run-preview-1",
          role: "assistant",
          text: "<mxfile compressed=\"false\"><diagram id=\"page-1\" name=\"Page-1\"><mxGraphModel><root><mxCell id=\"0\"/><mxCell id=\"1\" parent=\"0\"/></root></mxGraphModel></diagram></mxfile>",
          reasoning: "",
          error: "",
          attachments: [
            {
              id: "attachment-preview-1",
              messageId: "assistant-preview-1",
              kind: "image",
              name: "drawio-preview.png",
              mimeType: "image/png",
              sourceUri: null,
              charCount: null,
              previewDataUrl: "data:image/png;base64,AAA",
              sha256: "preview-sha",
              filePath: "/tmp/drawio-preview.png",
              createdAt: Date.now()
            }
          ],
          createdAt: Date.now()
        }
      ]
    });
    await nextTick();

    expect(wrapper.get('[data-testid="ai-message-preview-image"]').attributes("src")).toBe("data:image/png;base64,AAA");
  });

  it("hides draw.io preview images for failed assistant XML cards", async () => {
    const documentStore = useDocumentStore();
    const conversationStore = useAiConversationStore();

    documentStore.snapshot.kind = "drawio-file";
    documentStore.snapshot.path = "/ws/dock-preview-failed.drawio";
    documentStore.snapshot.name = "dock-preview-failed.drawio";
    documentStore.snapshot.source = "<mxfile><diagram name=\"Page-1\"/></mxfile>";
    await nextTick();

    const wrapper = mount(AiConversationPanel, {
      props: {
        mode: "dock"
      },
      global: {
        plugins: [pinia]
      }
    });

    await flushPromises();

    const detail = conversationStore.activeConversation;
    expect(detail).toBeTruthy();
    conversationStore.upsertConversationDetail({
      ...detail!,
      messages: [
        {
          id: "assistant-preview-failed-1",
          conversationId: detail!.conversation.id,
          runId: "run-preview-failed-1",
          role: "assistant",
          text: "<mxfile compressed=\"false\"><diagram id=\"page-1\" name=\"Page-1\"><mxGraphModel><root><mxCell id=\"0\"/><mxCell id=\"1\" parent=\"0\"/></root></mxGraphModel></diagram></mxfile>",
          reasoning: "",
          error: "validation failed",
          attachments: [
            {
              id: "attachment-preview-failed-1",
              messageId: "assistant-preview-failed-1",
              kind: "image",
              name: "drawio-preview.png",
              mimeType: "image/png",
              sourceUri: null,
              charCount: null,
              previewDataUrl: "data:image/png;base64,FAIL",
              sha256: "preview-failed-sha",
              filePath: "/tmp/drawio-preview-failed.png",
              createdAt: Date.now()
            }
          ],
          createdAt: Date.now()
        }
      ],
      runs: [
        {
          id: "run-preview-failed-1",
          conversationId: detail!.conversation.id,
          userMessageId: null,
          assistantMessageId: "assistant-preview-failed-1",
          tool: "drawio",
          providerHost: "example.test",
          model: "mock-model",
          stage: "generate",
          shellMode: "copilot",
          status: "completed-error",
          requestMeta: null,
          promptTemplateSnapshot: null,
          executionPlanSnapshot: null,
          validationErrors: null,
          partialOutput: "",
          reasoningOutput: "",
          artifactCandidate: "",
          repairAttempted: false,
          artifactApplied: false,
          error: "validation failed",
          createdAt: Date.now(),
          updatedAt: Date.now(),
          completedAt: Date.now()
        }
      ]
    });
    await flushPromises();

    expect(wrapper.find('[data-testid="ai-message-preview-image"]').exists()).toBe(false);
    expect(wrapper.text()).not.toContain("drawio-preview.png");
    expect(mockDeleteAiAttachment).toHaveBeenCalledWith({
      attachmentId: "attachment-preview-failed-1"
    });
  });

  it("does not backfill draw.io previews for failed assistant XML cards", async () => {
    const documentStore = useDocumentStore();
    const conversationStore = useAiConversationStore();

    documentStore.snapshot.kind = "drawio-file";
    documentStore.snapshot.path = "/ws/dock-preview-backfill-failed.drawio";
    documentStore.snapshot.name = "dock-preview-backfill-failed.drawio";
    documentStore.snapshot.source = "<mxfile><diagram name=\"Page-1\"/></mxfile>";
    await nextTick();

    mount(AiConversationPanel, {
      props: {
        mode: "dock"
      },
      global: {
        plugins: [pinia]
      }
    });

    await flushPromises();
    mockExportDrawioXmlPreviewDataUrl.mockClear();
    mockAttachAiMessageInputSources.mockClear();

    const detail = conversationStore.activeConversation;
    expect(detail).toBeTruthy();
    conversationStore.upsertConversationDetail({
      ...detail!,
      messages: [
        {
          id: "assistant-preview-backfill-failed-1",
          conversationId: detail!.conversation.id,
          runId: "run-preview-backfill-failed-1",
          role: "assistant",
          text: "<mxfile compressed=\"false\"><diagram id=\"page-1\" name=\"Page-1\"><mxGraphModel><root><mxCell id=\"0\"/><mxCell id=\"1\" parent=\"0\"/></root></mxGraphModel></diagram></mxfile>",
          reasoning: "",
          error: "validation failed",
          attachments: [],
          createdAt: Date.now()
        }
      ],
      runs: [
        {
          id: "run-preview-backfill-failed-1",
          conversationId: detail!.conversation.id,
          userMessageId: null,
          assistantMessageId: "assistant-preview-backfill-failed-1",
          tool: "drawio",
          providerHost: "example.test",
          model: "mock-model",
          stage: "generate",
          shellMode: "copilot",
          status: "completed-error",
          requestMeta: null,
          promptTemplateSnapshot: null,
          executionPlanSnapshot: null,
          validationErrors: null,
          partialOutput: "",
          reasoningOutput: "",
          artifactCandidate: "",
          repairAttempted: false,
          artifactApplied: false,
          error: "validation failed",
          createdAt: Date.now(),
          updatedAt: Date.now(),
          completedAt: Date.now()
        }
      ]
    });
    await flushPromises();

    expect(mockExportDrawioXmlPreviewDataUrl).not.toHaveBeenCalled();
    expect(mockAttachAiMessageInputSources).not.toHaveBeenCalled();
  });

  it("reuses assistant preview images inside versions cards via runId", async () => {
    const documentStore = useDocumentStore();
    const conversationStore = useAiConversationStore();

    documentStore.snapshot.kind = "drawio-file";
    documentStore.snapshot.path = "/ws/dock-version-preview.drawio";
    documentStore.snapshot.name = "dock-version-preview.drawio";
    documentStore.snapshot.source = "<mxfile><diagram name=\"Page-1\"/></mxfile>";
    await nextTick();

    const wrapper = mount(AiConversationPanel, {
      props: {
        mode: "dock"
      },
      global: {
        plugins: [pinia]
      }
    });

    await flushPromises();

    const detail = conversationStore.activeConversation;
    expect(detail).toBeTruthy();
    conversationStore.upsertConversationDetail({
      ...detail!,
      messages: [
        {
          id: "assistant-version-preview-1",
          conversationId: detail!.conversation.id,
          runId: "run-version-preview-1",
          role: "assistant",
          text: "<mxfile compressed=\"false\"><diagram id=\"page-1\" name=\"Page-1\"><mxGraphModel><root><mxCell id=\"0\"/><mxCell id=\"1\" parent=\"0\"/></root></mxGraphModel></diagram></mxfile>",
          reasoning: "",
          error: "",
          attachments: [
            {
              id: "attachment-version-preview-1",
              messageId: "assistant-version-preview-1",
              kind: "image",
              name: "drawio-preview.png",
              mimeType: "image/png",
              sourceUri: null,
              charCount: null,
              previewDataUrl: "data:image/png;base64,BBB",
              sha256: "preview-sha-version",
              filePath: "/tmp/drawio-version-preview.png",
              createdAt: Date.now()
            }
          ],
          createdAt: Date.now()
        }
      ],
      versions: [
        {
          id: "version-preview-1",
          conversationId: detail!.conversation.id,
          runId: "run-version-preview-1",
          tool: "drawio",
          content: "<mxfile compressed=\"false\"><diagram id=\"page-1\" name=\"Page-1\"><mxGraphModel><root><mxCell id=\"0\"/><mxCell id=\"1\" parent=\"0\"/></root></mxGraphModel></diagram></mxfile>",
          canonicalContent: "<mxfile compressed=\"false\"><diagram id=\"page-1\" name=\"Page-1\"><mxGraphModel><root><mxCell id=\"0\"/><mxCell id=\"1\" parent=\"0\"/></root></mxGraphModel></diagram></mxfile>",
          valid: true,
          validationError: "",
          applied: false,
          createdAt: Date.now()
        }
      ]
    });
    await nextTick();

    const versionsButton = wrapper
      .findAll("button")
      .find((button) => button.text().trim() === t("ai.copilot.tabs.versions"));
    expect(versionsButton).toBeTruthy();
    await versionsButton!.trigger("click");
    await nextTick();

    expect(wrapper.get('[data-testid="ai-version-preview-image"]').attributes("src")).toBe("data:image/png;base64,BBB");
  });

  it("hides draw.io preview images for invalid versions", async () => {
    const documentStore = useDocumentStore();
    const conversationStore = useAiConversationStore();

    documentStore.snapshot.kind = "drawio-file";
    documentStore.snapshot.path = "/ws/dock-version-preview-invalid.drawio";
    documentStore.snapshot.name = "dock-version-preview-invalid.drawio";
    documentStore.snapshot.source = "<mxfile><diagram name=\"Page-1\"/></mxfile>";
    await nextTick();

    const wrapper = mount(AiConversationPanel, {
      props: {
        mode: "dock"
      },
      global: {
        plugins: [pinia]
      }
    });

    await flushPromises();

    const detail = conversationStore.activeConversation;
    expect(detail).toBeTruthy();
    conversationStore.upsertConversationDetail({
      ...detail!,
      messages: [
        {
          id: "assistant-version-preview-invalid-1",
          conversationId: detail!.conversation.id,
          runId: "run-version-preview-invalid-1",
          role: "assistant",
          text: "<mxfile compressed=\"false\"><diagram id=\"page-1\" name=\"Page-1\"><mxGraphModel><root><mxCell id=\"0\"/><mxCell id=\"1\" parent=\"0\"/></root></mxGraphModel></diagram></mxfile>",
          reasoning: "",
          error: "",
          attachments: [
            {
              id: "attachment-version-preview-invalid-1",
              messageId: "assistant-version-preview-invalid-1",
              kind: "image",
              name: "drawio-preview.png",
              mimeType: "image/png",
              sourceUri: null,
              charCount: null,
              previewDataUrl: "data:image/png;base64,CCC",
              sha256: "preview-invalid-version-sha",
              filePath: "/tmp/drawio-version-preview-invalid.png",
              createdAt: Date.now()
            }
          ],
          createdAt: Date.now()
        }
      ],
      versions: [
        {
          id: "version-preview-invalid-1",
          conversationId: detail!.conversation.id,
          runId: "run-version-preview-invalid-1",
          tool: "drawio",
          content: "<mxfile compressed=\"false\"><diagram id=\"page-1\" name=\"Page-1\"><mxGraphModel><root><mxCell id=\"0\"/><mxCell id=\"1\" parent=\"0\"/></root></mxGraphModel></diagram></mxfile>",
          canonicalContent: "<mxfile compressed=\"false\"><diagram id=\"page-1\" name=\"Page-1\"><mxGraphModel><root><mxCell id=\"0\"/><mxCell id=\"1\" parent=\"0\"/></root></mxGraphModel></diagram></mxfile>",
          valid: false,
          validationError: "validation failed",
          applied: false,
          createdAt: Date.now()
        }
      ],
      runs: [
        {
          id: "run-version-preview-invalid-1",
          conversationId: detail!.conversation.id,
          userMessageId: null,
          assistantMessageId: "assistant-version-preview-invalid-1",
          tool: "drawio",
          providerHost: "example.test",
          model: "mock-model",
          stage: "generate",
          shellMode: "copilot",
          status: "completed-error",
          requestMeta: null,
          promptTemplateSnapshot: null,
          executionPlanSnapshot: null,
          validationErrors: null,
          partialOutput: "",
          reasoningOutput: "",
          artifactCandidate: "",
          repairAttempted: false,
          artifactApplied: false,
          error: "validation failed",
          createdAt: Date.now(),
          updatedAt: Date.now(),
          completedAt: Date.now()
        }
      ]
    });
    await nextTick();

    const versionsButton = wrapper
      .findAll("button")
      .find((button) => button.text().trim() === t("ai.copilot.tabs.versions"));
    expect(versionsButton).toBeTruthy();
    await versionsButton!.trigger("click");
    await nextTick();

    expect(wrapper.find('[data-testid="ai-version-preview-image"]').exists()).toBe(false);
  });
});
