<script setup lang="ts">
import { computed } from "vue";
import { Bot, RefreshCw, Sparkles, Wand2 } from "@lucide/vue";

import Button from "@/ui/components/Button.vue";
import TextAreaField from "@/ui/components/TextAreaField.vue";
import { t } from "@/services/i18n";
import { useAiStore } from "@/stores/ai";

const aiStore = useAiStore();

const collapsed = computed(() => aiStore.mermaidSession.panelCollapsed);
const showThinking = computed(() => {
  return aiStore.mermaidSession.generating &&
    Boolean(aiStore.mermaidSession.thinkingText.trim()) &&
    !aiStore.mermaidSession.hasStreamedContent;
});
const canGenerate = computed(() => {
  return aiStore.isConfigured &&
    Boolean(aiStore.mermaidSession.prompt.trim()) &&
    !aiStore.mermaidSession.generating;
});
const canAccept = computed(() => {
  return Boolean(
    !aiStore.mermaidSession.generating &&
      aiStore.mermaidSession.valid &&
      aiStore.mermaidSession.hasProposal &&
      (aiStore.mermaidSession.mode === "new" || aiStore.mermaidSession.hasUnacceptedChanges)
  );
});
const canRepair = computed(() => {
  return Boolean(
    !aiStore.mermaidSession.generating &&
      !aiStore.mermaidSession.valid &&
      aiStore.mermaidSession.hasProposal &&
      (aiStore.mermaidSession.lastValidationError || aiStore.mermaidSession.error)
  );
});
const statusClass = computed(() => {
  if (aiStore.mermaidSession.error) {
    return "border-[color:color-mix(in_srgb,var(--color-danger)_22%,var(--color-border))] bg-[color:color-mix(in_srgb,var(--color-danger)_8%,transparent)] text-danger";
  }

  if (aiStore.mermaidSession.generating) {
    return "border-border bg-bg text-text-soft";
  }

  if (aiStore.mermaidSession.valid) {
    return "border-[color:color-mix(in_srgb,var(--color-success)_24%,var(--color-border))] bg-[color:color-mix(in_srgb,var(--color-success)_10%,transparent)] text-[var(--color-success)]";
  }

  return "border-border bg-bg text-text-soft";
});
const statusMessage = computed(() => {
  return aiStore.mermaidSession.error || t(aiStore.mermaidSession.statusMessageKey);
});
</script>

<template>
  <section class="border-b border-border bg-bg-subtle px-4 py-4">
    <div
      class="px-0 py-0"
      :class="collapsed ? 'space-y-3' : 'space-y-4'"
    >
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div class="space-y-1">
          <div class="flex items-center gap-2">
            <Bot class="h-4 w-4 text-accent" />
            <p class="text-control font-medium text-text">
              {{ aiStore.mermaidSession.mode === "modify" ? t("ai.inline.title.modify") : t("ai.inline.title.new") }}
            </p>
          </div>
          <p class="text-ui text-text-muted">
            {{ aiStore.mermaidSession.documentName || aiStore.mermaidSession.model || t("ai.status.idleMessage") }}
          </p>
        </div>

        <div
          class="inline-flex items-center gap-2 rounded-full border px-2.5 py-1 text-ui font-medium"
          :class="statusClass"
        >
          <Wand2 class="h-3.5 w-3.5" />
          {{ t(aiStore.mermaidSession.statusKey) }}
        </div>
      </div>

      <div
        v-if="!collapsed"
        class="space-y-3"
      >
        <TextAreaField
          v-model="aiStore.mermaidSession.prompt"
          :rows="4"
          :placeholder="t('ai.prompt.placeholder')"
        />

        <div class="flex flex-wrap items-center gap-2">
          <Button
            variant="primary"
            size="md"
            :disabled="!canGenerate"
            @click="aiStore.generateMermaidInline()"
          >
            <Sparkles class="h-4 w-4" />
            {{ aiStore.mermaidSession.model ? t("ai.regenerate") : t("ai.generate") }}
          </Button>
          <Button
            variant="ghost"
            size="md"
            @click="aiStore.discardMermaidInline()"
          >
            {{ t("ai.inline.reject") }}
          </Button>
        </div>
      </div>

      <div
        v-if="showThinking"
        class="space-y-2 rounded-[var(--radius-8)] border border-border bg-bg-subtle px-3 py-3"
      >
        <p class="text-caption uppercase tracking-[0.14em] text-text-soft">
          {{ t("ai.inline.thinking") }}
        </p>
        <p class="max-h-36 overflow-auto whitespace-pre-wrap break-words text-ui text-text-muted">
          {{ aiStore.mermaidSession.thinkingText.trim() }}
        </p>
      </div>

      <div class="space-y-3">
        <div class="flex items-start gap-2">
          <RefreshCw
            v-if="aiStore.mermaidSession.generating"
            class="mt-0.5 h-4 w-4 shrink-0 animate-spin text-text-soft"
          />
          <p
            class="text-ui"
            :class="aiStore.mermaidSession.error ? 'text-danger' : 'text-text-muted'"
          >
            {{ statusMessage }}
          </p>
        </div>

        <div
          v-if="collapsed"
          class="flex flex-wrap items-center gap-2"
        >
          <template v-if="aiStore.mermaidSession.generating">
            <Button
              variant="ghost"
              size="md"
              disabled
            >
              {{ t("ai.status.generating") }}
            </Button>
          </template>

          <template v-else-if="canRepair">
            <Button
              variant="primary"
              size="md"
              @click="aiStore.repairMermaidInline()"
            >
              <RefreshCw class="h-4 w-4" />
              {{ t("ai.inline.repair") }}
            </Button>
            <Button
              variant="ghost"
              size="md"
              @click="aiStore.discardMermaidInline()"
            >
              {{ t("ai.inline.cancel") }}
            </Button>
          </template>

          <template v-else>
            <Button
              variant="secondary"
              size="md"
              @click="aiStore.reopenMermaidInlinePrompt()"
            >
              {{ t("ai.inline.adjust") }}
            </Button>
            <Button
              variant="ghost"
              size="md"
              @click="aiStore.discardMermaidInline()"
            >
              {{ t("ai.inline.reject") }}
            </Button>
            <Button
              variant="primary"
              size="md"
              :disabled="!canAccept"
              @click="aiStore.acceptMermaidInline()"
            >
              {{ t("ai.inline.accept") }}
            </Button>
          </template>
        </div>
      </div>
    </div>
  </section>
</template>
