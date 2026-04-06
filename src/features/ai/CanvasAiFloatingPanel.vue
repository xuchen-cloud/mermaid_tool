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
  <div class="pointer-events-none absolute inset-0 z-30">
    <div class="pointer-events-auto absolute right-4 top-4">
      <AiConversationPanel mode="floating" />
    </div>
  </div>
</template>
