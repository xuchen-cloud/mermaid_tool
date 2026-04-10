---
name: drawio-architecture
description: Use when the task is a draw.io system architecture, cloud architecture, deployment view, or layered system map and the user wants mature upstream architecture guidance.
license: ISC
---

# Draw.io Architecture Skill

This split package keeps architecture work tied to copied upstream workflow, design-system, and example material.

## Load First

- `references/workflows/create.md` for new architecture diagrams.
- `references/workflows/edit.md` for changes to an existing architecture draft.
- `references/docs/design-system/README.md` and `references/docs/design-system/specification.md` for the upstream YAML-first structure.
- `references/examples/cloud-reference-architecture.yaml`, `references/examples/microservices.yaml`, or `references/examples/system-architecture-paper.yaml` when an upstream example is helpful.

## Rules

- Model stable layers, boundaries, and containers before fine styling.
- Prefer semantic groups and repeated stacks over one-off decorative shapes.
- Load `drawio-stencil-heavy` separately only when exact vendor icon packs are necessary.
- Consult `../drawio-core/SKILL.md` when you need the full vendored CLI or broader export guidance.
