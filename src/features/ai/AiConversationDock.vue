<script setup lang="ts">
import { onMounted } from "vue";

import AiConversationPanel from "@/features/ai/AiConversationPanel.vue";
import { useAiConversationStore } from "@/stores/aiConversation";
import { useAiRuntimeStore } from "@/stores/aiRuntime";

const conversationStore = useAiConversationStore();
const runtimeStore = useAiRuntimeStore();

onMounted(() => {
  void runtimeStore.ensureEventListener();
  void conversationStore.ensureActiveFileConversations();
});
</script>

<template>
  <aside class="flex min-h-0 min-w-0 border-l border-border bg-bg">
    <AiConversationPanel mode="dock" />
  </aside>
</template>
