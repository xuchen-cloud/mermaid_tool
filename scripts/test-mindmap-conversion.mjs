import assert from "node:assert/strict";

import { getMermaidDiagramType } from "../src/mermaid-source.js";
import {
  isMeaningfulMindmapDocument,
  parseMindmapMarkdownText,
  serializeMindmapMarkdown
} from "../src/mindmap/mindmap-document.js";
import { convertMermaidMindmapToDocument } from "../src/mindmap/mermaid-mindmap-converter.js";

runTest("getMermaidDiagramType detects regular diagrams", () => {
  assert.equal(getMermaidDiagramType("flowchart TD\nA-->B"), "flowchart");
  assert.equal(getMermaidDiagramType("sequenceDiagram\nAlice->>Bob: hi"), "sequenceDiagram");
});

runTest("getMermaidDiagramType skips frontmatter and comments", () => {
  const source = `---
title: Example
---
%% comment
mindmap
  Root
    Child`;
  assert.equal(getMermaidDiagramType(source), "mindmap");
});

runTest("convertMermaidMindmapToDocument preserves hierarchy and strips decorators", () => {
  const document = convertMermaidMindmapToDocument(`mindmap
  Root
    Planning:::focus
      Timeline::icon(fa fa-clock)
    ((Delivery))
      Release Plan`);

  assert.equal(document.root.data.text, "Root");
  assert.deepEqual(
    document.root.children.map((child) => child.data.text),
    ["Planning", "Delivery"]
  );
  assert.equal(document.root.children[0].children[0].data.text, "Timeline");
  assert.equal(document.root.children[1].children[0].data.text, "Release Plan");
});

runTest("convertMermaidMindmapToDocument tolerates uneven indentation", () => {
  const document = convertMermaidMindmapToDocument(`mindmap
  Root
   Child A
      Grandchild
    Child B`);

  assert.equal(document.root.children.length, 2);
  assert.equal(document.root.children[0].children[0].data.text, "Grandchild");
});

runTest("convertMermaidMindmapToDocument rejects non-mindmap diagrams", () => {
  assert.throws(
    () => convertMermaidMindmapToDocument("flowchart TD\nA-->B"),
    /Only Mermaid mindmap diagrams/
  );
});

runTest("mindmap markdown roundtrip keeps a meaningful tree", () => {
  const original = convertMermaidMindmapToDocument(`mindmap
  Product Launch
    Goals
      Adoption
    Workstreams
      Messaging
      Delivery`);
  const markdown = serializeMindmapMarkdown(original);
  const parsed = parseMindmapMarkdownText(markdown, original);

  assert.equal(isMeaningfulMindmapDocument(parsed), true);
  assert.equal(parsed.root.data.text, "Product Launch");
  assert.equal(parsed.root.children[1].children[1].data.text, "Delivery");
});

console.log("Mindmap conversion tests passed.");

function runTest(name, callback) {
  try {
    callback();
  } catch (error) {
    error.message = `${name}: ${error.message}`;
    throw error;
  }
}
