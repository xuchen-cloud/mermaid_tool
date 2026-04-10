export const sampleCode = `flowchart TD
    A[Collect ideas] --> B{Need export?}
    B -->|SVG| C[Save vector output]
    B -->|PNG/JPG| D[Rasterize from SVG]
    C --> E[Share diagram]
    D --> E
`;

export const clipboardFormatStorageKey = "mermaid-tool.clipboard-format";
export const mermaidConfigStorageKey = "mermaid-tool.mermaid-config";
export const mermaidThemeModeStorageKey = "mermaid-tool.theme-mode";
export const mindmapThemePresetStorageKey = "mermaid-tool.mindmap-theme-preset";
export const mindmapDefaultLayoutStorageKey = "mermaid-tool.mindmap-default-layout";
export const mindmapDefaultLineStyleStorageKey = "mermaid-tool.mindmap-default-line-style";
export const uiLanguageStorageKey = "mermaid-tool.ui-language";
export const workspaceRootStorageKey = "mermaid-tool.workspace-root";
export const workspaceFileStorageKey = "mermaid-tool.workspace-file";
export const recentWorkspacesStorageKey = "mermaid-tool.recent-workspaces";
export const workspaceSortModeStorageKey = "mermaid-tool.workspace-sort-mode";
export const editorFontSizeStorageKey = "mermaid-tool.editor-font-size";
export const settingsSectionStorageKey = "mermaid-tool.settings-section";
export const workspaceSidebarCollapsedStorageKey = "mermaid-tool.workspace-sidebar-collapsed";
export const workspaceSidebarWidthStorageKey = "mermaid-tool.workspace-sidebar-width";
export const editorPaneWidthStorageKey = "mermaid-tool.editor-pane-width";
export const mindmapInspectorOpenStorageKey = "mermaid-tool.mindmap-inspector-open";
export const mindmapInspectorWidthStorageKey = "mermaid-tool.mindmap-inspector-width";
export const aiDockOpenStorageKey = "mermaid-tool.ai-dock-open";
export const aiDockWidthStorageKey = "mermaid-tool.ai-dock-width";
export const aiActiveConversationStorageKey = "mermaid-tool.ai-active-conversations";
export const aiShellModeStorageKey = "mermaid-tool.ai-shell-mode-by-file";
export const aiCopilotPanelViewStorageKey = "mermaid-tool.ai-copilot-panel-view-by-file";
export const aiStreamEventName = "ai://generate-chunk";
export const aiConversationEventName = "ai://conversation-event";

export const defaultAiSystemPromptTemplate = `You generate Mermaid code for desktop diagram authoring.
Return one complete Mermaid document only.
Do not use markdown fences.
Do not add explanations.
Choose the diagram type that best matches the request: prefer flowchart TD for processes and architectures, sequenceDiagram for actors and messages, classDiagram for classes, erDiagram for entities, and stateDiagram-v2 for lifecycle or state flows.
Prefer simple, broadly supported Mermaid syntax unless the user explicitly requests a specific advanced feature.
For flowchart nodes, do not use HTML tags like <br/> in labels. If a label contains parentheses or dense punctuation, use a quoted label such as A["Start (details)"].
Use stable ASCII node ids and keep labels human-readable.
If existing Mermaid is provided, treat it as the source of truth, preserve unaffected structure where possible, and return the full updated Mermaid document.`;

export const defaultAiUserPromptTemplate = `User request:
{{prompt}}

Task:
{{mode_instruction}}

Diagram requirements:
- Return one complete Mermaid document.
- Prefer the simplest valid Mermaid syntax that satisfies the request.
- Keep labels concise and human-readable.
- If the request is ambiguous, choose a practical layout and stable ids.

{{current_diagram_section}}{{repair_section}}`;

export const defaultAiDrawioSystemPromptTemplate = `You generate native draw.io XML for desktop diagram authoring.
Return one complete .drawio XML document and nothing else.
Do not use markdown fences.
Do not add explanations.
Use <mxfile compressed="false"> as the root element.
Include at least one <diagram> page.
Each diagram page must contain one <mxGraphModel> with <root><mxCell id="0"/><mxCell id="1" parent="0"/></root>.
Every visible shape must be an mxCell with vertex="1", a valid parent, and an <mxGeometry ... as="geometry"/> that includes concrete x, y, width, and height values.
Every connector must be an mxCell with edge="1", a valid parent, source, and target, plus <mxGeometry relative="1" as="geometry"/>.
Use stable ASCII ids and valid built-in draw.io styles only.
Do not invent or guess shape library names, image URLs, style keys, or shape= prefixes. If an exact vendor icon or specialty shape syntax is uncertain, fall back to standard rectangles, rounded boxes, swimlanes, and labeled containers instead of guessing.
Do not place raw HTML tags like <br> or <br/> into a plain-text label. If you need multiline labels, either use draw.io-compatible line breaks with html=1 on that cell or use a non-HTML label that still renders clearly after XML parsing.
Never encode label line breaks as literal backslash sequences such as \n or \r\n. If a label needs multiple lines, use a draw.io-compatible multiline label instead of the two-character string "\n".
Keep the result non-empty, readable, and arranged as a coherent single-page diagram with sensible spacing and minimal overlaps.
Prefer orthogonal connectors for process and architecture diagrams. Route connectors around shapes when needed, and use explicit waypoints for non-trivial detours.
If multiple edges connect the same pair of nodes or directions, vary their entry and exit positions so they do not collapse onto the same path.
If you use a non-rectangular shape, include the matching perimeter style when draw.io expects one.
If the request describes grouped subsystems, repeated layers, or mirrored stacks, reflect that structure with containers, swimlanes, or repetition markers instead of flattening everything into one row of boxes.
If existing draw.io XML is provided, treat it as the source of truth, preserve unaffected pages, cells, ids, geometry, and relationships whenever possible, and edit existing cells instead of recreating them unless necessary.
Do not return an empty skeleton, placeholder page, or partial fragment.
Return XML that draw.io can load, display, edit, and export.

Minimal page skeleton:
<mxfile compressed="false"><diagram id="page-1" name="Page-1"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel></diagram></mxfile>`;

export const defaultAiDrawioUserPromptTemplate = `User request:
{{prompt}}

Task:
{{mode_instruction}}

Diagram requirements:
- Make the diagram readable at a glance with a clear top-to-bottom or left-to-right flow unless the user requests another layout.
- Use concise human-readable labels and group related nodes with containers or swimlanes when helpful.
- For architecture, model, or systems diagrams, prefer a structured composition with grouped regions, repeated stacks, and clearly differentiated primary versus secondary connectors instead of a flat list of boxes.
- For sequence-style interaction diagrams, keep participant headers on one top row and make each later step appear lower on the page than the previous one. Do not stack many unrelated step cards on the same horizontal band.
- If the request implies repeated layers or mirrored subsystems, show that with a container and a repetition marker such as Nx unless the user explicitly asks for every layer to be expanded.
- Prefer built-in draw.io shapes and styles. Do not guess vendor icon syntax, custom image paths, or undocumented library prefixes.
- If the request asks for AWS, GCP, Azure, Kubernetes, BPMN, or other domain-specific icons and exact native syntax is not certain, use labeled containers and standard shapes instead of hallucinated icons.
- Do not emit literal <br> tags inside plain-text labels. Only use multiline labels when the cell style is compatible with HTML labels.
- Never use the literal two-character sequence \n inside a label value when you mean a line break.
- Prefer orthogonal connectors and route lines around shapes when needed to avoid overlaps or ambiguous crossings.
- If the request is ambiguous, choose a simple professional diagram rather than a decorative one.

{{current_diagram_section}}{{repair_section}}`;

export const defaultAiMindmapSystemPromptTemplate = `You generate Markdown outlines for a visual mindmap editor.
Return one complete Markdown outline only.
Do not use markdown fences.
Do not add explanations.
The output must describe exactly one rooted tree that can be converted into a mindmap.
Use clear hierarchy with one root topic, concise node labels, and short phrases instead of paragraphs.
Use Markdown headings or nested bullet lists consistently.
If an existing outline is provided, treat it as the source of truth, preserve unaffected branches whenever possible, and return the full updated outline.`;

export const defaultAiMindmapUserPromptTemplate = `User request:
{{prompt}}

Task:
{{mode_instruction}}

Outline requirements:
- Return one complete Markdown outline for a mindmap.
- Use a single root topic and a clear hierarchy.
- Prefer short node text instead of long paragraphs.
- If the request is ambiguous, choose a practical, well-organized hierarchy.
- Do not include prose before or after the outline.

{{current_diagram_section}}{{repair_section}}`;
