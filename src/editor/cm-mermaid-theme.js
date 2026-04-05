import { EditorView } from "@codemirror/view";

export const mermaidEditorTheme = EditorView.theme({
  "&": {
    height: "100%",
    color: "var(--color-text)",
    backgroundColor: "var(--color-bg)",
    fontFamily: "var(--font-mono)",
    fontSize: "var(--editor-font-size, 14px)",
    lineHeight: "1.5714"
  },
  ".cm-scroller": {
    overflow: "auto",
    fontFamily: "inherit"
  },
  ".cm-content, .cm-gutter": {
    fontFamily: "inherit",
    fontSize: "inherit",
    lineHeight: "inherit"
  },
  ".cm-content": {
    padding: "12px 0 12px 0"
  },
  ".cm-line": {
    padding: "0 10px 0 0"
  },
  ".cm-gutters": {
    border: "0",
    backgroundColor: "var(--color-bg-muted)",
    color: "var(--color-text-soft)",
    paddingLeft: "2px",
    paddingRight: "2px"
  },
  ".cm-lineNumbers .cm-gutterElement": {
    minWidth: "24px",
    padding: "0 4px 0 0",
    textAlign: "right",
    fontVariantNumeric: "tabular-nums"
  },
  ".cm-activeLineGutter": {
    backgroundColor: "transparent"
  },
  ".cm-focused": {
    outline: "none"
  },
  ".cm-selectionBackground": {
    backgroundColor: "var(--color-accent-ring) !important"
  },
  ".cm-cursor": {
    borderLeftColor: "var(--color-text)"
  }
});
