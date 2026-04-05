<script setup lang="ts">
import { computed } from "vue";

import { cn } from "@/ui/lib/cn";
import type { StatusTone } from "@/types/workbench";

const props = defineProps<{
  tone: StatusTone;
}>();

const classes = computed(() =>
  cn(
    "inline-flex h-6 items-center rounded-full px-2.5 text-caption font-medium",
    props.tone === "idle" && "bg-bg-muted text-text-muted",
    props.tone === "success" &&
      "bg-[color-mix(in_srgb,var(--color-success)_10%,transparent)] text-success",
    props.tone === "warning" &&
      "bg-[color-mix(in_srgb,var(--color-warning)_12%,transparent)] text-warning",
    props.tone === "error" &&
      "bg-[color-mix(in_srgb,var(--color-danger)_10%,transparent)] text-danger",
    props.tone === "rendering" &&
      "bg-[color-mix(in_srgb,var(--color-accent)_12%,transparent)] text-accent"
  )
);
</script>

<template>
  <span :class="classes">
    <slot />
  </span>
</template>
