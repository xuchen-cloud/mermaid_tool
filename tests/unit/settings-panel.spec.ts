import { createPinia, setActivePinia } from "pinia";
import { flushPromises, mount } from "@vue/test-utils";

import SettingsPanel from "@/features/settings/SettingsPanel.vue";
import { useAiStore } from "@/stores/ai";
import { useDocumentStore } from "@/stores/document";
import { useUiStore } from "@/stores/ui";

const baseSnapshot = {
  enabled: true,
  baseUrl: "https://example.test/v1",
  model: "mock-model",
  runtimeProfile: "auto",
  systemPromptTemplate: "system",
  userPromptTemplate: "user",
  drawioSystemPromptTemplate: "drawio-system",
  drawioUserPromptTemplate: "drawio-user",
  mindmapSystemPromptTemplate: "mindmap-system",
  mindmapUserPromptTemplate: "mindmap-user",
  tokenConfigured: true,
  runtimeSupported: true
};

function mountSettingsPanel() {
  return mount(SettingsPanel, {
    props: {
      modelValue: false,
      "onUpdate:modelValue": () => {}
    },
    global: {
      stubs: {
        AppDialog: {
          props: ["modelValue", "title", "description", "kicker"],
          template: `
            <div data-testid="app-dialog">
              <div>{{ kicker }}</div>
              <div>{{ title }}</div>
              <div>{{ description }}</div>
              <slot />
            </div>
          `
        },
        AppScrollArea: {
          template: "<div><slot /></div>"
        },
        Button: {
          props: ["variant", "size", "disabled", "type"],
          emits: ["click"],
          template: `
            <button :disabled="disabled" :type="type || 'button'" @click="$emit('click', $event)">
              <slot />
            </button>
          `
        },
        InputField: {
          props: ["modelValue", "type", "placeholder", "disabled"],
          emits: ["update:modelValue", "focus", "blur"],
          template: `
            <input
              :value="modelValue"
              :type="type || 'text'"
              :placeholder="placeholder"
              :disabled="disabled"
              @input="$emit('update:modelValue', $event.target.value)"
              @focus="$emit('focus', $event)"
              @blur="$emit('blur', $event)"
            />
          `
        },
        TextAreaField: {
          props: ["modelValue", "rows", "placeholder", "disabled"],
          emits: ["update:modelValue", "blur"],
          template: `
            <textarea
              :value="modelValue"
              :rows="rows"
              :placeholder="placeholder"
              :disabled="disabled"
              @input="$emit('update:modelValue', $event.target.value)"
              @blur="$emit('blur', $event)"
            />
          `
        },
        SelectField: {
          props: ["modelValue", "options"],
          emits: ["update:modelValue"],
          template: `
            <select :value="modelValue" @change="$emit('update:modelValue', $event.target.value)">
              <option v-for="option in options" :key="option.value" :value="option.value">
                {{ option.label }}
              </option>
            </select>
          `
        }
      }
    }
  });
}

describe("settings panel", () => {
  beforeEach(() => {
    const pinia = createPinia();
    setActivePinia(pinia);

    window.__MERMAID_TOOL_DESKTOP_API__ = {
      loadAiSettings: vi.fn(async () => ({ ...baseSnapshot })),
      saveAiSettings: vi.fn(async (options: Record<string, unknown>) => ({
        ...baseSnapshot,
        ...options,
        tokenConfigured: !options.clearToken
      })),
      testAiConnection: vi.fn(async () => ({
        ok: true,
        model: "mock-model",
        endpointHost: "example.test",
        message: "ok"
      }))
    };
  });

  it("opens on the last saved section and shows a masked token when one is already stored", async () => {
    const uiStore = useUiStore();
    uiStore.setLastSettingsSection("ai-connection");

    const wrapper = mountSettingsPanel();
    await wrapper.setProps({
      modelValue: true,
      "onUpdate:modelValue": () => {}
    });
    await flushPromises();

    const tokenInput = wrapper.get('input[placeholder="sk-..."]');

    expect(wrapper.get('[data-testid="settings-section-ai-connection"]').attributes("class")).toContain("bg-bg");
    expect(tokenInput.element.value).toBe("************");
  });

  it("initializes prompt family from the active document only once", async () => {
    const uiStore = useUiStore();
    const documentStore = useDocumentStore();
    const aiStore = useAiStore();

    uiStore.setLastSettingsSection("ai-prompts");
    documentStore.snapshot.kind = "drawio-file";

    const wrapper = mountSettingsPanel();
    await wrapper.setProps({
      modelValue: true,
      "onUpdate:modelValue": () => {}
    });
    await flushPromises();

    expect(aiStore.promptFamily).toBe("drawio");

    const mermaidButton = wrapper.findAll("button").find((button) => button.text() === "Mermaid");
    expect(mermaidButton).toBeTruthy();
    await mermaidButton!.trigger("click");

    expect(aiStore.promptFamily).toBe("mermaid");

    await wrapper.setProps({
      modelValue: false,
      "onUpdate:modelValue": () => {}
    });
    await wrapper.setProps({
      modelValue: true,
      "onUpdate:modelValue": () => {}
    });
    await flushPromises();

    expect(aiStore.promptFamily).toBe("mermaid");
  });

  it("hides connection fields when AI is not enabled", async () => {
    window.__MERMAID_TOOL_DESKTOP_API__ = {
      loadAiSettings: vi.fn(async () => ({ ...baseSnapshot, enabled: false })),
      saveAiSettings: vi.fn(async (options: Record<string, unknown>) => ({
        ...baseSnapshot,
        ...options,
        tokenConfigured: !options.clearToken
      })),
      testAiConnection: vi.fn(async () => ({
        ok: true,
        model: "mock-model",
        endpointHost: "example.test",
        message: "ok"
      }))
    };

    const uiStore = useUiStore();
    uiStore.setLastSettingsSection("ai-connection");

    const wrapper = mountSettingsPanel();
    await wrapper.setProps({
      modelValue: true,
      "onUpdate:modelValue": () => {}
    });
    await flushPromises();

    expect(wrapper.text()).toContain("Enable AI+");
    expect(wrapper.text()).toContain("Enable AI+ to configure the API connection and prompts.");
    expect(wrapper.find('input[placeholder="https://api.openai.com/v1"]').exists()).toBe(false);
    expect(wrapper.find('input[placeholder="gpt-4.1-mini"]').exists()).toBe(false);
  });

  it("moves Markdown defaults into diagram defaults and removes the auto-save badge copy", async () => {
    const uiStore = useUiStore();
    uiStore.setLastSettingsSection("diagram-defaults");

    const wrapper = mountSettingsPanel();
    await wrapper.setProps({
      modelValue: true,
      "onUpdate:modelValue": () => {}
    });
    await flushPromises();

    expect(wrapper.text()).toContain("Mermaid Default Theme");
    expect(wrapper.text()).not.toContain("Auto-save where possible");
    expect(wrapper.find('[data-testid="settings-section-editor-appearance"]').exists()).toBe(false);
  });

  it("shows mindmap default layout and line style below the theme preset", async () => {
    const uiStore = useUiStore();
    uiStore.setLastSettingsSection("diagram-defaults");

    const wrapper = mountSettingsPanel();
    await wrapper.setProps({
      modelValue: true,
      "onUpdate:modelValue": () => {}
    });
    await flushPromises();

    expect(wrapper.text()).toContain("Mindmap preset");
    expect(wrapper.text()).toContain("Default canvas layout");
    expect(wrapper.text()).toContain("Default line style");
  });
});
