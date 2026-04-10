# Provenance

Package id: `drawio-flowchart`

This split package keeps a dedicated flowchart skill without inventing a new local diagram methodology. Only package glue was added locally.

## Upstream sources

1. `https://github.com/bahayonghang/drawio-skills`
   - Revision: `2a17aabf97e52bb4bfb4fd6597c7d330dcb7d84f`
   - License declaration: `ISC`
   - Copied files:
     - `skills/drawio/references/workflows/create.md`
     - `skills/drawio/references/workflows/edit.md`
     - `skills/drawio/references/examples/login-flow.yaml`

2. `https://github.com/DayuanJiang/next-ai-draw-io`
   - Revision: `b9fdf9538c38f7d34d4f7137d9ef6e0dcd3badae`
   - License: `Apache-2.0`
   - Copied file:
     - `docs/shape-libraries/flowchart.md`

## Local normalization

- Added a thin `SKILL.md` wrapper for FlowDesk package routing.
- Added FlowDesk runtime metadata in `skill.json`.
- Added this provenance record and a package-level `LICENSE` summary.
