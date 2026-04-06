import { cloneSerializable, normalizeMindmapDocument } from "@/mindmap/mindmap-document.js";
import {
  createResolvedMindmapThemeConfig,
  replaceMindmapDocumentThemeConfig,
  updateMindmapDocumentThemeConfig
} from "@/mindmap/inspector.js";

export const mindmapThemePresetIds = ["default", "ocean", "sunset", "graphite"] as const;

export type MindmapThemePresetId = (typeof mindmapThemePresetIds)[number];

type MindmapThemeConfig = Record<string, unknown>;

type MindmapThemeDefinition = {
  labelKey: string;
  config: MindmapThemeConfig;
};

export const mindmapThemePresets: Record<MindmapThemePresetId, MindmapThemeDefinition> = {
  default: {
    labelKey: "settings.mindmapTheme.presets.default",
    config: {}
  },
  ocean: {
    labelKey: "settings.mindmapTheme.presets.ocean",
    config: {
      backgroundColor: "#f6fbff",
      lineColor: "#4f8ff7",
      lineStyle: "curve",
      root: {
        fillColor: "#2563eb",
        color: "#ffffff",
        borderRadius: 14
      },
      second: {
        fillColor: "#ffffff",
        color: "#1f3b67",
        borderColor: "#60a5fa",
        borderWidth: 1,
        borderRadius: 12
      },
      node: {
        fillColor: "transparent",
        color: "#36567f",
        borderColor: "transparent"
      }
    }
  },
  sunset: {
    labelKey: "settings.mindmapTheme.presets.sunset",
    config: {
      backgroundColor: "#fff8f1",
      lineColor: "#f97316",
      lineStyle: "curve",
      root: {
        fillColor: "#ea580c",
        color: "#fff7ed",
        borderRadius: 14
      },
      second: {
        fillColor: "#ffffff",
        color: "#7c2d12",
        borderColor: "#fb923c",
        borderWidth: 1,
        borderRadius: 12
      },
      node: {
        fillColor: "transparent",
        color: "#9a3412",
        borderColor: "transparent"
      }
    }
  },
  graphite: {
    labelKey: "settings.mindmapTheme.presets.graphite",
    config: {
      backgroundColor: "#f5f5f4",
      lineColor: "#57534e",
      lineStyle: "direct",
      root: {
        fillColor: "#292524",
        color: "#fafaf9",
        borderRadius: 14
      },
      second: {
        fillColor: "#fafaf9",
        color: "#292524",
        borderColor: "#78716c",
        borderWidth: 1,
        borderRadius: 12
      },
      node: {
        fillColor: "transparent",
        color: "#44403c",
        borderColor: "transparent"
      }
    }
  }
};

export function normalizeMindmapThemePreset(value: unknown): MindmapThemePresetId {
  return typeof value === "string" && value in mindmapThemePresets
    ? (value as MindmapThemePresetId)
    : "default";
}

export function createMindmapTheme(preset: unknown) {
  const presetId = normalizeMindmapThemePreset(preset);
  return {
    template: "default",
    config: cloneSerializable(mindmapThemePresets[presetId].config)
  };
}

export function applyMindmapThemePreset(document: unknown, preset: unknown) {
  const normalized = normalizeMindmapDocument(document);
  return {
    ...normalized,
    theme: createMindmapTheme(preset)
  };
}

export function replaceMindmapThemePreset(document: unknown, preset: unknown) {
  return replaceMindmapDocumentThemeConfig(document, createMindmapTheme(preset).config);
}

export function mergeMindmapThemeSection(
  document: unknown,
  section: "root" | "second" | "node" | "canvas",
  patch: Record<string, unknown>
) {
  if (section === "canvas") {
    return updateMindmapDocumentThemeConfig(document, patch);
  }

  return updateMindmapDocumentThemeConfig(document, {
    [section]: patch
  });
}

export function resolveMindmapThemeConfig(themeConfig: unknown, preset: unknown) {
  return createResolvedMindmapThemeConfig(themeConfig, createMindmapTheme(preset).config);
}

export function ensureMindmapThemePreset(document: unknown, preset: unknown) {
  const normalized = normalizeMindmapDocument(document) as {
    layout?: unknown;
    root?: unknown;
    theme?: {
      template?: string;
      config?: Record<string, unknown>;
    };
  };
  const hasThemeTemplate =
    typeof normalized.theme?.template === "string" && normalized.theme.template.trim().length > 0;
  const hasThemeConfig =
    normalized.theme?.config &&
    typeof normalized.theme.config === "object" &&
    Object.keys(normalized.theme.config).length > 0;

  if (hasThemeTemplate || hasThemeConfig) {
    return normalized;
  }

  return applyMindmapThemePreset(normalized, preset);
}
