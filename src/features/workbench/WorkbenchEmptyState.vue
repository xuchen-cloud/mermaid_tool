<script setup lang="ts">
import { computed, ref } from "vue";
import {
  ArrowLeft,
  Folder,
  PanelLeftOpen,
} from "@lucide/vue";

import Button from "@/ui/components/Button.vue";
import InputField from "@/ui/components/InputField.vue";
import {
  getWorkspaceFileTypeIcon,
  WORKSPACE_FILE_TYPE_OPTIONS
} from "@/ui/icons/workspaceFileIcons";
import { t } from "@/services/i18n";
import { useUiStore } from "@/stores/ui";
import { useWorkspaceStore } from "@/stores/workspace";
import type { WorkspaceFileType } from "@/types/workbench";

const props = withDefaults(
  defineProps<{
    mode?: "empty" | "create";
    showBackAction?: boolean;
  }>(),
  {
    mode: "empty",
    showBackAction: false
  }
);

const uiStore = useUiStore();
const workspaceStore = useWorkspaceStore();
const createFileName = ref("");
const hasCreateFileName = computed(() => Boolean(createFileName.value.trim()));

const rootChildrenCount = computed(() => {
  if (!workspaceStore.state.rootPath) {
    return 0;
  }

  return workspaceStore.childrenOf(workspaceStore.state.rootPath).length;
});

const heading = computed(() =>
  props.mode === "create"
    ? t("workbench.empty.createTitle")
    : t("workbench.empty.title")
);
const description = computed(() => {
  if (props.mode === "create") {
    return t("workbench.empty.createBody");
  }

  return rootChildrenCount.value > 0
    ? t("workbench.empty.body")
    : t("workbench.empty.bodyNoFiles");
});
const createFlowHint = computed(() =>
  hasCreateFileName.value
    ? t("workbench.empty.createFlowHintNamed")
    : t("workbench.empty.createFlowHintBlank")
);

async function createWorkspaceDocument(fileType: WorkspaceFileType) {
  const selectedNode = workspaceStore.selectedNode;
  const parentPath = selectedNode?.type === "directory"
    ? selectedNode.path
    : workspaceStore.state.rootPath;

  if (!parentPath) {
    return;
  }

  if (hasCreateFileName.value) {
    await workspaceStore.createWorkspaceFile({
      parentPath,
      fileType,
      draftName: createFileName.value
    });
  } else {
    await workspaceStore.beginCreateEntry({
      parentPath,
      kind: "file",
      fileType
    });
  }

  createFileName.value = "";
  uiStore.setWorkbenchMainMode("default");
}

async function createWorkspaceFolder() {
  const selectedNode = workspaceStore.selectedNode;
  const parentPath = selectedNode?.type === "directory"
    ? selectedNode.path
    : workspaceStore.state.rootPath;

  if (!parentPath) {
    return;
  }

  await workspaceStore.beginCreateEntry({
    parentPath,
    kind: "directory"
  });
  uiStore.setWorkbenchMainMode("default");
}

function browseWorkspaceFiles() {
  createFileName.value = "";
  uiStore.setWorkbenchMainMode("default");
  uiStore.setWorkspaceSidebarCollapsed(false);
}

function closeCreateGuide() {
  createFileName.value = "";
  uiStore.setWorkbenchMainMode("default");
}
</script>

<template>
  <section class="flex min-h-0 flex-1 items-center justify-center bg-[radial-gradient(circle_at_top,rgba(35,131,226,0.09),transparent_42%),linear-gradient(180deg,var(--color-bg-subtle),var(--color-bg))] px-6 py-8">
    <div class="surface-panel w-full max-w-5xl overflow-hidden px-8 py-8 sm:px-10">
      <div class="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-6">
        <div class="max-w-2xl space-y-3">
          <p class="text-caption uppercase tracking-[0.18em] text-text-soft">
            {{ t("app.title") }}
          </p>
          <div class="space-y-2">
            <h1 class="font-serif text-display text-text">
              {{ heading }}
            </h1>
            <p class="text-body text-text-muted">
              {{ description }}
            </p>
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <Button
            v-if="showBackAction"
            variant="ghost"
            size="md"
            @click="closeCreateGuide"
          >
            <ArrowLeft class="h-4 w-4" />
            {{ t("workbench.empty.backToFile") }}
          </Button>
          <Button
            variant="secondary"
            size="md"
            @click="browseWorkspaceFiles"
          >
            <PanelLeftOpen class="h-4 w-4" />
            {{ t("workbench.empty.openSidebar") }}
          </Button>
        </div>
      </div>

      <div class="grid gap-6 pt-6 lg:grid-cols-[minmax(0,1fr)_280px]">
        <div class="space-y-5">
          <section class="rounded-[var(--radius-12)] border border-border bg-bg px-5 py-5">
            <div class="space-y-2">
              <label
                for="workbench-create-name"
                class="block text-caption uppercase tracking-[0.14em] text-text-soft"
              >
                {{ t("workbench.empty.nameLabel") }}
              </label>
              <InputField
                id="workbench-create-name"
                v-model="createFileName"
                data-testid="workbench-create-name-input"
                :placeholder="t('workbench.empty.namePlaceholder')"
              />
              <p class="text-ui text-text-muted">
                {{ t("workbench.empty.nameHint") }}
              </p>
            </div>
          </section>

          <section class="space-y-3">
            <div class="space-y-1">
              <p class="text-caption uppercase tracking-[0.14em] text-text-soft">
                {{ t("workbench.empty.typeLabel") }}
              </p>
              <p class="text-ui text-text-muted">
                {{ createFlowHint }}
              </p>
            </div>

            <div class="grid gap-4 md:grid-cols-3">
              <button
                v-for="option in WORKSPACE_FILE_TYPE_OPTIONS"
                :key="option.fileType"
                type="button"
                class="group flex min-h-[180px] flex-col items-start justify-between rounded-[var(--radius-12)] border border-border bg-bg px-5 py-5 text-left transition-[transform,background-color,border-color,box-shadow] duration-160 ease-[var(--ease-soft)] hover:-translate-y-0.5 hover:border-border-strong hover:bg-bg-subtle hover:shadow-sm"
                @click="createWorkspaceDocument(option.fileType)"
              >
                <span class="inline-flex h-10 w-10 items-center justify-center rounded-[var(--radius-8)] bg-bg-muted text-text">
                  <component :is="getWorkspaceFileTypeIcon(option.fileType)" class="h-5 w-5" />
                </span>
                <div class="space-y-2">
                  <p class="text-body font-medium text-text">
                    {{ t(option.emptyStateLabelKey) }}
                  </p>
                  <p class="text-ui text-text-muted">
                    {{ t(option.descriptionKey) }}
                  </p>
                </div>
              </button>
            </div>
          </section>
        </div>

        <aside class="rounded-[var(--radius-12)] border border-border bg-bg-subtle px-5 py-5">
          <div class="space-y-4">
            <div class="space-y-2">
              <p class="text-caption uppercase tracking-[0.14em] text-text-soft">
                {{ t("workbench.empty.sidebarTitle") }}
              </p>
              <p class="text-body text-text">
                {{ t("workbench.empty.sidebarBody") }}
              </p>
            </div>

            <div class="rounded-[var(--radius-8)] border border-border bg-bg px-4 py-4 text-ui text-text-muted">
              {{ createFlowHint }}
            </div>

            <Button
              variant="ghost"
              size="md"
              @click="createWorkspaceFolder"
            >
              <Folder class="h-4 w-4" />
              {{ t("workspace.context.newFolder") }}
            </Button>
          </div>
        </aside>
      </div>
    </div>
  </section>
</template>
