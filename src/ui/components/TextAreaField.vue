<script setup lang="ts">
import { cn } from "@/ui/lib/cn";

const model = defineModel<string>({
  default: ""
});

withDefaults(
  defineProps<{
    placeholder?: string;
    disabled?: boolean;
    class?: string;
    rows?: number;
  }>(),
  {
    placeholder: "",
    disabled: false,
    class: "",
    rows: 5
  }
);
</script>

<template>
  <textarea
    v-model="model"
    :rows="rows"
    :placeholder="placeholder"
    :disabled="disabled"
    :class="
      cn(
        'min-h-24 w-full rounded-[var(--radius-6)] border border-border bg-bg px-3 py-2 text-body text-text placeholder:text-text-soft focus:border-border-strong',
        $props.class
      )
    "
  />
</template>
