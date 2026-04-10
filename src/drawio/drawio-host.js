const DEFAULT_DRAWIO_EDITOR_PATH = "./vendor/drawio/index.html";
const DEFAULT_DRAWIO_INIT_TIMEOUT_MS = 30000;
const DEFAULT_DRAWIO_TIMEOUT_MS = 120000;
const DRAWIO_MENU_REQUEST_TIMEOUT_MS = 15000;
const DRAWIO_AUTOSAVE_DELAY_MS = 240;
const DRAWIO_EMBED_PROFILE = "mermaid-shell-v1";
const DRAWIO_EMBED_CHROME_POLICY = "outer-zoom-only";
// Bump this whenever we change embedded draw.io vendor assets that need a fresh
// iframe load, such as the shell adapter or host theme/chrome styles. The
// embedded editor can otherwise keep serving stale vendor resources even after
// the host app reloads in dev.
const DRAWIO_EMBED_REV = "2026-04-06-shell-v7";

/**
 * @typedef {{
 *   kind: "separator"
 * }} DrawioHostMenuSeparatorNode
 *
 * @typedef {{
 *   kind: "item",
 *   label: string,
 *   commandId: string | null,
 *   enabled: boolean,
 *   checked: boolean,
 *   shortcut: string | null
 * }} DrawioHostMenuActionNode
 *
 * @typedef {{
 *   kind: "submenu",
 *   label: string,
 *   enabled: boolean,
 *   shortcut: string | null,
 *   children: DrawioHostMenuNode[]
 * }} DrawioHostMenuSubmenuNode
 *
 * @typedef {DrawioHostMenuSeparatorNode | DrawioHostMenuActionNode | DrawioHostMenuSubmenuNode} DrawioHostMenuNode
 */

export function normalizeDrawioEmbedLanguage(language) {
  const normalized = String(language ?? "").trim().toLowerCase();
  return normalized === "zh" || normalized === "zh-cn" ? "zh" : "en";
}

export function buildDrawioEditorUrl(editorPath = DEFAULT_DRAWIO_EDITOR_PATH, params = {}) {
  const url = new URL(editorPath, window.location.href);
  const searchParams = new URLSearchParams({
    offline: "1",
    embed: "1",
    dev: "1",
    proto: "json",
    ui: "min",
    // This only affects draw.io's generic toolbar. The duplicated zoom controls
    // in our embed are controlled by the shell adapter's chrome policy.
    toolbar: "0",
    embedProfile: DRAWIO_EMBED_PROFILE,
    embedRev: DRAWIO_EMBED_REV,
    embedChromePolicy: DRAWIO_EMBED_CHROME_POLICY,
    dark: "0",
    spin: "1",
    libraries: "1",
    noSaveBtn: "1",
    noExitBtn: "1",
    saveAndExit: "0",
    modified: "0",
    pwa: "0",
    ...params
  });

  url.search = searchParams.toString();
  return url.toString();
}

export function createDrawioHost(options) {
  return new DrawioHost(options);
}

export async function convertMermaidToDrawioXml(options) {
  const source = String(options?.source ?? "").trim();
  if (!source) {
    throw new Error("Mermaid source is empty.");
  }

  const mountNode = document.createElement("div");
  mountNode.className = "drawio-session-sandbox";
  document.body.appendChild(mountNode);

  try {
    return await runTemporaryDrawioSession({
      editorPath: options?.editorPath,
      timeoutMs: options?.timeoutMs,
      onInit(postMessage) {
        postMessage({
          action: "load",
          descriptor: {
            format: "mermaid",
            data: source
          },
          title: options?.title ?? "Mermaid Import",
          noSaveBtn: "1",
          noExitBtn: "1",
          saveAndExit: "0",
          modified: "0"
        });
      },
      onEvent(message, postMessage, controls) {
        if (message.event === "load") {
          const xml = String(message.xml ?? "").trim();
          if (xml) {
            controls.resolve(xml);
            return;
          }

          postMessage({
            action: "export",
            format: "xml"
          });
          return;
        }

        if (message.event === "export") {
          const xml = String(message.xml ?? message.data ?? "").trim();
          if (!xml) {
            controls.reject(new Error("draw.io export did not include XML."));
            return;
          }

          controls.resolve(xml);
          return;
        }

        if (message.event === "exit") {
          controls.reject(new Error("draw.io conversion exited before export completed."));
        }
      },
      mountNode
    });
  } finally {
    mountNode.remove();
  }
}

export async function validateDrawioXml(options) {
  const xml = String(options?.xml ?? "").trim();
  if (!xml) {
    throw new Error("draw.io XML is empty.");
  }

  const mountNode = document.createElement("div");
  mountNode.className = "drawio-session-sandbox";
  document.body.appendChild(mountNode);

  try {
    return await runTemporaryDrawioSession({
      editorPath: options?.editorPath,
      timeoutMs: options?.timeoutMs,
      onInit(postMessage) {
        postMessage({
          action: "load",
          xml,
          autosave: "0",
          title: options?.title ?? "draw.io Validation",
          noSaveBtn: "1",
          noExitBtn: "1",
          saveAndExit: "0",
          modified: "0"
        });
      },
      onEvent(message, postMessage, controls) {
        if (message.event === "load") {
          postMessage({
            action: "export",
            format: "xml"
          });
          return;
        }

        if (message.event === "export") {
          const exportedXml = String(message.xml ?? message.data ?? "").trim();
          if (!exportedXml) {
            controls.reject(new Error("draw.io export did not include XML."));
            return;
          }

          controls.resolve(exportedXml);
          return;
        }

        if (message.event === "exit") {
          controls.reject(new Error("draw.io validation exited before export completed."));
        }
      },
      mountNode
    });
  } finally {
    mountNode.remove();
  }
}

export async function exportDrawioXmlPreviewDataUrl(options) {
  const xml = String(options?.xml ?? "").trim();
  if (!xml) {
    throw new Error("draw.io XML is empty.");
  }

  const mountNode = document.createElement("div");
  mountNode.className = "drawio-session-sandbox";
  document.body.appendChild(mountNode);

  try {
    return await runTemporaryDrawioSession({
      editorPath: options?.editorPath,
      timeoutMs: options?.timeoutMs,
      onInit(postMessage) {
        postMessage({
          action: "load",
          xml,
          autosave: "0",
          title: options?.title ?? "draw.io Preview",
          noSaveBtn: "1",
          noExitBtn: "1",
          saveAndExit: "0",
          modified: "0"
        });
      },
      onEvent(message, postMessage, controls) {
        if (message.event === "load") {
          postMessage({
            action: "export",
            format: "png"
          });
          return;
        }

        if (message.event === "export") {
          const exportedData = normalizeDrawioExportPayload("png", message);
          if (!exportedData) {
            controls.reject(new Error("draw.io export did not include PNG data."));
            return;
          }

          controls.resolve(exportedData);
          return;
        }

        if (message.event === "exit") {
          controls.reject(new Error("draw.io preview export exited before completion."));
        }
      },
      mountNode
    });
  } finally {
    mountNode.remove();
  }
}

class DrawioHost {
  constructor({
    mountNode,
    editorPath = DEFAULT_DRAWIO_EDITOR_PATH,
    language,
    onSave,
    onLoaded,
    onError
  }) {
    this.mountNode = mountNode;
    this.editorPath = editorPath;
    this.onSave = onSave;
    this.onLoaded = onLoaded;
    this.onError = onError;
    this.language = normalizeDrawioEmbedLanguage(language);
    this.iframe = null;
    this.ready = false;
    this.initializing = null;
    this.pendingLoad = null;
    this.pendingExport = null;
    this.activeDocument = null;
    this.pendingXml = null;
    this.pendingSaveReason = "autosave";
    this.saveTimer = null;
    this.pendingSavePromise = null;
    this.menuRequestSequence = 0;
    this.pendingMenuRequests = new Map();
    this.layoutInsets = {
      safeInsetLeft: 0,
      safeInsetRight: 0,
      railWidth: 12
    };
    this.boundMessageHandler = (event) => this.handleWindowMessage(event);
  }

  async openDocument({ filePath, xml, title }) {
    this.activeDocument = {
      filePath,
      title: String(title ?? "")
    };

    this.mountNode.hidden = false;
    await this.ensureReady();
    this.postLayoutInsets();
    await this.loadXmlDocument(String(xml ?? ""), title);
  }

  async replaceXml({ xml, title }) {
    await this.ensureReady();
    this.postLayoutInsets();
    await this.loadXmlDocument(String(xml ?? ""), title ?? this.activeDocument?.title ?? "");
  }

  async exportXml() {
    return await this.requestExport({
      action: "export",
      format: "xml"
    }, "xml");
  }

  async exportAsset({ format, scale }) {
    if (format !== "svg" && format !== "png") {
      throw new Error(`Unsupported draw.io export format "${String(format ?? "")}".`);
    }

    const normalizedScale = format === "png" && Number.isFinite(scale)
      ? Math.max(1, Number(scale))
      : undefined;

    return await this.requestExport(
      {
        action: "export",
        format,
        ...(normalizedScale ? { scale: normalizedScale } : {}),
        ...(format === "svg" ? { asText: true } : {})
      },
      format
    );
  }

  async zoomIn() {
    await this.sendMermaidCommand("zoomIn");
  }

  async zoomOut() {
    await this.sendMermaidCommand("zoomOut");
  }

  async fit() {
    await this.sendMermaidCommand("fit");
  }

  async fetchMenuModel(menuId) {
    const normalizedMenuId = normalizeDrawioMenuModelId(menuId);
    await this.ensureReady();

    return await new Promise((resolve, reject) => {
      const requestId = `menu-${++this.menuRequestSequence}`;
      const timeout = window.setTimeout(() => {
        const error = new Error(`Timed out while loading the draw.io ${normalizedMenuId} menu.`);
        this.pendingMenuRequests.delete(requestId);
        reject(error);
      }, DRAWIO_MENU_REQUEST_TIMEOUT_MS);

      this.pendingMenuRequests.set(requestId, {
        menuId: normalizedMenuId,
        resolve,
        reject,
        timeout
      });

      this.postMessage({
        action: "mermaidMenuRequest",
        requestId,
        menuId: normalizedMenuId
      });
    });
  }

  async invokeMenuEntry(commandId) {
    const normalizedCommandId = String(commandId ?? "").trim();
    if (!normalizedCommandId) {
      return;
    }

    await this.ensureReady();
    this.postMessage({
      action: "mermaidMenuInvoke",
      commandId: normalizedCommandId
    });
  }

  async toggleShapesPanel() {
    await this.sendMermaidCommand("toggleShapes");
  }

  async toggleFormatPanel() {
    await this.sendMermaidCommand("toggleFormat");
  }

  async stageXmlForSave(xml, reason = "external") {
    this.queueSave(String(xml ?? ""), reason, true);
    if (this.pendingSavePromise) {
      await this.pendingSavePromise;
    }
  }

  setFilePath(filePath) {
    if (this.activeDocument) {
      this.activeDocument.filePath = filePath;
    }
  }

  updateLayoutInsets(nextInsets = {}) {
    this.layoutInsets = {
      ...this.layoutInsets,
      ...sanitizeLayoutInsets(nextInsets)
    };

    this.postLayoutInsets();
  }

  setLanguage(nextLanguage) {
    const normalizedLanguage = normalizeDrawioEmbedLanguage(nextLanguage);

    if (normalizedLanguage === this.language) {
      return;
    }

    this.language = normalizedLanguage;
    this.postLanguage();
  }

  hide() {
    this.mountNode.hidden = true;
  }

  async flush() {
    window.clearTimeout(this.saveTimer);
    this.saveTimer = null;

    if (this.pendingXml !== null) {
      await this.commitSave(this.pendingSaveReason);
    } else if (this.pendingSavePromise) {
      await this.pendingSavePromise;
    }
  }

  destroy() {
    window.clearTimeout(this.saveTimer);
    this.saveTimer = null;
    window.removeEventListener("message", this.boundMessageHandler);
    this.pendingLoad?.reject?.(new Error("draw.io session was destroyed."));
    this.pendingLoad = null;
    this.pendingExport?.reject?.(new Error("draw.io export was destroyed."));
    this.pendingExport = null;
    this.rejectPendingMenuRequests(new Error("draw.io menu request was destroyed."));

    if (this.iframe) {
      this.iframe.remove();
      this.iframe = null;
    }

    this.ready = false;
    this.initializing = null;
    this.activeDocument = null;
    this.pendingXml = null;
    this.pendingSavePromise = null;
  }

  async ensureReady() {
    if (this.ready && this.iframe?.contentWindow) {
      return;
    }

    if (!this.initializing) {
      this.initializing = new Promise((resolve, reject) => {
        this.mountNode.innerHTML = "";
        this.iframe = document.createElement("iframe");
        this.iframe.className = "drawio-frame";
        this.iframe.title = "draw.io editor";
        this.iframe.src = buildDrawioEditorUrl(this.editorPath, {
          embedLanguage: this.language
        });
        this.mountNode.appendChild(this.iframe);
        this.readyResolve = resolve;
        this.readyReject = reject;
        window.addEventListener("message", this.boundMessageHandler);
      }).finally(() => {
        this.initializing = null;
      });
    }

    await this.initializing;
  }

  async loadXmlDocument(xml, title) {
    await new Promise((resolve, reject) => {
      this.pendingLoad?.reject?.(new Error("draw.io load was interrupted."));
      this.pendingLoad = { resolve, reject };
      this.postMessage({
        action: "load",
        xml,
        autosave: "1",
        title: String(title ?? ""),
        noSaveBtn: "1",
        noExitBtn: "1",
        saveAndExit: "0",
        modified: "0"
      });
    });
  }

  async requestExport(message, kind) {
    await this.ensureReady();

    return await new Promise((resolve, reject) => {
      this.pendingExport?.reject?.(new Error("draw.io export was interrupted."));
      this.pendingExport = { resolve, reject, kind };
      this.postMessage(message);
    });
  }

  handleWindowMessage(event) {
    if (!this.iframe?.contentWindow || event.source !== this.iframe.contentWindow) {
      return;
    }

    const message = parseDrawioMessage(event.data);
    if (!message) {
      return;
    }

    if (message.error != null) {
      if (shouldIgnoreDrawioMessageError(message)) {
        return;
      }

      const errorText =
        typeof message.error === "string"
          ? message.error
          : message.error.message || JSON.stringify(message.error);
      const error = new Error(errorText);
      this.readyReject?.(error);
      this.readyResolve = null;
      this.readyReject = null;
      this.pendingLoad?.reject?.(error);
      this.pendingLoad = null;
      this.pendingExport?.reject?.(error);
      this.pendingExport = null;
      this.rejectPendingMenuRequests(error);
      this.reportError(error);
      return;
    }

    if (message.event === "init") {
      this.ready = true;
      this.postLayoutInsets();
      this.postLanguage();
      this.readyResolve?.();
      this.readyResolve = null;
      this.readyReject = null;
      return;
    }

    if (message.event === "load") {
      this.pendingLoad?.resolve?.();
      this.pendingLoad = null;
      this.onLoaded?.(message);
      return;
    }

    if (message.event === "export") {
      const pendingExportKind = this.pendingExport?.kind ?? "xml";
      const exportedData = normalizeDrawioExportPayload(pendingExportKind, message);
      if (!exportedData) {
        const error = new Error(
          pendingExportKind === "xml"
            ? "draw.io export did not include XML."
            : `draw.io export did not include ${pendingExportKind.toUpperCase()} data.`
        );
        this.pendingExport?.reject?.(error);
        this.pendingExport = null;
        this.reportError(error);
        return;
      }

      this.pendingExport?.resolve?.(exportedData);
      this.pendingExport = null;
      return;
    }

    if (message.event === "mermaidMenuModel") {
      const requestId = String(message.requestId ?? "").trim();
      const pendingMenuRequest = this.pendingMenuRequests.get(requestId);

      if (!pendingMenuRequest) {
        return;
      }

      window.clearTimeout(pendingMenuRequest.timeout);
      this.pendingMenuRequests.delete(requestId);
      pendingMenuRequest.resolve(normalizeDrawioMenuModelPayload(message.items));
      return;
    }

    if (message.event === "autosave") {
      this.queueSave(message.xml, "autosave");
      return;
    }

    if (message.event === "save") {
      this.queueSave(message.xml, message.exit ? "save-exit" : "save", true);
      return;
    }

    if (message.event === "exit") {
      this.flush().catch((error) => this.reportError(error));
      return;
    }
  }

  queueSave(xml, reason, immediate = false) {
    this.pendingXml = String(xml ?? "");
    this.pendingSaveReason = reason ?? "autosave";

    if (immediate) {
      void this.commitSave(this.pendingSaveReason);
      return;
    }

    window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => {
      void this.commitSave(this.pendingSaveReason);
    }, DRAWIO_AUTOSAVE_DELAY_MS);
  }

  async commitSave(reason) {
    window.clearTimeout(this.saveTimer);
    this.saveTimer = null;

    const xml = this.pendingXml;
    const filePath = this.activeDocument?.filePath;
    if (xml === null || !filePath || typeof this.onSave !== "function") {
      this.pendingXml = null;
      return;
    }

    this.pendingXml = null;
    const savePromise = Promise.resolve(this.onSave({ filePath, xml, reason }))
      .catch((error) => {
        this.reportError(error);
        throw error;
      })
      .finally(() => {
        if (this.pendingSavePromise === savePromise) {
          this.pendingSavePromise = null;
        }
      });

    this.pendingSavePromise = savePromise;
    await savePromise;
  }

  postMessage(message) {
    if (!this.iframe?.contentWindow) {
      throw new Error("draw.io iframe is not ready.");
    }

    this.iframe.contentWindow.postMessage(JSON.stringify(message), "*");
  }

  postLayoutInsets() {
    if (!this.ready || !this.iframe?.contentWindow) {
      return;
    }

    this.postMessage({
      action: "mermaidLayout",
      ...this.layoutInsets
    });
  }

  postLanguage() {
    if (!this.ready || !this.iframe?.contentWindow) {
      return;
    }

    // This stays one-way on purpose: the host language drives draw.io, but
    // manual language changes inside draw.io never write back into the app.
    this.postMessage({
      action: "mermaidLanguage",
      language: this.language
    });
  }

  async sendMermaidCommand(command) {
    await this.ensureReady();
    this.postMessage({
      action: "mermaidCommand",
      command: String(command ?? "")
    });
  }

  reportError(error) {
    this.onError?.(error);
  }

  rejectPendingMenuRequests(error) {
    for (const pendingMenuRequest of this.pendingMenuRequests.values()) {
      window.clearTimeout(pendingMenuRequest.timeout);
      pendingMenuRequest.reject(error);
    }

    this.pendingMenuRequests.clear();
  }
}

function sanitizeLayoutInsets(nextInsets) {
  return {
    safeInsetLeft: toNonNegativeNumber(nextInsets.safeInsetLeft, 0),
    safeInsetRight: toNonNegativeNumber(nextInsets.safeInsetRight, 0),
    railWidth: toNonNegativeNumber(nextInsets.railWidth, 12)
  };
}

function toNonNegativeNumber(value, fallback) {
  const numericValue = Number(value);
  return Number.isFinite(numericValue) ? Math.max(0, numericValue) : fallback;
}

function normalizeDrawioMenuModelId(menuId) {
  return String(menuId ?? "").trim() === "insert" ? "insert" : "diagram";
}

async function runTemporaryDrawioSession({
  editorPath,
  timeoutMs = DEFAULT_DRAWIO_TIMEOUT_MS,
  onInit,
  onEvent,
  mountNode
}) {
  return await new Promise((resolve, reject) => {
    const iframe = document.createElement("iframe");
    iframe.className = "drawio-frame";
    iframe.title = "draw.io background session";
    iframe.src = buildDrawioEditorUrl(editorPath);
    mountNode.appendChild(iframe);

    let timeout = null;
    let ready = false;

    const controls = {
      resolve(value) {
        cleanup();
        resolve(value);
      },
      reject(error) {
        cleanup();
        reject(error);
      }
    };

    const postMessage = (message) => {
      iframe.contentWindow?.postMessage(JSON.stringify(message), "*");
    };

    const armTimeout = (ms, errorMessage) => {
      window.clearTimeout(timeout);
      timeout = window.setTimeout(() => {
        cleanup();
        reject(new Error(errorMessage));
      }, ms);
    };

    const cleanup = () => {
      window.clearTimeout(timeout);
      window.removeEventListener("message", handleMessage);
      iframe.remove();
    };

    const handleMessage = (event) => {
      if (event.source !== iframe.contentWindow) {
        return;
      }

      const message = parseDrawioMessage(event.data);
      if (!message) {
        return;
      }

      if (message.error != null) {
        const errorText =
          typeof message.error === "string"
            ? message.error
            : message.error.message || JSON.stringify(message.error);
        controls.reject(new Error(errorText));
        return;
      }

      if (message.event === "init") {
        ready = true;
        armTimeout(timeoutMs, "Timed out while waiting for draw.io to finish Mermaid conversion.");
        onInit(postMessage);
        return;
      }

      if (ready) {
        armTimeout(timeoutMs, "Timed out while waiting for draw.io to finish Mermaid conversion.");
      }

      onEvent(message, postMessage, controls);
    };

    armTimeout(DEFAULT_DRAWIO_INIT_TIMEOUT_MS, "Timed out while waiting for draw.io to initialize.");
    window.addEventListener("message", handleMessage);
  });
}

function parseDrawioMessage(rawValue) {
  if (!rawValue) {
    return null;
  }

  if (typeof rawValue === "object") {
    return rawValue;
  }

  if (typeof rawValue !== "string") {
    return null;
  }

  try {
    return JSON.parse(rawValue);
  } catch {
    return null;
  }
}

function shouldIgnoreDrawioMessageError(message) {
  if (message?.error !== "unknownMessage") {
    return false;
  }

  const nestedData = parseDrawioMessage(message?.data);
  return nestedData?.action === "mermaidLayout"
    || nestedData?.action === "mermaidLanguage"
    || nestedData?.action === "mermaidCommand"
    || nestedData?.action === "mermaidMenuRequest"
    || nestedData?.action === "mermaidMenuInvoke";
}

function normalizeDrawioExportPayload(kind, message) {
  if (kind === "png") {
    const rawValue = String(message?.data ?? "").trim();
    if (!rawValue) {
      return "";
    }

    return rawValue.startsWith("data:")
      ? rawValue
      : `data:image/png;base64,${rawValue}`;
  }

  const rawValue = String(message?.xml ?? message?.data ?? "").trim();
  if (!rawValue) {
    return "";
  }

  if (kind === "svg" && rawValue.startsWith("data:image/svg+xml")) {
    return decodeDrawioSvgDataUrl(rawValue);
  }

  return rawValue;
}

function normalizeDrawioMenuModelPayload(items) {
  if (!Array.isArray(items)) {
    return [];
  }

  return items
    .map((item) => normalizeDrawioMenuNode(item))
    .filter((item) => item !== null);
}

function normalizeDrawioMenuNode(item) {
  if (!item || typeof item !== "object") {
    return null;
  }

  if (item.kind === "separator") {
    return {
      kind: "separator"
    };
  }

  if (item.kind === "submenu") {
    const label = String(item.label ?? "").trim();
    if (!label) {
      return null;
    }

    return {
      kind: "submenu",
      label,
      enabled: item.enabled !== false,
      shortcut: normalizeDrawioMenuShortcut(item.shortcut),
      children: normalizeDrawioMenuModelPayload(item.children)
    };
  }

  if (item.kind === "item") {
    const label = String(item.label ?? "").trim();
    if (!label) {
      return null;
    }

    const commandId = String(item.commandId ?? "").trim();

    return {
      kind: "item",
      label,
      commandId: commandId || null,
      enabled: item.enabled !== false,
      checked: item.checked === true,
      shortcut: normalizeDrawioMenuShortcut(item.shortcut)
    };
  }

  return null;
}

function normalizeDrawioMenuShortcut(shortcut) {
  const normalizedShortcut = String(shortcut ?? "").trim();
  return normalizedShortcut || null;
}

function decodeDrawioSvgDataUrl(dataUrl) {
  const commaIndex = dataUrl.indexOf(",");
  if (commaIndex < 0) {
    return dataUrl;
  }

  const metadata = dataUrl.slice(0, commaIndex);
  const payload = dataUrl.slice(commaIndex + 1);

  try {
    if (metadata.includes(";base64")) {
      return window.atob(payload);
    }

    return decodeURIComponent(payload);
  } catch {
    return dataUrl;
  }
}
