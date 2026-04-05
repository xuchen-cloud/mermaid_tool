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
    destroy: ReturnType<typeof vi.fn>;
    resize: ReturnType<typeof vi.fn>;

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
      this.execCommand = vi.fn();
      this.setFullData = vi.fn();
      this.destroy = vi.fn();
      this.resize = vi.fn();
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
});
