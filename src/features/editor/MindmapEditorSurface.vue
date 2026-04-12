<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { ChevronsLeft, SlidersHorizontal } from "@lucide/vue";

import {
  createSimpleMindMapHost,
  parseMindmapDocumentText
} from "@/mindmap/simple-mind-map-host.js";
import { createMindmapTheme } from "@/mindmap/theme-presets";
import { useAppStore } from "@/stores/app";
import { useAiStore } from "@/stores/ai";
import { useDocumentStore } from "@/stores/document";
import { useEditorStore } from "@/stores/editor";
import { t } from "@/services/i18n";
import type { MindmapInspectorSnapshot } from "@/types/workbench";
import SplitPaneHandle from "@/ui/components/SplitPaneHandle.vue";
import IconButton from "@/ui/components/IconButton.vue";
import MindmapInspectorPanel from "@/features/editor/MindmapInspectorPanel.vue";

const hostRef = ref<HTMLElement | null>(null);
const surfaceRef = ref<HTMLElement | null>(null);
const appStore = useAppStore();
const aiStore = useAiStore();
const documentStore = useDocumentStore();
const editorStore = useEditorStore();
const inspectorResizing = ref(false);
const inspectorPointerStartX = ref<number | null>(null);
const inspectorPointerMoved = ref(false);
const MINDMAP_INSPECTOR_RAIL_WIDTH = 40;

const inspectorExpanded = computed(() => (
  editorStore.mindmapInspectorOpen && Boolean(editorStore.mindmapInspectorSnapshot)
));
const inspectorShellWidth = computed(() => (
  inspectorExpanded.value ? editorStore.mindmapInspectorWidth : MINDMAP_INSPECTOR_RAIL_WIDTH
));

let mindmapHost: ReturnType<typeof createSimpleMindMapHost> | null = null;
let unregisterExternalSession: (() => void) | null = null;
let unregisterMindmapHost: (() => void) | null = null;
let lastSyncedSource = "";
let lastOpenedPath = "";
let hasPendingMindmapChanges = false;
let flushOnFocusExitPromise: Promise<void> | null = null;
let destroyed = false;

function isAiOverlayTarget(target: EventTarget | null) {
  return target instanceof Element && Boolean(
    target.closest("[data-ai-contextual-panel='true'], [data-ai-trigger='true']")
  );
}

function markMindmapDirty() {
  if (!mindmapHost || documentStore.snapshot.kind !== "mindmap-file") {
    return;
  }

  hasPendingMindmapChanges = true;
  syncInspectorSnapshot();
}

function syncInspectorSnapshot() {
  if (!mindmapHost || documentStore.snapshot.kind !== "mindmap-file") {
    editorStore.setMindmapInspectorSnapshot(null);
    return;
  }

  editorStore.setMindmapInspectorSnapshot(
    (mindmapHost.getInspectorSnapshot?.() ?? null) as MindmapInspectorSnapshot | null
  );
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
    syncInspectorSnapshot();
    return;
  }

  if (source !== lastSyncedSource) {
    lastSyncedSource = source;
    hasPendingMindmapChanges = false;
    mindmapHost.replaceDocument(appStore.resolveMindmapDocumentTheme(parseMindmapDocumentText(source)));
    syncInspectorSnapshot();
  }
}

function isExpectedMindmapLifecycleError(error: unknown) {
  if (destroyed) {
    return true;
  }

  const message = error instanceof Error ? error.message : String(error ?? "");
  return message === "Mindmap session was destroyed."
    || message === "Mindmap load was interrupted.";
}

async function syncDocumentToMindmapSafely(forceOpen = false) {
  try {
    await syncDocumentToMindmap(forceOpen);
  } catch (error) {
    if (isExpectedMindmapLifecycleError(error)) {
      return;
    }

    appStore.setStatus({
      tone: "error",
      label: "Mindmap Error",
      message: error instanceof Error ? error.message : String(error)
    });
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
    if (aiStore.activeAiKind === "mindmap" && aiStore.mindmapSession.open && !aiStore.mindmapSession.panelCollapsed) {
      const collapsed = await aiStore.collapseActiveContextualAiPanel();
      if (collapsed === false) {
        return;
      }
    }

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
  if (!surfaceRef.value) {
    return;
  }

  if (isAiOverlayTarget(nextTarget)) {
    return;
  }

  if (nextTarget instanceof Node && surfaceRef.value.contains(nextTarget)) {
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
    resolveThemeDefaults() {
      return appStore.mindmapTheme;
    },
    onChange() {
      markMindmapDirty();
    },
    onSelectionChange() {
      syncInspectorSnapshot();
    },
    onLoaded() {
      syncInspectorSnapshot();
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

async function runInspectorMutation(mutate: () => boolean | undefined) {
  if (documentStore.snapshot.kind !== "mindmap-file") {
    return;
  }

  const changed = mutate();
  if (!changed) {
    return;
  }

  syncInspectorSnapshot();
  await flushAndSaveMindmapDocument();
}

async function handleUpdateThemeSection(
  scope: "root" | "second" | "node" | "canvas",
  patch: Record<string, unknown>
) {
  await runInspectorMutation(() => mindmapHost?.updateThemeSection?.(scope, patch));
}

async function handleUpdateLayout(layout: string) {
  await runInspectorMutation(() => mindmapHost?.updateLayout?.(layout));
}

async function handleApplyPreset(preset: string) {
  appStore.applyMindmapThemePreset(preset);
  await runInspectorMutation(() => mindmapHost?.replaceThemeConfig?.(createMindmapTheme(preset).config));
}

async function handleResetPreset() {
  await handleApplyPreset(appStore.mindmapThemePreset);
}

async function handleToggleExpand() {
  await runInspectorMutation(() => mindmapHost?.toggleSelectionExpand?.());
}

function handleFocusNode() {
  mindmapHost?.focusActiveNode?.();
  syncInspectorSnapshot();
}

function handleInspectorResizeStart() {
  inspectorResizing.value = true;
  inspectorPointerMoved.value = false;
  document.body.style.cursor = "col-resize";
  document.body.style.userSelect = "none";
}

function handleInspectorResizeMove(event: PointerEvent) {
  if (!inspectorResizing.value || !surfaceRef.value) {
    return;
  }

  if (inspectorPointerStartX.value != null && Math.abs(event.clientX - inspectorPointerStartX.value) > 4) {
    inspectorPointerMoved.value = true;
  }

  const rect = surfaceRef.value.getBoundingClientRect();
  const availableWidth = Math.max(280, rect.width - 260);
  const nextWidth = rect.right - event.clientX;
  editorStore.setMindmapInspectorWidth(Math.min(nextWidth, availableWidth));
}

function stopInspectorResize() {
  inspectorResizing.value = false;
  inspectorPointerStartX.value = null;
  inspectorPointerMoved.value = false;
  document.body.style.cursor = "";
  document.body.style.userSelect = "";
}

function handleInspectorEdgePointerDown(event: PointerEvent) {
  inspectorPointerStartX.value = event.clientX;
  handleInspectorResizeStart();
}

function handleInspectorEdgeClick() {
  if (inspectorPointerMoved.value) {
    return;
  }

  editorStore.setMindmapInspectorOpen(false);
}

function handleInspectorExpand() {
  editorStore.setMindmapInspectorOpen(true);
}

onMounted(() => {
  mountMindmapHost();
  document.addEventListener("pointerdown", handleDocumentPointerDown, true);
  window.addEventListener("pointermove", handleInspectorResizeMove);
  window.addEventListener("pointerup", stopInspectorResize);
  window.addEventListener("pointercancel", stopInspectorResize);
  void syncDocumentToMindmapSafely(true);
});

onBeforeUnmount(() => {
  destroyed = true;
  document.removeEventListener("pointerdown", handleDocumentPointerDown, true);
  window.removeEventListener("pointermove", handleInspectorResizeMove);
  window.removeEventListener("pointerup", stopInspectorResize);
  window.removeEventListener("pointercancel", stopInspectorResize);
  unregisterExternalSession?.();
  unregisterExternalSession = null;
  unregisterMindmapHost?.();
  unregisterMindmapHost = null;
  mindmapHost?.destroy?.();
  mindmapHost = null;
  editorStore.setMindmapInspectorSnapshot(null);
  lastOpenedPath = "";
  lastSyncedSource = "";
  hasPendingMindmapChanges = false;
});

watch(
  () => [documentStore.snapshot.kind, documentStore.snapshot.path],
  ([kind]) => {
    if (kind === "mindmap-file") {
      void syncDocumentToMindmapSafely(true);
    }
  }
);

watch(
  () => documentStore.snapshot.source,
  () => {
    void syncDocumentToMindmapSafely(false);
  }
);
</script>

<template>
  <div
    ref="surfaceRef"
    class="relative flex h-full min-h-0 min-w-0 bg-bg"
  >
    <div
      ref="hostRef"
      class="mindmap-editor-host min-h-0 min-w-0 flex-1"
    />

    <div
      data-testid="mindmap-inspector-shell"
      :data-expanded="inspectorExpanded ? 'true' : 'false'"
      :class="[
        'absolute inset-y-0 right-0 z-20 overflow-hidden transition-[width] ease-[var(--ease-soft)]',
        inspectorResizing ? 'duration-0' : 'duration-180'
      ]"
      :style="{ width: `${inspectorShellWidth}px` }"
    >
      <Transition
        enter-active-class="transition-[opacity,transform] duration-180 ease-[var(--ease-decel)]"
        enter-from-class="translate-x-2 opacity-0"
        enter-to-class="translate-x-0 opacity-100"
        leave-active-class="transition-[opacity,transform] duration-120 ease-[var(--ease-soft)]"
        leave-from-class="translate-x-0 opacity-100"
        leave-to-class="translate-x-2 opacity-0"
      >
        <div
          v-if="inspectorExpanded && editorStore.mindmapInspectorSnapshot"
          class="absolute inset-0 flex h-full min-w-0"
        >
          <SplitPaneHandle
            class="absolute inset-y-0 left-0 z-20"
            :active="inspectorResizing"
            :label="t('mindmap.inspector.resizeAria')"
            edge="left"
            mode="resize"
            position-mode="absolute"
            @click="handleInspectorEdgeClick"
            @pointerdown="handleInspectorEdgePointerDown"
          />

          <MindmapInspectorPanel
            class="h-full w-full"
            :snapshot="editorStore.mindmapInspectorSnapshot"
            :current-preset="appStore.mindmapThemePreset"
            @toggle="editorStore.setMindmapInspectorOpen(false)"
            @update-section="handleUpdateThemeSection"
            @update-layout="handleUpdateLayout"
            @apply-preset="handleApplyPreset"
            @reset-preset="handleResetPreset"
            @toggle-expand="handleToggleExpand"
            @focus-node="handleFocusNode"
          />
        </div>
      </Transition>

      <Transition
        enter-active-class="transition-[opacity,transform] duration-160 ease-[var(--ease-soft)]"
        enter-from-class="-translate-x-1 opacity-0"
        enter-to-class="translate-x-0 opacity-100"
        leave-active-class="transition-[opacity,transform] duration-120 ease-[var(--ease-soft)]"
        leave-from-class="translate-x-0 opacity-100"
        leave-to-class="-translate-x-1 opacity-0"
      >
        <div
          v-if="!inspectorExpanded"
          class="absolute inset-0 flex w-10 flex-col items-center gap-3 border-l border-border bg-bg-subtle px-1 py-3"
        >
          <SplitPaneHandle
            class="absolute inset-y-0 left-0 z-20"
            :label="t('mindmap.inspector.expand')"
            edge="left"
            mode="toggle"
            :hit-area-width="10"
            position-mode="absolute"
            @click="handleInspectorExpand"
          />

          <IconButton
            :label="t('mindmap.inspector.expand')"
            @click="handleInspectorExpand"
          >
            <ChevronsLeft class="h-4 w-4" />
          </IconButton>

          <div class="rounded-[var(--radius-6)] border border-border bg-bg p-1 text-text-soft">
            <SlidersHorizontal class="h-3.5 w-3.5" />
          </div>
        </div>
      </Transition>
    </div>
  </div>
</template>
