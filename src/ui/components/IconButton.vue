<script setup lang="ts">
import { computed } from "vue";

import { cn } from "@/ui/lib/cn";

const props = withDefaults(
  defineProps<{
    size?: "sm" | "md";
    active?: boolean;
    disabled?: boolean;
    label: string;
  }>(),
  {
    size: "sm",
    active: false,
    disabled: false
  }
);

const classes = computed(() =>
  cn(
    "inline-flex shrink-0 items-center justify-center rounded-[var(--radius-6)] border border-transparent bg-transparent text-text-muted transition-[background-color,border-color,color,box-shadow] duration-160 ease-[var(--ease-soft)] hover:bg-bg-hover hover:text-text disabled:pointer-events-none disabled:border-transparent disabled:bg-transparent disabled:text-text-disabled",
    props.size === "sm" ? "h-7 w-7" : "h-8 w-8",
    props.active &&
      "border-border bg-bg-muted text-text hover:border-border-strong hover:bg-bg-active"
  )
);
</script>

<template>
  <button
    :class="classes"
    type="button"
    :aria-label="label"
    :disabled="disabled"
  >
    <slot />
  </button>
</template>
