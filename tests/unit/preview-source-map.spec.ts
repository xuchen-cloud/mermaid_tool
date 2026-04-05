import {
  annotatePreviewSourceMap,
  resolveMermaidSourceDocument,
  resolvePreviewSourceSelection
} from "@/services/previewSourceMap";

describe("preview source map", () => {
  it("annotates flowchart nodes and resolves source line selections", () => {
    const source = `flowchart TD
  A[Start] --> B[End]`;
    const sourceMap = resolveMermaidSourceDocument(source);

    expect(sourceMap?.type).toBe("flowchart");

    const host = document.createElement("div");
    host.innerHTML = `
      <svg>
        <g class="node" id="flowchart-A-0">
          <g class="label"><text>Start</text></g>
        </g>
      </svg>
    `;

    annotatePreviewSourceMap(host, sourceMap);

    const node = host.querySelector("g.node");
    expect(node?.getAttribute("data-source-kind")).toBe("flowchart-node");
    expect(node?.getAttribute("data-source-key")).toBe("A");

    const selection = resolvePreviewSourceSelection(node as Element, sourceMap);
    expect(selection).not.toBeNull();
    expect(selection?.primaryLine).toBe(2);
    expect(selection?.lines).toContain(2);
  });
});
