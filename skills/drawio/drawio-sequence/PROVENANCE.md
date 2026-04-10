# Provenance

Package id: `drawio-sequence`

This split package keeps a dedicated sequence skill without replacing upstream sequence guidance with a new local prompt design.

## Upstream sources

1. `https://github.com/bahayonghang/drawio-skills`
   - Revision: `2a17aabf97e52bb4bfb4fd6597c7d330dcb7d84f`
   - License declaration: `ISC`
   - Copied files:
     - `skills/drawio/references/workflows/create.md`
     - `skills/drawio/references/workflows/edit.md`
     - `skills/drawio/references/official/xml-reference.md`
     - `skills/drawio/references/official/style-reference.md`

2. `https://github.com/DayuanJiang/next-ai-draw-io`
   - Revision: `b9fdf9538c38f7d34d4f7137d9ef6e0dcd3badae`
   - License: `Apache-2.0`
   - Copied file:
     - `packages/claude-plugin/README.md`

## Local normalization

- Added a thin `SKILL.md` wrapper for FlowDesk package routing.
- Added FlowDesk runtime metadata in `skill.json`.
- Added this provenance record and a package-level `LICENSE` summary.
