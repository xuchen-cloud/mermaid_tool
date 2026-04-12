import { expect, test, type Page } from "@playwright/test";

function editorTabSelector(path: string) {
  return `[data-editor-tab-path='${path}']`;
}

async function expectActiveTab(
  page: Page,
  path: string,
  label: string
) {
  const activeTab = page
    .getByTestId("editor-tabs")
    .locator(`${editorTabSelector(path)}[data-state='active']`);

  await expect(activeTab).toBeVisible();
  await expect(activeTab).toContainText(label);
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const rootPath = "/workspace";
    const archivePath = `${rootPath}/.Archive`;
    const files = new Map<string, { kind: "file" | "directory"; fileType?: "mermaid" | "drawio" | "mindmap"; text?: string; createdAt: number; updatedAt: number }>([
      [rootPath, { kind: "directory", createdAt: 1, updatedAt: 1 }],
      [`${rootPath}/diagram.mmd`, {
        kind: "file",
        fileType: "mermaid",
        text: "flowchart TD\n  A[Start] --> B[End]",
        createdAt: 1,
        updatedAt: 1
      }],
      [`${rootPath}/reference.mmd`, {
        kind: "file",
        fileType: "mermaid",
        text: "flowchart TD\n  Ref[Reference] --> T[Target]",
        createdAt: 1,
        updatedAt: 1
      }],
      [`${rootPath}/architecture.drawio`, {
        kind: "file",
        fileType: "drawio",
        text: "<mxfile/>",
        createdAt: 1,
        updatedAt: 1
      }],
      [`${rootPath}/brainstorm.mindmap`, {
        kind: "file",
        fileType: "mindmap",
        text: "# Brainstorm\n- Idea",
        createdAt: 1,
        updatedAt: 1
      }],
      [archivePath, { kind: "directory", createdAt: 1, updatedAt: 1 }]
    ]);
    const extraMermaidFiles = [
      "customer-onboarding-overview.mmd",
      "incident-response-handbook.mmd",
      "quarterly-ops-review.mmd",
      "release-train-planning.mmd",
      "service-dependency-map.mmd",
      "technical-discovery-notes.mmd"
    ];

    for (const [index, fileName] of extraMermaidFiles.entries()) {
      files.set(`${rootPath}/${fileName}`, {
        kind: "file",
        fileType: "mermaid",
        text: `flowchart TD\n  A${index}[${fileName}] --> B${index}[Done]`,
        createdAt: index + 2,
        updatedAt: index + 2
      });
    }

    const basename = (path: string) => path.split("/").pop() || path;
    const dirname = (path: string) => path.slice(0, path.lastIndexOf("/")) || rootPath;

    const extensionFor = (fileType?: "mermaid" | "drawio" | "mindmap") => {
      if (fileType === "drawio") return ".drawio";
      if (fileType === "mindmap") return ".mindmap";
      return ".mmd";
    };

    const inferFileType = (path: string) => {
      if (path.endsWith(".drawio")) return "drawio";
      if (path.endsWith(".mindmap")) return "mindmap";
      return "mermaid";
    };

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
        .filter((path) => dirname(path) === directoryPath && path !== directoryPath && !basename(path).startsWith(".Archive"))
        .sort()
        .map(toNode);
    };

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
      async createWorkspaceEntry({ parentPath, kind, name, fileType }: { parentPath: string; kind: "file" | "directory"; name?: string; fileType?: "mermaid" | "drawio" | "mindmap" }) {
        const nextPath = kind === "directory"
          ? `${parentPath}/${name || "New Folder"}`
          : `${parentPath}/${name || "untitled"}${extensionFor(fileType)}`;
        files.set(nextPath, {
          kind,
          fileType,
          text: kind === "file" ? "" : undefined,
          createdAt: Date.now(),
          updatedAt: Date.now()
        });
        return {
          kind,
          path: nextPath,
          fileType: fileType ?? null
        };
      },
      async renameWorkspaceEntry({ path, nextName }: { path: string; nextName: string }) {
        const entry = files.get(path)!;
        const nextPath = `${dirname(path)}/${nextName}${entry.kind === "file" ? extensionFor(entry.fileType) : ""}`;
        files.set(nextPath, { ...entry, updatedAt: Date.now() });
        files.delete(path);
        return { path: nextPath };
      },
      async moveWorkspaceEntry({ path, targetParentPath }: { path: string; targetParentPath: string }) {
        const entry = files.get(path)!;
        const nextPath = `${targetParentPath}/${basename(path)}`;
        files.set(nextPath, { ...entry, updatedAt: Date.now() });
        files.delete(path);
        return { path: nextPath };
      },
      async deleteWorkspaceEntry({ path }: { path: string }) {
        const entry = files.get(path)!;
        const archivedPath = `${archivePath}/${basename(path)}`;
        files.set(archivedPath, { ...entry, updatedAt: Date.now() });
        files.delete(path);
        return {
          ok: true,
          path,
          archivedPath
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
          fileType: existing?.fileType ?? inferFileType(filePath),
          text,
          createdAt: existing?.createdAt ?? Date.now(),
          updatedAt: Date.now()
        });
        return { path: filePath };
      },
      async saveTextFile({ defaultPath }: { defaultPath?: string }) {
        return { canceled: false, filePath: defaultPath ?? `${rootPath}/export.txt` };
      },
      async saveBinaryFile({ defaultPath }: { defaultPath?: string }) {
        return { canceled: false, filePath: defaultPath ?? `${rootPath}/export.bin` };
      },
      async copyImageToClipboard() {
        return true;
      },
      async loadAiSettings() {
        return {
          enabled: true,
          baseUrl: "https://example.test/v1",
          model: "mock-model",
          systemPromptTemplate: "system",
          userPromptTemplate: "user",
          drawioSystemPromptTemplate: "drawio-system",
          drawioUserPromptTemplate: "drawio-user",
          mindmapSystemPromptTemplate: "mindmap-system",
          mindmapUserPromptTemplate: "mindmap-user",
          tokenConfigured: true,
          runtimeSupported: true
        };
      },
      async saveAiSettings(options: Record<string, unknown>) {
        return {
          enabled: Boolean(options.enabled),
          baseUrl: String(options.baseUrl ?? ""),
          model: String(options.model ?? ""),
          systemPromptTemplate: String(options.systemPromptTemplate ?? ""),
          userPromptTemplate: String(options.userPromptTemplate ?? ""),
          drawioSystemPromptTemplate: String(options.drawioSystemPromptTemplate ?? ""),
          drawioUserPromptTemplate: String(options.drawioUserPromptTemplate ?? ""),
          mindmapSystemPromptTemplate: String(options.mindmapSystemPromptTemplate ?? ""),
          mindmapUserPromptTemplate: String(options.mindmapUserPromptTemplate ?? ""),
          tokenConfigured: true,
          runtimeSupported: true
        };
      },
      async generateAiMermaidStream() {
        return {
          mermaidText: "flowchart TD\n  A[Start] --> C[Done]",
          model: "mock-model"
        };
      },
      async generateAiDrawioStream() {
        return {
          drawioXml: "<mxfile/>",
          model: "mock-model"
        };
      },
      async generateAiMindmapStream() {
        return {
          mindmapMarkdown: "# Root\n- Child",
          model: "mock-model"
        };
      },
      async testAiConnection() {
        return {
          ok: true,
          model: "mock-model",
          endpointHost: "example.test",
          message: "ok"
        };
      }
    };
  });
});

test("opens a workspace, runs Mermaid AI, highlights from preview, and switches language", async ({ page }) => {
  await page.goto("/#/welcome");

  await page.getByRole("button", { name: "Open Workspace" }).click();
  await expect(page).toHaveURL(/#\/app$/);
  await expect(page.getByText("/workspace", { exact: true })).toHaveCount(1);

  await page.getByRole("button", { name: "AI+" }).click();
  await page.getByPlaceholder("Describe the process, decisions, and labels you want in the diagram.").fill("Create a compact flow");
  await page.getByRole("button", { name: "Generate" }).click();
  await expect(page.locator(".cm-ai-line-added").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Compare" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Accept" })).toBeEnabled();
  await page.getByRole("button", { name: "Accept" }).click();

  await page.locator("svg [data-source-kind='flowchart-node']").first().click();
  await expect(page.locator(".cm-preview-line-primary")).toHaveCount(1);

  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByText("English").click();
  await page.getByText("Simplified Chinese").click();
  await expect(page.getByText("工作区偏好设置")).toBeVisible();
  await expect(page.getByText("界面语言")).toBeVisible();
});

test("shows workspace blank-area actions, sorts from context menu, and creates folders from the blank area menu", async ({ page }) => {
  await page.goto("/#/welcome");

  await page.getByRole("button", { name: "Open Workspace" }).click();
  await expect(page).toHaveURL(/#\/app$/);
  await expect(page.getByText("/workspace", { exact: true })).toHaveCount(1);
  await expect(page.getByRole("combobox")).toHaveCount(0);

  const blankArea = page.getByTestId("workspace-blank-area");
  await blankArea.click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: "New Mermaid file" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "New draw.io file" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "New mindmap file" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "New folder" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Sort by" })).toBeVisible();
  await page.getByRole("menuitem", { name: "Sort by" }).hover();
  await expect(page.getByRole("menuitem", { name: "Updated" })).toBeVisible();
  await page.getByRole("menuitem", { name: "Updated" }).click();
  await expect(page.getByText("Sorted by updated time.")).toBeVisible();

  await blankArea.click({ button: "right" });
  await page.getByRole("menuitem", { name: "New folder" }).click();
  const pendingFolderInput = page.locator("aside input[type='text']").last();
  await expect(pendingFolderInput).toHaveValue("New Folder");
  await pendingFolderInput.press("Enter");
  await expect(page.getByText("New Folder", { exact: true })).toBeVisible();
});

test("shows the realigned workspace header and keeps new-file actions below the divider", async ({ page }) => {
  await page.goto("/#/welcome");

  await page.getByRole("button", { name: "Open Workspace" }).click();
  await expect(page).toHaveURL(/#\/app$/);

  const workspaceShell = page.getByTestId("workspace-shell");
  const workspaceEntry = page.getByTestId("workspace-shell-entry");

  await expect(workspaceEntry).toBeVisible();
  await expect(workspaceEntry).toContainText("workspace");
  await expect(workspaceEntry).toContainText("/workspace");
  await expect(workspaceShell.getByRole("button", { name: "Refresh workspace" })).toHaveCount(0);
  await expect(workspaceShell.getByRole("button", { name: "Sort by" })).toHaveCount(0);
  await expect(page.getByTestId("workspace-sidebar-handle")).toBeVisible();
  await workspaceEntry.click();
  await expect(page).toHaveURL(/#\/app$/);

  const createTrigger = page.getByTestId("workspace-create-menu-trigger");
  await expect(createTrigger).toBeVisible();
  await expect(createTrigger).toContainText("New File");
  await expect(
    page
      .locator("[data-workspace-row='true']")
      .filter({ hasText: "diagram.mmd" })
      .first()
  ).toBeVisible();

  await createTrigger.click();
  await expect(page.getByRole("menuitem", { name: "New Mermaid file" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "New draw.io file" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "New mindmap file" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "New folder" })).toHaveCount(0);
  await page.getByRole("menuitem", { name: "New draw.io file" }).click();

  const pendingInput = page.locator("aside input[type='text']").last();
  await expect(pendingInput).toHaveValue("untitled");
});

test("lets you type a new file name immediately after choosing a file type", async ({ page }) => {
  await page.goto("/#/welcome");

  await page.getByRole("button", { name: "Open Workspace" }).click();
  await expect(page).toHaveURL(/#\/app$/);

  const createTrigger = page.getByTestId("workspace-create-menu-trigger");
  await createTrigger.click();
  await page.getByRole("menuitem", { name: "New draw.io file" }).click();

  const pendingInput = page.locator("aside input[type='text']").last();
  await expect(pendingInput).toBeFocused();
  await expect(pendingInput).toHaveValue("untitled");

  await page.keyboard.type("release-plan");
  await page.keyboard.press("Enter");

  await expect(
    page.locator("[data-workspace-row='true']").filter({ hasText: "release-plan.drawio" }).first()
  ).toBeVisible();
  await expect(page.getByText("untitledrelease-plan.drawio", { exact: true })).toHaveCount(0);
});

test("keeps the quick-create dropdown aligned to the new-file trigger", async ({ page }) => {
  await page.goto("/#/welcome");

  await page.getByRole("button", { name: "Open Workspace" }).click();
  await expect(page).toHaveURL(/#\/app$/);

  const createTrigger = page.getByTestId("workspace-create-menu-trigger");
  await createTrigger.click();
  await expect(page.getByRole("menuitem", { name: "New Mermaid file" })).toBeVisible();

  const alignment = await page.evaluate(() => {
    const trigger = document.querySelector("[data-testid='workspace-create-menu-trigger']");
    const menu = Array.from(document.querySelectorAll("[role='menu']")).find(
      (node) =>
        node.textContent?.includes("New Mermaid file")
        && !node.textContent?.includes("New folder")
    );

    if (!trigger || !menu) {
      return null;
    }

    const triggerBox = trigger.getBoundingClientRect();
    const menuBox = menu.getBoundingClientRect();

    return {
      leftDelta: Math.abs(menuBox.left - triggerBox.left),
      widthDelta: Math.abs(menuBox.width - triggerBox.width),
      verticalGap: menuBox.top - triggerBox.bottom
    };
  });

  expect(alignment).not.toBeNull();
  expect(alignment?.leftDelta ?? Number.POSITIVE_INFINITY).toBeLessThanOrEqual(1);
  expect(alignment?.widthDelta ?? Number.POSITIVE_INFINITY).toBeLessThanOrEqual(1);
  expect(alignment?.verticalGap ?? Number.NEGATIVE_INFINITY).toBeGreaterThanOrEqual(4);
});

test("opens multiple workspace files as editor tabs and switches between them from the tab bar", async ({ page }) => {
  await page.goto("/#/welcome");

  await page.getByRole("button", { name: "Open Workspace" }).click();
  await expect(page).toHaveURL(/#\/app$/);
  await expect(page.getByText("/workspace", { exact: true })).toHaveCount(1);

  await page
    .locator("[data-workspace-row='true']")
    .filter({ hasText: "reference.mmd" })
    .first()
    .click();
  await expect(page.getByText("/workspace/reference.mmd", { exact: true })).toBeVisible();
  await expect(page.getByTestId("editor-tabs")).toContainText("diagram.mmd");
  await expectActiveTab(page, "/workspace/reference.mmd", "reference.mmd");

  await page
    .locator("[data-workspace-row='true']")
    .filter({ hasText: "architecture.drawio" })
    .first()
    .click();
  await expect(
    page
      .getByTestId("editor-tabs")
      .locator(editorTabSelector("/workspace/architecture.drawio"))
  ).toBeVisible();
  await expectActiveTab(page, "/workspace/architecture.drawio", "architecture.drawio");
  await expect
    .poll(async () =>
      page
        .getByTestId("editor-tabs")
        .locator(editorTabSelector("/workspace/architecture.drawio"))
        .evaluate((node) => getComputedStyle(node).backgroundColor)
    )
    .not.toBe("rgba(0, 0, 0, 0)");

  await page
    .locator("[data-workspace-row='true']")
    .filter({ hasText: "brainstorm.mindmap" })
    .first()
    .click();
  await expect(
    page
      .getByTestId("editor-tabs")
      .locator(editorTabSelector("/workspace/brainstorm.mindmap"))
  ).toBeVisible();
  await expectActiveTab(page, "/workspace/brainstorm.mindmap", "brainstorm.mindmap");

  await page
    .getByTestId("editor-tabs")
    .locator(editorTabSelector("/workspace/diagram.mmd"))
    .getByRole("button", { name: "diagram.mmd" })
    .click();

  await expect(page.getByText("/workspace/diagram.mmd", { exact: true })).toBeVisible();
  await expectActiveTab(page, "/workspace/diagram.mmd", "diagram.mmd");
});

test("keeps draw.io page actions and panel toggles available from the outer editor chrome", async ({ page }) => {
  const drawioShellErrors: string[] = [];

  page.on("console", (message) => {
    if (message.type() !== "error") {
      return;
    }

    const text = message.text();
    if (text.includes("syncMermaidChromeReady") || text.includes("EmbedShellAdapter.js")) {
      drawioShellErrors.push(text);
    }
  });

  await page.goto("/#/welcome");

  await page.getByRole("button", { name: "Open Workspace" }).click();
  await expect(page).toHaveURL(/#\/app$/);

  await page
    .locator("[data-workspace-row='true']")
    .filter({ hasText: "architecture.drawio" })
    .first()
    .click();

  const drawioSrc = await page.locator("iframe.drawio-frame").evaluate((node) =>
    node.getAttribute("src") || ""
  );
  const drawioUrl = new URL(drawioSrc, page.url());
  const drawioFrame = page.frameLocator("iframe.drawio-frame");
  await expect(drawioFrame.locator(".geDiagramContainer").first()).toBeVisible();
  await expect
    .poll(() => drawioShellErrors, {
      message: "draw.io shell adapter should not throw chrome-ready bootstrap errors"
    })
    .toEqual([]);
  const outerMenuButton = page.getByRole("button", { name: "Open draw.io menu" });
  const outerInsertButton = page.getByRole("button", { name: "Insert in draw.io" });
  const outerShapesButton = page.getByRole("button", { name: "Toggle draw.io shapes panel" });
  const outerFormatButton = page.getByRole("button", { name: "Toggle draw.io format panel" });
  await expect(outerMenuButton).toBeVisible();
  await expect(outerInsertButton).toBeVisible();
  await expect(outerShapesButton).toBeVisible();
  await expect(outerFormatButton).toBeVisible();
  const shapesPanelToggle = drawioFrame.locator(
    '[data-mermaid-role="panel-header-toggle"][data-panel-role="shapes"]'
  );
  const shapesRail = drawioFrame.locator('[data-mermaid-role="panel-toggle-rail"][data-role="shapes"]');
  const shapesRailButton = drawioFrame.locator(
    '[data-mermaid-role="panel-toggle-button"][data-panel-role="shapes"]'
  );
  const formatPanelToggle = drawioFrame.locator(
    '[data-mermaid-role="panel-header-toggle"][data-panel-role="format"]'
  );
  const formatRail = drawioFrame.locator('[data-mermaid-role="panel-toggle-rail"][data-role="format"]');
  const formatRailButton = drawioFrame.locator(
    '[data-mermaid-role="panel-toggle-button"][data-panel-role="format"]'
  );
  const readPanelState = async (panelRole: "shapes" | "format") =>
    drawioFrame.locator("body").evaluate((_, currentPanelRole) => {
      const panel = document.querySelector(`.mxWindow[data-mermaid-panel="${currentPanelRole}"]`);
      const rail = document.querySelector(`[data-mermaid-role="panel-toggle-rail"][data-role="${currentPanelRole}"]`);
      const button = document.querySelector(`[data-mermaid-role="panel-toggle-button"][data-panel-role="${currentPanelRole}"]`);
      const panelRect = panel instanceof HTMLElement ? panel.getBoundingClientRect() : null;
      const railRect = rail instanceof HTMLElement ? rail.getBoundingClientRect() : null;

      return {
        panelState: panel instanceof HTMLElement ? panel.getAttribute("data-mermaid-panel-state") : null,
        panelDock: panel instanceof HTMLElement ? panel.getAttribute("data-mermaid-panel-dock") : null,
        panelWidth: panelRect?.width ?? 0,
        railState: rail instanceof HTMLElement ? rail.getAttribute("data-state") : null,
        railWidth: railRect?.width ?? 0,
        buttonHidden:
          button instanceof HTMLButtonElement
            ? button.hidden || button.disabled || getComputedStyle(button).display === "none"
            : true
      };
    }, panelRole);

  await outerMenuButton.click();
  const formatMenuItem = page.getByRole("menuitem", { name: /^Format/ });
  await expect(formatMenuItem).toBeVisible();
  await expect(drawioFrame.locator(".mxPopupMenu:visible")).toHaveCount(0);
  await expect(formatMenuItem.locator("svg")).toHaveCount(1);

  const menuAlignment = await page.evaluate(() => {
    const trigger = document.querySelector("[data-testid='drawio-menu-trigger']");
    const menu = Array.from(document.querySelectorAll("[role='menu']")).find(
      (node) =>
        node.textContent?.includes("Format")
        && node.textContent?.includes("Help")
    );

    if (!trigger || !menu) {
      return null;
    }

    const triggerBox = trigger.getBoundingClientRect();
    const menuBox = menu.getBoundingClientRect();

    return {
      leftDelta: Math.abs(menuBox.left - triggerBox.left),
      verticalGap: menuBox.top - triggerBox.bottom
    };
  });

  expect(menuAlignment).not.toBeNull();
  expect(menuAlignment?.leftDelta ?? Number.POSITIVE_INFINITY).toBeLessThanOrEqual(1);
  expect(menuAlignment?.verticalGap ?? Number.NEGATIVE_INFINITY).toBeGreaterThanOrEqual(4);

  await formatMenuItem.click();
  await expect(formatPanelToggle).toBeHidden();
  await expect(formatRail).toHaveAttribute("data-state", "collapsed");

  await outerMenuButton.click();
  await page.getByRole("menuitem", { name: /^Format/ }).click();
  await expect(formatPanelToggle).toBeVisible();
  await expect(formatRail).toHaveAttribute("data-state", "expanded");

  await outerMenuButton.click();
  await page.getByRole("menuitem", { name: "File" }).hover();
  const pageSetupMenuItem = page.getByRole("menuitem", { name: /Page Setup/i });
  await expect(pageSetupMenuItem).toBeVisible();
  await pageSetupMenuItem.click();
  await expect(pageSetupMenuItem).toBeHidden();

  await outerInsertButton.click();
  const insertLinkMenuItem = page.getByRole("menuitem", { name: /Link/i });
  await expect(insertLinkMenuItem).toBeVisible();

  const insertAlignment = await page.evaluate(() => {
    const trigger = document.querySelector("[data-testid='drawio-insert-trigger']");
    const menu = Array.from(document.querySelectorAll("[role='menu']")).find(
      (node) =>
        node.textContent?.includes("Link")
        && node.textContent?.includes("Image")
    );

    if (!trigger || !menu) {
      return null;
    }

    const triggerBox = trigger.getBoundingClientRect();
    const menuBox = menu.getBoundingClientRect();

    return {
      leftDelta: Math.abs(menuBox.left - triggerBox.left),
      verticalGap: menuBox.top - triggerBox.bottom
    };
  });

  expect(insertAlignment).not.toBeNull();
  expect(insertAlignment?.leftDelta ?? Number.POSITIVE_INFINITY).toBeLessThanOrEqual(1);
  expect(insertAlignment?.verticalGap ?? Number.NEGATIVE_INFINITY).toBeGreaterThanOrEqual(4);

  await insertLinkMenuItem.click();
  await expect(drawioFrame.locator(".geUrlLinkContainer input[type='text']").first()).toBeVisible();
  await drawioFrame.locator("body").press("Escape");

  const chromeState = await drawioFrame.locator("body").evaluate(() => {
    // draw.io may keep hidden controls in the DOM, so this regression test checks
    // visible chrome plus the semantic shell attributes rather than raw node counts.
    const isVisible = (node: Element) => {
      if (!(node instanceof HTMLElement) || node.getClientRects().length === 0) {
        return false;
      }

      let current: HTMLElement | null = node;

      while (current) {
        const style = getComputedStyle(current);

        if (
          style.display === "none" ||
          style.visibility === "hidden" ||
          Number.parseFloat(style.opacity || "1") <= 0.01
        ) {
          return false;
        }

        current = current.parentElement;
      }

      return true;
    };
    const readButton = (role: string) => {
      const node = document.querySelector(`[data-mermaid-role="${role}"]`);
      if (!(node instanceof HTMLElement)) {
        return null;
      }

      const before = getComputedStyle(node, "::before");

      return {
        role,
        visible: isVisible(node),
        maskImage: before.maskImage,
        webkitMaskImage: before.webkitMaskImage
      };
    };

    const readPanelToggle = (panelRole: string) => {
      const node = document.querySelector(
        `[data-mermaid-role="panel-header-toggle"][data-panel-role="${panelRole}"]`
      );

      if (!(node instanceof HTMLElement)) {
        return null;
      }

      const before = getComputedStyle(node, "::before");

      return {
        panelRole,
        visible: isVisible(node),
        maskImage: before.maskImage,
        webkitMaskImage: before.webkitMaskImage
      };
    };

    const customScriptSrcs = Array.from(document.querySelectorAll("script[src]"))
      .map((node) => node.getAttribute("src") || "")
      .filter((src) =>
        src.includes("PreConfig.js") ||
        src.includes("PostConfig.js") ||
        src.includes("EmbedShellAdapter.js")
      );

    return {
      embedProfile: document.documentElement.getAttribute("data-mermaid-embed-profile"),
      chromePolicy: document.documentElement.getAttribute("data-mermaid-chrome-policy"),
      chromeReady: document.documentElement.getAttribute("data-mermaid-chrome-ready"),
      themeHref: document.getElementById("mermaid-host-theme")?.getAttribute("href") || "",
      chromeHref: document.getElementById("mermaid-host-chrome")?.getAttribute("href") || "",
      customScriptSrcs,
      visibleZoomInputCount: Array.from(document.querySelectorAll('[data-mermaid-role="toolbar-zoom-trigger"], .geMenubarContainer input.geZoomInput, .geTabContainer input.geZoomInput'))
        .filter((node) => isVisible(node))
        .length,
      visibleZoomClusterCount: Array.from(document.querySelectorAll('[data-mermaid-role="toolbar-zoom-cluster"]'))
        .filter((node) => isVisible(node))
        .length,
      visibleToolbarMenuButtonCount: Array.from(document.querySelectorAll('[data-mermaid-role="toolbar-menu"]'))
        .filter((node) => isVisible(node))
        .length,
      visibleToolbarInsertButtonCount: Array.from(document.querySelectorAll('[data-mermaid-role="toolbar-insert"]'))
        .filter((node) => isVisible(node))
        .length,
      visibleToolbarShapesButtonCount: Array.from(document.querySelectorAll('[data-mermaid-role="toolbar-shapes"]'))
        .filter((node) => isVisible(node))
        .length,
      visibleToolbarFormatButtonCount: Array.from(document.querySelectorAll('[data-mermaid-role="toolbar-format"]'))
        .filter((node) => isVisible(node))
        .length,
      visibleDeleteButtonCount: Array.from(document.querySelectorAll('[data-mermaid-role="toolbar-delete"]'))
        .filter((node) => isVisible(node))
        .length,
      visibleShapesPanelCount: Array.from(document.querySelectorAll('.mxWindow[data-mermaid-panel="shapes"][data-mermaid-panel-dock="left"]'))
        .filter((node) => isVisible(node))
        .length,
      visibleFormatPanelCount: Array.from(document.querySelectorAll('.mxWindow[data-mermaid-panel="format"][data-mermaid-panel-dock="right"]'))
        .filter((node) => isVisible(node))
        .length,
      visiblePanelHeaderToggleCount: Array.from(document.querySelectorAll('[data-mermaid-role="panel-header-toggle"]'))
        .filter((node) => isVisible(node))
        .length,
      visiblePanelRailCount: Array.from(document.querySelectorAll('[data-mermaid-role="panel-toggle-rail"]'))
        .filter((node) => isVisible(node))
        .length,
      menuButton: readButton("toolbar-menu"),
      insertButton: readButton("toolbar-insert"),
      shapesButton: readButton("toolbar-shapes"),
      formatButton: readButton("toolbar-format"),
      shapesPanelToggle: readPanelToggle("shapes"),
      formatPanelToggle: readPanelToggle("format"),
      deleteButton: readButton("toolbar-delete")
    };
  });

  expect(drawioUrl.searchParams.get("embedProfile")).toBe("mermaid-shell-v1");
  expect(drawioUrl.searchParams.get("embedChromePolicy")).toBe("outer-zoom-only");
  expect(drawioUrl.searchParams.get("embedRev")).toBeTruthy();
  expect(chromeState.embedProfile).toBe("mermaid-shell-v1");
  expect(chromeState.chromePolicy).toBe("outer-zoom-only");
  expect(chromeState.chromeReady).toBe("true");
  expect(chromeState.themeHref).toContain(`rev=${drawioUrl.searchParams.get("embedRev")}`);
  expect(chromeState.chromeHref).toContain(`rev=${drawioUrl.searchParams.get("embedRev")}`);
  expect(chromeState.customScriptSrcs.every((src) => src.includes(`rev=${drawioUrl.searchParams.get("embedRev")}`))).toBe(true);
  expect(chromeState.visibleZoomInputCount).toBe(0);
  expect(chromeState.visibleZoomClusterCount).toBe(0);
  expect(chromeState.visibleToolbarMenuButtonCount).toBe(0);
  expect(chromeState.visibleToolbarInsertButtonCount).toBe(0);
  expect(chromeState.visibleToolbarShapesButtonCount).toBe(0);
  expect(chromeState.visibleToolbarFormatButtonCount).toBe(0);
  expect(chromeState.visibleDeleteButtonCount).toBe(0);
  expect(chromeState.visibleShapesPanelCount).toBeGreaterThan(0);
  expect(chromeState.visibleFormatPanelCount).toBeGreaterThan(0);
  expect(chromeState.visiblePanelHeaderToggleCount).toBe(2);
  expect(chromeState.visiblePanelRailCount).toBe(2);
  expect(chromeState.menuButton?.visible ?? false).toBe(false);
  expect(chromeState.insertButton?.visible ?? false).toBe(false);
  expect(chromeState.shapesButton).toBeNull();
  expect(chromeState.formatButton).toBeNull();
  expect(chromeState.shapesPanelToggle?.visible).toBe(true);
  expect(
    chromeState.shapesPanelToggle?.maskImage || chromeState.shapesPanelToggle?.webkitMaskImage
  ).not.toBe("none");
  expect(chromeState.formatPanelToggle?.visible).toBe(true);
  expect(
    chromeState.formatPanelToggle?.maskImage || chromeState.formatPanelToggle?.webkitMaskImage
  ).not.toBe("none");
  expect(chromeState.deleteButton).toBeNull();

  await expect(shapesRail).toBeVisible();
  await expect(shapesRail).toHaveAttribute("data-state", "expanded");
  await expect(formatRail).toBeVisible();
  await expect(formatRail).toHaveAttribute("data-state", "expanded");

  await expect
    .poll(async () => (await readPanelState("shapes")).panelDock)
    .toBe("left");
  await expect
    .poll(async () => (await readPanelState("format")).panelDock)
    .toBe("right");

  const initialShapesState = await readPanelState("shapes");
  const initialFormatState = await readPanelState("format");
  expect(initialShapesState.panelDock).toBe("left");
  expect(initialShapesState.panelWidth).toBeGreaterThan(150);
  expect(initialShapesState.buttonHidden).toBe(true);
  expect(initialFormatState.panelDock).toBe("right");
  expect(initialFormatState.panelWidth).toBeGreaterThan(180);
  expect(initialFormatState.buttonHidden).toBe(true);

  await outerShapesButton.click();
  await expect(shapesPanelToggle).toBeHidden();
  await expect(shapesRail).toHaveAttribute("data-state", "collapsed");
  await expect(shapesRailButton).toBeVisible();

  await expect
    .poll(async () => (await readPanelState("shapes")).panelWidth)
    .toBeLessThanOrEqual(initialShapesState.railWidth);

  const collapsedShapesState = await readPanelState("shapes");
  expect(collapsedShapesState.panelState).toBe("collapsed");
  expect(collapsedShapesState.panelWidth).toBeLessThanOrEqual(collapsedShapesState.railWidth);

  await shapesRail.click({
    position: {
      x: 1,
      y: 120
    }
  });
  await expect(shapesPanelToggle).toBeHidden();
  await expect(shapesRail).toHaveAttribute("data-state", "collapsed");

  await shapesRailButton.click();
  await expect(shapesPanelToggle).toBeVisible();
  await expect(shapesRail).toHaveAttribute("data-state", "expanded");

  await expect
    .poll(async () => (await readPanelState("shapes")).panelWidth)
    .toBeGreaterThan(collapsedShapesState.railWidth);
  await expect
    .poll(async () => (await readPanelState("shapes")).panelWidth)
    .toBeGreaterThanOrEqual(initialShapesState.panelWidth - 1);

  const restoredShapesState = await readPanelState("shapes");
  expect(restoredShapesState.panelState).toBe("expanded");
  expect(restoredShapesState.panelWidth).toBeGreaterThan(restoredShapesState.railWidth);
  expect(restoredShapesState.panelWidth).toBeGreaterThanOrEqual(initialShapesState.panelWidth - 1);
  expect(restoredShapesState.buttonHidden).toBe(true);

  await outerFormatButton.click();
  await expect(formatPanelToggle).toBeHidden();
  await expect(formatRail).toHaveAttribute("data-state", "collapsed");
  await expect(formatRailButton).toBeVisible();

  await expect
    .poll(async () => (await readPanelState("format")).panelWidth)
    .toBeLessThanOrEqual(initialFormatState.railWidth);

  await formatRailButton.click();
  await expect(formatPanelToggle).toBeVisible();
  await expect(formatRail).toHaveAttribute("data-state", "expanded");

  await expect
    .poll(async () => (await readPanelState("format")).panelWidth)
    .toBeGreaterThan(initialFormatState.railWidth);
  await expect
    .poll(async () => (await readPanelState("format")).panelWidth)
    .toBeGreaterThanOrEqual(initialFormatState.panelWidth - 1);

  const restoredFormatState = await readPanelState("format");
  expect(restoredFormatState.panelState).toBe("expanded");
  expect(restoredFormatState.panelWidth).toBeGreaterThan(restoredFormatState.railWidth);
  expect(restoredFormatState.panelWidth).toBeGreaterThanOrEqual(initialFormatState.panelWidth - 1);
  expect(restoredFormatState.buttonHidden).toBe(true);
});

test("treats narrow draw.io layouts as shell-ready even before docked panels are materialized", async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 800 });
  await page.goto("/#/welcome");

  await page.getByRole("button", { name: "Open Workspace" }).click();
  await expect(page).toHaveURL(/#\/app$/);

  await page
    .locator("[data-workspace-row='true']")
    .filter({ hasText: "architecture.drawio" })
    .first()
    .click();

  const drawioFrame = page.frameLocator("iframe.drawio-frame");
  await expect(drawioFrame.locator(".geDiagramContainer").first()).toBeVisible();

  const chromeState = await drawioFrame.locator("body").evaluate(() => ({
    chromeReady: document.documentElement.getAttribute("data-mermaid-chrome-ready"),
    chromeMode: document.documentElement.getAttribute("data-mermaid-chrome-mode"),
    innerWidth: window.innerWidth,
    panelCount: document.querySelectorAll('.mxWindow[data-mermaid-panel]').length,
    hasToolbarMenu: document.querySelector('[data-mermaid-role="toolbar-menu"]') != null,
    hasToolbarInsert: document.querySelector('[data-mermaid-role="toolbar-insert"]') != null
  }));

  await expect(page.getByRole("button", { name: "Open draw.io menu" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Insert in draw.io" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Toggle draw.io shapes panel" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Toggle draw.io format panel" })).toBeVisible();

  expect(chromeState.chromeReady).toBe("true");
  expect(chromeState.chromeMode).toBe("minimal");
  expect(chromeState.innerWidth).toBeLessThan(900);
  expect(chromeState.panelCount).toBe(0);
  expect(chromeState.hasToolbarMenu).toBe(true);
  expect(chromeState.hasToolbarInsert).toBe(true);
});

test("restores draw.io panel width from the rail button across workspace collapsed and expanded states", async ({ page }) => {
  await page.addInitScript(() => {
    window.localStorage.setItem("mermaid-tool.workspace-sidebar-collapsed", "true");

    const api = (window as Window & {
      __MERMAID_TOOL_DESKTOP_API__?: {
        chooseWorkspaceDirectory?: () => Promise<unknown>;
        openWorkspace?: (...args: unknown[]) => Promise<unknown>;
      };
    }).__MERMAID_TOOL_DESKTOP_API__;

    if (!api?.chooseWorkspaceDirectory || !api.openWorkspace) {
      return;
    }

    const originalChooseWorkspaceDirectory = api.chooseWorkspaceDirectory;
    const originalOpenWorkspace = api.openWorkspace;

    api.chooseWorkspaceDirectory = async () => {
      const result = await originalChooseWorkspaceDirectory();
      return {
        ...result,
        suggestedFilePath: "/workspace/architecture.drawio"
      };
    };
    api.openWorkspace = async (...args: unknown[]) => {
      const result = await originalOpenWorkspace(...args);
      return {
        ...result,
        suggestedFilePath: "/workspace/architecture.drawio"
      };
    };
  });

  await page.goto("/#/welcome");
  await page.getByRole("button", { name: "Open Workspace" }).click();
  await expect(page).toHaveURL(/#\/app$/);
  await expect(page.getByTestId("workspace-shell")).toHaveAttribute("data-collapsed", "true");

  const drawioFrame = page.frameLocator("iframe.drawio-frame");
  await expect(drawioFrame.locator(".geDiagramContainer").first()).toBeVisible();

  const outerShapesButton = page.getByRole("button", { name: "Toggle draw.io shapes panel" });
  const shapesRail = drawioFrame.locator('[data-mermaid-role="panel-toggle-rail"][data-role="shapes"]');
  const shapesRailButton = drawioFrame.locator(
    '[data-mermaid-role="panel-toggle-button"][data-panel-role="shapes"]'
  );
  const readShapesState = async () =>
    drawioFrame.locator("body").evaluate(() => {
      const panel = document.querySelector('.mxWindow[data-mermaid-panel="shapes"]');
      const rail = document.querySelector('[data-mermaid-role="panel-toggle-rail"][data-role="shapes"]');
      const button = document.querySelector('[data-mermaid-role="panel-toggle-button"][data-panel-role="shapes"]');
      const panelRect = panel instanceof HTMLElement ? panel.getBoundingClientRect() : null;
      const railRect = rail instanceof HTMLElement ? rail.getBoundingClientRect() : null;

      return {
        panelState: panel instanceof HTMLElement ? panel.getAttribute("data-mermaid-panel-state") : null,
        panelWidth: panelRect?.width ?? 0,
        railState: rail instanceof HTMLElement ? rail.getAttribute("data-state") : null,
        railWidth: railRect?.width ?? 0,
        buttonHidden:
          button instanceof HTMLButtonElement
            ? button.hidden || button.disabled || getComputedStyle(button).display === "none"
            : true
      };
    });

  await expect
    .poll(async () => (await readShapesState()).panelState)
    .toBe("expanded");

  const initialCollapsedWorkspaceState = await readShapesState();
  expect(initialCollapsedWorkspaceState.panelState).toBe("expanded");
  expect(initialCollapsedWorkspaceState.panelWidth).toBeGreaterThan(150);

  await outerShapesButton.click();
  await expect(shapesRail).toHaveAttribute("data-state", "collapsed");
  await expect(shapesRailButton).toBeVisible();

  await expect
    .poll(async () => (await readShapesState()).panelWidth)
    .toBeLessThanOrEqual(initialCollapsedWorkspaceState.railWidth);

  const collapsedState = await readShapesState();
  expect(collapsedState.panelWidth).toBeLessThanOrEqual(collapsedState.railWidth);

  await shapesRailButton.click();
  await expect(shapesRail).toHaveAttribute("data-state", "expanded");

  await expect
    .poll(async () => (await readShapesState()).panelWidth)
    .toBeGreaterThan(collapsedState.railWidth);

  const restoredWhileWorkspaceCollapsedState = await readShapesState();
  expect(restoredWhileWorkspaceCollapsedState.panelWidth).toBeGreaterThan(restoredWhileWorkspaceCollapsedState.railWidth);
  expect(restoredWhileWorkspaceCollapsedState.panelWidth).toBeGreaterThanOrEqual(
    initialCollapsedWorkspaceState.panelWidth - 1
  );
  expect(restoredWhileWorkspaceCollapsedState.buttonHidden).toBe(true);

  await page.getByTestId("workspace-sidebar-handle").click();
  await expect(page.getByTestId("workspace-shell")).toHaveAttribute("data-collapsed", "false");

  await expect
    .poll(async () => (await readShapesState()).panelState)
    .toBe("expanded");

  const initialExpandedWorkspaceState = await readShapesState();
  expect(initialExpandedWorkspaceState.panelWidth).toBeGreaterThan(150);

  await outerShapesButton.click();
  await expect(shapesRail).toHaveAttribute("data-state", "collapsed");
  await expect(shapesRailButton).toBeVisible();
  await shapesRailButton.click();
  await expect(shapesRail).toHaveAttribute("data-state", "expanded");

  await expect
    .poll(async () => (await readShapesState()).panelWidth)
    .toBeGreaterThan(initialExpandedWorkspaceState.railWidth);

  const restoredWhileWorkspaceExpandedState = await readShapesState();
  expect(restoredWhileWorkspaceExpandedState.panelWidth).toBeGreaterThan(
    restoredWhileWorkspaceExpandedState.railWidth
  );
  expect(restoredWhileWorkspaceExpandedState.panelWidth).toBeGreaterThanOrEqual(
    initialExpandedWorkspaceState.panelWidth - 1
  );
  expect(restoredWhileWorkspaceExpandedState.buttonHidden).toBe(true);
});

test("keeps draw.io language aligned with the outer language while ignoring inner-only changes", async ({ page }) => {
  await page.addInitScript(() => {
    window.localStorage.setItem("mermaid-tool.ui-language", "en");
    window.localStorage.removeItem(".drawio-config");
  });

  await page.goto("/#/welcome");

  await page.getByRole("button", { name: "Open Workspace" }).click();
  await expect(page).toHaveURL(/#\/app$/);

  await page
    .locator("[data-workspace-row='true']")
    .filter({ hasText: "architecture.drawio" })
    .first()
    .click();

  const drawioFrame = page.frameLocator("iframe.drawio-frame");
  await expect(drawioFrame.locator(".geMenubarContainer").first()).toBeVisible();

  await expect
    .poll(() =>
      drawioFrame.locator("body").evaluate(() => {
        const stored = window.localStorage.getItem(".drawio-config");
        const parsed = stored ? JSON.parse(stored) : {};

        return {
          embedLanguage: document.documentElement.getAttribute("data-mermaid-embed-language"),
          activeLanguage: document.documentElement.getAttribute("data-mermaid-active-language"),
          clientLanguage: window.mxClient?.language ?? null,
          storedLanguage: parsed?.language ?? null
        };
      })
    )
    .toEqual({
      embedLanguage: "en",
      activeLanguage: "en",
      clientLanguage: "en",
      storedLanguage: "en"
    });

  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByText("English").click();
  await page.getByText("Simplified Chinese").click();
  await expect(page.getByText("工作区偏好设置")).toBeVisible();

  await expect
    .poll(() =>
      drawioFrame.locator("body").evaluate(() => ({
        embedLanguage: document.documentElement.getAttribute("data-mermaid-embed-language"),
        activeLanguage: document.documentElement.getAttribute("data-mermaid-active-language"),
        clientLanguage: window.mxClient?.language ?? null
      }))
    )
    .toEqual({
      embedLanguage: "zh",
      activeLanguage: "zh",
      clientLanguage: "zh"
    });

  await drawioFrame.locator("body").evaluate(() => {
    // We simulate an inner-language change through draw.io's own API because the
    // menu path varies by locale. The important contract is still the same:
    // inner draw.io changes stay local and never push back into the host app.
    window.__MERMAID_ACTIVE_EDITOR_UI__?.setAndPersistLanguage("en");
  });

  await expect
    .poll(() =>
      drawioFrame.locator("body").evaluate(() => ({
        activeLanguage: document.documentElement.getAttribute("data-mermaid-active-language"),
        clientLanguage: window.mxClient?.language ?? null
      }))
    )
    .toEqual({
      activeLanguage: "en",
      clientLanguage: "en"
    });

  await expect(page.getByText("工作区偏好设置")).toBeVisible();
  await expect(page.getByText("界面语言")).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => window.localStorage.getItem("mermaid-tool.ui-language")))
    .toBe("zh-CN");
});

test("collapses the workspace shell into a rail and keeps the tab header usable", async ({ page }) => {
  await page.addInitScript(() => {
    window.localStorage.setItem("mermaid-tool.workspace-sidebar-collapsed", "true");
  });

  await page.goto("/#/welcome");

  await page.getByRole("button", { name: "Open Workspace" }).click();
  await expect(page).toHaveURL(/#\/app$/);
  await expect(page.getByTestId("workspace-shell")).toHaveAttribute("data-collapsed", "true");
  await expect(page.getByText("/workspace", { exact: true })).toHaveCount(0);
  await expect(page.getByTestId("editor-tabs")).toContainText("diagram.mmd");
  await expect(page.getByTestId("editor-tabs-create")).toBeVisible();
  await expect(page.getByTestId("workbench-settings-trigger")).toBeVisible();

  const headerSurfaces = await page.evaluate(() => {
    const readBackground = (selector: string) => {
      const node = document.querySelector(selector);
      if (!(node instanceof HTMLElement)) {
        throw new Error(`Missing element for ${selector}`);
      }

      return window.getComputedStyle(node).backgroundColor;
    };

    return {
      header: readBackground("[data-testid='workbench-header']"),
      rail: readBackground("[data-testid='editor-tabs']"),
      actions: readBackground("[data-testid='workbench-header-actions']")
    };
  });

  expect(headerSurfaces.header).toBe(headerSurfaces.rail);
  expect(headerSurfaces.header).toBe(headerSurfaces.actions);

  await page.getByTestId("workspace-sidebar-handle").click();
  await expect(page.getByTestId("workspace-shell")).toHaveAttribute("data-collapsed", "false");
  await expect(page.getByText("/workspace", { exact: true })).toHaveCount(1);
  await expect(page.getByTestId("editor-tabs")).toContainText("diagram.mmd");
  await expect(page.getByTestId("editor-tabs-create")).toBeVisible();
  await expect(page.getByTestId("workbench-settings-trigger")).toBeVisible();
});

test("toggles the workspace shell from the boundary handle and resizes it within a bounded range", async ({ page }) => {
  await page.goto("/#/welcome");

  await page.getByRole("button", { name: "Open Workspace" }).click();
  await expect(page).toHaveURL(/#\/app$/);

  const workspaceShell = page.getByTestId("workspace-shell");
  const workspaceHandle = page.getByTestId("workspace-sidebar-handle");
  const readShellWidth = async () => {
    const box = await workspaceShell.boundingBox();
    if (!box) {
      throw new Error("Workspace shell was not rendered");
    }

    return box.width;
  };

  const initialWidth = await readShellWidth();
  expect(initialWidth).toBeGreaterThan(260);

  await workspaceHandle.click();
  await expect(workspaceShell).toHaveAttribute("data-collapsed", "true");

  await workspaceHandle.click();
  await expect(workspaceShell).toHaveAttribute("data-collapsed", "false");
  await expect.poll(readShellWidth).toBeGreaterThan(260);

  const handleBox = await workspaceHandle.boundingBox();
  if (!handleBox) {
    throw new Error("Workspace boundary handle was not rendered");
  }

  await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(handleBox.x - 52, handleBox.y + handleBox.height / 2, { steps: 6 });
  await page.mouse.up();

  const resizedWidth = await readShellWidth();
  expect(resizedWidth).toBeLessThan(initialWidth - 20);
  expect(resizedWidth).toBeGreaterThan(220);

  const handleBoxAfterResize = await workspaceHandle.boundingBox();
  if (!handleBoxAfterResize) {
    throw new Error("Workspace boundary handle was not rendered after resize");
  }

  await page.mouse.move(
    handleBoxAfterResize.x + handleBoxAfterResize.width / 2,
    handleBoxAfterResize.y + handleBoxAfterResize.height / 2
  );
  await page.mouse.down();
  await page.mouse.move(handleBoxAfterResize.x - 400, handleBoxAfterResize.y + handleBoxAfterResize.height / 2, {
    steps: 10
  });
  await page.mouse.up();

  const minWidth = await readShellWidth();
  expect(minWidth).toBeGreaterThanOrEqual(220);
  expect(minWidth).toBeLessThanOrEqual(224);
  await expect(workspaceShell).toHaveAttribute("data-collapsed", "false");
});

test("shrinks editor tabs instead of scrolling when many files are open", async ({ page }) => {
  await page.goto("/#/welcome");
  await page.setViewportSize({ width: 1180, height: 900 });

  await page.getByRole("button", { name: "Open Workspace" }).click();
  await expect(page).toHaveURL(/#\/app$/);

  const fileNames = [
    "reference.mmd",
    "architecture.drawio",
    "brainstorm.mindmap",
    "customer-onboarding-overview.mmd",
    "incident-response-handbook.mmd",
    "quarterly-ops-review.mmd",
    "release-train-planning.mmd",
    "service-dependency-map.mmd",
    "technical-discovery-notes.mmd"
  ];

  for (const fileName of fileNames) {
    await page
      .locator("[data-workspace-row='true']")
      .filter({ hasText: fileName })
      .first()
      .click();
  }

  const tabRail = page.getByTestId("editor-tabs");
  const tabMetrics = await tabRail.evaluate((node) => ({
    clientWidth: node.clientWidth,
    scrollWidth: node.scrollWidth,
    overflowX: window.getComputedStyle(node).overflowX
  }));

  expect(tabMetrics.overflowX).toBe("hidden");
  expect(tabMetrics.scrollWidth).toBeLessThanOrEqual(tabMetrics.clientWidth + 1);

  const tabWidths = await tabRail
    .locator("[data-editor-tab-path]")
    .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().width));

  expect(Math.min(...tabWidths)).toBeLessThan(180);

  const lastTab = tabRail.locator(editorTabSelector("/workspace/technical-discovery-notes.mmd"));
  const createButton = page.getByTestId("editor-tabs-create");
  const settingsButton = page.getByTestId("workbench-settings-trigger");
  const lastTabBox = await lastTab.boundingBox();
  const createButtonBox = await createButton.boundingBox();
  const settingsButtonBox = await settingsButton.boundingBox();

  if (!lastTabBox || !createButtonBox || !settingsButtonBox) {
    throw new Error("Workbench header layout was not rendered");
  }

  expect(createButtonBox.x).toBeGreaterThanOrEqual(lastTabBox.x + lastTabBox.width - 1);
  expect(settingsButtonBox.x).toBeGreaterThan(createButtonBox.x);

  const longTabTruncated = await tabRail
    .locator(`${editorTabSelector("/workspace/customer-onboarding-overview.mmd")} .workbench-tab__label`)
    .evaluate((node) => node.scrollWidth > node.clientWidth);

  expect(longTabTruncated).toBe(true);
  await expectActiveTab(
    page,
    "/workspace/technical-discovery-notes.mmd",
    "technical-discovery-notes.mmd"
  );
});

test("shows the empty workbench guide when no file is open and uses the header plus button to start file creation", async ({ page }) => {
  await page.addInitScript(() => {
    const api = (window as Window & {
      __MERMAID_TOOL_DESKTOP_API__?: {
        chooseWorkspaceDirectory?: () => Promise<unknown>;
        openWorkspace?: () => Promise<unknown>;
      };
    }).__MERMAID_TOOL_DESKTOP_API__;

    if (!api?.chooseWorkspaceDirectory || !api.openWorkspace) {
      return;
    }

    const originalChooseWorkspaceDirectory = api.chooseWorkspaceDirectory;
    const originalOpenWorkspace = api.openWorkspace;

    api.chooseWorkspaceDirectory = async () => {
      const result = await originalChooseWorkspaceDirectory();
      return {
        ...result,
        suggestedFilePath: null
      };
    };
    api.openWorkspace = async (...args: unknown[]) => {
      const result = await originalOpenWorkspace(...args);
      return {
        ...result,
        suggestedFilePath: null
      };
    };
  });

  await page.goto("/#/welcome");
  await page.getByRole("button", { name: "Open Workspace" }).click();

  await expect(page).toHaveURL(/#\/app$/);
  await expect(page.getByText("No file open")).toBeVisible();
  await expect(page.getByText("Create a new diagram")).toHaveCount(0);
  await expect(page.getByText("Nothing rendered yet")).toHaveCount(0);

  await page.getByRole("button", { name: "Create a new diagram" }).click();
  await expect(page.getByText("Create a new diagram")).toBeVisible();

  const createNameInput = page.getByTestId("workbench-create-name-input");
  const firstCreateCard = page.getByRole("button", { name: "New Mermaid File" });
  const createNameBox = await createNameInput.boundingBox();
  const firstCreateCardBox = await firstCreateCard.boundingBox();

  if (!createNameBox || !firstCreateCardBox) {
    throw new Error("Create guide layout was not rendered");
  }

  expect(createNameBox.y).toBeLessThan(firstCreateCardBox.y);

  await page.getByRole("button", { name: "New draw.io File" }).click();
  await expect(page.getByTestId("workspace-shell").locator("input[type='text']")).toHaveCount(0);
  await expectActiveTab(page, "/workspace/untitled.drawio", "untitled.drawio");
  await expect(page.getByText("/workspace/untitled.drawio", { exact: true })).toBeVisible();
});

test("allows an optional file name in the create guide before creating a workspace file", async ({ page }) => {
  await page.addInitScript(() => {
    const api = (window as Window & {
      __MERMAID_TOOL_DESKTOP_API__?: {
        chooseWorkspaceDirectory?: () => Promise<unknown>;
        openWorkspace?: () => Promise<unknown>;
      };
    }).__MERMAID_TOOL_DESKTOP_API__;

    if (!api?.chooseWorkspaceDirectory || !api.openWorkspace) {
      return;
    }

    const originalChooseWorkspaceDirectory = api.chooseWorkspaceDirectory;
    const originalOpenWorkspace = api.openWorkspace;

    api.chooseWorkspaceDirectory = async () => {
      const result = await originalChooseWorkspaceDirectory();
      return {
        ...result,
        suggestedFilePath: null
      };
    };
    api.openWorkspace = async (...args: unknown[]) => {
      const result = await originalOpenWorkspace(...args);
      return {
        ...result,
        suggestedFilePath: null
      };
    };
  });

  await page.goto("/#/welcome");
  await page.getByRole("button", { name: "Open Workspace" }).click();
  await page.getByRole("button", { name: "Create a new diagram" }).click();

  await page.getByTestId("workbench-create-name-input").fill("release-plan.drawio");
  await page.getByRole("button", { name: "New draw.io File" }).click();

  await expect(page.getByTestId("workspace-shell").locator("input[type='text']")).toHaveCount(0);
  await expectActiveTab(page, "/workspace/release-plan.drawio", "release-plan.drawio");
  await expect(page.getByText("/workspace/release-plan.drawio", { exact: true })).toBeVisible();
});

test("shows Mermaid repair actions after an invalid result and recovers on manual repair", async ({ page }) => {
  await page.goto("/#/welcome");

  await page.getByRole("button", { name: "Open Workspace" }).click();
  await expect(page).toHaveURL(/#\/app$/);

  await page.evaluate(() => {
    let requestCount = 0;
    const api = (window as Window & {
      __MERMAID_TOOL_DESKTOP_API__?: {
        generateAiMermaidStream?: () => Promise<{ mermaidText: string; model: string }>;
      };
    }).__MERMAID_TOOL_DESKTOP_API__;

    if (!api) {
      throw new Error("Desktop API is not available");
    }

    api.generateAiMermaidStream = async () => {
      requestCount += 1;

      if (requestCount < 3) {
        return {
          mermaidText: "flowchart TD\n  A[Start] --> B[Broken",
          model: "mock-model"
        };
      }

      return {
        mermaidText: "flowchart TD\n  A[Start] --> B[Recovered]",
        model: "mock-model"
      };
    };
  });

  await page.getByRole("button", { name: "AI+" }).click();
  await page.getByPlaceholder("Describe the process, decisions, and labels you want in the diagram.").fill("Make the flow resilient");
  await page.getByRole("button", { name: "Generate" }).click();

  await expect(page.getByRole("button", { name: "Repair" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Discard" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Accept" })).toHaveCount(0);

  await page.getByRole("button", { name: "Repair" }).click();

  await expect(page.getByRole("button", { name: "Accept" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Accept" })).toBeEnabled();
  await expect(page.getByRole("button", { name: "Compare" })).toBeVisible();
});

test("prompts before switching files when a Mermaid AI draft is still open", async ({ page }) => {
  await page.goto("/#/welcome");

  await page.getByRole("button", { name: "Open Workspace" }).click();
  await expect(page).toHaveURL(/#\/app$/);

  await page.getByRole("button", { name: "AI+" }).click();
  await page.getByPlaceholder("Describe the process, decisions, and labels you want in the diagram.").fill("Create a compact flow");
  await page.getByRole("button", { name: "Generate" }).click();
  await expect(page.getByRole("button", { name: "Accept" })).toBeEnabled();

  const referenceRow = page.locator("[data-workspace-row='true']").filter({ hasText: "reference.mmd" }).first();

  const dismissedDialogMessage = new Promise<string>((resolve) => {
    page.once("dialog", async (dialog) => {
      resolve(dialog.message());
      await dialog.dismiss();
    });
  });
  await referenceRow.click();
  expect(await dismissedDialogMessage).toContain("Discard the current AI draft");

  await expect(page.getByRole("button", { name: "Accept" })).toBeVisible();
  await expectActiveTab(page, "/workspace/diagram.mmd", "diagram.mmd");

  const acceptedDialogMessage = new Promise<string>((resolve) => {
    page.once("dialog", async (dialog) => {
      resolve(dialog.message());
      await dialog.accept();
    });
  });
  await referenceRow.click();
  expect(await acceptedDialogMessage).toContain("Discard the current AI draft");

  await expect(page.getByRole("button", { name: "Accept" })).toHaveCount(0);
  await expectActiveTab(page, "/workspace/reference.mmd", "reference.mmd");
});

test("shows a drag ghost when dragging files from the workspace tree", async ({ page }) => {
  await page.goto("/#/welcome");

  await page.getByRole("button", { name: "Open Workspace" }).click();
  await expect(page).toHaveURL(/#\/app$/);

  const sourceRow = page.locator("[data-workspace-row='true']").filter({ hasText: "diagram.mmd" }).first();
  await sourceRow.evaluate((node) => {
    node.scrollIntoView({
      block: "center",
      inline: "nearest"
    });
  });
  await expect(sourceRow).toBeVisible();

  const dragPoints = await page.evaluate(() => {
    const rows = Array.from(document.querySelectorAll("[data-workspace-row='true']"));
    const source = rows.find((node) => node.textContent?.includes("diagram.mmd"));

    if (!(source instanceof HTMLElement)) {
      return null;
    }

    const sourceRect = source.getBoundingClientRect();
    const anchorX = (rect: DOMRect) => rect.left + Math.min(28, rect.width - 12);
    const anchorY = (rect: DOMRect) => rect.top + rect.height / 2;

    return {
      source: {
        x: anchorX(sourceRect),
        y: anchorY(sourceRect)
      },
      preview: {
        x: anchorX(sourceRect) + 18,
        y: anchorY(sourceRect) + 10
      }
    };
  });

  if (!dragPoints) {
    throw new Error("Workspace drag rows were not rendered");
  }

  await sourceRow.dispatchEvent("pointerdown", {
    button: 0,
    buttons: 1,
    clientX: dragPoints.source.x,
    clientY: dragPoints.source.y,
    pointerType: "mouse"
  });
  await page.evaluate((point) => {
    window.dispatchEvent(new PointerEvent("pointermove", {
      bubbles: true,
      button: 0,
      buttons: 1,
      clientX: point.x,
      clientY: point.y,
      pointerType: "mouse"
    }));
  }, dragPoints.preview);
  await expect(page.getByTestId("workspace-drag-preview")).toBeVisible();
  await page.evaluate((point) => {
    window.dispatchEvent(new PointerEvent("pointerup", {
      bubbles: true,
      button: 0,
      buttons: 0,
      clientX: point.x,
      clientY: point.y,
      pointerType: "mouse"
    }));
  }, dragPoints.preview);

  await expect(page.getByTestId("workspace-drag-preview")).toHaveCount(0);
});
