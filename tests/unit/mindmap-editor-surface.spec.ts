import { mount, flushPromises } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";

const mindmapHostMock = vi.hoisted(() => {
  const state: { options: Record<string, any> | null } = {
    options: null
  };

  const host = {
    openDocument: vi.fn(async () => {}),
    replaceDocument: vi.fn(),
    destroy: vi.fn(),
    flush: vi.fn(),
    getInspectorSnapshot: vi.fn(() => ({
      context: {
        scope: "none",
        selectionCount: 0,
        hasSelection: false,
        hasSingleSelection: false,
        canToggleExpand: false,
        canFocusNode: false,
        hasChildren: false,
        isExpanded: false,
        titleKey: "mindmap.inspector.scope.canvas"
      },
      layout: "mindMap",
      theme: {
        backgroundColor: "#fafafa",
        lineColor: "#549688",
        lineStyle: "straight",
        root: {
          fontSize: 16,
          fontWeight: "bold",
          color: "#ffffff",
          shape: "rectangle",
          fillColor: "#549688",
          borderColor: "transparent",
          borderWidth: 0,
          borderRadius: 5
        },
        second: {
          fontSize: 16,
          fontWeight: "normal",
          color: "#565656",
          shape: "rectangle",
          fillColor: "#ffffff",
          borderColor: "#549688",
          borderWidth: 1,
          borderRadius: 5,
          marginX: 100,
          marginY: 40,
          lineColor: "#549688",
          lineWidth: 1
        },
        node: {
          fontSize: 14,
          fontWeight: "normal",
          color: "#6a6d6c",
          shape: "rectangle",
          fillColor: "transparent",
          borderColor: "transparent",
          borderWidth: 0,
          borderRadius: 5,
          marginX: 50,
          marginY: 0,
          lineColor: "#549688",
          lineWidth: 1
        }
      }
    })),
    updateThemeSection: vi.fn(() => true),
    replaceThemeConfig: vi.fn(() => true),
    updateLayout: vi.fn(() => true),
    toggleSelectionExpand: vi.fn(() => true),
    focusActiveNode: vi.fn(),
    serializeDocument: vi.fn(() => '{\n  "root": {\n    "text": "Updated Root"\n  }\n}\n'),
    getSelectionState: vi.fn(() => ({
      count: 0,
      hasSelection: false,
      hasSingleSelection: false,
      canEdit: false,
      canInsertSibling: false,
      canInsertChild: false,
      canInsertParent: false,
      canDelete: false,
      canToggleExpand: false,
      canFocusNode: false,
      hasChildren: false,
      isExpanded: false,
      isRoot: false,
      nodeText: ""
    }))
  };

  return {
    state,
    host,
    createSimpleMindMapHost: vi.fn((options: Record<string, any>) => {
      state.options = options;
      return host;
    }),
    parseMindmapDocumentText: vi.fn((text: string) => JSON.parse(text))
  };
});

vi.mock("@/mindmap/simple-mind-map-host.js", () => ({
  createSimpleMindMapHost: mindmapHostMock.createSimpleMindMapHost,
  parseMindmapDocumentText: mindmapHostMock.parseMindmapDocumentText
}));

import MindmapEditorSurface from "@/features/editor/MindmapEditorSurface.vue";
import { useAppStore } from "@/stores/app";
import { useDocumentStore } from "@/stores/document";
import { useEditorStore } from "@/stores/editor";

describe("MindmapEditorSurface", () => {
  let pinia: ReturnType<typeof createPinia>;

  beforeEach(() => {
    pinia = createPinia();
    setActivePinia(pinia);
    mindmapHostMock.state.options = null;
    mindmapHostMock.createSimpleMindMapHost.mockClear();
    mindmapHostMock.createSimpleMindMapHost.mockImplementation((options: Record<string, any>) => {
      mindmapHostMock.state.options = options;
      return mindmapHostMock.host;
    });
    mindmapHostMock.parseMindmapDocumentText.mockClear();
    mindmapHostMock.parseMindmapDocumentText.mockImplementation((text: string) => JSON.parse(text));

    for (const method of Object.values(mindmapHostMock.host)) {
      if ("mockClear" in method) {
        method.mockClear();
      }
    }

    mindmapHostMock.host.serializeDocument.mockImplementation(
      () => '{\n  "root": {\n    "text": "Updated Root"\n  }\n}\n'
    );
    mindmapHostMock.host.getInspectorSnapshot.mockImplementation(() => ({
      context: {
        scope: "none",
        selectionCount: 0,
        hasSelection: false,
        hasSingleSelection: false,
        canToggleExpand: false,
        canFocusNode: false,
        hasChildren: false,
        isExpanded: false,
        titleKey: "mindmap.inspector.scope.canvas"
      },
      layout: "mindMap",
      theme: {
        backgroundColor: "#fafafa",
        lineColor: "#549688",
        lineStyle: "straight",
        root: {
          fontSize: 16,
          fontWeight: "bold",
          color: "#ffffff",
          shape: "rectangle",
          fillColor: "#549688",
          borderColor: "transparent",
          borderWidth: 0,
          borderRadius: 5
        },
        second: {
          fontSize: 16,
          fontWeight: "normal",
          color: "#565656",
          shape: "rectangle",
          fillColor: "#ffffff",
          borderColor: "#549688",
          borderWidth: 1,
          borderRadius: 5,
          marginX: 100,
          marginY: 40,
          lineColor: "#549688",
          lineWidth: 1
        },
        node: {
          fontSize: 14,
          fontWeight: "normal",
          color: "#6a6d6c",
          shape: "rectangle",
          fillColor: "transparent",
          borderColor: "transparent",
          borderWidth: 0,
          borderRadius: 5,
          marginX: 50,
          marginY: 0,
          lineColor: "#549688",
          lineWidth: 1
        }
      }
    }));
    mindmapHostMock.host.getSelectionState.mockImplementation(() => ({
      count: 0,
      hasSelection: false,
      hasSingleSelection: false,
      canEdit: false,
      canInsertSibling: false,
      canInsertChild: false,
      canInsertParent: false,
      canDelete: false,
      canToggleExpand: false,
      canFocusNode: false,
      hasChildren: false,
      isExpanded: false,
      isRoot: false,
      nodeText: ""
    }));
    window.__MERMAID_TOOL_DESKTOP_API__ = {
      writeTextFile: vi.fn(async () => {})
    };
  });

  it("marks canvas changes dirty without serializing until flush", async () => {
    const documentStore = useDocumentStore();
    Object.assign(documentStore.snapshot, {
      name: "map.mindmap",
      path: "/ws/map.mindmap",
      kind: "mindmap-file",
      source: '{\n  "root": {\n    "data": {\n      "text": "Root"\n    },\n    "children": []\n  }\n}\n',
      dirty: false,
      lastSavedAt: Date.now()
    });
    const writeTextFile = vi.fn(async () => {});
    window.__MERMAID_TOOL_DESKTOP_API__ = {
      writeTextFile
    };

    const wrapper = mount(MindmapEditorSurface, {
      global: {
        plugins: [pinia]
      }
    });

    await flushPromises();

    expect(mindmapHostMock.host.openDocument).toHaveBeenCalledWith({
      filePath: "/ws/map.mindmap",
      document: expect.objectContaining({
        layout: "mindMap",
        root: {
          data: {
            text: "Root",
            expand: true
          },
          children: []
        },
        theme: {
          template: "default",
          config: {
            lineStyle: "straight"
          }
        }
      })
    });

    mindmapHostMock.state.options?.onChange?.();
    expect(mindmapHostMock.host.serializeDocument).not.toHaveBeenCalled();

    const editorStore = useEditorStore();
    await editorStore.flushExternalSession();

    expect(mindmapHostMock.host.flush).toHaveBeenCalledTimes(1);
    expect(mindmapHostMock.host.serializeDocument).toHaveBeenCalledTimes(1);
    expect(writeTextFile).toHaveBeenCalledWith({
      filePath: "/ws/map.mindmap",
      text: '{\n  "root": {\n    "text": "Updated Root"\n  }\n}\n'
    });

    wrapper.unmount();
  });

  it("starts collapsed and opens the inspector with selection-specific controls", async () => {
    const documentStore = useDocumentStore();
    const editorStore = useEditorStore();
    editorStore.setMindmapInspectorOpen(false);
    editorStore.setMindmapInspectorWidth(344);
    Object.assign(documentStore.snapshot, {
      name: "map.mindmap",
      path: "/ws/map.mindmap",
      kind: "mindmap-file",
      source: '{\n  "root": {\n    "data": {\n      "text": "Root"\n    },\n    "children": []\n  }\n}\n',
      dirty: false,
      lastSavedAt: Date.now()
    });

    mindmapHostMock.host.getInspectorSnapshot.mockImplementation(() => ({
      context: {
        scope: "second",
        selectionCount: 1,
        hasSelection: true,
        hasSingleSelection: true,
        canToggleExpand: true,
        canFocusNode: true,
        hasChildren: true,
        isExpanded: true,
        titleKey: "mindmap.inspector.scope.second"
      },
      layout: "mindMap",
      theme: {
        backgroundColor: "#fafafa",
        lineColor: "#549688",
        lineStyle: "straight",
        second: {
          fontSize: 16,
          fontWeight: "normal",
          color: "#565656",
          textAlign: "left",
          shape: "rectangle",
          fillColor: "#ffffff",
          borderColor: "#549688",
          borderWidth: 1,
          borderRadius: 5,
          marginX: 100,
          marginY: 40,
          lineColor: "#549688",
          lineWidth: 1
        }
      }
    }));

    const wrapper = mount(MindmapEditorSurface, {
      global: {
        plugins: [pinia]
      },
      attachTo: document.body
    });

    await flushPromises();

    expect(editorStore.mindmapInspectorOpen).toBe(false);
    expect(wrapper.text()).not.toContain("Format");
    expect(wrapper.get('[data-testid="mindmap-inspector-shell"]').attributes("data-expanded")).toBe("false");
    expect(wrapper.get('[data-testid="mindmap-inspector-shell"]').classes()).toEqual(
      expect.arrayContaining(["absolute", "right-0"])
    );
    expect(wrapper.get('[data-testid="mindmap-inspector-shell"]').attributes("style")).toContain("width: 40px");

    const openButton = wrapper.findAll("button").find((button) => button.attributes("aria-label") === "Open Mindmap format panel");
    expect(openButton).toBeTruthy();

    await openButton!.trigger("click");
    await flushPromises();

    expect(wrapper.get('[data-testid="mindmap-inspector-shell"]').attributes("data-expanded")).toBe("true");
    expect(wrapper.get('[data-testid="mindmap-inspector-shell"]').attributes("style")).toContain("width: 344px");
    expect(wrapper.text()).toContain("Second-level topic style");
    expect(wrapper.text()).toContain("Text");
    expect(wrapper.text()).toContain("Node Actions");

    const fontSizeInput = wrapper.find('input[type="number"]');
    await fontSizeInput.setValue("18");
    await fontSizeInput.trigger("blur");
    await flushPromises();

    expect(mindmapHostMock.host.updateThemeSection).toHaveBeenCalledWith("second", { fontSize: 18 });
    expect(mindmapHostMock.host.serializeDocument).toHaveBeenCalled();

    const collapseHandle = wrapper.findAll("button").find((button) => button.attributes("aria-label") === "Resize mindmap format panel");
    expect(collapseHandle).toBeTruthy();

    await collapseHandle!.trigger("click");
    await flushPromises();

    expect(editorStore.mindmapInspectorOpen).toBe(false);
    expect(wrapper.get('[data-testid="mindmap-inspector-shell"]').attributes("data-expanded")).toBe("false");
    expect(wrapper.get('[data-testid="mindmap-inspector-shell"]').attributes("style")).toContain("width: 40px");
    expect(wrapper.text()).not.toContain("Second-level topic style");

    wrapper.unmount();
  });

  it("handles mindmap mount-time initialization failures without throwing through the mounted hook", async () => {
    const documentStore = useDocumentStore();
    const appStore = useAppStore();
    mindmapHostMock.host.openDocument.mockRejectedValueOnce(
      new Error("Mindmap host failed to open document.")
    );

    Object.assign(documentStore.snapshot, {
      name: "map.mindmap",
      path: "/ws/map.mindmap",
      kind: "mindmap-file",
      source: '{\n  "root": {\n    "data": {\n      "text": "Root"\n    },\n    "children": []\n  }\n}\n',
      dirty: false,
      lastSavedAt: Date.now()
    });

    const wrapper = mount(MindmapEditorSurface, {
      global: {
        plugins: [pinia]
      }
    });

    await flushPromises();

    expect(appStore.status.tone).toBe("error");
    expect(appStore.status.label).toBe("Mindmap Error");
    expect(appStore.status.message).toContain("Mindmap host failed to open document.");

    wrapper.unmount();
  });
});
