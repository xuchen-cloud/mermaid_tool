<script setup lang="ts">
import {
  SelectContent,
  SelectIcon,
  SelectItem,
  SelectItemIndicator,
  SelectItemText,
  SelectPortal,
  SelectRoot,
  SelectTrigger,
  SelectValue,
  SelectViewport
} from "reka-ui";
import { Check, ChevronsUpDown } from "@lucide/vue";

export interface SelectOption {
  label: string;
  value: string;
}

const model = defineModel<string>({
  default: ""
});

defineProps<{
  options: SelectOption[];
  placeholder?: string;
}>();
</script>

<template>
  <SelectRoot v-model="model">
    <SelectTrigger
      class="inline-flex h-8 w-full items-center justify-between rounded-[var(--radius-6)] border border-border bg-bg px-3 text-left text-body text-text outline-none transition-[border-color,background-color] duration-160 ease-[var(--ease-soft)] hover:bg-bg-subtle"
    >
      <SelectValue :placeholder="placeholder ?? 'Select'" />
      <SelectIcon class="text-text-soft">
        <ChevronsUpDown class="h-3.5 w-3.5" />
      </SelectIcon>
    </SelectTrigger>

    <SelectPortal>
      <SelectContent
        position="popper"
        class="z-50 overflow-hidden rounded-[var(--radius-8)] border border-border bg-bg p-1 shadow-md"
      >
        <SelectViewport class="flex min-w-[180px] flex-col gap-0.5">
          <SelectItem
            v-for="option in options"
            :key="option.value"
            :value="option.value"
            class="relative flex h-7 cursor-default items-center rounded-[var(--radius-6)] px-8 text-ui text-text-muted outline-none transition-[background-color,color] duration-120 ease-[var(--ease-soft)] data-[highlighted]:bg-bg-hover data-[highlighted]:text-text"
          >
            <span class="absolute left-2 inline-flex h-4 w-4 items-center justify-center text-accent">
              <SelectItemIndicator>
                <Check class="h-3.5 w-3.5" />
              </SelectItemIndicator>
            </span>
            <SelectItemText>{{ option.label }}</SelectItemText>
          </SelectItem>
        </SelectViewport>
      </SelectContent>
    </SelectPortal>
  </SelectRoot>
</template>
