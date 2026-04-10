# Provenance

Package id: `drawio-network`

This split package keeps a dedicated network/topology skill without replacing upstream workflow or reference material with a new local methodology.

## Upstream sources

1. `https://github.com/bahayonghang/drawio-skills`
   - Revision: `2a17aabf97e52bb4bfb4fd6597c7d330dcb7d84f`
   - License declaration: `ISC`
   - Copied files:
     - `skills/drawio/references/workflows/create.md`
     - `skills/drawio/references/workflows/edit.md`
     - `skills/drawio/references/docs/edge-quality-rules.md`
     - `skills/drawio/references/docs/ieee-network-diagrams.md`
     - `skills/drawio/references/docs/stencil-library-guide.md`
     - `skills/drawio/references/examples/aws-vpc-topology.yaml`
     - `skills/drawio/references/examples/campus-lan-topology.yaml`
     - `skills/drawio/references/examples/onprem-dmz-topology.yaml`
     - `skills/drawio/references/examples/vendor-device-mapping.yaml`

2. `https://github.com/DayuanJiang/next-ai-draw-io`
   - Revision: `b9fdf9538c38f7d34d4f7137d9ef6e0dcd3badae`
   - License: `Apache-2.0`
   - Copied file:
     - `docs/shape-libraries/network.md`

## Local normalization

- Added a thin `SKILL.md` wrapper for FlowDesk package routing.
- Added FlowDesk runtime metadata in `skill.json`.
- Added this provenance record and a package-level `LICENSE` summary.
- Kept the runtime-safe `flowchart` library requirement explicit because FlowDesk does not yet ship a separate `network` library pack.
