<script setup lang="ts">
import { computed } from "vue";
import { ListTree, Sparkles } from "@lucide/vue";

import AppDialog from "@/ui/components/AppDialog.vue";
import Button from "@/ui/components/Button.vue";
import TextAreaField from "@/ui/components/TextAreaField.vue";
import { t } from "@/services/i18n";
import { useAiStore } from "@/stores/ai";

const aiStore = useAiStore();

const open = computed({
  get: () => aiStore.mindmapSession.open,
  set: (nextValue: boolean) => {
    if (!nextValue) {
      void aiStore.closeMindmapSession();
    }
  }
});

const canGenerate = computed(() => aiStore.isConfigured && Boolean(aiStore.mindmapSession.prompt.trim()));
</script>

<template>
  <AppDialog
    v-model="open"
    :title="t('mindmap.ai.title')"
    :description="aiStore.mindmapSession.mode === 'modify' ? t('mindmap.ai.context.merge') : t('mindmap.ai.context.new')"
  >
    <div class="flex min-h-0 flex-1 flex-col gap-4 px-5 py-5">
      <div class="flex items-center gap-2">
        <Button
          variant="subtle"
          size="sm"
          @click="aiStore.mindmapSession.mode = 'new'"
        >
          {{ t("mindmap.ai.mode.new") }}
        </Button>
        <Button
          variant="subtle"
          size="sm"
          @click="aiStore.mindmapSession.mode = 'modify'"
        >
          {{ t("mindmap.ai.mode.modify") }}
        </Button>
      </div>

      <TextAreaField
        v-model="aiStore.mindmapSession.prompt"
        :rows="5"
        :placeholder="t('mindmap.ai.prompt.placeholder')"
      />

      <div class="flex items-center gap-2">
        <Button
          variant="primary"
          size="md"
          :disabled="!canGenerate || aiStore.mindmapSession.generating"
          @click="aiStore.generateMindmapSession()"
        >
          <Sparkles class="h-4 w-4" />
          {{ t("ai.generate") }}
        </Button>
        <Button
          variant="secondary"
          size="md"
          :disabled="!aiStore.mindmapSession.previewApplied || !aiStore.mindmapSession.valid"
          @click="aiStore.applyMindmapSession()"
        >
          {{ t("ai.apply") }}
        </Button>
        <Button
          variant="ghost"
          size="md"
          @click="aiStore.closeMindmapSession()"
        >
          {{ t("settings.cancel") }}
        </Button>
      </div>

      <div class="rounded-[var(--radius-8)] border border-border bg-bg-subtle px-4 py-3 text-ui text-text-muted">
        <p>
          {{
            aiStore.mindmapSession.generating
              ? aiStore.mindmapSession.thinkingText || t("mindmap.ai.status.generatingMessage")
              : aiStore.mindmapSession.error
                ? aiStore.mindmapSession.error
                : aiStore.mindmapSession.previewApplied
                  ? t("mindmap.ai.result.previewSummary")
                  : t("mindmap.ai.status.idleMessage")
          }}
        </p>
      </div>

      <div class="min-h-0 flex-1 overflow-hidden rounded-[var(--radius-8)] border border-border bg-bg">
        <div class="flex items-center gap-2 border-b border-border px-4 py-3">
          <ListTree class="h-4 w-4 text-text-soft" />
          <p class="text-ui font-medium text-text">{{ t("mindmap.ai.result.title") }}</p>
          <span class="ml-auto text-ui text-text-soft">{{ aiStore.mindmapSession.model }}</span>
        </div>
        <pre class="scrollbar-subtle h-full overflow-auto px-4 py-4 font-mono text-ui text-text">{{ aiStore.mindmapSession.proposal || "" }}</pre>
      </div>
    </div>
  </AppDialog>
</template>
