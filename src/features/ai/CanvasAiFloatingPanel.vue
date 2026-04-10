<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";
import {
  Bot,
  Check,
  Copy,
  FileText,
  ListTree,
  PanelRight,
  RefreshCw,
  X
} from "@lucide/vue";

import AiComposerPane from "@/features/ai/AiComposerPane.vue";
import Button from "@/ui/components/Button.vue";
import { t } from "@/services/i18n";
import { useAiStore } from "@/stores/ai";
import { useDocumentStore } from "@/stores/document";
import type {
  DrawioAiSession,
  MermaidInlineAiSession,
  MindmapAiSession
} from "@/types/workbench";

const aiStore = useAiStore();
const documentStore = useDocumentStore();

const thinkingRef = ref<HTMLElement | null>(null);
const panelRef = ref<HTMLElement | null>(null);
const dragDepth = ref(0);
const copiedTarget = ref<"result" | "error" | null>(null);
let copiedTargetTimer: ReturnType<typeof setTimeout> | null = null;

type PanelStage =
  | "idle"
  | "thinking"
  | "rendering"
  | "confirm"
  | "failed-repairable"
  | "failed-nonrepairable";

type ActiveSession = MermaidInlineAiSession | DrawioAiSession | MindmapAiSession;

const activeKind = computed(() =>
  documentStore.snapshot.kind === "empty" ||
  documentStore.snapshot.kind === "mermaid-file" ||
  documentStore.snapshot.kind === "drawio-file" ||
  documentStore.snapshot.kind === "mindmap-file"
    ? (documentStore.snapshot.kind === "empty" ? "mermaid-file" : documentStore.snapshot.kind)
    : null
);

const currentSession = computed<ActiveSession | null>(() => {
  if (activeKind.value === "mermaid-file") {
    return aiStore.mermaidSession;
  }

  if (activeKind.value === "drawio-file") {
    return aiStore.drawioSession;
  }

  if (activeKind.value === "mindmap-file") {
    return aiStore.mindmapSession;
  }

  return null;
});
const panelExpanded = computed(() => Boolean(currentSession.value?.open && !currentSession.value.panelCollapsed));
const blurCollapseDisabled = computed(() =>
  viewStage.value === "confirm" ||
  viewStage.value === "failed-repairable" ||
  viewStage.value === "failed-nonrepairable"
);

const isMermaidSession = computed(() => activeKind.value === "mermaid-file");
const mermaidSession = computed<MermaidInlineAiSession | null>(() =>
  activeKind.value === "mermaid-file" ? aiStore.mermaidSession : null
);

const title = computed(() => {
  if (activeKind.value === "mermaid-file") {
    return t("ai.title");
  }

  if (activeKind.value === "drawio-file") {
    return t("drawio.ai.title");
  }

  if (activeKind.value === "mindmap-file") {
    return t("mindmap.ai.title");
  }

  return "";
});

const description = computed(() => {
  if (activeKind.value === "mermaid-file") {
    return currentSession.value?.mode === "modify"
      ? t("ai.context.merge")
      : t("ai.context.new");
  }

  if (activeKind.value === "drawio-file") {
    return t("drawio.ai.context.general");
  }

  if (activeKind.value === "mindmap-file") {
    return t("mindmap.ai.context.general");
  }

  return "";
});

const canGenerate = computed(() =>
  Boolean(
    currentSession.value &&
      (
        currentSession.value.prompt.trim() ||
        currentSession.value.inputSources.length
      ) &&
      !currentSession.value.generating &&
      !currentSession.value.inputBusy
  )
);

const adjustingPending = computed(() =>
  Boolean(currentSession.value && currentSession.value.composerMode === "adjust-pending")
);

const promptDisabled = computed(() =>
  Boolean(
    currentSession.value &&
      (
        currentSession.value.generating ||
        (!isMermaidSession.value &&
          "previewApplied" in currentSession.value &&
          currentSession.value.previewApplied &&
          !adjustingPending.value)
      )
  )
);

const canManageInputs = computed(() =>
  Boolean(
    currentSession.value &&
      !currentSession.value.generating &&
      !(
        !isMermaidSession.value &&
        "previewApplied" in currentSession.value &&
        currentSession.value.previewApplied &&
        !adjustingPending.value
      )
  )
);

const dragOverlayVisible = computed(() =>
  Boolean(currentSession.value?.inputDragActive && canManageInputs.value)
);

const showThinking = computed(() =>
  Boolean(
    currentSession.value &&
      currentSession.value.generating &&
      currentSession.value.thinkingText.trim() &&
      !currentSession.value.hasStreamedContent
  )
);

const canMermaidRepair = computed(() =>
  Boolean(
    mermaidSession.value &&
      !mermaidSession.value.generating &&
      mermaidSession.value.hasProposal &&
      !mermaidSession.value.valid &&
      (mermaidSession.value.lastValidationError || mermaidSession.value.error)
  )
);

const isInlineInputError = computed(() =>
  Boolean(
    viewStage.value === "failed-nonrepairable" &&
      currentSession.value &&
      currentSession.value.requestToken === 0
  )
);

const showAdjustComposer = computed(() =>
  Boolean(viewStage.value === "confirm" && currentSession.value?.composerMode === "adjust-pending")
);

const viewStage = computed<PanelStage>(() => {
  if (!currentSession.value) {
    return "idle";
  }

  if (activeKind.value === "mermaid-file") {
    if (
      mermaidSession.value &&
      !mermaidSession.value.generating &&
      mermaidSession.value.valid &&
      mermaidSession.value.hasProposal
    ) {
      return "confirm";
    }

    if (showThinking.value) {
      return "thinking";
    }

    if (currentSession.value.generating) {
      return "rendering";
    }

    if (canMermaidRepair.value) {
      return "failed-repairable";
    }

    if (currentSession.value.error) {
      return "failed-nonrepairable";
    }

    return "idle";
  }

  if (
    !currentSession.value.generating &&
    "previewApplied" in currentSession.value &&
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
    return ("repairAvailable" in currentSession.value && currentSession.value.repairAvailable)
      ? "failed-repairable"
      : "failed-nonrepairable";
  }

  return "idle";
});

const showRawResult = computed(() =>
  Boolean(
    activeKind.value !== "mermaid-file" &&
    currentSession.value &&
      "proposal" in currentSession.value &&
      !currentSession.value.generating &&
      currentSession.value.error &&
      currentSession.value.proposal.trim()
  )
);

const confirmMessage = computed(() => {
  if (activeKind.value === "mermaid-file") {
    return t("ai.confirm.message");
  }

  return activeKind.value === "drawio-file"
    ? t("drawio.ai.confirm.message")
    : t("mindmap.ai.confirm.message");
});

const compareLabel = computed(() => {
  if (!currentSession.value || activeKind.value === null) {
    return "";
  }

  if (activeKind.value === "mermaid-file") {
    return t(
      currentSession.value.compareShowingOriginal
        ? "ai.confirm.showingOriginal"
        : "ai.confirm.compare"
    );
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
  activeKind.value === "mermaid-file"
    ? aiStore.shouldShowMermaidComparePreview
    : Boolean(
        currentSession.value &&
          currentSession.value.mode === "modify" &&
          "previewApplied" in currentSession.value &&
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

const rawResultTitle = computed(() => {
  return activeKind.value === "drawio-file"
    ? t("drawio.ai.result.title")
    : t("mindmap.ai.result.title");
});

const rawResultModel = computed(() => {
  if (!currentSession.value || activeKind.value === "mermaid-file") {
    return "";
  }

  return currentSession.value.model || (activeKind.value === "drawio-file"
    ? t("drawio.ai.result.model")
    : t("mindmap.ai.result.model"));
});

const rawResultText = computed(() => {
  if (!currentSession.value || activeKind.value === "mermaid-file" || !("proposal" in currentSession.value)) {
    return "";
  }

  return currentSession.value.proposal;
});

const errorDetailsText = computed(() => {
  if (!currentSession.value || !currentSession.value.error.trim()) {
    return "";
  }

  return [t(currentSession.value.statusKey), currentSession.value.error.trim()].join("\n\n");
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

async function collapsePanel() {
  await aiStore.collapseActiveContextualAiPanel();
}

async function openDock() {
  await aiStore.switchAiShellForCurrentFile("copilot");
}

function handleDocumentPointerDown(event: PointerEvent) {
  if (!panelExpanded.value || !panelRef.value) {
    return;
  }

  const target = event.target;
  if (target instanceof Node && panelRef.value.contains(target)) {
    return;
  }

  if (blurCollapseDisabled.value) {
    return;
  }

  void collapsePanel();
}

watch(
  panelExpanded,
  (nextExpanded) => {
    if (nextExpanded) {
      document.addEventListener("pointerdown", handleDocumentPointerDown, true);
      return;
    }

    document.removeEventListener("pointerdown", handleDocumentPointerDown, true);
  },
  {
    immediate: true
  }
);

onBeforeUnmount(() => {
  document.removeEventListener("pointerdown", handleDocumentPointerDown, true);
  if (copiedTargetTimer) {
    clearTimeout(copiedTargetTimer);
  }
});

watch(
  () => currentSession.value?.open,
  (nextOpen) => {
    if (!nextOpen) {
      dragDepth.value = 0;
    }
  }
);

function hasDragPayload(event: DragEvent) {
  return Array.from(event.dataTransfer?.types ?? []).length > 0;
}

function hasFileTransfer(event: DragEvent) {
  return Array.from(event.dataTransfer?.types ?? []).includes("Files");
}

function resetDragState() {
  dragDepth.value = 0;
  aiStore.setActiveInputDragActive(false);
}

function handleDragEnter(event: DragEvent) {
  if (!hasDragPayload(event)) {
    return;
  }

  event.preventDefault();
  if (!canManageInputs.value || !hasFileTransfer(event)) {
    return;
  }

  dragDepth.value += 1;
  aiStore.setActiveInputDragActive(true);
}

function handleDragOver(event: DragEvent) {
  if (!hasDragPayload(event)) {
    return;
  }

  event.preventDefault();
  if (canManageInputs.value && hasFileTransfer(event)) {
    aiStore.setActiveInputDragActive(true);
  }
}

function handleDragLeave(event: DragEvent) {
  if (!hasDragPayload(event)) {
    return;
  }

  event.preventDefault();
  if (!hasFileTransfer(event)) {
    return;
  }

  dragDepth.value = Math.max(0, dragDepth.value - 1);
  if (dragDepth.value === 0) {
    aiStore.setActiveInputDragActive(false);
  }
}

async function handleDrop(event: DragEvent) {
  if (!hasDragPayload(event)) {
    return;
  }

  event.preventDefault();
  const isFileDrop = hasFileTransfer(event);
  resetDragState();

  if (!canManageInputs.value) {
    return;
  }

  const files = Array.from(event.dataTransfer?.files ?? []);
  if (!isFileDrop || !files.length) {
    aiStore.setActiveInputError(t("ai.input.error.dropFilesOnly"));
    return;
  }

  await aiStore.addActiveInputFiles(files);
}

async function generate() {
  if (activeKind.value === "mermaid-file") {
    await aiStore.generateMermaidInline();
    return;
  }

  if (activeKind.value === "drawio-file") {
    await aiStore.generateDrawioSession();
    return;
  }

  if (activeKind.value === "mindmap-file") {
    await aiStore.generateMindmapSession();
  }
}

async function reject() {
  if (activeKind.value === "mermaid-file") {
    await aiStore.closeMermaidInline();
    return;
  }

  if (activeKind.value === "drawio-file") {
    await aiStore.closeDrawioSession();
    return;
  }

  if (activeKind.value === "mindmap-file") {
    await aiStore.closeMindmapSession();
  }
}

async function accept() {
  if (activeKind.value === "mermaid-file") {
    await aiStore.acceptMermaidInline();
    return;
  }

  if (activeKind.value === "drawio-file") {
    await aiStore.applyDrawioSession();
    return;
  }

  if (activeKind.value === "mindmap-file") {
    await aiStore.applyMindmapSession();
  }
}

async function repair() {
  if (activeKind.value === "mermaid-file") {
    await aiStore.repairMermaidInline();
    return;
  }

  if (activeKind.value === "drawio-file") {
    await aiStore.repairDrawioSession();
    return;
  }

  if (activeKind.value === "mindmap-file") {
    await aiStore.repairMindmapSession();
  }
}

function adjust() {
  if (activeKind.value === "mermaid-file") {
    aiStore.reopenMermaidInlinePrompt();
    return;
  }

  if (activeKind.value === "drawio-file") {
    aiStore.reopenDrawioSessionPrompt();
    return;
  }

  if (activeKind.value === "mindmap-file") {
    aiStore.reopenMindmapSessionPrompt();
  }
}

async function toggleCompare() {
  if (activeKind.value === "mermaid-file") {
    await aiStore.toggleMermaidComparePreview();
    return;
  }

  if (activeKind.value === "drawio-file") {
    await aiStore.toggleDrawioComparePreview();
    return;
  }

  if (activeKind.value === "mindmap-file") {
    await aiStore.toggleMindmapComparePreview();
  }
}

function resetCopiedTargetLater() {
  if (copiedTargetTimer) {
    clearTimeout(copiedTargetTimer);
  }

  copiedTargetTimer = setTimeout(() => {
    copiedTarget.value = null;
    copiedTargetTimer = null;
  }, 1600);
}

async function copyTextToClipboard(text: string) {
  const nextText = String(text ?? "");
  if (!nextText.trim()) {
    return;
  }

  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(nextText);
    return;
  }

  const textarea = document.createElement("textarea");
  textarea.value = nextText;
  textarea.setAttribute("readonly", "true");
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  textarea.style.pointerEvents = "none";
  document.body.appendChild(textarea);
  textarea.select();
  textarea.setSelectionRange(0, textarea.value.length);

  try {
    document.execCommand("copy");
  } finally {
    textarea.remove();
  }
}

async function copyRawResult() {
  if (!rawResultText.value.trim()) {
    return;
  }

  await copyTextToClipboard(rawResultText.value);
  copiedTarget.value = "result";
  resetCopiedTargetLater();
}

async function copyErrorDetails() {
  if (!errorDetailsText.value.trim()) {
    return;
  }

  await copyTextToClipboard(errorDetailsText.value);
  copiedTarget.value = "error";
  resetCopiedTargetLater();
}
</script>

<template>
  <Transition
    name="ai-floating-panel"
    appear
  >
    <aside
      v-if="currentSession && panelExpanded"
      ref="panelRef"
      class="pointer-events-auto absolute right-4 top-4 z-20 flex max-h-[calc(100%-2rem)] w-[min(560px,calc(100%-1rem),50%)] min-w-[min(360px,calc(100%-1rem))] flex-col overflow-hidden rounded-[var(--radius-12)] border bg-bg shadow-md transition-colors max-md:left-4 max-md:w-auto max-md:min-w-0"
      :class="currentSession.inputDragActive ? 'border-text bg-[color:color-mix(in_srgb,var(--color-accent)_6%,var(--color-bg))]' : 'border-border'"
      data-ai-contextual-panel="true"
      @dragenter="handleDragEnter"
      @dragover="handleDragOver"
      @dragleave="handleDragLeave"
      @drop="handleDrop"
    >
      <header class="border-b border-border px-4 py-4">
        <div class="flex items-start justify-between gap-3">
          <div class="flex items-start gap-3">
            <div class="rounded-full border border-border bg-bg-subtle p-2">
              <Bot class="h-4 w-4 text-accent" />
            </div>
            <div class="min-w-0 space-y-1">
              <p class="text-title font-medium text-text">{{ title }}</p>
              <p class="text-ui text-text-muted">{{ description }}</p>
            </div>
          </div>

          <Button
            variant="ghost"
            size="sm"
            @click="openDock"
          >
            <PanelRight class="h-4 w-4" />
            {{ t("ai.copilot.openDock") }}
          </Button>
        </div>
      </header>

      <div class="flex min-h-0 flex-1 flex-col gap-4 px-4 py-4">
        <template v-if="viewStage === 'idle' || isInlineInputError || showAdjustComposer">
          <div
            v-if="showAdjustComposer"
            class="space-y-2 rounded-[var(--radius-8)] border border-[color:color-mix(in_srgb,var(--color-success)_24%,var(--color-border))] bg-[color:color-mix(in_srgb,var(--color-success)_10%,transparent)] px-3 py-3"
          >
            <p class="text-ui font-medium text-[var(--color-success)]">{{ t(currentSession.statusKey) }}</p>
            <p class="text-ui text-text">{{ confirmMessage }}</p>
          </div>

          <div
            v-if="showAdjustComposer && currentSession.adjustmentError"
            class="space-y-2 rounded-[var(--radius-8)] border border-[color:color-mix(in_srgb,var(--color-danger)_22%,var(--color-border))] bg-[color:color-mix(in_srgb,var(--color-danger)_8%,transparent)] px-3 py-3"
          >
            <p class="text-ui font-medium text-danger">{{ t("ai.inline.adjust") }}</p>
            <p class="text-ui text-danger">{{ currentSession.adjustmentError }}</p>
          </div>

          <div
            v-if="isInlineInputError"
            class="space-y-2 rounded-[var(--radius-8)] border border-[color:color-mix(in_srgb,var(--color-danger)_22%,var(--color-border))] bg-[color:color-mix(in_srgb,var(--color-danger)_8%,transparent)] px-3 py-3"
          >
            <p class="text-ui font-medium text-danger">{{ t(currentSession.statusKey) }}</p>
            <p class="text-ui text-danger">{{ currentSession.error }}</p>
          </div>

          <div
            class="relative"
            data-ai-input-dropzone="true"
          >
            <div
              v-if="dragOverlayVisible"
              class="pointer-events-none absolute inset-2 z-10 flex items-center justify-center rounded-[var(--radius-8)] border border-dashed border-text bg-[color:color-mix(in_srgb,var(--color-accent)_7%,var(--color-bg))]"
            >
              <div
                class="space-y-1 text-center"
              >
                <p class="text-ui font-medium text-text">{{ t("ai.input.dropTitle") }}</p>
                <p class="text-ui text-text-muted">{{ t("ai.input.dropBody") }}</p>
              </div>
            </div>

            <div
              v-if="showAdjustComposer"
              class="mb-3 flex flex-wrap items-center justify-end gap-2"
            >
              <Button
                variant="secondary"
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
                :variant="currentSession.compareShowingOriginal ? 'subtle' : 'ghost'"
                size="md"
                @click="toggleCompare"
              >
                {{ compareLabel }}
              </Button>
            </div>

            <AiComposerPane
              variant="floating"
              :prompt-disabled="promptDisabled"
              :can-manage-inputs="canManageInputs"
              :submit-disabled="!canGenerate"
              :submit-label="t('ai.generate')"
              submit-kind="sparkles"
              submit-size="md"
              :rows="5"
              @submit="generate"
            />

            <div
              v-if="!showAdjustComposer"
              class="mt-3 flex flex-wrap items-center gap-2"
            >
              <div class="ml-auto flex flex-wrap items-center gap-2">
                <Button
                  variant="ghost"
                  size="md"
                  @click="reject"
                >
                  {{ t("ai.inline.reject") }}
                </Button>
              </div>
            </div>
          </div>
        </template>

        <template v-else-if="viewStage === 'failed-nonrepairable'">
          <div class="space-y-2 rounded-[var(--radius-8)] border border-[color:color-mix(in_srgb,var(--color-danger)_22%,var(--color-border))] bg-[color:color-mix(in_srgb,var(--color-danger)_8%,transparent)] px-3 py-3">
            <div class="flex items-start gap-3">
              <div class="min-w-0 flex-1 space-y-2">
                <p class="text-ui font-medium text-danger">{{ t(currentSession.statusKey) }}</p>
                <pre class="scrollbar-subtle max-h-32 overflow-auto whitespace-pre-wrap break-words font-mono text-ui text-danger">{{ currentSession.error }}</pre>
              </div>
              <Button
                data-testid="ai-copy-error"
                variant="ghost"
                size="sm"
                :disabled="!errorDetailsText"
                @click="copyErrorDetails"
              >
                <component :is="copiedTarget === 'error' ? Check : Copy" class="h-4 w-4" />
                {{ copiedTarget === "error" ? t("ai.copied") : t("ai.copyError") }}
              </Button>
            </div>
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
              @click="adjust"
            >
              {{ t("ai.inline.adjust") }}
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
            <div class="flex items-start gap-3">
              <div class="min-w-0 flex-1 space-y-2">
                <p class="text-ui font-medium text-danger">{{ t(currentSession.statusKey) }}</p>
                <pre class="scrollbar-subtle max-h-32 overflow-auto whitespace-pre-wrap break-words font-mono text-ui text-danger">{{ currentSession.error }}</pre>
              </div>
              <Button
                data-testid="ai-copy-error"
                variant="ghost"
                size="sm"
                :disabled="!errorDetailsText"
                @click="copyErrorDetails"
              >
                <component :is="copiedTarget === 'error' ? Check : Copy" class="h-4 w-4" />
                {{ copiedTarget === "error" ? t("ai.copied") : t("ai.copyError") }}
              </Button>
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <Button
              variant="primary"
              size="md"
              @click="repair"
            >
              <RefreshCw class="h-4 w-4" />
              {{
                activeKind === "drawio-file"
                  ? t("drawio.ai.failed.repair")
                  : activeKind === "mindmap-file"
                    ? t("mindmap.ai.failed.repair")
                    : t("ai.inline.repair")
              }}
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
          data-testid="ai-raw-result"
          class="flex min-h-0 flex-1 flex-col overflow-hidden rounded-[var(--radius-8)] border border-border bg-bg"
        >
          <div class="flex items-center gap-2 border-b border-border px-4 py-3">
            <component
              :is="activeKind === 'drawio-file' ? FileText : ListTree"
              class="h-4 w-4 text-text-soft"
            />
            <p class="text-ui font-medium text-text">{{ rawResultTitle }}</p>
            <span class="ml-auto text-ui text-text-soft">
              {{ rawResultModel }}
            </span>
            <Button
              data-testid="ai-copy-result"
              variant="ghost"
              size="sm"
              :disabled="!rawResultText"
              @click="copyRawResult"
            >
              <component :is="copiedTarget === 'result' ? Check : Copy" class="h-4 w-4" />
              {{ copiedTarget === "result" ? t("ai.copied") : t("ai.copyResult") }}
            </Button>
          </div>
          <pre class="scrollbar-subtle min-h-0 flex-1 overflow-auto px-4 py-4 font-mono text-ui text-text">{{ rawResultText }}</pre>
        </div>
      </div>
    </aside>
  </Transition>
</template>
