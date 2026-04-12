import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { nextTick } from "vue";

const {
  mockArchiveAiConversation,
  mockAttachAiMessageInputSources,
  mockAppendAiDebugEvent,
  mockAppendAiMessage,
  mockCancelAiRun,
  mockCreateAiConversation,
  mockDeleteAiAttachment,
  mockFinalizeAiArtifact,
  mockGetAiConversation,
  mockListAiConversations,
  mockLoadAiShapeLibraryPacks,
  mockLoadAiActiveConversationMap,
  mockPrepareAiBinarySources,
  mockReleaseAiInputSources,
  mockRenderMermaidSvg,
  mockResolveCapabilityExecutionPlan,
  mockRenameAiConversation,
  mockRestoreAiVersion,
  mockSaveAiActiveConversationMap,
  mockSaveWorkspaceFile,
  mockSetAiConversationActive,
  mockStartAiRun,
  mockValidateDrawioSemantics,
  mockWriteTextFile
} = vi.hoisted(() => {
  const summary = {
    id: "conversation-1",
    title: "mermaid chat",
    tool: "mermaid" as const,
    documentKind: "mermaid-file",
    filePath: "/ws/runtime.mmd",
    active: true,
    archived: false,
    createdAt: 1,
    updatedAt: 1,
    lastMessageAt: null
  };
  const detail = {
    conversation: summary,
    messages: [],
    runs: [],
    versions: []
  };

  return {
    mockArchiveAiConversation: vi.fn(async () => summary),
    mockAttachAiMessageInputSources: vi.fn(async () => ({
      id: "message-1",
      conversationId: "conversation-1",
      role: "user" as const,
      text: "",
      reasoning: "",
      error: "",
      attachments: [],
      createdAt: 1
    })),
    mockAppendAiDebugEvent: vi.fn(async () => true),
    mockAppendAiMessage: vi.fn(async () => ({
      id: "message-1",
      conversationId: "conversation-1",
      role: "user" as const,
      text: "",
      reasoning: "",
      error: "",
      attachments: [],
      createdAt: 1
    })),
    mockCancelAiRun: vi.fn(async () => true),
    mockCreateAiConversation: vi.fn(async () => summary),
    mockDeleteAiAttachment: vi.fn(async () => true),
    mockFinalizeAiArtifact: vi.fn(async () => ({
      id: "version-finalized",
      conversationId: "conversation-1",
      runId: "run-1",
      tool: "mermaid" as const,
      content: "flowchart TD\n  A --> B",
      canonicalContent: "flowchart TD\n  A --> B",
      valid: true,
      validationError: "",
      applied: false,
      createdAt: 1
    })),
    mockGetAiConversation: vi.fn(async () => detail),
    mockListAiConversations: vi.fn(async () => [summary]),
    mockLoadAiShapeLibraryPacks: vi.fn(async () => []),
    mockLoadAiActiveConversationMap: vi.fn(() => ({})),
    mockPrepareAiBinarySources: vi.fn(async () => ({
      sources: [],
      errors: []
    })),
    mockReleaseAiInputSources: vi.fn(async () => true),
    mockRenderMermaidSvg: vi.fn(async () => "<svg/>"),
    mockResolveCapabilityExecutionPlan: vi.fn(async () => null),
    mockRenameAiConversation: vi.fn(async () => summary),
    mockRestoreAiVersion: vi.fn(async ({ versionId }: { versionId: string }) => ({
      version: {
        id: versionId,
        conversationId: "conversation-1",
        runId: "run-restored",
        tool: "mermaid" as const,
        content: "flowchart TD\n  A --> Restored",
        canonicalContent: "flowchart TD\n  A --> Restored",
        valid: true,
        validationError: "",
        applied: false,
        createdAt: 2
      }
    })),
    mockSaveAiActiveConversationMap: vi.fn(),
    mockSaveWorkspaceFile: vi.fn(),
    mockSetAiConversationActive: vi.fn(async () => summary),
    mockStartAiRun: vi.fn(),
    mockValidateDrawioSemantics: vi.fn(async () => ({
      valid: true,
      issues: [],
      repairMessage: "",
      selectedLibraries: []
    })),
    mockWriteTextFile: vi.fn(async () => ({ path: "/ws/runtime.mmd" }))
  };
});

vi.mock("@/services/aiConversationService", () => ({
  archiveAiConversation: mockArchiveAiConversation,
  attachAiMessageInputSources: mockAttachAiMessageInputSources,
  appendAiMessage: mockAppendAiMessage,
  cancelAiRun: mockCancelAiRun,
  createAiConversation: mockCreateAiConversation,
  deleteAiAttachment: mockDeleteAiAttachment,
  finalizeAiArtifact: mockFinalizeAiArtifact,
  getAiConversation: mockGetAiConversation,
  listAiConversations: mockListAiConversations,
  renameAiConversation: mockRenameAiConversation,
  restoreAiVersion: mockRestoreAiVersion,
  setAiConversationActive: mockSetAiConversationActive,
  startAiRun: mockStartAiRun
}));

vi.mock("@/services/storage", async () => {
  const actual = await vi.importActual<typeof import("@/services/storage")>("@/services/storage");
  return {
    ...actual,
    loadAiActiveConversationMap: mockLoadAiActiveConversationMap,
    saveAiActiveConversationMap: mockSaveAiActiveConversationMap,
    saveWorkspaceFile: mockSaveWorkspaceFile
  };
});

vi.mock("@/services/aiCapabilityService", () => ({
  loadAiShapeLibraryPacks: mockLoadAiShapeLibraryPacks,
  resolveCapabilityExecutionPlan: mockResolveCapabilityExecutionPlan,
  validateDrawioSemantics: mockValidateDrawioSemantics
}));

vi.mock("@/services/aiService", () => ({
  appendAiDebugEvent: mockAppendAiDebugEvent,
  prepareAiBinarySources: mockPrepareAiBinarySources,
  releaseAiInputSources: mockReleaseAiInputSources
}));

vi.mock("@/services/desktopApi", async () => {
  const actual = await vi.importActual<typeof import("@/services/desktopApi")>("@/services/desktopApi");
  return {
    ...actual,
    listenToDesktopEvent: vi.fn(async () => () => {})
  };
});

vi.mock("@/services/mermaidRenderer", () => ({
  renderMermaidSvg: mockRenderMermaidSvg
}));

vi.mock("@/drawio/drawio-host.js", () => ({
  exportDrawioXmlPreviewDataUrl: vi.fn(async () => "data:image/png;base64,AAAA")
}));

import { useAiConversationStore } from "@/stores/aiConversation";
import { useAiRuntimeStore } from "@/stores/aiRuntime";
import { useDocumentStore } from "@/stores/document";

describe("aiRuntime restore undo contracts", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    window.__MERMAID_TOOL_DESKTOP_API__ = {
      writeTextFile: mockWriteTextFile
    };
    mockRestoreAiVersion.mockClear();
    mockWriteTextFile.mockClear();
    mockRenderMermaidSvg.mockClear();
  });

  it("creates an undo snapshot when restoring a version and can undo it for the current file", async () => {
    const documentStore = useDocumentStore();
    const conversationStore = useAiConversationStore();
    const runtimeStore = useAiRuntimeStore();

    Object.assign(documentStore.snapshot, {
      kind: "mermaid-file",
      path: "/ws/runtime.mmd",
      name: "runtime.mmd",
      source: "flowchart TD\n  A --> B",
      dirty: false,
      lastSavedAt: 1
    });
    await nextTick();
    await conversationStore.ensureActiveFileConversations(true);

    const version = await runtimeStore.restoreVersion("version-restore-1");

    expect(version?.id).toBe("version-restore-1");
    expect(documentStore.snapshot.source).toBe("flowchart TD\n  A --> Restored");
    expect(runtimeStore.activeRestoreUndo?.content).toBe("flowchart TD\n  A --> B");
    expect(runtimeStore.activeRestoreUndo?.restoredContent).toBe("flowchart TD\n  A --> Restored");

    await expect(runtimeStore.undoLastRestoreForCurrentFile()).resolves.toBe(true);

    expect(documentStore.snapshot.source).toBe("flowchart TD\n  A --> B");
    expect(runtimeStore.activeRestoreUndo).toBeNull();
  });

  it("invalidates the restore undo snapshot after manual edits and file switches", async () => {
    const documentStore = useDocumentStore();
    const conversationStore = useAiConversationStore();
    const runtimeStore = useAiRuntimeStore();

    Object.assign(documentStore.snapshot, {
      kind: "mermaid-file",
      path: "/ws/runtime.mmd",
      name: "runtime.mmd",
      source: "flowchart TD\n  A --> B",
      dirty: false,
      lastSavedAt: 1
    });
    await nextTick();
    await conversationStore.ensureActiveFileConversations(true);

    await runtimeStore.restoreVersion("version-restore-2");
    expect(runtimeStore.activeRestoreUndo).not.toBeNull();

    documentStore.updateSource("flowchart TD\n  A --> Manual");
    await nextTick();

    expect(runtimeStore.activeRestoreUndo).toBeNull();

    await runtimeStore.restoreVersion("version-restore-3");
    expect(runtimeStore.activeRestoreUndo).not.toBeNull();

    documentStore.updateOpenedPath("/ws/other.mmd", "other.mmd");
    documentStore.snapshot.kind = "mermaid-file";
    await nextTick();

    expect(runtimeStore.activeRestoreUndo).toBeNull();
  });
});
