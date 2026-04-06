<script setup lang="ts">
import { computed, defineAsyncComponent, ref, watch } from "vue";
import {
  DropdownMenuContent,
  DropdownMenuRoot,
  DropdownMenuTrigger,
  ToolbarButton,
  ToolbarRoot,
  TooltipContent,
  TooltipPortal,
  TooltipRoot,
  TooltipTrigger
} from "reka-ui";
import { Copy, Download, FileText, Image, Menu, Plus, Shapes, SlidersHorizontal } from "@lucide/vue";

import AiTriggerButton from "@/features/ai/AiTriggerButton.vue";
import CodeMirrorEditor from "@/features/editor/CodeMirrorEditor.vue";
import CanvasAiFloatingPanel from "@/features/ai/CanvasAiFloatingPanel.vue";
import DiagramImageActions from "@/features/diagram/DiagramImageActions.vue";
import DrawioHostMenuItems from "@/features/editor/DrawioHostMenuItems.vue";
import {
  copyDrawioImageToClipboard,
  copyMindmapImageToClipboard,
  exportDrawioImageFile,
  exportMindmapImageFile,
  exportMindmapMarkdownFile
} from "@/services/exportService";
import IconButton from "@/ui/components/IconButton.vue";
import ZoomControlGroup from "@/ui/components/ZoomControlGroup.vue";
import { t } from "@/services/i18n";
import { useAiStore } from "@/stores/ai";
import { useAppStore } from "@/stores/app";
import { useDocumentStore } from "@/stores/document";
import { useEditorStore } from "@/stores/editor";
import { useUiStore } from "@/stores/ui";
import type { DrawioHostMenuModelId, DrawioHostMenuNode } from "@/types/drawio";

const DrawioEditorSurface = defineAsyncComponent(() => import("@/features/editor/DrawioEditorSurface.vue"));
const MindmapEditorSurface = defineAsyncComponent(() => import("@/features/editor/MindmapEditorSurface.vue"));

const documentStore = useDocumentStore();
const aiStore = useAiStore();
const appStore = useAppStore();
const editorStore = useEditorStore();
const uiStore = useUiStore();
const drawioSurfaceMounted = ref(documentStore.snapshot.kind === "drawio-file");
const commonExportItems = [
  { key: "svg", label: "SVG", icon: Download },
  { key: "png", label: "PNG", icon: Image },
  { key: "jpeg", label: "JPG", icon: Image }
] as const;
const drawioMenuContentClass =
  "z-50 min-w-[220px] rounded-[var(--radius-8)] border border-border bg-bg p-1 shadow-md";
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
const showDrawioHeaderActions = computed(() => documentStore.snapshot.kind === "drawio-file");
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
const drawioMenuOpen = ref(false);
const drawioInsertMenuOpen = ref(false);
const drawioMenuItems = ref<DrawioHostMenuNode[]>([]);
const drawioInsertMenuItems = ref<DrawioHostMenuNode[]>([]);
const drawioMenuRequestTokens: Record<DrawioHostMenuModelId, number> = {
  diagram: 0,
  insert: 0
};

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
      return;
    }

    closeDrawioMenus();
  }
);

watch(drawioMenuOpen, (nextOpen) => {
  void syncDrawioMenuState("diagram", nextOpen);
});

watch(drawioInsertMenuOpen, (nextOpen) => {
  void syncDrawioMenuState("insert", nextOpen);
});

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

function toggleDrawioShapesPanel() {
  if (documentStore.snapshot.kind !== "drawio-file") {
    return;
  }

  void editorStore.drawioHost?.toggleShapesPanel?.();
}

function toggleDrawioFormatPanel() {
  if (documentStore.snapshot.kind !== "drawio-file") {
    return;
  }

  void editorStore.drawioHost?.toggleFormatPanel?.();
}

function getDrawioMenuItems(menuId: DrawioHostMenuModelId) {
  return menuId === "diagram" ? drawioMenuItems : drawioInsertMenuItems;
}

function isDrawioMenuOpen(menuId: DrawioHostMenuModelId) {
  return menuId === "diagram" ? drawioMenuOpen.value : drawioInsertMenuOpen.value;
}

function clearDrawioMenuItems(menuId: DrawioHostMenuModelId) {
  getDrawioMenuItems(menuId).value = [];
}

function closeDrawioMenus() {
  drawioMenuOpen.value = false;
  drawioInsertMenuOpen.value = false;
  clearDrawioMenuItems("diagram");
  clearDrawioMenuItems("insert");
}

function preventDrawioMenuAutoFocus(event: Event) {
  event.preventDefault();
}

async function syncDrawioMenuState(menuId: DrawioHostMenuModelId, nextOpen: boolean) {
  drawioMenuRequestTokens[menuId] += 1;
  const requestToken = drawioMenuRequestTokens[menuId];

  if (!nextOpen) {
    clearDrawioMenuItems(menuId);
    return;
  }

  if (menuId === "diagram") {
    drawioInsertMenuOpen.value = false;
  } else {
    drawioMenuOpen.value = false;
  }

  if (documentStore.snapshot.kind !== "drawio-file") {
    clearDrawioMenuItems(menuId);
    return;
  }

  try {
    const nextItems = await editorStore.drawioHost?.fetchMenuModel?.(menuId);

    if (requestToken !== drawioMenuRequestTokens[menuId] || !isDrawioMenuOpen(menuId)) {
      return;
    }

    getDrawioMenuItems(menuId).value = Array.isArray(nextItems) ? nextItems : [];
  } catch (error) {
    if (requestToken !== drawioMenuRequestTokens[menuId]) {
      return;
    }

    clearDrawioMenuItems(menuId);
    appStore.setStatus({
      tone: "error",
      label: t("status.errorBadge"),
      message: error instanceof Error ? error.message : String(error)
    });
  }
}

async function invokeDrawioMenuEntry(commandId: string) {
  if (documentStore.snapshot.kind !== "drawio-file" || !commandId) {
    return;
  }

  try {
    await editorStore.drawioHost?.invokeMenuEntry?.(commandId);
  } catch (error) {
    appStore.setStatus({
      tone: "error",
      label: t("status.errorBadge"),
      message: error instanceof Error ? error.message : String(error)
    });
  } finally {
    closeDrawioMenus();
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
        >
          <template
            #prefix
            v-if="showDrawioHeaderActions"
          >
            <DropdownMenuRoot v-model:open="drawioMenuOpen">
              <DropdownMenuTrigger as-child>
                <!-- Host-side redraw keeps the menu anchored to our toolbar and aligned with the workbench chrome. -->
                <IconButton
                  data-testid="drawio-menu-trigger"
                  :label="t('editor.drawioMenuAria')"
                  :disabled="canvasZoomDisabled"
                >
                  <Menu class="h-4 w-4" />
                </IconButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="start"
                :side-offset="6"
                :class="drawioMenuContentClass"
                @close-auto-focus="preventDrawioMenuAutoFocus"
              >
                <DrawioHostMenuItems
                  v-if="drawioMenuItems.length"
                  :items="drawioMenuItems"
                  @select="invokeDrawioMenuEntry"
                />
              </DropdownMenuContent>
            </DropdownMenuRoot>

            <DropdownMenuRoot v-model:open="drawioInsertMenuOpen">
              <DropdownMenuTrigger as-child>
                <IconButton
                  data-testid="drawio-insert-trigger"
                  :label="t('editor.drawioInsertAria')"
                  :disabled="canvasZoomDisabled"
                >
                  <Plus class="h-4 w-4" />
                </IconButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="start"
                :side-offset="6"
                :class="drawioMenuContentClass"
                @close-auto-focus="preventDrawioMenuAutoFocus"
              >
                <DrawioHostMenuItems
                  v-if="drawioInsertMenuItems.length"
                  :items="drawioInsertMenuItems"
                  @select="invokeDrawioMenuEntry"
                />
              </DropdownMenuContent>
            </DropdownMenuRoot>

            <div
              class="mx-1 h-4 w-px bg-border"
              aria-hidden="true"
            />
            <IconButton
              :label="t('editor.drawioShapesAria')"
              :disabled="canvasZoomDisabled"
              @click="toggleDrawioShapesPanel"
            >
              <Shapes class="h-4 w-4" />
            </IconButton>
            <IconButton
              :label="t('editor.drawioFormatAria')"
              :disabled="canvasZoomDisabled"
              @click="toggleDrawioFormatPanel"
            >
              <SlidersHorizontal class="h-4 w-4" />
            </IconButton>
            <div
              class="mx-1 h-4 w-px bg-border"
              aria-hidden="true"
            />
          </template>
        </ZoomControlGroup>

        <DiagramImageActions
          v-if="showDiagramImageActions"
          :copy-disabled="diagramImageActionsDisabled"
          :export-disabled="diagramImageActionsDisabled"
          :common-items="[...commonExportItems]"
          :extra-items="extraExportItems"
          @copy="copyDiagramImage"
          @export="exportDiagramAsset"
        />

        <AiTriggerButton
          v-if="!documentStore.isMermaidDocument && aiStore.isConfigured"
        />
      </ToolbarRoot>
    </header>

    <div class="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div class="relative min-h-0 flex-1 overflow-hidden">
        <CodeMirrorEditor v-if="documentStore.isMermaidDocument" />
        <DrawioEditorSurface
          v-if="drawioSurfaceMounted"
          v-show="documentStore.snapshot.kind === 'drawio-file'"
        />
        <MindmapEditorSurface v-if="documentStore.snapshot.kind === 'mindmap-file'" />
        <CanvasAiFloatingPanel
          v-if="
            aiStore.isConfigured &&
              uiStore.aiPanelOpen &&
              (
                (documentStore.snapshot.kind === 'drawio-file' && aiStore.drawioSession.open) ||
                  (documentStore.snapshot.kind === 'mindmap-file' && aiStore.mindmapSession.open)
              )
          "
        />
      </div>
    </div>
  </section>
</template>
