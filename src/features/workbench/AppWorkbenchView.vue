<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref } from "vue";

import AiConversationDock from "@/features/ai/AiConversationDock.vue";
import { useUiStore } from "@/stores/ui";
import PreviewPane from "@/features/preview/PreviewPane.vue";
import EditorPane from "@/features/editor/EditorPane.vue";
import WorkspaceSidebar from "@/features/workspace/WorkspaceSidebar.vue";
import WorkbenchHeader from "@/features/workbench/WorkbenchHeader.vue";
import WorkbenchEmptyState from "@/features/workbench/WorkbenchEmptyState.vue";
import StatusBadge from "@/ui/components/StatusBadge.vue";
import SplitPaneHandle from "@/ui/components/SplitPaneHandle.vue";
import { t } from "@/services/i18n";
import { useAiConversationStore } from "@/stores/aiConversation";
import { useAiStore } from "@/stores/ai";
import { useAppStore } from "@/stores/app";
import { useDocumentStore } from "@/stores/document";
import { useWorkspaceStore } from "@/stores/workspace";
import { useWindowSessionStore } from "@/stores/windowSession";

const SettingsPanel = defineAsyncComponent(() => import("@/features/settings/SettingsPanel.vue"));

const uiStore = useUiStore();
const aiStore = useAiStore();
const aiConversationStore = useAiConversationStore();
const appStore = useAppStore();
const documentStore = useDocumentStore();
const workspaceStore = useWorkspaceStore();
const windowSessionStore = useWindowSessionStore();

const shellRef = ref<HTMLElement | null>(null);
const resizeTarget = ref<"editor" | "dock" | null>(null);
const showWorkbenchGuide = computed(() =>
  workspaceStore.hasWorkspace &&
  (uiStore.workbenchMainMode === "create" || !documentStore.hasActiveFile)
);
const showPreviewPane = computed(() =>
  !showWorkbenchGuide.value && documentStore.isMermaidDocument
);
const showAiDock = computed(() =>
  !showWorkbenchGuide.value &&
  uiStore.aiDockOpen &&
  aiStore.isConfigured &&
  aiConversationStore.supported
);
const resizingEditor = computed(() => resizeTarget.value === "editor");
const resizingDock = computed(() => resizeTarget.value === "dock");

const layoutStyle = computed(() => ({
  gridTemplateColumns: showPreviewPane.value
    ? showAiDock.value
      ? `minmax(420px, ${uiStore.editorPaneWidth}px) minmax(380px, 1fr) minmax(320px, ${uiStore.aiDockWidth}px)`
      : `minmax(420px, ${uiStore.editorPaneWidth}px) minmax(380px, 1fr)`
    : showAiDock.value
      ? `minmax(640px, 1fr) minmax(320px, ${uiStore.aiDockWidth}px)`
      : `minmax(640px, 1fr)`
}));

function handlePointerMove(event: PointerEvent) {
  if (!resizeTarget.value || !shellRef.value) {
    return;
  }

  const rect = shellRef.value.getBoundingClientRect();

  if (resizeTarget.value === "editor") {
    const reservedPreviewWidth = showPreviewPane.value ? 380 : 0;
    const reservedDockWidth = showAiDock.value ? uiStore.aiDockWidth : 0;
    const maxEditorWidth = Math.max(400, rect.width - reservedPreviewWidth - reservedDockWidth);
    const nextWidth = event.clientX - rect.left;
    uiStore.setEditorPaneWidth(Math.min(nextWidth, maxEditorWidth));
    return;
  }

  const reservedMainWidth = showPreviewPane.value ? 420 + 380 : 640;
  const maxDockWidth = Math.max(320, rect.width - reservedMainWidth);
  const nextWidth = rect.right - event.clientX;
  uiStore.setAiDockWidth(Math.min(nextWidth, maxDockWidth));
}

function stopResize() {
  resizeTarget.value = null;
  document.body.style.cursor = "";
  document.body.style.userSelect = "";
}

function startEditorResize() {
  resizeTarget.value = "editor";
  document.body.style.cursor = "col-resize";
  document.body.style.userSelect = "none";
}

function startDockResize() {
  resizeTarget.value = "dock";
  document.body.style.cursor = "col-resize";
  document.body.style.userSelect = "none";
}

onMounted(() => {
  window.addEventListener("pointermove", handlePointerMove);
  window.addEventListener("pointerup", stopResize);
  window.addEventListener("pointercancel", stopResize);
});

onBeforeUnmount(() => {
  window.removeEventListener("pointermove", handlePointerMove);
  window.removeEventListener("pointerup", stopResize);
  window.removeEventListener("pointercancel", stopResize);
});
</script>

<template>
  <main class="flex h-dvh min-w-0 bg-bg">
    <WorkspaceSidebar v-if="!windowSessionStore.isTemporaryFileMode" />

    <div class="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-bg">
      <WorkbenchHeader />
      <div
        ref="shellRef"
        class="relative grid min-h-0 flex-1 bg-bg"
        :style="layoutStyle"
      >
        <WorkbenchEmptyState
          v-if="showWorkbenchGuide"
          class="col-start-1 row-start-1 row-end-2"
          :mode="uiStore.workbenchMainMode === 'create' ? 'create' : 'empty'"
          :show-back-action="uiStore.workbenchMainMode === 'create' && documentStore.hasActiveFile"
        />
        <EditorPane
          v-else
          class="col-start-1 row-start-1 row-end-2"
        />

        <SplitPaneHandle
          v-if="showPreviewPane"
          class="col-start-2 row-start-1 row-end-2 justify-self-start"
          :active="resizingEditor"
          :label="t('preview.resizeAria')"
          edge="center"
          mode="resize"
          @pointerdown.prevent="startEditorResize"
        />

        <PreviewPane
          v-if="showPreviewPane"
          class="col-start-2 row-start-1 row-end-2"
        />

        <SplitPaneHandle
          v-if="showAiDock"
          :class="showPreviewPane ? 'col-start-3 row-start-1 row-end-2 justify-self-start' : 'col-start-2 row-start-1 row-end-2 justify-self-start'"
          :active="resizingDock"
          :label="'Resize AI dock'"
          edge="center"
          mode="resize"
          @pointerdown.prevent="startDockResize"
        />

        <AiConversationDock
          v-if="showAiDock"
          :class="showPreviewPane ? 'col-start-3 row-start-1 row-end-2' : 'col-start-2 row-start-1 row-end-2'"
        />
      </div>

      <footer class="flex h-10 items-center justify-between gap-4 border-t border-border px-4 text-ui text-text-muted">
        <div class="flex min-w-0 items-center gap-3">
          <StatusBadge :tone="appStore.status.tone">
            {{ appStore.status.label }}
          </StatusBadge>
          <p class="truncate">{{ appStore.status.message }}</p>
        </div>
        <div class="flex items-center gap-3 text-text-soft">
          <span v-if="documentStore.hasActiveFile">{{ documentStore.snapshot.kind }}</span>
          <span v-if="workspaceStore.state.selectedPath" class="truncate max-w-[240px]">
            {{ workspaceStore.state.selectedPath }}
          </span>
          <span v-if="documentStore.hasActiveFile && documentStore.snapshot.dirty">Unsaved</span>
        </div>
      </footer>
    </div>

    <SettingsPanel v-model="uiStore.settingsOpen" />
  </main>
</template>
