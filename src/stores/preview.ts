import { ref } from "vue";
import { defineStore } from "pinia";

import { renderMermaidSvg, extractSvgDimensions } from "@/services/mermaidRenderer";
import { resolveMermaidSourceDocument } from "@/services/previewSourceMap";
import type {
  PreviewCompareItemState,
  PreviewCompareState,
  PreviewDimensions,
  PreviewSourceSelection,
  PreviewViewportState
} from "@/types/workbench";

const defaultDimensions: PreviewDimensions = {
  width: 1200,
  height: 800
};

const defaultMinScale = 0.3;
const defaultMaxScale = 2.5;
const defaultPreviewBackground = "#f5f5f4";

function createCompareItemState(): PreviewCompareItemState {
  return {
    svg: "",
    error: "",
    backgroundColor: defaultPreviewBackground,
    dimensions: { ...defaultDimensions },
    scale: 1,
    fitScale: 1,
    autoFit: true,
    minScale: defaultMinScale,
    maxScale: defaultMaxScale
  };
}

function createCompareState(): PreviewCompareState {
  return {
    active: false,
    layout: "rows",
    before: createCompareItemState(),
    after: createCompareItemState()
  };
}

function clampScale(nextScale: number, minScale = defaultMinScale, maxScale = defaultMaxScale) {
  return Math.min(maxScale, Math.max(minScale, Number(nextScale.toFixed(2))));
}

function chooseCompareLayout(before: PreviewDimensions, after: PreviewDimensions) {
  const beforeWide = before.width >= before.height;
  const afterWide = after.width >= after.height;
  return beforeWide && afterWide ? "rows" : "columns";
}

export const usePreviewStore = defineStore("preview", () => {
  const svg = ref("");
  const error = ref("");
  const rendering = ref(false);
  const previewBackground = ref(defaultPreviewBackground);
  const sourceMap = ref<any | null>(null);
  const dimensions = ref<PreviewDimensions>({ ...defaultDimensions });
  const viewport = ref<PreviewViewportState>({
    scale: 1,
    fitScale: 1,
    autoFit: true,
    minScale: defaultMinScale,
    maxScale: defaultMaxScale,
    highlightedLines: [],
    primaryHighlightedLine: null,
    activeSourceKey: null
  });
  const compare = ref<PreviewCompareState>(createCompareState());
  let renderSequence = 0;

  async function renderVariant(source: string, config: Record<string, unknown>) {
    const normalizedSource = String(source ?? "");
    if (!normalizedSource.trim()) {
      return {
        svg: "",
        error: "",
        previewBackground: defaultPreviewBackground,
        dimensions: { ...defaultDimensions }
      };
    }

    try {
      const result = await renderMermaidSvg(normalizedSource, config);
      return {
        svg: result.svg,
        error: "",
        previewBackground: result.previewBackground,
        dimensions: extractSvgDimensions(result.svg)
      };
    } catch (nextError) {
      return {
        svg: "",
        error: nextError instanceof Error ? nextError.message : String(nextError),
        previewBackground: defaultPreviewBackground,
        dimensions: { ...defaultDimensions }
      };
    }
  }

  async function renderMermaid(source: string, config: Record<string, unknown>) {
    const normalizedSource = String(source ?? "");
    const nextSequence = ++renderSequence;
    if (!normalizedSource.trim()) {
      clear();
      return;
    }

    rendering.value = true;
    error.value = "";
    clearSourceSelection();

    try {
      const result = await renderMermaidSvg(normalizedSource, config);
      if (nextSequence !== renderSequence) {
        return;
      }

      svg.value = result.svg;
      previewBackground.value = result.previewBackground;
      dimensions.value = extractSvgDimensions(result.svg);
      sourceMap.value = resolveMermaidSourceDocument(normalizedSource);
      compare.value = createCompareState();
    } catch (nextError) {
      if (nextSequence !== renderSequence) {
        return;
      }

      svg.value = "";
      error.value = nextError instanceof Error ? nextError.message : String(nextError);
      sourceMap.value = null;
      compare.value = createCompareState();
    } finally {
      if (nextSequence === renderSequence) {
        rendering.value = false;
      }
    }
  }

  async function renderMermaidCompare(
    beforeSource: string,
    afterSource: string,
    config: Record<string, unknown>
  ) {
    const nextSequence = ++renderSequence;
    rendering.value = true;
    error.value = "";
    clearSourceSelection();

    try {
      const previousCompare = compare.value.active ? compare.value : createCompareState();
      const [beforeResult, afterResult] = await Promise.all([
        renderVariant(beforeSource, config),
        renderVariant(afterSource, config)
      ]);

      if (nextSequence !== renderSequence) {
        return;
      }

      svg.value = afterResult.svg;
      error.value = "";
      previewBackground.value = afterResult.previewBackground;
      dimensions.value = { ...afterResult.dimensions };
      sourceMap.value = null;
      compare.value = {
        active: true,
        layout: chooseCompareLayout(beforeResult.dimensions, afterResult.dimensions),
        before: {
          ...previousCompare.before,
          svg: beforeResult.svg,
          error: beforeResult.error,
          backgroundColor: beforeResult.previewBackground,
          dimensions: { ...beforeResult.dimensions }
        },
        after: {
          ...previousCompare.after,
          svg: afterResult.svg,
          error: afterResult.error,
          backgroundColor: afterResult.previewBackground,
          dimensions: { ...afterResult.dimensions }
        }
      };
    } finally {
      if (nextSequence === renderSequence) {
        rendering.value = false;
      }
    }
  }

  function clear() {
    renderSequence += 1;
    svg.value = "";
    error.value = "";
    sourceMap.value = null;
    dimensions.value = { ...defaultDimensions };
    compare.value = createCompareState();
    clearSourceSelection();
  }

  function clearCompare() {
    compare.value = createCompareState();
  }

  function zoomIn() {
    setScale((viewport.value.autoFit ? viewport.value.fitScale : viewport.value.scale) + 0.1);
  }

  function zoomOut() {
    setScale((viewport.value.autoFit ? viewport.value.fitScale : viewport.value.scale) - 0.1);
  }

  function setScale(nextScale: number) {
    viewport.value.autoFit = false;
    viewport.value.scale = clampScale(
      nextScale,
      viewport.value.minScale,
      viewport.value.maxScale
    );
  }

  function fit() {
    viewport.value.autoFit = true;
    viewport.value.scale = viewport.value.fitScale;
  }

  function setFitScale(nextFitScale: number) {
    viewport.value.fitScale = nextFitScale;
    if (viewport.value.autoFit) {
      viewport.value.scale = nextFitScale;
    }
  }

  function setCompareScale(target: "before" | "after", nextScale: number) {
    const currentItem = compare.value[target];
    compare.value = {
      ...compare.value,
      [target]: {
        ...currentItem,
        autoFit: false,
        scale: clampScale(nextScale, currentItem.minScale, currentItem.maxScale)
      }
    };
  }

  function fitCompare(target: "before" | "after") {
    compare.value = {
      ...compare.value,
      [target]: {
        ...compare.value[target],
        autoFit: true,
        scale: 1
      }
    };
  }

  function setCompareFitScale(target: "before" | "after", nextFitScale: number) {
    const currentItem = compare.value[target];
    compare.value = {
      ...compare.value,
      [target]: {
        ...currentItem,
        fitScale: nextFitScale,
        scale: currentItem.autoFit ? nextFitScale : currentItem.scale
      }
    };
  }

  function clearSourceSelection() {
    viewport.value.highlightedLines = [];
    viewport.value.primaryHighlightedLine = null;
    viewport.value.activeSourceKey = null;
  }

  function applySourceSelection(
    selection: PreviewSourceSelection,
    activeSourceKey: string | null = null
  ) {
    viewport.value.highlightedLines = [...selection.lines];
    viewport.value.primaryHighlightedLine =
      selection.primaryLine ?? selection.lines[0] ?? null;
    viewport.value.activeSourceKey = activeSourceKey;
  }

  return {
    svg,
    error,
    rendering,
    previewBackground,
    sourceMap,
    dimensions,
    viewport,
    compare,
    renderMermaid,
    renderMermaidCompare,
    clear,
    clearCompare,
    zoomIn,
    zoomOut,
    setScale,
    fit,
    setFitScale,
    setCompareScale,
    fitCompare,
    setCompareFitScale,
    clearSourceSelection,
    applySourceSelection
  };
});
