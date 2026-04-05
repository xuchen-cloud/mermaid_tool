<script setup lang="ts">
import { computed } from "vue";
import {
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger
} from "reka-ui";
import {
  Check,
  ChevronRight,
  Folder,
  Pencil,
  Trash2,
} from "@lucide/vue";

import { t } from "@/services/i18n";
import { useWorkspaceStore } from "@/stores/workspace";
import {
  getWorkspaceFileTypeIcon,
  WORKSPACE_FILE_TYPE_OPTIONS
} from "@/ui/icons/workspaceFileIcons";
import type { WorkspaceFileType, WorkspaceNodeType, WorkspaceSortMode } from "@/types/workbench";

const props = withDefaults(
  defineProps<{
    creationParentPath?: string | null;
    entryPath?: string | null;
  }>(),
  {
    creationParentPath: null,
    entryPath: null
  }
);

const workspaceStore = useWorkspaceStore();

const canCreateEntries = computed(() => Boolean(props.creationParentPath));
const canMutateEntry = computed(() => Boolean(props.entryPath));

const sortOptions: Array<{ value: WorkspaceSortMode; label: string }> = [
  { value: "name", label: t("workspace.sort.name") },
  { value: "updated", label: t("workspace.sort.updated") },
  { value: "created", label: t("workspace.sort.created") }
];

const menuItemClass =
  "flex h-7 items-center gap-2 rounded-[var(--radius-6)] px-2.5 text-ui text-text-muted outline-none data-[highlighted]:bg-bg-hover data-[highlighted]:text-text";
const dangerMenuItemClass =
  "flex h-7 items-center gap-2 rounded-[var(--radius-6)] px-2.5 text-ui text-text-muted outline-none data-[highlighted]:bg-[color-mix(in_srgb,var(--color-danger)_9%,transparent)] data-[highlighted]:text-danger";
const submenuTriggerClass =
  "flex h-7 items-center justify-between gap-2 rounded-[var(--radius-6)] px-2.5 text-ui text-text-muted outline-none data-[state=open]:bg-bg-hover data-[state=open]:text-text data-[highlighted]:bg-bg-hover data-[highlighted]:text-text";

async function createEntry(kind: WorkspaceNodeType, fileType?: WorkspaceFileType) {
  if (!props.creationParentPath) {
    return;
  }

  await workspaceStore.beginCreateEntry({
    parentPath: props.creationParentPath,
    kind,
    fileType
  });
}

function applySortMode(sortMode: WorkspaceSortMode) {
  if (workspaceStore.state.sortMode === sortMode) {
    return;
  }

  workspaceStore.setSortMode(sortMode);
}

function renameEntry() {
  if (!props.entryPath) {
    return;
  }

  workspaceStore.beginRenameEntry(props.entryPath);
}

async function deleteEntry() {
  if (!props.entryPath) {
    return;
  }

  await workspaceStore.deleteEntry(props.entryPath);
}
</script>

<template>
  <template v-if="canCreateEntries">
    <ContextMenuItem
      v-for="option in WORKSPACE_FILE_TYPE_OPTIONS"
      :key="option.fileType"
      :class="menuItemClass"
      @select="createEntry('file', option.fileType)"
    >
      <component :is="getWorkspaceFileTypeIcon(option.fileType)" class="h-3.5 w-3.5" />
      {{ t(option.menuLabelKey) }}
    </ContextMenuItem>
    <ContextMenuItem
      :class="menuItemClass"
      @select="createEntry('directory')"
    >
      <Folder class="h-3.5 w-3.5" />
      {{ t("workspace.context.newFolder") }}
    </ContextMenuItem>
  </template>

  <template v-if="canMutateEntry">
    <ContextMenuSeparator class="my-1 h-px bg-border" />
    <ContextMenuItem
      :class="menuItemClass"
      @select="renameEntry"
    >
      <Pencil class="h-3.5 w-3.5" />
      {{ t("workspace.context.rename") }}
    </ContextMenuItem>
    <ContextMenuItem
      :class="dangerMenuItemClass"
      @select="deleteEntry"
    >
      <Trash2 class="h-3.5 w-3.5" />
      {{ t("workspace.context.delete") }}
    </ContextMenuItem>
  </template>

  <ContextMenuSeparator class="my-1 h-px bg-border" />
  <ContextMenuSub>
    <ContextMenuSubTrigger :class="submenuTriggerClass">
      <span>{{ t("workspace.context.sort") }}</span>
      <ChevronRight class="h-3.5 w-3.5 shrink-0 text-text-soft" />
    </ContextMenuSubTrigger>
    <ContextMenuSubContent
      :side-offset="8"
      class="z-50 min-w-[164px] rounded-[var(--radius-8)] border border-border bg-bg p-1 shadow-md"
    >
      <ContextMenuItem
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
      </ContextMenuItem>
    </ContextMenuSubContent>
  </ContextMenuSub>
</template>
