import { cloneSerializable, normalizeMindmapDocument } from "./mindmap-document.js";

export const mindmapInspectorLayouts = [
  "mindMap",
  "logicalStructure",
  "organizationStructure"
];

export const mindmapInspectorLineStylesByLayout = {
  mindMap: ["curve", "straight", "direct"],
  logicalStructure: ["curve", "straight", "direct"],
  organizationStructure: ["straight", "direct"]
};

export const mindmapInspectorShapeIds = [
  "rectangle",
  "roundedRectangle",
  "diamond",
  "parallelogram",
  "ellipse",
  "circle"
];

export const mindmapInspectorBaseThemeConfig = {
  backgroundColor: "#fafafa",
  lineColor: "#549688",
  lineWidth: 1,
  lineStyle: "straight",
  root: {
    shape: "rectangle",
    fillColor: "#549688",
    color: "#ffffff",
    fontSize: 16,
    fontWeight: "bold",
    textAlign: "left",
    borderColor: "transparent",
    borderWidth: 0,
    borderRadius: 5,
    lineColor: "#549688",
    lineWidth: 1
  },
  second: {
    shape: "rectangle",
    marginX: 100,
    marginY: 40,
    fillColor: "#ffffff",
    color: "#565656",
    fontSize: 16,
    fontWeight: "normal",
    textAlign: "left",
    borderColor: "#549688",
    borderWidth: 1,
    borderRadius: 5,
    lineColor: "#549688",
    lineWidth: 1
  },
  node: {
    shape: "rectangle",
    marginX: 50,
    marginY: 0,
    fillColor: "transparent",
    color: "#6a6d6c",
    fontSize: 14,
    fontWeight: "normal",
    textAlign: "left",
    borderColor: "transparent",
    borderWidth: 0,
    borderRadius: 5,
    lineColor: "#549688",
    lineWidth: 1
  }
};

export function deepMergeMindmapThemeConfig(base, override) {
  const target = cloneSerializable(base ?? {});
  const source = override && typeof override === "object" ? override : {};

  for (const [key, value] of Object.entries(source)) {
    if (
      value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      target[key] &&
      typeof target[key] === "object" &&
      !Array.isArray(target[key])
    ) {
      target[key] = deepMergeMindmapThemeConfig(target[key], value);
      continue;
    }

    target[key] = cloneSerializable(value);
  }

  return target;
}

export function createResolvedMindmapThemeConfig(themeConfig, fallbackThemeConfig = {}) {
  return deepMergeMindmapThemeConfig(
    deepMergeMindmapThemeConfig(mindmapInspectorBaseThemeConfig, fallbackThemeConfig),
    themeConfig ?? {}
  );
}

export function replaceMindmapDocumentThemeConfig(document, themeConfig) {
  const normalized = normalizeMindmapDocument(document);
  return {
    ...normalized,
    theme: {
      template: "default",
      config: cloneSerializable(themeConfig ?? {})
    }
  };
}

export function updateMindmapDocumentThemeConfig(document, patch) {
  const normalized = normalizeMindmapDocument(document);
  const currentThemeConfig =
    normalized.theme?.config && typeof normalized.theme.config === "object"
      ? normalized.theme.config
      : {};

  return {
    ...normalized,
    theme: {
      template: typeof normalized.theme?.template === "string" ? normalized.theme.template : "default",
      config: deepMergeMindmapThemeConfig(currentThemeConfig, patch ?? {})
    }
  };
}

export function resolveMindmapInspectorScope(activeNodeList) {
  const list = Array.isArray(activeNodeList) ? activeNodeList.filter(Boolean) : [];
  if (!list.length) {
    return "none";
  }

  const scopes = new Set(list.map((node) => resolveMindmapNodeScope(node)));
  return scopes.size === 1 ? Array.from(scopes)[0] : "mixed";
}

export function resolveMindmapNodeScope(node) {
  if (!node || node.isGeneralization) {
    return "none";
  }

  if (node.isRoot) {
    return "root";
  }

  let depth = 0;
  let current = node;
  while (current?.parent) {
    depth += 1;
    current = current.parent;
  }

  if (depth === 1) {
    return "second";
  }

  return "node";
}

export function createMindmapInspectorContext(selectionState, activeNodeList) {
  const scope = resolveMindmapInspectorScope(activeNodeList);
  const selectionCount = Array.isArray(activeNodeList) ? activeNodeList.length : 0;
  const hasSelection = scope !== "none" && scope !== "mixed";

  if (scope === "mixed") {
    return {
      scope,
      selectionCount,
      hasSelection: true,
      hasSingleSelection: false,
      canToggleExpand: false,
      canFocusNode: false,
      hasChildren: false,
      isExpanded: false,
      titleKey: "mindmap.inspector.scope.mixed",
      helperKey: "mindmap.inspector.scope.mixedHelper"
    };
  }

  if (!hasSelection) {
    return {
      scope: "none",
      selectionCount: 0,
      hasSelection: false,
      hasSingleSelection: false,
      canToggleExpand: false,
      canFocusNode: false,
      hasChildren: false,
      isExpanded: false,
      titleKey: "mindmap.inspector.scope.canvas"
    };
  }

  return {
    scope,
    selectionCount,
    hasSelection: true,
    hasSingleSelection: Boolean(selectionState?.hasSingleSelection),
    canToggleExpand: Boolean(selectionState?.canToggleExpand),
    canFocusNode: Boolean(selectionState?.canFocusNode),
    hasChildren: Boolean(selectionState?.hasChildren),
    isExpanded: Boolean(selectionState?.isExpanded),
    titleKey:
      scope === "root"
        ? "mindmap.inspector.scope.root"
        : scope === "second"
          ? "mindmap.inspector.scope.second"
          : "mindmap.inspector.scope.node"
  };
}

export function createMindmapInspectorSnapshot(document, selectionState, activeNodeList, fallbackThemeConfig = {}) {
  const normalized = normalizeMindmapDocument(document);
  return {
    context: createMindmapInspectorContext(selectionState, activeNodeList),
    layout: normalized.layout,
    theme: createResolvedMindmapThemeConfig(normalized.theme?.config, fallbackThemeConfig)
  };
}

export function clampMindmapLineStyle(layout, lineStyle) {
  const supported = mindmapInspectorLineStylesByLayout[layout] ?? mindmapInspectorLineStylesByLayout.mindMap;
  return supported.includes(lineStyle) ? lineStyle : supported[0];
}
