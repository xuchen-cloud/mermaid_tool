import MindMap from "simple-mind-map";
import Drag from "simple-mind-map/src/plugins/Drag.js";
import Export from "simple-mind-map/src/plugins/Export.js";
import KeyboardNavigation from "simple-mind-map/src/plugins/KeyboardNavigation.js";
import Scrollbar from "simple-mind-map/src/plugins/Scrollbar.js";
import Select from "simple-mind-map/src/plugins/Select.js";
import TouchEvent from "simple-mind-map/src/plugins/TouchEvent.js";
import markdown from "simple-mind-map/src/parse/markdown.js";
import {
  cloneSerializable,
  createEmptyMindmapDocument,
  DEFAULT_LAYOUT,
  isMeaningfulMindmapDocument,
  normalizeMindmapDocument,
  parseMindmapMarkdownText,
  serializeMindmapMarkdown
} from "./mindmap-document.js";
import {
  clampMindmapLineStyle,
  createMindmapInspectorSnapshot,
  deepMergeMindmapThemeConfig,
  mindmapInspectorLayouts,
  resolveMindmapInspectorScope,
  updateMindmapDocumentThemeConfig
} from "./inspector.js";

export {
  createEmptyMindmapDocument,
  isMeaningfulMindmapDocument,
  normalizeMindmapDocument,
  parseMindmapMarkdownText,
  serializeMindmapMarkdown
};

let pluginsRegistered = false;

function ensureMindMapPluginsRegistered() {
  if (pluginsRegistered) {
    return;
  }

  MindMap.markdown = markdown;

  for (const plugin of [Drag, Select, KeyboardNavigation, Scrollbar, TouchEvent, Export]) {
    if (typeof MindMap.hasPlugin === "function" && MindMap.hasPlugin(plugin) >= 0) {
      continue;
    }
    MindMap.usePlugin(plugin);
  }

  pluginsRegistered = true;
}

export function parseMindmapDocumentText(text) {
  const normalizedText = String(text ?? "").trim();
  if (!normalizedText) {
    return createEmptyMindmapDocument();
  }

  let parsed = null;
  try {
    parsed = JSON.parse(normalizedText);
  } catch {
    throw new Error("Mindmap file is not valid JSON.");
  }

  return normalizeMindmapDocument(parsed);
}

export function serializeMindmapDocument(document) {
  return `${JSON.stringify(normalizeMindmapDocument(document), null, 2)}\n`;
}

export function createSimpleMindMapHost(options) {
  return new SimpleMindMapHost(options);
}

class SimpleMindMapHost {
  constructor(options) {
    this.mountNode = options?.mountNode ?? null;
    this.onChange = options?.onChange ?? null;
    this.onLoaded = options?.onLoaded ?? null;
    this.onError = options?.onError ?? null;
    this.onNodeContextMenu = options?.onNodeContextMenu ?? null;
    this.onSelectionChange = options?.onSelectionChange ?? null;
    this.shouldEnableShortcut = options?.shouldEnableShortcut ?? null;
    this.resolveDocumentTheme = options?.resolveDocumentTheme ?? null;
    this.resolveThemeDefaults = options?.resolveThemeDefaults ?? null;
    this.filePath = "";
    this.mindMap = null;
    this.editorRoot = null;
    this.suppressChangeEvents = false;
    this.resizeObserver = null;
    this.boundWindowKeydown = null;
  }

  async openDocument(options = {}) {
    const document = this.#prepareDocument(options?.document ?? parseMindmapDocumentText(options?.text ?? ""));
    this.filePath = String(options?.filePath ?? "");
    this.#ensureEditorRoot();
    await this.#ensureMindMap(document);
    this.#applyDocument(document);
    this.show();
    window.requestAnimationFrame(() => {
      this.resize();
      this.onLoaded?.();
    });
  }

  hide() {
    if (this.mountNode) {
      this.mountNode.hidden = true;
    }
  }

  show() {
    if (this.mountNode) {
      this.mountNode.hidden = false;
    }
  }

  resize() {
    try {
      this.mindMap?.resize?.();
    } catch (error) {
      this.onError?.(error);
    }
  }

  zoomIn() {
    if (!this.mindMap?.view) {
      return false;
    }

    this.mindMap.view.enlarge();
    return true;
  }

  zoomOut() {
    if (!this.mindMap?.view) {
      return false;
    }

    this.mindMap.view.narrow();
    return true;
  }

  fit() {
    if (!this.mindMap?.view) {
      return false;
    }

    this.mindMap.view.fit();
    return true;
  }

  flush() {
    this.#commitPendingTextEdits();
  }

  getSelectionState() {
    return this.#createSelectionState();
  }

  getSelectionScope() {
    return resolveMindmapInspectorScope(this.mindMap?.renderer?.activeNodeList ?? []);
  }

  getDocumentData() {
    this.#commitPendingTextEdits();
    return normalizeMindmapDocument(this.mindMap?.getData(true) ?? createEmptyMindmapDocument());
  }

  serializeDocument() {
    return serializeMindmapDocument(this.getDocumentData());
  }

  serializeMarkdown() {
    return serializeMindmapMarkdown(this.getDocumentData());
  }

  getInspectorSnapshot() {
    return createMindmapInspectorSnapshot(
      this.getDocumentData(),
      this.#createSelectionState(),
      this.mindMap?.renderer?.activeNodeList ?? [],
      this.#resolveThemeDefaults()
    );
  }

  async exportDataUrl(format, name = "mindmap", options = {}) {
    if (!this.mindMap) {
      throw new Error("Mindmap editor is not ready.");
    }

    this.#commitPendingTextEdits();
    const normalizedFormat = format === "jpeg" ? "jpg" : format;
    const shouldExportTransparent =
      normalizedFormat === "png" && options && typeof options === "object"
        ? options.transparent === true
        : false;
    const dataUrl = await this.mindMap.export(
      normalizedFormat,
      false,
      name,
      shouldExportTransparent
    );
    if (!dataUrl) {
      throw new Error(`Mindmap export failed for format "${normalizedFormat}".`);
    }

    return dataUrl;
  }

  replaceDocument(document) {
    this.#applyDocument(this.#prepareDocument(document));
    this.show();
    window.requestAnimationFrame(() => {
      this.resize();
    });
  }

  applyTheme(theme) {
    if (!this.mindMap || !theme || typeof theme !== "object") {
      return;
    }

    const normalizedTheme = {
      template: typeof theme.template === "string" && theme.template.trim() ? theme.template : "default",
      config: theme.config && typeof theme.config === "object" ? cloneSerializable(theme.config) : {}
    };

    try {
      if (normalizedTheme.template !== this.mindMap.getTheme?.()) {
        this.mindMap.setTheme(normalizedTheme.template, true);
      }
      this.mindMap.setThemeConfig(normalizedTheme.config);
    } catch (error) {
      this.onError?.(error);
    }
  }

  replaceThemeConfig(themeConfig) {
    if (!this.mindMap || !themeConfig || typeof themeConfig !== "object") {
      return false;
    }

    try {
      if (this.mindMap.getTheme?.() !== "default") {
        this.mindMap.setTheme("default", true);
      }
      this.mindMap.setThemeConfig(cloneSerializable(themeConfig));
      return true;
    } catch (error) {
      this.onError?.(error);
      return false;
    }
  }

  updateThemeSection(section, patch) {
    if (!this.mindMap || !patch || typeof patch !== "object") {
      return false;
    }

    const currentDocument = this.getDocumentData();
    const nextDocument =
      section === "canvas"
        ? updateMindmapDocumentThemeConfig(currentDocument, patch)
        : updateMindmapDocumentThemeConfig(currentDocument, {
            [section]: patch
          });

    try {
      this.mindMap.setThemeConfig(cloneSerializable(nextDocument.theme?.config ?? {}));
      return true;
    } catch (error) {
      this.onError?.(error);
      return false;
    }
  }

  updateLayout(layout) {
    if (!this.mindMap || typeof layout !== "string" || !mindmapInspectorLayouts.includes(layout)) {
      return false;
    }

    try {
      this.mindMap.setLayout(layout);

      const currentThemeConfig = this.mindMap.getCustomThemeConfig?.() ?? {};
      const currentLineStyle = currentThemeConfig?.lineStyle ?? this.#resolveThemeDefaults()?.lineStyle ?? "straight";
      const nextLineStyle = clampMindmapLineStyle(layout, currentLineStyle);
      if (nextLineStyle !== currentLineStyle) {
        this.mindMap.setThemeConfig(
          deepMergeMindmapThemeConfig(currentThemeConfig, {
            lineStyle: nextLineStyle
          })
        );
      }

      return true;
    } catch (error) {
      this.onError?.(error);
      return false;
    }
  }

  editActiveNode() {
    const activeNode = this.#getSingleActiveNode();
    if (!activeNode) {
      return false;
    }
    void this.#showTextEditor(activeNode);
    return true;
  }

  insertSiblingNode() {
    if (!this.mindMap) {
      return false;
    }
    this.mindMap.execCommand("INSERT_NODE");
    return true;
  }

  insertChildNode() {
    if (!this.mindMap) {
      return false;
    }
    this.mindMap.execCommand("INSERT_CHILD_NODE");
    return true;
  }

  insertParentNode() {
    const activeNode = this.#getSingleActiveNode();
    if (!activeNode || activeNode.isRoot) {
      return false;
    }
    this.mindMap.execCommand("INSERT_PARENT_NODE");
    return true;
  }

  deleteActiveNodes() {
    if (!this.mindMap?.renderer?.activeNodeList?.length) {
      return false;
    }
    this.mindMap.execCommand("REMOVE_NODE");
    return true;
  }

  toggleActiveExpand() {
    const selection = this.#createSelectionState();
    if (!selection.canToggleExpand) {
      return false;
    }
    this.mindMap?.renderer?.toggleActiveExpand?.();
    return true;
  }

  focusActiveNode() {
    const activeNode = this.#getSingleActiveNode();
    if (!activeNode) {
      return false;
    }
    this.mindMap?.renderer?.moveNodeToCenter?.(activeNode);
    return true;
  }

  focusRootNode() {
    if (!this.mindMap?.renderer?.root) {
      return false;
    }
    this.mindMap.renderer.setRootNodeCenter?.();
    return true;
  }

  toggleSelectionExpand() {
    return this.toggleActiveExpand();
  }

  destroy() {
    this.resizeObserver?.disconnect?.();
    this.resizeObserver = null;
    if (this.boundWindowKeydown) {
      window.removeEventListener("keydown", this.boundWindowKeydown, true);
      this.boundWindowKeydown = null;
    }
    this.mindMap?.destroy?.();
    this.mindMap = null;
    this.editorRoot?.remove?.();
    this.editorRoot = null;
  }

  #ensureEditorRoot() {
    if (!this.mountNode) {
      throw new Error("Mindmap host is missing a mount node.");
    }

    if (this.editorRoot) {
      return;
    }

    this.editorRoot = document.createElement("div");
    this.editorRoot.className = "mindmap-canvas-host";
    this.mountNode.replaceChildren(this.editorRoot);

    if (typeof ResizeObserver === "function") {
      this.resizeObserver = new ResizeObserver(() => {
        this.resize();
      });
      this.resizeObserver.observe(this.mountNode);
    }
  }

  async #ensureMindMap(document) {
    ensureMindMapPluginsRegistered();

    if (this.mindMap) {
      return;
    }

    this.mindMap = new MindMap({
      el: this.editorRoot,
      customInnerElsAppendTo: this.mountNode,
      data: document.root,
      layout: document.layout || DEFAULT_LAYOUT,
      theme: document.theme?.template || "default",
      themeConfig: document.theme?.config || {},
      fit: !document.view,
      selectTextOnEnterEditText: true,
      errorHandler: (_code, error) => {
        this.onError?.(error instanceof Error ? error : new Error(String(error ?? "Mindmap error")));
      },
      customCheckEnableShortcut: (event) => this.#shouldHandleShortcut(event)
    });

    this.mindMap.on("data_change", () => {
      if (this.suppressChangeEvents) {
        return;
      }
      this.onChange?.();
    });
    this.mindMap.on("node_active", (_node, activeNodeList) => {
      this.onSelectionChange?.(this.#createSelectionState(activeNodeList));
    });
    this.mindMap.on("node_contextmenu", (event, node) => {
      this.onNodeContextMenu?.({
        clientX: event?.clientX ?? 0,
        clientY: event?.clientY ?? 0,
        nodeText: String(node?.getData?.("text") ?? "").trim(),
        selection: this.#createSelectionState()
      });
    });

    if (!this.boundWindowKeydown) {
      this.boundWindowKeydown = (event) => {
        void this.#handleWindowKeydown(event);
      };
      window.addEventListener("keydown", this.boundWindowKeydown, true);
    }
  }

  #applyDocument(document) {
    if (!this.mindMap) {
      return;
    }

    this.suppressChangeEvents = true;
    try {
      this.#commitPendingTextEdits();
      this.mindMap.setFullData(document);
    } finally {
      this.suppressChangeEvents = false;
    }
  }

  #prepareDocument(document) {
    const normalized = normalizeMindmapDocument(document);
    if (typeof this.resolveDocumentTheme !== "function") {
      return normalized;
    }

    try {
      return normalizeMindmapDocument(this.resolveDocumentTheme(normalized) ?? normalized);
    } catch (error) {
      this.onError?.(error);
      return normalized;
    }
  }

  #resolveThemeDefaults() {
    if (typeof this.resolveThemeDefaults !== "function") {
      return {};
    }

    try {
      const theme = this.resolveThemeDefaults();
      return theme?.config && typeof theme.config === "object" ? cloneSerializable(theme.config) : {};
    } catch (error) {
      this.onError?.(error);
      return {};
    }
  }

  #commitPendingTextEdits() {
    try {
      this.mindMap?.renderer?.textEdit?.hideEditTextBox?.();
    } catch {}

    try {
      this.mindMap?.richText?.hideEditTextBox?.();
    } catch {}
  }

  #shouldHandleShortcut(event) {
    if (typeof this.shouldEnableShortcut === "function" && !this.shouldEnableShortcut(event)) {
      return false;
    }

    const target = event?.target;
    return Boolean(
      target === document.body ||
        (target instanceof Node && this.editorRoot?.contains(target))
    );
  }

  #createSelectionState(activeNodeList = this.mindMap?.renderer?.activeNodeList ?? []) {
    const list = Array.isArray(activeNodeList) ? activeNodeList : [];
    const firstNode = list[0] ?? null;
    const firstNodeChildren = firstNode?.nodeData?.children ?? [];
    const hasChildren = Array.isArray(firstNodeChildren) && firstNodeChildren.length > 0;
    const isExpanded = firstNode ? Boolean(firstNode.getData?.("expand")) : false;

    return {
      count: list.length,
      hasSelection: list.length > 0,
      hasSingleSelection: list.length === 1,
      canEdit: list.length === 1,
      canInsertSibling: list.some((node) => !node?.isRoot && !node?.isGeneralization),
      canInsertChild: list.some((node) => !node?.isGeneralization),
      canInsertParent: list.length === 1 && !firstNode?.isRoot && !firstNode?.isGeneralization,
      canDelete: list.some((node) => !node?.isRoot),
      canToggleExpand: list.some((node) => Array.isArray(node?.nodeData?.children) && node.nodeData.children.length > 0),
      canFocusNode: list.length === 1,
      hasChildren,
      isExpanded,
      isRoot: Boolean(firstNode?.isRoot),
      nodeText: firstNode ? String(firstNode.getData?.("text") ?? "").trim() : ""
    };
  }

  #getSingleActiveNode() {
    const activeNodeList = this.mindMap?.renderer?.activeNodeList ?? [];
    return activeNodeList.length === 1 ? activeNodeList[0] : null;
  }

  #isTextEditing() {
    return Boolean(this.mindMap?.renderer?.textEdit?.isShowTextEdit?.());
  }

  async #showTextEditor(node) {
    await this.mindMap?.renderer?.textEdit?.show?.({
      node,
      isFromKeyDown: false
    });
  }

  async #handleWindowKeydown(event) {
    if (!this.mindMap) {
      return;
    }

    if (this.#isTextEditing()) {
      if (this.#shouldInsertSiblingFromTextEdit(event)) {
        event.preventDefault();
        event.stopPropagation();
        this.#commitPendingTextEdits();
        this.insertSiblingNode();
      }
      return;
    }

    if (!this.#shouldHandleShortcut(event)) {
      return;
    }

    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }

    const activeNode = this.#getSingleActiveNode();
    if (!activeNode) {
      return;
    }

    if (event.key === "F2") {
      event.preventDefault();
      event.stopPropagation();
      await this.#showTextEditor(activeNode);
      return;
    }

    const typedText = this.#resolveInlineEditText(event);
    const shouldEnterEdit =
      event.code === "Space" ||
      event.key === " " ||
      typedText !== undefined;

    if (!shouldEnterEdit) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();

    await this.#showTextEditor(activeNode);

    if (typedText === null) {
      return;
    }

    const textEdit = this.mindMap?.renderer?.textEdit;
    if (!textEdit?.textEditNode) {
      return;
    }

    textEdit.textEditNode.textContent = typedText;
    textEdit.emitTextChangeEvent?.();
    this.#moveCaretToEnd(textEdit.textEditNode);
  }

  #shouldInsertSiblingFromTextEdit(event) {
    if (
      event.defaultPrevented ||
      event.isComposing ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      event.shiftKey
    ) {
      return false;
    }

    const isEnterKey =
      event.key === "Enter" ||
      event.code === "Enter" ||
      event.code === "NumpadEnter";

    if (!isEnterKey) {
      return false;
    }

    return this.#isTextEditingTarget(event.target);
  }

  #isTextEditingTarget(target) {
    if (!(target instanceof Node)) {
      return false;
    }

    const textEditNode =
      this.mindMap?.renderer?.textEdit?.textEditNode ??
      this.mindMap?.richText?.textEditNode ??
      null;

    return Boolean(
      textEditNode instanceof Node &&
        (target === textEditNode || textEditNode.contains(target))
    );
  }

  #resolveInlineEditText(event) {
    if (event.isComposing || event.key === "Dead") {
      return undefined;
    }

    if (event.code === "Space" || event.key === " ") {
      return null;
    }

    if (event.key.length !== 1) {
      return undefined;
    }

    return event.key;
  }

  #moveCaretToEnd(element) {
    const selection = window.getSelection?.();
    if (!selection) {
      return;
    }

    const range = document.createRange();
    range.selectNodeContents(element);
    range.collapse(false);
    selection.removeAllRanges();
    selection.addRange(range);
  }
}
