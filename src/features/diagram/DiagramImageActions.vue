<script setup lang="ts">
import type { Component, PropType } from "vue";
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRoot,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from "reka-ui";
import { Copy, Download } from "@lucide/vue";

import { t } from "@/services/i18n";
import Button from "@/ui/components/Button.vue";

type DiagramExportMenuItem = {
  key: string;
  label: string;
  icon?: Component | null;
  disabled?: boolean;
};

const props = defineProps({
  copyDisabled: {
    type: Boolean,
    default: false
  },
  exportDisabled: {
    type: Boolean,
    default: false
  },
  commonItems: {
    type: Array as PropType<DiagramExportMenuItem[]>,
    default: () => []
  },
  extraItems: {
    type: Array as PropType<DiagramExportMenuItem[]>,
    default: () => []
  }
});

const emit = defineEmits<{
  (event: "copy"): void;
  (event: "export", key: string): void;
}>();

function handleExport(key: string) {
  emit("export", key);
}
</script>

<template>
  <Button
    variant="ghost"
    size="sm"
    :disabled="copyDisabled"
    @click="emit('copy')"
  >
    <Copy class="h-4 w-4" />
    {{ t("preview.copyImage") }}
  </Button>

  <DropdownMenuRoot>
    <DropdownMenuTrigger as-child>
      <Button
        variant="ghost"
        size="sm"
        :disabled="exportDisabled"
      >
        <Download class="h-4 w-4" />
        {{ t("preview.export") }}
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent
      class="z-50 min-w-[160px] rounded-[var(--radius-8)] border border-border bg-bg p-1 shadow-md"
    >
      <DropdownMenuItem
        v-for="item in commonItems"
        :key="item.key"
        class="flex h-7 items-center gap-2 rounded-[var(--radius-6)] px-2.5 text-ui text-text-muted outline-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 data-[highlighted]:bg-bg-hover data-[highlighted]:text-text"
        :disabled="item.disabled"
        @select="handleExport(item.key)"
      >
        <component
          :is="item.icon"
          v-if="item.icon"
          class="h-3.5 w-3.5"
        />
        {{ item.label }}
      </DropdownMenuItem>

      <DropdownMenuSeparator
        v-if="extraItems.length"
        class="my-1 h-px bg-border"
      />

      <DropdownMenuItem
        v-for="item in extraItems"
        :key="item.key"
        class="flex h-7 items-center gap-2 rounded-[var(--radius-6)] px-2.5 text-ui text-text-muted outline-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 data-[highlighted]:bg-bg-hover data-[highlighted]:text-text"
        :disabled="item.disabled"
        @select="handleExport(item.key)"
      >
        <component
          :is="item.icon"
          v-if="item.icon"
          class="h-3.5 w-3.5"
        />
        {{ item.label }}
      </DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenuRoot>
</template>
