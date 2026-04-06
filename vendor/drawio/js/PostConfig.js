/**
 * Copyright (c) 2006-2024, JGraph Holdings Ltd
 * Copyright (c) 2006-2024, draw.io AG
 */
// Null'ing of global vars needs to happen after Init.js.
window.ICONSEARCH_PATH = null;

// All mermaid-tool specific iframe behavior now lives behind a single shell
// adapter entrypoint so future UI changes do not have to be scattered across
// multiple PostConfig IIFEs and CSS hacks.
if (
    window.__MERMAID_DRAWIO_SHELL_ADAPTER__ != null &&
    typeof window.__MERMAID_DRAWIO_SHELL_ADAPTER__.init === 'function'
) {
    window.__MERMAID_DRAWIO_SHELL_ADAPTER__.init();
}
