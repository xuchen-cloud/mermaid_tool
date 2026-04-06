<script setup lang="ts">
import { cn } from "@/ui/lib/cn";

const model = defineModel<string | number>({
  default: ""
});

withDefaults(
  defineProps<{
    placeholder?: string;
    disabled?: boolean;
    class?: string;
    type?: string;
  }>(),
  {
    placeholder: "",
    disabled: false,
    class: "",
    type: "text"
  }
);
</script>

<template>
  <input
    v-model="model"
    :type="type"
    :placeholder="placeholder"
    :disabled="disabled"
    :class="
      cn(
        'h-8 w-full rounded-[var(--radius-6)] border border-border bg-bg px-3 text-body text-text placeholder:text-text-soft focus:border-border-strong',
        $props.class
      )
    "
  />
</template>
