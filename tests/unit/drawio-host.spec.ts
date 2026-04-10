import {
  buildDrawioEditorUrl,
  createDrawioHost,
  normalizeDrawioEmbedLanguage
} from "@/drawio/drawio-host.js";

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
    expect(url.searchParams.get("embedRev")).toBe("2026-04-06-shell-v7");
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

  it("ignores transient unknownMessage errors for mermaid shell language sync", () => {
    const mountNode = document.createElement("div");
    const onError = vi.fn();
    const host = createDrawioHost({ mountNode, language: "en", onError }) as any;
    const readyReject = vi.fn();
    const contentWindow = {};

    host.iframe = {
      contentWindow,
      remove: vi.fn()
    };
    host.readyReject = readyReject;

    host.handleWindowMessage({
      source: contentWindow,
      data: JSON.stringify({
        error: "unknownMessage",
        data: JSON.stringify({
          action: "mermaidLanguage",
          language: "zh"
        })
      })
    });

    expect(readyReject).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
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
    await Promise.resolve();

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
    await Promise.resolve();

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
    await Promise.resolve();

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
    await Promise.resolve();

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
