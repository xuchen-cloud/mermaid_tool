<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";

import {
  annotatePreviewSourceMap,
  resolvePreviewSourceSelection
} from "@/services/previewSourceMap";
import { useEditorStore } from "@/stores/editor";
import type { PreviewSourceSelection } from "@/types/workbench";

const props = withDefaults(
  defineProps<{
    svgMarkup: string;
    backgroundColor: string;
    width: number;
    height: number;
    scale: number;
    fitScale: number;
    autoFit: boolean;
    minScale?: number;
    maxScale?: number;
    sourceMap?: any | null;
    selectionEnabled?: boolean;
    exportTarget?: string | null;
  }>(),
  {
    minScale: 0.3,
    maxScale: 2.5,
    sourceMap: null,
    selectionEnabled: false,
    exportTarget: null
  }
);

const emit = defineEmits<{
  (event: "set-scale", value: number): void;
  (event: "set-fit-scale", value: number): void;
  (event: "fit"): void;
  (
    event: "apply-selection",
    payload: {
      selection: PreviewSourceSelection;
      activeSourceKey: string | null;
    }
  ): void;
  (event: "clear-selection"): void;
}>();

const editorStore = useEditorStore();
const frameRef = ref<HTMLElement | null>(null);
const viewportRef = ref<HTMLElement | null>(null);
const svgHostRef = ref<HTMLElement | null>(null);
const pointerPanning = ref(false);
const hoverActive = ref(false);
const spacePressed = ref(false);
const lastPointer = ref({
  x: 0,
  y: 0
});
const pendingZoomAnchor = ref<{
  viewportX: number;
  viewportY: number;
  diagramX: number;
  diagramY: number;
} | null>(null);
const stageWidth = ref(0);
const stageHeight = ref(0);
const hostOffsetX = ref(0);
const hostOffsetY = ref(0);

const previewScale = computed(() => (props.autoFit ? props.fitScale : props.scale));
const scaledWidth = computed(() => Math.max(1, Math.round(props.width * previewScale.value)));
const scaledHeight = computed(() => Math.max(1, Math.round(props.height * previewScale.value)));

let resizeObserver: ResizeObserver | null = null;

function syncSvgDisplaySize() {
  const svgElement = svgHostRef.value?.querySelector("svg");
  if (!svgElement || !props.width || !props.height) {
    return;
  }

  svgElement.style.width = `${scaledWidth.value}px`;
  svgElement.style.maxWidth = "none";
  svgElement.style.height = `${scaledHeight.value}px`;
}

function syncFitScale() {
  const viewportElement = getViewportElement();
  if (!viewportElement || !props.width || !props.height) {
    return;
  }

  const paddingX = 48;
  const paddingY = 48;
  const availableWidth = Math.max(120, viewportElement.clientWidth - paddingX);
  const availableHeight = Math.max(120, viewportElement.clientHeight - paddingY);
  const widthFitScale = availableWidth / Math.max(1, props.width);
  const heightFitScale = availableHeight / Math.max(1, props.height);
  const fitScale = Math.min(
    props.maxScale,
    Math.max(props.minScale, Number(Math.min(widthFitScale, heightFitScale).toFixed(2)))
  );

  emit("set-fit-scale", fitScale);
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function resolveAnchoredAxisPosition(options: {
  centeredOffset: number;
  stageSize: number;
  scaledSize: number;
  viewportSize: number;
  viewportPoint: number;
  diagramPoint: number;
}) {
  const { centeredOffset, stageSize, scaledSize, viewportSize, viewportPoint, diagramPoint } = options;
  const maxHostOffset = Math.max(0, stageSize - scaledSize);
  const maxScroll = Math.max(0, stageSize - viewportSize);
  const desiredHostMinusScroll = viewportPoint - diagramPoint;
  const minHostOffset = Math.max(0, desiredHostMinusScroll);
  const maxFeasibleHostOffset = Math.min(maxHostOffset, desiredHostMinusScroll + maxScroll);
  const hostOffset = minHostOffset <= maxFeasibleHostOffset
    ? clamp(centeredOffset, minHostOffset, maxFeasibleHostOffset)
    : clamp(centeredOffset, 0, maxHostOffset);

  return {
    hostOffset,
    scroll: clamp(hostOffset - desiredHostMinusScroll, 0, maxScroll)
  };
}

function syncStageLayout() {
  const viewportElement = getViewportElement();
  if (!viewportElement || !props.width || !props.height) {
    return;
  }

  const nextStageWidth = Math.max(viewportElement.clientWidth, scaledWidth.value);
  const nextStageHeight = Math.max(viewportElement.clientHeight, scaledHeight.value);
  const centeredOffsetX = Math.round((nextStageWidth - scaledWidth.value) / 2);
  const centeredOffsetY = Math.round((nextStageHeight - scaledHeight.value) / 2);

  stageWidth.value = nextStageWidth;
  stageHeight.value = nextStageHeight;

  if (!pendingZoomAnchor.value) {
    hostOffsetX.value = centeredOffsetX;
    hostOffsetY.value = centeredOffsetY;
    return;
  }

  const anchor = pendingZoomAnchor.value;
  const anchoredX = resolveAnchoredAxisPosition({
    centeredOffset: centeredOffsetX,
    stageSize: nextStageWidth,
    scaledSize: scaledWidth.value,
    viewportSize: viewportElement.clientWidth,
    viewportPoint: anchor.viewportX,
    diagramPoint: anchor.diagramX * previewScale.value
  });
  const anchoredY = resolveAnchoredAxisPosition({
    centeredOffset: centeredOffsetY,
    stageSize: nextStageHeight,
    scaledSize: scaledHeight.value,
    viewportSize: viewportElement.clientHeight,
    viewportPoint: anchor.viewportY,
    diagramPoint: anchor.diagramY * previewScale.value
  });

  hostOffsetX.value = anchoredX.hostOffset;
  hostOffsetY.value = anchoredY.hostOffset;
  viewportElement.scrollLeft = anchoredX.scroll;
  viewportElement.scrollTop = anchoredY.scroll;
  pendingZoomAnchor.value = null;
}

function isEditableTarget(target: EventTarget | null) {
  return target instanceof HTMLElement
    ? Boolean(target.closest("input,textarea,select,[contenteditable=true]"))
    : false;
}

function getViewportElement() {
  return viewportRef.value;
}

function handleKeydown(event: KeyboardEvent) {
  if (event.code === "Space" && !isEditableTarget(event.target)) {
    spacePressed.value = true;
    if (hoverActive.value || pointerPanning.value) {
      event.preventDefault();
    }
  }
}

function handleKeyup(event: KeyboardEvent) {
  if (event.code === "Space") {
    if (hoverActive.value || pointerPanning.value) {
      event.preventDefault();
    }
    spacePressed.value = false;
    pointerPanning.value = false;
    document.body.style.userSelect = "";
  }
}

function handlePointerDown(event: PointerEvent) {
  if (!spacePressed.value || !getViewportElement()) {
    return;
  }

  pointerPanning.value = true;
  lastPointer.value = {
    x: event.clientX,
    y: event.clientY
  };
  document.body.style.userSelect = "none";
  event.preventDefault();
}

function handlePointerMove(event: PointerEvent) {
  const viewportElement = getViewportElement();
  if (!pointerPanning.value || !viewportElement) {
    return;
  }

  viewportElement.scrollLeft -= event.clientX - lastPointer.value.x;
  viewportElement.scrollTop -= event.clientY - lastPointer.value.y;
  lastPointer.value = {
    x: event.clientX,
    y: event.clientY
  };
}

function stopPanning() {
  pointerPanning.value = false;
  document.body.style.userSelect = "";
}

function handleWheel(event: WheelEvent) {
  const shouldZoom = event.ctrlKey || event.metaKey;
  if (!shouldZoom) {
    return;
  }

  const viewportElement = getViewportElement();
  const svgRect = svgHostRef.value?.getBoundingClientRect();
  event.preventDefault();

  if (viewportElement && svgRect) {
    const viewportRect = viewportElement.getBoundingClientRect();
    const nextDiagramX = svgRect.width > 0
      ? (event.clientX - svgRect.left) / previewScale.value
      : props.width / 2;
    const nextDiagramY = svgRect.height > 0
      ? (event.clientY - svgRect.top) / previewScale.value
      : props.height / 2;

    pendingZoomAnchor.value = {
      viewportX: event.clientX - viewportRect.left,
      viewportY: event.clientY - viewportRect.top,
      diagramX: clamp(nextDiagramX, 0, props.width),
      diagramY: clamp(nextDiagramY, 0, props.height)
    };
  } else {
    pendingZoomAnchor.value = null;
  }

  emit("set-scale", previewScale.value + (event.deltaY < 0 ? 0.1 : -0.1));
}

function syncPreviewAnnotations() {
  const root = svgHostRef.value;
  if (!root || !props.sourceMap) {
    return;
  }

  annotatePreviewSourceMap(root, props.sourceMap);
}

function handlePreviewClick(event: MouseEvent) {
  if (
    pointerPanning.value ||
    !props.selectionEnabled ||
    !props.sourceMap ||
    !(event.target instanceof Element)
  ) {
    return;
  }

  const selection = resolvePreviewSourceSelection(event.target, props.sourceMap);
  if (!selection) {
    emit("clear-selection");
    return;
  }

  const annotated = event.target.closest("[data-source-kind]");
  const sourceKind = annotated?.getAttribute("data-source-kind") ?? "";
  const sourceKey =
    annotated?.getAttribute("data-source-key") ??
    annotated?.getAttribute("data-source-index") ??
    "";

  emit("apply-selection", {
    selection,
    activeSourceKey: sourceKey ? `${sourceKind}:${sourceKey}` : sourceKind || null
  });

  if (selection.primaryLine) {
    editorStore.mermaidEditorAdapter?.scrollToLine?.(selection.primaryLine);
  }
}

onMounted(() => {
  resizeObserver = new ResizeObserver(() => {
    syncFitScale();
    syncStageLayout();
  });
  if (frameRef.value) {
    resizeObserver.observe(frameRef.value);
  }

  window.addEventListener("keydown", handleKeydown);
  window.addEventListener("keyup", handleKeyup);
  window.addEventListener("pointermove", handlePointerMove);
  window.addEventListener("pointerup", stopPanning);
  void nextTick(() => {
    syncSvgDisplaySize();
    syncFitScale();
    syncStageLayout();
  });
});

onBeforeUnmount(() => {
  resizeObserver?.disconnect();
  resizeObserver = null;
  window.removeEventListener("keydown", handleKeydown);
  window.removeEventListener("keyup", handleKeyup);
  window.removeEventListener("pointermove", handlePointerMove);
  window.removeEventListener("pointerup", stopPanning);
  document.body.style.userSelect = "";
});

watch(
  () => [props.svgMarkup, props.width, props.height, props.sourceMap],
  async () => {
    await nextTick();
    syncSvgDisplaySize();
    syncPreviewAnnotations();
    syncFitScale();
    syncStageLayout();
  }
);

watch(
  previewScale,
  async () => {
    await nextTick();
    syncSvgDisplaySize();
    syncStageLayout();
  }
);
</script>

<template>
  <div
    ref="frameRef"
    data-preview-frame
    :data-preview-export-target="exportTarget || null"
    class="relative flex h-full min-h-0 items-center justify-center overflow-hidden"
    :class="{
      'cursor-grab': hoverActive && spacePressed && !pointerPanning,
      'cursor-grabbing': pointerPanning
    }"
    :style="{ backgroundColor }"
    @mouseenter="hoverActive = true"
    @mouseleave="hoverActive = false"
    @pointerdown="handlePointerDown"
    @wheel="handleWheel"
  >
    <div
      ref="viewportRef"
      data-preview-viewport
      class="h-full w-full overflow-auto scrollbar-subtle"
    >
      <div
        class="relative"
        :style="{
          width: `${stageWidth}px`,
          height: `${stageHeight}px`
        }"
      >
        <div
          ref="svgHostRef"
          class="[&_svg]:block absolute"
          :style="{
            background: backgroundColor,
            left: `${hostOffsetX}px`,
            top: `${hostOffsetY}px`
          }"
          v-html="svgMarkup"
          @click="handlePreviewClick"
        />
      </div>
    </div>
  </div>
</template>
