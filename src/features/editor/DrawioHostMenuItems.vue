<script setup lang="ts">
import {
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger
} from "reka-ui";
import { Check, ChevronRight } from "@lucide/vue";

import type { DrawioHostMenuActionNode, DrawioHostMenuNode } from "@/types/drawio";

defineOptions({
  name: "DrawioHostMenuItems"
});

const props = defineProps<{
  items: DrawioHostMenuNode[];
}>();

const emit = defineEmits<{
  (event: "select", commandId: string): void;
}>();

const menuItemClass =
  "flex h-7 items-center gap-2 rounded-[var(--radius-6)] px-2.5 text-ui text-text-muted outline-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 data-[highlighted]:bg-bg-hover data-[highlighted]:text-text";
const submenuTriggerClass =
  "flex h-7 items-center justify-between gap-2 rounded-[var(--radius-6)] px-2.5 text-ui text-text-muted outline-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 data-[state=open]:bg-bg-hover data-[state=open]:text-text data-[highlighted]:bg-bg-hover data-[highlighted]:text-text";
const submenuContentClass =
  "z-50 min-w-[220px] rounded-[var(--radius-8)] border border-border bg-bg p-1 shadow-md";

function handleSelect(item: DrawioHostMenuActionNode) {
  if (!item.enabled || !item.commandId) {
    return;
  }

  emit("select", item.commandId);
}
</script>

<template>
  <template
    v-for="(item, index) in props.items"
    :key="
      item.kind === 'submenu'
        ? `${item.kind}-${item.label}-${index}`
        : item.kind === 'item'
          ? `${item.kind}-${item.commandId ?? item.label}-${index}`
          : `${item.kind}-${index}`
    "
  >
    <DropdownMenuSeparator
      v-if="item.kind === 'separator'"
      class="my-1 h-px bg-border"
    />

    <DropdownMenuSub v-else-if="item.kind === 'submenu'">
      <DropdownMenuSubTrigger
        :class="submenuTriggerClass"
        :disabled="!item.enabled"
      >
        <span class="flex min-w-0 items-center gap-2">
          <span class="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center" />
          <span class="truncate">{{ item.label }}</span>
        </span>
        <span class="ml-4 inline-flex shrink-0 items-center gap-2 text-text-soft">
          <span
            v-if="item.shortcut"
            class="text-[11px] tracking-[0.02em]"
          >
            {{ item.shortcut }}
          </span>
          <ChevronRight class="h-3.5 w-3.5" />
        </span>
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent
        :side-offset="8"
        :class="submenuContentClass"
      >
        <DrawioHostMenuItems
          :items="item.children"
          @select="emit('select', $event)"
        />
      </DropdownMenuSubContent>
    </DropdownMenuSub>

    <DropdownMenuItem
      v-else
      :class="menuItemClass"
      :disabled="!item.enabled || !item.commandId"
      @select="handleSelect(item)"
    >
      <span class="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center">
        <Check
          v-if="item.checked"
          class="h-3.5 w-3.5"
        />
      </span>
      <span class="min-w-0 flex-1 truncate">{{ item.label }}</span>
      <span
        v-if="item.shortcut"
        class="ml-4 inline-flex shrink-0 text-[11px] tracking-[0.02em] text-text-soft"
      >
        {{ item.shortcut }}
      </span>
    </DropdownMenuItem>
  </template>
</template>
