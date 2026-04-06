import { defineComponent } from "vue";
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { ToolbarRoot } from "reka-ui";

import PreviewPane from "@/features/preview/PreviewPane.vue";
import { useAiStore } from "@/stores/ai";
import { useDocumentStore } from "@/stores/document";
import { usePreviewStore } from "@/stores/preview";

function mountPreviewPane(pinia: ReturnType<typeof createPinia>) {
  return mount(
    defineComponent({
      components: {
        PreviewPane,
        ToolbarRoot
      },
      template: "<PreviewPane />"
    }),
    {
      global: {
        plugins: [pinia],
        stubs: {
          Button: {
            props: ["variant", "size", "disabled", "type"],
            emits: ["click"],
            template: `
              <button :disabled="disabled" :type="type || 'button'" @click="$emit('click', $event)">
                <slot />
              </button>
            `
          },
          ZoomControlGroup: true,
          DiagramImageActions: true,
          PreviewCanvas: true,
          CanvasAiFloatingPanel: true
        }
      }
    }
  );
}

describe("PreviewPane", () => {
  let pinia: ReturnType<typeof createPinia>;

  beforeEach(() => {
    pinia = createPinia();
    setActivePinia(pinia);
  });

  it("hides the Mermaid AI button when AI is disabled", async () => {
    const aiStore = useAiStore();
    const documentStore = useDocumentStore();
    const previewStore = usePreviewStore();

    aiStore.settings = {
      ...aiStore.settings,
      enabled: false,
      baseUrl: "https://example.test/v1",
      model: "mock-model"
    };

    Object.assign(documentStore.snapshot, {
      name: "diagram.mmd",
      path: "/ws/diagram.mmd",
      kind: "mermaid-file",
      source: "flowchart TD\n  A-->B\n",
      dirty: false,
      lastSavedAt: Date.now()
    });
    previewStore.svg = "<svg></svg>";

    const wrapper = mountPreviewPane(pinia);
    await flushPromises();

    const buttonLabels = wrapper.findAll("button").map((button) => button.text());
    expect(buttonLabels).not.toContain("AI+");
  });
});
