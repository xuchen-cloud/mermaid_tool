import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const rootPath = "/workspace";
    const files = new Map<
      string,
      {
        kind: "file" | "directory";
        fileType?: "mermaid";
        text?: string;
        createdAt: number;
        updatedAt: number;
      }
    >([
      [rootPath, { kind: "directory", createdAt: 1, updatedAt: 1 }],
      [
        `${rootPath}/diagram.mmd`,
        {
          kind: "file",
          fileType: "mermaid",
          text: [
            "flowchart TD",
            "  Start([Start]) --> Choice{Approved?}",
            "  Choice -->|Yes| End([Ship])",
            "  Choice -->|No| Rework[Revise spec]",
            "  Rework --> Choice"
          ].join("\n"),
          createdAt: 1,
          updatedAt: 1
        }
      ]
    ]);

    const basename = (path: string) => path.split("/").pop() || path;

    const toNode = (path: string) => {
      const entry = files.get(path)!;
      return {
        type: entry.kind,
        fileType: entry.kind === "file" ? entry.fileType ?? null : null,
        name: basename(path),
        path,
        updatedAt: entry.updatedAt,
        createdAt: entry.createdAt,
        fileCount: 0,
        children: entry.kind === "directory" ? [] : null
      };
    };

    const childrenOf = (directoryPath: string) => {
      return Array.from(files.keys())
        .filter(
          (path) =>
            path !== directoryPath &&
            path.startsWith(`${directoryPath}/`) &&
            path.split("/").length === directoryPath.split("/").length + 1
        )
        .sort()
        .map(toNode);
    };

    (window as typeof window & {
      __lastBinarySave?: null | { defaultPath?: string; base64: string };
      __MERMAID_TOOL_DESKTOP_API__?: Record<string, unknown>;
    }).__lastBinarySave = null;

    window.__MERMAID_TOOL_DESKTOP_API__ = {
      async chooseWorkspaceDirectory() {
        return {
          canceled: false,
          rootPath,
          root: toNode(rootPath),
          children: childrenOf(rootPath),
          suggestedFilePath: `${rootPath}/diagram.mmd`
        };
      },
      async openWorkspace() {
        return {
          rootPath,
          root: toNode(rootPath),
          children: childrenOf(rootPath),
          suggestedFilePath: `${rootPath}/diagram.mmd`
        };
      },
      async readWorkspaceChildren({ directoryPath }: { directoryPath: string }) {
        return {
          directoryPath,
          children: childrenOf(directoryPath)
        };
      },
      async readTextFile({ filePath }: { filePath: string }) {
        return {
          filePath,
          text: files.get(filePath)?.text || ""
        };
      },
      async writeTextFile({ filePath, text }: { filePath: string; text: string }) {
        const existing = files.get(filePath);
        files.set(filePath, {
          kind: "file",
          fileType: existing?.fileType ?? "mermaid",
          text,
          createdAt: existing?.createdAt ?? Date.now(),
          updatedAt: Date.now()
        });
        return { path: filePath };
      },
      async saveTextFile({ defaultPath }: { defaultPath?: string }) {
        return { canceled: false, filePath: defaultPath ?? `${rootPath}/export.txt` };
      },
      async saveBinaryFile({ defaultPath, buffer }: { defaultPath?: string; buffer: ArrayBuffer }) {
        const bytes = new Uint8Array(buffer);
        let binary = "";
        for (const byte of bytes) {
          binary += String.fromCharCode(byte);
        }

        (
          window as typeof window & {
            __lastBinarySave?: null | { defaultPath?: string; base64: string };
          }
        ).__lastBinarySave = {
          defaultPath,
          base64: btoa(binary)
        };

        return { canceled: false, filePath: defaultPath ?? `${rootPath}/export.bin` };
      },
      async copyImageToClipboard() {
        return true;
      },
      async loadAiSettings() {
        return {
          enabled: false,
          tokenConfigured: false,
          runtimeSupported: false
        };
      }
    };
  });
});

for (const format of ["PNG", "JPG"] as const) {
  test(`exports ${format} from the rendered preview SVG`, async ({ page }, testInfo) => {
    await page.goto("/#/welcome");
    await page.getByRole("button", { name: "Open Workspace" }).click();
    await expect(page).toHaveURL(/#\/app$/);
    await expect(page.locator("[data-preview-viewport] svg")).toBeVisible();

    await page.evaluate(() => {
      const shape = document.querySelector<SVGElement>(
        "[data-preview-export-target='primary'] svg .node rect, " +
        "[data-preview-export-target='primary'] svg .node path, " +
        "[data-preview-export-target='primary'] svg .node polygon, " +
        "[data-preview-export-target='primary'] svg .node circle, " +
        "[data-preview-export-target='primary'] svg .node ellipse"
      );

      if (!shape) {
        throw new Error("Preview node shape was not found.");
      }

      shape.setAttribute(
        "style",
        `${shape.getAttribute("style") || ""}; fill: #ff0000 !important; stroke: #ff0000 !important;`
      );
    });

    await page.getByRole("button", { name: "Export" }).click();
    await page.getByRole("menuitem", { name: format }).click();

    const base64 = await page.waitForFunction(
      () =>
        (
          window as typeof window & {
            __lastBinarySave?: null | { base64: string };
          }
        ).__lastBinarySave?.base64 ?? null
    );

    const imageDataUrl = await base64.jsonValue<string>();
    const screenshotTarget = page.locator("body");

    await page.evaluate(
      async ({ dataUrl, format }) => {
        const existing = document.querySelector("[data-export-debug-image]");
        existing?.remove();

        const image = document.createElement("img");
        image.setAttribute("data-export-debug-image", "true");
        image.alt = `${format} export`;
        image.style.position = "fixed";
        image.style.right = "16px";
        image.style.bottom = "16px";
        image.style.maxWidth = "360px";
        image.style.maxHeight = "220px";
        image.style.zIndex = "9999";
        image.style.border = "1px solid #999";
        image.style.background = "#fff";
        image.src = dataUrl;

        await new Promise<void>((resolve, reject) => {
          image.onload = () => resolve();
          image.onerror = () => reject(new Error("Failed to load exported image."));
        });

        document.body.appendChild(image);
      },
      {
        dataUrl: `data:image/${format === "PNG" ? "png" : "jpeg"};base64,${imageDataUrl}`,
        format
      }
    );

    await expect(page.locator("[data-export-debug-image]")).toBeVisible();

    const redPixels = await page.evaluate(() => {
      const image = document.querySelector<HTMLImageElement>("[data-export-debug-image]");
      if (!image) {
        throw new Error("Export debug image was not found.");
      }

      const canvas = document.createElement("canvas");
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext("2d");
      if (!context) {
        throw new Error("Canvas context is unavailable.");
      }

      context.drawImage(image, 0, 0);
      const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
      let count = 0;

      for (let index = 0; index < data.length; index += 4) {
        const red = data[index];
        const green = data[index + 1];
        const blue = data[index + 2];
        if (red > 200 && green < 80 && blue < 80) {
          count += 1;
        }
      }

      return count;
    });

    expect(redPixels).toBeGreaterThan(300);

    await screenshotTarget.screenshot({
      path: testInfo.outputPath(`${format.toLowerCase()}-export-debug.png`)
    });
  });
}
