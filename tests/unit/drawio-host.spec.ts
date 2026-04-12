import {
  buildDrawioEditorUrl,
  createDrawioHost,
  normalizeDrawioEmbedLanguage
} from "@/drawio/drawio-host.js";

async function flushHostTasks(count = 8) {
  for (let index = 0; index < count; index += 1) {
    await Promise.resolve();
  }
}

describe("drawio host exports", () => {
  it("builds draw.io iframe urls with a single shell protocol for chrome policy and cache revs", () => {
    const url = new URL(
      buildDrawioEditorUrl(undefined, {
        embedLanguage: normalizeDrawioEmbedLanguage("zh-CN")
      }),
      "http://localhost"
    );

    expect(url.searchParams.get("ui")).toBe("min");
    expect(url.searchParams.get("toolbar")).toBe("0");
    expect(url.searchParams.get("embedProfile")).toBe("mermaid-shell-v1");
    expect(url.searchParams.get("embedRev")).toBe("2026-04-12-shell-v11");
    expect(url.searchParams.get("embedChromePolicy")).toBe("outer-zoom-only");
    expect(url.searchParams.get("embedLanguage")).toBe("zh");
  });

  it("pushes outer language updates into the live draw.io iframe without reading inner changes back", () => {
    const mountNode = document.createElement("div");
    const host = createDrawioHost({ mountNode, language: "en" }) as any;
    const postMessage = vi.fn();
    const contentWindow = { postMessage };

    host.ready = true;
    host.iframe = {
      contentWindow,
      remove: vi.fn()
    };

    host.setLanguage("zh-CN");

    expect(postMessage).toHaveBeenCalledWith(
      JSON.stringify({
        action: "mermaidLanguage",
        language: "zh"
      }),
      "*"
    );
  });

  it("requests svg exports as text and resolves the returned markup", async () => {
    const mountNode = document.createElement("div");
    const host = createDrawioHost({ mountNode }) as any;
    const postMessage = vi.fn();
    const contentWindow = { postMessage };

    host.ready = true;
    host.iframe = {
      contentWindow,
      remove: vi.fn()
    };

    const exportPromise = host.exportAsset({ format: "svg" });
    await flushHostTasks();

    expect(postMessage).toHaveBeenCalledWith(
      JSON.stringify({
        action: "export",
        format: "svg",
        asText: true
      }),
      "*"
    );

    host.handleWindowMessage({
      source: contentWindow,
      data: JSON.stringify({
        event: "export",
        data: "<svg viewBox=\"0 0 10 10\"></svg>"
      })
    });

    await expect(exportPromise).resolves.toBe("<svg viewBox=\"0 0 10 10\"></svg>");
  });

  it("normalizes raw png export payloads into data urls", async () => {
    const mountNode = document.createElement("div");
    const host = createDrawioHost({ mountNode }) as any;
    const postMessage = vi.fn();
    const contentWindow = { postMessage };

    host.ready = true;
    host.iframe = {
      contentWindow,
      remove: vi.fn()
    };

    const exportPromise = host.exportAsset({ format: "png" });
    await flushHostTasks();

    expect(postMessage).toHaveBeenCalledWith(
      JSON.stringify({
        action: "export",
        format: "png"
      }),
      "*"
    );

    host.handleWindowMessage({
      source: contentWindow,
      data: JSON.stringify({
        event: "export",
        data: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB"
      })
    });

    await expect(exportPromise).resolves.toBe(
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB"
    );
  });

  it("passes an explicit scale through png exports", async () => {
    const mountNode = document.createElement("div");
    const host = createDrawioHost({ mountNode }) as any;
    const postMessage = vi.fn();
    const contentWindow = { postMessage };

    host.ready = true;
    host.iframe = {
      contentWindow,
      remove: vi.fn()
    };

    const exportPromise = host.exportAsset({ format: "png", scale: 3 });
    await flushHostTasks();

    expect(postMessage).toHaveBeenCalledWith(
      JSON.stringify({
        action: "export",
        format: "png",
        scale: 3
      }),
      "*"
    );

    host.handleWindowMessage({
      source: contentWindow,
      data: JSON.stringify({
        event: "export",
        data: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB"
      })
    });

    await expect(exportPromise).resolves.toBe(
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB"
    );
  });

  it("routes shapes and format toggles through mermaid shell commands", async () => {
    const mountNode = document.createElement("div");
    const host = createDrawioHost({ mountNode }) as any;
    const postMessage = vi.fn();
    const contentWindow = { postMessage };

    host.ready = true;
    host.iframe = {
      contentWindow,
      remove: vi.fn()
    };

    await host.toggleShapesPanel();
    await host.toggleFormatPanel();

    expect(postMessage).toHaveBeenNthCalledWith(
      1,
      JSON.stringify({
        action: "mermaidCommand",
        command: "toggleShapes"
      }),
      "*"
    );
    expect(postMessage).toHaveBeenNthCalledWith(
      2,
      JSON.stringify({
        action: "mermaidCommand",
        command: "toggleFormat"
      }),
      "*"
    );
  });

  it("resolves the first document open as soon as draw.io loads and reveals the iframe then", async () => {
    const mountNode = document.createElement("div");
    mountNode.hidden = true;
    const host = createDrawioHost({ mountNode }) as any;
    const postMessage = vi.fn();
    const contentWindow = { postMessage };
    const iframe = {
      contentWindow,
      remove: vi.fn(),
      style: {}
    };

    host.ready = true;
    host.chromeReady = false;
    host.iframe = iframe;
    host.updateIframeVisibility(false);

    let resolved = false;
    const openPromise = host.openDocument({
      filePath: "/ws/architecture.drawio",
      xml: "<mxfile/>",
      title: "architecture.drawio"
    }).then(() => {
      resolved = true;
    });

    await flushHostTasks();

    expect(mountNode.hidden).toBe(false);
    expect(iframe.style.visibility).toBe("hidden");
    expect(postMessage).toHaveBeenNthCalledWith(
      1,
      JSON.stringify({
        action: "mermaidLayout",
        safeInsetLeft: 0,
        safeInsetRight: 0,
        railWidth: 12
      }),
      "*"
    );
    expect(postMessage).toHaveBeenNthCalledWith(
      2,
      JSON.stringify({
        action: "load",
        xml: "<mxfile/>",
        autosave: "1",
        title: "architecture.drawio",
        noSaveBtn: "1",
        noExitBtn: "1",
        saveAndExit: "0",
        modified: "0"
      }),
      "*"
    );

    host.handleWindowMessage({
      source: contentWindow,
      data: JSON.stringify({
        event: "load"
      })
    });

    await openPromise;

    expect(resolved).toBe(true);
    expect(iframe.style.visibility).toBe("visible");
  });

  it("treats the narrow semantic shell as chrome-ready even when draw.io omits docked side panels", async () => {
    const mountNode = document.createElement("div");
    const host = createDrawioHost({ mountNode }) as any;
    const iframeDocument = document.implementation.createHTMLDocument("drawio");
    iframeDocument.body.className = "geEditor geEmbed geSimple geMinimal";
    iframeDocument.body.innerHTML = `
      <div class="geMenubarContainer">
        <button data-mermaid-role="toolbar-menu" type="button">Menu</button>
        <button data-mermaid-role="toolbar-insert" type="button">Insert</button>
      </div>
      <div class="geDiagramContainer"></div>
    `;
    const postMessage = vi.fn();
    const contentWindow = {
      postMessage,
      document: iframeDocument,
      innerWidth: 820
    };

    host.ready = true;
    host.chromeReady = false;
    host.iframe = {
      contentWindow,
      remove: vi.fn(),
      style: {}
    };

    await expect(host.waitForChromeReady()).resolves.toBeUndefined();
    expect(host.chromeReady).toBe(true);
    expect(host.iframe.style.visibility).toBe("visible");
  });

  it("allows preview xml replacement without waiting for chrome-ready when requested", async () => {
    const mountNode = document.createElement("div");
    const host = createDrawioHost({ mountNode }) as any;
    const postMessage = vi.fn();
    const contentWindow = { postMessage };

    host.ready = true;
    host.chromeReady = false;
    host.iframe = {
      contentWindow,
      remove: vi.fn(),
      style: {}
    };

    const replacePromise = host.replaceXml({
      xml: "<mxfile><diagram id=\"page-1\" name=\"Page-1\"/></mxfile>",
      title: "preview.drawio",
      waitForChromeReady: false
    });

    await flushHostTasks();

    expect(postMessage).toHaveBeenNthCalledWith(
      1,
      JSON.stringify({
        action: "mermaidLayout",
        safeInsetLeft: 0,
        safeInsetRight: 0,
        railWidth: 12
      }),
      "*"
    );
    expect(postMessage).toHaveBeenNthCalledWith(
      2,
      JSON.stringify({
        action: "load",
        xml: "<mxfile><diagram id=\"page-1\" name=\"Page-1\"/></mxfile>",
        autosave: "1",
        title: "preview.drawio",
        noSaveBtn: "1",
        noExitBtn: "1",
        saveAndExit: "0",
        modified: "0"
      }),
      "*"
    );

    host.handleWindowMessage({
      source: contentWindow,
      data: JSON.stringify({
        event: "load"
      })
    });

    await expect(replacePromise).resolves.toBeUndefined();
  });

  it("queues AI preview replacement behind the initial draw.io open instead of interrupting the first document load", async () => {
    const mountNode = document.createElement("div");
    mountNode.hidden = true;
    const host = createDrawioHost({ mountNode }) as any;
    const postMessage = vi.fn();
    const contentWindow = { postMessage };
    const iframe = {
      contentWindow,
      remove: vi.fn(),
      style: {}
    };

    host.ready = true;
    host.chromeReady = false;
    host.iframe = iframe;
    host.updateIframeVisibility(false);

    const openPromise = host.openDocument({
      filePath: "/ws/board.drawio",
      xml: "<mxfile><diagram id=\"page-1\" name=\"Page-1\"/></mxfile>",
      title: "board.drawio"
    });
    await flushHostTasks();

    const replacePromise = host.replaceXml({
      xml: "<mxfile><diagram id=\"page-2\" name=\"AI\"/></mxfile>",
      title: "board.drawio",
      waitForChromeReady: false
    });
    await flushHostTasks();

    expect(postMessage).toHaveBeenCalledTimes(2);
    expect(postMessage).toHaveBeenNthCalledWith(
      2,
      JSON.stringify({
        action: "load",
        xml: "<mxfile><diagram id=\"page-1\" name=\"Page-1\"/></mxfile>",
        autosave: "1",
        title: "board.drawio",
        noSaveBtn: "1",
        noExitBtn: "1",
        saveAndExit: "0",
        modified: "0"
      }),
      "*"
    );

    host.handleWindowMessage({
      source: contentWindow,
      data: JSON.stringify({
        event: "load"
      })
    });
    await flushHostTasks();
    await expect(openPromise).resolves.toBeUndefined();
    await flushHostTasks();

    expect(postMessage).toHaveBeenCalledTimes(4);
    expect(postMessage).toHaveBeenNthCalledWith(
      4,
      JSON.stringify({
        action: "load",
        xml: "<mxfile><diagram id=\"page-2\" name=\"AI\"/></mxfile>",
        autosave: "1",
        title: "board.drawio",
        noSaveBtn: "1",
        noExitBtn: "1",
        saveAndExit: "0",
        modified: "0"
      }),
      "*"
    );

    host.handleWindowMessage({
      source: contentWindow,
      data: JSON.stringify({
        event: "load"
      })
    });

    await expect(replacePromise).resolves.toBeUndefined();
  });

  it("waits for the pending document sync before sending draw.io panel toggle commands", async () => {
    const mountNode = document.createElement("div");
    const host = createDrawioHost({ mountNode }) as any;
    const postMessage = vi.fn();
    const contentWindow = { postMessage };

    host.ready = true;
    host.chromeReady = false;
    host.iframe = {
      contentWindow,
      remove: vi.fn(),
      style: {}
    };

    const openPromise = host.openDocument({
      filePath: "/ws/board.drawio",
      xml: "<mxfile><diagram id=\"page-1\" name=\"Page-1\"/></mxfile>",
      title: "board.drawio"
    });
    await flushHostTasks();

    const togglePromise = host.toggleShapesPanel();
    await flushHostTasks();

    expect(postMessage).toHaveBeenCalledTimes(2);

    host.handleWindowMessage({
      source: contentWindow,
      data: JSON.stringify({
        event: "load"
      })
    });
    await flushHostTasks();

    await expect(openPromise).resolves.toBeUndefined();
    await flushHostTasks();

    await expect(openPromise).resolves.toBeUndefined();
    await expect(togglePromise).resolves.toBeUndefined();

    expect(postMessage).toHaveBeenNthCalledWith(
      3,
      JSON.stringify({
        action: "mermaidCommand",
        command: "toggleShapes"
      }),
      "*"
    );
  });

  it("waits for the pending document sync before requesting draw.io menu models", async () => {
    const mountNode = document.createElement("div");
    const host = createDrawioHost({ mountNode }) as any;
    const postMessage = vi.fn();
    const contentWindow = { postMessage };

    host.ready = true;
    host.chromeReady = false;
    host.iframe = {
      contentWindow,
      remove: vi.fn(),
      style: {}
    };

    const openPromise = host.openDocument({
      filePath: "/ws/board.drawio",
      xml: "<mxfile><diagram id=\"page-1\" name=\"Page-1\"/></mxfile>",
      title: "board.drawio"
    });
    await flushHostTasks();

    const menuPromise = host.fetchMenuModel("diagram");
    await flushHostTasks();

    expect(postMessage).toHaveBeenCalledTimes(2);

    host.handleWindowMessage({
      source: contentWindow,
      data: JSON.stringify({
        event: "load"
      })
    });
    await flushHostTasks();

    await expect(openPromise).resolves.toBeUndefined();
    await flushHostTasks();

    expect(postMessage).toHaveBeenNthCalledWith(
      3,
      JSON.stringify({
        action: "mermaidMenuRequest",
        requestId: "menu-1",
        menuId: "diagram"
      }),
      "*"
    );

    host.handleWindowMessage({
      source: contentWindow,
      data: JSON.stringify({
        event: "mermaidMenuModel",
        requestId: "menu-1",
        menuId: "diagram",
        items: []
      })
    });

    await expect(menuPromise).resolves.toEqual([]);
  });

  it("requests menu models through the iframe bridge and resolves the returned tree", async () => {
    const mountNode = document.createElement("div");
    const host = createDrawioHost({ mountNode }) as any;
    const postMessage = vi.fn();
    const contentWindow = { postMessage };

    host.ready = true;
    host.iframe = {
      contentWindow,
      remove: vi.fn()
    };

    const menuPromise = host.fetchMenuModel("diagram");
    await flushHostTasks();

    expect(postMessage).toHaveBeenCalledWith(
      JSON.stringify({
        action: "mermaidMenuRequest",
        requestId: "menu-1",
        menuId: "diagram"
      }),
      "*"
    );

    host.handleWindowMessage({
      source: contentWindow,
      data: JSON.stringify({
        event: "mermaidMenuModel",
        requestId: "menu-1",
        menuId: "diagram",
        items: [
          {
            kind: "item",
            label: "Format",
            commandId: "mermaid-menu-1",
            enabled: true,
            checked: true,
            shortcut: "Ctrl+Shift+P"
          },
          {
            kind: "separator"
          },
          {
            kind: "submenu",
            label: "Help",
            enabled: true,
            children: [
              {
                kind: "item",
                label: "About",
                commandId: "mermaid-menu-2",
                enabled: true,
                checked: false,
                shortcut: null
              }
            ]
          }
        ]
      })
    });

    await expect(menuPromise).resolves.toEqual([
      {
        kind: "item",
        label: "Format",
        commandId: "mermaid-menu-1",
        enabled: true,
        checked: true,
        shortcut: "Ctrl+Shift+P"
      },
      {
        kind: "separator"
      },
      {
        kind: "submenu",
        label: "Help",
        enabled: true,
        shortcut: null,
        children: [
          {
            kind: "item",
            label: "About",
            commandId: "mermaid-menu-2",
            enabled: true,
            checked: false,
            shortcut: null
          }
        ]
      }
    ]);
  });

  it("sends explicit host menu command invocations into the iframe", async () => {
    const mountNode = document.createElement("div");
    const host = createDrawioHost({ mountNode }) as any;
    const postMessage = vi.fn();
    const contentWindow = { postMessage };

    host.ready = true;
    host.iframe = {
      contentWindow,
      remove: vi.fn()
    };

    await host.invokeMenuEntry("mermaid-menu-7");

    expect(postMessage).toHaveBeenCalledWith(
      JSON.stringify({
        action: "mermaidMenuInvoke",
        commandId: "mermaid-menu-7"
      }),
      "*"
    );
  });
});
