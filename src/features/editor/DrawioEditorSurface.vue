<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from "vue";

import { createDrawioHost } from "@/drawio/drawio-host.js";
import {
  DRAWIO_RAIL_HIT_AREA,
  resolveDrawioLeftSafeInset,
  resolveDrawioRightSafeInset
} from "@/drawio/layout";
import { useAppStore } from "@/stores/app";
import { useAiStore } from "@/stores/ai";
import { useAiConversationStore } from "@/stores/aiConversation";
import { useDocumentStore } from "@/stores/document";
import { useEditorStore } from "@/stores/editor";
import { useUiStore } from "@/stores/ui";
import { useWindowSessionStore } from "@/stores/windowSession";

const hostRef = ref<HTMLElement | null>(null);
const appStore = useAppStore();
const aiStore = useAiStore();
const aiConversationStore = useAiConversationStore();
const documentStore = useDocumentStore();
const editorStore = useEditorStore();
const uiStore = useUiStore();
const windowSessionStore = useWindowSessionStore();

let drawioHost: ReturnType<typeof createDrawioHost> | null = null;
let unregisterExternalSession: (() => void) | null = null;
let unregisterDrawioHost: (() => void) | null = null;
let lastSyncedSource = "";
let lastOpenedPath = "";
let pendingXmlForSave: string | null = null;
let flushOnFocusExitPromise: Promise<void> | null = null;

function isAiOverlayTarget(target: EventTarget | null) {
  return target instanceof Element && Boolean(
    target.closest("[data-ai-contextual-panel='true'], [data-ai-trigger='true']")
  );
}

function resolveDrawioLayoutInsets() {
  const hasWorkspaceShell = !windowSessionStore.isTemporaryFileMode;
  const hasAiDockHandle = uiStore.aiDockOpen && aiStore.isConfigured && aiConversationStore.supported;

  return {
    safeInsetLeft: resolveDrawioLeftSafeInset(hasWorkspaceShell),
    safeInsetRight: resolveDrawioRightSafeInset(hasAiDockHandle),
    railWidth: DRAWIO_RAIL_HIT_AREA
  };
}

function syncDrawioLayoutInsets() {
  drawioHost?.updateLayoutInsets(resolveDrawioLayoutInsets());
}

async function syncDocumentToDrawio(forceOpen = false) {
  if (!drawioHost || documentStore.snapshot.kind !== "drawio-file" || !documentStore.snapshot.path) {
    return;
  }

  const { path, name, source } = documentStore.snapshot;
  const shouldOpen = forceOpen || path !== lastOpenedPath;

  if (shouldOpen) {
    lastOpenedPath = path;
    lastSyncedSource = source;
    pendingXmlForSave = null;
    syncDrawioLayoutInsets();
    await drawioHost.openDocument({
      filePath: path,
      xml: source,
      title: name
    });
    return;
  }

  if (source !== lastSyncedSource) {
    lastSyncedSource = source;
    pendingXmlForSave = null;
    syncDrawioLayoutInsets();
    await drawioHost.replaceXml({
      xml: source,
      title: name
    });
  }
}

async function flushAndSaveDrawioDocument() {
  if (documentStore.snapshot.kind !== "drawio-file") {
    return;
  }

  if (flushOnFocusExitPromise) {
    await flushOnFocusExitPromise;
    return;
  }

  flushOnFocusExitPromise = (async () => {
    if (aiStore.activeAiKind === "drawio" && aiStore.activeFloatingPanelVisible) {
      const collapsed = await aiStore.collapseActiveContextualAiPanel();
      if (collapsed === false) {
        return;
      }
    }

    await drawioHost?.flush?.();
    const nextXml = pendingXmlForSave;

    if (nextXml == null || nextXml === documentStore.snapshot.source) {
      pendingXmlForSave = null;
      return;
    }

    lastSyncedSource = nextXml;
    pendingXmlForSave = null;
    await documentStore.persistExternalSource(nextXml);
  })().finally(() => {
    flushOnFocusExitPromise = null;
  });

  await flushOnFocusExitPromise;
}

function saveOnFocusExit(nextTarget: EventTarget | null) {
  if (!hostRef.value) {
    return;
  }

  if (isAiOverlayTarget(nextTarget)) {
    return;
  }

  if (nextTarget instanceof Node && hostRef.value.contains(nextTarget)) {
    return;
  }

  void flushAndSaveDrawioDocument();
}

function handleDocumentPointerDown(event: PointerEvent) {
  saveOnFocusExit(event.target);
}

function registerExternalSessionIfActive() {
  if (unregisterExternalSession || documentStore.snapshot.kind !== "drawio-file") {
    return;
  }

  unregisterExternalSession = editorStore.registerExternalSession(flushAndSaveDrawioDocument);
}

function unregisterExternalSessionIfNeeded() {
  unregisterExternalSession?.();
  unregisterExternalSession = null;
}

function mountDrawioHost() {
  if (!hostRef.value || drawioHost) {
    return;
  }

  drawioHost = createDrawioHost({
    mountNode: hostRef.value,
    language: uiStore.language,
    onSave({ xml }: { xml: string }) {
      pendingXmlForSave = String(xml ?? "");
    },
    onLoaded() {
      appStore.setStatus({
        tone: "idle",
        label: "Ready",
        message: "draw.io canvas is ready."
      });
    },
    onError(error: unknown) {
      appStore.setStatus({
        tone: "error",
        label: "draw.io Error",
        message: error instanceof Error ? error.message : String(error)
      });
    }
  });
  unregisterDrawioHost = editorStore.registerDrawioHost(drawioHost);
  syncDrawioLayoutInsets();
}

onMounted(async () => {
  mountDrawioHost();
  registerExternalSessionIfActive();
  window.addEventListener("resize", syncDrawioLayoutInsets);
  document.addEventListener("pointerdown", handleDocumentPointerDown, true);
  await syncDocumentToDrawio(false);
});

onBeforeUnmount(() => {
  window.removeEventListener("resize", syncDrawioLayoutInsets);
  document.removeEventListener("pointerdown", handleDocumentPointerDown, true);
  unregisterExternalSessionIfNeeded();
  unregisterDrawioHost?.();
  unregisterDrawioHost = null;
  drawioHost?.destroy?.();
  drawioHost = null;
  lastOpenedPath = "";
  lastSyncedSource = "";
  pendingXmlForSave = null;
});

watch(
  () => documentStore.snapshot.kind,
  (kind, previousKind) => {
    if (kind === "drawio-file") {
      registerExternalSessionIfActive();
      return;
    }

    if (previousKind === "drawio-file") {
      unregisterExternalSessionIfNeeded();
    }
  }
);

watch(
  () => [documentStore.snapshot.kind, documentStore.snapshot.path],
  async ([kind]) => {
    if (kind === "drawio-file") {
      await syncDocumentToDrawio(false);
    }
  }
);

watch(
  () => documentStore.snapshot.source,
  async () => {
    await syncDocumentToDrawio(false);
  }
);

watch(
  () => [windowSessionStore.mode, uiStore.aiDockOpen, aiStore.isConfigured, aiConversationStore.supported],
  () => {
    syncDrawioLayoutInsets();
  }
);

watch(
  () => uiStore.language,
  (nextLanguage) => {
    drawioHost?.setLanguage(nextLanguage);
  }
);
</script>

<template>
  <div
    ref="hostRef"
    class="drawio-editor-host h-full min-h-0"
  />
</template>
