# Provenance

Package id: `drawio-bpmn`

This split package exposes a dedicated BPMN skill while keeping the underlying workflow and shape guidance anchored in copied upstream material.

## Upstream sources

1. `https://github.com/bahayonghang/drawio-skills`
   - Revision: `2a17aabf97e52bb4bfb4fd6597c7d330dcb7d84f`
   - License declaration: `ISC`
   - Copied files:
     - `skills/drawio/references/workflows/create.md`
     - `skills/drawio/references/workflows/edit.md`

2. `https://github.com/DayuanJiang/next-ai-draw-io`
   - Revision: `b9fdf9538c38f7d34d4f7137d9ef6e0dcd3badae`
   - License: `Apache-2.0`
   - Copied file:
     - `docs/shape-libraries/bpmn.md`

## Local normalization

- Added a thin `SKILL.md` wrapper for FlowDesk package routing.
- Added FlowDesk runtime metadata in `skill.json`.
- Added this provenance record and a package-level `LICENSE` summary.
