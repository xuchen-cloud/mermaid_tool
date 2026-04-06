<script setup lang="ts">
import { computed } from "vue";
import { Bot, Check, LoaderCircle, X } from "@lucide/vue";

import { t } from "@/services/i18n";
import { useAiConversationStore } from "@/stores/aiConversation";
import { useAiRuntimeStore } from "@/stores/aiRuntime";
import { useAiStore } from "@/stores/ai";
import { useUiStore } from "@/stores/ui";
import Button from "@/ui/components/Button.vue";

const aiStore = useAiStore();
const uiStore = useUiStore();
const conversationStore = useAiConversationStore();
const runtimeStore = useAiRuntimeStore();

const triggerAriaLabel = computed(() => {
  if (runtimeStore.activeTriggerState === "running") {
    return t("ai.trigger.running");
  }

  if (runtimeStore.activeTriggerState === "success") {
    return t("ai.trigger.success");
  }

  if (runtimeStore.activeTriggerState === "error") {
    return t("ai.trigger.error");
  }

  return t("ai.trigger.open");
});

const iconComponent = computed(() => {
  if (runtimeStore.activeTriggerState === "running") {
    return LoaderCircle;
  }

  if (runtimeStore.activeTriggerState === "success") {
    return Check;
  }

  if (runtimeStore.activeTriggerState === "error") {
    return X;
  }

  return Bot;
});

async function handleClick() {
  if (!aiStore.isConfigured || !conversationStore.supported) {
    return;
  }

  await runtimeStore.ensureEventListener();
  await conversationStore.ensureActiveFileConversations();
  uiStore.setAiPanelOpen(true);
}
</script>

<template>
  <Button
    variant="secondary"
    size="sm"
    class="ai-trigger-button"
    :data-state="runtimeStore.activeTriggerState"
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
          :key="runtimeStore.activeTriggerState"
          class="h-4 w-4"
          :class="{ 'animate-spin': runtimeStore.activeTriggerState === 'running' }"
        />
      </Transition>
    </span>
    <span class="ai-trigger-button__label">{{ t("ai.label") }}</span>
  </Button>
</template>
