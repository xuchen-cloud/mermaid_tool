<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";
import {
  Bot,
  Check,
  Copy,
  FileImage,
  FileText,
  Globe,
  ListTree,
  PanelRight,
  RefreshCw,
  Sparkles,
  X
} from "@lucide/vue";

import Button from "@/ui/components/Button.vue";
import TextAreaField from "@/ui/components/TextAreaField.vue";
import { applySlashSkillSelection as applySlashSkillSelectionToPrompt } from "@/services/aiCapabilityService";
import { t } from "@/services/i18n";
import { useAiStore } from "@/stores/ai";
import { useDocumentStore } from "@/stores/document";
import type {
  AiSkillDescriptor,
  AiInputSourceSummary,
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

const promptPlaceholder = computed(() => {
  if (activeKind.value === "mermaid-file") {
    return t("ai.prompt.placeholder");
  }

  return activeKind.value === "drawio-file"
    ? t("drawio.ai.prompt.placeholder")
    : t("mindmap.ai.prompt.placeholder");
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

const showDrawioExecutionPlan = computed(() =>
  activeKind.value === "drawio-file" && Boolean(aiStore.drawioSession.executionPlan)
);

const drawioSelectionModeLabel = computed(() => {
  const mode = aiStore.drawioSession.executionPlan?.selectionMode ?? "none";
  return t(`drawio.ai.plan.selectionMode.${mode}`);
});

const drawioPlanReasonText = computed(() => {
  const reason = aiStore.drawioSession.executionPlan?.reason ?? [];
  return reason.map((entry) => entry.value).join(" · ");
});

function resolveDrawioExecutionPlanSkills(skillIds: string[]) {
  const order = new Map(skillIds.map((skillId, index) => [skillId, index]));
  return aiStore.drawioAvailableSkills
    .filter((skill) => order.has(skill.id))
    .sort((left, right) => (order.get(left.id) ?? 0) - (order.get(right.id) ?? 0));
}

const drawioPrimarySkillDescriptors = computed(() =>
  resolveDrawioExecutionPlanSkills(aiStore.drawioSession.executionPlan?.selectedPrimarySkillIds ?? [])
);

const drawioAuxiliarySkillDescriptors = computed(() =>
  resolveDrawioExecutionPlanSkills(aiStore.drawioSession.executionPlan?.selectedAuxiliarySkillIds ?? [])
);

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

async function removeInputSource(sourceId: string) {
  await aiStore.removeActiveInputSource(sourceId);
}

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

async function handlePromptPaste(event: ClipboardEvent) {
  if (!canManageInputs.value) {
    return;
  }

  const imageFiles = Array.from(event.clipboardData?.items ?? [])
    .filter((item) => item.kind === "file" && item.type.startsWith("image/"))
    .map((item) => item.getAsFile())
    .filter((file): file is File => Boolean(file));

  if (!imageFiles.length) {
    return;
  }

  event.preventDefault();
  await aiStore.addActiveInputFiles(imageFiles);
}

function resolveSourceKindLabel(source: AiInputSourceSummary) {
  if (source.kind === "image") {
    return t("ai.input.kind.image");
  }

  if (source.kind === "pdf") {
    return t("ai.input.kind.pdf");
  }

  if (source.kind === "url") {
    return t("ai.input.kind.url");
  }

  return t("ai.input.kind.text");
}

function resolveSourceDetail(source: AiInputSourceSummary) {
  const details = [resolveSourceKindLabel(source)];

  if (typeof source.charCount === "number" && Number.isFinite(source.charCount)) {
    details.push(t("ai.input.charCount", { count: source.charCount }));
  }

  if (source.sourceUri) {
    details.push(source.sourceUri);
  } else if (source.mimeType && source.kind === "image") {
    details.push(source.mimeType);
  }

  return details.join(" • ");
}

function resolveSourceIcon(source: AiInputSourceSummary) {
  if (source.kind === "image") {
    return FileImage;
  }

  if (source.kind === "url") {
    return Globe;
  }

  return FileText;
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

function applyDrawioSkill(skill: AiSkillDescriptor) {
  if (activeKind.value !== "drawio-file" || !currentSession.value) {
    return;
  }

  const next = applySlashSkillSelectionToPrompt(
    currentSession.value.prompt,
    skill,
    currentSession.value.manualSkillIds
  );
  currentSession.value.prompt = next.prompt;
  aiStore.setDrawioManualSkills(next.manualSkillIds);
}

function clearDrawioManualSkills() {
  aiStore.clearDrawioManualSkills();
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
        <div
          v-if="showDrawioExecutionPlan"
          class="space-y-2 rounded-[var(--radius-8)] border border-border bg-bg-subtle px-3 py-3"
        >
          <div class="flex flex-wrap items-center gap-2">
            <span class="text-ui font-medium text-text">{{ t("drawio.ai.plan.title") }}</span>
            <span class="rounded-full border border-border bg-bg px-2 py-0.5 text-[11px] text-text-soft">
              {{ drawioSelectionModeLabel }}
            </span>
          </div>
          <div class="flex flex-wrap gap-2">
            <span
              v-for="skill in drawioPrimarySkillDescriptors"
              :key="skill.id"
              class="rounded-full border border-border bg-bg px-2 py-1 text-[11px] text-text"
            >
              primary · /{{ skill.id }}
            </span>
            <span
              v-for="skill in drawioAuxiliarySkillDescriptors"
              :key="skill.id"
              class="rounded-full border border-border bg-bg px-2 py-1 text-[11px] text-text-soft"
            >
              aux · /{{ skill.id }}
            </span>
            <span
              v-for="pack in aiStore.drawioAppliedLibraries"
              :key="pack.id"
              class="rounded-full border border-border bg-bg px-2 py-1 text-[11px] text-text-soft"
            >
              {{ pack.id }}
            </span>
          </div>
          <p
            v-if="drawioPlanReasonText"
            class="text-ui text-text-muted"
          >
            {{ drawioPlanReasonText }}
          </p>
          <div
            v-if="aiStore.drawioSession.manualSkillIds.length"
            class="flex flex-wrap items-center gap-2"
          >
            <Button
              variant="ghost"
              size="sm"
              @click="clearDrawioManualSkills"
            >
              {{ t("drawio.ai.plan.useAutomatic") }}
            </Button>
          </div>
        </div>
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
            class="overflow-hidden rounded-[var(--radius-8)] border bg-bg-subtle"
            :class="currentSession.inputDragActive ? 'border-text shadow-[0_0_0_1px_color-mix(in_srgb,var(--color-accent)_18%,transparent)]' : 'border-border'"
            data-ai-input-dropzone="true"
          >
            <div
              v-if="currentSession.inputSources.length"
              class="flex flex-wrap gap-2 border-b border-border px-3 py-3"
            >
              <div
                v-for="source in currentSession.inputSources"
                :key="source.id"
                class="inline-flex max-w-full items-center gap-2 rounded-full border border-border bg-bg px-2 py-1.5 text-ui text-text"
              >
                <img
                  v-if="source.previewDataUrl"
                  :src="source.previewDataUrl"
                  :alt="source.name"
                  class="h-6 w-6 rounded-full border border-border object-cover"
                >
                <component
                  :is="resolveSourceIcon(source)"
                  v-else
                  class="h-4 w-4 shrink-0 text-text-soft"
                />
                <div class="min-w-0">
                  <p class="truncate text-ui font-medium text-text">{{ source.name }}</p>
                  <p class="truncate text-[11px] text-text-soft">{{ resolveSourceDetail(source) }}</p>
                </div>
                <button
                  class="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-text-soft transition-colors hover:bg-bg-hover hover:text-text disabled:pointer-events-none disabled:text-text-disabled"
                  :disabled="currentSession.inputBusy"
                  :aria-label="t('ai.input.remove')"
                  type="button"
                  @click="removeInputSource(source.id)"
                >
                  <X class="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div
              v-if="currentSession.inputBusy"
              class="flex items-center gap-2 border-b border-border px-3 py-2"
            >
              <RefreshCw class="h-4 w-4 animate-spin text-text-soft" />
              <p class="text-ui text-text">{{ t("ai.input.processing") }}</p>
            </div>

            <div
              v-if="currentSession.inputError"
              class="space-y-1 border-b border-[color:color-mix(in_srgb,var(--color-danger)_22%,var(--color-border))] bg-[color:color-mix(in_srgb,var(--color-danger)_8%,transparent)] px-3 py-2"
            >
              <p class="text-ui font-medium text-danger">{{ t("ai.input.error.title") }}</p>
              <p class="whitespace-pre-wrap break-words text-ui text-danger">{{ currentSession.inputError }}</p>
            </div>

            <div class="relative px-3 py-3">
              <div
                v-if="dragOverlayVisible"
                class="pointer-events-none absolute inset-2 flex items-center justify-center rounded-[var(--radius-8)] border border-dashed border-text bg-[color:color-mix(in_srgb,var(--color-accent)_7%,var(--color-bg))]"
              >
                <div class="space-y-1 text-center">
                  <p class="text-ui font-medium text-text">{{ t("ai.input.dropTitle") }}</p>
                  <p class="text-ui text-text-muted">{{ t("ai.input.dropBody") }}</p>
                </div>
              </div>

              <TextAreaField
                v-model="currentSession.prompt"
                :rows="5"
                :disabled="promptDisabled"
                :placeholder="promptPlaceholder"
                class="min-h-[132px] resize-none border-0 bg-transparent px-0 py-0 focus:border-transparent"
                @paste="handlePromptPaste"
              />
            </div>

            <div
              v-if="activeKind === 'drawio-file' && aiStore.drawioSlashSkillSuggestions.length"
              class="border-t border-border px-3 py-2"
            >
              <p class="mb-2 text-[11px] uppercase tracking-[0.12em] text-text-soft">
                {{ t("drawio.ai.plan.slashHint") }}
              </p>
              <div class="flex flex-wrap gap-2">
                <button
                  v-for="skill in aiStore.drawioSlashSkillSuggestions"
                  :key="skill.id"
                  class="rounded-full border border-border bg-bg px-2 py-1 text-ui text-text transition-colors hover:bg-bg-hover"
                  type="button"
                  @click="applyDrawioSkill(skill)"
                >
                  /{{ skill.id }}
                </button>
              </div>
            </div>

            <div class="flex flex-wrap items-center gap-2 border-t border-border px-3 py-2">
              <div class="ml-auto flex flex-wrap items-center gap-2">
                <template v-if="showAdjustComposer">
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
                </template>
                <template v-else>
                  <Button
                    variant="ghost"
                    size="md"
                    @click="reject"
                  >
                    {{ t("ai.inline.reject") }}
                  </Button>
                </template>
                <Button
                  variant="primary"
                  size="md"
                  :disabled="!canGenerate"
                  @click="generate"
                >
                  <Sparkles class="h-4 w-4" />
                  {{ t("ai.generate") }}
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
