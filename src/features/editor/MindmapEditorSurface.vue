<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from "vue";

import {
  createSimpleMindMapHost,
  parseMindmapDocumentText
} from "@/mindmap/simple-mind-map-host.js";
import { useAppStore } from "@/stores/app";
import { useDocumentStore } from "@/stores/document";
import { useEditorStore } from "@/stores/editor";

const hostRef = ref<HTMLElement | null>(null);
const appStore = useAppStore();
const documentStore = useDocumentStore();
const editorStore = useEditorStore();

let mindmapHost: ReturnType<typeof createSimpleMindMapHost> | null = null;
let unregisterExternalSession: (() => void) | null = null;
let unregisterMindmapHost: (() => void) | null = null;
let lastSyncedSource = "";
let lastOpenedPath = "";
let hasPendingMindmapChanges = false;
let flushOnFocusExitPromise: Promise<void> | null = null;

function markMindmapDirty() {
  if (!mindmapHost || documentStore.snapshot.kind !== "mindmap-file") {
    return;
  }

  hasPendingMindmapChanges = true;
}

async function syncDocumentToMindmap(forceOpen = false) {
  if (!mindmapHost || documentStore.snapshot.kind !== "mindmap-file" || !documentStore.snapshot.path) {
    return;
  }

  const { path, source } = documentStore.snapshot;
  const shouldOpen = forceOpen || path !== lastOpenedPath;

  if (shouldOpen) {
    lastOpenedPath = path;
    lastSyncedSource = source;
    hasPendingMindmapChanges = false;
    const nextDocument = appStore.resolveMindmapDocumentTheme(parseMindmapDocumentText(source));
    await mindmapHost.openDocument({
      filePath: path,
      document: nextDocument
    });
    return;
  }

  if (source !== lastSyncedSource) {
    lastSyncedSource = source;
    hasPendingMindmapChanges = false;
    mindmapHost.replaceDocument(appStore.resolveMindmapDocumentTheme(parseMindmapDocumentText(source)));
  }
}

async function flushAndSaveMindmapDocument() {
  if (documentStore.snapshot.kind !== "mindmap-file") {
    return;
  }

  if (flushOnFocusExitPromise) {
    await flushOnFocusExitPromise;
    return;
  }

  flushOnFocusExitPromise = (async () => {
    mindmapHost?.flush?.();
    const nextText = mindmapHost?.serializeDocument?.();

    if (!nextText || nextText === documentStore.snapshot.source) {
      hasPendingMindmapChanges = false;
      return;
    }

    lastSyncedSource = nextText;
    hasPendingMindmapChanges = false;
    await documentStore.persistExternalSource(nextText);
  })().finally(() => {
    flushOnFocusExitPromise = null;
  });

  await flushOnFocusExitPromise;
}

function saveOnFocusExit(nextTarget: EventTarget | null) {
  if (!hostRef.value) {
    return;
  }

  if (nextTarget instanceof Node && hostRef.value.contains(nextTarget)) {
    return;
  }

  void flushAndSaveMindmapDocument();
}

function handleDocumentPointerDown(event: PointerEvent) {
  saveOnFocusExit(event.target);
}

function mountMindmapHost() {
  if (!hostRef.value || mindmapHost) {
    return;
  }

  mindmapHost = createSimpleMindMapHost({
    mountNode: hostRef.value,
    resolveDocumentTheme(document: unknown) {
      return appStore.resolveMindmapDocumentTheme(document);
    },
    onChange() {
      markMindmapDirty();
    },
    onLoaded() {
      appStore.setStatus({
        tone: "idle",
        label: "Ready",
        message: "Mindmap canvas is ready."
      });
    },
    onError(error: unknown) {
      appStore.setStatus({
        tone: "error",
        label: "Mindmap Error",
        message: error instanceof Error ? error.message : String(error)
      });
    }
  });
  unregisterMindmapHost = editorStore.registerMindmapHost(mindmapHost);

  unregisterExternalSession = editorStore.registerExternalSession(flushAndSaveMindmapDocument);
}

onMounted(async () => {
  mountMindmapHost();
  document.addEventListener("pointerdown", handleDocumentPointerDown, true);
  await syncDocumentToMindmap(true);
});

onBeforeUnmount(() => {
  document.removeEventListener("pointerdown", handleDocumentPointerDown, true);
  unregisterExternalSession?.();
  unregisterExternalSession = null;
  unregisterMindmapHost?.();
  unregisterMindmapHost = null;
  mindmapHost?.destroy?.();
  mindmapHost = null;
  lastOpenedPath = "";
  lastSyncedSource = "";
  hasPendingMindmapChanges = false;
});

watch(
  () => [documentStore.snapshot.kind, documentStore.snapshot.path],
  async ([kind]) => {
    if (kind === "mindmap-file") {
      await syncDocumentToMindmap(true);
    }
  }
);

watch(
  () => documentStore.snapshot.source,
  async () => {
    await syncDocumentToMindmap(false);
  }
);
</script>

<template>
  <div
    ref="hostRef"
    class="mindmap-editor-host h-full min-h-0"
  />
</template>
