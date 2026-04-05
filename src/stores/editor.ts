import { computed, shallowRef, ref } from "vue";
import { defineStore } from "pinia";

import { loadEditorFontSize, saveEditorFontSize } from "@/services/storage";
import { t } from "@/services/i18n";
import type { EditorSelection } from "@/types/workbench";

export const useEditorStore = defineStore("editor", () => {
  const fontSize = ref(loadEditorFontSize());
  const selection = ref<EditorSelection>({
    start: 0,
    end: 0
  });
  const externalSessionFlusher = ref<null | (() => Promise<void> | void)>(null);
  const mermaidEditorAdapter = shallowRef<any | null>(null);
  const drawioHost = shallowRef<any | null>(null);
  const mindmapHost = shallowRef<any | null>(null);

  const cursorLabel = computed(() => {
    return t("cursor.position", {
      line: selection.value.start,
      column: selection.value.end
    });
  });

  function setFontSize(nextFontSize: number) {
    fontSize.value = Math.max(12, Math.min(24, Math.round(nextFontSize)));
    saveEditorFontSize(fontSize.value);
  }

  function setSelection(nextSelection: EditorSelection) {
    selection.value = nextSelection;
  }

  function registerExternalSession(flusher: () => Promise<void> | void) {
    externalSessionFlusher.value = flusher;

    return () => {
      if (externalSessionFlusher.value === flusher) {
        externalSessionFlusher.value = null;
      }
    };
  }

  async function flushExternalSession() {
    await externalSessionFlusher.value?.();
  }

  function registerMermaidEditorAdapter(adapter: any) {
    mermaidEditorAdapter.value = adapter;

    return () => {
      if (mermaidEditorAdapter.value === adapter) {
        mermaidEditorAdapter.value = null;
      }
    };
  }

  function registerDrawioHost(nextHost: any) {
    drawioHost.value = nextHost;

    return () => {
      if (drawioHost.value === nextHost) {
        drawioHost.value = null;
      }
    };
  }

  function registerMindmapHost(nextHost: any) {
    mindmapHost.value = nextHost;

    return () => {
      if (mindmapHost.value === nextHost) {
        mindmapHost.value = null;
      }
    };
  }

  return {
    fontSize,
    selection,
    cursorLabel,
    mermaidEditorAdapter,
    drawioHost,
    mindmapHost,
    setFontSize,
    setSelection,
    registerExternalSession,
    flushExternalSession,
    registerMermaidEditorAdapter,
    registerDrawioHost,
    registerMindmapHost
  };
});
