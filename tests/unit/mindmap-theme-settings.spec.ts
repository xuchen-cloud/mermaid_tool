import {
  mergeMindmapThemeSection,
  replaceMindmapThemePreset,
  resolveMindmapThemeConfig
} from "@/mindmap/theme-presets";
import { createPinia, setActivePinia } from "pinia";

import { storageKeys } from "@/services/storage";
import { useAppStore } from "@/stores/app";
import { useDocumentStore } from "@/stores/document";
import { useEditorStore } from "@/stores/editor";

describe("mindmap theme settings", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  it("persists the selected preset and applies it to the active mindmap host", () => {
    const documentStore = useDocumentStore();
    Object.assign(documentStore.snapshot, {
      kind: "mindmap-file",
      path: "/ws/map.mindmap",
      source: '{\n  "root": {\n    "data": {\n      "text": "Root"\n    },\n    "children": []\n  }\n}\n',
      dirty: false
    });

    const editorStore = useEditorStore();
    const applyTheme = vi.fn();
    editorStore.registerMindmapHost({
      applyTheme
    });

    const appStore = useAppStore();
    appStore.applyMindmapThemePreset("sunset");

    expect(appStore.mindmapThemePreset).toBe("sunset");
    expect(window.localStorage.getItem(storageKeys.mindmapThemePreset)).toBe("sunset");
    expect(applyTheme).toHaveBeenCalledWith({
      template: "default",
      config: expect.objectContaining({
        backgroundColor: "#fff8f1",
        lineColor: "#f97316"
      })
    });
  });

  it("fills in the stored preset when a mindmap document has no saved theme", () => {
    const appStore = useAppStore();
    appStore.applyMindmapThemePreset("graphite");

    expect(
      appStore.resolveMindmapDocumentTheme({
        root: {
          data: {
            text: "Root"
          },
          children: []
        }
      })
    ).toEqual({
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
        config: expect.objectContaining({
          backgroundColor: "#f5f5f4",
          lineColor: "#57534e",
          lineStyle: "straight"
        })
      }
    });
  });

  it("keeps a document's own theme when one is already saved", () => {
    const appStore = useAppStore();
    appStore.applyMindmapThemePreset("ocean");

    expect(
      appStore.resolveMindmapDocumentTheme({
        root: {
          data: {
            text: "Root"
          },
          children: []
        },
        theme: {
          template: "default",
          config: {
            backgroundColor: "#111111"
          }
        }
      })
    ).toEqual({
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
        config: {
          backgroundColor: "#111111"
        }
      }
    });
  });

  it("updates only the targeted theme section when merging inspector edits", () => {
    expect(
      mergeMindmapThemeSection(
        {
          root: {
            data: {
              text: "Root"
            },
            children: []
          },
          theme: {
            template: "default",
            config: {
              backgroundColor: "#ffffff",
              second: {
                fillColor: "#eeeeee",
                borderWidth: 1
              }
            }
          }
        },
        "second",
        {
          fillColor: "#123456"
        }
      )
    ).toEqual(
      expect.objectContaining({
        theme: {
          template: "default",
          config: {
            backgroundColor: "#ffffff",
            second: {
              fillColor: "#123456",
              borderWidth: 1
            }
          }
        }
      })
    );
  });

  it("replaces saved overrides when a preset is force-applied again", () => {
    expect(
      replaceMindmapThemePreset(
        {
          root: {
            data: {
              text: "Root"
            },
            children: []
          },
          theme: {
            template: "default",
            config: {
              backgroundColor: "#111111",
              root: {
                fillColor: "#222222"
              }
            }
          }
        },
        "sunset"
      )
    ).toEqual(
      expect.objectContaining({
        theme: {
          template: "default",
          config: expect.objectContaining({
            backgroundColor: "#fff8f1",
            lineColor: "#f97316",
            root: expect.objectContaining({
              fillColor: "#ea580c"
            })
          })
        }
      })
    );
  });

  it("resolves inspector defaults from the preset even when the document only stores partial config", () => {
    expect(
      resolveMindmapThemeConfig(
        {
          second: {
            fillColor: "#ffffff"
          }
        },
        "ocean"
      )
    ).toEqual(
      expect.objectContaining({
        backgroundColor: "#f6fbff",
        lineColor: "#4f8ff7",
        root: expect.objectContaining({
          fontSize: 16
        }),
        second: expect.objectContaining({
          fillColor: "#ffffff",
          borderWidth: 1
        }),
        node: expect.objectContaining({
          fontSize: 14
        })
      })
    );
  });

  it("persists the default layout and line style and applies them to the active mindmap host", () => {
    const documentStore = useDocumentStore();
    Object.assign(documentStore.snapshot, {
      kind: "mindmap-file",
      path: "/ws/map.mindmap",
      source: '{\n  "root": {\n    "data": {\n      "text": "Root"\n    },\n    "children": []\n  }\n}\n',
      dirty: false
    });

    const editorStore = useEditorStore();
    const updateLayout = vi.fn();
    const updateThemeSection = vi.fn();
    editorStore.registerMindmapHost({
      updateLayout,
      updateThemeSection
    });

    const appStore = useAppStore();
    appStore.applyMindmapDefaultLayout("organizationStructure");
    appStore.applyMindmapDefaultLineStyle("curve");

    expect(appStore.mindmapDefaultLayout).toBe("organizationStructure");
    expect(appStore.mindmapDefaultLineStyle).toBe("straight");
    expect(window.localStorage.getItem(storageKeys.mindmapDefaultLayout)).toBe(
      "organizationStructure"
    );
    expect(window.localStorage.getItem(storageKeys.mindmapDefaultLineStyle)).toBe(
      "straight"
    );
    expect(updateLayout).toHaveBeenCalledWith("organizationStructure");
    expect(updateThemeSection).toHaveBeenCalledWith("canvas", {
      lineStyle: "straight"
    });
  });
});
