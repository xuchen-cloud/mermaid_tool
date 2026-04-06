import { createPinia, setActivePinia } from "pinia";
import { nextTick } from "vue";
import type { WorkspaceNode, WorkspaceSortMode } from "@/types/workbench";
import { t } from "@/services/i18n";
import { useAiStore } from "@/stores/ai";
import { useAppStore } from "@/stores/app";
import { useDocumentStore } from "@/stores/document";
import { useWorkspaceStore } from "@/stores/workspace";

vi.mock("@/services/mermaidRenderer", () => ({
  renderMermaidSvg: vi.fn(async (source: string) => {
    if (source.includes("INVALID")) {
      throw new Error("Parse failed");
    }

    return {
      svg: "<svg viewBox=\"0 0 100 100\"></svg>",
      previewBackground: "#fbfbfa"
    };
  }),
  extractSvgDimensions: vi.fn(() => ({
    width: 100,
    height: 100
  }))
}));

function createDirectory(path: string, name: string): WorkspaceNode {
  return {
    type: "directory",
    name,
    path,
    updatedAt: 1,
    createdAt: 1,
    fileCount: 0,
    children: []
  };
}

function createFile(path: string, name: string, fileType: "drawio" | "mindmap" | "mermaid"): WorkspaceNode {
  return {
    type: "file",
    fileType,
    name,
    path,
    updatedAt: 1,
    createdAt: 1,
    fileCount: 0,
    children: null
  };
}

function seedWorkspaceState(
  workspaceStore: ReturnType<typeof useWorkspaceStore>,
  options: {
    rootChildren: WorkspaceNode[];
    selectedPath: string;
    extraNodes?: WorkspaceNode[];
    openTabs?: string[];
  }
) {
  const root = createDirectory("/ws", "ws");
  const nodesByPath: Record<string, WorkspaceNode> = {
    [root.path]: root
  };

  for (const node of [...options.rootChildren, ...(options.extraNodes ?? [])]) {
    nodesByPath[node.path] = node;
  }

  Object.assign(workspaceStore.state, {
    rootPath: "/ws",
    rootNode: root,
    nodesByPath,
    childrenByPath: {
      "/ws": options.rootChildren.map((node) => node.path),
      "/ws/folder": (options.extraNodes ?? [])
        .filter((node) => node.path.startsWith("/ws/folder/"))
        .map((node) => node.path)
    },
    loadedPaths: ["/ws", "/ws/folder"],
    expandedPaths: ["/ws", "/ws/folder"],
    selectedPath: options.selectedPath,
    openTabs: options.openTabs ?? [],
    sortMode: "name" satisfies WorkspaceSortMode,
    renamingNodePath: null,
    renameDraft: "",
    pendingCreate: null,
    dragState: null
  });
}

describe("workspace store", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  it.each([
    ["mermaid"],
    ["drawio"],
    ["mindmap"]
  ] as const)("uses the same default draft name for new %s files", async (fileType) => {
    const workspaceStore = useWorkspaceStore();

    seedWorkspaceState(workspaceStore, {
      rootChildren: [],
      selectedPath: "/ws"
    });

    await workspaceStore.beginCreateEntry({
      parentPath: "/ws",
      kind: "file",
      fileType
    });

    expect(workspaceStore.state.pendingCreate?.draftName).toBe("untitled");
  });

  it("uses a provided draft name for new files and strips the file suffix", async () => {
    const workspaceStore = useWorkspaceStore();

    seedWorkspaceState(workspaceStore, {
      rootChildren: [],
      selectedPath: "/ws"
    });

    await workspaceStore.beginCreateEntry({
      parentPath: "/ws",
      kind: "file",
      fileType: "drawio",
      draftName: "system-map.drawio"
    });

    expect(workspaceStore.state.pendingCreate?.draftName).toBe("system-map");
  });

  it("creates a named file immediately and opens it", async () => {
    const createWorkspaceEntry = vi.fn(async ({ name }: { name: string }) => ({
      kind: "file",
      path: `/ws/${name}.drawio`,
      fileType: "drawio"
    }));
    const openWorkspace = vi.fn(async () => ({
      rootPath: "/ws",
      root: createDirectory("/ws", "ws"),
      children: [createFile("/ws/system-map.drawio", "system-map.drawio", "drawio")],
      suggestedFilePath: null
    }));
    const readTextFile = vi.fn(async ({ filePath }: { filePath: string }) => ({
      filePath,
      text: "<mxfile/>"
    }));

    window.__MERMAID_TOOL_DESKTOP_API__ = {
      createWorkspaceEntry,
      openWorkspace,
      readTextFile
    };

    const workspaceStore = useWorkspaceStore();
    const documentStore = useDocumentStore();

    seedWorkspaceState(workspaceStore, {
      rootChildren: [],
      selectedPath: "/ws"
    });

    const result = await workspaceStore.createWorkspaceFile({
      parentPath: "/ws",
      fileType: "drawio",
      draftName: "system-map.drawio"
    });

    expect(createWorkspaceEntry).toHaveBeenCalledWith({
      parentPath: "/ws",
      kind: "file",
      name: "system-map",
      fileType: "drawio"
    });
    expect(result?.path).toBe("/ws/system-map.drawio");
    expect(workspaceStore.state.pendingCreate).toBeNull();
    expect(workspaceStore.state.selectedPath).toBe("/ws/system-map.drawio");
    expect(documentStore.snapshot.path).toBe("/ws/system-map.drawio");
  });

  it("creates a default-named file immediately when no draft name is provided", async () => {
    const createWorkspaceEntry = vi.fn(async ({ name }: { name?: string }) => ({
      kind: "file",
      path: `/ws/${name || "untitled"}.mindmap`,
      fileType: "mindmap"
    }));
    const openWorkspace = vi.fn(async () => ({
      rootPath: "/ws",
      root: createDirectory("/ws", "ws"),
      children: [createFile("/ws/untitled.mindmap", "untitled.mindmap", "mindmap")],
      suggestedFilePath: null
    }));
    const readTextFile = vi.fn(async ({ filePath }: { filePath: string }) => ({
      filePath,
      text: "# untitled"
    }));

    window.__MERMAID_TOOL_DESKTOP_API__ = {
      createWorkspaceEntry,
      openWorkspace,
      readTextFile
    };

    const workspaceStore = useWorkspaceStore();
    const documentStore = useDocumentStore();

    seedWorkspaceState(workspaceStore, {
      rootChildren: [],
      selectedPath: "/ws"
    });

    const result = await workspaceStore.createWorkspaceFile({
      parentPath: "/ws",
      fileType: "mindmap"
    });

    expect(createWorkspaceEntry).toHaveBeenCalledWith({
      parentPath: "/ws",
      kind: "file",
      fileType: "mindmap"
    });
    expect(result?.path).toBe("/ws/untitled.mindmap");
    expect(workspaceStore.state.pendingCreate).toBeNull();
    expect(workspaceStore.state.selectedPath).toBe("/ws/untitled.mindmap");
    expect(documentStore.snapshot.path).toBe("/ws/untitled.mindmap");
  });

  it("inserts pending files at the top when sorting by created time", () => {
    const workspaceStore = useWorkspaceStore();

    seedWorkspaceState(workspaceStore, {
      rootChildren: [
        {
          ...createFile("/ws/older.mmd", "older.mmd", "mermaid"),
          createdAt: 10,
          updatedAt: 10
        },
        {
          ...createFile("/ws/newer.mmd", "newer.mmd", "mermaid"),
          createdAt: 20,
          updatedAt: 20
        }
      ],
      selectedPath: "/ws/newer.mmd"
    });

    workspaceStore.state.sortMode = "created";
    workspaceStore.state.pendingCreate = {
      parentPath: "/ws",
      kind: "file",
      fileType: "drawio",
      draftName: "untitled",
      tempPath: "__pending__:/ws:1",
      createdAt: 30,
      updatedAt: 30
    };

    expect(workspaceStore.childrenOf("/ws").map((node) => node.path)).toEqual([
      "__pending__:/ws:1",
      "/ws/newer.mmd",
      "/ws/older.mmd"
    ]);
  });

  it("inserts pending files at the top when sorting by updated time", () => {
    const workspaceStore = useWorkspaceStore();

    seedWorkspaceState(workspaceStore, {
      rootChildren: [
        {
          ...createFile("/ws/older.mmd", "older.mmd", "mermaid"),
          createdAt: 10,
          updatedAt: 10
        },
        {
          ...createFile("/ws/newer.mmd", "newer.mmd", "mermaid"),
          createdAt: 20,
          updatedAt: 20
        }
      ],
      selectedPath: "/ws/newer.mmd"
    });

    workspaceStore.state.sortMode = "updated";
    workspaceStore.state.pendingCreate = {
      parentPath: "/ws",
      kind: "file",
      fileType: "mindmap",
      draftName: "untitled",
      tempPath: "__pending__:/ws:2",
      createdAt: 15,
      updatedAt: 30
    };

    expect(workspaceStore.childrenOf("/ws").map((node) => node.path)).toEqual([
      "__pending__:/ws:2",
      "/ws/newer.mmd",
      "/ws/older.mmd"
    ]);
  });

  it("preserves the file suffix on rename and remaps the opened document path", async () => {
    const renameWorkspaceEntry = vi.fn(async ({ nextName }: { nextName: string }) => ({
      path: `/ws/${nextName}.drawio`
    }));
    const openWorkspace = vi.fn(async () => ({
      rootPath: "/ws",
      root: createDirectory("/ws", "ws"),
      children: [createFile("/ws/renamed.drawio", "renamed.drawio", "drawio")],
      suggestedFilePath: null
    }));
    const readTextFile = vi.fn(async ({ filePath }: { filePath: string }) => ({
      filePath,
      text: "<mxfile/>"
    }));

    window.__MERMAID_TOOL_DESKTOP_API__ = {
      renameWorkspaceEntry,
      openWorkspace,
      readTextFile
    };

    const workspaceStore = useWorkspaceStore();
    const documentStore = useDocumentStore();

    seedWorkspaceState(workspaceStore, {
      rootChildren: [createFile("/ws/draft.drawio", "draft.drawio", "drawio")],
      selectedPath: "/ws/draft.drawio",
      openTabs: ["/ws/draft.drawio"]
    });

    documentStore.updateOpenedPath("/ws/draft.drawio", "draft.drawio");
    documentStore.snapshot.source = "<mxfile/>";

    workspaceStore.beginRenameEntry("/ws/draft.drawio");
    expect(workspaceStore.state.renameDraft).toBe("draft");

    workspaceStore.updateRenameDraft("renamed");
    await workspaceStore.commitRename();

    expect(renameWorkspaceEntry).toHaveBeenCalledWith({
      path: "/ws/draft.drawio",
      nextName: "renamed"
    });
    expect(documentStore.snapshot.path).toBe("/ws/renamed.drawio");
    expect(workspaceStore.state.openTabs).toEqual(["/ws/renamed.drawio"]);
    expect(workspaceStore.state.selectedPath).toBe("/ws/renamed.drawio");
  });

  it("remaps the opened document after moving a file into another folder", async () => {
    const moveWorkspaceEntry = vi.fn(async () => ({
      path: "/ws/folder/diagram.drawio"
    }));
    const openWorkspace = vi.fn(async () => ({
      rootPath: "/ws",
      root: createDirectory("/ws", "ws"),
      children: [createDirectory("/ws/folder", "folder")],
      suggestedFilePath: null
    }));
    const readWorkspaceChildren = vi.fn(async () => ({
      directoryPath: "/ws/folder",
      children: [createFile("/ws/folder/diagram.drawio", "diagram.drawio", "drawio")]
    }));
    const readTextFile = vi.fn(async ({ filePath }: { filePath: string }) => ({
      filePath,
      text: "<mxfile/>"
    }));

    window.__MERMAID_TOOL_DESKTOP_API__ = {
      moveWorkspaceEntry,
      openWorkspace,
      readWorkspaceChildren,
      readTextFile
    };

    const workspaceStore = useWorkspaceStore();
    const documentStore = useDocumentStore();

    seedWorkspaceState(workspaceStore, {
      rootChildren: [
        createFile("/ws/diagram.drawio", "diagram.drawio", "drawio"),
        createDirectory("/ws/folder", "folder")
      ],
      selectedPath: "/ws/diagram.drawio",
      extraNodes: [],
      openTabs: ["/ws/diagram.drawio"]
    });

    documentStore.updateOpenedPath("/ws/diagram.drawio", "diagram.drawio");
    documentStore.snapshot.source = "<mxfile/>";

    await workspaceStore.moveEntry("/ws/diagram.drawio", "/ws/folder");

    expect(moveWorkspaceEntry).toHaveBeenCalledWith({
      path: "/ws/diagram.drawio",
      targetParentPath: "/ws/folder",
      rootPath: "/ws"
    });
    expect(documentStore.snapshot.path).toBe("/ws/folder/diagram.drawio");
    expect(workspaceStore.state.openTabs).toEqual(["/ws/folder/diagram.drawio"]);
    expect(workspaceStore.state.selectedPath).toBe("/ws/folder/diagram.drawio");
  });

  it("commits a drag target into a folder move", async () => {
    const moveWorkspaceEntry = vi.fn(async () => ({
      path: "/ws/folder/diagram.drawio"
    }));
    const openWorkspace = vi.fn(async () => ({
      rootPath: "/ws",
      root: createDirectory("/ws", "ws"),
      children: [createDirectory("/ws/folder", "folder")],
      suggestedFilePath: null
    }));
    const readWorkspaceChildren = vi.fn(async () => ({
      directoryPath: "/ws/folder",
      children: [createFile("/ws/folder/diagram.drawio", "diagram.drawio", "drawio")]
    }));
    const readTextFile = vi.fn(async ({ filePath }: { filePath: string }) => ({
      filePath,
      text: "<mxfile/>"
    }));

    window.__MERMAID_TOOL_DESKTOP_API__ = {
      moveWorkspaceEntry,
      openWorkspace,
      readWorkspaceChildren,
      readTextFile
    };

    const workspaceStore = useWorkspaceStore();
    const documentStore = useDocumentStore();

    seedWorkspaceState(workspaceStore, {
      rootChildren: [
        createFile("/ws/diagram.drawio", "diagram.drawio", "drawio"),
        createDirectory("/ws/folder", "folder")
      ],
      selectedPath: "/ws/diagram.drawio",
      openTabs: ["/ws/diagram.drawio"]
    });

    documentStore.updateOpenedPath("/ws/diagram.drawio", "diagram.drawio");
    documentStore.snapshot.source = "<mxfile/>";

    workspaceStore.beginDrag("/ws/diagram.drawio");
    workspaceStore.setDropTarget({
      mode: "inside",
      path: "/ws/folder",
      anchorPath: "/ws/folder"
    });

    await workspaceStore.commitDropTarget({
      mode: "inside",
      path: "/ws/folder",
      anchorPath: "/ws/folder"
    });

    expect(moveWorkspaceEntry).toHaveBeenCalledWith({
      path: "/ws/diagram.drawio",
      targetParentPath: "/ws/folder",
      rootPath: "/ws"
    });
    expect(documentStore.snapshot.path).toBe("/ws/folder/diagram.drawio");
    expect(workspaceStore.state.openTabs).toEqual(["/ws/folder/diagram.drawio"]);
    expect(workspaceStore.state.selectedPath).toBe("/ws/folder/diagram.drawio");
    expect(workspaceStore.state.dragState).toBeNull();
  });

  it("keeps multiple open files in tabs and falls back to the previous tab when closing the active file", async () => {
    const readTextFile = vi.fn(async ({ filePath }: { filePath: string }) => ({
      filePath,
      text: filePath.endsWith("reference.mmd")
        ? "flowchart TD\n  Ref[Reference] --> T[Target]"
        : "flowchart TD\n  A[Start] --> B[End]"
    }));

    window.__MERMAID_TOOL_DESKTOP_API__ = {
      readTextFile
    };

    const workspaceStore = useWorkspaceStore();
    const documentStore = useDocumentStore();

    seedWorkspaceState(workspaceStore, {
      rootChildren: [
        createFile("/ws/diagram.mmd", "diagram.mmd", "mermaid"),
        createFile("/ws/reference.mmd", "reference.mmd", "mermaid")
      ],
      selectedPath: "/ws/diagram.mmd",
      openTabs: ["/ws/diagram.mmd"]
    });

    documentStore.updateOpenedPath("/ws/diagram.mmd", "diagram.mmd");
    documentStore.snapshot.kind = "mermaid-file";
    documentStore.snapshot.source = "flowchart TD\n  A[Start] --> B[End]";

    await workspaceStore.selectPath("/ws/reference.mmd");

    expect(workspaceStore.state.openTabs).toEqual([
      "/ws/diagram.mmd",
      "/ws/reference.mmd"
    ]);
    expect(documentStore.snapshot.path).toBe("/ws/reference.mmd");

    await workspaceStore.closeTab("/ws/reference.mmd");

    expect(workspaceStore.state.openTabs).toEqual(["/ws/diagram.mmd"]);
    expect(documentStore.snapshot.path).toBe("/ws/diagram.mmd");
    expect(workspaceStore.state.selectedPath).toBe("/ws/diagram.mmd");
  });

  it("resets to the empty document state after closing the last open tab", async () => {
    const readTextFile = vi.fn(async ({ filePath }: { filePath: string }) => ({
      filePath,
      text: "flowchart TD\n  A[Start] --> B[End]"
    }));

    window.__MERMAID_TOOL_DESKTOP_API__ = {
      readTextFile
    };

    const workspaceStore = useWorkspaceStore();
    const documentStore = useDocumentStore();

    seedWorkspaceState(workspaceStore, {
      rootChildren: [createFile("/ws/diagram.mmd", "diagram.mmd", "mermaid")],
      selectedPath: "/ws/diagram.mmd",
      openTabs: ["/ws/diagram.mmd"]
    });

    documentStore.updateOpenedPath("/ws/diagram.mmd", "diagram.mmd");
    documentStore.snapshot.kind = "mermaid-file";
    documentStore.snapshot.source = "flowchart TD\n  A[Start] --> B[End]";

    await workspaceStore.closeTab("/ws/diagram.mmd");

    expect(workspaceStore.state.openTabs).toEqual([]);
    expect(workspaceStore.state.selectedPath).toBeNull();
    expect(documentStore.snapshot.kind).toBe("empty");
    expect(documentStore.snapshot.path).toBeNull();
    expect(documentStore.snapshot.source).toBe("");
  });

  it("allows switching files when a completed Mermaid result has not been reopened", async () => {
    const readTextFile = vi.fn(async ({ filePath }: { filePath: string }) => ({
      filePath,
      text: "flowchart TD\n  X --> Y"
    }));

    window.__MERMAID_TOOL_DESKTOP_API__ = {
      readTextFile
    };

    const workspaceStore = useWorkspaceStore();
    const documentStore = useDocumentStore();
    const aiStore = useAiStore();

    seedWorkspaceState(workspaceStore, {
      rootChildren: [
        createFile("/ws/current.mmd", "current.mmd", "mermaid"),
        createFile("/ws/next.mmd", "next.mmd", "mermaid")
      ],
      selectedPath: "/ws/current.mmd"
    });

    documentStore.updateOpenedPath("/ws/current.mmd", "current.mmd");
    documentStore.snapshot.kind = "mermaid-file";
    documentStore.snapshot.source = "flowchart TD\n  A --> B";
    await nextTick();
    aiStore.mermaidSession = {
      ...aiStore.mermaidSession,
      open: true,
      mode: "modify",
      documentPath: "/ws/current.mmd",
      documentName: "current.mmd",
      draft: "flowchart TD\n  A --> C",
      prompt: "Update the draft",
      hasProposal: true,
      hasUnacceptedChanges: true,
      panelCollapsed: true,
      generating: false,
      valid: true,
      repaired: false,
      sourceCode: "flowchart TD\n  A --> B",
      compareShowingOriginal: false,
      streamBuffer: "",
      thinkingText: "",
      hasStreamedContent: true,
      error: "",
      statusKey: "ai.status.valid",
      statusMessageKey: "ai.status.validMessage",
      requiresResolution: false,
      lastValidationError: "",
      lastGeneratedDraft: "flowchart TD\n  A --> C",
      model: "mock-model",
      requestToken: 1
    };

    await workspaceStore.selectPath("/ws/next.mmd");

    expect(readTextFile).toHaveBeenCalledWith({ filePath: "/ws/next.mmd" });
    expect(workspaceStore.state.selectedPath).toBe("/ws/next.mmd");
    expect(documentStore.snapshot.path).toBe("/ws/next.mmd");
  });

  it("blocks switching files and closing the active tab after a completed Mermaid result has been reopened", async () => {
    const readTextFile = vi.fn(async ({ filePath }: { filePath: string }) => ({
      filePath,
      text: "flowchart TD\n  X --> Y"
    }));

    window.__MERMAID_TOOL_DESKTOP_API__ = {
      readTextFile
    };

    const workspaceStore = useWorkspaceStore();
    const appStore = useAppStore();
    const documentStore = useDocumentStore();
    const aiStore = useAiStore();

    seedWorkspaceState(workspaceStore, {
      rootChildren: [
        createFile("/ws/current.mmd", "current.mmd", "mermaid"),
        createFile("/ws/next.mmd", "next.mmd", "mermaid")
      ],
      selectedPath: "/ws/current.mmd",
      openTabs: ["/ws/current.mmd", "/ws/next.mmd"]
    });

    documentStore.updateOpenedPath("/ws/current.mmd", "current.mmd");
    documentStore.snapshot.kind = "mermaid-file";
    documentStore.snapshot.source = "flowchart TD\n  A --> B";
    await nextTick();
    aiStore.mermaidSession = {
      ...aiStore.mermaidSession,
      open: true,
      mode: "modify",
      documentPath: "/ws/current.mmd",
      documentName: "current.mmd",
      draft: "flowchart TD\n  A --> C",
      prompt: "Update the draft",
      hasProposal: true,
      hasUnacceptedChanges: true,
      panelCollapsed: true,
      generating: false,
      valid: true,
      repaired: false,
      sourceCode: "flowchart TD\n  A --> B",
      compareShowingOriginal: false,
      streamBuffer: "",
      thinkingText: "",
      hasStreamedContent: true,
      error: "",
      statusKey: "ai.status.valid",
      statusMessageKey: "ai.status.validMessage",
      requiresResolution: false,
      lastValidationError: "",
      lastGeneratedDraft: "flowchart TD\n  A --> C",
      model: "mock-model",
      requestToken: 2
    };
    await aiStore.openActiveContextualAi();
    expect(aiStore.mermaidSession.requiresResolution).toBe(true);

    await workspaceStore.selectPath("/ws/next.mmd");
    await workspaceStore.closeTab("/ws/current.mmd");

    expect(readTextFile).not.toHaveBeenCalled();
    expect(workspaceStore.state.selectedPath).toBe("/ws/current.mmd");
    expect(workspaceStore.state.openTabs).toEqual(["/ws/current.mmd", "/ws/next.mmd"]);
    expect(documentStore.snapshot.path).toBe("/ws/current.mmd");
    expect(appStore.status.message).toBe(t("ai.navigation.locked"));
  });

  it("auto-collapses an expanded running Mermaid session before switching files", async () => {
    const readTextFile = vi.fn(async ({ filePath }: { filePath: string }) => ({
      filePath,
      text: "flowchart TD\n  X --> Y"
    }));

    window.__MERMAID_TOOL_DESKTOP_API__ = {
      readTextFile
    };

    const workspaceStore = useWorkspaceStore();
    const documentStore = useDocumentStore();
    const aiStore = useAiStore();

    seedWorkspaceState(workspaceStore, {
      rootChildren: [
        createFile("/ws/current.mmd", "current.mmd", "mermaid"),
        createFile("/ws/next.mmd", "next.mmd", "mermaid")
      ],
      selectedPath: "/ws/current.mmd"
    });

    documentStore.updateOpenedPath("/ws/current.mmd", "current.mmd");
    documentStore.snapshot.kind = "mermaid-file";
    documentStore.snapshot.source = "flowchart TD\n  A --> B";
    await nextTick();
    aiStore.mermaidSession = {
      ...aiStore.mermaidSession,
      open: true,
      mode: "modify",
      documentPath: "/ws/current.mmd",
      documentName: "current.mmd",
      draft: "flowchart TD\n  A --> B",
      prompt: "Update the draft",
      hasProposal: false,
      hasUnacceptedChanges: false,
      panelCollapsed: false,
      generating: true,
      valid: false,
      repaired: false,
      sourceCode: "flowchart TD\n  A --> B",
      compareShowingOriginal: false,
      streamBuffer: "",
      thinkingText: "",
      hasStreamedContent: false,
      error: "",
      statusKey: "ai.status.generating",
      statusMessageKey: "ai.status.generatingMessage",
      requiresResolution: false,
      lastValidationError: "",
      lastGeneratedDraft: "",
      model: "mock-model",
      requestToken: 3
    };

    await workspaceStore.selectPath("/ws/next.mmd");

    expect(readTextFile).toHaveBeenCalledWith({ filePath: "/ws/next.mmd" });
    expect(workspaceStore.state.selectedPath).toBe("/ws/next.mmd");
    expect(documentStore.snapshot.path).toBe("/ws/next.mmd");

    documentStore.updateOpenedPath("/ws/current.mmd", "current.mmd");
    documentStore.snapshot.kind = "mermaid-file";
    documentStore.snapshot.source = "flowchart TD\n  A --> B";
    await nextTick();

    expect(aiStore.mermaidSession.open).toBe(true);
    expect(aiStore.mermaidSession.panelCollapsed).toBe(true);
    expect(aiStore.mermaidSession.generating).toBe(true);
  });
});
