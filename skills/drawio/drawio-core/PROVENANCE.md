# Provenance

Package id: `drawio-core`

## Upstream source

- Repository: `https://github.com/bahayonghang/drawio-skills`
- Revision: `2a17aabf97e52bb4bfb4fd6597c7d330dcb7d84f`
- Upstream subtree vendored here: `skills/drawio/`
- Upstream license declaration: `ISC`
  - Evidence in the vendored snapshot: `README.md` license badge and `package.json` `"license": "ISC"`
  - The vendored upstream snapshot did not ship a standalone `LICENSE` file.

## Local normalization

- Renamed the upstream skill id from `drawio` to `drawio-core` in `SKILL.md`.
- Added FlowDesk runtime metadata in `skill.json`.
- Added this provenance record and a local `LICENSE` summary file.
- Removed upstream `.mcp.json` because FlowDesk does not use that file.
- Kept vendored `references/`, `assets/`, `scripts/`, and `evals/` content intact.
