import { extractSvgDimensions } from "@/services/mermaidRenderer";
import { getDesktopApi, isTauriEnvironment } from "@/services/desktopApi";

const DRAWIO_RASTER_EXPORT_SCALE = 3;
const MERMAID_RASTER_EXPORT_SCALE = 2;

async function dataUrlToBlob(dataUrl: string) {
  const response = await fetch(dataUrl);
  if (!response.ok) {
    throw new Error("Failed to decode exported data.");
  }

  return await response.blob();
}

export function getSafeExportTitle(name: string) {
  const base = String(name ?? "diagram")
    .replace(/\.[^.]+$/, "")
    .trim();

  return base || "diagram";
}

function resolveThemeColor(variableName: string, fallback: string) {
  if (typeof window === "undefined") {
    return fallback;
  }

  const value = window.getComputedStyle(document.documentElement)
    .getPropertyValue(variableName)
    .trim();

  return value || fallback;
}

function normalizeCssColor(value: string | null | undefined, fallback: string) {
  const trimmed = String(value ?? "").trim();

  if (!trimmed) {
    return fallback;
  }

  if (/^#[0-9a-f]{3,8}$/iu.test(trimmed)) {
    return trimmed;
  }

  if (/^[0-9a-f]{3,8}$/iu.test(trimmed)) {
    return `#${trimmed}`;
  }

  return trimmed;
}

function getParentDirectory(filePath: string) {
  const normalizedPath = String(filePath ?? "").replace(/\\/g, "/");
  const lastSlashIndex = normalizedPath.lastIndexOf("/");
  return lastSlashIndex > 0 ? normalizedPath.slice(0, lastSlashIndex) : normalizedPath;
}

function pathWithinRoot(rootPath: string | null | undefined, filePath: string | null | undefined) {
  if (!rootPath || !filePath) {
    return false;
  }

  return filePath === rootPath || filePath.startsWith(`${rootPath}/`) || filePath.startsWith(`${rootPath}\\`);
}

function getRasterFormatExtension(format: "png" | "jpeg") {
  return format === "png" ? "png" : "jpg";
}

function getRasterFormatLabel(format: "png" | "jpeg") {
  return format === "png" ? "PNG" : "JPG";
}

function stripSvgExportSizing(svg: Element) {
  const style = (svg as SVGElement).style;
  if (!style) {
    return;
  }

  style.removeProperty("width");
  style.removeProperty("height");
  style.removeProperty("max-width");
  style.removeProperty("max-height");
  style.removeProperty("min-width");
  style.removeProperty("min-height");

  if (!style.length) {
    svg.removeAttribute("style");
  }
}

function extractRenderedSvgDimensions(svgElement: SVGSVGElement) {
  const viewBox = svgElement.viewBox?.baseVal;
  if (viewBox?.width && viewBox?.height) {
    return {
      width: viewBox.width,
      height: viewBox.height
    };
  }

  return extractSvgDimensions(new XMLSerializer().serializeToString(svgElement));
}

function serializeSvgElement(
  svgElement: SVGSVGElement,
  options: {
    backgroundColor?: string | null;
  } = {}
) {
  const clone = svgElement.cloneNode(true) as SVGSVGElement;
  const { width, height } = extractRenderedSvgDimensions(svgElement);

  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  clone.setAttribute("xmlns:xlink", "http://www.w3.org/1999/xlink");
  clone.setAttribute("width", String(width));
  clone.setAttribute("height", String(height));
  clone.setAttribute("viewBox", clone.getAttribute("viewBox") || `0 0 ${width} ${height}`);
  stripSvgExportSizing(clone);

  if (options.backgroundColor) {
    const background = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    background.setAttribute("x", "0");
    background.setAttribute("y", "0");
    background.setAttribute("width", String(width));
    background.setAttribute("height", String(height));
    background.setAttribute("fill", options.backgroundColor);
    clone.insertBefore(background, clone.firstChild);
  }

  return new XMLSerializer().serializeToString(clone);
}

async function blobToImage(blob: Blob) {
  const imageUrl = URL.createObjectURL(blob);

  try {
    return await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("Failed to decode image export."));
      image.src = imageUrl;
    });
  } finally {
    URL.revokeObjectURL(imageUrl);
  }
}

async function convertBlobToRasterFormat(
  blob: Blob,
  format: "png" | "jpeg",
  backgroundColor = resolveThemeColor("--color-bg-subtle", "#fbfbfa")
) {
  const resolvedBackgroundColor = normalizeCssColor(backgroundColor, "#fbfbfa");

  if (format === "png" && blob.type === "image/png") {
    return blob;
  }

  if (format === "jpeg" && blob.type === "image/jpeg") {
    return blob;
  }

  const image = await blobToImage(blob);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.naturalWidth || image.width || 1));
  canvas.height = Math.max(1, Math.round(image.naturalHeight || image.height || 1));

  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("Canvas 2D context is unavailable.");
  }

  if (format === "jpeg") {
    context.fillStyle = resolvedBackgroundColor;
    context.fillRect(0, 0, canvas.width, canvas.height);
  } else {
    context.clearRect(0, 0, canvas.width, canvas.height);
  }

  context.drawImage(image, 0, 0, canvas.width, canvas.height);

  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (nextBlob) => {
        if (!nextBlob) {
          reject(new Error("Canvas export returned an empty blob."));
          return;
        }

        resolve(nextBlob);
      },
      format === "png" ? "image/png" : "image/jpeg",
      format === "png" ? undefined : 0.92
    );
  });
}

async function saveTextExportFile(options: {
  defaultPath: string;
  filters: { name: string; extensions: string[] }[];
  text: string;
}) {
  const desktopApi = getDesktopApi(["saveTextFile"]);
  return await desktopApi.saveTextFile(options);
}

async function saveBinaryExportFile(options: {
  defaultPath: string;
  filters: { name: string; extensions: string[] }[];
  blob: Blob;
}) {
  const desktopApi = getDesktopApi(["saveBinaryFile"]);
  return await desktopApi.saveBinaryFile({
    defaultPath: options.defaultPath,
    filters: options.filters,
    buffer: await options.blob.arrayBuffer()
  });
}

async function copyBlobToClipboard(blob: Blob) {
  if (isTauriEnvironment()) {
    const desktopApi = getDesktopApi(["copyImageToClipboard"]);
    await desktopApi.copyImageToClipboard({
      buffer: await blob.arrayBuffer()
    });
    return;
  }

  await navigator.clipboard.write([
    new ClipboardItem({
      [blob.type]: blob
    })
  ]);
}

function resolveMindmapHost(host: any) {
  if (!host?.exportDataUrl) {
    throw new Error("Mindmap editor is unavailable.");
  }

  return host;
}

function resolveDrawioHost(host: any) {
  if (!host?.exportAsset) {
    throw new Error("draw.io editor is unavailable.");
  }

  return host;
}

export function buildExportableSvg(
  svgMarkup: string,
  backgroundColor?: string | null
) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(svgMarkup, "image/svg+xml");
  const svg = doc.documentElement;
  const { width, height } = extractSvgDimensions(svgMarkup);

  svg.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  svg.setAttribute("xmlns:xlink", "http://www.w3.org/1999/xlink");
  svg.setAttribute("width", String(width));
  svg.setAttribute("height", String(height));
  svg.setAttribute("viewBox", svg.getAttribute("viewBox") || `0 0 ${width} ${height}`);
  stripSvgExportSizing(svg);

  if (backgroundColor) {
    const resolvedBackgroundColor = normalizeCssColor(backgroundColor, "#fbfbfa");
    const background = doc.createElementNS("http://www.w3.org/2000/svg", "rect");
    background.setAttribute("x", "0");
    background.setAttribute("y", "0");
    background.setAttribute("width", String(width));
    background.setAttribute("height", String(height));
    background.setAttribute("fill", resolvedBackgroundColor);
    svg.insertBefore(background, svg.firstChild);
  }

  return new XMLSerializer().serializeToString(svg);
}

export async function rasterizeSvgToBlob(
  svgMarkup: string,
  format: "png" | "jpeg",
  backgroundColor?: string | null,
  scale = MERMAID_RASTER_EXPORT_SCALE
) {
  const resolvedScale = Math.max(1, Number(scale) || MERMAID_RASTER_EXPORT_SCALE);
  const resolvedBackgroundColor =
    format === "jpeg"
      ? normalizeCssColor(
          backgroundColor,
          resolveThemeColor("--color-bg-subtle", "#fbfbfa")
        )
      : null;
  const preparedSvg = buildExportableSvg(svgMarkup, resolvedBackgroundColor);
  const { width, height } = extractSvgDimensions(preparedSvg);
  const imageBlob = new Blob([preparedSvg], { type: "image/svg+xml;charset=utf-8" });
  const imageUrl = URL.createObjectURL(imageBlob);

  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const nextImage = new Image();
      nextImage.onload = () => resolve(nextImage);
      nextImage.onerror = () => reject(new Error("Failed to rasterize SVG."));
      nextImage.src = imageUrl;
    });

    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * resolvedScale));
    canvas.height = Math.max(1, Math.round(height * resolvedScale));
    const context = canvas.getContext("2d");

    if (!context) {
      throw new Error("Canvas 2D context is unavailable.");
    }

    context.scale(resolvedScale, resolvedScale);
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";

    if (format === "jpeg" && resolvedBackgroundColor) {
      context.fillStyle = resolvedBackgroundColor;
      context.fillRect(0, 0, width, height);
    } else {
      context.clearRect(0, 0, width, height);
    }

    context.drawImage(image, 0, 0, width, height);

    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            reject(new Error("Canvas export returned an empty blob."));
            return;
          }

          resolve(blob);
        },
        format === "png" ? "image/png" : "image/jpeg",
        format === "png" ? undefined : 0.92
      );
    });
  } finally {
    URL.revokeObjectURL(imageUrl);
  }
}

export async function exportSvgFile(options: {
  svgMarkup: string;
  title: string;
  svgElement?: SVGSVGElement | null;
}) {
  return await saveTextExportFile({
    defaultPath: `${getSafeExportTitle(options.title)}.svg`,
    filters: [{ name: "SVG", extensions: ["svg"] }],
    text: options.svgElement
      ? serializeSvgElement(options.svgElement)
      : options.svgMarkup
  });
}

export async function exportRasterFile(options: {
  svgMarkup: string;
  title: string;
  format: "png" | "jpeg";
  backgroundColor?: string;
  svgElement?: SVGSVGElement | null;
}) {
  const blob = options.svgElement
    ? await rasterizeSvgToBlob(
        serializeSvgElement(options.svgElement),
        options.format,
        options.backgroundColor
      )
    : await rasterizeSvgToBlob(
        options.svgMarkup,
        options.format,
        options.backgroundColor
      );
  const extension = getRasterFormatExtension(options.format);

  return await saveBinaryExportFile({
    defaultPath: `${getSafeExportTitle(options.title)}.${extension}`,
    filters: [
      {
        name: getRasterFormatLabel(options.format),
        extensions: [extension]
      }
    ],
    blob
  });
}

export async function copyRasterToClipboard(options: {
  svgMarkup: string;
  format: "png" | "jpeg";
  backgroundColor?: string;
  svgElement?: SVGSVGElement | null;
}) {
  const blob = options.svgElement
    ? await rasterizeSvgToBlob(
        serializeSvgElement(options.svgElement),
        options.format,
        options.backgroundColor
      )
    : await rasterizeSvgToBlob(
        options.svgMarkup,
        options.format,
        options.backgroundColor
      );
  await copyBlobToClipboard(blob);
}

export async function exportPptxFile(options: {
  source: string;
  title: string;
  mermaidConfig: Record<string, unknown>;
}) {
  const [
    { createMermaidDocumentCache, buildPptDiagramFromDocument, isPptExportableSource },
    { buildPptThemeFromMermaidConfig },
    { buildDiagramPptxBytes }
  ] = await Promise.all([
    import("@/app/mermaid-document.js"),
    import("@/mermaid-config.js"),
    import("@/ppt/export-pptx.js")
  ]);

  if (!isPptExportableSource(options.source)) {
    throw new Error(
      "PPT export currently supports Flowchart, Sequence, Pie, Journey, Class, ER, and State diagrams only."
    );
  }

  const desktopApi = getDesktopApi(["saveBinaryFile"]);
  const cache = createMermaidDocumentCache();
  const document = cache.resolve(options.source);
  const pptTheme = buildPptThemeFromMermaidConfig(options.mermaidConfig);
  const bytes = await buildDiagramPptxBytes(buildPptDiagramFromDocument(document, pptTheme));

  return desktopApi.saveBinaryFile({
    defaultPath: `${getSafeExportTitle(options.title)}.pptx`,
    filters: [{ name: "PowerPoint", extensions: ["pptx"] }],
    buffer: bytes
  });
}

export async function exportDrawioFile(options: {
  source: string;
  title: string;
  currentPath?: string | null;
  workspaceRoot?: string | null;
}) {
  const { convertMermaidToDrawioXml } = await import("@/drawio/drawio-host.js");
  const xml = await convertMermaidToDrawioXml({
    source: options.source,
    title: options.title
  });
  const desktopApi = getDesktopApi([
    "createWorkspaceEntry",
    "writeTextFile",
    "saveTextFile"
  ]);

  if (pathWithinRoot(options.workspaceRoot, options.currentPath)) {
    const result = await desktopApi.createWorkspaceEntry({
      parentPath: getParentDirectory(String(options.currentPath)),
      kind: "file",
      fileType: "drawio",
      name: getSafeExportTitle(options.title)
    });

    await desktopApi.writeTextFile({
      filePath: result.path,
      text: xml
    });

    return {
      filePath: result.path,
      openedInWorkspace: true
    };
  }

  const result = await desktopApi.saveTextFile({
    defaultPath: `${getSafeExportTitle(options.title)}.drawio`,
    filters: [{ name: "draw.io", extensions: ["drawio"] }],
    text: xml
  });

  return {
    filePath: result.filePath ?? null,
    openedInWorkspace: pathWithinRoot(options.workspaceRoot, result.filePath ?? null)
  };
}

export async function exportMindmapFile(options: {
  source: string;
  title: string;
  currentPath?: string | null;
  workspaceRoot?: string | null;
}) {
  const [{ convertMermaidMindmapToDocument }, { serializeMindmapDocument }] = await Promise.all([
    import("@/mindmap/mermaid-mindmap-converter.js"),
    import("@/mindmap/simple-mind-map-host.js")
  ]);
  const document = convertMermaidMindmapToDocument(options.source);
  const text = serializeMindmapDocument(document);
  const desktopApi = getDesktopApi([
    "createWorkspaceEntry",
    "writeTextFile",
    "saveTextFile"
  ]);

  if (pathWithinRoot(options.workspaceRoot, options.currentPath)) {
    const result = await desktopApi.createWorkspaceEntry({
      parentPath: getParentDirectory(String(options.currentPath)),
      kind: "file",
      fileType: "mindmap",
      name: getSafeExportTitle(options.title)
    });

    await desktopApi.writeTextFile({
      filePath: result.path,
      text
    });

    return {
      filePath: result.path,
      openedInWorkspace: true
    };
  }

  const result = await desktopApi.saveTextFile({
    defaultPath: `${getSafeExportTitle(options.title)}.mindmap`,
    filters: [{ name: "Mindmap", extensions: ["mindmap"] }],
    text
  });

  return {
    filePath: result.filePath ?? null,
    openedInWorkspace: pathWithinRoot(options.workspaceRoot, result.filePath ?? null)
  };
}

export async function exportTextDataUrlToFile(options: {
  dataUrl: string;
  defaultPath: string;
  filters: { name: string; extensions: string[] }[];
}) {
  const blob = await dataUrlToBlob(options.dataUrl);
  return await saveTextExportFile({
    defaultPath: options.defaultPath,
    filters: options.filters,
    text: await blob.text()
  });
}

export async function exportDrawioImageFile(options: {
  drawioHost: any;
  title: string;
  format: "svg" | "png" | "jpeg";
}) {
  const drawioHost = resolveDrawioHost(options.drawioHost);
  if (options.format === "svg") {
    const svgMarkup = String(await drawioHost.exportAsset({ format: "svg" }) ?? "");
    return await saveTextExportFile({
      defaultPath: `${getSafeExportTitle(options.title)}.svg`,
      filters: [{ name: "SVG", extensions: ["svg"] }],
      text: svgMarkup
    });
  }

  const pngBlob = await dataUrlToBlob(
    await drawioHost.exportAsset({
      format: "png",
      scale: DRAWIO_RASTER_EXPORT_SCALE
    })
  );
  const blob = await convertBlobToRasterFormat(pngBlob, options.format);
  const extension = getRasterFormatExtension(options.format);

  return await saveBinaryExportFile({
    defaultPath: `${getSafeExportTitle(options.title)}.${extension}`,
    filters: [{ name: getRasterFormatLabel(options.format), extensions: [extension] }],
    blob
  });
}

export async function copyDrawioImageToClipboard(options: {
  drawioHost: any;
  title: string;
  format: "png" | "jpeg";
}) {
  const drawioHost = resolveDrawioHost(options.drawioHost);
  const pngBlob = await dataUrlToBlob(
    await drawioHost.exportAsset({
      format: "png",
      scale: DRAWIO_RASTER_EXPORT_SCALE
    })
  );
  const blob = await convertBlobToRasterFormat(pngBlob, options.format);
  await copyBlobToClipboard(blob);
}

export async function exportMindmapImageFile(options: {
  mindmapHost: any;
  title: string;
  format: "svg" | "png" | "jpeg";
}) {
  const mindmapHost = resolveMindmapHost(options.mindmapHost);

  if (options.format === "svg") {
    return await exportTextDataUrlToFile({
      dataUrl: await mindmapHost.exportDataUrl("svg", getSafeExportTitle(options.title)),
      defaultPath: `${getSafeExportTitle(options.title)}.svg`,
      filters: [{ name: "SVG", extensions: ["svg"] }]
    });
  }

  const normalizedFormat = options.format === "png" ? "png" : "jpg";
  const blob = await dataUrlToBlob(
    await mindmapHost.exportDataUrl(normalizedFormat, getSafeExportTitle(options.title))
  );
  const extension = getRasterFormatExtension(options.format);

  return await saveBinaryExportFile({
    defaultPath: `${getSafeExportTitle(options.title)}.${extension}`,
    filters: [{ name: getRasterFormatLabel(options.format), extensions: [extension] }],
    blob
  });
}

export async function copyMindmapImageToClipboard(options: {
  mindmapHost: any;
  title: string;
  format: "png" | "jpeg";
}) {
  const mindmapHost = resolveMindmapHost(options.mindmapHost);
  const normalizedFormat = options.format === "png" ? "png" : "jpg";
  const blob = await dataUrlToBlob(
    await mindmapHost.exportDataUrl(normalizedFormat, getSafeExportTitle(options.title), {
      transparent: options.format === "png"
    })
  );
  await copyBlobToClipboard(blob);
}

export async function exportMindmapMarkdownFile(options: {
  mindmapHost: any;
  title: string;
}) {
  const mindmapHost = options.mindmapHost;
  if (typeof mindmapHost?.serializeMarkdown !== "function" && !mindmapHost?.exportDataUrl) {
    throw new Error("Mindmap editor is unavailable.");
  }

  const text =
    typeof mindmapHost?.serializeMarkdown === "function"
      ? String(mindmapHost.serializeMarkdown() ?? "")
      : await (await dataUrlToBlob(
          await mindmapHost.exportDataUrl("md", getSafeExportTitle(options.title))
        )).text();

  return await saveTextExportFile({
    defaultPath: `${getSafeExportTitle(options.title)}.md`,
    filters: [{ name: "Markdown", extensions: ["md"] }],
    text
  });
}
