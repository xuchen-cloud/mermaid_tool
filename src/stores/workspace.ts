import { computed, ref } from "vue";
import { defineStore } from "pinia";

import { getDocumentKindForWorkspaceFileType } from "@/workspace-file-types.js";
import { getDesktopApi } from "@/services/desktopApi";
import {
  loadWorkspaceFile,
  loadWorkspaceRoot,
  loadWorkspaceSortMode,
  saveWorkspaceRoot,
  saveWorkspaceSortMode
} from "@/services/storage";
import { t } from "@/services/i18n";
import { useAiStore } from "@/stores/ai";
import { useAppStore } from "@/stores/app";
import { useDocumentStore } from "@/stores/document";
import { useUiStore } from "@/stores/ui";
import { useWindowSessionStore } from "@/stores/windowSession";
import type {
  WorkspaceDropTarget,
  WorkspaceFileType,
  WorkspaceNode,
  WorkspaceOpenResult,
  WorkspaceSortMode,
  WorkspaceTreeState
} from "@/types/workbench";

const fileExtensions: Record<WorkspaceFileType, string> = {
  mermaid: ".mmd",
  drawio: ".drawio",
  mindmap: ".mindmap"
};

function buildEmptyState(): WorkspaceTreeState {
  return {
    rootPath: null,
    rootNode: null,
    nodesByPath: {},
    childrenByPath: {},
    loadedPaths: [],
    expandedPaths: [],
    selectedPath: null,
    openTabs: [],
    sortMode: loadWorkspaceSortMode(),
    renamingNodePath: null,
    renameDraft: "",
    pendingCreate: null,
    dragState: null
  };
}

function normalizePath(value: string | null | undefined) {
  return String(value ?? "").replace(/\\/g, "/");
}

function pathWithinRoot(rootPath: string | null, path: string | null) {
  const normalizedRoot = normalizePath(rootPath);
  const normalizedPath = normalizePath(path);

  if (!normalizedRoot || !normalizedPath) {
    return false;
  }

  return (
    normalizedPath === normalizedRoot ||
    normalizedPath.startsWith(`${normalizedRoot}/`)
  );
}

function isSameOrDescendantPath(path: string | null, ancestorPath: string | null) {
  const normalizedPath = normalizePath(path);
  const normalizedAncestorPath = normalizePath(ancestorPath);

  if (!normalizedPath || !normalizedAncestorPath) {
    return false;
  }

  return (
    normalizedPath === normalizedAncestorPath ||
    normalizedPath.startsWith(`${normalizedAncestorPath}/`)
  );
}

function basename(path: string | null | undefined) {
  const normalized = normalizePath(path);
  const parts = normalized.split("/");
  return parts[parts.length - 1] ?? "";
}

function dirname(path: string | null | undefined) {
  const normalized = normalizePath(path);
  const lastSlash = normalized.lastIndexOf("/");
  if (lastSlash <= 0) {
    return normalized;
  }
  return normalized.slice(0, lastSlash);
}

function normalizeNode(node: WorkspaceNode): WorkspaceNode {
  return {
    ...node,
    type: node.type ?? (node as WorkspaceNode & { nodeType?: WorkspaceNode["type"] }).nodeType ?? "file"
  };
}

function createPendingNode(state: WorkspaceTreeState): WorkspaceNode | null {
  const pending = state.pendingCreate;
  if (!pending) {
    return null;
  }

  return {
    type: pending.kind,
    fileType: pending.fileType ?? null,
    name: pending.draftName,
    path: pending.tempPath,
    updatedAt: pending.updatedAt,
    createdAt: pending.createdAt,
    fileCount: 0,
    children: pending.kind === "directory" ? [] : null
  };
}

function compareWorkspaceNodeNames(left: WorkspaceNode, right: WorkspaceNode) {
  const leftName = left.name.toLowerCase();
  const rightName = right.name.toLowerCase();

  if (leftName < rightName) {
    return -1;
  }

  if (leftName > rightName) {
    return 1;
  }

  return 0;
}

function compareWorkspaceNodesForSortMode(
  left: WorkspaceNode,
  right: WorkspaceNode,
  sortMode: WorkspaceSortMode
) {
  if (sortMode === "name" && left.type !== right.type) {
    return left.type === "directory" ? -1 : 1;
  }

  if (sortMode === "updated" || sortMode === "created") {
    const leftTime = sortMode === "updated" ? left.updatedAt : left.createdAt;
    const rightTime = sortMode === "updated" ? right.updatedAt : right.createdAt;

    if (rightTime !== leftTime) {
      return rightTime - leftTime;
    }
  }

  return compareWorkspaceNodeNames(left, right);
}

function getDraftBaseName(name: string, fileType?: WorkspaceFileType | null) {
  const trimmed = String(name ?? "").trim();
  if (!trimmed) {
    return "";
  }

  if (!fileType) {
    return trimmed;
  }

  const extension = fileExtensions[fileType];
  return trimmed.endsWith(extension) ? trimmed.slice(0, -extension.length) : trimmed;
}

function getDefaultDraftName(kind: "file" | "directory") {
  if (kind === "directory") {
    return "New Folder";
  }

  return "untitled";
}

function normalizeCreateDraftName(
  name: string | null | undefined,
  kind: "file" | "directory",
  fileType?: WorkspaceFileType | null
) {
  const trimmed = String(name ?? "").trim();
  if (!trimmed) {
    return "";
  }

  if (kind === "directory") {
    return trimmed;
  }

  return getDraftBaseName(trimmed, fileType);
}

function remapPathAfterMove(originalPath: string | null, sourcePath: string, targetPath: string) {
  const normalizedOriginalPath = normalizePath(originalPath);
  const normalizedSourcePath = normalizePath(sourcePath);
  const normalizedTargetPath = normalizePath(targetPath);

  if (!normalizedOriginalPath) {
    return null;
  }

  if (normalizedOriginalPath === normalizedSourcePath) {
    return normalizedTargetPath;
  }

  if (!isSameOrDescendantPath(normalizedOriginalPath, normalizedSourcePath)) {
    return normalizedOriginalPath;
  }

  return `${normalizedTargetPath}${normalizedOriginalPath.slice(normalizedSourcePath.length)}`;
}

function uniquePaths(paths: Array<string | null | undefined>) {
  const seen = new Set<string>();
  const nextPaths: string[] = [];

  for (const path of paths) {
    const normalizedPath = normalizePath(path);
    if (!normalizedPath || seen.has(normalizedPath)) {
      continue;
    }

    seen.add(normalizedPath);
    nextPaths.push(normalizedPath);
  }

  return nextPaths;
}

function remapOpenTabPaths(paths: string[], sourcePath: string, targetPath: string) {
  return uniquePaths(
    paths.map((path) => remapPathAfterMove(path, sourcePath, targetPath))
  );
}

function removeOpenTabsWithinPath(paths: string[], targetPath: string) {
  return paths.filter((path) => !isSameOrDescendantPath(path, targetPath));
}

function findAdjacentOpenTabPath(
  paths: string[],
  isRemoved: (path: string) => boolean,
  anchorPath: string | null
) {
  const anchorIndex = anchorPath ? paths.indexOf(anchorPath) : -1;

  if (anchorIndex >= 0) {
    for (let index = anchorIndex + 1; index < paths.length; index += 1) {
      if (!isRemoved(paths[index])) {
        return paths[index];
      }
    }

    for (let index = anchorIndex - 1; index >= 0; index -= 1) {
      if (!isRemoved(paths[index])) {
        return paths[index];
      }
    }
  }

  return paths.find((path) => !isRemoved(path)) ?? null;
}

export const useWorkspaceStore = defineStore("workspace", () => {
  const state = ref<WorkspaceTreeState>(buildEmptyState());
  const opening = ref(false);
  const busyPath = ref<string | null>(null);
  const dragSuppressUntil = ref(0);

  const rootPath = computed(() => state.value.rootPath);
  const hasWorkspace = computed(() => Boolean(state.value.rootPath));
  const selectedNode = computed(() => {
    const selectedPath = state.value.selectedPath;
    return selectedPath ? state.value.nodesByPath[selectedPath] ?? null : null;
  });

  async function confirmContextualAiCloseIfNeeded() {
    return useAiStore().prepareActiveContextualAiForNavigation();
  }

  function resetInlineEditState() {
    state.value.renamingNodePath = null;
    state.value.renameDraft = "";
    state.value.pendingCreate = null;
  }

  function resetState(
    rootResult?: Pick<WorkspaceOpenResult, "rootPath" | "root" | "children">,
    openTabs: string[] = []
  ) {
    state.value = {
      rootPath: rootResult?.rootPath ?? null,
      rootNode: rootResult?.root ?? null,
      nodesByPath: rootResult?.root
        ? {
            [rootResult.root.path]: normalizeNode(rootResult.root)
          }
        : {},
      childrenByPath: {},
      loadedPaths: rootResult?.rootPath ? [rootResult.rootPath] : [],
      expandedPaths: rootResult?.rootPath ? [rootResult.rootPath] : [],
      selectedPath: null,
      openTabs: uniquePaths(openTabs),
      sortMode: state.value.sortMode,
      renamingNodePath: null,
      renameDraft: "",
      pendingCreate: null,
      dragState: null
    };

    if (rootResult?.rootPath && rootResult.children) {
      applyChildren(rootResult.rootPath, rootResult.children);
    }
  }

  function applyChildren(directoryPath: string, children: WorkspaceNode[]) {
    state.value.childrenByPath[directoryPath] = [];
    for (const child of children.map(normalizeNode)) {
      state.value.nodesByPath[child.path] = child;
      state.value.childrenByPath[directoryPath].push(child.path);
    }
  }

  async function openWorkspaceFromPicker() {
    opening.value = true;

    try {
      const api = getDesktopApi(["chooseWorkspaceDirectory"]);
      const result = await api.chooseWorkspaceDirectory({
        sortMode: state.value.sortMode
      });

      if (result.canceled || !result.rootPath || !result.root || !result.children) {
        return false;
      }

      if (!(await confirmContextualAiCloseIfNeeded())) {
        return false;
      }

      const documentStore = useDocumentStore();
      await documentStore.flushPendingChanges();
      await applyOpenResult({
        rootPath: result.rootPath,
        root: result.root,
        children: result.children,
        suggestedFilePath: result.suggestedFilePath ?? null
      });
      useAppStore().setStatus({
        tone: "success",
        label: t("status.workspaceBadge"),
        message: t("status.workspaceOpened", { path: result.rootPath })
      });
      return true;
    } finally {
      opening.value = false;
    }
  }

  async function restoreWorkspace() {
    const storedRoot = loadWorkspaceRoot();
    if (!storedRoot) {
      return false;
    }

    try {
      await openWorkspace(storedRoot, loadWorkspaceFile());
      return true;
    } catch {
      resetState();
      persistWorkspaceRoot(null);
      return false;
    }
  }

  async function openWorkspace(rootPathValue: string, preferredFilePath?: string | null) {
    if (!(await confirmContextualAiCloseIfNeeded())) {
      return;
    }

    const documentStore = useDocumentStore();
    await documentStore.flushPendingChanges();
    const api = getDesktopApi(["openWorkspace"]);
    const result = await api.openWorkspace({
      rootPath: rootPathValue,
      sortMode: state.value.sortMode
    });
    await applyOpenResult(result, preferredFilePath);
  }

  async function applyOpenResult(
    result: WorkspaceOpenResult,
    preferredFilePath?: string | null
  ) {
    const previousRootPath = state.value.rootPath;
    const preservedOpenTabs = previousRootPath === result.rootPath
      ? state.value.openTabs.filter((path) => pathWithinRoot(result.rootPath, path))
      : [];

    resetState(result, preservedOpenTabs);
    persistWorkspaceRoot(result.rootPath);
    useWindowSessionStore().rememberWorkspace(result.rootPath, result.root.name);

    const targetPath =
      preferredFilePath && pathWithinRoot(result.rootPath, preferredFilePath)
        ? preferredFilePath
        : result.suggestedFilePath ?? null;

    if (targetPath) {
      await ensureAncestorsLoaded(targetPath);
      await selectPath(targetPath);
      return;
    }

    const documentStore = useDocumentStore();
    useUiStore().setWorkbenchMainMode("default");
    documentStore.resetEmptyDocument();
  }

  async function ensureAncestorsLoaded(filePath: string) {
    const root = state.value.rootPath;
    if (!root || !pathWithinRoot(root, filePath)) {
      return;
    }

    const relative = normalizePath(filePath).slice(normalizePath(root).length).replace(/^\//, "");
    if (!relative) {
      return;
    }

    let currentPath = normalizePath(root);
    for (const segment of relative.split("/").slice(0, -1)) {
      currentPath = `${currentPath}/${segment}`;
      await loadChildren(currentPath);
      if (!state.value.expandedPaths.includes(currentPath)) {
        state.value.expandedPaths.push(currentPath);
      }
    }
  }

  async function loadChildren(directoryPath: string) {
    if (state.value.loadedPaths.includes(directoryPath)) {
      return;
    }

    const api = getDesktopApi(["readWorkspaceChildren"]);
    const result = await api.readWorkspaceChildren({
      directoryPath,
      sortMode: state.value.sortMode
    });

    applyChildren(result.directoryPath, result.children);
    state.value.loadedPaths.push(directoryPath);
  }

  async function refreshWorkspace(preferredPath?: string | null) {
    if (!state.value.rootPath) {
      return;
    }

    const documentStore = useDocumentStore();
    await documentStore.flushPendingChanges();
    await openWorkspace(
      state.value.rootPath,
      preferredPath === undefined ? state.value.selectedPath : preferredPath
    );
  }

  async function selectPath(path: string) {
    let node = state.value.nodesByPath[path];
    if (!node && state.value.rootPath && pathWithinRoot(state.value.rootPath, path)) {
      await ensureAncestorsLoaded(path);
      node = state.value.nodesByPath[path];
    }

    if (!node) {
      return;
    }

    resetInlineEditState();
    clearDragState();

    if (node.type === "directory") {
      await toggleExpanded(path);
      state.value.selectedPath = path;
      return;
    }

    const documentStore = useDocumentStore();
    const uiStore = useUiStore();
    if (documentStore.snapshot.path === path) {
      state.value.selectedPath = path;
      state.value.openTabs = uniquePaths([...state.value.openTabs, path]);
      uiStore.setWorkbenchMainMode("default");
      return;
    }

    if (!(await confirmContextualAiCloseIfNeeded())) {
      return;
    }

    await documentStore.flushPendingChanges();
    state.value.selectedPath = path;
    uiStore.setWorkbenchMainMode("default");
    await documentStore.openDocument(path);
    state.value.openTabs = uniquePaths([...state.value.openTabs, path]);
  }

  async function closeTab(path: string) {
    if (!state.value.openTabs.includes(path)) {
      return;
    }

    const documentStore = useDocumentStore();
    const isActiveTab = documentStore.snapshot.path === path;

    if (!isActiveTab) {
      state.value.openTabs = state.value.openTabs.filter((openPath) => openPath !== path);

      if (state.value.selectedPath === path) {
        state.value.selectedPath = documentStore.snapshot.path;
      }

      return;
    }

    if (!(await confirmContextualAiCloseIfNeeded())) {
      return;
    }

    await documentStore.flushPendingChanges();
    const nextPath = findAdjacentOpenTabPath(
      state.value.openTabs,
      (openPath) => openPath === path,
      path
    );

    state.value.openTabs = state.value.openTabs.filter((openPath) => openPath !== path);

    if (nextPath) {
      await ensureAncestorsLoaded(nextPath);
      state.value.selectedPath = nextPath;
      await documentStore.openDocument(nextPath);
      return;
    }

    if (state.value.selectedPath === path) {
      state.value.selectedPath = null;
    }

    useUiStore().setWorkbenchMainMode("default");
    documentStore.resetEmptyDocument();
  }

  async function toggleExpanded(path: string) {
    const node = state.value.nodesByPath[path];
    if (!node || node.type !== "directory") {
      return;
    }

    if (state.value.expandedPaths.includes(path)) {
      state.value.expandedPaths = state.value.expandedPaths.filter((value) => value !== path);
      return;
    }

    await loadChildren(path);
    state.value.expandedPaths.push(path);
  }

  async function beginCreateEntry(options: {
    parentPath: string;
    kind: "file" | "directory";
    fileType?: WorkspaceFileType;
    draftName?: string;
  }) {
    if (!state.value.rootPath) {
      return;
    }

    resetInlineEditState();
    if (options.parentPath !== state.value.rootPath) {
      await loadChildren(options.parentPath);
      if (!state.value.expandedPaths.includes(options.parentPath)) {
        state.value.expandedPaths.push(options.parentPath);
      }
    }

    const now = Date.now();
    const normalizedDraftName = normalizeCreateDraftName(
      options.draftName,
      options.kind,
      options.fileType
    );

    state.value.pendingCreate = {
      parentPath: options.parentPath,
      kind: options.kind,
      fileType: options.fileType ?? null,
      draftName: normalizedDraftName || getDefaultDraftName(options.kind),
      tempPath: `__pending__:${options.parentPath}:${now}`,
      createdAt: now,
      updatedAt: now
    };
  }

  async function createWorkspaceFile(options: {
    parentPath: string;
    fileType: WorkspaceFileType;
    draftName?: string | null;
  }) {
    const root = state.value.rootPath;
    if (!root) {
      return null;
    }

    const nextName = normalizeCreateDraftName(options.draftName, "file", options.fileType);
    const appStore = useAppStore();
    busyPath.value = options.parentPath;

    try {
      const api = getDesktopApi(["createWorkspaceEntry"]);
      const createOptions: Parameters<typeof api.createWorkspaceEntry>[0] = {
        parentPath: options.parentPath,
        kind: "file",
        fileType: options.fileType
      };

      if (nextName) {
        createOptions.name = nextName;
      }

      const result = await api.createWorkspaceEntry(createOptions);

      resetInlineEditState();
      await refreshWorkspace(result.path);
      appStore.setStatus({
        tone: "success",
        label: t("status.createdBadge"),
        message: t("status.workspaceCreated", {
          name: basename(result.path)
        })
      });

      return result;
    } catch (error) {
      appStore.setStatus({
        tone: "error",
        label: t("status.workspaceErrorBadge"),
        message: error instanceof Error ? error.message : String(error)
      });
      throw error;
    } finally {
      busyPath.value = null;
    }
  }

  function updatePendingCreateDraft(nextValue: string) {
    if (!state.value.pendingCreate) {
      return;
    }

    state.value.pendingCreate = {
      ...state.value.pendingCreate,
      draftName: nextValue
    };
  }

  async function commitPendingCreate() {
    const pending = state.value.pendingCreate;
    const root = state.value.rootPath;
    if (!pending || !root) {
      return null;
    }

    const nextName = pending.draftName.trim();
    if (!nextName) {
      cancelInlineEdit();
      return null;
    }

    const appStore = useAppStore();
    busyPath.value = pending.parentPath;

    try {
      const api = getDesktopApi(["createWorkspaceEntry"]);
      const result = await api.createWorkspaceEntry({
        parentPath: pending.parentPath,
        kind: pending.kind,
        name: pending.kind === "directory" ? nextName : getDraftBaseName(nextName, pending.fileType),
        fileType: pending.fileType ?? undefined
      });

      resetInlineEditState();
      await refreshWorkspace(result.path);

      if (result.kind === "file") {
        await selectPath(result.path);
      }

      appStore.setStatus({
        tone: "success",
        label: t("status.createdBadge"),
        message: t("status.workspaceCreated", {
          name: basename(result.path)
        })
      });

      return result;
    } catch (error) {
      appStore.setStatus({
        tone: "error",
        label: t("status.workspaceErrorBadge"),
        message: error instanceof Error ? error.message : String(error)
      });
      throw error;
    } finally {
      busyPath.value = null;
    }
  }

  function beginRenameEntry(path: string) {
    const node = state.value.nodesByPath[path];
    if (!node) {
      return;
    }

    state.value.pendingCreate = null;
    state.value.renamingNodePath = path;
    state.value.renameDraft =
      node.type === "file" ? getDraftBaseName(node.name, node.fileType) : node.name;
  }

  function updateRenameDraft(nextValue: string) {
    state.value.renameDraft = nextValue;
  }

  async function commitRename() {
    const path = state.value.renamingNodePath;
    const root = state.value.rootPath;
    if (!path || !root) {
      return null;
    }

    const target = state.value.nodesByPath[path];
    const nextName = target?.type === "file"
      ? getDraftBaseName(state.value.renameDraft.trim(), target.fileType)
      : state.value.renameDraft.trim();

    if (!target || !nextName) {
      cancelInlineEdit();
      return null;
    }

    const documentStore = useDocumentStore();
    const appStore = useAppStore();
    const renamingCurrentDocument = path === documentStore.snapshot.path;
    await documentStore.flushPendingChanges();
    busyPath.value = path;

    try {
      const api = getDesktopApi(["renameWorkspaceEntry"]);
      const result = await api.renameWorkspaceEntry({
        path,
        nextName
      });

      resetInlineEditState();
      state.value.openTabs = remapOpenTabPaths(state.value.openTabs, path, result.path);
      const nextSelectedPath = remapPathAfterMove(state.value.selectedPath, path, result.path);
      const nextDocumentPath = remapPathAfterMove(documentStore.snapshot.path, path, result.path);

      if (nextDocumentPath) {
        documentStore.updateOpenedPath(nextDocumentPath, basename(nextDocumentPath));
      }

      await refreshWorkspace(nextSelectedPath ?? nextDocumentPath ?? result.path);

      appStore.setStatus({
        tone: "success",
        label: t("status.renamedBadge"),
        message: t(
          renamingCurrentDocument
            ? "status.workspaceFileRenamed"
            : "status.workspaceRenamed",
          {
            name: basename(result.path)
          }
        )
      });

      return result.path;
    } catch (error) {
      appStore.setStatus({
        tone: "error",
        label: t("status.renameErrorBadge"),
        message: error instanceof Error ? error.message : String(error)
      });
      throw error;
    } finally {
      busyPath.value = null;
    }
  }

  async function deleteEntry(path: string) {
    const root = state.value.rootPath;
    if (!root) {
      return;
    }

    const documentStore = useDocumentStore();
    const appStore = useAppStore();
    const removesCurrentDocument = isSameOrDescendantPath(documentStore.snapshot.path, path);

    if (removesCurrentDocument && !(await confirmContextualAiCloseIfNeeded())) {
      return;
    }

    await documentStore.flushPendingChanges();
    busyPath.value = path;

    try {
      const api = getDesktopApi(["deleteWorkspaceEntry"]);
      await api.deleteWorkspaceEntry({
        path,
        rootPath: root
      });

      resetInlineEditState();
      clearDragState();
      const fallbackTabPath = removesCurrentDocument
        ? findAdjacentOpenTabPath(
            state.value.openTabs,
            (openPath) => isSameOrDescendantPath(openPath, path),
            documentStore.snapshot.path
          )
        : null;
      state.value.openTabs = removeOpenTabsWithinPath(state.value.openTabs, path);

      if (removesCurrentDocument) {
        useUiStore().setWorkbenchMainMode("default");
        documentStore.resetEmptyDocument();
      }

      await refreshWorkspace(removesCurrentDocument ? fallbackTabPath : state.value.selectedPath);
      appStore.setStatus({
        tone: "success",
        label: t("status.archivedBadge"),
        message: t("status.workspaceArchived", {
          name: basename(path)
        })
      });
    } catch (error) {
      appStore.setStatus({
        tone: "error",
        label: t("status.deleteErrorBadge"),
        message: error instanceof Error ? error.message : String(error)
      });
      throw error;
    } finally {
      busyPath.value = null;
    }
  }

  function canDropPath(sourcePath: string, target: WorkspaceDropTarget | null) {
    if (!target) {
      return false;
    }

    const targetParentPath = target.mode === "inside" || target.mode === "root"
      ? target.path
      : target.path;

    if (!targetParentPath || sourcePath === targetParentPath) {
      return false;
    }

    if (dirname(sourcePath) === targetParentPath) {
      return false;
    }

    return !isSameOrDescendantPath(targetParentPath, sourcePath);
  }

  function beginDrag(path: string, origin?: { x: number; y: number }) {
    state.value.dragState = {
      path,
      target: null,
      startX: origin?.x,
      startY: origin?.y,
      active: false
    };
  }

  function setDragActive(active: boolean) {
    if (!state.value.dragState) {
      return;
    }

    state.value.dragState = {
      ...state.value.dragState,
      active
    };
  }

  function setDropTarget(target: WorkspaceDropTarget | null) {
    if (!state.value.dragState) {
      return;
    }

    state.value.dragState = {
      ...state.value.dragState,
      target
    };
  }

  function clearDragState() {
    state.value.dragState = null;
  }

  function suppressRowClick(durationMs = 300) {
    dragSuppressUntil.value = performance.now() + durationMs;
  }

  function shouldSuppressRowClick() {
    return performance.now() < dragSuppressUntil.value;
  }

  async function moveEntry(path: string, targetParentPath: string) {
    const root = state.value.rootPath;
    if (!root) {
      return null;
    }

    const documentStore = useDocumentStore();
    const appStore = useAppStore();
    const selectedPath = state.value.selectedPath;
    const currentDocumentPath = documentStore.snapshot.path;

    await documentStore.flushPendingChanges();
    busyPath.value = path;

    try {
      const api = getDesktopApi(["moveWorkspaceEntry"]);
      const result = await api.moveWorkspaceEntry({
        path,
        targetParentPath,
        rootPath: root
      });

      clearDragState();
      state.value.openTabs = remapOpenTabPaths(state.value.openTabs, path, result.path);
      const nextSelectedPath = remapPathAfterMove(selectedPath, path, result.path);
      const nextDocumentPath = remapPathAfterMove(currentDocumentPath, path, result.path);

      if (nextDocumentPath) {
        documentStore.updateOpenedPath(nextDocumentPath, basename(nextDocumentPath));
      }

      await refreshWorkspace(nextSelectedPath ?? nextDocumentPath ?? result.path);

      appStore.setStatus({
        tone: "success",
        label: t("status.movedBadge"),
        message: t("status.workspaceMoved", {
          name: basename(path)
        })
      });

      return result.path;
    } catch (error) {
      appStore.setStatus({
        tone: "error",
        label: t("status.moveErrorBadge"),
        message: error instanceof Error ? error.message : String(error)
      });
      throw error;
    } finally {
      busyPath.value = null;
    }
  }

  async function commitDropTarget(target: WorkspaceDropTarget | null) {
    const dragPath = state.value.dragState?.path;
    if (!dragPath || !canDropPath(dragPath, target)) {
      clearDragState();
      return null;
    }

    const targetParentPath = target?.path ?? null;
    clearDragState();
    if (!targetParentPath) {
      return null;
    }

    return moveEntry(dragPath, targetParentPath);
  }

  function cancelInlineEdit() {
    resetInlineEditState();
  }

  function clearWorkspaceSession() {
    resetInlineEditState();
    clearDragState();
    resetState();
    persistWorkspaceRoot(null);
  }

  function setSortMode(sortMode: WorkspaceSortMode) {
    state.value.sortMode = sortMode;
    saveWorkspaceSortMode(sortMode);
    useAppStore().setStatus({
      tone: "idle",
      label: t("status.workspaceBadge"),
      message: t("status.workspaceSorted", {
        sortMode: t(`workspace.sort.description.${sortMode}`)
      })
    });
    if (state.value.rootPath) {
      void refreshWorkspace();
    }
  }

  function childrenOf(path: string) {
    const children = (state.value.childrenByPath[path] ?? [])
      .map((childPath) => state.value.nodesByPath[childPath])
      .filter(Boolean);

    const pendingNode = createPendingNode(state.value);
    if (pendingNode && state.value.pendingCreate?.parentPath === path) {
      if (state.value.sortMode === "updated" || state.value.sortMode === "created") {
        return [...children, pendingNode].sort((left, right) =>
          compareWorkspaceNodesForSortMode(left, right, state.value.sortMode)
        );
      }

      return [...children, pendingNode];
    }

    return children;
  }

  function isExpanded(path: string) {
    return state.value.expandedPaths.includes(path);
  }

  function isPendingNode(path: string) {
    return state.value.pendingCreate?.tempPath === path;
  }

  function isRenamingNode(path: string) {
    return state.value.renamingNodePath === path;
  }

  return {
    state,
    opening,
    busyPath,
    rootPath,
    hasWorkspace,
    selectedNode,
    openWorkspaceFromPicker,
    restoreWorkspace,
    openWorkspace,
    loadChildren,
    refreshWorkspace,
    selectPath,
    closeTab,
    toggleExpanded,
    beginCreateEntry,
    createWorkspaceFile,
    updatePendingCreateDraft,
    commitPendingCreate,
    beginRenameEntry,
    updateRenameDraft,
    commitRename,
    cancelInlineEdit,
    clearWorkspaceSession,
    deleteEntry,
    beginDrag,
    setDragActive,
    setDropTarget,
    clearDragState,
    suppressRowClick,
    shouldSuppressRowClick,
    canDropPath,
    moveEntry,
    commitDropTarget,
    setSortMode,
    childrenOf,
    isExpanded,
    isPendingNode,
    isRenamingNode,
    getDocumentKindForWorkspaceFileType
  };
});

function persistWorkspaceRoot(rootPath: string | null) {
  if (!useWindowSessionStore().persistsWorkspaceState) {
    return;
  }

  saveWorkspaceRoot(rootPath);
}
