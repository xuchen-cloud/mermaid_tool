---
name: mermaid-agent-core
description: Adapted Mermaid authoring skill for FlowDesk. Use when the task needs Mermaid source authoring, diagram-type routing, Markdown-friendly diagrams, or Mermaid repair with version-aware fallbacks.
license: See LICENSE and PROVENANCE.md
metadata:
  version: 1.0.0
---

# Mermaid Agent Core

## Use This Skill When

- The user wants Mermaid source, not an image export.
- The request is about a flowchart, sequence diagram, class diagram, state diagram, ER diagram, or Mermaid mindmap.
- The model needs to choose a Mermaid diagram type and keep the output compatible with common Markdown renderers.

## Workflow

1. Identify the best Mermaid declaration from the request.
2. Load the closest example from `examples/` before drafting.
3. Keep the answer to one complete Mermaid document with stable ids and concise labels.
4. If the requested feature depends on newer Mermaid syntax, prefer a broadly supported fallback when compatibility is uncertain.
5. During repair, preserve unaffected structure and only simplify the broken section.

## Diagram-Type Routing

- Processes, workflows, architectures: `flowchart` or `graph`
- Actors and message exchanges: `sequenceDiagram`
- Classes and object models: `classDiagram`
- State transitions: `stateDiagram-v2`
- Data entities and relations: `erDiagram`
- Hierarchical brainstorming: `mindmap`

## Version Compatibility

- Beta-style declarations such as `architecture-beta`, `radar-beta`, and `treemap-beta` need newer Mermaid runtimes.
- If the runtime likely cannot support a requested beta feature, fall back to a flowchart-style representation that keeps the same information visible.
- Prefer syntax that renders on GitHub-style Markdown first unless the task explicitly needs a newer feature.

## Output Requirements

- Return raw Mermaid only. No Markdown fences and no prose.
- Keep exactly one top-level Mermaid declaration.
- Use quoted labels when punctuation or parentheses might break parsing.
- Avoid HTML tags in flowchart labels.

## Resources

- `examples/flowchart.md`
- `examples/sequence.md`
- `examples/class.md`
- `examples/state.md`
- `examples/er.md`
- `examples/mindmap.md`
