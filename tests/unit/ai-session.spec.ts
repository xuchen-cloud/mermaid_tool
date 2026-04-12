import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { nextTick } from "vue";

const { mockReleaseAiInputSources } = vi.hoisted(() => ({
  mockReleaseAiInputSources: vi.fn(async () => true)
}));

vi.mock("@/services/aiService", () => ({
  releaseAiInputSources: mockReleaseAiInputSources
}));

import {
  createDefaultDrawioSession,
  createDefaultMermaidSession,
  TEMP_MERMAID_SESSION_KEY
} from "@/stores/aiShared";
import { useAiSessionStore } from "@/stores/aiSession";
import { useDocumentStore } from "@/stores/document";

async function flushSessionTasks(count = 8) {
  for (let index = 0; index < count; index += 1) {
    await Promise.resolve();
  }
}

describe("aiSession copilot transitions", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    mockReleaseAiInputSources.mockClear();
  });

  it("preserves a pending mermaid success proposal when a copilot run starts", () => {
    const sessionStore = useAiSessionStore();
    const scopeKey = "mermaid-file:/ws/flow.mmd";

    sessionStore.mermaidBoundKey = scopeKey;
    sessionStore.replaceMermaidSessionForKey(scopeKey, {
      ...createDefaultMermaidSession(),
      draft: "flowchart TD\n  A[Pending] --> B[Candidate]",
      hasProposal: true,
      valid: true,
      hasStreamedContent: true,
      requestToken: 7
    });

    sessionStore.syncCopilotRunStart({
      scopeKey,
      tool: "mermaid",
      conversationId: "conversation-1",
      runId: "run-1",
      stage: "generate",
      pendingArtifact: {
        conversationId: "conversation-0",
        kind: "success",
        content: "flowchart TD\n  A[Pending] --> B[Candidate]",
        validationError: "",
        sourceRunId: "run-0",
        sourceVersionId: "version-0",
        baseSource: "document",
        projectedInFloating: false,
        supersededByRunId: ""
      }
    });

    expect(sessionStore.mermaidSession.generating).toBe(true);
    expect(sessionStore.mermaidSession.conversationId).toBe("conversation-1");
    expect(sessionStore.mermaidSession.runId).toBe("run-1");
    expect(sessionStore.mermaidSession.draft).toContain("Pending");
    expect(sessionStore.mermaidSession.hasProposal).toBe(true);
    expect(sessionStore.mermaidSession.valid).toBe(true);
    expect(sessionStore.mermaidSession.statusKey).toBe("ai.status.generating");
    expect(sessionStore.mermaidSession.requestToken).toBe(7);
  });

  it("reopens a successful mermaid session in adjust-pending mode when a copilot rerun fails", () => {
    const sessionStore = useAiSessionStore();
    const scopeKey = "mermaid-file:/ws/flow.mmd";

    sessionStore.mermaidBoundKey = scopeKey;
    sessionStore.replaceMermaidSessionForKey(scopeKey, {
      ...createDefaultMermaidSession(),
      generating: true,
      draft: "flowchart TD\n  A[Pending] --> B[Candidate]",
      hasProposal: true,
      valid: true,
      panelCollapsed: false,
      compareShowingOriginal: true
    });

    sessionStore.syncCopilotRunFailure({
      scopeKey,
      tool: "mermaid",
      error: "Repair attempt failed",
      preservePendingSuccess: true
    });

    expect(sessionStore.mermaidSession.generating).toBe(false);
    expect(sessionStore.mermaidSession.composerMode).toBe("adjust-pending");
    expect(sessionStore.mermaidSession.adjustmentError).toBe("Repair attempt failed");
    expect(sessionStore.mermaidSession.error).toBe("");
    expect(sessionStore.mermaidSession.statusKey).toBe("ai.status.valid");
    expect(sessionStore.mermaidSession.compareShowingOriginal).toBe(false);
    expect(sessionStore.mermaidSession.requiresResolution).toBe(true);
  });

  it("marks finalized invalid drawio output as repairable without projecting preview", () => {
    const sessionStore = useAiSessionStore();
    const scopeKey = "drawio-file:/ws/diagram.drawio";

    sessionStore.drawioBoundKey = scopeKey;
    sessionStore.replaceDrawioSessionForKey(scopeKey, {
      ...createDefaultDrawioSession(),
      panelCollapsed: false,
      generating: true
    });

    sessionStore.syncCopilotArtifactFinalizedState({
      scopeKey,
      tool: "drawio",
      conversationId: "conversation-2",
      runId: "run-2",
      content: "<mxfile><diagram /></mxfile>",
      valid: false,
      validationError: "Diagram validation failed"
    });

    expect(sessionStore.drawioSession.open).toBe(true);
    expect(sessionStore.drawioSession.generating).toBe(false);
    expect(sessionStore.drawioSession.conversationId).toBe("conversation-2");
    expect(sessionStore.drawioSession.runId).toBe("run-2");
    expect(sessionStore.drawioSession.proposal).toBe("<mxfile><diagram /></mxfile>");
    expect(sessionStore.drawioSession.previewApplied).toBe(false);
    expect(sessionStore.drawioSession.previewShowingProposal).toBe(false);
    expect(sessionStore.drawioSession.repairAvailable).toBe(true);
    expect(sessionStore.drawioSession.error).toBe("Diagram validation failed");
    expect(sessionStore.drawioSession.statusKey).toBe("drawio.ai.status.invalid");
    expect(sessionStore.drawioSession.requiresResolution).toBe(true);
  });

  it("keeps finalized copilot draw.io output actionable even when the shared floating panel is collapsed", () => {
    const sessionStore = useAiSessionStore();
    const scopeKey = "drawio-file:/ws/copilot-visible.drawio";

    sessionStore.drawioBoundKey = scopeKey;
    sessionStore.replaceDrawioSessionForKey(scopeKey, {
      ...createDefaultDrawioSession(),
      open: true,
      panelCollapsed: true,
      generating: true
    });

    sessionStore.syncCopilotArtifactFinalizedState({
      scopeKey,
      tool: "drawio",
      conversationId: "conversation-copilot-1",
      runId: "run-copilot-1",
      content: "<mxfile><diagram id=\"page-1\" name=\"Page-1\"><mxGraphModel><root><mxCell id=\"0\"/><mxCell id=\"1\" parent=\"0\"/><mxCell id=\"2\" value=\"Visible\" vertex=\"1\" parent=\"1\"><mxGeometry x=\"40\" y=\"40\" width=\"120\" height=\"60\" as=\"geometry\"/></mxCell></root></mxGraphModel></diagram></mxfile>",
      valid: true,
      validationError: "",
      shellMode: "copilot"
    });

    expect(sessionStore.drawioSession.generating).toBe(false);
    expect(sessionStore.drawioSession.previewApplied).toBe(true);
    expect(sessionStore.drawioSession.previewShowingProposal).toBe(true);
    expect(sessionStore.drawioSession.requiresResolution).toBe(true);
    expect(sessionStore.drawioSession.statusKey).toBe("drawio.ai.status.valid");
  });

  it("restores the previous file session from cache when switching back", async () => {
    const sessionStore = useAiSessionStore();
    const documentStore = useDocumentStore();

    Object.assign(documentStore.snapshot, {
      kind: "mermaid-file",
      path: "/ws/file-a.mmd",
      name: "file-a.mmd",
      source: "flowchart TD\n  A --> B"
    });
    await nextTick();

    sessionStore.mermaidSession = {
      ...sessionStore.mermaidSession,
      open: true,
      prompt: "Draft for file A",
      hasProposal: true,
      draft: "flowchart TD\n  A --> C",
      hasUnacceptedChanges: true,
      requestToken: 2
    };
    await nextTick();

    Object.assign(documentStore.snapshot, {
      kind: "mermaid-file",
      path: "/ws/file-b.mmd",
      name: "file-b.mmd",
      source: "flowchart TD\n  X --> Y"
    });
    await nextTick();

    expect(sessionStore.activeBindingSnapshot.mermaid.key).toBe("mermaid-file:/ws/file-b.mmd");
    expect(sessionStore.activeBindingSnapshot.mermaid.restoreSource).toBe("default");
    expect(sessionStore.mermaidSession.prompt).toBe("");

    Object.assign(documentStore.snapshot, {
      kind: "mermaid-file",
      path: "/ws/file-a.mmd",
      name: "file-a.mmd",
      source: "flowchart TD\n  A --> B"
    });
    await nextTick();

    expect(sessionStore.activeBindingSnapshot.mermaid.key).toBe("mermaid-file:/ws/file-a.mmd");
    expect(sessionStore.activeBindingSnapshot.mermaid.restoreSource).toBe("cache");
    expect(sessionStore.mermaidSession.prompt).toBe("Draft for file A");
    expect(sessionStore.mermaidSession.draft).toBe("flowchart TD\n  A --> C");
    expect(sessionStore.mermaidSession.open).toBe(true);
  });

  it("releases only the previous file input sources when switching bindings", async () => {
    const sessionStore = useAiSessionStore();
    const documentStore = useDocumentStore();

    Object.assign(documentStore.snapshot, {
      kind: "mermaid-file",
      path: "/ws/release-a.mmd",
      name: "release-a.mmd",
      source: "flowchart TD\n  A --> B"
    });
    await nextTick();

    sessionStore.mermaidSession = {
      ...sessionStore.mermaidSession,
      inputSources: [
        {
          id: "source-a",
          kind: "text",
          name: "A"
        }
      ]
    };
    await nextTick();

    Object.assign(documentStore.snapshot, {
      kind: "mermaid-file",
      path: "/ws/release-b.mmd",
      name: "release-b.mmd",
      source: "flowchart TD\n  X --> Y"
    });
    await nextTick();
    await flushSessionTasks();

    expect(mockReleaseAiInputSources).toHaveBeenCalledWith({
      sourceIds: ["source-a"]
    });
    expect(sessionStore.getMermaidSessionByKey("mermaid-file:/ws/release-a.mmd")).toBeFalsy();
    expect(sessionStore.mermaidSession.inputSources).toEqual([]);
  });

  it("binds empty documents to the temporary mermaid session key", async () => {
    const sessionStore = useAiSessionStore();
    const documentStore = useDocumentStore();

    Object.assign(documentStore.snapshot, {
      kind: "empty",
      path: null,
      name: "Untitled",
      source: ""
    });
    await nextTick();

    expect(sessionStore.activeBindingSnapshot.activeTool).toBe("mermaid");
    expect(sessionStore.activeBindingSnapshot.mermaid.key).toBe(TEMP_MERMAID_SESSION_KEY);
    expect(sessionStore.activeBindingSnapshot.mermaid.restoreSource).toBe("default");
  });
});
