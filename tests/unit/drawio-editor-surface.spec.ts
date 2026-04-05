import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";

const drawioHostMock = vi.hoisted(() => {
  const state: { options: Record<string, any> | null } = {
    options: null
  };

  const host = {
    openDocument: vi.fn(async () => {}),
    replaceXml: vi.fn(async () => {}),
    destroy: vi.fn(),
    flush: vi.fn(async () => {}),
    updateLayoutInsets: vi.fn()
  };

  return {
    state,
    host,
    createDrawioHost: vi.fn((options: Record<string, any>) => {
      state.options = options;
      return host;
    })
  };
});

vi.mock("@/drawio/drawio-host.js", () => ({
  createDrawioHost: drawioHostMock.createDrawioHost
}));

import DrawioEditorSurface from "@/features/editor/DrawioEditorSurface.vue";
import { useDocumentStore } from "@/stores/document";
import { useEditorStore } from "@/stores/editor";

describe("DrawioEditorSurface", () => {
  let pinia: ReturnType<typeof createPinia>;

  beforeEach(() => {
    pinia = createPinia();
    setActivePinia(pinia);
    drawioHostMock.state.options = null;
    drawioHostMock.createDrawioHost.mockClear();
    drawioHostMock.createDrawioHost.mockImplementation((options: Record<string, any>) => {
      drawioHostMock.state.options = options;
      return drawioHostMock.host;
    });

    for (const method of Object.values(drawioHostMock.host)) {
      if ("mockClear" in method) {
        method.mockClear();
      }
    }
  });

  it("keeps the draw.io host alive across mermaid switches and re-registers flush hooks", async () => {
    const documentStore = useDocumentStore();
    Object.assign(documentStore.snapshot, {
      name: "board.drawio",
      path: "/ws/board.drawio",
      kind: "drawio-file",
      source: "<mxfile><diagram id=\"1\"/></mxfile>",
      dirty: false,
      lastSavedAt: Date.now()
    });

    const wrapper = mount(DrawioEditorSurface, {
      global: {
        plugins: [pinia]
      }
    });

    await flushPromises();

    expect(drawioHostMock.host.openDocument).toHaveBeenCalledTimes(1);
    expect(drawioHostMock.host.openDocument).toHaveBeenCalledWith({
      filePath: "/ws/board.drawio",
      xml: "<mxfile><diagram id=\"1\"/></mxfile>",
      title: "board.drawio"
    });

    const editorStore = useEditorStore();
    await editorStore.flushExternalSession();
    expect(drawioHostMock.host.flush).toHaveBeenCalledTimes(1);

    Object.assign(documentStore.snapshot, {
      name: "diagram.mmd",
      path: "/ws/diagram.mmd",
      kind: "mermaid-file",
      source: "flowchart TD\n  A-->B",
      dirty: false,
      lastSavedAt: Date.now()
    });

    await flushPromises();

    expect(drawioHostMock.host.destroy).not.toHaveBeenCalled();

    await editorStore.flushExternalSession();
    expect(drawioHostMock.host.flush).toHaveBeenCalledTimes(1);

    Object.assign(documentStore.snapshot, {
      name: "board.drawio",
      path: "/ws/board.drawio",
      kind: "drawio-file",
      source: "<mxfile><diagram id=\"1\"/></mxfile>",
      dirty: false,
      lastSavedAt: Date.now()
    });

    await flushPromises();

    expect(drawioHostMock.host.openDocument).toHaveBeenCalledTimes(1);

    await editorStore.flushExternalSession();
    expect(drawioHostMock.host.flush).toHaveBeenCalledTimes(2);

    wrapper.unmount();
    expect(drawioHostMock.host.destroy).toHaveBeenCalledTimes(1);
  });
});
