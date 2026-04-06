const mindMapModuleMock = vi.hoisted(() => {
  const state: {
    instance: any;
  } = {
    instance: null
  };

  class MockMindMap {
    static markdown: unknown = null;
    static usePlugin = vi.fn();
    static hasPlugin = vi.fn(() => -1);

    opt: Record<string, any>;
    renderer: Record<string, any>;
    richText: Record<string, any> | null;
    eventHandlers: Map<string, Function[]>;
    execCommand: ReturnType<typeof vi.fn>;
    setFullData: ReturnType<typeof vi.fn>;
    setTheme: ReturnType<typeof vi.fn>;
    getTheme: ReturnType<typeof vi.fn>;
    setThemeConfig: ReturnType<typeof vi.fn>;
    getCustomThemeConfig: ReturnType<typeof vi.fn>;
    setLayout: ReturnType<typeof vi.fn>;
    getData: ReturnType<typeof vi.fn>;
    destroy: ReturnType<typeof vi.fn>;
    resize: ReturnType<typeof vi.fn>;
    clearDraw: ReturnType<typeof vi.fn>;
    render: ReturnType<typeof vi.fn>;

    constructor(options: Record<string, any>) {
      this.opt = options;
      this.eventHandlers = new Map();
      this.renderer = {
        activeNodeList: [],
        textEdit: {
          isShowTextEdit: vi.fn(() => false),
          hideEditTextBox: vi.fn(),
          show: vi.fn(),
          textEditNode: null
        }
      };
      this.richText = null;
      this.opt.theme = options.theme ?? "default";
      this.opt.themeConfig = options.themeConfig ?? {};
      this.opt.layout = options.layout ?? "mindMap";
      this.opt.data = options.data;
      this.execCommand = vi.fn();
      this.setFullData = vi.fn((nextData: Record<string, any>) => {
        this.opt.data = nextData.root ?? nextData.data ?? this.opt.data;
        this.opt.layout = nextData.layout ?? this.opt.layout;
        this.opt.theme = nextData.theme?.template ?? this.opt.theme;
        this.opt.themeConfig = nextData.theme?.config ?? this.opt.themeConfig;
      });
      this.setTheme = vi.fn((theme: string) => {
        this.opt.theme = theme;
      });
      this.getTheme = vi.fn(() => this.opt.theme);
      this.setThemeConfig = vi.fn((themeConfig: Record<string, any>) => {
        this.opt.themeConfig = themeConfig;
      });
      this.getCustomThemeConfig = vi.fn(() => this.opt.themeConfig);
      this.setLayout = vi.fn((layout: string) => {
        this.opt.layout = layout;
      });
      this.getData = vi.fn((withConfig?: boolean) => {
        if (!withConfig) {
          return this.opt.data;
        }

        return {
          root: this.opt.data,
          layout: this.opt.layout,
          theme: {
            template: this.opt.theme,
            config: this.opt.themeConfig
          },
          view: {}
        };
      });
      this.execCommand = vi.fn();
      this.destroy = vi.fn();
      this.resize = vi.fn();
      this.clearDraw = vi.fn();
      this.render = vi.fn();
      state.instance = this;
    }

    on(event: string, handler: Function) {
      const handlers = this.eventHandlers.get(event) ?? [];
      handlers.push(handler);
      this.eventHandlers.set(event, handlers);
    }
  }

  return {
    state,
    MockMindMap
  };
});

vi.mock("simple-mind-map", () => ({
  default: mindMapModuleMock.MockMindMap
}));

vi.mock("simple-mind-map/src/plugins/Drag.js", () => ({ default: {} }));
vi.mock("simple-mind-map/src/plugins/Export.js", () => ({ default: {} }));
vi.mock("simple-mind-map/src/plugins/KeyboardNavigation.js", () => ({ default: {} }));
vi.mock("simple-mind-map/src/plugins/Scrollbar.js", () => ({ default: {} }));
vi.mock("simple-mind-map/src/plugins/Select.js", () => ({ default: {} }));
vi.mock("simple-mind-map/src/plugins/TouchEvent.js", () => ({ default: {} }));
vi.mock("simple-mind-map/src/parse/markdown.js", () => ({ default: {} }));

import { createSimpleMindMapHost } from "@/mindmap/simple-mind-map-host.js";

describe("createSimpleMindMapHost", () => {
  beforeEach(() => {
    mindMapModuleMock.state.instance = null;
  });

  it("submits text edit and inserts a sibling when Enter is pressed in the edit box", async () => {
    const mountNode = document.createElement("div");
    document.body.appendChild(mountNode);

    const host = createSimpleMindMapHost({ mountNode });
    await host.openDocument({
      filePath: "/ws/map.mindmap",
      document: {
        root: {
          data: {
            text: "Root"
          },
          children: []
        }
      }
    });

    const instance = mindMapModuleMock.state.instance;
    const textEditNode = document.createElement("div");
    textEditNode.setAttribute("contenteditable", "true");
    mountNode.appendChild(textEditNode);

    instance.renderer.activeNodeList = [{ isRoot: false, isGeneralization: false }];
    instance.renderer.textEdit.isShowTextEdit.mockReturnValue(true);
    instance.renderer.textEdit.textEditNode = textEditNode;

    const event = new KeyboardEvent("keydown", {
      key: "Enter",
      code: "Enter",
      bubbles: true,
      cancelable: true
    });

    textEditNode.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
    expect(instance.renderer.textEdit.hideEditTextBox).toHaveBeenCalled();
    expect(instance.execCommand).toHaveBeenCalledWith("INSERT_NODE");

    host.destroy();
  });

  it("builds inspector snapshots and updates theme/layout through host helpers", async () => {
    const mountNode = document.createElement("div");
    document.body.appendChild(mountNode);

    const host = createSimpleMindMapHost({
      mountNode,
      resolveThemeDefaults() {
        return {
          template: "default",
          config: {
            backgroundColor: "#f6fbff",
            lineColor: "#4f8ff7",
            second: {
              fillColor: "#ffffff",
              color: "#1f3b67"
            }
          }
        };
      }
    });

    await host.openDocument({
      filePath: "/ws/map.mindmap",
      document: {
        root: {
          data: {
            text: "Root"
          },
          children: [
            {
              data: {
                text: "Branch"
              },
              children: []
            }
          ]
        }
      }
    });

    const instance = mindMapModuleMock.state.instance;
    const rootNode = { isRoot: true, parent: null, nodeData: { children: [] }, getData: vi.fn(() => "Root") };
    const secondNode = {
      isRoot: false,
      parent: rootNode,
      nodeData: { children: [] },
      getData: vi.fn((key: string) => (key === "text" ? "Branch" : true))
    };

    instance.renderer.activeNodeList = [secondNode];

    expect(host.getSelectionScope()).toBe("second");
    expect(host.getInspectorSnapshot()).toEqual(
      expect.objectContaining({
        context: expect.objectContaining({
          scope: "second",
          titleKey: "mindmap.inspector.scope.second"
        }),
        theme: expect.objectContaining({
          backgroundColor: "#f6fbff",
          lineColor: "#4f8ff7",
          second: expect.objectContaining({
            fillColor: "#ffffff",
            color: "#1f3b67"
          })
        })
      })
    );

    expect(host.updateThemeSection("second", { fillColor: "#123456", borderWidth: 2 })).toBe(true);
    expect(instance.setThemeConfig).toHaveBeenCalledWith(
      expect.objectContaining({
        second: expect.objectContaining({
          fillColor: "#123456",
          borderWidth: 2
        })
      })
    );

    expect(host.updateLayout("organizationStructure")).toBe(true);
    expect(instance.setLayout).toHaveBeenCalledWith("organizationStructure");
    expect(instance.setThemeConfig).toHaveBeenCalledTimes(1);

    host.destroy();
  });
});
