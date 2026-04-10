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
        text: `<mxfile host="app.diagrams.net" modified="2026-04-01T00:00:00.000Z" agent="FlowDesk" version="29.6.7" type="device" compressed="false">
  <diagram id="page-1" name="Page-1">
    <mxGraphModel dx="1366" dy="768" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="850" pageHeight="1100" background="none" math="0" shadow="0">
      <root>
        <mxCell id="0" />
        <mxCell id="1" parent="0" />
      </root>
    </mxGraphModel>
  </diagram>
</mxfile>`,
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
    const buildConversationSummary = (filePath: string, tool: "mermaid" | "drawio" | "mindmap") => ({
      id: `${tool}:${filePath}`,
      title: `Shared ${tool} conversation`,
      tool,
      filePath,
      active: true,
      archivedAt: null,
      createdAt: "2026-04-06T00:00:00.000Z",
      updatedAt: "2026-04-06T00:00:00.000Z"
    });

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
      async listAiConversations({ filePath, tool }: { filePath: string; tool: "mermaid" | "drawio" | "mindmap" }) {
        return [buildConversationSummary(filePath, tool)];
      },
      async createAiConversation({ filePath, tool, title }: { filePath: string; tool: "mermaid" | "drawio" | "mindmap"; title: string }) {
        return {
          ...buildConversationSummary(filePath, tool),
          title
        };
      },
      async setAiConversationActive() {
        return true;
      },
      async getAiConversation({ conversationId }: { conversationId: string }) {
        const [tool = "drawio", ...filePathParts] = conversationId.split(":");
        const filePath = filePathParts.join(":");
        const conversation = buildConversationSummary(
          filePath || `${rootPath}/architecture.drawio`,
          tool === "mindmap" || tool === "mermaid" ? tool : "drawio"
        );

        return {
          conversation,
          messages: [],
          runs: [],
          versions: []
        };
      },
      async listAiShapeLibraryPacks() {
        return [];
      },
      async getAiShapeLibraryDetail() {
        return null;
      },
      async listSkillPackages() {
        return [];
      },
      async getWorkspaceCapabilityTrustStatus({ workspaceRoot }: { workspaceRoot: string }) {
        return {
          workspaceRoot,
          trusted: true,
          trustRequired: false,
          flowdeskDiscovered: false,
          hasWorkspaceRules: false,
          projectSkillCount: 0
        };
      },
      async setWorkspaceCapabilityTrustStatus({ workspaceRoot, trusted }: { workspaceRoot: string; trusted: boolean }) {
        return {
          workspaceRoot,
          trusted,
          trustRequired: false,
          flowdeskDiscovered: false,
          hasWorkspaceRules: false,
          projectSkillCount: 0
        };
      },
      async resolveCapabilityPlan() {
        return {
          capabilityPlanId: "mock-plan",
          capabilitySnapshotHash: "mock-hash",
          projectSkillPackages: [],
          projectSkillPackageIds: [],
          selectedShapeLibraryPackIds: [],
          suggestedBuiltinSkillIds: [],
          slashSkillSuggestions: [],
          notes: []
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
  const formatPanelToggle = drawioFrame.locator(
    '[data-mermaid-role="panel-header-toggle"][data-panel-role="format"]'
  );
  const formatRail = drawioFrame.locator('[data-mermaid-role="panel-toggle-rail"][data-role="format"]');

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

  await outerShapesButton.click();
  await expect(shapesPanelToggle).toBeHidden();
  await expect(shapesRail).toHaveAttribute("data-state", "collapsed");

  await outerShapesButton.click();
  await expect(shapesPanelToggle).toBeVisible();
  await expect(shapesRail).toHaveAttribute("data-state", "expanded");

  await outerFormatButton.click();
  await expect(formatPanelToggle).toBeHidden();
  await expect(formatRail).toHaveAttribute("data-state", "collapsed");

  await outerFormatButton.click();
  await expect(formatPanelToggle).toBeVisible();
  await expect(formatRail).toHaveAttribute("data-state", "expanded");

  await shapesRail.evaluate((node: HTMLElement) => node.click());
  await expect(shapesPanelToggle).toBeHidden();
  await expect(shapesRail).toHaveAttribute("data-state", "collapsed");

  await shapesRail.evaluate((node: HTMLElement) => {
    const rect = node.getBoundingClientRect();

    node.dispatchEvent(new MouseEvent("click", {
      bubbles: true,
      cancelable: true,
      clientX: rect.left + rect.width / 2,
      clientY: rect.top + Math.max(64, rect.height / 2)
    }));
  });
  await expect(shapesPanelToggle).toBeHidden();
  await expect(shapesRail).toHaveAttribute("data-state", "collapsed");

  await shapesRail.evaluate((node: HTMLElement) => {
    const side = node.dataset.side === "right" ? "right" : "left";
    const rect = node.getBoundingClientRect();
    const buttonSize = 28;
    const buttonInset = 6;
    const buttonTop = 10;
    const clientX = side === "right"
      ? rect.right - buttonInset - buttonSize / 2
      : rect.left + buttonInset + buttonSize / 2;
    const clientY = rect.top + buttonTop + buttonSize / 2;

    node.dispatchEvent(new MouseEvent("click", {
      bubbles: true,
      cancelable: true,
      clientX,
      clientY
    }));
  });
  await expect(shapesPanelToggle).toBeVisible();
  await expect(shapesRail).toHaveAttribute("data-state", "expanded");
});

test("keeps draw.io side panels clear of the surrounding shell handles", async ({ page }) => {
  await page.addInitScript(() => {
    window.localStorage.setItem("mermaid-tool.ai-dock-open", "true");
  });
  await page.setViewportSize({ width: 1680, height: 900 });

  await page.goto("/#/welcome");

  await page.getByRole("button", { name: "Open Workspace" }).click();
  await expect(page).toHaveURL(/#\/app$/);

  await page
    .locator("[data-workspace-row='true']")
    .filter({ hasText: "architecture.drawio" })
    .first()
    .click();

  const drawioFrame = page.frameLocator("iframe.drawio-frame");
  const shapesPanel = drawioFrame.locator('.mxWindow[data-mermaid-panel="shapes"][data-mermaid-panel-dock="left"]');
  const formatPanel = drawioFrame.locator('.mxWindow[data-mermaid-panel="format"][data-mermaid-panel-dock="right"]');
  const shapesRail = drawioFrame.locator('[data-mermaid-role="panel-toggle-rail"][data-role="shapes"]');
  const formatRail = drawioFrame.locator('[data-mermaid-role="panel-toggle-rail"][data-role="format"]');
  const workspaceHandle = page.getByTestId("workspace-sidebar-handle");
  const dockHandle = page.getByRole("button", { name: "Resize AI dock" });
  const outerShapesButton = page.getByRole("button", { name: "Toggle draw.io shapes panel" });
  const outerFormatButton = page.getByRole("button", { name: "Toggle draw.io format panel" });

  await expect(drawioFrame.locator(".geDiagramContainer").first()).toBeVisible();

  if (await shapesPanel.count() === 0) {
    await outerShapesButton.click();
  }

  if (await formatPanel.count() === 0) {
    await outerFormatButton.click();
  }

  await expect
    .poll(async () => ({
      panelCount: await drawioFrame.locator(".mxWindow[data-mermaid-panel]").count(),
      railCount: await drawioFrame.locator('[data-mermaid-role="panel-toggle-rail"]').count()
    }))
    .toEqual({
      panelCount: 2,
      railCount: 2
    });
  await expect(shapesPanel).toBeVisible();
  await expect(formatPanel).toBeVisible();
  await expect(shapesRail).toBeVisible();
  await expect(formatRail).toBeVisible();
  await expect(workspaceHandle).toBeVisible();
  await expect(dockHandle).toBeVisible();

  const [
    shapesPanelBox,
    formatPanelBox,
    shapesRailBox,
    formatRailBox,
    workspaceHandleBox,
    dockHandleBox
  ] = await Promise.all([
    shapesPanel.boundingBox(),
    formatPanel.boundingBox(),
    shapesRail.boundingBox(),
    formatRail.boundingBox(),
    workspaceHandle.boundingBox(),
    dockHandle.boundingBox()
  ]);

  expect(shapesPanelBox).not.toBeNull();
  expect(formatPanelBox).not.toBeNull();
  expect(shapesRailBox).not.toBeNull();
  expect(formatRailBox).not.toBeNull();
  expect(workspaceHandleBox).not.toBeNull();
  expect(dockHandleBox).not.toBeNull();

  expect((shapesPanelBox?.x ?? 0)).toBeGreaterThanOrEqual(
    (workspaceHandleBox?.x ?? 0) + (workspaceHandleBox?.width ?? 0) - 1
  );
  expect((shapesRailBox?.x ?? 0)).toBeGreaterThanOrEqual(
    (workspaceHandleBox?.x ?? 0) + (workspaceHandleBox?.width ?? 0) - 1
  );
  expect((formatPanelBox?.x ?? 0) + (formatPanelBox?.width ?? 0)).toBeLessThanOrEqual(
    (dockHandleBox?.x ?? 0) + 1
  );
  expect((formatRailBox?.x ?? 0) + (formatRailBox?.width ?? 0)).toBeLessThanOrEqual(
    (dockHandleBox?.x ?? 0) + 1
  );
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
