<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import {
  ContextMenuContent,
  ContextMenuRoot,
  ContextMenuTrigger
} from "reka-ui";
import {
  ChevronDown,
  ChevronRight,
  Folder,
  FolderOpen,
  Pencil,
  Plus,
  Trash2,
} from "@lucide/vue";

import { t } from "@/services/i18n";
import { useWorkspaceStore } from "@/stores/workspace";
import WorkspaceContextMenuContent from "@/features/workspace/WorkspaceContextMenuContent.vue";
import { getWorkspaceFileTypeIcon } from "@/ui/icons/workspaceFileIcons";
import { cn } from "@/ui/lib/cn";
import type { WorkspaceDropTarget, WorkspaceNode } from "@/types/workbench";

defineOptions({
  name: "WorkspaceTreeNode"
});

const props = defineProps<{
  node: WorkspaceNode;
  depth: number;
}>();

const workspaceStore = useWorkspaceStore();
const inputRef = ref<HTMLInputElement | null>(null);

const children = computed(() => workspaceStore.childrenOf(props.node.path));
const expanded = computed(() => workspaceStore.isExpanded(props.node.path));
const selected = computed(() => workspaceStore.state.selectedPath === props.node.path);
const isDirectory = computed(() => props.node.type === "directory");
const isPendingNode = computed(() => workspaceStore.isPendingNode(props.node.path));
const isRenamingNode = computed(() => workspaceStore.isRenamingNode(props.node.path));
const editing = computed(() => isPendingNode.value || isRenamingNode.value);
const dragActive = computed(() => Boolean(workspaceStore.state.dragState?.active));
const isDraggingSource = computed(
  () => workspaceStore.state.dragState?.active && workspaceStore.state.dragState.path === props.node.path
);
const currentDropTarget = computed(() => workspaceStore.state.dragState?.target ?? null);
const isDropInsideTarget = computed(() => {
  return currentDropTarget.value?.mode === "inside" && currentDropTarget.value.path === props.node.path;
});
const isDropSiblingTarget = computed(() => {
  return (
    currentDropTarget.value?.mode === "sibling" &&
    currentDropTarget.value.anchorPath === props.node.path
  );
});
const showSelectedState = computed(() => {
  if (!selected.value) {
    return false;
  }

  if (!dragActive.value) {
    return true;
  }

  return isDropInsideTarget.value || isDropSiblingTarget.value;
});
const isDropGroupTarget = computed(() => {
  if (!isDirectory.value) {
    return false;
  }

  return (
    currentDropTarget.value?.mode === "inside" && currentDropTarget.value.path === props.node.path
  ) || (
    currentDropTarget.value?.mode === "sibling" && currentDropTarget.value.path === props.node.path
  );
});
const suffix = computed(() => {
  if (props.node.fileType === "drawio") {
    return ".drawio";
  }

  if (props.node.fileType === "mindmap") {
    return ".mindmap";
  }

  return ".mmd";
});
const draftValue = computed({
  get: () => {
    if (isPendingNode.value) {
      return workspaceStore.state.pendingCreate?.draftName ?? "";
    }

    if (isRenamingNode.value) {
      return workspaceStore.state.renameDraft;
    }

    return props.node.name;
  },
  set: (nextValue: string) => {
    if (isPendingNode.value) {
      workspaceStore.updatePendingCreateDraft(nextValue);
      return;
    }

    workspaceStore.updateRenameDraft(nextValue);
  }
});

watch(
  editing,
  async (nextEditing) => {
    if (!nextEditing) {
      return;
    }

    await nextTick();
    inputRef.value?.focus();
    inputRef.value?.select();
  },
  { immediate: true }
);

function getDropTarget(): WorkspaceDropTarget {
  if (props.node.type === "directory") {
    return {
      mode: "inside",
      path: props.node.path,
      anchorPath: props.node.path
    };
  }

  return {
    mode: "sibling",
    path: dirname(props.node.path),
    anchorPath: props.node.path
  };
}

async function createChildFolder() {
  if (props.node.type !== "directory") {
    return;
  }

  await workspaceStore.beginCreateEntry({
    parentPath: props.node.path,
    kind: "directory"
  });
}

function renameEntry() {
  workspaceStore.beginRenameEntry(props.node.path);
}

async function deleteEntry() {
  await workspaceStore.deleteEntry(props.node.path);
}

async function commitInlineEdit() {
  if (isPendingNode.value) {
    await workspaceStore.commitPendingCreate();
    return;
  }

  await workspaceStore.commitRename();
}

function handleRowClick(event: MouseEvent) {
  if (editing.value) {
    return;
  }

  if (workspaceStore.shouldSuppressRowClick()) {
    event.preventDefault();
    event.stopPropagation();
    return;
  }

  void workspaceStore.selectPath(props.node.path);
}

function handlePointerDown(event: PointerEvent) {
  if (event.button !== 0 || editing.value) {
    return;
  }

  workspaceStore.beginDrag(props.node.path, {
    x: event.clientX,
    y: event.clientY
  });
}
</script>

<template>
  <ContextMenuRoot>
    <ContextMenuTrigger as-child>
      <div
        :data-workspace-path="node.path"
        :data-workspace-type="node.type"
        :class="cn('tree-group', isDropGroupTarget ? 'tree-group-drop-target' : '')"
      >
        <div
          :class="
            cn(
              'group relative rounded-[var(--radius-6)] transition-[background-color,color,box-shadow] duration-120 ease-[var(--ease-soft)]',
              isDropInsideTarget ? 'bg-bg-active' : ''
            )
          "
        >
          <button
            v-if="!editing"
            type="button"
            :class="
              cn(
                'tree-row group/tree relative flex h-7 w-full items-center gap-2 rounded-[var(--radius-6)] px-2 text-left text-body transition-[background-color,color,opacity,box-shadow,transform] duration-120 ease-[var(--ease-soft)] hover:bg-bg-hover',
                showSelectedState ? 'bg-bg-muted text-text' : 'text-text-muted',
                isDraggingSource ? 'tree-row-dragging-source opacity-55' : '',
                isDropInsideTarget ? 'tree-row-drop-target' : '',
                isDropSiblingTarget ? 'tree-row-sibling-target' : ''
              )
            "
            data-workspace-row="true"
            :style="{ paddingLeft: `${depth * 16 + 8}px` }"
            @click="handleRowClick"
            @pointerdown="handlePointerDown"
          >
            <span
              class="absolute bottom-1 left-1 top-1 w-px rounded-full bg-accent opacity-0 transition-opacity duration-120 ease-[var(--ease-soft)]"
              :class="{ 'opacity-100': showSelectedState }"
            />
            <span class="inline-flex h-4 w-4 shrink-0 items-center justify-center text-text-soft">
              <ChevronRight
                v-if="isDirectory && !expanded"
                class="h-3.5 w-3.5"
              />
              <ChevronDown
                v-else-if="isDirectory"
                class="h-3.5 w-3.5"
              />
            </span>

            <component
              :is="expanded ? FolderOpen : Folder"
              v-if="isDirectory"
              class="h-4 w-4 shrink-0 text-text-soft"
            />
            <component
              v-else
              :is="getWorkspaceFileTypeIcon(node.fileType || 'mermaid')"
              class="h-4 w-4 shrink-0 text-text-soft"
            />

            <span class="min-w-0 flex-1 truncate">
              {{ node.name }}
            </span>

            <div class="ml-auto flex items-center gap-0.5 opacity-0 transition-opacity duration-120 ease-[var(--ease-soft)] group-hover/tree:opacity-100">
              <button
                v-if="isDirectory"
                type="button"
                class="inline-flex h-6 w-6 items-center justify-center rounded-[var(--radius-6)] text-text-soft hover:bg-bg-hover hover:text-text"
                :aria-label="t('workspace.context.newFolder')"
                @click.stop="createChildFolder"
              >
                <Plus class="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                class="inline-flex h-6 w-6 items-center justify-center rounded-[var(--radius-6)] text-text-soft hover:bg-bg-hover hover:text-text"
                :aria-label="t('workspace.context.rename')"
                @click.stop="renameEntry"
              >
                <Pencil class="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                class="inline-flex h-6 w-6 items-center justify-center rounded-[var(--radius-6)] text-text-soft hover:bg-[color-mix(in_srgb,var(--color-danger)_9%,transparent)] hover:text-danger"
                :aria-label="t('workspace.context.delete')"
                @click.stop="deleteEntry"
              >
                <Trash2 class="h-3.5 w-3.5" />
              </button>
            </div>
          </button>

          <div
            v-else
            :class="
              cn(
                'tree-row relative flex h-7 w-full items-center gap-2 rounded-[var(--radius-6)] px-2 text-left text-body',
                showSelectedState ? 'bg-bg-muted text-text' : 'text-text-muted'
              )
            "
            :style="{ paddingLeft: `${depth * 16 + 8}px` }"
          >
            <span
              class="absolute bottom-1 left-1 top-1 w-px rounded-full bg-accent opacity-0 transition-opacity duration-120 ease-[var(--ease-soft)]"
              :class="{ 'opacity-100': showSelectedState }"
            />
            <span class="inline-flex h-4 w-4 shrink-0 items-center justify-center text-text-soft">
              <ChevronRight
                v-if="isDirectory && !expanded"
                class="h-3.5 w-3.5"
              />
              <ChevronDown
                v-else-if="isDirectory"
                class="h-3.5 w-3.5"
              />
            </span>

            <span class="inline-flex h-4 w-4 shrink-0 items-center justify-center text-text-soft">
              <component
                :is="isDirectory ? (expanded ? FolderOpen : Folder) : getWorkspaceFileTypeIcon(node.fileType || 'mermaid')"
                class="h-4 w-4"
              />
            </span>

            <div class="min-w-0 flex flex-1 items-center gap-1.5">
              <input
                ref="inputRef"
                v-model="draftValue"
                type="text"
                class="h-6 min-w-0 flex-1 rounded-[var(--radius-4)] border border-border bg-bg px-1.5 text-body text-text outline-none transition-[border-color,box-shadow] duration-120 ease-[var(--ease-soft)] focus:border-border-strong"
                @blur="commitInlineEdit"
                @keydown.enter.prevent="commitInlineEdit"
                @keydown.esc.prevent="workspaceStore.cancelInlineEdit()"
              />
              <span
                v-if="!isDirectory"
                class="shrink-0 text-ui text-text-soft"
              >
                {{ suffix }}
              </span>
            </div>
          </div>
        </div>

        <div
          v-if="isDirectory && expanded"
          class="space-y-0.5"
        >
          <WorkspaceTreeNode
            v-for="child in children"
            :key="child.path"
            :node="child"
            :depth="depth + 1"
          />
        </div>
      </div>
    </ContextMenuTrigger>

    <ContextMenuContent
      class="z-50 min-w-[180px] rounded-[var(--radius-8)] border border-border bg-bg p-1 shadow-md"
    >
      <WorkspaceContextMenuContent
        :creation-parent-path="isDirectory ? props.node.path : null"
        :entry-path="props.node.path"
      />
    </ContextMenuContent>
  </ContextMenuRoot>
</template>

<script lang="ts">
function dirname(path: string) {
  const normalizedPath = path.replace(/\\/g, "/");
  const lastSlash = normalizedPath.lastIndexOf("/");
  if (lastSlash <= 0) {
    return normalizedPath;
  }

  return normalizedPath.slice(0, lastSlash);
}
</script>
