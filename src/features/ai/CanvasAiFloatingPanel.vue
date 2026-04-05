<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import { Bot, FileText, ListTree, RefreshCw, Sparkles } from "@lucide/vue";

import Button from "@/ui/components/Button.vue";
import TextAreaField from "@/ui/components/TextAreaField.vue";
import { t } from "@/services/i18n";
import { useAiStore } from "@/stores/ai";
import { useDocumentStore } from "@/stores/document";

const aiStore = useAiStore();
const documentStore = useDocumentStore();

const thinkingRef = ref<HTMLElement | null>(null);

type PanelStage =
  | "idle"
  | "thinking"
  | "rendering"
  | "confirm"
  | "failed-repairable"
  | "failed-nonrepairable";

const activeKind = computed(() =>
  documentStore.snapshot.kind === "drawio-file" || documentStore.snapshot.kind === "mindmap-file"
    ? documentStore.snapshot.kind
    : null
);

const currentSession = computed(() => {
  if (activeKind.value === "drawio-file") {
    return aiStore.drawioSession;
  }

  if (activeKind.value === "mindmap-file") {
    return aiStore.mindmapSession;
  }

  return null;
});

const title = computed(() => {
  if (activeKind.value === "drawio-file") {
    return t("drawio.ai.title");
  }

  if (activeKind.value === "mindmap-file") {
    return t("mindmap.ai.title");
  }

  return "";
});

const description = computed(() => {
  if (activeKind.value === "drawio-file") {
    return t("drawio.ai.context.general");
  }

  if (activeKind.value === "mindmap-file") {
    return t("mindmap.ai.context.general");
  }

  return "";
});

const promptPlaceholder = computed(() => {
  return activeKind.value === "drawio-file"
    ? t("drawio.ai.prompt.placeholder")
    : t("mindmap.ai.prompt.placeholder");
});

const canGenerate = computed(() =>
  Boolean(
    currentSession.value &&
      currentSession.value.prompt.trim() &&
      !currentSession.value.generating
  )
);

const showThinking = computed(() =>
  Boolean(
    currentSession.value &&
      currentSession.value.generating &&
      currentSession.value.thinkingText.trim() &&
      !currentSession.value.hasStreamedContent
  )
);

const viewStage = computed<PanelStage>(() => {
  if (!currentSession.value) {
    return "idle";
  }

  if (
    !currentSession.value.generating &&
    currentSession.value.previewApplied &&
    currentSession.value.valid
  ) {
    return "confirm";
  }

  if (showThinking.value) {
    return "thinking";
  }

  if (currentSession.value.generating) {
    return "rendering";
  }

  if (currentSession.value.error) {
    return currentSession.value.repairAvailable
      ? "failed-repairable"
      : "failed-nonrepairable";
  }

  return "idle";
});

const showRawResult = computed(() =>
  Boolean(
    currentSession.value &&
      !currentSession.value.generating &&
      currentSession.value.error &&
      currentSession.value.proposal.trim()
  )
);

const confirmMessage = computed(() => {
  return activeKind.value === "drawio-file"
    ? t("drawio.ai.confirm.message")
    : t("mindmap.ai.confirm.message");
});

const compareLabel = computed(() => {
  if (!currentSession.value || activeKind.value === null) {
    return "";
  }

  if (activeKind.value === "drawio-file") {
    return t(
      currentSession.value.compareShowingOriginal
        ? "drawio.ai.confirm.showingOriginal"
        : "drawio.ai.confirm.compare"
    );
  }

  return t(
    currentSession.value.compareShowingOriginal
      ? "mindmap.ai.confirm.showingOriginal"
      : "mindmap.ai.confirm.compare"
  );
});

const canCompare = computed(() =>
  Boolean(
    currentSession.value &&
      currentSession.value.mode === "modify" &&
      currentSession.value.previewApplied &&
      currentSession.value.valid
  )
);

const processTitle = computed(() => {
  if (!currentSession.value) {
    return "";
  }

  if (viewStage.value === "thinking") {
    return t("ai.inline.thinking");
  }

  return t(currentSession.value.statusKey);
});

const processMessage = computed(() => {
  if (!currentSession.value) {
    return "";
  }

  return currentSession.value.error || t(currentSession.value.statusMessageKey);
});

watch(
  () => [showThinking.value, currentSession.value?.thinkingText ?? ""],
  async ([nextVisible]) => {
    if (!nextVisible) {
      return;
    }

    await nextTick();
    if (thinkingRef.value) {
      thinkingRef.value.scrollTop = thinkingRef.value.scrollHeight;
    }
  }
);

async function generate() {
  if (activeKind.value === "drawio-file") {
    await aiStore.generateDrawioSession();
    return;
  }

  if (activeKind.value === "mindmap-file") {
    await aiStore.generateMindmapSession();
  }
}

async function reject() {
  if (activeKind.value === "drawio-file") {
    await aiStore.closeDrawioSession();
    return;
  }

  if (activeKind.value === "mindmap-file") {
    await aiStore.closeMindmapSession();
  }
}

async function accept() {
  if (activeKind.value === "drawio-file") {
    await aiStore.applyDrawioSession();
    return;
  }

  if (activeKind.value === "mindmap-file") {
    await aiStore.applyMindmapSession();
  }
}

async function repair() {
  if (activeKind.value === "drawio-file") {
    await aiStore.repairDrawioSession();
    return;
  }

  if (activeKind.value === "mindmap-file") {
    await aiStore.repairMindmapSession();
  }
}

async function toggleCompare() {
  if (activeKind.value === "drawio-file") {
    await aiStore.toggleDrawioComparePreview();
    return;
  }

  if (activeKind.value === "mindmap-file") {
    await aiStore.toggleMindmapComparePreview();
  }
}
</script>

<template>
  <aside
    v-if="currentSession"
    class="pointer-events-auto absolute right-4 top-4 z-20 flex max-h-[calc(100%-2rem)] w-[min(560px,calc(100%-1rem),50%)] min-w-[min(360px,calc(100%-1rem))] flex-col overflow-hidden rounded-[var(--radius-12)] border border-border bg-bg shadow-md max-md:left-4 max-md:w-auto max-md:min-w-0"
  >
    <header class="border-b border-border px-4 py-4">
      <div class="flex items-start gap-3">
        <div class="rounded-full border border-border bg-bg-subtle p-2">
          <Bot class="h-4 w-4 text-accent" />
        </div>
        <div class="min-w-0 space-y-1">
          <p class="text-title font-medium text-text">{{ title }}</p>
          <p class="text-ui text-text-muted">{{ description }}</p>
        </div>
      </div>
    </header>

    <div class="flex min-h-0 flex-1 flex-col gap-4 px-4 py-4">
      <template v-if="viewStage === 'idle' || viewStage === 'failed-nonrepairable'">
        <div
          v-if="viewStage === 'failed-nonrepairable'"
          class="space-y-2 rounded-[var(--radius-8)] border border-[color:color-mix(in_srgb,var(--color-danger)_22%,var(--color-border))] bg-[color:color-mix(in_srgb,var(--color-danger)_8%,transparent)] px-3 py-3"
        >
          <p class="text-ui font-medium text-danger">{{ t(currentSession.statusKey) }}</p>
          <p class="text-ui text-danger">{{ currentSession.error }}</p>
        </div>

        <TextAreaField
          v-model="currentSession.prompt"
          :rows="5"
          :disabled="currentSession.generating || currentSession.previewApplied"
          :placeholder="promptPlaceholder"
        />

        <div class="flex flex-wrap items-center gap-2">
          <Button
            variant="primary"
            size="md"
            :disabled="!canGenerate"
            @click="generate"
          >
            <Sparkles class="h-4 w-4" />
            {{ t("ai.generate") }}
          </Button>
          <Button
            variant="ghost"
            size="md"
            @click="reject"
          >
            {{ t("ai.inline.reject") }}
          </Button>
        </div>
      </template>

      <template v-else-if="viewStage === 'thinking'">
        <div class="space-y-3 rounded-[var(--radius-8)] border border-border bg-bg-subtle px-3 py-3">
          <div class="flex items-center gap-2">
            <RefreshCw class="h-4 w-4 animate-spin text-text-soft" />
            <p class="text-ui font-medium text-text">{{ processTitle }}</p>
          </div>
          <pre
            ref="thinkingRef"
            class="scrollbar-subtle max-h-48 overflow-auto whitespace-pre-wrap break-words font-mono text-ui text-text-muted"
          >{{ currentSession.thinkingText.trim() }}</pre>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <Button
            variant="ghost"
            size="md"
            @click="reject"
          >
            {{ t("ai.inline.reject") }}
          </Button>
        </div>
      </template>

      <template v-else-if="viewStage === 'rendering'">
        <div class="space-y-2 rounded-[var(--radius-8)] border border-border bg-bg-subtle px-3 py-3">
          <div class="flex items-center gap-2">
            <RefreshCw class="h-4 w-4 animate-spin text-text-soft" />
            <p class="text-ui font-medium text-text">{{ processTitle }}</p>
          </div>
          <p class="text-ui text-text-muted">{{ processMessage }}</p>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <Button
            variant="ghost"
            size="md"
            @click="reject"
          >
            {{ t("ai.inline.reject") }}
          </Button>
        </div>
      </template>

      <template v-else-if="viewStage === 'confirm'">
        <div class="space-y-2 rounded-[var(--radius-8)] border border-[color:color-mix(in_srgb,var(--color-success)_24%,var(--color-border))] bg-[color:color-mix(in_srgb,var(--color-success)_10%,transparent)] px-3 py-3">
          <p class="text-ui font-medium text-[var(--color-success)]">{{ t(currentSession.statusKey) }}</p>
          <p class="text-ui text-text">{{ confirmMessage }}</p>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <Button
            variant="primary"
            size="md"
            @click="accept"
          >
            {{ t("ai.inline.accept") }}
          </Button>
          <Button
            variant="ghost"
            size="md"
            @click="reject"
          >
            {{ t("ai.inline.cancel") }}
          </Button>
          <Button
            v-if="canCompare"
            :variant="currentSession.compareShowingOriginal ? 'subtle' : 'secondary'"
            size="md"
            @click="toggleCompare"
          >
            {{ compareLabel }}
          </Button>
        </div>
      </template>

      <template v-else>
        <div class="space-y-2 rounded-[var(--radius-8)] border border-[color:color-mix(in_srgb,var(--color-danger)_22%,var(--color-border))] bg-[color:color-mix(in_srgb,var(--color-danger)_8%,transparent)] px-3 py-3">
          <p class="text-ui font-medium text-danger">{{ t(currentSession.statusKey) }}</p>
          <p class="text-ui text-danger">{{ currentSession.error }}</p>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <Button
            variant="primary"
            size="md"
            @click="repair"
          >
            <RefreshCw class="h-4 w-4" />
            {{ activeKind === "drawio-file" ? t("drawio.ai.failed.repair") : t("mindmap.ai.failed.repair") }}
          </Button>
          <Button
            variant="ghost"
            size="md"
            @click="reject"
          >
            {{ t("ai.inline.reject") }}
          </Button>
        </div>
      </template>

      <div
        v-if="showRawResult"
        class="min-h-0 flex-1 overflow-hidden rounded-[var(--radius-8)] border border-border bg-bg"
      >
        <div class="flex items-center gap-2 border-b border-border px-4 py-3">
          <component
            :is="activeKind === 'drawio-file' ? FileText : ListTree"
            class="h-4 w-4 text-text-soft"
          />
          <p class="text-ui font-medium text-text">
            {{ activeKind === "drawio-file" ? t("drawio.ai.result.title") : t("mindmap.ai.result.title") }}
          </p>
          <span class="ml-auto text-ui text-text-soft">
            {{ currentSession.model || (activeKind === "drawio-file" ? t("drawio.ai.result.model") : t("mindmap.ai.result.model")) }}
          </span>
        </div>
        <pre class="scrollbar-subtle h-full overflow-auto px-4 py-4 font-mono text-ui text-text">{{ currentSession.proposal }}</pre>
      </div>
    </div>
  </aside>
</template>
