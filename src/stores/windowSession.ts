import { computed, ref } from "vue";
import { defineStore } from "pinia";
import { getCurrentWindow } from "@tauri-apps/api/window";

import { getDesktopApi, isTauriEnvironment } from "@/services/desktopApi";
import { loadRecentWorkspaces, saveRecentWorkspaces } from "@/services/storage";
import { useDocumentStore } from "@/stores/document";
import { useUiStore } from "@/stores/ui";
import { useWorkspaceStore } from "@/stores/workspace";
import type {
  PendingExternalOpenPayload,
  RecentWorkspaceEntry,
  WindowSessionMode,
  WindowWorkspaceContextPayload
} from "@/types/workbench";

function basename(path: string | null | undefined) {
  return String(path ?? "").split(/[/\\]/).pop() || "";
}

function dirname(path: string) {
  const normalized = String(path ?? "").replace(/\\/g, "/");
  const lastSlash = normalized.lastIndexOf("/");
  return lastSlash > 0 ? normalized.slice(0, lastSlash) : normalized;
}

function uniqueEntries(entries: RecentWorkspaceEntry[]) {
  const seen = new Set<string>();
  const nextEntries: RecentWorkspaceEntry[] = [];

  for (const entry of entries) {
    const rootPath = String(entry.rootPath ?? "").trim();
    if (!rootPath || seen.has(rootPath)) {
      continue;
    }

    seen.add(rootPath);
    nextEntries.push({
      rootPath,
      label: String(entry.label ?? "").trim() || basename(rootPath),
      lastOpenedAt: Number(entry.lastOpenedAt ?? Date.now())
    });
  }

  return nextEntries.slice(0, 8);
}

export const useWindowSessionStore = defineStore("windowSession", () => {
  const mode = ref<WindowSessionMode>("workspace");
  const currentWindowLabel = ref("main");
  const pendingExternalOpen = ref<PendingExternalOpenPayload | null>(null);
  const externalOpenDialogOpen = ref(false);
  const recentWorkspaces = ref<RecentWorkspaceEntry[]>(loadRecentWorkspaces());

  const persistsWorkspaceState = computed(() => mode.value === "workspace");
  const isTemporaryFileMode = computed(() => mode.value === "temporary-file");
  const hasPendingExternalOpen = computed(() => Boolean(pendingExternalOpen.value));

  async function ensureCurrentWindowLabel() {
    if (!isTauriEnvironment()) {
      return currentWindowLabel.value;
    }

    currentWindowLabel.value = getCurrentWindow().label;
    return currentWindowLabel.value;
  }

  function setSessionMode(nextMode: WindowSessionMode) {
    mode.value = nextMode;
  }

  function clearPendingExternalOpen() {
    pendingExternalOpen.value = null;
    externalOpenDialogOpen.value = false;
  }

  function persistRecentWorkspaces(nextEntries: RecentWorkspaceEntry[]) {
    recentWorkspaces.value = uniqueEntries(
      [...nextEntries].sort((left, right) => right.lastOpenedAt - left.lastOpenedAt)
    );
    saveRecentWorkspaces(recentWorkspaces.value);
  }

  function rememberWorkspace(rootPath: string, label?: string) {
    const normalizedRoot = String(rootPath ?? "").trim();
    if (!normalizedRoot) {
      return;
    }

    persistRecentWorkspaces([
      {
        rootPath: normalizedRoot,
        label: String(label ?? "").trim() || basename(normalizedRoot),
        lastOpenedAt: Date.now()
      },
      ...recentWorkspaces.value.filter((entry) => entry.rootPath !== normalizedRoot)
    ]);
  }

  function forgetWorkspace(rootPath: string) {
    persistRecentWorkspaces(
      recentWorkspaces.value.filter((entry) => entry.rootPath !== rootPath)
    );
  }

  async function consumePendingExternalOpen() {
    if (!isTauriEnvironment()) {
      return null;
    }

    const api = getDesktopApi(["consumePendingExternalOpen"]);
    const payload = await api.consumePendingExternalOpen({
      windowLabel: await ensureCurrentWindowLabel()
    });

    pendingExternalOpen.value = payload;
    externalOpenDialogOpen.value = Boolean(payload);
    return payload;
  }

  async function openPendingFileTemporarily() {
    const payload = pendingExternalOpen.value;
    if (!payload) {
      return;
    }

    const workspaceStore = useWorkspaceStore();
    const documentStore = useDocumentStore();
    const uiStore = useUiStore();

    setSessionMode("temporary-file");
    workspaceStore.clearWorkspaceSession();
    uiStore.setWorkbenchMainMode("default");
    await documentStore.openDocument(payload.sourcePath);
    clearPendingExternalOpen();
  }

  async function openPendingFileAsWorkspace() {
    const payload = pendingExternalOpen.value;
    if (!payload) {
      return;
    }

    setSessionMode("workspace");
    const workspaceRoot = dirname(payload.sourcePath);
    await useWorkspaceStore().openWorkspace(workspaceRoot, payload.sourcePath);
    rememberWorkspace(workspaceRoot);
    clearPendingExternalOpen();
  }

  async function copyPendingFileIntoWorkspace(workspaceRoot: string) {
    const payload = pendingExternalOpen.value;
    if (!payload) {
      return null;
    }

    const api = getDesktopApi(["copyFileIntoWorkspace"]);
    setSessionMode("workspace");
    const result = await api.copyFileIntoWorkspace({
      sourcePath: payload.sourcePath,
      workspaceRoot
    });
    await useWorkspaceStore().openWorkspace(workspaceRoot, result.path);
    rememberWorkspace(workspaceRoot);
    clearPendingExternalOpen();
    return result.path;
  }

  async function syncWindowWorkspaceContext() {
    if (!isTauriEnvironment()) {
      return;
    }

    const documentStore = useDocumentStore();
    const workspaceStore = useWorkspaceStore();
    const api = getDesktopApi([
      "registerWindowWorkspaceContext",
      "unregisterWindowContext"
    ]);
    const windowLabel = await ensureCurrentWindowLabel();

    const payload: WindowWorkspaceContextPayload = {
      windowLabel,
      workspaceRoot: persistsWorkspaceState.value ? workspaceStore.state.rootPath : null,
      openTabs: persistsWorkspaceState.value
        ? workspaceStore.state.openTabs
        : documentStore.snapshot.path
          ? [documentStore.snapshot.path]
          : [],
      activeFilePath: documentStore.snapshot.path
    };

    if (!payload.workspaceRoot && payload.openTabs.length === 0 && !payload.activeFilePath) {
      await api.unregisterWindowContext({ windowLabel });
      return;
    }

    await api.registerWindowWorkspaceContext(payload);
  }

  async function unregisterWindowContext() {
    if (!isTauriEnvironment()) {
      return;
    }

    const api = getDesktopApi(["unregisterWindowContext"]);
    await api.unregisterWindowContext({
      windowLabel: await ensureCurrentWindowLabel()
    });
  }

  async function syncWindowTitle() {
    if (!isTauriEnvironment()) {
      return;
    }

    const documentStore = useDocumentStore();
    const workspaceStore = useWorkspaceStore();
    const titleBase = mode.value === "workspace"
      ? workspaceStore.state.rootNode?.name || documentStore.snapshot.name || "FlowDesk"
      : documentStore.snapshot.name || "FlowDesk";

    try {
      // Title sync is best-effort metadata and should never surface as a
      // user-facing runtime error if a window is mid-teardown or lacks access.
      await getCurrentWindow().setTitle(`${titleBase} - FlowDesk`);
    } catch {
      // Ignore non-critical title sync failures.
    }
  }

  return {
    mode,
    currentWindowLabel,
    pendingExternalOpen,
    externalOpenDialogOpen,
    recentWorkspaces,
    persistsWorkspaceState,
    isTemporaryFileMode,
    hasPendingExternalOpen,
    ensureCurrentWindowLabel,
    setSessionMode,
    clearPendingExternalOpen,
    rememberWorkspace,
    forgetWorkspace,
    consumePendingExternalOpen,
    openPendingFileTemporarily,
    openPendingFileAsWorkspace,
    copyPendingFileIntoWorkspace,
    syncWindowWorkspaceContext,
    unregisterWindowContext,
    syncWindowTitle
  };
});
