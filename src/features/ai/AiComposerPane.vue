<script setup lang="ts">
import { computed, ref } from "vue";
import {
  FileImage,
  FileText,
  Globe,
  Link2,
  Paperclip,
  Send,
  Sparkles,
  Upload,
  X
} from "@lucide/vue";

import Button from "@/ui/components/Button.vue";
import TextAreaField from "@/ui/components/TextAreaField.vue";
import { applySlashSkillSelection } from "@/services/aiCapabilityService";
import { t } from "@/services/i18n";
import { useAiStore } from "@/stores/ai";
import { useAiComposerStore } from "@/stores/aiComposer";
import { useAiRuntimeStore } from "@/stores/aiRuntime";
import { useDocumentStore } from "@/stores/document";
import type { AiInputSourceSummary, SkillPackageDescriptor } from "@/types/workbench";

const props = withDefaults(defineProps<{
  variant: "dock" | "floating";
  promptDisabled: boolean;
  canManageInputs: boolean;
  submitDisabled: boolean;
  submitLabel: string;
  submitKind?: "send" | "sparkles";
  submitSize?: "sm" | "md";
  rows?: number;
}>(), {
  submitKind: "send",
  submitSize: "sm",
  rows: 5
});

const emit = defineEmits<{
  submit: [];
}>();

const aiStore = useAiStore();
const composerStore = useAiComposerStore();
const runtimeStore = useAiRuntimeStore();
const documentStore = useDocumentStore();

const fileInputRef = ref<HTMLInputElement | null>(null);
const showUrlInput = ref(false);
const urlDraft = ref("");

const promptModel = computed({
  get: () => composerStore.prompt,
  set: (value: string) => composerStore.setPrompt(value)
});

const currentTool = computed(() => {
  if (documentStore.snapshot.kind === "drawio-file") {
    return "drawio";
  }

  if (documentStore.snapshot.kind === "mindmap-file") {
    return "mindmap";
  }

  return "mermaid";
});

const promptPlaceholder = computed(() => {
  if (props.variant === "dock") {
    return t("ai.copilot.promptPlaceholder");
  }

  if (currentTool.value === "drawio") {
    return t("drawio.ai.prompt.placeholder");
  }

  if (currentTool.value === "mindmap") {
    return t("mindmap.ai.prompt.placeholder");
  }

  return t("ai.prompt.placeholder");
});

const auxiliaryActionsDisabled = computed(() =>
  Boolean(
    !props.canManageInputs ||
    composerStore.inputBusy ||
    (props.variant === "dock" && runtimeStore.activeRuntime.pending)
  )
);

const submitIcon = computed(() => (props.submitKind === "sparkles" ? Sparkles : Send));
const workspaceTrustStatus = computed(() => aiStore.workspaceCapabilityTrustStatus);
const showExecutionPlan = computed(() =>
  Boolean(composerStore.capabilityPlan || (
    currentTool.value === "drawio" &&
    composerStore.manualPackageIds.length
  ))
);
const executionPlanSelectionModeLabel = computed(() => {
  const mode = composerStore.capabilityPlan?.selectionMode ??
    (composerStore.manualPackageIds.length ? "manual" : "none");
  if (mode === "manual") {
    return "Manual";
  }
  if (mode === "auto") {
    return "Auto";
  }
  return "None";
});
const executionPlanReasonText = computed(() => {
  const reason = composerStore.capabilityPlan?.reason ?? [];
  return reason.map((entry) => entry.value).join(" · ");
});
const executionPlanCompiledProfile = computed(() =>
  composerStore.capabilityPlan?.compiledProtocolProfile ?? ""
);
const executionPlanPromptProfileVersion = computed(() =>
  composerStore.capabilityPlan?.compiledPromptProfileVersion ?? ""
);

function resolveExecutionPlanSkills(skillIds: string[], excludedSkillIds: string[] = []) {
  const excluded = new Set(excludedSkillIds.map((skillId) => String(skillId ?? "").trim()).filter(Boolean));
  const order = new Map(skillIds.map((skillId, index) => [skillId, index]));
  return aiStore.skillPackages
    .filter((skill) => skill.tool === currentTool.value)
    .filter((skill) => order.has(skill.id) && !excluded.has(skill.id))
    .sort((left, right) => (order.get(left.id) ?? 0) - (order.get(right.id) ?? 0));
}

const executionPlanManualSkillDescriptors = computed(() =>
  resolveExecutionPlanSkills(composerStore.manualPackageIds)
);
const executionPlanPrimarySkillDescriptors = computed(() =>
  resolveExecutionPlanSkills(
    composerStore.capabilityPlan?.selectedPrimaryPackageIds ?? [],
    composerStore.manualPackageIds
  )
);
const executionPlanAuxiliarySkillDescriptors = computed(() =>
  resolveExecutionPlanSkills(
    composerStore.capabilityPlan?.selectedAuxiliaryPackageIds ?? [],
    [
      ...composerStore.manualPackageIds,
      ...(composerStore.capabilityPlan?.selectedPrimaryPackageIds ?? [])
    ]
  )
);
const drawioAppliedLibraries = computed(() => {
  const selected = new Set(composerStore.capabilityPlan?.selectedLibraryIds ?? []);
  return aiStore.shapeLibraryPacks.filter((pack) => pack.tool === "drawio" && selected.has(pack.id));
});
const latestValidationReasonText = computed(() => {
  if (props.variant === "dock") {
    return runtimeStore.activeRuntime.validationError || runtimeStore.activeRuntime.error || "";
  }

  if (currentTool.value === "drawio") {
    return aiStore.drawioSession.error || "";
  }

  if (currentTool.value === "mindmap") {
    return aiStore.mindmapSession.error || "";
  }

  return aiStore.mermaidSession.lastValidationError || aiStore.mermaidSession.error || "";
});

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

function formatAttachedSourceCount(value: number) {
  return t(
    value === 1 ? "ai.copilot.sourceCount.one" : "ai.copilot.sourceCount.other",
    { count: value }
  );
}

function triggerFilePicker() {
  fileInputRef.value?.click();
}

async function onFilesSelected(event: Event) {
  const input = event.target as HTMLInputElement | null;
  if (!input?.files?.length) {
    return;
  }

  await composerStore.addInputFiles(input.files);
  input.value = "";
}

async function addUrl() {
  if (!urlDraft.value.trim()) {
    return;
  }

  await composerStore.addInputUrl(urlDraft.value);
  urlDraft.value = "";
  showUrlInput.value = false;
}

function applyDrawioSkill(skill: SkillPackageDescriptor) {
  if (currentTool.value !== "drawio") {
    return;
  }

  const next = applySlashSkillSelection(
    composerStore.prompt,
    skill,
    composerStore.manualPackageIds
  );
  composerStore.setPrompt(next.prompt);
  composerStore.setManualSkills(next.manualPackageIds);
}

function clearDrawioManualSkills() {
  if (currentTool.value !== "drawio") {
    return;
  }

  composerStore.clearManualSkills();
}

async function trustWorkspace() {
  await aiStore.setWorkspaceCapabilityTrust(true);
}

async function handlePromptPaste(event: ClipboardEvent) {
  if (!props.canManageInputs) {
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
  await composerStore.addInputFiles(imageFiles);
}
</script>

<template>
  <div class="space-y-2.5">
    <input
      ref="fileInputRef"
      class="hidden"
      type="file"
      multiple
      accept="image/*,.pdf,.txt,.md,.markdown,.mmd,.drawio,.mindmap,.json,.csv,.yaml,.yml,.xml"
      @change="onFilesSelected"
    >

    <div
      v-if="composerStore.inputSources.length"
      class="flex flex-wrap gap-2"
    >
      <div
        v-for="source in composerStore.inputSources"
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
          type="button"
          class="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-text-soft transition-colors hover:bg-bg-hover hover:text-text disabled:pointer-events-none disabled:text-text-disabled"
          :disabled="auxiliaryActionsDisabled"
          :aria-label="t('ai.input.remove')"
          @click="composerStore.removeInputSource(source.id)"
        >
          <X class="h-3.5 w-3.5" />
        </button>
      </div>
    </div>

    <div
      v-if="showUrlInput"
      class="flex items-center gap-2 rounded-[var(--radius-8)] border border-border bg-bg px-3 py-2"
    >
      <Link2 class="h-4 w-4 shrink-0 text-text-soft" />
      <input
        v-model="urlDraft"
        type="url"
        class="min-w-0 flex-1 bg-transparent text-ui text-text outline-none placeholder:text-text-disabled"
        :placeholder="t('ai.copilot.urlPlaceholder')"
        @keydown.enter.prevent="addUrl"
      >
      <Button
        variant="ghost"
        size="sm"
        :disabled="auxiliaryActionsDisabled || !urlDraft.trim()"
        @click="addUrl"
      >
        {{ t("ai.copilot.urlAdd") }}
      </Button>
    </div>

    <div
      v-if="workspaceTrustStatus?.trustRequired"
      class="rounded-[var(--radius-10)] border border-border bg-bg px-3 py-3"
    >
      <p class="text-ui font-medium text-text">{{ t("ai.copilot.workspaceTrust.title") }}</p>
      <p class="mt-1 text-ui text-text-soft">
        {{ workspaceTrustStatus.workspaceRoot }}
      </p>
      <p class="mt-1 text-ui text-text-muted">
        {{ t("ai.copilot.workspaceTrust.description") }}
      </p>
      <div class="mt-3">
        <Button
          variant="secondary"
          size="sm"
          :disabled="aiStore.workspaceCapabilityTrustPending"
          @click="trustWorkspace"
        >
          {{ t("ai.copilot.workspaceTrust.action") }}
        </Button>
      </div>
    </div>

    <div
      v-if="showExecutionPlan"
      class="space-y-2 rounded-[var(--radius-10)] border border-border bg-bg px-3 py-3"
    >
      <div class="flex flex-wrap items-center gap-2">
        <span class="text-ui font-medium text-text">AI plan</span>
        <span class="rounded-full border border-border bg-bg-subtle px-2 py-0.5 text-[11px] text-text-soft">
          {{ executionPlanSelectionModeLabel }}
        </span>
      </div>
      <div class="flex flex-wrap gap-2">
        <span
          v-for="skill in executionPlanManualSkillDescriptors"
          :key="`manual-${skill.id}`"
          class="rounded-full border border-[color:color-mix(in_srgb,var(--color-accent)_22%,var(--color-border))] bg-[color:color-mix(in_srgb,var(--color-accent)_8%,var(--color-bg))] px-2 py-1 text-[11px] text-text"
        >
          manual · /{{ skill.id }}
        </span>
        <span
          v-for="skill in executionPlanPrimarySkillDescriptors"
          :key="`primary-${skill.id}`"
          class="rounded-full border border-border bg-bg-subtle px-2 py-1 text-[11px] text-text"
        >
          primary · /{{ skill.id }}
        </span>
        <span
          v-for="skill in executionPlanAuxiliarySkillDescriptors"
          :key="`aux-${skill.id}`"
          class="rounded-full border border-border bg-bg-subtle px-2 py-1 text-[11px] text-text-soft"
        >
          aux · /{{ skill.id }}
        </span>
        <span
          v-for="pack in currentTool === 'drawio' ? drawioAppliedLibraries : []"
          :key="pack.id"
          class="rounded-full border border-border bg-bg-subtle px-2 py-1 text-[11px] text-text-soft"
        >
          {{ pack.id }}
        </span>
      </div>
      <p
        v-if="executionPlanReasonText"
        class="text-ui text-text-soft"
      >
        {{ executionPlanReasonText }}
      </p>
      <p
        v-if="executionPlanCompiledProfile"
        class="text-ui text-text-soft"
      >
        protocol · {{ executionPlanCompiledProfile }}
      </p>
      <p
        v-if="executionPlanPromptProfileVersion"
        class="text-ui text-text-soft"
      >
        prompt profile · {{ executionPlanPromptProfileVersion }}
      </p>
      <p
        v-if="latestValidationReasonText"
        class="text-ui text-text-soft"
      >
        validation · {{ latestValidationReasonText }}
      </p>
      <div
        v-if="currentTool === 'drawio' && composerStore.manualPackageIds.length"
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

    <div class="overflow-hidden rounded-[var(--radius-10)] border border-border bg-bg-subtle">
      <div
        v-if="composerStore.inputBusy"
        class="flex items-center gap-2 border-b border-border px-3 py-2"
      >
        <Sparkles class="h-4 w-4 text-text-soft" />
        <p class="text-ui text-text">{{ t("ai.input.processing") }}</p>
      </div>

      <div class="px-3 py-3">
        <TextAreaField
          v-model="promptModel"
          :rows="rows"
          :disabled="promptDisabled"
          :placeholder="promptPlaceholder"
          class="min-h-[120px] resize-none border-0 bg-transparent px-0 py-0 focus:border-transparent"
          @paste="handlePromptPaste"
        />
      </div>

      <div
        v-if="currentTool === 'drawio' && aiStore.drawioSlashSkillSuggestions.length"
        class="border-t border-border px-3 py-2"
      >
        <p class="mb-2 text-[11px] uppercase tracking-[0.12em] text-text-soft">
          {{ t("drawio.ai.plan.slashHint") }}
        </p>
        <div class="flex flex-wrap gap-2">
          <button
            v-for="skill in aiStore.drawioSlashSkillSuggestions"
            :key="skill.id"
            type="button"
            class="rounded-full border border-border bg-bg px-2 py-1 text-ui text-text transition-colors hover:bg-bg-hover"
            @click="applyDrawioSkill(skill)"
          >
            /{{ skill.id }}
          </button>
        </div>
      </div>

      <div
        v-if="composerStore.inputError"
        class="border-t border-[color:color-mix(in_srgb,var(--color-danger)_16%,var(--color-border))] bg-[color:color-mix(in_srgb,var(--color-danger)_6%,var(--color-bg))] px-3 py-2 text-ui text-danger"
      >
        {{ composerStore.inputError }}
      </div>

      <div class="flex flex-wrap items-center gap-2 border-t border-border px-3 py-2">
        <Button
          variant="ghost"
          size="sm"
          :disabled="auxiliaryActionsDisabled"
          @click="triggerFilePicker"
        >
          <Upload class="h-4 w-4" />
          {{ t("ai.input.upload") }}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          :disabled="auxiliaryActionsDisabled"
          @click="showUrlInput = !showUrlInput"
        >
          <Link2 class="h-4 w-4" />
          URL
        </Button>
        <span
          v-if="composerStore.inputSources.length"
          class="text-[11px] text-text-soft"
        >
          {{ formatAttachedSourceCount(composerStore.inputSources.length) }}
        </span>

        <div class="ml-auto flex items-center gap-2">
          <Button
            variant="primary"
            :size="submitSize"
            :disabled="submitDisabled"
            @click="emit('submit')"
          >
            <component :is="submitIcon" class="h-4 w-4" />
            {{ submitLabel }}
          </Button>
        </div>
      </div>
    </div>
  </div>
</template>
