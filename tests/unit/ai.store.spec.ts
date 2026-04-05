import { createPinia, setActivePinia } from "pinia";

const {
  mockLoadAiSettings,
  mockGenerateAiMermaidStream,
  mockGenerateAiDrawioStream,
  mockGenerateAiMindmapStream,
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
    mockRenderMermaidSvg: vi.fn(async (source: string) => {
      if (source.includes("INVALID")) {
        throw new Error("Parse failed");
      }

      return {
        svg: "<svg viewBox=\"0 0 100 100\"></svg>",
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
  saveAiSettings: vi.fn(async (draft: Record<string, unknown>) => ({
    enabled: Boolean(draft.enabled),
    baseUrl: String(draft.baseUrl ?? ""),
    model: String(draft.model ?? ""),
    systemPromptTemplate: String(draft.systemPromptTemplate ?? ""),
    userPromptTemplate: String(draft.userPromptTemplate ?? ""),
    drawioSystemPromptTemplate: String(draft.drawioSystemPromptTemplate ?? ""),
    drawioUserPromptTemplate: String(draft.drawioUserPromptTemplate ?? ""),
    mindmapSystemPromptTemplate: String(draft.mindmapSystemPromptTemplate ?? ""),
    mindmapUserPromptTemplate: String(draft.mindmapUserPromptTemplate ?? ""),
    tokenConfigured: true,
    runtimeSupported: true
  })),
  testAiConnection: vi.fn(async () => ({
    ok: true,
    model: "mock-model",
    endpointHost: "example.test",
    message: "ok"
  })),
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

  it("generates Mermaid inline and applies the accepted draft", async () => {
    const aiStore = useAiStore();
    const documentStore = useDocumentStore();

    await aiStore.loadSettings();
    documentStore.snapshot.kind = "empty";
    documentStore.snapshot.source = "";

    await aiStore.openMermaidInline("new");
    aiStore.mermaidSession.prompt = "Create a small flowchart";

    await aiStore.generateMermaidInline();

    expect(mockGenerateAiMermaidStream).toHaveBeenCalledTimes(1);
    expect(aiStore.mermaidSession.valid).toBe(true);
    expect(aiStore.mermaidSession.draft).toContain("flowchart TD");

    await aiStore.acceptMermaidInline();

    expect(documentStore.snapshot.source).toContain("flowchart TD");
    expect(aiStore.mermaidSession.open).toBe(false);
  });

  it("routes streamed Mermaid chunks into the draft and strips non-mermaid preamble", async () => {
    const aiStore = useAiStore();
    const documentStore = useDocumentStore();
    const previewStore = usePreviewStore();

    await aiStore.loadSettings();
    documentStore.snapshot.kind = "mermaid-file";
    documentStore.snapshot.name = "diagram.mmd";
    documentStore.snapshot.source = "flowchart TD\n  A[Old] --> B[State]";

    mockGenerateAiMermaidStream.mockImplementationOnce(async ({ requestToken }: { requestToken?: number | null }) => {
      streamEventHandler()?.({
        payload: {
          requestToken,
          kind: "content",
          chunk: "Sure, here is the diagram:\n```mermaid\n"
        }
      });
      streamEventHandler()?.({
        payload: {
          requestToken,
          kind: "content",
          chunk: "flowchart TD\n  A[Start] -->"
        }
      });
      streamEventHandler()?.({
        payload: {
          requestToken,
          kind: "content",
          chunk: " B[End]\n```"
        }
      });

      return {
        mermaidText: "Sure, here is the diagram:\n```mermaid\nflowchart TD\n  A[Start] --> B[End]\n```",
        model: "mock-model"
      };
    });

    await aiStore.openMermaidInline("modify");
    aiStore.mermaidSession.prompt = "Refresh the flow";

    await aiStore.generateMermaidInline();

    expect(aiStore.mermaidSession.draft).toBe("flowchart TD\n  A[Start] --> B[End]");
    expect(aiStore.mermaidSession.draft).not.toContain("Sure, here is");
    expect(previewStore.compare.active).toBe(true);
    expect(previewStore.compare.before.svg).toContain("<svg");
    expect(previewStore.compare.after.svg).toContain("<svg");
  });

  it("revalidates manual Mermaid draft edits and keeps compare preview active", async () => {
    const aiStore = useAiStore();
    const documentStore = useDocumentStore();
    const previewStore = usePreviewStore();

    vi.useFakeTimers();
    await aiStore.loadSettings();
    documentStore.snapshot.kind = "mermaid-file";
    documentStore.snapshot.name = "diagram.mmd";
    documentStore.snapshot.source = "flowchart TD\n  A[Old] --> B[State]";

    await aiStore.openMermaidInline("modify");
    aiStore.mermaidSession.prompt = "Tighten the naming";

    aiStore.handleMermaidDraftChange("flowchart TD\n  INVALID");
    await vi.advanceTimersByTimeAsync(250);

    expect(aiStore.mermaidSession.valid).toBe(false);
    expect(aiStore.mermaidSession.statusKey).toBe("ai.status.invalid");
    expect(previewStore.compare.active).toBe(true);
    expect(previewStore.compare.after.error).toBe("Parse failed");

    aiStore.handleMermaidDraftChange("flowchart TD\n  A[New] --> B[State]");
    await vi.advanceTimersByTimeAsync(250);

    expect(aiStore.mermaidSession.valid).toBe(true);
    expect(aiStore.mermaidSession.error).toBe("");
    expect(previewStore.compare.after.svg).toContain("<svg");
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

  it("previews draw.io AI output and stages the accepted XML for save", async () => {
    const aiStore = useAiStore();
    const documentStore = useDocumentStore();
    const editorStore = useEditorStore();
    const replaceXml = vi.fn(async () => {
      expect(aiStore.drawioSession.statusKey).toBe("drawio.ai.status.rendering");
    });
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

    await aiStore.openDrawioSession("new");
    aiStore.drawioSession.prompt = "Generate a draw.io diagram";
    await aiStore.generateDrawioSession();

    expect(replaceXml).toHaveBeenCalled();
    expect(aiStore.drawioSession.previewApplied).toBe(true);
    expect(aiStore.drawioSession.statusKey).toBe("drawio.ai.status.valid");

    await aiStore.applyDrawioSession();

    expect(stageXmlForSave).toHaveBeenCalledWith(
      expect.stringContaining("<mxfile"),
      "ai-apply"
    );
    expect(aiStore.drawioSession.open).toBe(false);
  });

  it("toggles draw.io compare preview and still saves the AI result", async () => {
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

  it("restores the original mindmap document when the AI modal is cancelled", async () => {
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
    expect(replaceDocument).toHaveBeenCalled();
    expect(aiStore.mindmapSession.statusKey).toBe("mindmap.ai.status.valid");

    await aiStore.closeMindmapSession();

    expect(replaceDocument).toHaveBeenLastCalledWith({
      root: { text: "Existing Root" }
    });
    expect(aiStore.mindmapSession.open).toBe(false);
  });

  it("toggles mindmap compare preview between the original and AI result", async () => {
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
