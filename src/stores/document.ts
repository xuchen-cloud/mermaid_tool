import { computed, ref } from "vue";
import { defineStore } from "pinia";

import { resolveDocumentKindFromPath } from "@/workspace-file-types.js";
import { getDesktopApi } from "@/services/desktopApi";
import { saveWorkspaceFile } from "@/services/storage";
import { useAppStore } from "@/stores/app";
import { useEditorStore } from "@/stores/editor";
import { usePreviewStore } from "@/stores/preview";
import { useWindowSessionStore } from "@/stores/windowSession";
import type { DocumentKind, DocumentSnapshot } from "@/types/workbench";

type UpdateSourceOptions = {
  autoSave?: boolean;
};

function buildEmptyDocument(): DocumentSnapshot {
  return {
    name: "",
    path: null,
    kind: "empty",
    source: "",
    dirty: false,
    lastSavedAt: null
  };
}

export const useDocumentStore = defineStore("document", () => {
  const snapshot = ref<DocumentSnapshot>(buildEmptyDocument());
  const loading = ref(false);
  const saving = ref(false);
  const autoSaveHandle = ref<number | null>(null);

  const hasActiveFile = computed(() => Boolean(snapshot.value.path));
  const isMermaidDocument = computed(() => snapshot.value.kind === "mermaid-file");
  const isVisualPreviewSupported = computed(() => isMermaidDocument.value);

  function clearAutoSaveTimer() {
    if (autoSaveHandle.value) {
      window.clearTimeout(autoSaveHandle.value);
      autoSaveHandle.value = null;
    }
  }

  async function syncPreview(nextSource: string) {
    const appStore = useAppStore();
    const previewStore = usePreviewStore();

    if (isMermaidDocument.value) {
      previewStore.clearSourceSelection();
      await previewStore.renderMermaid(nextSource, appStore.mermaidConfig);
      return;
    }

    previewStore.clear();
  }

  async function openDocument(filePath: string) {
    loading.value = true;
    const appStore = useAppStore();
    const previewStore = usePreviewStore();
    clearAutoSaveTimer();

    try {
      const api = getDesktopApi(["readTextFile"]);
      const result = await api.readTextFile({ filePath });
      snapshot.value = {
        name: filePath.split(/[/\\]/).pop() || "document",
        path: filePath,
        kind: resolveDocumentKindFromPath(filePath) as DocumentKind,
        source: result.text,
        dirty: false,
        lastSavedAt: Date.now()
      };
      persistWorkspaceFile(filePath);

      if (isMermaidDocument.value) {
        await previewStore.renderMermaid(result.text, appStore.mermaidConfig);
      } else {
        previewStore.clear();
      }
    } finally {
      loading.value = false;
    }
  }

  function setDocumentSource(nextSource: string, options: UpdateSourceOptions = {}) {
    const normalizedSource = String(nextSource ?? "");
    if (normalizedSource === snapshot.value.source) {
      if (options.autoSave === false) {
        clearAutoSaveTimer();
      } else if (snapshot.value.dirty) {
        scheduleAutoSave();
      }
      return;
    }

    snapshot.value = {
      ...snapshot.value,
      source: normalizedSource,
      dirty: true
    };

    void syncPreview(normalizedSource);

    if (options.autoSave === false) {
      clearAutoSaveTimer();
      return;
    }

    scheduleAutoSave();
  }

  function updateSource(nextSource: string, options: UpdateSourceOptions = {}) {
    setDocumentSource(nextSource, options);
  }

  function setName(nextName: string) {
    snapshot.value = {
      ...snapshot.value,
      name: nextName
    };
  }

  function updateOpenedPath(nextPath: string, nextName?: string) {
    snapshot.value = {
      ...snapshot.value,
      path: nextPath,
      name: nextName ?? basename(nextPath),
      kind: resolveDocumentKindFromPath(nextPath) as DocumentKind
    };
    persistWorkspaceFile(nextPath);
  }

  async function saveDocument() {
    if (!snapshot.value.path || saving.value || !snapshot.value.dirty) {
      return;
    }

    saving.value = true;

    try {
      const api = getDesktopApi(["writeTextFile"]);
      await api.writeTextFile({
        filePath: snapshot.value.path,
        text: snapshot.value.source
      });

      snapshot.value = {
        ...snapshot.value,
        dirty: false,
        lastSavedAt: Date.now()
      };
    } finally {
      saving.value = false;
    }
  }

  function scheduleAutoSave() {
    if (!snapshot.value.path) {
      return;
    }

    clearAutoSaveTimer();

    autoSaveHandle.value = window.setTimeout(() => {
      void saveDocument();
    }, 650);
  }

  function applyProposal(nextSource: string, options: UpdateSourceOptions = {}) {
    setDocumentSource(nextSource, options);
  }

  function stageExternalSource(nextSource: string) {
    setDocumentSource(nextSource, { autoSave: false });
  }

  async function persistExternalSource(nextSource: string) {
    stageExternalSource(nextSource);
    await saveDocument();
  }

  async function flushPendingChanges() {
    const editorStore = useEditorStore();
    await editorStore.flushExternalSession();

    if (snapshot.value.dirty) {
      await saveDocument();
    }
  }

  function resetEmptyDocument() {
    clearAutoSaveTimer();
    snapshot.value = buildEmptyDocument();
    persistWorkspaceFile(null);
    void syncPreview(snapshot.value.source);
  }

  function persistWorkspaceFile(filePath: string | null) {
    if (!useWindowSessionStore().persistsWorkspaceState) {
      return;
    }

    saveWorkspaceFile(filePath);
  }

  return {
    snapshot,
    loading,
    saving,
    hasActiveFile,
    isMermaidDocument,
    isVisualPreviewSupported,
    openDocument,
    updateSource,
    setName,
    saveDocument,
    stageExternalSource,
    persistExternalSource,
    flushPendingChanges,
    applyProposal,
    resetEmptyDocument,
    updateOpenedPath
  };
});

function basename(path: string) {
  return path.split(/[/\\]/).pop() || "document";
}
