<script setup lang="ts">
import { computed } from "vue";
import { ToolbarRoot } from "reka-ui";
import { Cog, Plus, X } from "@lucide/vue";

import IconButton from "@/ui/components/IconButton.vue";
import { getWorkspaceFileTypeIcon } from "@/ui/icons/workspaceFileIcons";
import { t } from "@/services/i18n";
import { useDocumentStore } from "@/stores/document";
import { useUiStore } from "@/stores/ui";
import { useWorkspaceStore } from "@/stores/workspace";
import type { WorkspaceFileType } from "@/types/workbench";

const uiStore = useUiStore();
const workspaceStore = useWorkspaceStore();
const documentStore = useDocumentStore();

function basename(path: string) {
  return path.split(/[/\\]/).pop() || path;
}

function resolveFileType(path: string, fileType?: WorkspaceFileType | null) {
  if (fileType) {
    return fileType;
  }

  if (path.endsWith(".drawio")) {
    return "drawio";
  }

  if (path.endsWith(".mindmap")) {
    return "mindmap";
  }

  return "mermaid";
}

const editorTabs = computed(() =>
  workspaceStore.state.openTabs.map((path) => {
    const node = workspaceStore.state.nodesByPath[path];
    const active = documentStore.snapshot.path === path;
    const name = active ? documentStore.snapshot.name : node?.name ?? basename(path);
    const fileType = resolveFileType(path, node?.fileType);

    return {
      key: path,
      path,
      name,
      active,
      dirty: active && documentStore.snapshot.dirty,
      fileType
    };
  })
);
const canCreateWorkspaceFile = computed(() => Boolean(workspaceStore.state.rootPath));

async function activateTab(path: string) {
  uiStore.setWorkbenchMainMode("default");
  await workspaceStore.selectPath(path);
}

async function closeEditorTab(path: string) {
  await workspaceStore.closeTab(path);
}

async function openCreateGuide() {
  uiStore.setWorkbenchMainMode("create");
}
</script>

<template>
    <header
    class="flex h-8 min-h-8 items-stretch justify-between border-b border-border bg-bg-subtle"
    data-testid="workbench-header"
  >
    <div
      class="flex min-w-0 flex-1 items-stretch overflow-hidden bg-bg-subtle"
      data-testid="workbench-header-rail"
    >
      <div
        class="flex min-w-0 flex-1 items-end overflow-hidden bg-bg-subtle pl-[3px]"
        data-testid="editor-tabs"
      >
        <div
          v-for="tab in editorTabs"
          :key="tab.key"
          :data-editor-tab-path="tab.path"
          :data-state="tab.active ? 'active' : 'inactive'"
          :class="[
            'workbench-tab group/editor-tab relative mb-[-1px] flex h-8 min-w-0 max-w-[220px] flex-[0_1_180px] items-center self-end gap-[5px] rounded-t-[var(--radius-4)] border border-transparent border-b-transparent border-r-[color-mix(in_srgb,var(--color-border)_44%,transparent)] transition-[background-color,color,border-color] duration-150 ease-[var(--ease-soft)] first:border-l-[color-mix(in_srgb,var(--color-border)_42%,transparent)]',
            tab.active
              ? `z-[1] border-t-[color-mix(in_srgb,var(--color-border-strong)_58%,transparent)] border-l-[color-mix(in_srgb,var(--color-border)_88%,transparent)] border-r-[color-mix(in_srgb,var(--color-border)_88%,transparent)] bg-bg text-text after:absolute after:inset-x-0 after:bottom-[-1px] after:h-px after:bg-bg after:content-['']`
              : 'bg-transparent text-text-muted hover:bg-[color-mix(in_srgb,var(--color-bg-hover)_28%,transparent)] hover:text-text'
          ]"
        >
          <component
            :is="getWorkspaceFileTypeIcon(tab.fileType)"
            :class="[
              'ml-[7px] h-3 w-3 shrink-0 text-text-soft transition-colors duration-150 ease-[var(--ease-soft)] group-hover/editor-tab:text-text-muted',
              tab.active ? 'text-text-muted' : ''
            ]"
          />

          <button
            type="button"
            class="inline-flex min-w-0 flex-1 items-center gap-1 bg-transparent py-[3px] text-left text-inherit focus-visible:shadow-none"
            :title="tab.path"
            :aria-current="tab.active ? 'page' : undefined"
            @click="activateTab(tab.path)"
          >
            <span class="workbench-tab__label min-w-0 flex-1 truncate text-ui font-medium">
              {{ tab.name }}
            </span>
            <span
              v-if="tab.dirty"
              class="h-[5px] w-[5px] shrink-0 rounded-full bg-accent opacity-[0.88]"
            />
          </button>

          <button
            type="button"
            :class="[
              'mr-[3px] inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[var(--radius-4)] bg-transparent text-text-soft opacity-0 transition-[opacity,background-color,color] duration-150 ease-[var(--ease-soft)] group-hover/editor-tab:opacity-100 group-focus-within/editor-tab:opacity-100 hover:bg-[color-mix(in_srgb,var(--color-bg-hover)_42%,transparent)] hover:text-text focus-visible:shadow-[0_0_0_2px_var(--color-accent-ring)]',
              tab.active ? 'opacity-100' : ''
            ]"
            :aria-label="t('editor.tab.close')"
            @click.stop="closeEditorTab(tab.path)"
          >
            <X class="h-3.5 w-3.5" />
          </button>
        </div>

        <button
          type="button"
          class="relative my-0 ml-[7px] mr-[10px] inline-flex h-[18px] w-[18px] min-w-[18px] flex-[0_0_18px] self-center items-center justify-center rounded-[var(--radius-4)] bg-transparent text-text-soft transition-[background-color,color,opacity] duration-150 ease-[var(--ease-soft)] before:absolute before:left-[-8px] before:top-1/2 before:h-[11px] before:w-px before:-translate-y-1/2 before:bg-[color-mix(in_srgb,var(--color-border)_44%,transparent)] before:content-[''] hover:bg-[color-mix(in_srgb,var(--color-bg-hover)_28%,transparent)] hover:text-text-muted active:bg-[color-mix(in_srgb,var(--color-bg-active)_58%,transparent)] active:text-text focus-visible:shadow-[0_0_0_2px_var(--color-accent-ring)] disabled:pointer-events-none disabled:text-text-disabled disabled:opacity-72"
          data-testid="editor-tabs-create"
          :aria-label="t('workbench.empty.createTitle')"
          :disabled="!canCreateWorkspaceFile"
          @click="openCreateGuide"
        >
          <Plus class="h-4 w-4" />
        </button>
      </div>
    </div>

    <ToolbarRoot
      class="flex shrink-0 items-center gap-1 border-l border-l-[color-mix(in_srgb,var(--color-border)_60%,transparent)] bg-bg-subtle px-[6px]"
      data-testid="workbench-header-actions"
    >
      <IconButton
        class="h-6 w-6 bg-transparent"
        data-testid="workbench-settings-trigger"
        :label="t('settings.label')"
        @click="uiStore.setSettingsOpen(true)"
      >
        <Cog class="h-4 w-4" />
      </IconButton>
    </ToolbarRoot>
  </header>
</template>
