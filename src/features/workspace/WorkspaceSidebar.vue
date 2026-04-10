<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRoot,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger
} from "reka-ui";
import {
  Check,
  ChevronRight,
  Folder,
  GitBranchPlus,
  PanelLeftOpen,
  SearchSlash,
} from "@lucide/vue";
import { useRouter } from "vue-router";

import Button from "@/ui/components/Button.vue";
import IconButton from "@/ui/components/IconButton.vue";
import SplitPaneHandle from "@/ui/components/SplitPaneHandle.vue";
import { WORKSPACE_SIDEBAR_HANDLE_HIT_AREA } from "@/layout/shell";
import {
  getWorkspaceFileTypeIcon,
  WORKSPACE_FILE_TYPE_OPTIONS
} from "@/ui/icons/workspaceFileIcons";
import WorkspaceTreeNode from "@/features/workspace/WorkspaceTreeNode.vue";
import { t } from "@/services/i18n";
import { useUiStore } from "@/stores/ui";
import { useWorkspaceStore } from "@/stores/workspace";
import type { WorkspaceDropTarget, WorkspaceFileType, WorkspaceSortMode } from "@/types/workbench";

const router = useRouter();
const uiStore = useUiStore();
const workspaceStore = useWorkspaceStore();
const workspacePaneRef = ref<HTMLElement | null>(null);
const workspaceSurfaceRef = ref<HTMLElement | null>(null);
const blankAreaMenuOpen = ref(false);
const blankAreaMenuPosition = ref({ x: 0, y: 0 });
const dragPreviewPosition = ref({ x: 0, y: 0 });
const resizingSidebar = ref(false);
const ignoreNextSidebarHandleClick = ref(false);
const sidebarResizeStartX = ref(0);
const sidebarResizeStartWidth = ref(0);
const WORKSPACE_COLLAPSED_WIDTH = 36;
const shellWidth = computed(() => (
  uiStore.workspaceSidebarCollapsed ? WORKSPACE_COLLAPSED_WIDTH : uiStore.workspaceSidebarWidth
));
const sidebarHandleStyle = computed(() => ({
  right: `-${WORKSPACE_SIDEBAR_HANDLE_HIT_AREA}px`
}));
const sidebarHandleLabel = computed(() => (
  uiStore.workspaceSidebarCollapsed
    ? t("workspace.toggle.expand")
    : t("workspace.toggle.collapse")
));

const rootChildren = computed(() => {
  if (!workspaceStore.state.rootPath) {
    return [];
  }

  return workspaceStore.childrenOf(workspaceStore.state.rootPath);
});
const isRootDropTarget = computed(
  () => workspaceStore.state.dragState?.target?.mode === "root"
);
const dragPreviewNode = computed(() => {
  const dragPath = workspaceStore.state.dragState?.path;
  if (!dragPath) {
    return null;
  }

  return workspaceStore.state.nodesByPath[dragPath] ?? null;
});
const dragPreviewFileType = computed(() => {
  const node = dragPreviewNode.value;
  if (!node || node.type === "directory") {
    return null;
  }

  return (node.fileType ?? "mermaid") as WorkspaceFileType;
});
const sortOptions: Array<{ value: WorkspaceSortMode; label: string }> = [
  { value: "name", label: t("workspace.sort.name") },
  { value: "updated", label: t("workspace.sort.updated") },
  { value: "created", label: t("workspace.sort.created") }
];
const menuItemClass =
  "flex h-7 items-center gap-2 rounded-[var(--radius-6)] px-2.5 text-ui text-text-muted outline-none data-[highlighted]:bg-bg-hover data-[highlighted]:text-text";
const submenuTriggerClass =
  "flex h-7 items-center justify-between gap-2 rounded-[var(--radius-6)] px-2.5 text-ui text-text-muted outline-none data-[state=open]:bg-bg-hover data-[state=open]:text-text data-[highlighted]:bg-bg-hover data-[highlighted]:text-text";

async function openWorkspace() {
  const opened = await workspaceStore.openWorkspaceFromPicker();
  if (opened) {
    await router.push("/app");
  }
}

async function createWorkspaceDocument(fileType: WorkspaceFileType) {
  const parentPath = workspaceStore.selectedNode?.type === "directory"
    ? workspaceStore.selectedNode.path
    : workspaceStore.state.rootPath;

  if (!parentPath) {
    return;
  }

  await workspaceStore.beginCreateEntry({
    parentPath,
    kind: "file",
    fileType
  });
}

async function createWorkspaceFolder() {
  const parentPath = workspaceStore.selectedNode?.type === "directory"
    ? workspaceStore.selectedNode.path
    : workspaceStore.state.rootPath;

  if (!parentPath) {
    return;
  }

  await workspaceStore.beginCreateEntry({
    parentPath,
    kind: "directory"
  });
}

function applySortMode(sortMode: WorkspaceSortMode) {
  if (workspaceStore.state.sortMode === sortMode) {
    return;
  }

  workspaceStore.setSortMode(sortMode);
}

function openBlankAreaMenu(event: MouseEvent) {
  if (!workspaceStore.state.rootPath) {
    return;
  }

  event.preventDefault();
  event.stopPropagation();
  blankAreaMenuPosition.value = {
    x: event.clientX,
    y: event.clientY
  };
  blankAreaMenuOpen.value = true;
}

function preventCreateMenuAutoFocus(event: Event) {
  event.preventDefault();
}

function handleWorkspacePaneContextMenu(event: MouseEvent) {
  if (!workspaceStore.state.rootPath) {
    return;
  }

  const target = event.target as HTMLElement | null;
  if (target?.closest("input, textarea, [contenteditable='true']")) {
    return;
  }

  if (target?.closest("[data-workspace-row='true']")) {
    return;
  }

  openBlankAreaMenu(event);
}

function resolveDropTargetFromPoint(clientX: number, clientY: number): WorkspaceDropTarget | null {
  const rootPath = workspaceStore.state.rootPath;
  if (!rootPath) {
    return null;
  }

  const hoveredElement = document.elementFromPoint(clientX, clientY) as HTMLElement | null;
  const nodeElement = hoveredElement?.closest<HTMLElement>("[data-workspace-path]");
  const nodePath = nodeElement?.dataset.workspacePath ?? "";
  const nodeType = nodeElement?.dataset.workspaceType ?? "";

  if (nodePath && nodeType === "directory") {
    return {
      mode: "inside",
      path: nodePath,
      anchorPath: nodePath
    };
  }

  if (nodePath) {
    const lastSlash = nodePath.lastIndexOf("/");
    const parentPath = lastSlash <= 0 ? rootPath : nodePath.slice(0, lastSlash);
    return {
      mode: "sibling",
      path: parentPath,
      anchorPath: nodePath
    };
  }

  const surfaceRect = workspacePaneRef.value?.getBoundingClientRect();
  if (
    surfaceRect &&
    clientX >= surfaceRect.left &&
    clientX <= surfaceRect.right &&
    clientY >= surfaceRect.top &&
    clientY <= surfaceRect.bottom
  ) {
    return {
      mode: "root",
      path: rootPath
    };
  }

  return null;
}

function updateDragPreviewPosition(clientX: number, clientY: number) {
  dragPreviewPosition.value = {
    x: clientX,
    y: clientY
  };
}

function clearPointerSideEffects() {
  dragPreviewPosition.value = { x: 0, y: 0 };
}

function cancelPointerDrag() {
  clearPointerSideEffects();
  document.body.style.userSelect = "";
  workspaceStore.clearDragState();
}

function startSidebarResize(event: PointerEvent) {
  if (uiStore.workspaceSidebarCollapsed) {
    return;
  }

  resizingSidebar.value = true;
  ignoreNextSidebarHandleClick.value = false;
  sidebarResizeStartX.value = event.clientX;
  sidebarResizeStartWidth.value = uiStore.workspaceSidebarWidth;
  document.body.style.cursor = "col-resize";
  document.body.style.userSelect = "none";
}

function handleSidebarResizePointerMove(event: PointerEvent) {
  if (!resizingSidebar.value) {
    return;
  }

  if (Math.abs(event.clientX - sidebarResizeStartX.value) > 3) {
    ignoreNextSidebarHandleClick.value = true;
  }

  uiStore.setWorkspaceSidebarWidth(
    sidebarResizeStartWidth.value + (event.clientX - sidebarResizeStartX.value)
  );
}

function stopSidebarResize() {
  if (!resizingSidebar.value) {
    return;
  }

  resizingSidebar.value = false;
  document.body.style.cursor = "";
  document.body.style.userSelect = "";
}

function toggleWorkspaceSidebarFromBoundary() {
  if (ignoreNextSidebarHandleClick.value) {
    ignoreNextSidebarHandleClick.value = false;
    return;
  }

  uiStore.toggleWorkspaceSidebar();
}

function handlePointerMove(event: PointerEvent) {
  handleSidebarResizePointerMove(event);
  handleDragMove(event.clientX, event.clientY, () => event.preventDefault());
}

function handleMouseMove(event: MouseEvent) {
  handleDragMove(event.clientX, event.clientY, () => event.preventDefault());
}

function handleDragMove(clientX: number, clientY: number, preventDefault: () => void) {
  const dragState = workspaceStore.state.dragState;
  if (!dragState) {
    return;
  }

  const deltaX = clientX - (dragState.startX ?? clientX);
  const deltaY = clientY - (dragState.startY ?? clientY);
  if (!dragState.active) {
    const distance = Math.hypot(deltaX, deltaY);
    if (distance < 6) {
      return;
    }

    workspaceStore.setDragActive(true);
    workspaceStore.suppressRowClick(300);
    blankAreaMenuOpen.value = false;
    document.body.style.userSelect = "none";
  } else {
    preventDefault();
  }

  updateDragPreviewPosition(clientX, clientY);
  const nextTarget = resolveDropTargetFromPoint(clientX, clientY);
  if (!nextTarget || !workspaceStore.canDropPath(dragState.path, nextTarget)) {
    workspaceStore.setDropTarget(null);
    return;
  }

  workspaceStore.setDropTarget(nextTarget);
}

async function handlePointerUp(event: PointerEvent) {
  stopSidebarResize();
  await handleDragRelease(event.clientX, event.clientY);
}

async function handleMouseUp(event: MouseEvent) {
  await handleDragRelease(event.clientX, event.clientY);
}

async function handleDragRelease(clientX: number, clientY: number) {
  const dragState = workspaceStore.state.dragState;
  if (!dragState) {
    return;
  }

  clearPointerSideEffects();
  if (!dragState.active) {
    workspaceStore.clearDragState();
    return;
  }

  workspaceStore.suppressRowClick(220);
  const nextTarget = resolveDropTargetFromPoint(clientX, clientY);
  await workspaceStore.commitDropTarget(nextTarget);
}

function handlePointerCancel() {
  stopSidebarResize();
  if (!workspaceStore.state.dragState) {
    return;
  }

  cancelPointerDrag();
}

onMounted(() => {
  window.addEventListener("pointermove", handlePointerMove);
  window.addEventListener("pointerup", handlePointerUp);
  window.addEventListener("pointercancel", handlePointerCancel);
  window.addEventListener("mousemove", handleMouseMove);
  window.addEventListener("mouseup", handleMouseUp);
});

onBeforeUnmount(() => {
  window.removeEventListener("pointermove", handlePointerMove);
  window.removeEventListener("pointerup", handlePointerUp);
  window.removeEventListener("pointercancel", handlePointerCancel);
  window.removeEventListener("mousemove", handleMouseMove);
  window.removeEventListener("mouseup", handleMouseUp);
  stopSidebarResize();
  clearPointerSideEffects();
});
</script>

<template>
  <aside
    data-testid="workspace-shell"
    :data-collapsed="uiStore.workspaceSidebarCollapsed ? 'true' : 'false'"
    :class="[
      'relative h-dvh shrink-0 border-r border-border bg-bg-subtle transition-[width] ease-[var(--ease-soft)]',
      uiStore.workspaceSidebarCollapsed
        ? 'flex flex-col'
        : 'grid [grid-template-rows:auto_minmax(0,1fr)]',
      resizingSidebar ? 'duration-0' : 'duration-160',
      workspaceStore.state.dragState?.active ? 'cursor-default [&_*]:cursor-default' : ''
    ]"
    :style="{ width: `${shellWidth}px` }"
  >
    <template v-if="uiStore.workspaceSidebarCollapsed">
      <div class="flex flex-col items-center gap-2 px-2 py-3">
        <IconButton
          :label="t('nav.openWorkspace')"
          @click="openWorkspace"
        >
          <GitBranchPlus class="h-4 w-4" />
        </IconButton>
        <IconButton
          :label="t('workspace.toggle.expand')"
          @click="uiStore.toggleWorkspaceSidebar()"
        >
          <PanelLeftOpen class="h-4 w-4" />
        </IconButton>
      </div>

      <div class="flex-1" />
    </template>

    <template v-else>
      <div class="border-b border-border px-3 py-3">
        <div>
          <button
            type="button"
            data-testid="workspace-shell-entry"
            class="group flex w-full items-center gap-3 rounded-[var(--radius-8)] px-3 py-3 text-left transition-[background-color,border-color] duration-150 ease-[var(--ease-soft)] hover:bg-bg-hover"
            @click="openWorkspace"
          >
            <span class="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius-8)] bg-bg-muted text-text-soft transition-colors duration-150 ease-[var(--ease-soft)] group-hover:text-text">
              <GitBranchPlus class="h-4 w-4" />
            </span>
            <div class="min-w-0 flex-1">
              <p class="truncate text-body font-medium text-text">
                {{ workspaceStore.state.rootNode?.name || t("workspace.noneSelected") }}
              </p>
              <p class="truncate text-ui text-text-muted">
                {{ workspaceStore.state.rootPath || t("workspace.empty.choose") }}
              </p>
            </div>
          </button>
        </div>
      </div>
      
      <div
        ref="workspacePaneRef"
        class="min-h-0 flex flex-col overflow-hidden"
        @contextmenu.capture="handleWorkspacePaneContextMenu"
      >
        <div
          v-if="workspaceStore.hasWorkspace"
          class="flex justify-center px-3 py-3"
        >
          <DropdownMenuRoot>
            <DropdownMenuTrigger as-child>
              <Button
                data-testid="workspace-create-menu-trigger"
                variant="primary"
                size="md"
                class="h-9 w-full max-w-[200px] justify-between rounded-[var(--radius-8)] px-4 shadow-sm"
              >
                {{ t("workspace.quickCreateFile") }}
                <ChevronRight class="h-3.5 w-3.5 rotate-90" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="start"
              :side-offset="6"
              @close-auto-focus="preventCreateMenuAutoFocus"
              class="z-50 w-[var(--reka-dropdown-menu-trigger-width)] min-w-[180px] rounded-[var(--radius-8)] border border-border bg-bg p-1 shadow-md"
            >
              <DropdownMenuItem
                v-for="option in WORKSPACE_FILE_TYPE_OPTIONS"
                :key="option.fileType"
                :class="menuItemClass"
                @select="createWorkspaceDocument(option.fileType)"
              >
                <component :is="getWorkspaceFileTypeIcon(option.fileType)" class="h-3.5 w-3.5" />
                {{ t(option.menuLabelKey) }}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenuRoot>
        </div>

        <div class="min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-2 pb-3 scrollbar-subtle">
          <div
            ref="workspaceSurfaceRef"
            data-testid="workspace-tree-surface"
            :class="[
              'flex min-h-full flex-col transition-[background-color,box-shadow] duration-120 ease-[var(--ease-soft)]',
              isRootDropTarget
                ? 'bg-[color-mix(in_srgb,var(--color-bg-active)_72%,var(--color-bg-subtle))] shadow-[inset_0_0_0_1px_var(--color-border-strong)]'
                : ''
            ]"
          >
            <div
              v-if="!workspaceStore.hasWorkspace"
              class="flex min-h-full flex-col items-center justify-center gap-3 px-4 text-center"
            >
              <SearchSlash class="h-5 w-5 text-text-soft" />
              <div class="space-y-1">
                <p class="text-body text-text">{{ t("workspace.noneSelected") }}</p>
                <p class="text-ui text-text-muted">
                  {{ t("workspace.empty.choose") }}
                </p>
              </div>
              <Button
                variant="secondary"
                size="md"
                @click="openWorkspace"
              >
                {{ t("nav.projects") }}
              </Button>
            </div>

            <div
              v-else
              class="flex min-h-0 flex-1 flex-col"
            >
              <div class="workspace-tree shrink-0 space-y-0.5">
                <WorkspaceTreeNode
                  v-for="node in rootChildren"
                  :key="node.path"
                  :node="node"
                  :depth="0"
                />
              </div>

              <div
                data-testid="workspace-blank-area"
                :class="[
                  'min-h-10 w-full flex-1 rounded-[var(--radius-6)] transition-[background-color,box-shadow] duration-120 ease-[var(--ease-soft)]',
                  isRootDropTarget
                    ? 'bg-[color-mix(in_srgb,var(--color-bg-active)_72%,var(--color-bg-subtle))] shadow-[inset_0_0_0_1px_var(--color-border-strong)]'
                    : ''
                ]"
              />
            </div>
          </div>
        </div>
      </div>
    </template>
    
    <DropdownMenuRoot v-model:open="blankAreaMenuOpen">
      <DropdownMenuTrigger as-child>
        <button
          aria-hidden="true"
          tabindex="-1"
          class="pointer-events-none fixed h-px w-px opacity-0"
          :style="{
            left: `${blankAreaMenuPosition.x}px`,
            top: `${blankAreaMenuPosition.y}px`
          }"
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        :side-offset="4"
        @close-auto-focus="preventCreateMenuAutoFocus"
        class="z-50 min-w-[180px] rounded-[var(--radius-8)] border border-border bg-bg p-1 shadow-md"
      >
        <DropdownMenuItem
          v-for="option in WORKSPACE_FILE_TYPE_OPTIONS"
          :key="option.fileType"
          :class="menuItemClass"
          @select="createWorkspaceDocument(option.fileType)"
        >
          <component :is="getWorkspaceFileTypeIcon(option.fileType)" class="h-3.5 w-3.5" />
          {{ t(option.menuLabelKey) }}
        </DropdownMenuItem>
        <DropdownMenuItem
          :class="menuItemClass"
          @select="createWorkspaceFolder"
        >
          <Folder class="h-3.5 w-3.5" />
          {{ t("workspace.context.newFolder") }}
        </DropdownMenuItem>
        <DropdownMenuSeparator class="my-1 h-px bg-border" />
        <DropdownMenuSub>
          <DropdownMenuSubTrigger :class="submenuTriggerClass">
            <span>{{ t("workspace.context.sort") }}</span>
            <ChevronRight class="h-3.5 w-3.5 shrink-0 text-text-soft" />
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent
            :side-offset="8"
            class="z-50 min-w-[164px] rounded-[var(--radius-8)] border border-border bg-bg p-1 shadow-md"
          >
            <DropdownMenuItem
              v-for="option in sortOptions"
              :key="option.value"
              :class="menuItemClass"
              @select="applySortMode(option.value)"
            >
              <span class="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center">
                <Check
                  v-if="workspaceStore.state.sortMode === option.value"
                  class="h-3.5 w-3.5"
                />
              </span>
              {{ option.label }}
            </DropdownMenuItem>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      </DropdownMenuContent>
    </DropdownMenuRoot>

    <Teleport to="body">
      <div
        v-if="dragPreviewNode && workspaceStore.state.dragState?.active"
        data-testid="workspace-drag-preview"
        class="pointer-events-none fixed z-[90] flex h-8 max-w-[240px] items-center gap-2 rounded-[var(--radius-8)] border border-[color:color-mix(in_srgb,var(--color-border-strong)_78%,white)] bg-[color-mix(in_srgb,var(--color-bg)_96%,var(--color-bg-subtle))] px-2.5 text-body text-text opacity-92 shadow-[0_1px_2px_rgba(15,15,15,0.05),0_6px_16px_rgba(15,15,15,0.06)] [transform:translate3d(0,0,0)]"
        :style="{
          left: `${dragPreviewPosition.x}px`,
          top: `${dragPreviewPosition.y}px`
        }"
      >
        <span class="inline-flex h-4 w-4 shrink-0 items-center justify-center text-text-soft">
          <Folder
            v-if="dragPreviewNode?.type === 'directory'"
            class="h-4 w-4"
          />
          <component
            v-else-if="dragPreviewFileType"
            :is="getWorkspaceFileTypeIcon(dragPreviewFileType)"
            class="h-4 w-4"
          />
        </span>
        <span class="min-w-0 flex-1 truncate">
          {{ dragPreviewNode.name }}
        </span>
      </div>
    </Teleport>

    <SplitPaneHandle
      data-testid="workspace-sidebar-handle"
      class="absolute inset-y-0 right-0"
      :active="resizingSidebar"
      :edge="'left'"
      :hit-area-width="WORKSPACE_SIDEBAR_HANDLE_HIT_AREA"
      :label="sidebarHandleLabel"
      :mode="uiStore.workspaceSidebarCollapsed ? 'toggle' : 'resize'"
      position-mode="absolute"
      :style="sidebarHandleStyle"
      @click="toggleWorkspaceSidebarFromBoundary"
      @pointerdown.prevent="startSidebarResize"
    />
  </aside>
</template>
