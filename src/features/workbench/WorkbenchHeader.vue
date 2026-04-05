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
    class="workbench-header"
    data-testid="workbench-header"
  >
    <div
      class="workbench-header__rail"
      data-testid="workbench-header-rail"
    >
      <div
        class="workbench-tabs"
        data-testid="editor-tabs"
      >
        <div
          v-for="tab in editorTabs"
          :key="tab.key"
          :data-editor-tab-path="tab.path"
          class="workbench-tab group/editor-tab"
          :data-state="tab.active ? 'active' : 'inactive'"
        >
          <component
            :is="getWorkspaceFileTypeIcon(tab.fileType)"
            class="workbench-tab__icon"
          />

          <button
            type="button"
            class="workbench-tab__trigger"
            :title="tab.path"
            :aria-current="tab.active ? 'page' : undefined"
            @click="activateTab(tab.path)"
          >
            <span class="workbench-tab__label">
              {{ tab.name }}
            </span>
            <span
              v-if="tab.dirty"
              class="workbench-tab__dirty"
            />
          </button>

          <button
            type="button"
            class="workbench-tab__close"
            :aria-label="t('editor.tab.close')"
            @click.stop="closeEditorTab(tab.path)"
          >
            <X class="h-3.5 w-3.5" />
          </button>
        </div>

        <button
          type="button"
          class="workbench-tabs__action"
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
      class="workbench-header__actions"
      data-testid="workbench-header-actions"
    >
      <IconButton
        class="workbench-header__icon-button"
        data-testid="workbench-settings-trigger"
        :label="t('settings.label')"
        @click="uiStore.setSettingsOpen(true)"
      >
        <Cog class="h-4 w-4" />
      </IconButton>
    </ToolbarRoot>
  </header>
</template>
