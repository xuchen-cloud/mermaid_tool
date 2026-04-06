<script setup lang="ts">
import { computed } from "vue";

import { cn } from "@/ui/lib/cn";

const props = withDefaults(
  defineProps<{
    label: string;
    mode?: "toggle" | "resize";
    edge?: "left" | "right" | "center";
    positionMode?: "relative" | "absolute";
    active?: boolean;
    lineOffset?: number;
    hitAreaWidth?: number | null;
  }>(),
  {
    mode: "toggle",
    edge: "left",
    positionMode: "relative",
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
    "group relative z-20 block h-full self-stretch border-0 bg-transparent p-0 text-inherit touch-none focus-visible:shadow-none",
    props.mode === "resize" ? "cursor-col-resize" : "cursor-pointer"
  )
);

const lineClasses = computed(() =>
  cn(
    "absolute top-0 bottom-0 rounded-full bg-[color-mix(in_srgb,var(--color-border-strong)_92%,transparent)] transition-[background-color,width] duration-160 ease-[var(--ease-soft)] [width:var(--split-handle-line-width)] group-hover:bg-accent group-hover:[width:var(--split-handle-line-width-active)] group-focus-visible:bg-accent group-focus-visible:[width:var(--split-handle-line-width-active)]",
    props.active && "bg-accent [width:var(--split-handle-line-width-active)]",
    props.edge === "center"
      ? "left-1/2 -translate-x-1/2"
      : props.edge === "right"
        ? "right-[var(--split-pane-handle-line-offset)]"
        : "left-[var(--split-pane-handle-line-offset)]"
      )
);

const cssVars = computed(() => ({
  position: props.positionMode,
  "--split-pane-handle-line-offset": `${props.lineOffset}px`,
  ...(props.hitAreaWidth != null ? { "--split-pane-handle-hit-area-current": `${props.hitAreaWidth}px` } : {}),
  width: `var(--split-pane-handle-hit-area-current, var(--split-handle-hit-area))`,
  minWidth: `var(--split-pane-handle-hit-area-current, var(--split-handle-hit-area))`,
  transform:
    props.edge === "center"
      ? "translateX(calc(var(--split-pane-handle-hit-area-current, var(--split-handle-hit-area)) * -0.5))"
      : props.edge === "right"
        ? "translateX(calc(var(--split-pane-handle-hit-area-current, var(--split-handle-hit-area)) * -1))"
        : undefined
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
