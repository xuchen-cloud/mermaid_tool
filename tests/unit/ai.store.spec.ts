import { nextTick } from "vue";
import { createPinia, setActivePinia } from "pinia";

  const {
    mockLoadAiSettings,
    mockSaveAiSettings,
    mockTestAiConnection,
    mockPrepareAiBinarySources,
    mockPrepareAiUrlSource,
    mockReleaseAiInputSources,
    mockGenerateAiMermaidStream,
    mockGenerateAiDrawioStream,
    mockGenerateAiMindmapStream,
    mockListAiShapeLibraryPacks,
    mockListAiSkills,
    mockImportAiSkillPackage,
    mockRemoveAiSkill,
    mockSetAiSkillEnabled,
    mockResolveAiExecutionPlan,
  mockRenderMermaidSvg,
  mockListenToDesktopEvent,
  streamEventHandler
} = vi.hoisted(() => {
  let currentStreamHandler:
    | ((event: { payload?: unknown }) => void)
    | null = null;

  return {
    mockLoadAiSettings: vi.fn(async () => ({
      enabled: true,
      baseUrl: "https://example.test/v1",
      model: "mock-model",
      systemPromptTemplate: "system",
      userPromptTemplate: "user",
      drawioSystemPromptTemplate: "drawio-system",
      drawioUserPromptTemplate: "drawio-user",
      mindmapSystemPromptTemplate: "mindmap-system",
      mindmapUserPromptTemplate: "mindmap-user",
      tokenConfigured: true,
      runtimeSupported: true
    })),
    mockSaveAiSettings: vi.fn(async (draft: Record<string, unknown>) => ({
      enabled: Boolean(draft.enabled),
      baseUrl: String(draft.baseUrl ?? ""),
      model: String(draft.model ?? ""),
      systemPromptTemplate: String(draft.systemPromptTemplate ?? ""),
      userPromptTemplate: String(draft.userPromptTemplate ?? ""),
      drawioSystemPromptTemplate: String(draft.drawioSystemPromptTemplate ?? ""),
      drawioUserPromptTemplate: String(draft.drawioUserPromptTemplate ?? ""),
      mindmapSystemPromptTemplate: String(draft.mindmapSystemPromptTemplate ?? ""),
      mindmapUserPromptTemplate: String(draft.mindmapUserPromptTemplate ?? ""),
      tokenConfigured: !draft.clearToken,
      runtimeSupported: true
    })),
    mockTestAiConnection: vi.fn(async () => ({
      ok: true,
      model: "mock-model",
      endpointHost: "example.test",
      message: "ok"
    })),
    mockPrepareAiBinarySources: vi.fn(async () => ({
      sources: [],
      errors: []
    })),
    mockPrepareAiUrlSource: vi.fn(async ({ url }: { url: string }) => ({
      id: "url-source-1",
      kind: "url",
      name: url,
      mimeType: "text/html",
      charCount: 128,
      sourceUri: url,
      previewDataUrl: null
    })),
    mockReleaseAiInputSources: vi.fn(async () => true),
    mockGenerateAiMermaidStream: vi.fn(async () => ({
      mermaidText: "flowchart TD\n  A[Start] --> B[End]",
      model: "mock-model"
    })),
    mockGenerateAiDrawioStream: vi.fn(async () => ({
      drawioXml: "<mxfile><diagram id=\"page-1\" name=\"Page-1\"><mxGraphModel><root><mxCell id=\"0\"/><mxCell id=\"1\" parent=\"0\"/><mxCell id=\"2\" value=\"A\" vertex=\"1\" parent=\"1\"><mxGeometry x=\"40\" y=\"40\" width=\"120\" height=\"60\" as=\"geometry\"/></mxCell></root></mxGraphModel></diagram></mxfile>",
      model: "mock-model"
    })),
    mockGenerateAiMindmapStream: vi.fn(async () => ({
      mindmapMarkdown: "# Generated Root\n- Child node",
      model: "mock-model"
    })),
    mockListAiShapeLibraryPacks: vi.fn(async () => []),
    mockListAiSkills: vi.fn(async () => []),
    mockImportAiSkillPackage: vi.fn(async () => ({
      schemaVersion: 1,
      id: "aws-architecture",
      tool: "drawio",
      title: "AWS Architecture",
      version: "1.0.0",
      description: "AWS draw.io helper",
      enabled: true,
      match: {
        keywords: ["aws"],
        intents: ["cloud"],
        mode: ["new", "modify"],
        inputSources: [],
        priority: 100
      },
      promptFragments: {
        generate: [],
        repair: []
      },
      libraryRefs: ["aws4"],
      protocolRules: [],
      outputPolicy: {
        preferVisibleLabels: true,
        fallbackToStandardShapes: true
      },
      examples: [],
      source: "local",
      readOnly: false
    })),
    mockRemoveAiSkill: vi.fn(async () => true),
    mockSetAiSkillEnabled: vi.fn(async ({ enabled }: { enabled: boolean }) => ({
      schemaVersion: 1,
      id: "aws-architecture",
      tool: "drawio",
      title: "AWS Architecture",
      version: "1.0.0",
      description: "AWS draw.io helper",
      enabled,
      match: {
        keywords: ["aws"],
        intents: ["cloud"],
        mode: ["new", "modify"],
        inputSources: [],
        priority: 100
      },
      promptFragments: {
        generate: [],
        repair: []
      },
      libraryRefs: ["aws4"],
      protocolRules: [],
      outputPolicy: {
        preferVisibleLabels: true,
        fallbackToStandardShapes: true
      },
      examples: [],
      source: "local",
      readOnly: false
    })),
    mockResolveAiExecutionPlan: vi.fn(async ({ tool, executionStage }: { tool: string; executionStage?: string | null }) => ({
      executionPlanId: `${tool}-plan-1`,
      snapshotHash: `${tool}-hash-1`,
      tool,
      stage: executionStage === "repair" ? "repair" : "generate",
      selectionMode: "none",
      selectedSkillIds: [],
      selectedLibraryIds: [],
      reason: [],
      compiledProtocolProfile: `${tool}-v1`,
      compiledPromptProfileVersion: "v1",
      createdAt: Date.now(),
      selectedSkills: [],
      selectedLibraries: []
    })),
    mockRenderMermaidSvg: vi.fn(async (source: string) => {
      if (source.includes("INVALID")) {
        throw new Error("Parse failed");
      }

      const escapedSource = source
        .replaceAll("&", "&amp;")
        .replaceAll("\"", "&quot;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;");

      return {
        svg: `<svg viewBox="0 0 100 100" data-source="${escapedSource}"></svg>`,
        previewBackground: "#fbfbfa"
      };
    }),
    mockListenToDesktopEvent: vi.fn(async (_eventName: string, handler: (event: { payload?: unknown }) => void) => {
      currentStreamHandler = handler;
      return () => {
        currentStreamHandler = null;
      };
    }),
    streamEventHandler: () => currentStreamHandler
  };
});

vi.mock("@/services/aiService", () => ({
  cloneAiSettings: (value: unknown) => JSON.parse(JSON.stringify(value)),
  loadAiSettings: mockLoadAiSettings,
  saveAiSettings: mockSaveAiSettings,
  testAiConnection: mockTestAiConnection,
  prepareAiBinarySources: mockPrepareAiBinarySources,
  prepareAiUrlSource: mockPrepareAiUrlSource,
  releaseAiInputSources: mockReleaseAiInputSources,
  listAiShapeLibraryPacks: mockListAiShapeLibraryPacks,
  listAiSkills: mockListAiSkills,
  importAiSkillPackage: mockImportAiSkillPackage,
  removeAiSkill: mockRemoveAiSkill,
  setAiSkillEnabled: mockSetAiSkillEnabled,
  resolveAiExecutionPlan: mockResolveAiExecutionPlan,
  generateAiMermaidStream: mockGenerateAiMermaidStream,
  generateAiDrawioStream: mockGenerateAiDrawioStream,
  generateAiMindmapStream: mockGenerateAiMindmapStream
}));

vi.mock("@/services/desktopApi", () => ({
  listenToDesktopEvent: mockListenToDesktopEvent
}));

vi.mock("@/services/mermaidRenderer", () => ({
  renderMermaidSvg: mockRenderMermaidSvg,
  extractSvgDimensions: vi.fn(() => ({
    width: 100,
    height: 100
  }))
}));

vi.mock("@/drawio/drawio-host.js", () => ({
  validateDrawioXml: vi.fn(async ({ xml }: { xml: string }) => xml)
}));

vi.mock("@/mindmap/simple-mind-map-host.js", () => ({
  isMeaningfulMindmapDocument: vi.fn((document: any) => Boolean(document?.root)),
  normalizeMindmapDocument: vi.fn((document: any) => document),
  parseMindmapDocumentText: vi.fn((text: string) => JSON.parse(text)),
  parseMindmapMarkdownText: vi.fn((markdown: string) => ({
    root: { text: markdown.replace(/^#\s*/u, "").split("\n")[0] || "Generated Root" },
    markdown
  })),
  serializeMindmapMarkdown: vi.fn((document: any) => `# ${document?.root?.text ?? "Generated Root"}`)
}));

import { useAiStore } from "@/stores/ai";
import { useDocumentStore } from "@/stores/document";
import { useEditorStore } from "@/stores/editor";
import { usePreviewStore } from "@/stores/preview";

describe("ai store", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    window.__MERMAID_TOOL_DESKTOP_API__ = {};
    vi.clearAllMocks();
    vi.useRealTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("preserves a pending token draft while saving connection fields and shows a saved-token mask", async () => {
    const aiStore = useAiStore();

    await aiStore.loadSettings();
    aiStore.draftSettings.token = "sk-new-value";
    aiStore.draftSettings.baseUrl = "https://next.example/v1";

    expect(aiStore.hasSavedTokenMask).toBe(false);

    await aiStore.saveConnectionSettings();

    expect(mockSaveAiSettings).toHaveBeenCalledWith(
      expect.objectContaining({
        baseUrl: "https://next.example/v1",
        model: "mock-model"
      })
    );
    expect(mockSaveAiSettings).not.toHaveBeenCalledWith(
      expect.objectContaining({
        token: "sk-new-value"
      })
    );
    expect(aiStore.draftSettings.token).toBe("sk-new-value");
    expect(aiStore.hasSavedTokenMask).toBe(false);
  });

  it("replaces and clears the saved token explicitly", async () => {
    const aiStore = useAiStore();

    await aiStore.loadSettings();

    expect(aiStore.hasSavedTokenMask).toBe(true);

    aiStore.draftSettings.token = "sk-replacement";
    await aiStore.replaceToken();

    expect(mockSaveAiSettings).toHaveBeenLastCalledWith(
      expect.objectContaining({
        token: "sk-replacement",
        clearToken: false
      })
    );
    expect(aiStore.draftSettings.token).toBe("");
    expect(aiStore.settings.tokenConfigured).toBe(true);
    expect(aiStore.hasSavedTokenMask).toBe(true);

    await aiStore.clearToken();

    expect(mockSaveAiSettings).toHaveBeenLastCalledWith(
      expect.objectContaining({
        token: "",
        clearToken: true
      })
    );
    expect(aiStore.settings.tokenConfigured).toBe(false);
    expect(aiStore.hasSavedTokenMask).toBe(false);
  });

  it("closes an active contextual AI session when AI is disabled", async () => {
    const aiStore = useAiStore();
    const documentStore = useDocumentStore();

    await aiStore.loadSettings();
    documentStore.snapshot.kind = "drawio-file";
    documentStore.snapshot.source = "<mxfile/>";

    await aiStore.openDrawioSession("modify");
    expect(aiStore.drawioSession.open).toBe(true);

    aiStore.draftSettings.enabled = false;
    await aiStore.saveConnectionSettings();

    expect(aiStore.drawioSession.open).toBe(false);
    expect(aiStore.settings.enabled).toBe(false);
  });

  it("keeps Mermaid expanded after generate, auto-renders the result, and locks immediately", async () => {
    const aiStore = useAiStore();
    const documentStore = useDocumentStore();
    const previewStore = usePreviewStore();

    await aiStore.loadSettings();
    documentStore.snapshot.kind = "mermaid-file";
    documentStore.snapshot.name = "diagram.mmd";
    documentStore.snapshot.path = "/ws/diagram.mmd";
    documentStore.snapshot.source = "flowchart TD\n  A[Old] --> B[State]";

    await aiStore.openMermaidInline("modify");
    aiStore.mermaidSession.prompt = "Refresh the current flow";

    await aiStore.generateMermaidInline();

    expect(mockGenerateAiMermaidStream).toHaveBeenCalledTimes(1);
    expect(aiStore.mermaidSession.valid).toBe(true);
    expect(aiStore.mermaidSession.panelCollapsed).toBe(false);
    expect(aiStore.activeAiTriggerState).toBe("success");
    expect(aiStore.mermaidSession.requiresResolution).toBe(true);
    expect(previewStore.svg).toContain("A[Start]");

    expect(await aiStore.collapseActiveContextualAiPanel()).toBe(false);

    expect(aiStore.mermaidSession.panelCollapsed).toBe(false);
    expect(aiStore.mermaidSession.requiresResolution).toBe(true);
    expect(previewStore.svg).toContain("A[Start]");

    await aiStore.closeMermaidInline();
    expect(previewStore.svg).toContain("A[Old]");

    expect(aiStore.mermaidSession.open).toBe(false);
    expect(aiStore.activeAiRequiresResolution).toBe(false);
  });

  it("allows Mermaid generation with input sources only and forwards source ids", async () => {
    const aiStore = useAiStore();
    const documentStore = useDocumentStore();

    await aiStore.loadSettings();
    documentStore.snapshot.kind = "mermaid-file";
    documentStore.snapshot.name = "diagram.mmd";
    documentStore.snapshot.path = "/ws/diagram.mmd";
    documentStore.snapshot.source = "flowchart TD\n  A[Old] --> B[State]";

    await aiStore.openMermaidInline("modify");
    aiStore.mermaidSession = {
      ...aiStore.mermaidSession,
      prompt: "",
      inputSources: [
        {
          id: "source-1",
          kind: "image",
          name: "shot.png",
          mimeType: "image/png",
          charCount: null,
          sourceUri: null,
          previewDataUrl: "data:image/png;base64,AAA"
        }
      ]
    };

    await aiStore.generateMermaidInline();

    expect(mockGenerateAiMermaidStream).toHaveBeenCalledWith(
      expect.objectContaining({
        prompt: "",
        inputSourceIds: ["source-1"]
      })
    );
    expect(aiStore.mermaidSession.valid).toBe(true);
  });

  it("releases cached input sources when closing an AI session", async () => {
    const aiStore = useAiStore();
    const documentStore = useDocumentStore();

    await aiStore.loadSettings();
    documentStore.snapshot.kind = "mermaid-file";
    documentStore.snapshot.name = "diagram.mmd";
    documentStore.snapshot.path = "/ws/diagram.mmd";
    documentStore.snapshot.source = "flowchart TD\n  A[Old] --> B[State]";

    await aiStore.openMermaidInline("modify");
    aiStore.mermaidSession = {
      ...aiStore.mermaidSession,
      inputSources: [
        {
          id: "source-1",
          kind: "image",
          name: "shot.png",
          mimeType: "image/png",
          charCount: null,
          sourceUri: null,
          previewDataUrl: "data:image/png;base64,AAA"
        },
        {
          id: "source-2",
          kind: "text",
          name: "notes.md",
          mimeType: "text/markdown",
          charCount: 42,
          sourceUri: null,
          previewDataUrl: null
        }
      ]
    };

    await aiStore.closeMermaidInline();

    expect(mockReleaseAiInputSources).toHaveBeenCalledWith({
      sourceIds: ["source-1", "source-2"]
    });
    expect(aiStore.mermaidSession.inputSources).toEqual([]);
  });

  it("remembers independent Mermaid AI sessions per file", async () => {
    const aiStore = useAiStore();
    const documentStore = useDocumentStore();

    documentStore.snapshot.kind = "mermaid-file";
    await aiStore.loadSettings();

    documentStore.snapshot.path = "/ws/a.mmd";
    documentStore.snapshot.name = "a.mmd";
    documentStore.snapshot.source = "flowchart TD\n  A[One] --> B[Two]";
    await nextTick();

    await aiStore.openMermaidInline("modify");
    aiStore.mermaidSession = {
      ...aiStore.mermaidSession,
      prompt: "First prompt",
      draft: "flowchart TD\n  A[First] --> B[Two]",
      hasProposal: true,
      hasUnacceptedChanges: true
    };
    await aiStore.collapseMermaidInline();

    documentStore.snapshot.path = "/ws/b.mmd";
    documentStore.snapshot.name = "b.mmd";
    documentStore.snapshot.source = "flowchart TD\n  X[Alpha] --> Y[Beta]";
    await nextTick();

    await aiStore.openMermaidInline("modify");
    aiStore.mermaidSession = {
      ...aiStore.mermaidSession,
      prompt: "Second prompt",
      draft: "flowchart TD\n  X[Second] --> Y[Beta]",
      hasProposal: true,
      hasUnacceptedChanges: true
    };
    await aiStore.collapseMermaidInline();

    documentStore.snapshot.path = "/ws/a.mmd";
    documentStore.snapshot.name = "a.mmd";
    documentStore.snapshot.source = "flowchart TD\n  A[One] --> B[Two]";
    await nextTick();

    expect(aiStore.mermaidSession.open).toBe(true);
    expect(aiStore.mermaidSession.panelCollapsed).toBe(true);
    expect(aiStore.mermaidSession.prompt).toBe("First prompt");
    expect(aiStore.mermaidSession.draft).toContain("A[First]");

    documentStore.snapshot.path = "/ws/b.mmd";
    documentStore.snapshot.name = "b.mmd";
    documentStore.snapshot.source = "flowchart TD\n  X[Alpha] --> Y[Beta]";
    await nextTick();

    expect(aiStore.mermaidSession.prompt).toBe("Second prompt");
    expect(aiStore.mermaidSession.draft).toContain("X[Second]");
  });

  it("toggles Mermaid compare preview only after the completed result is reopened", async () => {
    const aiStore = useAiStore();
    const documentStore = useDocumentStore();
    const previewStore = usePreviewStore();

    await aiStore.loadSettings();
    documentStore.snapshot.kind = "mermaid-file";
    documentStore.snapshot.name = "diagram.mmd";
    documentStore.snapshot.path = "/ws/diagram.mmd";
    documentStore.snapshot.source = "flowchart TD\n  A[Old] --> B[State]";

    await aiStore.openMermaidInline("modify");
    aiStore.mermaidSession.prompt = "Refresh the flow";
    await aiStore.generateMermaidInline();

    expect(aiStore.mermaidDiffModel).not.toBeNull();
    expect(aiStore.mermaidSession.panelCollapsed).toBe(false);
    expect(aiStore.mermaidSession.compareShowingOriginal).toBe(false);
    expect(previewStore.svg).toContain("A[Start]");

    await aiStore.toggleMermaidComparePreview();

    expect(aiStore.mermaidSession.compareShowingOriginal).toBe(true);
    expect(aiStore.mermaidDiffModel).not.toBeNull();
    expect(previewStore.svg).toContain("A[Old]");

    await aiStore.toggleMermaidComparePreview();

    expect(aiStore.mermaidSession.compareShowingOriginal).toBe(false);
    expect(previewStore.svg).toContain("A[Start]");

    await aiStore.closeMermaidInline();
  });

  it("routes late Mermaid results back to the originating file cache without contaminating the current file", async () => {
    const aiStore = useAiStore();
    const documentStore = useDocumentStore();

    await aiStore.loadSettings();
    documentStore.snapshot.kind = "mermaid-file";
    documentStore.snapshot.path = "/ws/a.mmd";
    documentStore.snapshot.name = "a.mmd";
    documentStore.snapshot.source = "flowchart TD\n  A[Old] --> B[State]";

    mockGenerateAiMermaidStream.mockImplementationOnce(async () => {
      await new Promise((resolve) => window.setTimeout(resolve, 0));
      return {
        mermaidText: "flowchart TD\n  A[Late] --> B[Done]",
        model: "mock-model"
      };
    });

    await aiStore.openMermaidInline("modify");
    aiStore.mermaidSession.prompt = "Refresh file A";
    const generationPromise = aiStore.generateMermaidInline();
    await Promise.resolve();
    await Promise.resolve();
    expect(await aiStore.prepareActiveContextualAiForNavigation()).toBe(true);

    documentStore.snapshot.path = "/ws/b.mmd";
    documentStore.snapshot.name = "b.mmd";
    documentStore.snapshot.source = "flowchart TD\n  X[Current] --> Y[State]";
    await nextTick();

    await generationPromise;

    expect(aiStore.mermaidSession.prompt).toBe("");
    expect(aiStore.mermaidSession.draft).toBe("flowchart TD\n  X[Current] --> Y[State]");

    documentStore.snapshot.path = "/ws/a.mmd";
    documentStore.snapshot.name = "a.mmd";
    documentStore.snapshot.source = "flowchart TD\n  A[Old] --> B[State]";
    await nextTick();

    expect(aiStore.mermaidSession.prompt).toBe("Refresh file A");
    expect(aiStore.mermaidSession.draft).toContain("A[Late]");
    expect(aiStore.mermaidSession.panelCollapsed).toBe(true);
  });

  it("allows navigation before viewing a completed result, auto-collapses running panels, and blocks after the result is reopened", async () => {
    const aiStore = useAiStore();
    const documentStore = useDocumentStore();

    await aiStore.loadSettings();
    documentStore.snapshot.kind = "mermaid-file";
    documentStore.snapshot.path = "/ws/diagram.mmd";
    documentStore.snapshot.name = "diagram.mmd";
    documentStore.snapshot.source = "flowchart TD\n  A[Old] --> B[State]";

    mockGenerateAiMermaidStream.mockImplementationOnce(async () => {
      await new Promise((resolve) => window.setTimeout(resolve, 0));
      return {
        mermaidText: "flowchart TD\n  A[Ready] --> B[Done]",
        model: "mock-model"
      };
    });

    await aiStore.openMermaidInline("modify");
    aiStore.mermaidSession.prompt = "Refresh the flow";
    const generationPromise = aiStore.generateMermaidInline();
    await Promise.resolve();
    await Promise.resolve();

    expect(aiStore.mermaidSession.panelCollapsed).toBe(false);
    expect(await aiStore.prepareActiveContextualAiForNavigation()).toBe(true);
    expect(aiStore.mermaidSession.panelCollapsed).toBe(true);

    await generationPromise;

    expect(await aiStore.prepareActiveContextualAiForNavigation()).toBe(true);

    await aiStore.openActiveContextualAi();
    expect(aiStore.mermaidSession.requiresResolution).toBe(true);
    expect(await aiStore.prepareActiveContextualAiForNavigation()).toBe(false);
  });

  it("offers manual Mermaid repair after repeated invalid generations", async () => {
    const aiStore = useAiStore();
    const documentStore = useDocumentStore();

    await aiStore.loadSettings();
    documentStore.snapshot.kind = "mermaid-file";
    documentStore.snapshot.name = "diagram.mmd";
    documentStore.snapshot.source = "flowchart TD\n  A[Old] --> B[State]";

    mockGenerateAiMermaidStream
      .mockImplementationOnce(async () => ({
        mermaidText: "flowchart TD\n  INVALID first",
        model: "mock-model"
      }))
      .mockImplementationOnce(async () => ({
        mermaidText: "flowchart TD\n  INVALID second",
        model: "mock-model"
      }))
      .mockImplementationOnce(async ({ previousCode, validationError }: { previousCode?: string | null; validationError?: string | null }) => {
        expect(previousCode).toContain("INVALID second");
        expect(validationError).toBe("Parse failed");
        return {
          mermaidText: "flowchart TD\n  A[Recovered] --> B[End]",
          model: "mock-model"
        };
      });

    await aiStore.openMermaidInline("modify");
    aiStore.mermaidSession.prompt = "Fix the flow";

    await aiStore.generateMermaidInline();

    expect(aiStore.mermaidSession.valid).toBe(false);
    expect(aiStore.mermaidSession.lastGeneratedDraft).toContain("INVALID second");
    expect(aiStore.mermaidSession.lastValidationError).toBe("Parse failed");

    await aiStore.repairMermaidInline();

    expect(aiStore.mermaidSession.valid).toBe(true);
    expect(aiStore.mermaidSession.draft).toContain("Recovered");
    expect(mockGenerateAiMermaidStream).toHaveBeenCalledTimes(3);
  });

  it("waits to project draw.io AI output until the hidden panel is reopened, then stages the accepted XML for save", async () => {
    const aiStore = useAiStore();
    const documentStore = useDocumentStore();
    const editorStore = useEditorStore();
    const replaceXml = vi.fn(async () => {});
    const stageXmlForSave = vi.fn(async () => {});

    editorStore.registerDrawioHost({
      exportXml: async () => "<mxfile/>",
      replaceXml,
      stageXmlForSave
    });

    await aiStore.loadSettings();
    documentStore.snapshot.kind = "drawio-file";
    documentStore.snapshot.name = "board.drawio";
    documentStore.snapshot.source = "<mxfile/>";

    mockGenerateAiDrawioStream.mockImplementationOnce(async () => {
      await new Promise((resolve) => window.setTimeout(resolve, 0));
      return {
        drawioXml: "<mxfile><diagram id=\"page-1\" name=\"Page-1\"><mxGraphModel><root><mxCell id=\"0\"/><mxCell id=\"1\" parent=\"0\"/><mxCell id=\"2\" value=\"A\" vertex=\"1\" parent=\"1\"><mxGeometry x=\"40\" y=\"40\" width=\"120\" height=\"60\" as=\"geometry\"/></mxCell></root></mxGraphModel></diagram></mxfile>",
        model: "mock-model"
      };
    });

    await aiStore.openDrawioSession("new");
    aiStore.drawioSession.prompt = "Generate a draw.io diagram";
    const generationPromise = aiStore.generateDrawioSession();
    await Promise.resolve();
    await Promise.resolve();

    expect(aiStore.drawioSession.panelCollapsed).toBe(false);
    expect(aiStore.drawioSession.generating).toBe(true);

    replaceXml.mockClear();
    stageXmlForSave.mockClear();

    expect(await aiStore.collapseDrawioSession()).toBe(true);
    expect(aiStore.drawioSession.panelCollapsed).toBe(true);

    replaceXml.mockClear();
    stageXmlForSave.mockClear();

    await generationPromise;

    expect(replaceXml).not.toHaveBeenCalled();
    expect(aiStore.drawioSession.previewApplied).toBe(true);
    expect(aiStore.drawioSession.previewShowingProposal).toBe(false);
    expect(aiStore.drawioSession.panelCollapsed).toBe(true);
    expect(aiStore.drawioSession.statusKey).toBe("drawio.ai.status.valid");
    expect(aiStore.drawioSession.requiresResolution).toBe(false);

    await aiStore.openActiveContextualAi();

    expect(replaceXml).toHaveBeenCalledWith({
      xml: aiStore.drawioSession.proposal,
      title: "board.drawio"
    });
    expect(aiStore.drawioSession.previewShowingProposal).toBe(true);
    expect(aiStore.drawioSession.requiresResolution).toBe(true);

    await aiStore.applyDrawioSession();

    expect(stageXmlForSave).toHaveBeenCalledWith(
      expect.stringContaining("<mxfile"),
      "ai-apply"
    );
    expect(aiStore.drawioSession.open).toBe(false);
  });

  it("toggles draw.io compare preview only after reopening the completed result", async () => {
    const originalXml = "<mxfile><diagram id=\"page-1\" name=\"Page-1\"><mxGraphModel><root><mxCell id=\"0\"/><mxCell id=\"1\" parent=\"0\"/><mxCell id=\"2\" value=\"Old\" vertex=\"1\" parent=\"1\"><mxGeometry x=\"20\" y=\"20\" width=\"120\" height=\"60\" as=\"geometry\"/></mxCell></root></mxGraphModel></diagram></mxfile>";
    const aiStore = useAiStore();
    const documentStore = useDocumentStore();
    const editorStore = useEditorStore();
    const replaceXml = vi.fn(async () => {});
    const stageXmlForSave = vi.fn(async () => {});

    editorStore.registerDrawioHost({
      exportXml: async () => originalXml,
      replaceXml,
      stageXmlForSave
    });

    await aiStore.loadSettings();
    documentStore.snapshot.kind = "drawio-file";
    documentStore.snapshot.name = "board.drawio";
    documentStore.snapshot.source = originalXml;

    await aiStore.openDrawioSession("modify");
    aiStore.drawioSession.prompt = "Refresh the diagram";
    await aiStore.generateDrawioSession();
    const previewProposal = aiStore.drawioSession.proposal;

    replaceXml.mockClear();
    expect(aiStore.drawioSession.panelCollapsed).toBe(false);
    expect(aiStore.drawioSession.previewShowingProposal).toBe(true);

    await aiStore.toggleDrawioComparePreview();
    expect(aiStore.drawioSession.compareShowingOriginal).toBe(true);
    expect(replaceXml).toHaveBeenLastCalledWith({
      xml: originalXml,
      title: "board.drawio"
    });

    await aiStore.applyDrawioSession();

    expect(replaceXml).toHaveBeenNthCalledWith(2, {
      xml: previewProposal,
      title: "board.drawio"
    });
    expect(stageXmlForSave).toHaveBeenCalledWith(
      expect.stringContaining("<mxfile"),
      "ai-apply"
    );
  });

  it("offers manual draw.io repair after automatic repair still fails", async () => {
    const originalXml = "<mxfile><diagram id=\"page-1\" name=\"Page-1\"><mxGraphModel><root><mxCell id=\"0\"/><mxCell id=\"1\" parent=\"0\"/><mxCell id=\"2\" value=\"Old\" vertex=\"1\" parent=\"1\"><mxGeometry x=\"20\" y=\"20\" width=\"120\" height=\"60\" as=\"geometry\"/></mxCell></root></mxGraphModel></diagram></mxfile>";
    const aiStore = useAiStore();
    const documentStore = useDocumentStore();
    const editorStore = useEditorStore();
    const replaceXml = vi.fn(async () => {});
    const stageXmlForSave = vi.fn(async () => {});

    editorStore.registerDrawioHost({
      exportXml: async () => originalXml,
      replaceXml,
      stageXmlForSave
    });

    mockGenerateAiDrawioStream
      .mockImplementationOnce(async () => ({
        drawioXml: "<mxfile><broken/></mxfile>",
        model: "mock-model"
      }))
      .mockImplementationOnce(async () => ({
        drawioXml: "<mxfile><stillBroken/></mxfile>",
        model: "mock-model"
      }))
      .mockImplementationOnce(async ({ previousXml, validationError }: { previousXml?: string | null; validationError?: string | null }) => {
        expect(previousXml).toContain("stillBroken");
        expect(validationError).toBe("Generated draw.io XML loaded successfully, but it does not contain any visible diagram content.");
        return {
          drawioXml: "<mxfile><diagram id=\"page-2\" name=\"Page-2\"><mxGraphModel><root><mxCell id=\"0\"/><mxCell id=\"1\" parent=\"0\"/><mxCell id=\"2\" value=\"Recovered\" vertex=\"1\" parent=\"1\"><mxGeometry x=\"20\" y=\"20\" width=\"120\" height=\"60\" as=\"geometry\"/></mxCell></root></mxGraphModel></diagram></mxfile>",
          model: "mock-model"
        };
      });

    await aiStore.loadSettings();
    documentStore.snapshot.kind = "drawio-file";
    documentStore.snapshot.name = "board.drawio";
    documentStore.snapshot.source = originalXml;

    await aiStore.openDrawioSession("modify");
    aiStore.drawioSession.prompt = "Fix the diagram";
    await aiStore.generateDrawioSession();

    expect(aiStore.drawioSession.valid).toBe(false);
    expect(aiStore.drawioSession.repairAvailable).toBe(true);
    expect(aiStore.drawioSession.proposal).toContain("stillBroken");

    await aiStore.repairDrawioSession();

    expect(aiStore.drawioSession.valid).toBe(true);
    expect(aiStore.drawioSession.previewApplied).toBe(true);
    expect(mockGenerateAiDrawioStream).toHaveBeenCalledTimes(3);
  });

  it("projects the mindmap AI result immediately when completion happens with the panel expanded, and requires an explicit response before it can be hidden", async () => {
    const aiStore = useAiStore();
    const documentStore = useDocumentStore();
    const editorStore = useEditorStore();
    const replaceDocument = vi.fn();

    editorStore.registerMindmapHost({
      serializeMarkdown: () => "# Existing Root",
      getDocumentData: () => ({ root: { text: "Existing Root" } }),
      replaceDocument,
      serializeDocument: () => JSON.stringify({ root: { text: "Existing Root" } })
    });

    await aiStore.loadSettings();
    documentStore.snapshot.kind = "mindmap-file";
    documentStore.snapshot.name = "map.mindmap";
    documentStore.snapshot.source = JSON.stringify({ root: { text: "Existing Root" } });

    await aiStore.openMindmapSession("modify");
    aiStore.mindmapSession.prompt = "Grow the map";
    await aiStore.generateMindmapSession();

    expect(aiStore.mindmapSession.previewApplied).toBe(true);
    expect(replaceDocument).toHaveBeenCalledWith({
      root: { text: "Generated Root" },
      markdown: "# Generated Root\n- Child node"
    });
    expect(aiStore.mindmapSession.statusKey).toBe("mindmap.ai.status.valid");
    expect(aiStore.mindmapSession.panelCollapsed).toBe(false);
    expect(aiStore.mindmapSession.requiresResolution).toBe(true);

    expect(await aiStore.collapseActiveContextualAiPanel()).toBe(false);
    expect(replaceDocument).toHaveBeenCalledTimes(1);
    expect(aiStore.mindmapSession.open).toBe(true);
    expect(aiStore.mindmapSession.panelCollapsed).toBe(false);
    expect(aiStore.mindmapSession.requiresResolution).toBe(true);

    await aiStore.closeMindmapSession();

    expect(replaceDocument).toHaveBeenNthCalledWith(2, {
      root: { text: "Existing Root" }
    });
    expect(aiStore.mindmapSession.open).toBe(false);
    expect(aiStore.mindmapSession.requiresResolution).toBe(false);
  });

  it("toggles mindmap compare preview only after reopening the completed result", async () => {
    const aiStore = useAiStore();
    const documentStore = useDocumentStore();
    const editorStore = useEditorStore();
    const replaceDocument = vi.fn();

    editorStore.registerMindmapHost({
      serializeMarkdown: () => "# Existing Root",
      getDocumentData: () => ({ root: { text: "Existing Root" } }),
      replaceDocument,
      serializeDocument: () => JSON.stringify({ root: { text: "Existing Root" } })
    });

    await aiStore.loadSettings();
    documentStore.snapshot.kind = "mindmap-file";
    documentStore.snapshot.name = "map.mindmap";
    documentStore.snapshot.source = JSON.stringify({ root: { text: "Existing Root" } });

    await aiStore.openMindmapSession("modify");
    aiStore.mindmapSession.prompt = "Grow the map";
    await aiStore.generateMindmapSession();

    replaceDocument.mockClear();
    expect(aiStore.mindmapSession.panelCollapsed).toBe(false);

    await aiStore.toggleMindmapComparePreview();
    expect(aiStore.mindmapSession.compareShowingOriginal).toBe(true);
    expect(replaceDocument).toHaveBeenLastCalledWith({
      root: { text: "Existing Root" }
    });

    await aiStore.toggleMindmapComparePreview();
    expect(aiStore.mindmapSession.compareShowingOriginal).toBe(false);
    expect(replaceDocument).toHaveBeenLastCalledWith({
      root: { text: "Generated Root" },
      markdown: "# Generated Root\n- Child node"
    });
  });

  it("ignores late mindmap stream updates after the session is abandoned", async () => {
    const aiStore = useAiStore();
    const documentStore = useDocumentStore();
    const editorStore = useEditorStore();
    const replaceDocument = vi.fn();

    editorStore.registerMindmapHost({
      serializeMarkdown: () => "# Existing Root",
      getDocumentData: () => ({ root: { text: "Existing Root" } }),
      replaceDocument,
      serializeDocument: () => JSON.stringify({ root: { text: "Existing Root" } })
    });

    let resolveGeneration: ((value: { mindmapMarkdown: string; model: string }) => void) | null = null;
    mockGenerateAiMindmapStream.mockImplementationOnce(async ({ requestToken }: { requestToken?: number | null }) => {
      return await new Promise((resolve) => {
        resolveGeneration = resolve;
        setTimeout(() => {
          streamEventHandler()?.({
            payload: {
              requestToken,
              kind: "thinking",
              chunk: "late thinking"
            }
          });
        }, 0);
      });
    });

    await aiStore.loadSettings();
    documentStore.snapshot.kind = "mindmap-file";
    documentStore.snapshot.name = "map.mindmap";
    documentStore.snapshot.source = JSON.stringify({ root: { text: "Existing Root" } });

    await aiStore.openMindmapSession("modify");
    aiStore.mindmapSession.prompt = "Grow the map";
    const generationPromise = aiStore.generateMindmapSession();

    await aiStore.closeMindmapSession();

    streamEventHandler()?.({
      payload: {
        requestToken: 1,
        kind: "content",
        chunk: "# Ignored Root\n- Child"
      }
    });
    resolveGeneration?.({
      mindmapMarkdown: "# Generated Root\n- Child node",
      model: "mock-model"
    });

    await generationPromise;

    expect(aiStore.mindmapSession.open).toBe(false);
    expect(aiStore.mindmapSession.proposal).toBe("");
    expect(replaceDocument).not.toHaveBeenCalled();
  });
});
