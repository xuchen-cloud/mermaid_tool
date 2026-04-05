import { mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";

import CanvasAiFloatingPanel from "@/features/ai/CanvasAiFloatingPanel.vue";
import { t } from "@/services/i18n";
import { useAiStore } from "@/stores/ai";
import { useDocumentStore } from "@/stores/document";

describe("CanvasAiFloatingPanel", () => {
  let pinia: ReturnType<typeof createPinia>;

  beforeEach(() => {
    pinia = createPinia();
    setActivePinia(pinia);
  });

  it("renders the idle draw.io state with prompt input and generate or discard only", () => {
    const documentStore = useDocumentStore();
    const aiStore = useAiStore();

    documentStore.snapshot.kind = "drawio-file";
    aiStore.drawioSession = {
      ...aiStore.drawioSession,
      open: true,
      mode: "new",
      prompt: "",
      generating: false,
      valid: false,
      repaired: false,
      proposal: "",
      originalXml: "",
      previewApplied: false,
      compareShowingOriginal: false,
      repairAvailable: false,
      thinkingText: "",
      hasStreamedContent: false,
      error: "",
      statusKey: "drawio.ai.status.idle",
      statusMessageKey: "drawio.ai.status.idleMessage",
      model: "",
      requestToken: 0
    };

    const wrapper = mount(CanvasAiFloatingPanel, {
      global: {
        plugins: [pinia]
      }
    });

    const text = wrapper.text();
    const buttons = wrapper.findAll("button").map((button) => button.text());

    expect(text).toContain(t("drawio.ai.title"));
    expect(text).toContain(t("drawio.ai.context.general"));
    expect(text).not.toContain(t("drawio.ai.status.idleMessage"));
    expect(buttons).toContain(t("ai.generate"));
    expect(buttons).toContain(t("ai.inline.reject"));
    expect(buttons).not.toContain(t("drawio.ai.mode.new"));
    expect(buttons).not.toContain(t("drawio.ai.mode.modify"));
    expect(wrapper.find("textarea").exists()).toBe(true);
  });

  it("renders the thinking state with a scrollable thinking panel and only discard action", () => {
    const documentStore = useDocumentStore();
    const aiStore = useAiStore();

    documentStore.snapshot.kind = "drawio-file";
    aiStore.drawioSession = {
      ...aiStore.drawioSession,
      open: true,
      mode: "modify",
      prompt: "Generate a board",
      generating: true,
      valid: false,
      repaired: false,
      proposal: "",
      originalXml: "<mxfile/>",
      previewApplied: false,
      compareShowingOriginal: false,
      repairAvailable: false,
      thinkingText: "step 1\nstep 2",
      hasStreamedContent: false,
      error: "",
      statusKey: "drawio.ai.status.generating",
      statusMessageKey: "drawio.ai.status.generatingMessage",
      model: "",
      requestToken: 1
    };

    const wrapper = mount(CanvasAiFloatingPanel, {
      global: {
        plugins: [pinia]
      }
    });

    const buttons = wrapper.findAll("button").map((button) => button.text());

    expect(wrapper.text()).toContain(t("ai.inline.thinking"));
    expect(wrapper.find("pre.scrollbar-subtle").exists()).toBe(true);
    expect(wrapper.find("pre").classes()).toContain("max-h-48");
    expect(wrapper.find("textarea").exists()).toBe(false);
    expect(buttons).toContain(t("ai.inline.reject"));
    expect(buttons).not.toContain(t("ai.generate"));
  });

  it("renders compare on the modify confirm state", () => {
    const documentStore = useDocumentStore();
    const aiStore = useAiStore();

    documentStore.snapshot.kind = "mindmap-file";
    aiStore.mindmapSession = {
      ...aiStore.mindmapSession,
      open: true,
      mode: "modify",
      prompt: "Grow the map",
      generating: false,
      valid: true,
      repaired: false,
      proposal: "# Root\n- Child",
      originalMarkdown: "# Root",
      originalSource: JSON.stringify({ root: { text: "Root" } }),
      previewApplied: true,
      compareShowingOriginal: false,
      repairAvailable: false,
      thinkingText: "",
      hasStreamedContent: true,
      error: "",
      statusKey: "mindmap.ai.status.valid",
      statusMessageKey: "mindmap.ai.status.validMessage",
      model: "mock-model",
      requestToken: 2
    };

    const wrapper = mount(CanvasAiFloatingPanel, {
      global: {
        plugins: [pinia]
      }
    });

    const buttons = wrapper.findAll("button").map((button) => button.text());

    expect(buttons).toContain(t("ai.inline.accept"));
    expect(buttons).toContain(t("ai.inline.cancel"));
    expect(buttons).toContain(t("mindmap.ai.confirm.compare"));
    expect(wrapper.find("textarea").exists()).toBe(false);
  });

  it("renders repair and diagnostics for repairable failures", () => {
    const documentStore = useDocumentStore();
    const aiStore = useAiStore();

    documentStore.snapshot.kind = "drawio-file";
    aiStore.drawioSession = {
      ...aiStore.drawioSession,
      open: true,
      mode: "modify",
      prompt: "Fix it",
      generating: false,
      valid: false,
      repaired: true,
      proposal: "<mxfile><broken/></mxfile>",
      originalXml: "<mxfile/>",
      previewApplied: false,
      compareShowingOriginal: false,
      repairAvailable: true,
      thinkingText: "",
      hasStreamedContent: true,
      error: "validation failed",
      statusKey: "drawio.ai.status.invalid",
      statusMessageKey: "drawio.ai.status.invalidMessage",
      model: "mock-model",
      requestToken: 3
    };

    const wrapper = mount(CanvasAiFloatingPanel, {
      global: {
        plugins: [pinia]
      }
    });

    const buttons = wrapper.findAll("button").map((button) => button.text());

    expect(buttons).toContain(t("drawio.ai.failed.repair"));
    expect(buttons).toContain(t("ai.inline.reject"));
    expect(buttons).not.toContain(t("ai.generate"));
    expect(wrapper.text()).toContain("validation failed");
    expect(wrapper.find("pre.scrollbar-subtle").exists()).toBe(true);
  });
});
