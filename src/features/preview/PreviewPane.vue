<script setup lang="ts">
import { computed } from "vue";
import { ToolbarRoot } from "reka-ui";
import {
  Download,
  Image,
  Presentation,
  SearchSlash
} from "@lucide/vue";

import Button from "@/ui/components/Button.vue";
import ZoomControlGroup from "@/ui/components/ZoomControlGroup.vue";
import CanvasAiFloatingPanel from "@/features/ai/CanvasAiFloatingPanel.vue";
import AiTriggerButton from "@/features/ai/AiTriggerButton.vue";
import DiagramImageActions from "@/features/diagram/DiagramImageActions.vue";
import PreviewCanvas from "@/features/preview/PreviewCanvas.vue";
import { getMermaidDiagramType } from "@/mermaid-source.js";
import { t } from "@/services/i18n";
import { useAiStore } from "@/stores/ai";
import { useAppStore } from "@/stores/app";
import { useDocumentStore } from "@/stores/document";
import { usePreviewStore } from "@/stores/preview";
import { useUiStore } from "@/stores/ui";
import { useWorkspaceStore } from "@/stores/workspace";
import {
  copyRasterToClipboard,
  exportDrawioFile,
  exportMindmapFile,
  exportPptxFile,
  exportRasterFile,
  exportSvgFile
} from "@/services/exportService";
import type { PreviewSourceSelection } from "@/types/workbench";

const aiStore = useAiStore();
const previewStore = usePreviewStore();
const documentStore = useDocumentStore();
const appStore = useAppStore();
const workspaceStore = useWorkspaceStore();
const uiStore = useUiStore();
const PREVIEW_SURFACE_BACKGROUND = "var(--color-canvas)";
const PREVIEW_SURFACE_BACKGROUND_FALLBACK = "#f5f5f4";

const canExportMindmap = computed(
  () => getMermaidDiagramType(documentStore.snapshot.source) === "mindmap"
);

function getActiveExportSvgElement() {
  return document.querySelector<SVGSVGElement>("[data-preview-export-target='primary'] svg");
}

function getActiveExportBackgroundColor(svgElement: SVGSVGElement | null) {
  let element: HTMLElement | null = svgElement?.parentElement ?? null;

  while (element) {
    const backgroundColor = window.getComputedStyle(element).backgroundColor;
    if (backgroundColor && backgroundColor !== "rgba(0, 0, 0, 0)" && backgroundColor !== "transparent") {
      return backgroundColor;
    }

    element = element.parentElement;
  }

  return window.getComputedStyle(document.documentElement)
    .getPropertyValue("--color-canvas")
    .trim() || PREVIEW_SURFACE_BACKGROUND_FALLBACK;
}

const commonExportItems = [
  { key: "svg", label: "SVG", icon: Download },
  { key: "png", label: "PNG", icon: Image },
  { key: "jpeg", label: "JPG", icon: Image }
] as const;
const extraExportItems = computed(() => {
  const items = [
    { key: "pptx", label: "PPTX", icon: Presentation },
    { key: "drawio", label: "draw.io", icon: Download }
  ];

  if (canExportMindmap.value) {
    items.push({ key: "mindmap", label: "Mindmap", icon: Download });
  }

  return items;
});

function handleExportSelection(target: string) {
  void exportDocument(target as "svg" | "png" | "jpeg" | "pptx" | "drawio" | "mindmap");
}

function applyPreviewSelection(payload: {
  selection: PreviewSourceSelection;
  activeSourceKey: string | null;
}) {
  previewStore.applySourceSelection(payload.selection, payload.activeSourceKey);
}

async function exportDocument(target: "svg" | "png" | "jpeg" | "pptx" | "drawio" | "mindmap") {
  if (!documentStore.isMermaidDocument || !previewStore.svg) {
    return;
  }

  try {
    const svgElement = getActiveExportSvgElement();
    let filePath: string | null = null;

    if (target === "svg") {
      const result = await exportSvgFile({
        svgMarkup: previewStore.svg,
        title: documentStore.snapshot.name,
        svgElement
      });
      filePath = result.filePath ?? null;
    } else if (target === "pptx") {
      const result = await exportPptxFile({
        source: documentStore.snapshot.source,
        title: documentStore.snapshot.name,
        mermaidConfig: appStore.mermaidConfig
      });
      filePath = result.filePath ?? null;
    } else if (target === "drawio") {
      const result = await exportDrawioFile({
        source: documentStore.snapshot.source,
        title: documentStore.snapshot.name,
        currentPath: documentStore.snapshot.path,
        workspaceRoot: workspaceStore.state.rootPath
      });
      filePath = result.filePath ?? null;

      if (result.filePath && result.openedInWorkspace) {
        await workspaceStore.refreshWorkspace();
        await workspaceStore.selectPath(result.filePath);
      }
    } else if (target === "mindmap") {
      const result = await exportMindmapFile({
        source: documentStore.snapshot.source,
        title: documentStore.snapshot.name,
        currentPath: documentStore.snapshot.path,
        workspaceRoot: workspaceStore.state.rootPath
      });
      filePath = result.filePath ?? null;

      if (result.filePath && result.openedInWorkspace) {
        await workspaceStore.refreshWorkspace();
        await workspaceStore.selectPath(result.filePath);
      }
    } else {
      const backgroundColor = target === "jpeg"
        ? getActiveExportBackgroundColor(svgElement)
        : undefined;
      const result = await exportRasterFile({
        svgMarkup: previewStore.svg,
        title: documentStore.snapshot.name,
        format: target,
        backgroundColor,
        svgElement
      });
      filePath = result.filePath ?? null;
    }

    appStore.setStatus({
      tone: "success",
      label: t("status.savedBadge"),
      message: target === "drawio"
        ? t("status.drawioExported", { filePath })
        : target === "mindmap"
          ? t("status.mindmapExported", { filePath })
          : target === "pptx"
            ? t("status.pptxSaved", { filePath })
            : target === "svg"
              ? t("status.svgSaved", { filePath })
              : t("status.rasterSaved", {
                  format: target.toUpperCase(),
                  filePath
                })
    });
  } catch (error) {
    appStore.setStatus({
      tone: "error",
      label: t("status.exportErrorBadge"),
      message: error instanceof Error ? error.message : String(error)
    });
  }
}

async function copyPreview() {
  if (!previewStore.svg) {
    return;
  }

  try {
    const svgElement = getActiveExportSvgElement();
    const backgroundColor = appStore.clipboardFormat === "jpeg"
      ? getActiveExportBackgroundColor(svgElement)
      : undefined;
    await copyRasterToClipboard({
      svgMarkup: previewStore.svg,
      format: appStore.clipboardFormat,
      backgroundColor,
      svgElement
    });
    appStore.setStatus({
      tone: "success",
      label: t("status.copiedBadge"),
      message: t("status.imageCopied", {
        format: appStore.clipboardFormat === "jpeg" ? "JPG" : "PNG"
      })
    });
  } catch (error) {
    appStore.setStatus({
      tone: "error",
      label: t("status.clipboardErrorBadge"),
      message: error instanceof Error ? error.message : String(error)
    });
  }
}
</script>

<template>
  <section class="flex min-h-0 min-w-0 flex-col bg-bg">
    <header class="flex h-10 items-center justify-between gap-3 border-b border-border px-4">
      <div>
        <p class="text-caption uppercase tracking-[0.14em] text-text-soft">
          {{ t("preview.title") }}
        </p>
      </div>

      <ToolbarRoot class="flex items-center gap-2">
        <ZoomControlGroup
          :zoom-out-label="t('preview.zoomOutAria')"
          :zoom-fit-label="t('preview.zoomFitAria')"
          :zoom-in-label="t('preview.zoomInAria')"
          :disabled="!previewStore.svg"
          @zoom-out="previewStore.zoomOut()"
          @zoom-fit="previewStore.fit()"
          @zoom-in="previewStore.zoomIn()"
        />

        <DiagramImageActions
          :copy-disabled="!previewStore.svg"
          :export-disabled="!previewStore.svg"
          :common-items="[...commonExportItems]"
          :extra-items="extraExportItems"
          @copy="copyPreview"
          @export="handleExportSelection"
        />

        <AiTriggerButton v-if="aiStore.isConfigured" />
      </ToolbarRoot>
    </header>

    <div
      class="relative min-h-0 flex-1 bg-canvas"
    >
      <div
        v-if="previewStore.error"
        class="flex h-full min-h-0 items-center justify-center px-6"
      >
        <div
          class="max-w-md space-y-2 rounded-[var(--radius-8)] border border-[color:color-mix(in_srgb,var(--color-danger)_22%,var(--color-border))] bg-bg px-4 py-4"
        >
          <p class="text-body font-medium text-danger">{{ t("preview.errorTitle") }}</p>
          <p class="text-ui text-text-muted">{{ previewStore.error }}</p>
        </div>
      </div>

      <div
        v-else-if="!previewStore.svg"
        class="flex h-full min-h-0 items-center justify-center"
      >
        <div class="flex max-w-sm flex-col items-center gap-3 px-6 text-center">
          <SearchSlash class="h-5 w-5 text-text-soft" />
          <div class="space-y-1">
            <p class="text-body text-text">{{ t("preview.emptyTitle") }}</p>
            <p class="text-ui text-text-muted">
              {{ t("preview.emptyBody") }}
            </p>
          </div>
        </div>
      </div>

      <PreviewCanvas
        v-else
        export-target="primary"
        :svg-markup="previewStore.svg"
        :background-color="PREVIEW_SURFACE_BACKGROUND"
        :width="previewStore.dimensions.width"
        :height="previewStore.dimensions.height"
        :scale="previewStore.viewport.scale"
        :fit-scale="previewStore.viewport.fitScale"
        :auto-fit="previewStore.viewport.autoFit"
        :min-scale="previewStore.viewport.minScale"
        :max-scale="previewStore.viewport.maxScale"
        :source-map="previewStore.sourceMap"
        :selection-enabled="!aiStore.isMermaidSourceControlledByAi"
        @set-scale="previewStore.setScale($event)"
        @set-fit-scale="previewStore.setFitScale($event)"
        @apply-selection="applyPreviewSelection"
        @clear-selection="previewStore.clearSourceSelection()"
      />

      <CanvasAiFloatingPanel
        v-if="aiStore.isConfigured && aiStore.activeFloatingPanelVisible && aiStore.activeAiKind === 'mermaid'"
      />
    </div>
  </section>
</template>
