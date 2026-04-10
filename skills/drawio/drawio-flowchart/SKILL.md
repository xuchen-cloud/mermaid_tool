---
name: drawio-flowchart
description: Use when the task is a draw.io flowchart, approval flow, decision tree, or generic process diagram that should stay close to mature upstream flowchart guidance and shapes.
license: ISC AND Apache-2.0
---

# Draw.io Flowchart Skill

This is a thin FlowDesk split package built from copied upstream workflow and shape-library material. Use it when the main job is a process flow, decision flow, or approval flow.

## Load First

- `references/workflows/create.md` for new diagrams.
- `references/workflows/edit.md` for modifications.
- `references/shape-libraries/flowchart.md` for upstream `mxgraph.flowchart.*` shapes.
- `references/examples/login-flow.yaml` when an upstream YAML example will help.

## Rules

- Prefer semantic flowchart forms such as `process`, `decision`, `database`, `document`, and `terminator`.
- Keep one clear direction of flow and keep labels short and visible.
- If exact flowchart tokens are unnecessary or uncertain, degrade to standard rectangles or rhombi instead of inventing syntax.
- Consult `../drawio-core/SKILL.md` only when you need the full vendored CLI, export workflow, or broader reference set.
