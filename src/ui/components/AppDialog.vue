<script setup lang="ts">
import { X } from "@lucide/vue";
import {
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogOverlay,
  DialogPortal,
  DialogRoot,
  DialogTitle
} from "reka-ui";

import IconButton from "@/ui/components/IconButton.vue";

const open = defineModel<boolean>({
  default: false
});

withDefaults(
  defineProps<{
    kicker?: string;
    title: string;
    description?: string;
    widthClass?: string;
    contentClass?: string;
    showClose?: boolean;
    closeLabel?: string;
  }>(),
  {
    kicker: "",
    description: "",
    widthClass: "w-[min(720px,calc(100vw-2rem))]",
    contentClass: "",
    showClose: false,
    closeLabel: "Close"
  }
);
</script>

<template>
  <DialogRoot v-model:open="open">
    <DialogPortal>
      <DialogOverlay
        class="fixed inset-0 z-40 bg-[var(--color-overlay)] transition-opacity duration-160 ease-[var(--ease-soft)] data-[state=closed]:opacity-0 data-[state=open]:opacity-100"
      />
      <DialogContent
        :class="[
          'fixed left-1/2 top-1/2 z-50 flex max-h-[calc(100vh-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-[var(--radius-12)] border border-border bg-bg shadow-md transition-[opacity,transform] duration-160 ease-[var(--ease-decel)] data-[state=closed]:scale-[0.985] data-[state=closed]:opacity-0 data-[state=open]:scale-100 data-[state=open]:opacity-100',
          widthClass,
          contentClass
        ]"
      >
        <header class="border-b border-border px-5 py-4">
          <div class="flex items-start justify-between gap-4">
            <div class="min-w-0 flex-1">
              <p
                v-if="kicker"
                class="mb-1 text-caption uppercase tracking-[0.14em] text-text-soft"
              >
                {{ kicker }}
              </p>
              <DialogTitle class="text-title font-medium text-text">
                {{ title }}
              </DialogTitle>
              <DialogDescription
                v-if="description"
                class="mt-1 text-ui text-text-muted"
              >
                {{ description }}
              </DialogDescription>
            </div>

            <DialogClose
              v-if="showClose"
              as-child
            >
              <IconButton
                :label="closeLabel"
                size="md"
              >
                <X class="h-4 w-4" />
              </IconButton>
            </DialogClose>
          </div>
        </header>
        <div class="min-h-0 flex-1">
          <slot />
        </div>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
