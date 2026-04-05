import {
  buildPptThemeFromMermaidConfig,
  normalizeMermaidConfig
} from "@/mermaid-config.js";

let mermaidModulePromise: Promise<any> | null = null;

function getRenderId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `mermaid-${crypto.randomUUID()}`;
  }

  return `mermaid-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

async function loadMermaid() {
  if (!mermaidModulePromise) {
    mermaidModulePromise = import("mermaid").then((module) => module.default ?? module);
  }

  return mermaidModulePromise;
}

export async function renderMermaidSvg(source: string, config: Record<string, unknown>) {
  const mermaid = await loadMermaid();
  const normalizedConfig = normalizeMermaidConfig(config);
  mermaid.initialize(normalizedConfig);

  const renderResult = await mermaid.render(getRenderId(), String(source ?? ""));
  const pptTheme = buildPptThemeFromMermaidConfig(normalizedConfig);

  return {
    svg: renderResult.svg as string,
    bindFunctions: renderResult.bindFunctions as ((element: Element) => void) | undefined,
    config: normalizedConfig,
    previewBackground: pptTheme.canvas.previewBackground
  };
}

export function extractSvgDimensions(svgMarkup: string) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(svgMarkup, "image/svg+xml");
  const svg = doc.documentElement;
  const widthAttribute = svg.getAttribute("width") ?? "";
  const heightAttribute = svg.getAttribute("height") ?? "";
  const width = widthAttribute.trim().endsWith("%")
    ? Number.NaN
    : Number.parseFloat(widthAttribute);
  const height = heightAttribute.trim().endsWith("%")
    ? Number.NaN
    : Number.parseFloat(heightAttribute);

  if (Number.isFinite(width) && Number.isFinite(height)) {
    return { width, height };
  }

  const viewBox = svg.getAttribute("viewBox")?.trim().split(/\s+/).map(Number);
  if (viewBox && viewBox.length === 4 && viewBox.every((value) => Number.isFinite(value))) {
    return {
      width: viewBox[2] ?? 1200,
      height: viewBox[3] ?? 800
    };
  }

  return { width: 1200, height: 800 };
}
