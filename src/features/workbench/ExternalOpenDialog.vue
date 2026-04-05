<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { ArrowRightCircle, CopyPlus, FolderTree, History, Sparkles } from "@lucide/vue";

import AppDialog from "@/ui/components/AppDialog.vue";
import Button from "@/ui/components/Button.vue";
import { getDesktopApi } from "@/services/desktopApi";
import { t } from "@/services/i18n";
import { useAppStore } from "@/stores/app";
import { useWindowSessionStore } from "@/stores/windowSession";
import { useWorkspaceStore } from "@/stores/workspace";

const appStore = useAppStore();
const workspaceStore = useWorkspaceStore();
const windowSessionStore = useWindowSessionStore();
const selectedWorkspaceRoot = ref("");

const pendingFileName = computed(() =>
  windowSessionStore.pendingExternalOpen?.sourcePath.split(/[/\\]/).pop() || ""
);
const workspaceChoices = computed(() => {
  const currentRoot = workspaceStore.state.rootPath;
  const currentLabel = workspaceStore.state.rootNode?.name || "";
  const fromCurrent = currentRoot
    ? [{
        rootPath: currentRoot,
        label: currentLabel || currentRoot,
        lastOpenedAt: Date.now()
      }]
    : [];

  const seen = new Set<string>();
  return [...fromCurrent, ...windowSessionStore.recentWorkspaces].filter((entry) => {
    if (!entry.rootPath || seen.has(entry.rootPath)) {
      return false;
    }

    seen.add(entry.rootPath);
    return true;
  });
});

watch(
  workspaceChoices,
  (entries) => {
    if (!selectedWorkspaceRoot.value || !entries.some((entry) => entry.rootPath === selectedWorkspaceRoot.value)) {
      selectedWorkspaceRoot.value = entries[0]?.rootPath ?? "";
    }
  },
  {
    immediate: true
  }
);

async function openTemporarily() {
  try {
    await windowSessionStore.openPendingFileTemporarily();
  } catch (error) {
    appStore.setStatus({
      tone: "error",
      label: t("status.fileErrorBadge"),
      message: error instanceof Error ? error.message : String(error)
    });
  }
}

async function openAsWorkspace() {
  try {
    await windowSessionStore.openPendingFileAsWorkspace();
  } catch (error) {
    appStore.setStatus({
      tone: "error",
      label: t("status.workspaceErrorBadge"),
      message: error instanceof Error ? error.message : String(error)
    });
  }
}

async function copyIntoSelectedWorkspace() {
  if (!selectedWorkspaceRoot.value) {
    await chooseOtherWorkspace();
    return;
  }

  try {
    await windowSessionStore.copyPendingFileIntoWorkspace(selectedWorkspaceRoot.value);
  } catch (error) {
    windowSessionStore.forgetWorkspace(selectedWorkspaceRoot.value);
    appStore.setStatus({
      tone: "error",
      label: t("status.workspaceErrorBadge"),
      message: error instanceof Error ? error.message : String(error)
    });
  }
}

async function chooseOtherWorkspace() {
  try {
    const api = getDesktopApi(["chooseWorkspaceDirectory"]);
    const result = await api.chooseWorkspaceDirectory({
      sortMode: workspaceStore.state.sortMode
    });

    if (!result.rootPath || result.canceled) {
      return;
    }

    selectedWorkspaceRoot.value = result.rootPath;
    windowSessionStore.rememberWorkspace(result.rootPath, result.root?.name || undefined);
    await windowSessionStore.copyPendingFileIntoWorkspace(result.rootPath);
  } catch (error) {
    appStore.setStatus({
      tone: "error",
      label: t("status.workspaceErrorBadge"),
      message: error instanceof Error ? error.message : String(error)
    });
  }
}
</script>

<template>
  <AppDialog
    v-model="windowSessionStore.externalOpenDialogOpen"
    :kicker="t('externalOpen.kicker')"
    :title="t('externalOpen.title', { name: pendingFileName })"
    :description="t('externalOpen.description')"
    width-class="w-[min(920px,calc(100vw-2rem))]"
    content-class="max-h-[min(760px,calc(100vh-2rem))]"
  >
    <div class="grid gap-6 px-5 py-5 lg:grid-cols-3">
      <section class="rounded-[var(--radius-12)] border border-border bg-bg px-4 py-4">
        <div class="mb-4 inline-flex h-10 w-10 items-center justify-center rounded-[var(--radius-8)] bg-bg-muted text-text">
          <Sparkles class="h-5 w-5" />
        </div>
        <h3 class="text-body font-medium text-text">
          {{ t("externalOpen.temporary.title") }}
        </h3>
        <p class="mt-2 text-ui text-text-muted">
          {{ t("externalOpen.temporary.body") }}
        </p>
        <Button
          variant="secondary"
          size="md"
          class="mt-5 w-full justify-center"
          @click="openTemporarily"
        >
          <ArrowRightCircle class="h-4 w-4" />
          {{ t("externalOpen.temporary.action") }}
        </Button>
      </section>

      <section class="rounded-[var(--radius-12)] border border-border bg-bg px-4 py-4">
        <div class="mb-4 inline-flex h-10 w-10 items-center justify-center rounded-[var(--radius-8)] bg-bg-muted text-text">
          <CopyPlus class="h-5 w-5" />
        </div>
        <h3 class="text-body font-medium text-text">
          {{ t("externalOpen.copy.title") }}
        </h3>
        <p class="mt-2 text-ui text-text-muted">
          {{ t("externalOpen.copy.body") }}
        </p>

        <div class="mt-4 space-y-2">
          <p class="text-caption uppercase tracking-[0.14em] text-text-soft">
            {{ t("externalOpen.copy.recentTitle") }}
          </p>
          <button
            v-for="entry in workspaceChoices"
            :key="entry.rootPath"
            type="button"
            class="flex w-full items-center gap-3 rounded-[var(--radius-8)] border px-3 py-2 text-left transition-colors duration-150 ease-[var(--ease-soft)]"
            :class="selectedWorkspaceRoot === entry.rootPath ? 'border-border-strong bg-bg-subtle text-text' : 'border-border bg-bg text-text-muted hover:bg-bg-hover'"
            @click="selectedWorkspaceRoot = entry.rootPath"
          >
            <History class="h-4 w-4 shrink-0" />
            <span class="min-w-0 flex-1 truncate">{{ entry.label }}</span>
          </button>
          <p
            v-if="!workspaceChoices.length"
            class="rounded-[var(--radius-8)] border border-dashed border-border px-3 py-3 text-ui text-text-muted"
          >
            {{ t("externalOpen.copy.empty") }}
          </p>
        </div>

        <div class="mt-5 flex gap-2">
          <Button
            variant="secondary"
            size="md"
            class="flex-1 justify-center"
            @click="copyIntoSelectedWorkspace"
          >
            <CopyPlus class="h-4 w-4" />
            {{ t("externalOpen.copy.action") }}
          </Button>
          <Button
            variant="ghost"
            size="md"
            class="justify-center"
            @click="chooseOtherWorkspace"
          >
            {{ t("externalOpen.copy.chooseOther") }}
          </Button>
        </div>
      </section>

      <section class="rounded-[var(--radius-12)] border border-border bg-bg px-4 py-4">
        <div class="mb-4 inline-flex h-10 w-10 items-center justify-center rounded-[var(--radius-8)] bg-bg-muted text-text">
          <FolderTree class="h-5 w-5" />
        </div>
        <h3 class="text-body font-medium text-text">
          {{ t("externalOpen.workspace.title") }}
        </h3>
        <p class="mt-2 text-ui text-text-muted">
          {{ t("externalOpen.workspace.body") }}
        </p>
        <Button
          variant="primary"
          size="md"
          class="mt-5 w-full justify-center"
          @click="openAsWorkspace"
        >
          <FolderTree class="h-4 w-4" />
          {{ t("externalOpen.workspace.action") }}
        </Button>
      </section>
    </div>
  </AppDialog>
</template>
