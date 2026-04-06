<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { Bot, Copy, Link2, PanelRight, Paperclip, Plus, RotateCcw, Send, Upload, X } from "@lucide/vue";

import Button from "@/ui/components/Button.vue";
import { useAiStore } from "@/stores/ai";
import { useAiComposerStore } from "@/stores/aiComposer";
import { useAiConversationStore } from "@/stores/aiConversation";
import { useAiRuntimeStore } from "@/stores/aiRuntime";
import type { AiShellMode } from "@/types/workbench";

const props = defineProps<{
  mode: "floating" | "dock";
}>();

const aiStore = useAiStore();
const composerStore = useAiComposerStore();
const conversationStore = useAiConversationStore();
const runtimeStore = useAiRuntimeStore();

const fileInputRef = ref<HTMLInputElement | null>(null);
const urlDraft = ref("");
const showUrlInput = ref(false);
const copiedTarget = ref<"" | "artifact" | "error">("");

const shellMode = computed<AiShellMode>(() => (props.mode === "dock" ? "copilot" : "floating"));
const activeConversation = computed(() => conversationStore.activeConversation);
const activeMessages = computed(() =>
  props.mode === "floating"
    ? conversationStore.activeMessages.slice(-6)
    : conversationStore.activeMessages
);
const activeVersions = computed(() =>
  props.mode === "floating"
    ? conversationStore.activeVersions.slice(0, 4)
    : conversationStore.activeVersions
);
const canRun = computed(() =>
  aiStore.isConfigured &&
  Boolean(conversationStore.activeConversationId) &&
  Boolean(composerStore.prompt.trim() || composerStore.inputSources.length) &&
  !runtimeStore.activeRuntime.pending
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

function roleLabel(role: string) {
  switch (role) {
    case "assistant":
      return "AI";
    case "system":
      return "System";
    default:
      return "You";
  }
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
}

async function createConversation() {
  await conversationStore.createConversationForActiveFile();
}

async function copyText(target: "artifact" | "error", text: string) {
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

function openDock() {
  void aiStore.switchAiShellForCurrentFile("copilot");
}

function closeFloating() {
  void aiStore.closeFloatingAiForCurrentFile();
}

function closeDock() {
  aiStore.closeDockAiForCurrentFile();
}

function openFloating() {
  void aiStore.switchAiShellForCurrentFile("floating");
}
</script>

<template>
  <section
    :class="[
      'flex min-h-0 min-w-0 flex-col overflow-hidden border border-border bg-bg shadow-lg',
      props.mode === 'floating'
        ? 'h-[min(78vh,720px)] w-[min(420px,calc(100vw-32px))] rounded-[var(--radius-12)]'
        : 'h-full w-full border-0 shadow-none'
    ]"
  >
    <header class="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
      <div class="min-w-0">
        <p class="text-caption uppercase tracking-[0.14em] text-text-soft">
          {{ props.mode === "dock" ? "AI Copilot" : "AI Assistant" }}
        </p>
        <p class="truncate text-ui text-text">
          {{ activeConversation?.conversation.title || "Conversation" }}
        </p>
      </div>

      <div class="flex items-center gap-1">
        <button
          type="button"
          class="inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius-8)] border border-border bg-bg-subtle text-text-soft transition hover:text-text"
          title="New chat"
          @click="createConversation"
        >
          <Plus class="h-4 w-4" />
        </button>
        <button
          v-if="props.mode === 'floating'"
          type="button"
          class="inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius-8)] border border-border bg-bg-subtle text-text-soft transition hover:text-text"
          title="Open copilot dock"
          @click="openDock"
        >
          <PanelRight class="h-4 w-4" />
        </button>
        <button
          v-if="props.mode === 'floating'"
          type="button"
          class="inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius-8)] border border-border bg-bg-subtle text-text-soft transition hover:text-text"
          title="Close"
          @click="closeFloating"
        >
          <X class="h-4 w-4" />
        </button>
        <button
          v-if="props.mode === 'dock'"
          type="button"
          class="inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius-8)] border border-border bg-bg-subtle text-text-soft transition hover:text-text"
          title="Open floating assistant"
          @click="openFloating"
        >
          <Bot class="h-4 w-4" />
        </button>
        <button
          v-if="props.mode === 'dock'"
          type="button"
          class="inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius-8)] border border-border bg-bg-subtle text-text-soft transition hover:text-text"
          title="Close copilot dock"
          @click="closeDock"
        >
          <X class="h-4 w-4" />
        </button>
      </div>
    </header>

    <div class="flex min-h-0 flex-1 flex-col gap-3 px-4 py-3">
      <div class="flex flex-wrap gap-2">
        <button
          v-for="conversation in conversationStore.activeConversationSummaries"
          :key="conversation.id"
          type="button"
          :class="[
            'rounded-full border px-3 py-1 text-ui transition',
            conversation.id === conversationStore.activeConversationId
              ? 'border-accent bg-[color-mix(in_srgb,var(--color-accent)_12%,var(--color-bg))] text-text'
              : 'border-border bg-bg-subtle text-text-muted hover:text-text'
          ]"
          @click="conversationStore.activateConversation(conversation.id)"
        >
          {{ conversation.title }}
        </button>
      </div>

      <div class="grid min-h-0 flex-1 gap-3" :class="props.mode === 'dock' ? 'grid-cols-[minmax(0,1fr)_minmax(0,180px)]' : 'grid-cols-1'">
        <div class="flex min-h-0 flex-col overflow-hidden rounded-[var(--radius-10)] border border-border bg-bg-subtle">
          <div class="flex items-center justify-between border-b border-border px-3 py-2">
            <div class="flex items-center gap-2 text-ui font-medium text-text">
              <Bot class="h-4 w-4 text-text-soft" />
              Dialogue
            </div>
            <div class="flex items-center gap-1">
              <button
                type="button"
                class="inline-flex h-7 items-center justify-center rounded-[var(--radius-8)] border border-border px-2 text-ui text-text-muted transition hover:text-text"
                :disabled="!runtimeStore.activeRuntime.artifact"
                @click="copyText('artifact', runtimeStore.activeRuntime.artifact)"
              >
                <Copy class="mr-1 h-3.5 w-3.5" />
                {{ copiedTarget === "artifact" ? "Copied" : "Artifact" }}
              </button>
              <button
                type="button"
                class="inline-flex h-7 items-center justify-center rounded-[var(--radius-8)] border border-border px-2 text-ui text-text-muted transition hover:text-text"
                :disabled="!runtimeStore.activeRuntime.error"
                @click="copyText('error', runtimeStore.activeRuntime.error)"
              >
                <Copy class="mr-1 h-3.5 w-3.5" />
                {{ copiedTarget === "error" ? "Copied" : "Error" }}
              </button>
            </div>
          </div>

          <div class="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-3">
            <article
              v-for="message in activeMessages"
              :key="message.id"
              class="rounded-[var(--radius-10)] border border-border bg-bg px-3 py-2"
            >
              <div class="flex items-center justify-between gap-3">
                <p class="text-ui font-medium text-text">{{ roleLabel(message.role) }}</p>
                <p class="text-[11px] text-text-soft">{{ formatTimestamp(message.createdAt) }}</p>
              </div>
              <pre class="mt-2 whitespace-pre-wrap break-words text-[12px] leading-5 text-text">{{ message.text }}</pre>
              <pre
                v-if="message.error"
                class="mt-2 overflow-x-auto whitespace-pre-wrap break-words rounded-[var(--radius-8)] bg-[color-mix(in_srgb,var(--color-danger)_8%,var(--color-bg))] px-2 py-2 text-[12px] leading-5 text-danger"
              >{{ message.error }}</pre>
              <div v-if="message.attachments.length" class="mt-2 flex flex-wrap gap-2">
                <span
                  v-for="attachment in message.attachments"
                  :key="attachment.id"
                  class="inline-flex items-center gap-1 rounded-full border border-border bg-bg-subtle px-2 py-1 text-[11px] text-text-muted"
                >
                  <Paperclip class="h-3 w-3" />
                  {{ attachment.name }}
                </span>
              </div>
            </article>

            <article
              v-if="runtimeStore.activeRuntime.pending || runtimeStore.activeRuntime.error || runtimeStore.activeRuntime.validationError"
              class="rounded-[var(--radius-10)] border border-border bg-bg px-3 py-2"
            >
              <div class="flex items-center justify-between">
                <p class="text-ui font-medium text-text">Current run</p>
                <p class="text-[11px] text-text-soft">{{ runtimeStore.activeRuntime.status }}</p>
              </div>
              <pre
                v-if="runtimeStore.activeRuntime.reasoning"
                class="mt-2 max-h-24 overflow-y-auto whitespace-pre-wrap break-words rounded-[var(--radius-8)] bg-bg-subtle px-2 py-2 text-[11px] leading-5 text-text-muted"
              >{{ runtimeStore.activeRuntime.reasoning }}</pre>
              <pre
                v-if="runtimeStore.activeRuntime.content"
                class="mt-2 max-h-48 overflow-y-auto whitespace-pre-wrap break-words rounded-[var(--radius-8)] bg-bg-subtle px-2 py-2 text-[12px] leading-5 text-text"
              >{{ runtimeStore.activeRuntime.content }}</pre>
              <pre
                v-if="runtimeStore.activeRuntime.validationError || runtimeStore.activeRuntime.error"
                class="mt-2 max-h-28 overflow-y-auto whitespace-pre-wrap break-words rounded-[var(--radius-8)] bg-[color-mix(in_srgb,var(--color-danger)_8%,var(--color-bg))] px-2 py-2 text-[12px] leading-5 text-danger"
              >{{ runtimeStore.activeRuntime.validationError || runtimeStore.activeRuntime.error }}</pre>
            </article>
          </div>
        </div>

        <aside
          v-if="props.mode === 'dock'"
          class="flex min-h-0 flex-col overflow-hidden rounded-[var(--radius-10)] border border-border bg-bg-subtle"
        >
          <div class="border-b border-border px-3 py-2">
            <p class="text-ui font-medium text-text">Versions</p>
          </div>

          <div class="min-h-0 flex-1 space-y-2 overflow-y-auto px-3 py-3">
            <article
              v-for="version in activeVersions"
              :key="version.id"
              class="rounded-[var(--radius-10)] border border-border bg-bg px-3 py-2"
            >
              <div class="flex items-center justify-between gap-2">
                <p class="truncate text-ui font-medium text-text">{{ version.valid ? "Valid" : "Needs review" }}</p>
                <p class="text-[11px] text-text-soft">{{ formatTimestamp(version.createdAt) }}</p>
              </div>
              <p class="mt-1 line-clamp-3 text-[11px] text-text-muted">
                {{ version.validationError || version.canonicalContent || version.content }}
              </p>
              <button
                type="button"
                class="mt-2 inline-flex h-7 items-center justify-center rounded-[var(--radius-8)] border border-border px-2 text-ui text-text transition hover:bg-bg-hover"
                @click="restoreVersion(version.id)"
              >
                <RotateCcw class="mr-1 h-3.5 w-3.5" />
                Restore
              </button>
            </article>
          </div>
        </aside>
      </div>

      <div v-if="props.mode === 'floating' && activeVersions.length" class="space-y-2 rounded-[var(--radius-10)] border border-border bg-bg-subtle px-3 py-3">
        <p class="text-ui font-medium text-text">Recent versions</p>
        <div class="flex flex-wrap gap-2">
          <button
            v-for="version in activeVersions"
            :key="version.id"
            type="button"
            class="inline-flex items-center rounded-full border border-border px-3 py-1 text-ui text-text-muted transition hover:text-text"
            @click="restoreVersion(version.id)"
          >
            <RotateCcw class="mr-1 h-3.5 w-3.5" />
            {{ formatTimestamp(version.createdAt) || version.id.slice(-6) }}
          </button>
        </div>
      </div>

      <div class="space-y-3 rounded-[var(--radius-10)] border border-border bg-bg-subtle px-3 py-3">
        <div class="flex flex-wrap items-center gap-2">
          <button
            type="button"
            class="inline-flex h-8 items-center justify-center rounded-[var(--radius-8)] border border-border px-3 text-ui text-text transition hover:bg-bg-hover"
            @click="triggerFilePicker"
          >
            <Upload class="mr-1.5 h-4 w-4" />
            Upload
          </button>
          <button
            type="button"
            class="inline-flex h-8 items-center justify-center rounded-[var(--radius-8)] border border-border px-3 text-ui text-text transition hover:bg-bg-hover"
            @click="showUrlInput = !showUrlInput"
          >
            <Link2 class="mr-1.5 h-4 w-4" />
            URL
          </button>
          <input
            ref="fileInputRef"
            class="hidden"
            type="file"
            accept="image/*,.pdf,.txt,.md,.markdown,.drawio,.mindmap,.json,.csv,.yaml,.yml,.xml"
            multiple
            @change="onFilesSelected"
          />
        </div>

        <div v-if="showUrlInput" class="flex gap-2">
          <input
            v-model="urlDraft"
            type="url"
            class="min-w-0 flex-1 rounded-[var(--radius-8)] border border-border bg-bg px-3 py-2 text-ui text-text outline-none"
            placeholder="https://example.com"
          />
          <Button size="sm" variant="secondary" @click="addUrl">Add</Button>
        </div>

        <div v-if="composerStore.inputSources.length" class="flex flex-wrap gap-2">
          <button
            v-for="source in composerStore.inputSources"
            :key="source.id"
            type="button"
            class="inline-flex items-center gap-2 rounded-full border border-border bg-bg px-3 py-1 text-[11px] text-text-muted"
            @click="composerStore.removeInputSource(source.id)"
          >
            <Paperclip class="h-3 w-3" />
            {{ source.name }}
            <X class="h-3 w-3" />
          </button>
        </div>

        <textarea
          :value="composerStore.prompt"
          class="min-h-[96px] w-full resize-y rounded-[var(--radius-10)] border border-border bg-bg px-3 py-3 text-ui text-text outline-none"
          placeholder="Describe what to generate or refine..."
          @input="composerStore.setPrompt(($event.target as HTMLTextAreaElement).value)"
        />

        <p v-if="composerStore.inputError" class="text-ui text-danger">
          {{ composerStore.inputError }}
        </p>

        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2 text-[11px] text-text-soft">
            <span>{{ composerStore.inputSources.length }} inputs</span>
            <span v-if="runtimeStore.activeRuntime.pending">Running</span>
          </div>
          <div class="flex items-center gap-2">
            <Button
              v-if="runtimeStore.activeRuntime.pending"
              size="sm"
              variant="subtle"
              @click="cancelRun"
            >
              <X class="mr-1.5 h-4 w-4" />
              Cancel
            </Button>
            <Button
              size="sm"
              variant="subtle"
              :disabled="runtimeStore.activeRuntime.pending || !(runtimeStore.activeRuntime.validationError || runtimeStore.activeRuntime.error)"
              @click="send('repair')"
            >
              <RotateCcw class="mr-1.5 h-4 w-4" />
              Repair
            </Button>
            <Button
              size="sm"
              variant="secondary"
              :disabled="!canRun"
              @click="send('generate')"
            >
              <Send class="mr-1.5 h-4 w-4" />
              Send
            </Button>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>
