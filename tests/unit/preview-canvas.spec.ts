import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";

import PreviewCanvas from "@/features/preview/PreviewCanvas.vue";

describe("PreviewCanvas", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  beforeEach(() => {
    setActivePinia(createPinia());
    globalThis.ResizeObserver = class {
      observe() {}
      disconnect() {}
    } as typeof ResizeObserver;
  });

  it("normalizes responsive Mermaid SVG markup to intrinsic dimensions", async () => {
    const wrapper = mount(PreviewCanvas, {
      props: {
        svgMarkup: `
          <svg
            width="100%"
            viewBox="-50 -10 725 651"
            style="max-width: 725px;"
            xmlns="http://www.w3.org/2000/svg"
          >
            <rect x="0" y="0" width="100" height="100" />
          </svg>
        `,
        backgroundColor: "#ffffff",
        width: 725,
        height: 651,
        scale: 1,
        fitScale: 1,
        autoFit: true
      }
    });

    await flushPromises();

    const svgElement = wrapper.element.querySelector("svg");

    expect(svgElement).not.toBeNull();
    expect(svgElement?.style.width).toBe("725px");
    expect(svgElement?.style.maxWidth).toBe("none");
    expect(svgElement?.style.height).toBe("651px");
  });

  it("fits the whole diagram using the more constrained viewport side", async () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function () {
      return (this as HTMLElement).classList?.contains("scrollbar-subtle") ? 1000 : 0;
    });
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(function () {
      return (this as HTMLElement).classList?.contains("scrollbar-subtle") ? 500 : 0;
    });

    const wrapper = mount(PreviewCanvas, {
      props: {
        svgMarkup: `
          <svg xmlns="http://www.w3.org/2000/svg">
            <rect x="0" y="0" width="100" height="100" />
          </svg>
        `,
        backgroundColor: "#ffffff",
        width: 400,
        height: 800,
        scale: 1,
        fitScale: 1,
        autoFit: true
      }
    });

    await flushPromises();

    const fitScaleEvents = wrapper.emitted("set-fit-scale") ?? [];
    const latestFitScale = fitScaleEvents.at(-1)?.[0];

    expect(latestFitScale).toBe(0.56);
  });

  it("uses the real diagram width as the scrollable stage width when the diagram overflows", async () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function () {
      return (this as HTMLElement).dataset.previewViewport !== undefined ? 1000 : 0;
    });
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(function () {
      return (this as HTMLElement).dataset.previewViewport !== undefined ? 500 : 0;
    });

    const wrapper = mount(PreviewCanvas, {
      props: {
        svgMarkup: `
          <svg xmlns="http://www.w3.org/2000/svg">
            <rect x="0" y="0" width="100" height="100" />
          </svg>
        `,
        backgroundColor: "#ffffff",
        width: 1200,
        height: 600,
        scale: 1,
        fitScale: 1,
        autoFit: false
      }
    });

    await flushPromises();

    const viewport = wrapper.element.querySelector<HTMLElement>("[data-preview-viewport]");
    const stage = viewport?.firstElementChild as HTMLElement | null;
    const host = wrapper.element.querySelector<HTMLElement>("[data-preview-viewport] > div > div");

    expect(stage?.style.width).toBe("1200px");
    expect(host?.style.left).toBe("0px");
  });
});
