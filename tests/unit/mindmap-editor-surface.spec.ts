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
          config: {}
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
});
