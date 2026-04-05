<script setup lang="ts">
import {
  DialogContent,
  DialogOverlay,
  DialogPortal,
  DialogRoot,
  DialogTitle
} from "reka-ui";

const open = defineModel<boolean>({
  default: false
});

defineProps<{
  title: string;
  description?: string;
}>();
</script>

<template>
  <DialogRoot v-model:open="open">
    <DialogPortal>
      <DialogOverlay
        class="fixed inset-0 z-40 bg-[var(--color-overlay)] transition-opacity duration-160 ease-[var(--ease-soft)] data-[state=closed]:opacity-0 data-[state=open]:opacity-100"
      />
      <DialogContent
        class="fixed inset-y-4 right-4 z-50 flex w-[min(460px,calc(100vw-2rem))] flex-col overflow-hidden rounded-[var(--radius-12)] border border-border bg-bg shadow-md transition-[opacity,transform] duration-160 ease-[var(--ease-decel)] data-[state=closed]:translate-y-1 data-[state=closed]:opacity-0 data-[state=open]:translate-y-0 data-[state=open]:opacity-100"
      >
        <header class="border-b border-border px-5 py-4">
          <p
            v-if="description"
            class="mb-1 text-caption uppercase tracking-[0.14em] text-text-soft"
          >
            {{ description }}
          </p>
          <DialogTitle class="text-title font-medium text-text">
            {{ title }}
          </DialogTitle>
        </header>
        <div class="min-h-0 flex-1">
          <slot />
        </div>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
