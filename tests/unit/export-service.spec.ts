const saveTextFile = vi.hoisted(() => vi.fn(async ({ defaultPath }: { defaultPath?: string }) => ({
  canceled: false,
  filePath: defaultPath ?? null
})));
const saveBinaryFile = vi.hoisted(() => vi.fn(async ({ defaultPath }: { defaultPath?: string }) => ({
  canceled: false,
  filePath: defaultPath ?? null
})));
const copyImageToClipboard = vi.hoisted(() => vi.fn(async () => true));
const getDesktopApi = vi.hoisted(() =>
  vi.fn(() => ({
    saveTextFile,
    saveBinaryFile,
    copyImageToClipboard
  }))
);

vi.mock("@/services/desktopApi", () => ({
  getDesktopApi,
  isTauriEnvironment: vi.fn(() => true)
}));

import {
  buildExportableSvg,
  copyDrawioImageToClipboard,
  copyMindmapImageToClipboard,
  exportDrawioImageFile,
  exportMindmapMarkdownFile,
  rasterizeSvgToBlob
} from "@/services/exportService";

describe("export service", () => {
  beforeEach(() => {
    saveTextFile.mockClear();
    saveBinaryFile.mockClear();
    copyImageToClipboard.mockClear();
    getDesktopApi.mockClear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("saves draw.io svg exports as text files", async () => {
    const drawioHost = {
      exportAsset: vi.fn(async () => "<svg viewBox=\"0 0 10 10\"></svg>")
    };

    await exportDrawioImageFile({
      drawioHost,
      title: "architecture.drawio",
      format: "svg"
    });

    expect(drawioHost.exportAsset).toHaveBeenCalledWith({ format: "svg" });
    expect(saveTextFile).toHaveBeenCalledWith({
      defaultPath: "architecture.svg",
      filters: [{ name: "SVG", extensions: ["svg"] }],
      text: "<svg viewBox=\"0 0 10 10\"></svg>"
    });
  });

  it("maps jpeg clipboard copies to the mindmap host jpg export", async () => {
    const mindmapHost = {
      exportDataUrl: vi.fn(async () => "data:image/jpeg;base64,xxx")
    };

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        blob: async () => ({
          type: "image/jpeg",
          arrayBuffer: async () => new ArrayBuffer(8)
        })
      }))
    );

    await copyMindmapImageToClipboard({
      mindmapHost,
      title: "brainstorm.mindmap",
      format: "jpeg"
    });

    expect(mindmapHost.exportDataUrl).toHaveBeenCalledWith("jpg", "brainstorm", {
      transparent: false
    });
    expect(copyImageToClipboard).toHaveBeenCalledTimes(1);
  });

  it("requests transparent png exports when copying mindmap images", async () => {
    const mindmapHost = {
      exportDataUrl: vi.fn(async () => "data:image/png;base64,xxx")
    };

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        blob: async () => ({
          type: "image/png",
          arrayBuffer: async () => new ArrayBuffer(8)
        })
      }))
    );

    await copyMindmapImageToClipboard({
      mindmapHost,
      title: "brainstorm.mindmap",
      format: "png"
    });

    expect(mindmapHost.exportDataUrl).toHaveBeenCalledWith("png", "brainstorm", {
      transparent: true
    });
    expect(copyImageToClipboard).toHaveBeenCalledTimes(1);
  });

  it("requests high-resolution draw.io raster exports for file saves", async () => {
    const drawioHost = {
      exportAsset: vi.fn(async () => "data:image/png;base64,xxx")
    };

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        blob: async () => ({
          type: "image/png",
          arrayBuffer: async () => new ArrayBuffer(8)
        })
      }))
    );

    await exportDrawioImageFile({
      drawioHost,
      title: "architecture.drawio",
      format: "png"
    });

    expect(drawioHost.exportAsset).toHaveBeenCalledWith({
      format: "png",
      scale: 3
    });
  });

  it("requests high-resolution draw.io raster exports for clipboard copies", async () => {
    const drawioHost = {
      exportAsset: vi.fn(async () => "data:image/png;base64,xxx")
    };

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        blob: async () => ({
          type: "image/png",
          arrayBuffer: async () => new ArrayBuffer(8)
        })
      }))
    );

    await copyDrawioImageToClipboard({
      drawioHost,
      title: "architecture.drawio",
      format: "png"
    });

    expect(drawioHost.exportAsset).toHaveBeenCalledWith({
      format: "png",
      scale: 3
    });
    expect(copyImageToClipboard).toHaveBeenCalledTimes(1);
  });

  it("exports mindmap markdown from the active host", async () => {
    const mindmapHost = {
      serializeMarkdown: vi.fn(() => "# Brainstorm\n- Idea\n")
    };

    await exportMindmapMarkdownFile({
      mindmapHost,
      title: "brainstorm.mindmap"
    });

    expect(saveTextFile).toHaveBeenCalledWith({
      defaultPath: "brainstorm.md",
      filters: [{ name: "Markdown", extensions: ["md"] }],
      text: "# Brainstorm\n- Idea\n"
    });
  });

  it("normalizes bare hex background colors before raster export serialization", () => {
    const svgMarkup = buildExportableSvg(
      "<svg viewBox=\"0 0 10 10\"><circle cx=\"5\" cy=\"5\" r=\"4\" /></svg>",
      "FFFFFF"
    );

    expect(svgMarkup).toContain("fill=\"#FFFFFF\"");
  });

  it("keeps raster exports transparent when no background color is provided", () => {
    const svgMarkup = buildExportableSvg(
      "<svg viewBox=\"0 0 10 10\"><circle cx=\"5\" cy=\"5\" r=\"4\" /></svg>"
    );

    expect(svgMarkup).not.toContain("<rect");
  });

  it("renders mermaid raster exports at double resolution for sharper output", async () => {
    const originalCreateObjectUrl = URL.createObjectURL;
    const originalRevokeObjectUrl = URL.revokeObjectURL;
    const originalImage = window.Image;
    const drawImage = vi.fn();
    const scale = vi.fn();
    const clearRect = vi.fn();
    const fillRect = vi.fn();
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, "getContext");
    const toBlob = vi.spyOn(HTMLCanvasElement.prototype, "toBlob");

    URL.createObjectURL = vi.fn(() => "blob:mock");
    URL.revokeObjectURL = vi.fn();
    getContext.mockReturnValue({
      scale,
      clearRect,
      fillRect,
      drawImage,
      imageSmoothingEnabled: false,
      imageSmoothingQuality: "low"
    } as unknown as CanvasRenderingContext2D);
    toBlob.mockImplementation(function handleToBlob(callback) {
      callback(new Blob(["mock"], { type: "image/png" }));
    });

    class MockImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;

      set src(_value: string) {
        this.onload?.();
      }
    }

    vi.stubGlobal("Image", MockImage);

    try {
      await rasterizeSvgToBlob(
        "<svg viewBox=\"0 0 10 20\"><circle cx=\"5\" cy=\"10\" r=\"4\" /></svg>",
        "png"
      );

      const canvas = toBlob.mock.instances[0] as HTMLCanvasElement;
      expect(canvas.width).toBe(20);
      expect(canvas.height).toBe(40);
      expect(scale).toHaveBeenCalledWith(2, 2);
      expect(clearRect).toHaveBeenCalledWith(0, 0, 10, 20);
      expect(drawImage).toHaveBeenCalledWith(expect.any(MockImage), 0, 0, 10, 20);
    } finally {
      URL.createObjectURL = originalCreateObjectUrl;
      URL.revokeObjectURL = originalRevokeObjectUrl;
      vi.stubGlobal("Image", originalImage);
    }
  });
});
