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
          lineColor: "#57534e"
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
});
