<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from "vue";
import {
  ArrowDown,
  Bot,
  Copy,
  Link2,
  PanelRight,
  Paperclip,
  RotateCcw,
  Send,
  Undo2,
  Upload,
  X
} from "@lucide/vue";

import Button from "@/ui/components/Button.vue";
import { useAiStore } from "@/stores/ai";
import { useAiComposerStore } from "@/stores/aiComposer";
import { useAiConversationStore } from "@/stores/aiConversation";
import { useAiRuntimeStore } from "@/stores/aiRuntime";
import { useDocumentStore } from "@/stores/document";
import { useUiStore } from "@/stores/ui";
import type {
  AiArtifactVersion,
  AiConversationMessage,
  AiCopilotPanelView,
  AiInputSourceSummary,
  AiShellMode
} from "@/types/workbench";

const props = defineProps<{
  mode: "floating" | "dock";
}>();

const aiStore = useAiStore();
const composerStore = useAiComposerStore();
const conversationStore = useAiConversationStore();
const runtimeStore = useAiRuntimeStore();
const documentStore = useDocumentStore();
const uiStore = useUiStore();

const fileInputRef = ref<HTMLInputElement | null>(null);
const timelineRef = ref<HTMLElement | null>(null);
const liveBubbleContentRef = ref<HTMLElement | null>(null);
const urlDraft = ref("");
const showUrlInput = ref(false);
const copiedTarget = ref("");
const hasUnseenLatest = ref(false);
const liveBubbleStickToBottom = ref(true);

const shellMode = computed<AiShellMode>(() => (props.mode === "dock" ? "copilot" : "floating"));
const scopeKey = computed(() =>
  conversationStore.activeScopeKey ||
  `${conversationStore.activeTool ?? "mermaid"}:${documentStore.snapshot.path || "__temporary__"}`
);
const panelView = computed<AiCopilotPanelView>({
  get() {
    return props.mode === "dock"
      ? uiStore.getAiCopilotPanelView(scopeKey.value)
      : "dialogue";
  },
  set(nextValue) {
    if (props.mode !== "dock") {
      return;
    }
    uiStore.setAiCopilotPanelView(scopeKey.value, nextValue);
  }
});
const activeConversation = computed(() => conversationStore.activeConversation);
const activeMessages = computed(() => conversationStore.activeMessages);
const activeVersions = computed(() => conversationStore.activeVersions);
const visibleMessages = computed(() =>
  activeMessages.value.filter((message) => message.role !== "system" || message.text.trim() !== "closed_without_apply")
);
const titleText = computed(() =>
  documentStore.snapshot.name || activeConversation.value?.conversation.title || "AI Copilot"
);
const subtitleText = computed(() => {
  if (documentStore.snapshot.kind === "drawio-file") {
    return "Shared draw.io conversation for the current file";
  }
  if (documentStore.snapshot.kind === "mindmap-file") {
    return "Shared mindmap conversation for the current file";
  }
  return "Shared Mermaid conversation for the current file";
});
const canRun = computed(() =>
  aiStore.isConfigured &&
  Boolean(conversationStore.activeConversationId) &&
  Boolean(composerStore.prompt.trim() || composerStore.inputSources.length) &&
  !runtimeStore.activeRuntime.pending
);
const canRepair = computed(() =>
  !runtimeStore.activeRuntime.pending &&
  Boolean(runtimeStore.activeRuntime.artifact || runtimeStore.activeRuntime.content || runtimeStore.activeRuntime.error)
);
const liveRunVisible = computed(() => {
  const status = runtimeStore.activeRuntime.status;
  return runtimeStore.activeRuntime.pending ||
    runtimeStore.activeRuntime.finalizing ||
    status === "failed" ||
    status === "cancelled";
});
const liveRunText = computed(() =>
  runtimeStore.activeRuntime.content || runtimeStore.activeRuntime.artifact || ""
);
const liveRunError = computed(() =>
  runtimeStore.activeRuntime.validationError || runtimeStore.activeRuntime.error || ""
);
const previewNotice = computed(() => {
  if (documentStore.snapshot.kind === "drawio-file" && aiStore.drawioSession.open && aiStore.drawioSession.previewApplied) {
    return "Current canvas preview is still held by Floating mode. Switch back to Floating to apply or reject it.";
  }

  if (documentStore.snapshot.kind === "mindmap-file" && aiStore.mindmapSession.open && aiStore.mindmapSession.previewApplied) {
    return "Current canvas preview is still held by Floating mode. Switch back to Floating to apply or reject it.";
  }

  return "";
});
const autoScrollEnabled = computed(() => uiStore.getAiCopilotAutoScroll(scopeKey.value));
const versionCountLabel = computed(() => `${activeVersions.value.length} version${activeVersions.value.length === 1 ? "" : "s"}`);
const dialogueSignature = computed(() =>
  [
    conversationStore.activeConversationId,
    visibleMessages.value.map((message) => `${message.id}:${message.text.length}:${message.error.length}`).join("|"),
    runtimeStore.activeRuntime.runId,
    runtimeStore.activeRuntime.pending ? "1" : "0",
    runtimeStore.activeRuntime.finalizing ? "1" : "0",
    runtimeStore.activeRuntime.status,
    runtimeStore.activeRuntime.reasoning.length,
    liveRunText.value.length,
    liveRunError.value.length,
    panelView.value
  ].join("::")
);

onMounted(() => {
  void runtimeStore.ensureEventListener();
  void conversationStore.ensureActiveFileConversations();
});

function formatTimestamp(timestamp?: number | null) {
  if (!timestamp) {
    return "";
  }

  try {
    return new Intl.DateTimeFormat(undefined, {
      month: "numeric",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit"
    }).format(timestamp);
  } catch {
    return "";
  }
}

function resolveSourceDetail(source: AiInputSourceSummary) {
  if (source.sourceUri) {
    return source.sourceUri;
  }
  if (typeof source.charCount === "number" && Number.isFinite(source.charCount)) {
    return `${source.charCount} chars`;
  }
  return source.kind;
}

function isNearBottom(element: HTMLElement, threshold = 40) {
  return element.scrollHeight - element.scrollTop - element.clientHeight <= threshold;
}

function handleTimelineScroll() {
  if (!timelineRef.value) {
    return;
  }

  const shouldFollow = isNearBottom(timelineRef.value, 56);
  uiStore.setAiCopilotAutoScroll(scopeKey.value, shouldFollow);
  if (shouldFollow) {
    hasUnseenLatest.value = false;
  }
}

function handleLiveBubbleScroll() {
  if (!liveBubbleContentRef.value) {
    return;
  }

  liveBubbleStickToBottom.value = isNearBottom(liveBubbleContentRef.value, 12);
}

async function scrollDialogueToLatest() {
  await nextTick();
  if (timelineRef.value) {
    timelineRef.value.scrollTop = timelineRef.value.scrollHeight;
  }
  if (liveBubbleContentRef.value) {
    liveBubbleContentRef.value.scrollTop = liveBubbleContentRef.value.scrollHeight;
  }
  uiStore.setAiCopilotAutoScroll(scopeKey.value, true);
  liveBubbleStickToBottom.value = true;
  hasUnseenLatest.value = false;
}

function formatSystemMessage(message: AiConversationMessage) {
  const text = message.text.trim();
  if (text.startsWith("based_on_version ")) {
    const versionId = text.split(/\s+/)[1] ?? "";
    return `Restored version ${versionId.slice(-6)} to the current canvas`;
  }
  if (text === "artifact_applied") {
    return "Applied to the current document";
  }
  return text.replaceAll("_", " ");
}

function isSystemMessage(message: AiConversationMessage) {
  return message.role === "system";
}

function isUserMessage(message: AiConversationMessage) {
  return message.role === "user";
}

function getAssistantTitle() {
  if (conversationStore.activeTool === "drawio") {
    return "draw.io XML";
  }
  if (conversationStore.activeTool === "mindmap") {
    return "Mindmap Markdown";
  }
  return "Mermaid";
}

async function triggerFilePicker() {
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

async function send(stage: "generate" | "repair" = "generate") {
  await runtimeStore.startConversationRun(stage, shellMode.value);
}

async function cancelRun() {
  await runtimeStore.cancelActiveRun();
}

async function restoreVersion(versionId: string) {
  await runtimeStore.restoreVersion(versionId);
  panelView.value = "dialogue";
  await scrollDialogueToLatest();
}

async function undoRestore() {
  const undone = await runtimeStore.undoLastRestoreForCurrentFile();
  if (undone) {
    await scrollDialogueToLatest();
  }
}

async function copyText(target: string, text: string) {
  if (!text.trim()) {
    return;
  }

  await navigator.clipboard.writeText(text);
  copiedTarget.value = target;
  window.setTimeout(() => {
    if (copiedTarget.value === target) {
      copiedTarget.value = "";
    }
  }, 1400);
}

async function copyVersion(version: AiArtifactVersion) {
  await copyText(`version:${version.id}`, version.canonicalContent || version.content);
}

function closeFloating() {
  void aiStore.closeFloatingAiForCurrentFile();
}

function openFloating() {
  void aiStore.switchAiShellForCurrentFile("floating");
}

function closeDock() {
  aiStore.closeDockAiForCurrentFile();
}

watch(
  () => scopeKey.value,
  () => {
    uiStore.setAiCopilotAutoScroll(scopeKey.value, true);
    hasUnseenLatest.value = false;
    liveBubbleStickToBottom.value = true;
  },
  { immediate: true }
);

watch(
  dialogueSignature,
  async () => {
    if (panelView.value !== "dialogue") {
      return;
    }

    await nextTick();
    if (autoScrollEnabled.value) {
      await scrollDialogueToLatest();
      return;
    }

    hasUnseenLatest.value = true;

    if (liveBubbleContentRef.value && liveBubbleStickToBottom.value) {
      liveBubbleContentRef.value.scrollTop = liveBubbleContentRef.value.scrollHeight;
    }
  }
);
</script>

<template>
  <section
    :class="[
      'flex min-h-0 min-w-0 flex-col overflow-hidden bg-[color:color-mix(in_srgb,var(--color-bg-subtle)_70%,var(--color-bg))]',
      props.mode === 'floating'
        ? 'h-[min(78vh,720px)] w-[min(420px,calc(100vw-32px))] rounded-[var(--radius-12)] border border-border shadow-lg'
        : 'h-full w-full'
    ]"
  >
    <header class="flex items-start justify-between gap-3 border-b border-border bg-[color:color-mix(in_srgb,var(--color-bg-subtle)_88%,var(--color-bg))] px-3 py-2.5">
      <div class="min-w-0">
        <p class="text-caption uppercase tracking-[0.14em] text-text-soft">
          {{ props.mode === "dock" ? "AI Copilot" : "AI Assistant" }}
        </p>
        <p class="truncate text-[15px] font-semibold leading-5 text-text">{{ titleText }}</p>
        <p class="truncate text-[11px] leading-4 text-text-soft">{{ subtitleText }}</p>
      </div>

      <div class="flex shrink-0 items-center gap-2">
        <div
          v-if="props.mode === 'dock'"
          class="inline-flex rounded-[var(--radius-8)] border border-border bg-bg p-0.5"
        >
          <button
            type="button"
            :class="[
              'inline-flex h-7 items-center justify-center rounded-[var(--radius-6)] px-3 text-ui font-medium transition',
              panelView === 'dialogue'
                ? 'border border-[color:color-mix(in_srgb,var(--color-accent)_18%,var(--color-border))] bg-[color:color-mix(in_srgb,var(--color-accent)_10%,var(--color-bg))] text-text'
                : 'border border-transparent text-text-soft hover:bg-bg-subtle hover:text-text'
            ]"
            @click="panelView = 'dialogue'"
          >
            Dialogue
          </button>
          <button
            type="button"
            :class="[
              'inline-flex h-7 items-center justify-center rounded-[var(--radius-6)] px-3 text-ui font-medium transition',
              panelView === 'versions'
                ? 'border border-[color:color-mix(in_srgb,var(--color-accent)_18%,var(--color-border))] bg-[color:color-mix(in_srgb,var(--color-accent)_10%,var(--color-bg))] text-text'
                : 'border border-transparent text-text-soft hover:bg-bg-subtle hover:text-text'
            ]"
            @click="panelView = 'versions'"
          >
            Versions
          </button>
        </div>

        <button
          v-if="props.mode === 'dock'"
          type="button"
          class="inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius-8)] border border-border bg-bg text-text-soft transition hover:bg-bg-subtle hover:text-text"
          title="Open floating assistant"
          @click="openFloating"
        >
          <PanelRight class="h-4 w-4 rotate-180" />
        </button>

        <button
          type="button"
          class="inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius-8)] border border-border bg-bg text-text-soft transition hover:bg-bg-subtle hover:text-text"
          :title="props.mode === 'dock' ? 'Close copilot dock' : 'Close'"
          @click="props.mode === 'dock' ? closeDock() : closeFloating()"
        >
          <X class="h-4 w-4" />
        </button>
      </div>
    </header>

    <div class="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div
        v-if="runtimeStore.activeRestoreUndo"
        class="flex items-center justify-between gap-3 border-b border-[color:color-mix(in_srgb,var(--color-accent)_18%,var(--color-border))] bg-[color:color-mix(in_srgb,var(--color-accent)_6%,var(--color-bg))] px-3 py-2"
      >
        <div class="flex min-w-0 items-center gap-3">
          <div class="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--radius-8)] border border-[color:color-mix(in_srgb,var(--color-accent)_18%,var(--color-border))] bg-bg text-text-soft">
            <Undo2 class="h-4 w-4" />
          </div>
          <div class="min-w-0">
            <p class="truncate text-ui font-medium text-text">Restored to the current canvas</p>
            <p class="truncate text-[11px] text-text-soft">Undo stays available until your next edit.</p>
          </div>
        </div>
        <Button
          variant="ghost"
          size="sm"
          @click="undoRestore"
        >
          <Undo2 class="h-4 w-4" />
          Undo restore
        </Button>
      </div>

      <div
        v-if="previewNotice"
        class="border-b border-border bg-[color:color-mix(in_srgb,var(--color-warning)_8%,var(--color-bg))] px-3 py-2 text-[12px] leading-5 text-text"
      >
        {{ previewNotice }}
      </div>

      <template v-if="panelView === 'dialogue'">
        <div class="relative min-h-0 flex-1 overflow-hidden">
          <div
            ref="timelineRef"
            class="h-full space-y-3 overflow-y-auto px-3 py-3"
            @scroll="handleTimelineScroll"
          >
            <template v-if="visibleMessages.length || liveRunVisible">
              <template
                v-for="message in visibleMessages"
                :key="message.id"
              >
                <div
                  v-if="isSystemMessage(message)"
                  class="flex items-center gap-2 py-0.5"
                >
                  <div class="h-px flex-1 bg-border" />
                  <div class="max-w-[78%] truncate rounded-full border border-border bg-bg px-2.5 py-1 text-[11px] text-text-soft">
                    {{ formatSystemMessage(message) }}
                  </div>
                  <div class="h-px flex-1 bg-border" />
                </div>

                <div
                  v-else
                  class="flex"
                  :class="isUserMessage(message) ? 'justify-end' : 'justify-start'"
                >
                  <article
                    :class="[
                      'max-w-[84%] min-w-0 rounded-[14px] border px-3 py-2.5',
                      isUserMessage(message)
                        ? 'border-[color:color-mix(in_srgb,var(--color-accent)_18%,var(--color-border))] bg-[color:color-mix(in_srgb,var(--color-accent)_6%,var(--color-bg))]'
                        : 'border-border bg-bg'
                    ]"
                  >
                    <div class="flex items-center justify-between gap-3">
                      <p class="text-[11px] font-medium tracking-[0.08em] text-text-soft">
                        {{ isUserMessage(message) ? "You" : "AI" }}
                      </p>
                      <p class="text-[11px] text-text-soft">{{ formatTimestamp(message.createdAt) }}</p>
                    </div>

                    <p
                      v-if="isUserMessage(message)"
                      class="mt-1.5 whitespace-pre-wrap break-words text-[13px] leading-6 text-text"
                    >
                      {{ message.text }}
                    </p>

                    <div
                      v-else
                      class="mt-2 space-y-2"
                    >
                      <div class="flex items-center justify-between gap-2">
                        <p class="text-[12px] font-medium text-text">{{ getAssistantTitle() }}</p>
                        <button
                          type="button"
                          class="inline-flex h-7 items-center justify-center rounded-[var(--radius-8)] border border-border bg-bg px-2 text-[11px] text-text-soft transition hover:bg-bg-subtle hover:text-text"
                          @click="copyText(`message:${message.id}`, message.text)"
                        >
                          <Copy class="mr-1 h-3.5 w-3.5" />
                          {{ copiedTarget === `message:${message.id}` ? "Copied" : "Copy" }}
                        </button>
                      </div>
                      <pre class="scrollbar-subtle max-h-56 overflow-y-auto whitespace-pre-wrap break-words rounded-[var(--radius-8)] border border-border bg-[color:color-mix(in_srgb,var(--color-bg-subtle)_82%,var(--color-bg))] px-3 py-2.5 font-mono text-[11px] leading-[1.65] text-text">{{ message.text }}</pre>
                    </div>

                    <pre
                      v-if="message.error"
                      class="mt-2 scrollbar-subtle max-h-36 overflow-y-auto whitespace-pre-wrap break-words rounded-[var(--radius-8)] border border-[color:color-mix(in_srgb,var(--color-danger)_16%,var(--color-border))] bg-[color:color-mix(in_srgb,var(--color-danger)_6%,var(--color-bg))] px-3 py-2.5 font-mono text-[11px] leading-[1.65] text-danger"
                    >{{ message.error }}</pre>

                    <div
                      v-if="message.attachments.length"
                      class="mt-2.5 flex flex-wrap gap-2"
                    >
                      <span
                        v-for="attachment in message.attachments"
                        :key="attachment.id"
                        class="inline-flex max-w-full items-center gap-1 rounded-full border border-border bg-bg-subtle px-2 py-1 text-[11px] text-text-soft"
                      >
                        <Paperclip class="h-3.5 w-3.5 shrink-0" />
                        <span class="truncate">{{ attachment.name }}</span>
                      </span>
                    </div>
                  </article>
                </div>
              </template>

              <div
                v-if="liveRunVisible"
                class="flex justify-start"
              >
                <article class="max-w-[84%] min-w-0 rounded-[14px] border border-border bg-bg px-3 py-2.5">
                  <div class="flex items-center justify-between gap-3">
                    <p class="text-[11px] font-medium tracking-[0.08em] text-text-soft">AI</p>
                    <p class="rounded-full border border-border bg-bg-subtle px-2 py-0.5 text-[10px] uppercase tracking-[0.08em] text-text-soft">
                      {{ runtimeStore.activeRuntime.status }}
                    </p>
                  </div>

                  <div
                    ref="liveBubbleContentRef"
                    class="scrollbar-subtle mt-2 max-h-72 space-y-2 overflow-y-auto"
                    @scroll="handleLiveBubbleScroll"
                  >
                    <pre
                      v-if="runtimeStore.activeRuntime.reasoning"
                      class="whitespace-pre-wrap break-words rounded-[var(--radius-8)] border border-border bg-[color:color-mix(in_srgb,var(--color-bg-subtle)_82%,var(--color-bg))] px-3 py-2.5 font-mono text-[11px] leading-[1.65] text-text-soft"
                    >{{ runtimeStore.activeRuntime.reasoning }}</pre>
                    <pre
                      v-if="liveRunText"
                      class="whitespace-pre-wrap break-words rounded-[var(--radius-8)] border border-border bg-[color:color-mix(in_srgb,var(--color-bg-subtle)_82%,var(--color-bg))] px-3 py-2.5 font-mono text-[11px] leading-[1.65] text-text"
                    >{{ liveRunText }}</pre>
                    <pre
                      v-if="liveRunError"
                      class="whitespace-pre-wrap break-words rounded-[var(--radius-8)] border border-[color:color-mix(in_srgb,var(--color-danger)_16%,var(--color-border))] bg-[color:color-mix(in_srgb,var(--color-danger)_6%,var(--color-bg))] px-3 py-2.5 font-mono text-[11px] leading-[1.65] text-danger"
                    >{{ liveRunError }}</pre>
                  </div>
                </article>
              </div>
            </template>

            <div
              v-else
              class="flex h-full min-h-[220px] items-center justify-center"
            >
              <div class="max-w-sm space-y-2 text-center">
                <Bot class="mx-auto h-5 w-5 text-text-soft" />
                <p class="text-body text-text">Ask Copilot to draft, repair, or refine this file.</p>
                <p class="text-ui text-text-soft">Messages and accepted versions stay attached to the current file.</p>
              </div>
            </div>
          </div>

          <button
            v-if="hasUnseenLatest"
            type="button"
            class="absolute bottom-3 right-3 inline-flex items-center gap-2 rounded-full border border-border bg-bg px-3 py-1.5 text-ui text-text shadow-sm transition hover:bg-bg-hover"
            @click="scrollDialogueToLatest"
          >
            <ArrowDown class="h-4 w-4" />
            Jump to latest
          </button>
        </div>

        <div class="border-t border-border bg-[color:color-mix(in_srgb,var(--color-bg-subtle)_88%,var(--color-bg))] px-3 py-3">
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
            class="mb-2.5 flex flex-wrap gap-2"
          >
            <span
              v-for="source in composerStore.inputSources"
              :key="source.id"
              class="inline-flex max-w-full items-center gap-2 rounded-full border border-border bg-bg px-2 py-1 text-[11px] text-text-soft"
            >
              <Paperclip class="h-3.5 w-3.5 shrink-0" />
              <span class="truncate">{{ source.name }}</span>
              <span class="truncate text-text-disabled">{{ resolveSourceDetail(source) }}</span>
              <button
                type="button"
                class="inline-flex h-5 w-5 items-center justify-center rounded-full text-text-soft transition hover:bg-bg-hover hover:text-text"
                @click="composerStore.removeInputSource(source.id)"
              >
                <X class="h-3 w-3" />
              </button>
            </span>
          </div>

          <div
            v-if="showUrlInput"
            class="mb-2.5 flex items-center gap-2 rounded-[var(--radius-8)] border border-border bg-bg px-3 py-2"
          >
            <Link2 class="h-4 w-4 shrink-0 text-text-soft" />
            <input
              v-model="urlDraft"
              type="url"
              class="min-w-0 flex-1 bg-transparent text-ui text-text outline-none placeholder:text-text-disabled"
              placeholder="Paste a URL to add as context"
              @keydown.enter.prevent="addUrl"
            >
            <Button
              variant="ghost"
              size="sm"
              :disabled="composerStore.inputBusy || !urlDraft.trim()"
              @click="addUrl"
            >
              Add
            </Button>
          </div>

          <div class="rounded-[var(--radius-10)] border border-border bg-bg px-3 py-2.5">
            <textarea
              :value="composerStore.prompt"
              rows="3"
              class="min-h-[86px] w-full resize-none bg-transparent text-[13px] leading-6 text-text outline-none placeholder:text-text-disabled"
              placeholder="Describe the change you want for this file."
              @input="composerStore.setPrompt(($event.target as HTMLTextAreaElement).value)"
            />

            <div
              v-if="composerStore.inputError"
              class="mt-2 rounded-[var(--radius-8)] border border-[color:color-mix(in_srgb,var(--color-danger)_16%,var(--color-border))] bg-[color:color-mix(in_srgb,var(--color-danger)_6%,var(--color-bg))] px-3 py-2 text-ui text-danger"
            >
              {{ composerStore.inputError }}
            </div>

            <div class="mt-2.5 flex flex-wrap items-center gap-2 border-t border-border pt-2.5">
              <Button
                variant="ghost"
                size="sm"
                :disabled="composerStore.inputBusy || runtimeStore.activeRuntime.pending"
                @click="triggerFilePicker"
              >
                <Upload class="h-4 w-4" />
                Upload
              </Button>
              <Button
                variant="ghost"
                size="sm"
                :disabled="composerStore.inputBusy || runtimeStore.activeRuntime.pending"
                @click="showUrlInput = !showUrlInput"
              >
                <Link2 class="h-4 w-4" />
                URL
              </Button>
              <span
                v-if="composerStore.inputSources.length"
                class="text-[11px] text-text-soft"
              >
                {{ `${composerStore.inputSources.length} source${composerStore.inputSources.length === 1 ? "" : "s"} attached` }}
              </span>

              <div class="ml-auto flex items-center gap-2">
                <Button
                  v-if="canRepair"
                  variant="ghost"
                  size="sm"
                  :disabled="runtimeStore.activeRuntime.pending"
                  @click="send('repair')"
                >
                  <RotateCcw class="h-4 w-4" />
                  Repair
                </Button>
                <Button
                  v-if="runtimeStore.activeRuntime.pending"
                  variant="ghost"
                  size="sm"
                  @click="cancelRun"
                >
                  Cancel
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  :disabled="!canRun"
                  @click="send('generate')"
                >
                  <Send class="h-4 w-4" />
                  Send
                </Button>
              </div>
            </div>
          </div>
        </div>
      </template>

      <template v-else>
        <div class="flex min-h-0 flex-1 flex-col overflow-hidden">
          <div class="flex items-center justify-between border-b border-border px-3 py-3">
            <div>
              <p class="text-ui font-medium text-text">Version history</p>
              <p class="text-[11px] text-text-soft">{{ versionCountLabel }}</p>
            </div>
            <Button
              variant="ghost"
              size="sm"
              @click="panelView = 'dialogue'"
            >
              Back to dialogue
            </Button>
          </div>

          <div class="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-3">
            <article
              v-for="version in activeVersions"
              :key="version.id"
              class="rounded-[var(--radius-10)] border border-border bg-bg px-3 py-3"
            >
              <div class="flex items-center justify-between gap-3">
                <div class="min-w-0">
                  <p class="text-ui font-medium text-text">
                    {{ version.valid ? "Valid artifact" : "Needs review" }}
                  </p>
                  <p class="text-[11px] text-text-soft">
                    {{ formatTimestamp(version.createdAt) || version.id.slice(-6) }}
                    <span v-if="version.applied"> · Applied</span>
                  </p>
                </div>
                <div class="rounded-full border border-border bg-bg-subtle px-2 py-1 text-[11px] text-text-soft">
                  {{ version.valid ? getAssistantTitle() : "Validation issue" }}
                </div>
              </div>

              <pre class="scrollbar-subtle mt-2.5 max-h-52 overflow-y-auto whitespace-pre-wrap break-words rounded-[var(--radius-8)] border border-border bg-[color:color-mix(in_srgb,var(--color-bg-subtle)_82%,var(--color-bg))] px-3 py-2.5 font-mono text-[11px] leading-[1.65] text-text">{{ version.validationError || version.canonicalContent || version.content }}</pre>

              <div class="mt-2.5 flex flex-wrap items-center gap-2">
                <Button
                  variant="primary"
                  size="sm"
                  @click="restoreVersion(version.id)"
                >
                  <RotateCcw class="h-4 w-4" />
                  Restore
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  @click="copyVersion(version)"
                >
                  <Copy class="h-4 w-4" />
                  {{ copiedTarget === `version:${version.id}` ? "Copied" : "Copy artifact" }}
                </Button>
              </div>
            </article>

            <div
              v-if="!activeVersions.length"
              class="flex h-full min-h-[220px] items-center justify-center"
            >
              <div class="max-w-sm space-y-2 text-center">
                <RotateCcw class="mx-auto h-5 w-5 text-text-soft" />
                <p class="text-body text-text">No saved versions yet.</p>
                <p class="text-ui text-text-soft">Accepted or finalized AI results will show up here for restore and comparison.</p>
              </div>
            </div>
          </div>
        </div>
      </template>
    </div>
  </section>
</template>
