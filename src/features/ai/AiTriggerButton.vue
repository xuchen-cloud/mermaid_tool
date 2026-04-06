<script setup lang="ts">
import { computed } from "vue";
import { Bot, Check, LoaderCircle, X } from "@lucide/vue";

import { t } from "@/services/i18n";
import { useAiStore } from "@/stores/ai";
import Button from "@/ui/components/Button.vue";

const aiStore = useAiStore();

const triggerAriaLabel = computed(() => {
  if (aiStore.activeAiTriggerState === "running") {
    return t("ai.trigger.running");
  }

  if (aiStore.activeAiTriggerState === "success") {
    return t("ai.trigger.success");
  }

  if (aiStore.activeAiTriggerState === "error") {
    return t("ai.trigger.error");
  }

  return t("ai.trigger.open");
});

const iconComponent = computed(() => {
  if (aiStore.activeAiTriggerState === "running") {
    return LoaderCircle;
  }

  if (aiStore.activeAiTriggerState === "success") {
    return Check;
  }

  if (aiStore.activeAiTriggerState === "error") {
    return X;
  }

  return Bot;
});

async function handleClick() {
  await aiStore.openActiveContextualAi();
}
</script>

<template>
  <Button
    variant="secondary"
    size="sm"
    class="ai-trigger-button"
    :data-state="aiStore.activeAiTriggerState"
    data-ai-trigger="true"
    :aria-label="triggerAriaLabel"
    @click="handleClick"
  >
    <span class="relative flex h-4 w-4 items-center justify-center overflow-hidden">
      <Transition
        name="ai-trigger-icon"
        mode="out-in"
      >
        <component
          :is="iconComponent"
          :key="aiStore.activeAiTriggerState"
          class="h-4 w-4"
          :class="{ 'animate-spin': aiStore.activeAiTriggerState === 'running' }"
        />
      </Transition>
    </span>
    <span class="ai-trigger-button__label">{{ t("ai.label") }}</span>
  </Button>
</template>
