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
  await expect(page.getByText("Original").first()).toBeVisible();
  await expect(page.getByText("AI Proposal").first()).toBeVisible();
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

  await createTrigger.click();
  await expect(page.getByRole("menuitem", { name: "New Mermaid file" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "New draw.io file" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "New mindmap file" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "New folder" })).toHaveCount(0);
  await page.getByRole("menuitem", { name: "New draw.io file" }).click();

  const pendingInput = page.locator("aside input[type='text']").last();
  await expect(pendingInput).toHaveValue("untitled");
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
  const pendingInput = page.getByTestId("workspace-shell").locator("input[type='text']").last();
  await expect(pendingInput).toHaveValue("untitled");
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
  await expect(page.getByRole("button", { name: "Cancel" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Accept" })).toHaveCount(0);

  await page.getByRole("button", { name: "Repair" }).click();

  await expect(page.getByRole("button", { name: "Accept" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Accept" })).toBeEnabled();
  await expect(page.getByText("AI Proposal").first()).toBeVisible();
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

test("shows a drag ghost and moves files into folders from the workspace tree", async ({ page }) => {
  await page.goto("/#/welcome");

  await page.getByRole("button", { name: "Open Workspace" }).click();
  await expect(page).toHaveURL(/#\/app$/);

  await page.getByTestId("workspace-blank-area").click({ button: "right" });
  await page.getByRole("menuitem", { name: "New folder" }).click();

  const pendingFolderInput = page.locator("aside input[type='text']").last();
  await expect(pendingFolderInput).toBeVisible();
  await pendingFolderInput.fill("Designs");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Designs", { exact: true })).toBeVisible();

  const sourceRow = page.locator("[data-workspace-row='true']").filter({ hasText: "diagram.mmd" }).first();
  const folderRow = page.locator("[data-workspace-row='true']").filter({ hasText: "Designs" }).first();
  const sourceBox = await sourceRow.boundingBox();
  const folderBox = await folderRow.boundingBox();

  if (!sourceBox || !folderBox) {
    throw new Error("Workspace drag rows were not rendered");
  }

  await page.mouse.move(sourceBox.x + sourceBox.width / 2, sourceBox.y + sourceBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(sourceBox.x + sourceBox.width / 2 + 18, sourceBox.y + sourceBox.height / 2 + 10, {
    steps: 6
  });
  await expect(page.getByTestId("workspace-drag-preview")).toBeVisible();
  await page.mouse.move(folderBox.x + folderBox.width / 2, folderBox.y + folderBox.height / 2, {
    steps: 10
  });
  await page.mouse.up();

  await expect(page.getByText("Moved diagram.mmd.")).toBeVisible();
  await expect(page.getByTestId("workspace-drag-preview")).toHaveCount(0);
});
