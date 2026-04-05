<script setup lang="ts">
import { SearchSlash, ZoomIn, ZoomOut } from "@lucide/vue";

import IconButton from "@/ui/components/IconButton.vue";

withDefaults(
  defineProps<{
    zoomOutLabel: string;
    zoomFitLabel: string;
    zoomInLabel: string;
    disabled?: boolean;
  }>(),
  {
    disabled: false
  }
);

const emit = defineEmits<{
  (event: "zoom-out"): void;
  (event: "zoom-fit"): void;
  (event: "zoom-in"): void;
}>();
</script>

<template>
  <div class="flex items-center gap-1 rounded-[var(--radius-6)] border border-border bg-bg px-1 py-1">
    <slot name="prefix" />
    <IconButton
      :label="zoomOutLabel"
      :disabled="disabled"
      @click="emit('zoom-out')"
    >
      <ZoomOut class="h-4 w-4" />
    </IconButton>
    <IconButton
      :label="zoomFitLabel"
      :disabled="disabled"
      @click="emit('zoom-fit')"
    >
      <SearchSlash class="h-4 w-4" />
    </IconButton>
    <IconButton
      :label="zoomInLabel"
      :disabled="disabled"
      @click="emit('zoom-in')"
    >
      <ZoomIn class="h-4 w-4" />
    </IconButton>
  </div>
</template>
