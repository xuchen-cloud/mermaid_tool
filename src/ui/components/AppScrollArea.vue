<script setup lang="ts">
import {
  ScrollAreaRoot,
  ScrollAreaScrollbar,
  ScrollAreaThumb,
  ScrollAreaViewport
} from "reka-ui";

import { cn } from "@/ui/lib/cn";

withDefaults(
  defineProps<{
    rootClass?: string;
    viewportClass?: string;
    contentClass?: string;
    horizontal?: boolean;
  }>(),
  {
    rootClass: "",
    viewportClass: "",
    contentClass: "",
    horizontal: false
  }
);
</script>

<template>
  <ScrollAreaRoot :class="cn('min-h-0', rootClass)">
    <ScrollAreaViewport :class="cn('h-full w-full scrollbar-subtle', viewportClass)">
      <div :class="contentClass">
        <slot />
      </div>
    </ScrollAreaViewport>
    <ScrollAreaScrollbar
      orientation="vertical"
      class="flex w-2.5 touch-none bg-transparent p-0.5"
    >
      <ScrollAreaThumb
        class="scrollbar-thumb-subtle relative flex-1 rounded-full transition-colors duration-120 ease-[var(--ease-soft)]"
      />
    </ScrollAreaScrollbar>
    <ScrollAreaScrollbar
      v-if="horizontal"
      orientation="horizontal"
      class="flex h-2.5 touch-none bg-transparent p-0.5"
    >
      <ScrollAreaThumb
        class="scrollbar-thumb-subtle relative flex-1 rounded-full transition-colors duration-120 ease-[var(--ease-soft)]"
      />
    </ScrollAreaScrollbar>
  </ScrollAreaRoot>
</template>
