import { defineComponent } from "vue";
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { TooltipProvider } from "reka-ui";

const copyDrawioImageToClipboard = vi.hoisted(() => vi.fn(async () => {}));
const copyMindmapImageToClipboard = vi.hoisted(() => vi.fn(async () => {}));

vi.mock("@/services/exportService", async () => {
  const actual = await vi.importActual<typeof import("@/services/exportService")>("@/services/exportService");

  return {
    ...actual,
    copyDrawioImageToClipboard,
    copyMindmapImageToClipboard,
    exportDrawioImageFile: vi.fn(async () => ({ canceled: false, filePath: "/tmp/export.png" })),
    exportMindmapImageFile: vi.fn(async () => ({ canceled: false, filePath: "/tmp/export.png" })),
    exportMindmapMarkdownFile: vi.fn(async () => ({ canceled: false, filePath: "/tmp/export.md" }))
  };
});

import EditorPane from "@/features/editor/EditorPane.vue";
import { useAiStore } from "@/stores/ai";
import { useAppStore } from "@/stores/app";
import { useDocumentStore } from "@/stores/document";
import { useEditorStore } from "@/stores/editor";

function mountEditorPane(pinia: ReturnType<typeof createPinia>) {
  return mount(
    defineComponent({
      components: {
        EditorPane,
        TooltipProvider
      },
      template: "<TooltipProvider><EditorPane /></TooltipProvider>"
    }),
    {
      global: {
        plugins: [pinia],
        stubs: {
          DrawioEditorSurface: true,
          MindmapEditorSurface: true,
          CodeMirrorEditor: true,
          CanvasAiFloatingPanel: true
        }
      },
      attachTo: document.body
    }
  );
}

describe("EditorPane", () => {
  let pinia: ReturnType<typeof createPinia>;

  beforeEach(() => {
    pinia = createPinia();
    setActivePinia(pinia);
    copyDrawioImageToClipboard.mockClear();
    copyMindmapImageToClipboard.mockClear();
  });

  afterEach(async () => {
    await vi.dynamicImportSettled();
  });

  it("passes the global clipboard format to draw.io image copy", async () => {
    const documentStore = useDocumentStore();
    const appStore = useAppStore();
    const editorStore = useEditorStore();

    appStore.clipboardFormat = "jpeg";
    editorStore.drawioHost = { exportAsset: vi.fn() };
    Object.assign(documentStore.snapshot, {
      name: "architecture.drawio",
      path: "/ws/architecture.drawio",
      kind: "drawio-file",
      source: "<mxfile/>",
      dirty: false,
      lastSavedAt: Date.now()
    });

    const wrapper = mountEditorPane(pinia);

    await flushPromises();

    expect(wrapper.text()).toContain("Copy Image");
    expect(wrapper.text()).toContain("Export");

    const copyImageButton = wrapper.findAll("button").find((button) => button.text().includes("Copy Image"));
    expect(copyImageButton).toBeTruthy();

    await copyImageButton!.trigger("click");

    expect(copyDrawioImageToClipboard).toHaveBeenCalledWith({
      drawioHost: editorStore.drawioHost,
      format: "jpeg",
      title: "architecture.drawio"
    });

    wrapper.unmount();
  });

  it("passes the global clipboard format to mindmap image copy", async () => {
    const documentStore = useDocumentStore();
    const appStore = useAppStore();
    const editorStore = useEditorStore();

    appStore.clipboardFormat = "png";
    editorStore.mindmapHost = { exportDataUrl: vi.fn() };
    Object.assign(documentStore.snapshot, {
      name: "brainstorm.mindmap",
      path: "/ws/brainstorm.mindmap",
      kind: "mindmap-file",
      source: "{\n  \"root\": {\"data\": {\"text\": \"Root\"}}\n}\n",
      dirty: false,
      lastSavedAt: Date.now()
    });

    const wrapper = mountEditorPane(pinia);

    await flushPromises();

    expect(wrapper.text()).toContain("Copy Image");
    expect(wrapper.text()).toContain("Export");

    const copyImageButton = wrapper
      .findAll("button")
      .find((button) => button.text().includes("Copy Image"));
    expect(copyImageButton).toBeTruthy();

    await copyImageButton!.trigger("click");

    expect(copyMindmapImageToClipboard).toHaveBeenCalledWith({
      mindmapHost: editorStore.mindmapHost,
      format: "png",
      title: "brainstorm.mindmap"
    });

    wrapper.unmount();
  });

  it("removes Mermaid save and AI actions from the editor header", async () => {
    const documentStore = useDocumentStore();

    Object.assign(documentStore.snapshot, {
      name: "diagram.mmd",
      path: "/ws/diagram.mmd",
      kind: "mermaid-file",
      source: "flowchart TD\n  A-->B\n",
      dirty: false,
      lastSavedAt: Date.now()
    });

    const wrapper = mountEditorPane(pinia);

    await flushPromises();

    const buttonLabels = wrapper.findAll("button").map((button) => button.attributes("aria-label") ?? button.text());

    expect(buttonLabels).toContain("Copy source");
    expect(buttonLabels).not.toContain("Save");
    expect(buttonLabels).not.toContain("AI+");

    wrapper.unmount();
  });

  it("hides draw.io and mindmap AI buttons when AI is disabled", async () => {
    const documentStore = useDocumentStore();
    const aiStore = useAiStore();

    aiStore.settings = {
      ...aiStore.settings,
      enabled: false,
      baseUrl: "https://example.test/v1",
      model: "mock-model"
    };

    Object.assign(documentStore.snapshot, {
      name: "architecture.drawio",
      path: "/ws/architecture.drawio",
      kind: "drawio-file",
      source: "<mxfile/>",
      dirty: false,
      lastSavedAt: Date.now()
    });

    const wrapper = mountEditorPane(pinia);

    await flushPromises();

    const buttonLabels = wrapper.findAll("button").map((button) => button.attributes("aria-label") ?? button.text());
    expect(buttonLabels).not.toContain("AI+");

    wrapper.unmount();
  });

  it("routes draw.io menu and insert actions through the outer editor header", async () => {
    const documentStore = useDocumentStore();
    const editorStore = useEditorStore();

    editorStore.drawioHost = {
      openMenu: vi.fn(),
      openInsertMenu: vi.fn()
    };
    Object.assign(documentStore.snapshot, {
      name: "architecture.drawio",
      path: "/ws/architecture.drawio",
      kind: "drawio-file",
      source: "<mxfile/>",
      dirty: false,
      lastSavedAt: Date.now()
    });

    const wrapper = mountEditorPane(pinia);

    await flushPromises();

    const menuButton = wrapper.find('button[aria-label="Open draw.io menu"]');
    const insertButton = wrapper.find('button[aria-label="Insert in draw.io"]');

    expect(menuButton.exists()).toBe(true);
    expect(insertButton.exists()).toBe(true);

    await menuButton.trigger("click");
    await insertButton.trigger("click");

    expect(editorStore.drawioHost.openMenu).toHaveBeenCalledTimes(1);
    expect(editorStore.drawioHost.openInsertMenu).toHaveBeenCalledTimes(1);

    wrapper.unmount();
  });
});
