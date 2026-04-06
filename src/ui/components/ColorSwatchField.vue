<script setup lang="ts">
import InputField from "@/ui/components/InputField.vue";

const model = defineModel<string>({
  default: "#549688"
});

withDefaults(
  defineProps<{
    disabled?: boolean;
  }>(),
  {
    disabled: false
  }
);

function normalizeHex(value: string) {
  const normalized = String(value ?? "").trim();
  return /^#([\da-f]{3}|[\da-f]{6})$/i.test(normalized) ? normalized : "#549688";
}
</script>

<template>
  <div class="flex items-center gap-2">
    <label
      class="flex h-8 w-10 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-[var(--radius-6)] border border-border bg-bg-subtle"
      :class="{ 'cursor-not-allowed opacity-60': disabled }"
    >
      <input
        :value="normalizeHex(model)"
        type="color"
        class="h-10 w-12 cursor-pointer border-0 bg-transparent p-0"
        :disabled="disabled"
        @input="model = ($event.target as HTMLInputElement).value"
      >
    </label>

    <InputField
      v-model="model"
      :disabled="disabled"
      placeholder="#549688"
      class="font-mono text-ui tracking-[0.02em]"
    />
  </div>
</template>
