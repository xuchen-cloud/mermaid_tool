import { computed, ref } from "vue";
import { defineStore } from "pinia";

import {
  createDefaultMermaidConfig,
  normalizeMermaidConfig,
  parseMermaidConfigText,
  stringifyMermaidConfig,
  resolveOfficialTheme
} from "@/mermaid-config.js";
import {
  createMindmapTheme,
  ensureMindmapThemePreset,
  normalizeMindmapThemePreset
} from "@/mindmap/theme-presets";
import { isMeaningfulMindmapDocument } from "@/mindmap/mindmap-document.js";
import {
  clampMindmapLineStyle,
  mindmapInspectorLayouts
} from "@/mindmap/inspector.js";
import { sampleCode } from "@/shared/constants.js";
import {
  loadClipboardFormat,
  loadMermaidConfigText,
  loadMindmapDefaultLayout,
  loadMindmapDefaultLineStyle,
  loadMindmapThemePreset,
  loadMermaidThemeMode,
  saveClipboardFormat,
  saveMermaidConfigText,
  saveMindmapDefaultLayout,
  saveMindmapDefaultLineStyle,
  saveMindmapThemePreset,
  saveMermaidThemeMode
} from "@/services/storage";
import type { StatusDescriptor, ThemeTokens } from "@/types/workbench";
import { useDocumentStore } from "@/stores/document";
import { useEditorStore } from "@/stores/editor";
import { usePreviewStore } from "@/stores/preview";

export const foundationTokens: ThemeTokens = {
  colors: {
    bg: "#ffffff",
    bgSubtle: "#fbfbfa",
    bgMuted: "#f7f6f3",
    canvas: "#f5f5f4",
    bgHover: "rgba(55,53,47,.08)",
    bgActive: "rgba(55,53,47,.12)",
    border: "rgba(55,53,47,.09)",
    borderStrong: "rgba(55,53,47,.16)",
    text: "#37352f",
    textMuted: "rgba(55,53,47,.65)",
    textSoft: "rgba(55,53,47,.45)",
    accent: "#2383e2",
    danger: "#d44c47",
    success: "#0f7b6c"
  },
  fonts: {
    sans:
      'SF Pro Text, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Noto Sans CJK SC", sans-serif',
    serif: '"Source Serif 4", "Noto Serif SC", "Songti SC", Georgia, serif',
    mono: 'ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace'
  },
  radii: {
    sm: "4px",
    md: "6px",
    lg: "8px",
    xl: "12px"
  }
};

function buildDefaultConfigText() {
  return stringifyMermaidConfig(createDefaultMermaidConfig());
}

export const useAppStore = defineStore("app", () => {
  const booting = ref(true);
  const status = ref<StatusDescriptor>({
    tone: "idle",
    label: "Ready",
    message: "Open a workspace to start editing Mermaid files."
  });
  const clipboardFormat = ref<"png" | "jpeg">(loadClipboardFormat());
  const themeMode = ref<"official" | "custom">(loadMermaidThemeMode());
  const mermaidConfigText = ref(loadMermaidConfigText() ?? buildDefaultConfigText());
  const mindmapThemePreset = ref(normalizeMindmapThemePreset(loadMindmapThemePreset()));
  const mindmapDefaultLayout = ref(loadMindmapDefaultLayout());
  const mindmapDefaultLineStyle = ref(
    clampMindmapLineStyle(mindmapDefaultLayout.value, loadMindmapDefaultLineStyle())
  );
  const mermaidConfig = ref(
    normalizeMermaidConfig(parseMermaidConfigText(mermaidConfigText.value))
  );
  const sampleMermaidSource = ref(sampleCode);

  const hasCustomMermaidConfig = computed(() => themeMode.value === "custom");
  const mindmapTheme = computed(() => {
    const theme = createMindmapTheme(mindmapThemePreset.value);
    return {
      ...theme,
      config: {
        ...theme.config,
        lineStyle: clampMindmapLineStyle(
          mindmapDefaultLayout.value,
          mindmapDefaultLineStyle.value
        )
      }
    };
  });

  function beginBoot() {
    booting.value = true;
  }

  function finishBoot() {
    booting.value = false;
  }

  function setStatus(nextStatus: StatusDescriptor) {
    status.value = nextStatus;
  }

  function setClipboardFormat(format: "png" | "jpeg") {
    clipboardFormat.value = format;
    saveClipboardFormat(format);
  }

  async function rerenderCurrentDocument() {
    const documentStore = useDocumentStore();
    const previewStore = usePreviewStore();

    if (documentStore.isMermaidDocument) {
      const { useAiStore } = await import("@/stores/ai");
      const aiStore = useAiStore();
      if (aiStore.isMermaidSourceControlledByAi || aiStore.activeFloatingPanelVisible) {
        await aiStore.applyActiveProjectionToSurface();
        return;
      }

      previewStore.clearCompare();
      await previewStore.renderMermaid(documentStore.snapshot.source, mermaidConfig.value);
    }
  }

  async function applyOfficialTheme(theme: string) {
    themeMode.value = "official";
    saveMermaidThemeMode("official");
    mermaidConfig.value = normalizeMermaidConfig({
      ...mermaidConfig.value,
      theme: resolveOfficialTheme(theme)
    });
    mermaidConfigText.value = stringifyMermaidConfig(mermaidConfig.value);
    saveMermaidConfigText(mermaidConfigText.value);
    await rerenderCurrentDocument();
  }

  async function applyCustomMermaidConfig(nextText: string) {
    const parsed = parseMermaidConfigText(nextText);
    const normalized = normalizeMermaidConfig(parsed);
    themeMode.value = "custom";
    mermaidConfig.value = normalized;
    mermaidConfigText.value = stringifyMermaidConfig(normalized);
    saveMermaidThemeMode("custom");
    saveMermaidConfigText(mermaidConfigText.value);
    await rerenderCurrentDocument();
  }

  async function resetMermaidConfig() {
    const nextText = buildDefaultConfigText();
    mermaidConfigText.value = nextText;
    mermaidConfig.value = normalizeMermaidConfig(parseMermaidConfigText(nextText));
    themeMode.value = "official";
    saveMermaidThemeMode("official");
    saveMermaidConfigText(nextText);
    await rerenderCurrentDocument();
  }

  function resolveMindmapDocumentTheme(document: unknown) {
    const rawDocument =
      document && typeof document === "object"
        ? (document as {
            theme?: {
              template?: string;
              config?: Record<string, unknown>;
            };
          })
        : null;
    const hasThemeTemplate =
      typeof rawDocument?.theme?.template === "string" &&
      rawDocument.theme.template.trim().length > 0;
    const hasThemeConfig =
      rawDocument?.theme?.config &&
      typeof rawDocument.theme.config === "object" &&
      Object.keys(rawDocument.theme.config).length > 0;
    const nextDocument = ensureMindmapThemePreset(document, mindmapThemePreset.value) as {
      layout: string;
      theme?: {
        template?: string;
        config?: Record<string, unknown>;
      };
    };

    if (!isMeaningfulMindmapDocument(nextDocument)) {
      nextDocument.layout = mindmapDefaultLayout.value;
    }

    if (!hasThemeTemplate && !hasThemeConfig) {
      nextDocument.theme = {
        template:
          typeof nextDocument.theme?.template === "string" && nextDocument.theme.template.trim()
            ? nextDocument.theme.template
            : "default",
        config: {
          ...(nextDocument.theme?.config ?? {}),
          lineStyle: clampMindmapLineStyle(
            nextDocument.layout,
            mindmapDefaultLineStyle.value
          )
        }
      };
    }

    return nextDocument;
  }

  function applyMindmapThemePreset(preset: string) {
    const nextPreset = normalizeMindmapThemePreset(preset);
    mindmapThemePreset.value = nextPreset;
    saveMindmapThemePreset(nextPreset);

    const documentStore = useDocumentStore();
    const editorStore = useEditorStore();
    if (documentStore.snapshot.kind !== "mindmap-file") {
      return;
    }

    editorStore.mindmapHost?.applyTheme?.(mindmapTheme.value);
  }

  function applyMindmapDefaultLayout(layout: string) {
    const nextLayout = mindmapInspectorLayouts.includes(layout) ? layout : "mindMap";
    const nextLineStyle = clampMindmapLineStyle(
      nextLayout,
      mindmapDefaultLineStyle.value
    );

    mindmapDefaultLayout.value = nextLayout;
    saveMindmapDefaultLayout(nextLayout);

    if (nextLineStyle !== mindmapDefaultLineStyle.value) {
      mindmapDefaultLineStyle.value = nextLineStyle;
      saveMindmapDefaultLineStyle(nextLineStyle);
    }

    const documentStore = useDocumentStore();
    const editorStore = useEditorStore();
    if (documentStore.snapshot.kind !== "mindmap-file") {
      return;
    }

    editorStore.mindmapHost?.updateLayout?.(nextLayout);
  }

  function applyMindmapDefaultLineStyle(lineStyle: string) {
    const nextLineStyle = clampMindmapLineStyle(
      mindmapDefaultLayout.value,
      lineStyle
    );
    mindmapDefaultLineStyle.value = nextLineStyle;
    saveMindmapDefaultLineStyle(nextLineStyle);

    const documentStore = useDocumentStore();
    const editorStore = useEditorStore();
    if (documentStore.snapshot.kind !== "mindmap-file") {
      return;
    }

    editorStore.mindmapHost?.updateThemeSection?.("canvas", {
      lineStyle: nextLineStyle
    });
  }

  return {
    booting,
    status,
    clipboardFormat,
    themeMode,
    mermaidConfigText,
    mermaidConfig,
    mindmapThemePreset,
    mindmapDefaultLayout,
    mindmapDefaultLineStyle,
    mindmapTheme,
    sampleMermaidSource,
    foundationTokens,
    hasCustomMermaidConfig,
    beginBoot,
    finishBoot,
    setStatus,
    setClipboardFormat,
    applyOfficialTheme,
    applyCustomMermaidConfig,
    resetMermaidConfig,
    applyMindmapThemePreset,
    applyMindmapDefaultLayout,
    applyMindmapDefaultLineStyle,
    resolveMindmapDocumentTheme
  };
});
