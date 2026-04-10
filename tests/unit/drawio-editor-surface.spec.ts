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
import { useAiStore } from "@/stores/ai";
import { useDocumentStore } from "@/stores/document";
import { useEditorStore } from "@/stores/editor";
import { useUiStore } from "@/stores/ui";
import { useWindowSessionStore } from "@/stores/windowSession";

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

  it("syncs draw.io layout insets with the surrounding shell handles", async () => {
    const documentStore = useDocumentStore();
    const uiStore = useUiStore();
    const aiStore = useAiStore();
    const windowSessionStore = useWindowSessionStore();

    Object.assign(documentStore.snapshot, {
      name: "board.drawio",
      path: "/ws/board.drawio",
      kind: "drawio-file",
      source: "<mxfile><diagram id=\"1\"/></mxfile>",
      dirty: false,
      lastSavedAt: Date.now()
    });
    uiStore.setAiDockOpen(true);
    aiStore.settings = {
      ...aiStore.settings,
      enabled: true,
      baseUrl: "https://example.test/v1",
      model: "mock-model"
    };

    const wrapper = mount(DrawioEditorSurface, {
      global: {
        plugins: [pinia]
      }
    });

    await flushPromises();

    expect(drawioHostMock.host.updateLayoutInsets).toHaveBeenLastCalledWith({
      safeInsetLeft: 14,
      safeInsetRight: 6,
      railWidth: 5
    });

    windowSessionStore.setSessionMode("temporary-file");
    await flushPromises();

    expect(drawioHostMock.host.updateLayoutInsets).toHaveBeenLastCalledWith({
      safeInsetLeft: 0,
      safeInsetRight: 6,
      railWidth: 5
    });

    uiStore.setAiDockOpen(false);
    await flushPromises();

    expect(drawioHostMock.host.updateLayoutInsets).toHaveBeenLastCalledWith({
      safeInsetLeft: 0,
      safeInsetRight: 0,
      railWidth: 5
    });

    wrapper.unmount();
  });
});
