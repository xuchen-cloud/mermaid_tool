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
    window.__MERMAID_TOOL_DESKTOP_API__ = {
      listAiConversations: vi.fn(async () => [
        {
          id: "conversation-1",
          title: "Mock conversation",
          tool: "drawio",
          filePath: "/ws/architecture.drawio",
          active: true,
          archivedAt: null,
          createdAt: "2026-04-06T00:00:00.000Z",
          updatedAt: "2026-04-06T00:00:00.000Z"
        }
      ]),
      getAiConversation: vi.fn(async () => ({
        conversation: {
          id: "conversation-1",
          title: "Mock conversation",
          tool: "drawio",
          filePath: "/ws/architecture.drawio",
          active: true,
          archivedAt: null,
          createdAt: "2026-04-06T00:00:00.000Z",
          updatedAt: "2026-04-06T00:00:00.000Z"
        },
        messages: [],
        runs: [],
        versions: []
      }))
    };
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

  it("routes draw.io chrome actions through the outer editor header", async () => {
    const documentStore = useDocumentStore();
    const editorStore = useEditorStore();

    editorStore.drawioHost = {
      fetchMenuModel: vi.fn(async (menuId: string) => (
        menuId === "diagram"
          ? [
              {
                kind: "item",
                label: "Format",
                commandId: "drawio-format",
                enabled: true,
                checked: true,
                shortcut: "Ctrl+Shift+P"
              }
            ]
          : [
              {
                kind: "item",
                label: "Link...",
                commandId: "drawio-insert-link",
                enabled: true,
                checked: false,
                shortcut: null
              }
            ]
      )),
      invokeMenuEntry: vi.fn(),
      toggleShapesPanel: vi.fn(),
      toggleFormatPanel: vi.fn()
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
    const shapesButton = wrapper.find('button[aria-label="Toggle draw.io shapes panel"]');
    const formatButton = wrapper.find('button[aria-label="Toggle draw.io format panel"]');

    expect(menuButton.exists()).toBe(true);
    expect(insertButton.exists()).toBe(true);
    expect(shapesButton.exists()).toBe(true);
    expect(formatButton.exists()).toBe(true);

    await menuButton.trigger("click");
    await flushPromises();

    expect(editorStore.drawioHost.fetchMenuModel).toHaveBeenCalledWith("diagram");
    expect(wrapper.text()).toContain("Format");

    const formatMenuItem = wrapper.findAll('[role="menuitem"]').find((item) => item.text().includes("Format"));
    expect(formatMenuItem).toBeTruthy();

    await formatMenuItem!.trigger("click");
    await flushPromises();

    expect(editorStore.drawioHost.invokeMenuEntry).toHaveBeenCalledWith("drawio-format");

    await insertButton.trigger("click");
    await flushPromises();

    expect(editorStore.drawioHost.fetchMenuModel).toHaveBeenCalledWith("insert");
    expect(wrapper.text()).toContain("Link...");

    const insertMenuItem = wrapper.findAll('[role="menuitem"]').find((item) => item.text().includes("Link..."));
    expect(insertMenuItem).toBeTruthy();

    await insertMenuItem!.trigger("click");
    await shapesButton.trigger("click");
    await formatButton.trigger("click");

    expect(editorStore.drawioHost.invokeMenuEntry).toHaveBeenCalledWith("drawio-insert-link");
    expect(editorStore.drawioHost.toggleShapesPanel).toHaveBeenCalledTimes(1);
    expect(editorStore.drawioHost.toggleFormatPanel).toHaveBeenCalledTimes(1);

    wrapper.unmount();
  });
});
