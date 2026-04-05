<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { RouterView, useRoute, useRouter } from "vue-router";
import { TooltipProvider } from "reka-ui";
import { getCurrentWindow } from "@tauri-apps/api/window";

import { useAiStore } from "@/stores/ai";
import { useAppStore } from "@/stores/app";
import { useDocumentStore } from "@/stores/document";
import ExternalOpenDialog from "@/features/workbench/ExternalOpenDialog.vue";
import { isTauriEnvironment } from "@/services/desktopApi";
import { useUiStore } from "@/stores/ui";
import { useWorkspaceStore } from "@/stores/workspace";
import { useWindowSessionStore } from "@/stores/windowSession";
import type { WorkspaceFileOpenRequest } from "@/types/workbench";
import { t } from "@/services/i18n";

const router = useRouter();
const route = useRoute();

const appStore = useAppStore();
const aiStore = useAiStore();
const uiStore = useUiStore();
const workspaceStore = useWorkspaceStore();
const documentStore = useDocumentStore();
const windowSessionStore = useWindowSessionStore();
const unlistenWorkspaceFileOpenRequest = ref<(() => void) | null>(null);

const shouldShowLoading = computed(() => appStore.booting);

async function openRequestedWorkspaceFile(payload: WorkspaceFileOpenRequest | null | undefined) {
  const filePath = String(payload?.filePath ?? "").trim();
  if (!filePath) {
    return;
  }

  if (route.path !== "/app") {
    await router.replace("/app");
  }

  uiStore.setWorkbenchMainMode("default");
  if (workspaceStore.hasWorkspace) {
    await workspaceStore.selectPath(filePath);
    return;
  }

  if (documentStore.snapshot.path !== filePath) {
    await documentStore.openDocument(filePath);
  }
}

onMounted(async () => {
  try {
    appStore.beginBoot();
    await aiStore.loadSettings();

    if (isTauriEnvironment()) {
      await windowSessionStore.ensureCurrentWindowLabel();
      unlistenWorkspaceFileOpenRequest.value = await getCurrentWindow().listen<WorkspaceFileOpenRequest>(
        "workspace-file-open-request",
        async (event) => {
          await openRequestedWorkspaceFile(event.payload);
        }
      );
    }

    const pendingExternalOpen = await windowSessionStore.consumePendingExternalOpen();
    if (pendingExternalOpen) {
      workspaceStore.clearWorkspaceSession();
      documentStore.resetEmptyDocument();
      uiStore.setWorkbenchMainMode("default");
      if (route.path !== "/app") {
        await router.replace("/app");
      }
      return;
    }

    const restored = await workspaceStore.restoreWorkspace();
    if (restored) {
      if (route.path !== "/app") {
        await router.replace("/app");
      }
    } else {
      documentStore.resetEmptyDocument();
      if (route.path !== "/welcome") {
        await router.replace("/welcome");
      }
    }
  } catch (error) {
    appStore.setStatus({
      tone: "error",
      label: "Boot Error",
      message: error instanceof Error ? error.message : String(error)
    });
  } finally {
    appStore.finishBoot();
  }
});

onBeforeUnmount(() => {
  unlistenWorkspaceFileOpenRequest.value?.();
  unlistenWorkspaceFileOpenRequest.value = null;
  void windowSessionStore.unregisterWindowContext();
});

watch(
  () => [
    windowSessionStore.mode,
    workspaceStore.state.rootPath,
    workspaceStore.state.openTabs.join("|"),
    documentStore.snapshot.path
  ],
  () => {
    void windowSessionStore.syncWindowWorkspaceContext();
    void windowSessionStore.syncWindowTitle();
  },
  {
    immediate: true
  }
);
</script>

<template>
  <TooltipProvider :delay-duration="120">
    <div class="min-h-dvh bg-bg-subtle text-text antialiased">
      <div
        v-if="shouldShowLoading"
        class="flex min-h-dvh items-center justify-center px-6"
      >
        <div
          class="flex w-full max-w-[420px] flex-col gap-5 rounded-[var(--radius-12)] border border-border bg-bg px-6 py-7 shadow-sm"
        >
          <div class="space-y-2">
            <p class="text-caption uppercase tracking-[0.14em] text-text-soft">
              {{ t("app.title") }}
            </p>
            <h1 class="text-title text-text">{{ t("app.boot.title") }}</h1>
            <p class="text-body text-text-muted">
              {{ t("app.boot.description") }}
            </p>
          </div>
          <div class="h-1.5 overflow-hidden rounded-full bg-bg-muted">
            <div class="loading-stripe h-full w-1/3 rounded-full bg-accent" />
          </div>
        </div>
      </div>
      <RouterView v-else />
      <ExternalOpenDialog />
    </div>
  </TooltipProvider>
</template>
