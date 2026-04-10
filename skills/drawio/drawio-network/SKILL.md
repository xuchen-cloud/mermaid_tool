---
name: drawio-network
description: Use when the task is a draw.io network diagram or topology map and the user wants mature upstream topology workflows, examples, and network-shape references.
license: ISC AND Apache-2.0
---

# Draw.io Network Skill

This split package keeps network and topology work tied to copied upstream workflow docs, examples, and network-shape references.

## Load First

- `references/workflows/create.md` for new topology work.
- `references/workflows/edit.md` for topology changes.
- `references/shape-libraries/network.md` for the upstream network-shape catalog.
- `references/docs/edge-quality-rules.md`, `references/docs/ieee-network-diagrams.md`, and `references/docs/stencil-library-guide.md` for routing and publication-quality constraints.
- The upstream examples under `references/examples/` when a concrete topology pattern is useful.

## Rules

- Start from explicit zones, links, and device roles before icon selection.
- In the current FlowDesk runtime, treat `flowchart` as the safe default pack for this package; use semantic labels or pair with `drawio-stencil-heavy` when exact vendor or icon syntax is required.
- Prioritize edge clarity, attachment points, and readable labels over stencil fidelity.
- Consult `../drawio-core/SKILL.md` when you need the full vendored CLI or broader export guidance.
