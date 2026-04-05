<script setup lang="ts">
import { computed } from "vue";

import { cn } from "@/ui/lib/cn";

const props = withDefaults(
  defineProps<{
    label: string;
    mode?: "toggle" | "resize";
    edge?: "left" | "right" | "center";
    active?: boolean;
    lineOffset?: number;
    hitAreaWidth?: number | null;
  }>(),
  {
    mode: "toggle",
    edge: "left",
    active: false,
    lineOffset: 0,
    hitAreaWidth: null
  }
);

const emit = defineEmits<{
  click: [];
  pointerdown: [event: PointerEvent];
}>();

const classes = computed(() =>
  cn(
    "split-pane-handle group",
    props.mode === "resize" ? "cursor-col-resize" : "cursor-pointer"
  )
);

const lineClasses = computed(() =>
  cn(
    "split-pane-handle__line",
    props.edge === "center"
      ? "split-pane-handle__line-center"
      : props.edge === "right"
        ? "split-pane-handle__line-right"
        : "split-pane-handle__line-left"
      )
);

const cssVars = computed(() => ({
  "--split-pane-handle-line-offset": `${props.lineOffset}px`,
  ...(props.hitAreaWidth != null ? { "--split-pane-handle-hit-area-current": `${props.hitAreaWidth}px` } : {})
}));
</script>

<template>
  <button
    type="button"
    :class="classes"
    :aria-label="label"
    :data-active="String(active)"
    :data-edge="edge"
    :data-mode="mode"
    :style="cssVars"
    @click="emit('click')"
    @pointerdown.prevent="emit('pointerdown', $event)"
  >
    <span :class="lineClasses" />
  </button>
</template>
