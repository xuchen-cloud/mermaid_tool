<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";

import { createCodeEditorAdapter } from "@/editor/cm-editor.js";
import { currentLanguage, t } from "@/services/i18n";
import { useAiStore } from "@/stores/ai";
import { useDocumentStore } from "@/stores/document";
import { useEditorStore } from "@/stores/editor";
import { usePreviewStore } from "@/stores/preview";

const host = ref<HTMLElement | null>(null);
const aiStore = useAiStore();
const documentStore = useDocumentStore();
const editorStore = useEditorStore();
const previewStore = usePreviewStore();

let editorAdapter:
  | ReturnType<typeof createCodeEditorAdapter>
  | null = null;
let suppressUpdate = false;
let unregisterMermaidAdapter: (() => void) | null = null;

const displayedSource = computed(() => aiStore.mermaidDisplayedSource);
const isEditable = computed(() => !aiStore.mermaidSession.generating);
const placeholderText = computed(() => {
  currentLanguage.value;
  return t("editor.placeholder.mermaid");
});

function applyDecorations() {
  editorAdapter?.setDecorations({
    diffModel: aiStore.mermaidDiffModel,
    highlightedLines: previewStore.viewport.highlightedLines,
    primaryHighlightedLine: previewStore.viewport.primaryHighlightedLine
  });
}

function createEditor() {
  if (!host.value) {
    return;
  }

  editorAdapter = createCodeEditorAdapter(host.value, {
    initialValue: displayedSource.value,
    fontSize: editorStore.fontSize,
    editable: isEditable.value,
    placeholder: placeholderText.value,
    onChange(nextValue: string) {
      if (suppressUpdate) {
        return;
      }

      if (aiStore.isMermaidSourceControlledByAi && documentStore.isMermaidDocument) {
        aiStore.handleMermaidDraftChange(nextValue);
        applyDecorations();
        return;
      }

      documentStore.updateSource(nextValue);
      applyDecorations();
    },
    onSelectionChange(selection: { start: number; end: number }) {
      editorStore.setSelection(selection);
    },
    onKeydown(event: KeyboardEvent) {
      if (!(event.metaKey || event.ctrlKey)) {
        return;
      }

      if (event.key === "=" || event.key === "+") {
        event.preventDefault();
        editorStore.setFontSize(editorStore.fontSize + 1);
        return;
      }

      if (event.key === "-") {
        event.preventDefault();
        editorStore.setFontSize(editorStore.fontSize - 1);
        return;
      }

      if (event.key === "0") {
        event.preventDefault();
        editorStore.setFontSize(14);
      }
    }
  });

  unregisterMermaidAdapter = editorStore.registerMermaidEditorAdapter(editorAdapter);
  applyDecorations();
}

onMounted(createEditor);

onBeforeUnmount(() => {
  unregisterMermaidAdapter?.();
  unregisterMermaidAdapter = null;
  editorAdapter?.destroy();
  editorAdapter = null;
});

watch(
  displayedSource,
  (nextValue) => {
    if (!editorAdapter || nextValue === editorAdapter.getValue()) {
      return;
    }

    suppressUpdate = true;
    editorAdapter.setValue(nextValue, { silent: true });
    suppressUpdate = false;
    applyDecorations();
  }
);

watch(
  () => editorStore.fontSize,
  (nextFontSize) => {
    editorAdapter?.setFontSize(nextFontSize);
  }
);

watch(
  placeholderText,
  (nextPlaceholder) => {
    editorAdapter?.setPlaceholder(nextPlaceholder);
  }
);

watch(
  isEditable,
  (nextEditable) => {
    editorAdapter?.setEditable(nextEditable);
  }
);

watch(
  () => [
    aiStore.mermaidDiffModel,
    previewStore.viewport.highlightedLines.join(","),
    previewStore.viewport.primaryHighlightedLine
  ],
  () => {
    applyDecorations();
  },
  { immediate: true }
);
</script>

<template>
  <div
    ref="host"
    class="code-editor-host h-full min-h-0"
  />
</template>
