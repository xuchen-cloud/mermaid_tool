import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";

import CodeMirrorEditor from "@/features/editor/CodeMirrorEditor.vue";
import { useDocumentStore } from "@/stores/document";

describe("CodeMirrorEditor", () => {
  let pinia: ReturnType<typeof createPinia>;

  beforeEach(() => {
    pinia = createPinia();
    setActivePinia(pinia);
  });

  it("applies Mermaid syntax decorations on initial mount", async () => {
    const documentStore = useDocumentStore();
    Object.assign(documentStore.snapshot, {
      name: "diagram.mmd",
      path: "/ws/diagram.mmd",
      kind: "mermaid-file",
      source: "flowchart TD\n  A[Start] --> B[End]\n",
      dirty: false,
      lastSavedAt: Date.now()
    });

    const wrapper = mount(CodeMirrorEditor, {
      global: {
        plugins: [pinia]
      }
    });

    await flushPromises();

    expect(wrapper.find(".token-declaration").exists()).toBe(true);
    expect(wrapper.find(".token-arrow").exists()).toBe(true);
  });
});
