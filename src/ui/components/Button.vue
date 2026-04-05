<script setup lang="ts">
import { computed } from "vue";

import { cn } from "@/ui/lib/cn";

const props = withDefaults(
  defineProps<{
    variant?: "primary" | "secondary" | "ghost" | "subtle" | "danger";
    size?: "sm" | "md";
    type?: "button" | "submit" | "reset";
    disabled?: boolean;
    block?: boolean;
  }>(),
  {
    variant: "secondary",
    size: "md",
    type: "button",
    disabled: false,
    block: false
  }
);

const classes = computed(() =>
  cn(
    "inline-flex items-center justify-center gap-2 rounded-[var(--radius-6)] border text-ui font-medium transition-[background-color,border-color,color,box-shadow,transform] duration-160 ease-[var(--ease-soft)] disabled:pointer-events-none",
    props.size === "sm" ? "h-7 px-2.5" : "h-8 px-3",
    props.block && "w-full",
    props.variant === "primary" &&
      "border-text bg-text text-bg hover:border-text hover:opacity-95 disabled:border-border-disabled disabled:bg-bg-disabled disabled:text-text-disabled",
    props.variant === "secondary" &&
      "border-border bg-bg text-text hover:border-border-strong hover:bg-bg-subtle disabled:border-border-disabled disabled:bg-bg-disabled disabled:text-text-disabled",
    props.variant === "ghost" &&
      "border-transparent bg-transparent text-text-muted hover:bg-bg-hover hover:text-text disabled:border-transparent disabled:bg-transparent disabled:text-text-disabled",
    props.variant === "subtle" &&
      "border-transparent bg-bg-muted text-text-muted hover:bg-bg-hover hover:text-text disabled:border-transparent disabled:bg-bg-disabled disabled:text-text-disabled",
    props.variant === "danger" &&
      "border-transparent bg-transparent text-danger hover:bg-[color-mix(in_srgb,var(--color-danger)_9%,transparent)] disabled:border-transparent disabled:bg-transparent disabled:text-text-disabled"
  )
);
</script>

<template>
  <button
    :class="classes"
    :type="type"
    :disabled="disabled"
  >
    <slot />
  </button>
</template>
