<script setup lang="ts">
import { computed } from "vue";
import { FileText, Sparkles } from "@lucide/vue";

import AppDialog from "@/ui/components/AppDialog.vue";
import Button from "@/ui/components/Button.vue";
import TextAreaField from "@/ui/components/TextAreaField.vue";
import { t } from "@/services/i18n";
import { useAiStore } from "@/stores/ai";

const aiStore = useAiStore();

const open = computed({
  get: () => aiStore.drawioSession.open,
  set: (nextValue: boolean) => {
    if (!nextValue) {
      void aiStore.closeDrawioSession();
    }
  }
});

const canGenerate = computed(() => aiStore.isConfigured && Boolean(aiStore.drawioSession.prompt.trim()));
</script>

<template>
  <AppDialog
    v-model="open"
    :title="t('drawio.ai.title')"
    :description="aiStore.drawioSession.mode === 'modify' ? t('drawio.ai.context.merge') : t('drawio.ai.context.new')"
  >
    <div class="flex min-h-0 flex-1 flex-col gap-4 px-5 py-5">
      <div class="flex items-center gap-2">
        <Button
          variant="subtle"
          size="sm"
          @click="aiStore.drawioSession.mode = 'new'"
        >
          {{ t("drawio.ai.mode.new") }}
        </Button>
        <Button
          variant="subtle"
          size="sm"
          @click="aiStore.drawioSession.mode = 'modify'"
        >
          {{ t("drawio.ai.mode.modify") }}
        </Button>
      </div>

      <TextAreaField
        v-model="aiStore.drawioSession.prompt"
        :rows="5"
        :placeholder="t('drawio.ai.prompt.placeholder')"
      />

      <div class="flex items-center gap-2">
        <Button
          variant="primary"
          size="md"
          :disabled="!canGenerate || aiStore.drawioSession.generating"
          @click="aiStore.generateDrawioSession()"
        >
          <Sparkles class="h-4 w-4" />
          {{ t("ai.generate") }}
        </Button>
        <Button
          variant="secondary"
          size="md"
          :disabled="!aiStore.drawioSession.previewApplied || !aiStore.drawioSession.valid"
          @click="aiStore.applyDrawioSession()"
        >
          {{ t("ai.apply") }}
        </Button>
        <Button
          variant="ghost"
          size="md"
          @click="aiStore.closeDrawioSession()"
        >
          {{ t("settings.cancel") }}
        </Button>
      </div>

      <div class="rounded-[var(--radius-8)] border border-border bg-bg-subtle px-4 py-3 text-ui text-text-muted">
        <p>
          {{
            aiStore.drawioSession.generating
              ? aiStore.drawioSession.thinkingText || t("drawio.ai.status.generatingMessage")
              : aiStore.drawioSession.error
                ? aiStore.drawioSession.error
                : aiStore.drawioSession.previewApplied
                  ? t("drawio.ai.result.previewSummary")
                  : t("drawio.ai.status.idleMessage")
          }}
        </p>
      </div>

      <div class="min-h-0 flex-1 overflow-hidden rounded-[var(--radius-8)] border border-border bg-bg">
        <div class="flex items-center gap-2 border-b border-border px-4 py-3">
          <FileText class="h-4 w-4 text-text-soft" />
          <p class="text-ui font-medium text-text">{{ t("drawio.ai.result.title") }}</p>
          <span class="ml-auto text-ui text-text-soft">{{ aiStore.drawioSession.model }}</span>
        </div>
        <pre class="scrollbar-subtle h-full overflow-auto px-4 py-4 font-mono text-ui text-text">{{ aiStore.drawioSession.proposal || "" }}</pre>
      </div>
    </div>
  </AppDialog>
</template>
