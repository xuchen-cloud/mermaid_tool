<script setup lang="ts">
import { computed, defineAsyncComponent, ref, watch } from "vue";
import { Bot, Copy, Download, FileText, Image, Save } from "@lucide/vue";
import { ToolbarButton, ToolbarRoot, TooltipContent, TooltipPortal, TooltipRoot, TooltipTrigger } from "reka-ui";

import CodeMirrorEditor from "@/features/editor/CodeMirrorEditor.vue";
import CanvasAiFloatingPanel from "@/features/ai/CanvasAiFloatingPanel.vue";
import DiagramImageActions from "@/features/diagram/DiagramImageActions.vue";
import MermaidAiInlinePanel from "@/features/ai/MermaidAiInlinePanel.vue";
import {
  copyDrawioImageToClipboard,
  copyMindmapImageToClipboard,
  exportDrawioImageFile,
  exportMindmapImageFile,
  exportMindmapMarkdownFile
} from "@/services/exportService";
import Button from "@/ui/components/Button.vue";
import IconButton from "@/ui/components/IconButton.vue";
import ZoomControlGroup from "@/ui/components/ZoomControlGroup.vue";
import { t } from "@/services/i18n";
import { useAiStore } from "@/stores/ai";
import { useAppStore } from "@/stores/app";
import { useDocumentStore } from "@/stores/document";
import { useEditorStore } from "@/stores/editor";

const DrawioEditorSurface = defineAsyncComponent(() => import("@/features/editor/DrawioEditorSurface.vue"));
const MindmapEditorSurface = defineAsyncComponent(() => import("@/features/editor/MindmapEditorSurface.vue"));

const documentStore = useDocumentStore();
const aiStore = useAiStore();
const appStore = useAppStore();
const editorStore = useEditorStore();
const drawioSurfaceMounted = ref(documentStore.snapshot.kind === "drawio-file");
const commonExportItems = [
  { key: "svg", label: "SVG", icon: Download },
  { key: "png", label: "PNG", icon: Image },
  { key: "jpeg", label: "JPG", icon: Image }
] as const;
const showDiagramImageActions = computed(
  () =>
    documentStore.snapshot.kind === "drawio-file" ||
    documentStore.snapshot.kind === "mindmap-file"
);
const showCanvasZoomControls = computed(
  () =>
    documentStore.snapshot.kind === "drawio-file" ||
    documentStore.snapshot.kind === "mindmap-file"
);
const showSourceActions = computed(() => documentStore.isMermaidDocument);
const extraExportItems = computed(() => {
  if (documentStore.snapshot.kind !== "mindmap-file") {
    return [];
  }

  return [
    {
      key: "markdown",
      label: t("preview.exportMarkdown"),
      icon: FileText
    }
  ];
});
const diagramImageActionsDisabled = computed(() => {
  if (documentStore.snapshot.kind === "drawio-file") {
    return !editorStore.drawioHost;
  }

  if (documentStore.snapshot.kind === "mindmap-file") {
    return !editorStore.mindmapHost;
  }

  return true;
});
const canvasZoomDisabled = computed(() => diagramImageActionsDisabled.value);

const copyLabel = computed(() => {
  if (documentStore.snapshot.kind === "drawio-file") {
    return t("editor.sourceLabel.drawio");
  }

  if (documentStore.snapshot.kind === "mindmap-file") {
    return t("editor.sourceLabel.mindmap");
  }

  return t("editor.sourceLabel.mermaid");
});

watch(
  () => documentStore.snapshot.kind,
  (nextKind) => {
    if (nextKind === "drawio-file") {
      drawioSurfaceMounted.value = true;
    }
  }
);

async function copySource() {
  try {
    const source = documentStore.isMermaidDocument && aiStore.mermaidSession.open
      ? aiStore.mermaidDisplayedSource
      : documentStore.snapshot.source;
    await navigator.clipboard.writeText(source);
    appStore.setStatus({
      tone: "success",
      label: t("status.copiedBadge"),
      message: t("status.sourceCopied", { label: copyLabel.value })
    });
  } catch (error) {
    appStore.setStatus({
      tone: "error",
      label: t("status.clipboardErrorBadge"),
      message: error instanceof Error ? error.message : String(error)
    });
  }
}

async function saveCurrentDocument() {
  try {
    await documentStore.flushPendingChanges();
    appStore.setStatus({
      tone: "success",
      label: t("status.savedBadge"),
      message: `${documentStore.snapshot.name} · ${t("status.renderedMessage")}`
    });
  } catch (error) {
    appStore.setStatus({
      tone: "error",
      label: t("status.fileErrorBadge"),
      message: error instanceof Error ? error.message : String(error)
    });
  }
}

function getRasterFormatLabel(format: "png" | "jpeg") {
  return format === "jpeg" ? "JPG" : "PNG";
}

async function copyDiagramImage() {
  if (!showDiagramImageActions.value) {
    return;
  }

  try {
    if (documentStore.snapshot.kind === "drawio-file") {
      await copyDrawioImageToClipboard({
        drawioHost: editorStore.drawioHost,
        format: appStore.clipboardFormat,
        title: documentStore.snapshot.name
      });
    } else if (documentStore.snapshot.kind === "mindmap-file") {
      await copyMindmapImageToClipboard({
        mindmapHost: editorStore.mindmapHost,
        format: appStore.clipboardFormat,
        title: documentStore.snapshot.name
      });
    }

    appStore.setStatus({
      tone: "success",
      label: t("status.copiedBadge"),
      message: t("status.imageCopied", {
        format: getRasterFormatLabel(appStore.clipboardFormat)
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

async function exportDiagramAsset(target: string) {
  if (!showDiagramImageActions.value) {
    return;
  }

  try {
    let filePath: string | null = null;

    if (documentStore.snapshot.kind === "drawio-file") {
      if (target !== "svg" && target !== "png" && target !== "jpeg") {
        return;
      }

      const result = await exportDrawioImageFile({
        drawioHost: editorStore.drawioHost,
        format: target,
        title: documentStore.snapshot.name
      });
      filePath = result.filePath ?? null;
    } else if (documentStore.snapshot.kind === "mindmap-file") {
      if (target === "markdown") {
        const result = await exportMindmapMarkdownFile({
          mindmapHost: editorStore.mindmapHost,
          title: documentStore.snapshot.name
        });
        filePath = result.filePath ?? null;
      } else if (target === "svg" || target === "png" || target === "jpeg") {
        const result = await exportMindmapImageFile({
          mindmapHost: editorStore.mindmapHost,
          format: target,
          title: documentStore.snapshot.name
        });
        filePath = result.filePath ?? null;
      }
    }

    if (!filePath) {
      return;
    }

    appStore.setStatus({
      tone: "success",
      label: t("status.savedBadge"),
      message:
        target === "markdown"
          ? t("status.markdownSaved", { filePath })
          : target === "svg"
            ? t("status.svgSaved", { filePath })
            : t("status.rasterSaved", {
                format: target === "jpeg" ? "JPG" : target.toUpperCase(),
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

async function openContextualAi() {
  if (documentStore.snapshot.kind === "drawio-file") {
    await aiStore.openDrawioSession();
    return;
  }

  if (documentStore.snapshot.kind === "mindmap-file") {
    await aiStore.openMindmapSession();
    return;
  }

  await aiStore.openMermaidInline();
}

function zoomCanvasOut() {
  if (documentStore.snapshot.kind === "drawio-file") {
    void editorStore.drawioHost?.zoomOut?.();
    return;
  }

  if (documentStore.snapshot.kind === "mindmap-file") {
    editorStore.mindmapHost?.zoomOut?.();
  }
}

function fitCanvas() {
  if (documentStore.snapshot.kind === "drawio-file") {
    void editorStore.drawioHost?.fit?.();
    return;
  }

  if (documentStore.snapshot.kind === "mindmap-file") {
    editorStore.mindmapHost?.fit?.();
  }
}

function zoomCanvasIn() {
  if (documentStore.snapshot.kind === "drawio-file") {
    void editorStore.drawioHost?.zoomIn?.();
    return;
  }

  if (documentStore.snapshot.kind === "mindmap-file") {
    editorStore.mindmapHost?.zoomIn?.();
  }
}

</script>

<template>
  <section class="flex min-h-0 min-w-0 flex-col bg-bg">
    <header class="flex h-10 items-center justify-between gap-3 border-b border-border px-4">
      <div>
        <p class="text-caption uppercase tracking-[0.14em] text-text-soft">
          {{ t("editor.title") }}
        </p>
      </div>

      <ToolbarRoot class="flex shrink-0 items-center gap-2">
        <template v-if="showSourceActions">
          <TooltipRoot>
            <TooltipTrigger as-child>
              <ToolbarButton as-child>
                <IconButton
                  :label="t('editor.copySource')"
                  @click="copySource"
                >
                  <Copy class="h-4 w-4" />
                </IconButton>
              </ToolbarButton>
            </TooltipTrigger>
            <TooltipPortal>
              <TooltipContent
                side="bottom"
                class="rounded-[var(--radius-8)] border border-border bg-bg px-2 py-1 text-ui text-text shadow-sm"
              >
                {{ t("editor.copySource") }}
              </TooltipContent>
            </TooltipPortal>
          </TooltipRoot>

          <IconButton
            :label="t('settings.save')"
            :disabled="documentStore.isMermaidDocument && aiStore.mermaidSession.open"
            @click="saveCurrentDocument"
          >
            <Save class="h-4 w-4" />
          </IconButton>
        </template>

        <ZoomControlGroup
          v-if="showCanvasZoomControls"
          :zoom-out-label="t('preview.zoomOutAria')"
          :zoom-fit-label="t('preview.zoomFitAria')"
          :zoom-in-label="t('preview.zoomInAria')"
          :disabled="canvasZoomDisabled"
          @zoom-out="zoomCanvasOut"
          @zoom-fit="fitCanvas"
          @zoom-in="zoomCanvasIn"
        />

        <DiagramImageActions
          v-if="showDiagramImageActions"
          :copy-disabled="diagramImageActionsDisabled"
          :export-disabled="diagramImageActionsDisabled"
          :common-items="[...commonExportItems]"
          :extra-items="extraExportItems"
          @copy="copyDiagramImage"
          @export="exportDiagramAsset"
        />

        <Button
          variant="secondary"
          size="sm"
          class="text-accent"
          :disabled="documentStore.isMermaidDocument && aiStore.mermaidSession.open"
          @click="openContextualAi"
        >
          <Bot class="h-4 w-4" />
          {{ t("ai.label") }}
        </Button>
      </ToolbarRoot>
    </header>

    <div class="flex min-h-0 flex-1 flex-col overflow-hidden">
      <MermaidAiInlinePanel
        v-if="documentStore.isMermaidDocument && aiStore.mermaidSession.open"
      />

      <div class="relative min-h-0 flex-1 overflow-hidden">
        <CodeMirrorEditor v-if="documentStore.isMermaidDocument" />
        <DrawioEditorSurface
          v-if="drawioSurfaceMounted"
          v-show="documentStore.snapshot.kind === 'drawio-file'"
        />
        <MindmapEditorSurface v-if="documentStore.snapshot.kind === 'mindmap-file'" />
        <CanvasAiFloatingPanel
          v-if="
            (documentStore.snapshot.kind === 'drawio-file' && aiStore.drawioSession.open) ||
              (documentStore.snapshot.kind === 'mindmap-file' && aiStore.mindmapSession.open)
          "
        />
      </div>
    </div>
  </section>
</template>
