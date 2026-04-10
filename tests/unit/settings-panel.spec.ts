import { createPinia, setActivePinia } from "pinia";
import { flushPromises, mount } from "@vue/test-utils";

import SettingsPanel from "@/features/settings/SettingsPanel.vue";
import { useAiStore } from "@/stores/ai";
import { useDocumentStore } from "@/stores/document";
import { useUiStore } from "@/stores/ui";
import type { SkillPackageDescriptor } from "@/types/workbench";

const baseSnapshot = {
  enabled: true,
  activeSourceId: "default",
  sources: [
    {
      id: "default",
      name: "Default Source",
      baseUrl: "https://example.test/v1",
      model: "mock-model",
      runtimeProfile: "auto",
      tokenConfigured: true,
      runtimeDiagnostics: null
    }
  ],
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

function createSkill(
  overrides: Partial<SkillPackageDescriptor> = {}
): SkillPackageDescriptor {
  return {
    schemaVersion: 1,
    packageKey: "project::/workspace/demo::drawio::project-sequence",
    id: "project-sequence",
    tool: "drawio",
    name: "Project Sequence",
    version: "1.0.0",
    description: "Project-level draw.io skill",
    enabled: true,
    triggers: {
      keywords: ["sequence"],
      intents: [],
      mode: ["new", "modify"],
      inputSources: [],
      priority: 80
    },
    guidance: {
      generate: [],
      repair: []
    },
    libraries: ["flowchart"],
    rules: [],
    output: {
      preferVisibleLabels: true,
      fallbackToStandardShapes: true
    },
    examples: [],
    source: "project",
    readOnly: true,
    format: "agent-skill-v1",
    entryFile: "SKILL.md",
    trusted: false,
    trustRequired: true,
    shadowedBy: null,
    workspaceRoot: "/workspace/demo",
    loadError: null,
    ...overrides
  };
}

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
        sources: Array.isArray(options.sources)
          ? options.sources.map((source: Record<string, unknown>) => ({
              id: String(source.id ?? "default"),
              name: String(source.name ?? "Default Source"),
              baseUrl: String(source.baseUrl ?? ""),
              model: String(source.model ?? ""),
              runtimeProfile: String(source.runtimeProfile ?? "auto"),
              tokenConfigured: !options.clearToken,
              runtimeDiagnostics: null
            }))
          : baseSnapshot.sources,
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

  it("allows adding and selecting multiple AI sources", async () => {
    const uiStore = useUiStore();
    uiStore.setLastSettingsSection("ai-connection");

    const wrapper = mountSettingsPanel();
    await wrapper.setProps({
      modelValue: true,
      "onUpdate:modelValue": () => {}
    });
    await flushPromises();

    const addSourceButton = wrapper.findAll("button").find((button) => button.text() === "Add source");
    expect(addSourceButton).toBeTruthy();
    await addSourceButton!.trigger("click");
    await flushPromises();

    const aiStore = useAiStore();
    expect(aiStore.draftSettings.sources).toHaveLength(2);
    expect(aiStore.draftSettings.selectedSourceId).toBe(aiStore.draftSettings.sources[1].id);

    const sourceSelect = wrapper.findAll("select")[0];
    expect(sourceSelect.findAll("option")).toHaveLength(2);
    expect(wrapper.text()).toContain("Editing inactive source");
  });

  it("shows truthful runtime diagnostics in the AI connection section", async () => {
    window.__MERMAID_TOOL_DESKTOP_API__ = {
      loadAiSettings: vi.fn(async () => ({
        ...baseSnapshot,
        runtimeProfile: "structured_json",
        runtimeDiagnostics: {
          requestedRuntimeProfile: "structured_json",
          effectiveRuntimeProfile: "text_only",
          providerAdapter: "legacy_text",
          runtimeFallbackReason: "Provider only supports text responses for this model."
        }
      })),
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

    expect(wrapper.text()).toContain(
      "Structured JSON and Native Tools are request preferences for now."
    );
    expect(wrapper.text()).toContain(
      "requested: structured_json · effective: text_only · adapter: legacy_text"
    );
    expect(wrapper.text()).toContain(
      "Provider only supports text responses for this model."
    );
  });

  it("surfaces workspace trust gating and read-only project skills in the AI skills section", async () => {
    const uiStore = useUiStore();
    uiStore.setLastSettingsSection("ai-skills");

    const aiStore = useAiStore();
    vi.spyOn(aiStore, "refreshCapabilityCatalog").mockImplementation(async () => {
      aiStore.workspaceCapabilityTrustStatus = {
        workspaceRoot: "/workspace/demo",
        trusted: false,
        trustRequired: true,
        flowdeskDiscovered: true,
        hasWorkspaceRules: true,
        projectSkillCount: 1
      };
      aiStore.skillPackages = [createSkill()];
    });
    vi.spyOn(aiStore, "setWorkspaceCapabilityTrust").mockImplementation(async () => {
      aiStore.workspaceCapabilityTrustStatus = {
        workspaceRoot: "/workspace/demo",
        trusted: true,
        trustRequired: false,
        flowdeskDiscovered: true,
        hasWorkspaceRules: true,
        projectSkillCount: 1
      };
      aiStore.skillPackages = [
        createSkill({
          trusted: true,
          trustRequired: false
        })
      ];
      return aiStore.workspaceCapabilityTrustStatus;
    });

    const wrapper = mountSettingsPanel();
    await wrapper.setProps({
      modelValue: true,
      "onUpdate:modelValue": () => {}
    });
    await flushPromises();

    expect(wrapper.text()).toContain("Workspace Skills Detected");
    expect(wrapper.text()).toContain("/workspace/demo");
    expect(wrapper.text()).toContain("Workspace rules detected");
    expect(wrapper.text()).toContain("Trust Workspace");
    expect(wrapper.text()).toContain("project");
    expect(wrapper.text()).toContain(
      "Trust required before this workspace skill can participate in runtime resolution."
    );

    const trustButton = wrapper.findAll("button").find((button) => button.text() === "Trust Workspace");
    expect(trustButton).toBeTruthy();
    await trustButton!.trigger("click");
    await flushPromises();

    expect(aiStore.setWorkspaceCapabilityTrust).toHaveBeenCalledWith(true);
    expect(wrapper.text()).toContain(
      "Workspace rules and project skills are now trusted for this root."
    );
    expect(wrapper.text()).toContain("Workspace Skills Trusted");
    expect(wrapper.text()).toContain("Read only");
  });

  it("creates a custom local skill directly from the settings panel", async () => {
    const uiStore = useUiStore();
    uiStore.setLastSettingsSection("ai-skills");

    const aiStore = useAiStore();
    vi.spyOn(aiStore, "refreshCapabilityCatalog").mockImplementation(async () => {
      aiStore.shapeLibraryPacks = [
        {
          id: "flowchart",
          tool: "drawio"
        } as any
      ];
      aiStore.skillPackages = [];
    });
    const createCapabilitySkill = vi.spyOn(aiStore, "createCapabilitySkill").mockResolvedValue(
      createSkill({
        packageKey: "local::drawio::order-approval-flow",
        id: "order-approval-flow",
        name: "Order Approval Flow",
        description: "Use when the task is an order approval workflow in draw.io.",
        source: "local",
        readOnly: false,
        trusted: true,
        trustRequired: false
      })
    );

    const wrapper = mountSettingsPanel();
    await wrapper.setProps({
      modelValue: true,
      "onUpdate:modelValue": () => {}
    });
    await flushPromises();

    const newSkillButton = wrapper.findAll("button").find((button) => button.text() === "New Skill");
    expect(newSkillButton).toBeTruthy();
    await newSkillButton!.trigger("click");
    await flushPromises();

    await wrapper.get('input[placeholder="Order Approval Flow"]').setValue("Order Approval Flow");
    await wrapper
      .get('textarea[placeholder="Use when the task is an order approval workflow in draw.io."]')
      .setValue("Use when the task is an order approval workflow in draw.io.");
    await wrapper
      .get('textarea[placeholder="workflow, approval, flowchart"]')
      .setValue("workflow, approval");
    await wrapper
      .get('textarea[placeholder^="1. Prefer rounded rectangles for tasks."]')
      .setValue("1. Prefer rounded rectangles for tasks.\n2. Keep approval and rejection branches readable.");

    const createButton = wrapper.findAll("button").find((button) => button.text() === "Create Skill");
    expect(createButton).toBeTruthy();
    await createButton!.trigger("click");
    await flushPromises();

    expect(createCapabilitySkill).toHaveBeenCalledWith({
      id: "order-approval-flow",
      name: "Order Approval Flow",
      description: "Use when the task is an order approval workflow in draw.io.",
      tool: "drawio",
      kind: "domain",
      keywords: ["workflow", "approval"],
      mode: ["new", "modify"],
      inputSources: ["text"],
      priority: 80,
      libraries: ["flowchart"],
      generateGuidance: [],
      repairGuidance: [],
      rules: [],
      examples: [],
      workflow: "1. Prefer rounded rectangles for tasks.\n2. Keep approval and rejection branches readable."
    });
    expect(wrapper.text()).toContain("Skill package created.");
  });
});
