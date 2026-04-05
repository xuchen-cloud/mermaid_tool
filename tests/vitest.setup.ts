import { afterEach, beforeEach, vi } from "vitest";

const storageState = new Map<string, string>();
const storageMock = {
  getItem(key: string) {
    return storageState.has(key) ? storageState.get(key)! : null;
  },
  setItem(key: string, value: string) {
    storageState.set(String(key), String(value));
  },
  removeItem(key: string) {
    storageState.delete(String(key));
  },
  clear() {
    storageState.clear();
  }
};

Object.defineProperty(window, "localStorage", {
  configurable: true,
  value: storageMock
});

Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
  configurable: true,
  value: vi.fn()
});

if (typeof Range !== "undefined") {
  Object.defineProperty(Range.prototype, "getClientRects", {
    configurable: true,
    value: () => ({
      length: 0,
      item: () => null,
      [Symbol.iterator]: function* iterator() {}
    })
  });

  Object.defineProperty(Range.prototype, "getBoundingClientRect", {
    configurable: true,
    value: () =>
      ({
        x: 0,
        y: 0,
        top: 0,
        right: 0,
        bottom: 0,
        left: 0,
        width: 0,
        height: 0,
        toJSON() {
          return this;
        }
      }) satisfies DOMRect
  });
}

beforeEach(() => {
  storageMock.clear();
  window.__MERMAID_TOOL_DESKTOP_API__ = undefined;
  document.documentElement.lang = "en";
  document.documentElement.dataset.uiLanguage = "en";
  document.body.innerHTML = "";
});

afterEach(async () => {
  await vi.dynamicImportSettled();
  vi.restoreAllMocks();
  window.__MERMAID_TOOL_DESKTOP_API__ = undefined;
  storageMock.clear();
  document.body.innerHTML = "";
});
