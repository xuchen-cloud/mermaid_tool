import { Compartment, EditorSelection, EditorState } from "@codemirror/state";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { lineNumbers, drawSelection, EditorView, keymap, placeholder } from "@codemirror/view";

import {
  buildEditorDecorations,
  editorDecorationsField,
  editorGutterDecorationsField,
  setEditorDecorationsEffect,
  setEditorGutterDecorationsEffect
} from "./cm-ai-diff.js";
import { mermaidEditorTheme } from "./cm-mermaid-theme.js";

export function createCodeEditorAdapter(host, options = {}) {
  let suppressCallbacks = false;
  let view = null;
  const editableCompartment = new Compartment();
  const placeholderCompartment = new Compartment();
  const readOnlyCompartment = new Compartment();

  const buildPlaceholderExtension = (value) => {
    const normalizedValue = String(value ?? "");
    return normalizedValue ? placeholder(normalizedValue) : [];
  };

  const emitSelection = () => {
    if (!view || suppressCallbacks) {
      return;
    }

    const range = view.state.selection.main;
    const line = view.state.doc.lineAt(range.head);
    options.onSelectionChange?.({
      start: line.number,
      end: Math.max(1, range.head - line.from + 1)
    });
  };

  const emitDocValue = () => {
    if (!view || suppressCallbacks) {
      return;
    }

    options.onChange?.(view.state.doc.toString());
  };

  view = new EditorView({
    parent: host,
    state: EditorState.create({
      doc: String(options.initialValue ?? ""),
      extensions: [
        EditorView.lineWrapping,
        editableCompartment.of(EditorView.editable.of(options.editable !== false)),
        placeholderCompartment.of(buildPlaceholderExtension(options.placeholder)),
        readOnlyCompartment.of(EditorState.readOnly.of(options.editable === false)),
        lineNumbers(),
        history(),
        drawSelection(),
        keymap.of([indentWithTab, ...defaultKeymap, ...historyKeymap]),
        mermaidEditorTheme,
        editorDecorationsField,
        editorGutterDecorationsField,
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            emitDocValue();
          }

          if (update.docChanged || update.selectionSet) {
            emitSelection();
          }
        }),
        EditorView.domEventHandlers({
          keydown(event) {
            options.onKeydown?.(event);
            return event.defaultPrevented;
          },
          blur() {
            if (!suppressCallbacks) {
              options.onBlur?.();
            }
            return false;
          }
        })
      ]
    })
  });

  host.style.setProperty("--editor-font-size", `${options.fontSize ?? 13}px`);

  return {
    getValue() {
      return view.state.doc.toString();
    },
    setValue(nextValue, options = {}) {
      const normalizedValue = String(nextValue ?? "");
      if (normalizedValue === view.state.doc.toString()) {
        if (options.selection) {
          this.setSelection(options.selection.start, options.selection.end);
        }
        return;
      }

      suppressCallbacks = true;
      view.dispatch({
        changes: {
          from: 0,
          to: view.state.doc.length,
          insert: normalizedValue
        },
        selection: options.selection
          ? EditorSelection.range(
              options.selection.start ?? 0,
              options.selection.end ?? options.selection.start ?? 0
            )
          : undefined
      });
      suppressCallbacks = false;
      if (!options.silent) {
        emitDocValue();
        emitSelection();
      }
    },
    setSelection(start, end = start) {
      suppressCallbacks = true;
      view.dispatch({
        selection: EditorSelection.range(start ?? 0, end ?? start ?? 0),
        scrollIntoView: true
      });
      suppressCallbacks = false;
      emitSelection();
    },
    getSelection() {
      const range = view.state.selection.main;
      return {
        start: range.from,
        end: range.to
      };
    },
    focus(options = {}) {
      view.focus();
      if (!options.preventScroll) {
        view.scrollDOM.scrollIntoView?.();
      }
    },
    setEditable(isEditable) {
      suppressCallbacks = true;
      view.dispatch({
        effects: [
          editableCompartment.reconfigure(EditorView.editable.of(Boolean(isEditable))),
          readOnlyCompartment.reconfigure(EditorState.readOnly.of(!isEditable))
        ]
      });
      suppressCallbacks = false;
    },
    setPlaceholder(nextPlaceholder) {
      suppressCallbacks = true;
      view.dispatch({
        effects: placeholderCompartment.reconfigure(buildPlaceholderExtension(nextPlaceholder))
      });
      suppressCallbacks = false;
    },
    scrollToLine(lineNumber) {
      const line = view.state.doc.line(Math.max(1, Math.min(lineNumber, view.state.doc.lines)));
      view.dispatch({
        effects: EditorView.scrollIntoView(line.from, {
          y: "center"
        })
      });
    },
    setDecorations(model) {
      const decorations = buildEditorDecorations(view, model);
      view.dispatch({
        effects: [
          setEditorDecorationsEffect.of(decorations.lineDecorations),
          setEditorGutterDecorationsEffect.of(decorations.gutterDecorations)
        ]
      });
    },
    setFontSize(fontSize) {
      host.style.setProperty("--editor-font-size", `${fontSize}px`);
    },
    getScrollElement() {
      return view.scrollDOM;
    },
    destroy() {
      view.destroy();
    }
  };
}
