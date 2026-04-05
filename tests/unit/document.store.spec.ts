import { createPinia, setActivePinia } from "pinia";

vi.mock("@/services/mermaidRenderer", () => ({
  renderMermaidSvg: vi.fn(async () => ({
    svg: "<svg viewBox=\"0 0 100 100\"></svg>",
    previewBackground: "#fbfbfa"
  })),
  extractSvgDimensions: vi.fn(() => ({
    width: 100,
    height: 100
  }))
}));

import { useDocumentStore } from "@/stores/document";
import { useWindowSessionStore } from "@/stores/windowSession";
import { storageKeys } from "@/services/storage";

describe("document store save timing", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    window.__MERMAID_TOOL_DESKTOP_API__ = {};
  });

  it("keeps Mermaid autosave enabled", async () => {
    const writeTextFile = vi.fn(async () => {});
    window.__MERMAID_TOOL_DESKTOP_API__ = { writeTextFile };

    const documentStore = useDocumentStore();
    Object.assign(documentStore.snapshot, {
      kind: "mermaid-file",
      path: "/ws/diagram.mmd",
      source: "graph TD\n  A-->B\n",
      dirty: false
    });

    documentStore.updateSource("graph TD\n  A-->C\n");
    expect(writeTextFile).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(650);

    expect(writeTextFile).toHaveBeenCalledWith({
      filePath: "/ws/diagram.mmd",
      text: "graph TD\n  A-->C\n"
    });
    expect(documentStore.snapshot.dirty).toBe(false);
  });

  it("stages Draw.io changes until an explicit save flushes them to disk", async () => {
    const writeTextFile = vi.fn(async () => {});
    window.__MERMAID_TOOL_DESKTOP_API__ = { writeTextFile };

    const documentStore = useDocumentStore();
    Object.assign(documentStore.snapshot, {
      kind: "drawio-file",
      path: "/ws/board.drawio",
      source: "<mxfile><diagram id=\"1\"/></mxfile>",
      dirty: false
    });

    documentStore.stageExternalSource("<mxfile><diagram id=\"2\"/></mxfile>");
    await vi.advanceTimersByTimeAsync(1000);

    expect(writeTextFile).not.toHaveBeenCalled();
    expect(documentStore.snapshot.dirty).toBe(true);

    await documentStore.saveDocument();

    expect(writeTextFile).toHaveBeenCalledWith({
      filePath: "/ws/board.drawio",
      text: "<mxfile><diagram id=\"2\"/></mxfile>"
    });
    expect(documentStore.snapshot.dirty).toBe(false);
  });

  it("lets Mindmap edits opt out of autosave and save only on flush", async () => {
    const writeTextFile = vi.fn(async () => {});
    window.__MERMAID_TOOL_DESKTOP_API__ = { writeTextFile };

    const documentStore = useDocumentStore();
    Object.assign(documentStore.snapshot, {
      kind: "mindmap-file",
      path: "/ws/map.mindmap",
      source: "{\n  \"root\": {\n    \"text\": \"Root\"\n  }\n}\n",
      dirty: false
    });

    documentStore.updateSource("{\n  \"root\": {\n    \"text\": \"Updated Root\"\n  }\n}\n", {
      autoSave: false
    });
    await vi.advanceTimersByTimeAsync(1000);

    expect(writeTextFile).not.toHaveBeenCalled();
    expect(documentStore.snapshot.dirty).toBe(true);

    await documentStore.saveDocument();

    expect(writeTextFile).toHaveBeenCalledWith({
      filePath: "/ws/map.mindmap",
      text: "{\n  \"root\": {\n    \"text\": \"Updated Root\"\n  }\n}\n"
    });
    expect(documentStore.snapshot.dirty).toBe(false);
  });

  it("does not persist workspace restore state when a file is opened temporarily", async () => {
    const readTextFile = vi.fn(async ({ filePath }: { filePath: string }) => ({
      filePath,
      text: "flowchart TD\n  A-->B\n"
    }));
    window.__MERMAID_TOOL_DESKTOP_API__ = { readTextFile };

    const windowSessionStore = useWindowSessionStore();
    const documentStore = useDocumentStore();

    windowSessionStore.setSessionMode("temporary-file");
    await documentStore.openDocument("/tmp/incoming.mmd");

    expect(documentStore.snapshot.path).toBe("/tmp/incoming.mmd");
    expect(window.localStorage.getItem(storageKeys.workspaceFile)).toBeNull();
  });
});
