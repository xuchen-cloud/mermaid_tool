<script setup lang="ts">
import { computed, reactive, watch } from "vue";
import { ChevronsRight, LocateFixed } from "@lucide/vue";

import {
  mindmapInspectorLayouts,
  mindmapInspectorLineStylesByLayout,
  mindmapInspectorShapeIds
} from "@/mindmap/inspector.js";
import { mindmapThemePresetIds, mindmapThemePresets } from "@/mindmap/theme-presets";
import { t } from "@/services/i18n";
import type { MindmapInspectorSnapshot } from "@/types/workbench";
import AppScrollArea from "@/ui/components/AppScrollArea.vue";
import Button from "@/ui/components/Button.vue";
import ColorSwatchField from "@/ui/components/ColorSwatchField.vue";
import IconButton from "@/ui/components/IconButton.vue";
import InputField from "@/ui/components/InputField.vue";
import SelectField from "@/ui/components/SelectField.vue";

const props = defineProps<{
  snapshot: MindmapInspectorSnapshot;
  currentPreset: string;
}>();

const emit = defineEmits<{
  toggle: [];
  updateSection: [scope: "root" | "second" | "node" | "canvas", patch: Record<string, unknown>];
  updateLayout: [layout: string];
  applyPreset: [preset: string];
  resetPreset: [];
  toggleExpand: [];
  focusNode: [];
}>();

const form = reactive({
  fontSize: "",
  fontWeight: "normal",
  textColor: "#37352f",
  textAlign: "left",
  shape: "rectangle",
  fillColor: "#ffffff",
  borderColor: "#549688",
  borderWidth: "",
  borderRadius: "",
  lineColor: "#549688",
  lineWidth: "",
  lineStyle: "straight",
  marginX: "",
  marginY: "",
  backgroundColor: "#fafafa",
  layout: "mindMap"
});

const presetOptions = computed(() =>
  mindmapThemePresetIds.map((preset) => ({
    value: preset,
    label: t(mindmapThemePresets[preset].labelKey)
  }))
);

const layoutOptions = computed(() =>
  mindmapInspectorLayouts.map((layout) => ({
    value: layout,
    label: t(`mindmap.inspector.layout.${layout}`)
  }))
);

const shapeOptions = computed(() =>
  mindmapInspectorShapeIds.map((shape) => ({
    value: shape,
    label: t(`mindmap.inspector.shape.${shape}`)
  }))
);

const lineStyleOptions = computed(() => {
  const layout = props.snapshot.layout as keyof typeof mindmapInspectorLineStylesByLayout;
  return (mindmapInspectorLineStylesByLayout[layout] ?? []).map((lineStyle: string) => ({
    value: lineStyle,
    label: t(`mindmap.inspector.lineStyle.${lineStyle}`)
  }));
});

const activeScope = computed(() => props.snapshot.context.scope);
const activeThemeSection = computed(() => {
  if (activeScope.value === "root" || activeScope.value === "second" || activeScope.value === "node") {
    return props.snapshot.theme[activeScope.value] ?? {};
  }

  return null;
});

const showsSpacing = computed(() => activeScope.value === "second" || activeScope.value === "node");

watch(
  () => props.snapshot,
  (nextSnapshot) => {
    const themeSection =
      nextSnapshot.context.scope === "root" ||
      nextSnapshot.context.scope === "second" ||
      nextSnapshot.context.scope === "node"
        ? nextSnapshot.theme[nextSnapshot.context.scope]
        : null;

    form.fontSize = themeSection?.fontSize != null ? String(themeSection.fontSize) : "";
    form.fontWeight = String(themeSection?.fontWeight ?? "normal");
    form.textColor = String(themeSection?.color ?? "#37352f");
    form.textAlign = String(themeSection?.textAlign ?? "left");
    form.shape = String(themeSection?.shape ?? "rectangle");
    form.fillColor = String(themeSection?.fillColor ?? "#ffffff");
    form.borderColor = String(themeSection?.borderColor ?? "#549688");
    form.borderWidth = themeSection?.borderWidth != null ? String(themeSection.borderWidth) : "";
    form.borderRadius = themeSection?.borderRadius != null ? String(themeSection.borderRadius) : "";
    form.lineColor = String(themeSection?.lineColor ?? nextSnapshot.theme.lineColor ?? "#549688");
    form.lineWidth = themeSection?.lineWidth != null ? String(themeSection.lineWidth) : "";
    form.lineStyle = String(nextSnapshot.theme.lineStyle ?? "straight");
    form.marginX = themeSection?.marginX != null ? String(themeSection.marginX) : "";
    form.marginY = themeSection?.marginY != null ? String(themeSection.marginY) : "";
    form.backgroundColor = String(nextSnapshot.theme.backgroundColor ?? "#fafafa");
    form.layout = String(nextSnapshot.layout ?? "mindMap");
  },
  {
    deep: true,
    immediate: true
  }
);

function toNumber(value: string, fallback: number) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function emitScopePatch(patch: Record<string, unknown>) {
  if (activeScope.value !== "root" && activeScope.value !== "second" && activeScope.value !== "node") {
    return;
  }

  emit("updateSection", activeScope.value, patch);
}

function emitCanvasPatch(patch: Record<string, unknown>) {
  emit("updateSection", "canvas", patch);
}

function updateFontSize() {
  emitScopePatch({ fontSize: toNumber(form.fontSize, 14) });
}

function updateBorderWidth() {
  emitScopePatch({ borderWidth: toNumber(form.borderWidth, 0) });
}

function updateBorderRadius() {
  emitScopePatch({ borderRadius: toNumber(form.borderRadius, 0) });
}

function updateLineWidth() {
  emitScopePatch({ lineWidth: toNumber(form.lineWidth, 1) });
}

function updateMargins() {
  emitScopePatch({
    marginX: toNumber(form.marginX, 0),
    marginY: toNumber(form.marginY, 0)
  });
}

function updateLayout(value: string) {
  emit("updateLayout", value);
}

function updatePreset(value: string) {
  emit("applyPreset", value);
}
</script>

<template>
  <aside
    class="flex h-full shrink-0 flex-col border-l border-border bg-[color-mix(in_srgb,var(--color-bg-subtle)_74%,white)]"
  >
    <header class="flex h-11 items-center justify-between gap-3 border-b border-border px-3">
      <div class="min-w-0">
        <p class="text-caption uppercase tracking-[0.14em] text-text-soft">
          {{ t("mindmap.inspector.label") }}
        </p>
        <p class="truncate text-ui font-medium text-text">
          {{ t(snapshot.context.titleKey) }}
        </p>
      </div>

      <IconButton
        :label="t('mindmap.inspector.collapse')"
        @click="emit('toggle')"
      >
        <ChevronsRight class="h-4 w-4" />
      </IconButton>
    </header>

    <AppScrollArea
      root-class="min-h-0 flex-1"
      viewport-class="h-full"
      content-class="flex flex-col gap-4 p-4"
    >
      <div
        v-if="snapshot.context.helperKey"
        class="rounded-[var(--radius-8)] border border-border bg-bg px-3 py-2 text-body text-text-muted"
      >
        {{ t(snapshot.context.helperKey) }}
      </div>

      <template v-if="snapshot.context.scope === 'none'">
        <section class="rounded-[var(--radius-8)] border border-border bg-bg px-3 py-3">
          <div class="mb-3">
            <p class="text-ui font-medium text-text">{{ t("mindmap.inspector.theme.title") }}</p>
            <p class="text-ui text-text-soft">{{ t("mindmap.inspector.theme.description") }}</p>
          </div>

          <div class="space-y-3">
            <div>
              <p class="mb-1 text-caption uppercase tracking-[0.12em] text-text-soft">
                {{ t("mindmap.inspector.theme.preset") }}
              </p>
              <SelectField
                :model-value="currentPreset"
                :options="presetOptions"
                @update:model-value="updatePreset"
              />
            </div>

            <Button
              variant="subtle"
              size="sm"
              block
              @click="emit('resetPreset')"
            >
              {{ t("mindmap.inspector.theme.reset") }}
            </Button>
          </div>
        </section>

        <section class="rounded-[var(--radius-8)] border border-border bg-bg px-3 py-3">
          <div class="mb-3">
            <p class="text-ui font-medium text-text">{{ t("mindmap.inspector.layout.title") }}</p>
            <p class="text-ui text-text-soft">{{ t("mindmap.inspector.layout.description") }}</p>
          </div>

          <div class="space-y-3">
            <div>
              <p class="mb-1 text-caption uppercase tracking-[0.12em] text-text-soft">
                {{ t("mindmap.inspector.layout.label") }}
              </p>
              <SelectField
                v-model="form.layout"
                :options="layoutOptions"
                @update:model-value="updateLayout"
              />
            </div>

            <div>
              <p class="mb-1 text-caption uppercase tracking-[0.12em] text-text-soft">
                {{ t("mindmap.inspector.line.style") }}
              </p>
              <SelectField
                v-model="form.lineStyle"
                :options="lineStyleOptions"
                @update:model-value="emitCanvasPatch({ lineStyle: $event })"
              />
            </div>
          </div>
        </section>

        <section class="rounded-[var(--radius-8)] border border-border bg-bg px-3 py-3">
          <div class="mb-3">
            <p class="text-ui font-medium text-text">{{ t("mindmap.inspector.canvas.title") }}</p>
            <p class="text-ui text-text-soft">{{ t("mindmap.inspector.canvas.description") }}</p>
          </div>

          <div class="space-y-3">
            <div>
              <p class="mb-1 text-caption uppercase tracking-[0.12em] text-text-soft">
                {{ t("mindmap.inspector.canvas.background") }}
              </p>
              <ColorSwatchField
                v-model="form.backgroundColor"
                @update:model-value="emitCanvasPatch({ backgroundColor: $event })"
              />
            </div>

            <div>
              <p class="mb-1 text-caption uppercase tracking-[0.12em] text-text-soft">
                {{ t("mindmap.inspector.line.color") }}
              </p>
              <ColorSwatchField
                v-model="form.lineColor"
                @update:model-value="emitCanvasPatch({ lineColor: $event })"
              />
            </div>
          </div>
        </section>
      </template>

      <template v-else-if="snapshot.context.scope !== 'mixed' && activeThemeSection">
        <section class="rounded-[var(--radius-8)] border border-border bg-bg px-3 py-3">
          <div class="mb-3">
            <p class="text-ui font-medium text-text">{{ t("mindmap.inspector.text.title") }}</p>
            <p class="text-ui text-text-soft">{{ t("mindmap.inspector.text.description") }}</p>
          </div>

          <div class="grid grid-cols-2 gap-3">
            <div>
              <p class="mb-1 text-caption uppercase tracking-[0.12em] text-text-soft">
                {{ t("mindmap.inspector.text.fontSize") }}
              </p>
              <InputField
                v-model="form.fontSize"
                type="number"
                @blur="updateFontSize"
              />
            </div>

            <div>
              <p class="mb-1 text-caption uppercase tracking-[0.12em] text-text-soft">
                {{ t("mindmap.inspector.text.fontWeight") }}
              </p>
              <SelectField
                v-model="form.fontWeight"
                :options="[
                  { value: 'normal', label: t('mindmap.inspector.fontWeight.normal') },
                  { value: 'bold', label: t('mindmap.inspector.fontWeight.bold') }
                ]"
                @update:model-value="emitScopePatch({ fontWeight: $event })"
              />
            </div>

            <div class="col-span-2">
              <p class="mb-1 text-caption uppercase tracking-[0.12em] text-text-soft">
                {{ t("mindmap.inspector.text.color") }}
              </p>
              <ColorSwatchField
                v-model="form.textColor"
                @update:model-value="emitScopePatch({ color: $event })"
              />
            </div>

            <div class="col-span-2">
              <p class="mb-1 text-caption uppercase tracking-[0.12em] text-text-soft">
                {{ t("mindmap.inspector.text.align") }}
              </p>
              <SelectField
                v-model="form.textAlign"
                :options="[
                  { value: 'left', label: t('mindmap.inspector.align.left') },
                  { value: 'center', label: t('mindmap.inspector.align.center') },
                  { value: 'right', label: t('mindmap.inspector.align.right') }
                ]"
                @update:model-value="emitScopePatch({ textAlign: $event })"
              />
            </div>
          </div>
        </section>

        <section class="rounded-[var(--radius-8)] border border-border bg-bg px-3 py-3">
          <div class="mb-3">
            <p class="text-ui font-medium text-text">{{ t("mindmap.inspector.appearance.title") }}</p>
            <p class="text-ui text-text-soft">{{ t("mindmap.inspector.appearance.description") }}</p>
          </div>

          <div class="grid grid-cols-2 gap-3">
            <div class="col-span-2">
              <p class="mb-1 text-caption uppercase tracking-[0.12em] text-text-soft">
                {{ t("mindmap.inspector.appearance.shape") }}
              </p>
              <SelectField
                v-model="form.shape"
                :options="shapeOptions"
                @update:model-value="emitScopePatch({ shape: $event })"
              />
            </div>

            <div class="col-span-2">
              <p class="mb-1 text-caption uppercase tracking-[0.12em] text-text-soft">
                {{ t("mindmap.inspector.appearance.fill") }}
              </p>
              <ColorSwatchField
                v-model="form.fillColor"
                @update:model-value="emitScopePatch({ fillColor: $event })"
              />
            </div>

            <div class="col-span-2">
              <p class="mb-1 text-caption uppercase tracking-[0.12em] text-text-soft">
                {{ t("mindmap.inspector.appearance.borderColor") }}
              </p>
              <ColorSwatchField
                v-model="form.borderColor"
                @update:model-value="emitScopePatch({ borderColor: $event })"
              />
            </div>

            <div>
              <p class="mb-1 text-caption uppercase tracking-[0.12em] text-text-soft">
                {{ t("mindmap.inspector.appearance.borderWidth") }}
              </p>
              <InputField
                v-model="form.borderWidth"
                type="number"
                @blur="updateBorderWidth"
              />
            </div>

            <div>
              <p class="mb-1 text-caption uppercase tracking-[0.12em] text-text-soft">
                {{ t("mindmap.inspector.appearance.borderRadius") }}
              </p>
              <InputField
                v-model="form.borderRadius"
                type="number"
                @blur="updateBorderRadius"
              />
            </div>
          </div>
        </section>

        <section class="rounded-[var(--radius-8)] border border-border bg-bg px-3 py-3">
          <div class="mb-3">
            <p class="text-ui font-medium text-text">{{ t("mindmap.inspector.line.title") }}</p>
            <p class="text-ui text-text-soft">{{ t("mindmap.inspector.line.description") }}</p>
          </div>

          <div class="grid grid-cols-2 gap-3">
            <div class="col-span-2">
              <p class="mb-1 text-caption uppercase tracking-[0.12em] text-text-soft">
                {{ t("mindmap.inspector.line.color") }}
              </p>
              <ColorSwatchField
                v-model="form.lineColor"
                @update:model-value="emitScopePatch({ lineColor: $event })"
              />
            </div>

            <div>
              <p class="mb-1 text-caption uppercase tracking-[0.12em] text-text-soft">
                {{ t("mindmap.inspector.line.width") }}
              </p>
              <InputField
                v-model="form.lineWidth"
                type="number"
                @blur="updateLineWidth"
              />
            </div>

            <div>
              <p class="mb-1 text-caption uppercase tracking-[0.12em] text-text-soft">
                {{ t("mindmap.inspector.line.style") }}
              </p>
              <SelectField
                v-model="form.lineStyle"
                :options="lineStyleOptions"
                @update:model-value="emitCanvasPatch({ lineStyle: $event })"
              />
            </div>
          </div>
        </section>

        <section
          v-if="showsSpacing"
          class="rounded-[var(--radius-8)] border border-border bg-bg px-3 py-3"
        >
          <div class="mb-3">
            <p class="text-ui font-medium text-text">{{ t("mindmap.inspector.spacing.title") }}</p>
            <p class="text-ui text-text-soft">{{ t("mindmap.inspector.spacing.description") }}</p>
          </div>

          <div class="grid grid-cols-2 gap-3">
            <div>
              <p class="mb-1 text-caption uppercase tracking-[0.12em] text-text-soft">
                {{ t("mindmap.inspector.spacing.horizontal") }}
              </p>
              <InputField
                v-model="form.marginX"
                type="number"
                @blur="updateMargins"
              />
            </div>

            <div>
              <p class="mb-1 text-caption uppercase tracking-[0.12em] text-text-soft">
                {{ t("mindmap.inspector.spacing.vertical") }}
              </p>
              <InputField
                v-model="form.marginY"
                type="number"
                @blur="updateMargins"
              />
            </div>
          </div>
        </section>

        <section class="rounded-[var(--radius-8)] border border-border bg-bg px-3 py-3">
          <div class="mb-3">
            <p class="text-ui font-medium text-text">{{ t("mindmap.inspector.actions.title") }}</p>
            <p class="text-ui text-text-soft">{{ t("mindmap.inspector.actions.description") }}</p>
          </div>

          <div class="flex flex-wrap gap-2">
            <Button
              variant="subtle"
              size="sm"
              :disabled="!snapshot.context.canToggleExpand"
              @click="emit('toggleExpand')"
            >
              {{ snapshot.context.isExpanded ? t("mindmap.inspector.actions.collapse") : t("mindmap.inspector.actions.expand") }}
            </Button>

            <Button
              variant="subtle"
              size="sm"
              :disabled="!snapshot.context.canFocusNode"
              @click="emit('focusNode')"
            >
              <LocateFixed class="h-4 w-4" />
              {{ t("mindmap.inspector.actions.focus") }}
            </Button>
          </div>
        </section>
      </template>
    </AppScrollArea>
  </aside>
</template>
