# Skills Usage

## For Users

FlowDesk exposes built-in libraries and skill packages through the Settings panel.

Typical flow:

1. Open `Settings`.
2. Go to `Skill Packages`.
3. Review built-in draw.io libraries and installed local packages.
4. Install a package from a `SKILL.md` entry file, package directory, or `.zip`.
5. Enable or disable a local package as needed.
6. Uninstall a local package when it is no longer needed.

Import rules:

- package root must contain `SKILL.md`
- FlowDesk-executable packages must also contain `skill.json`
- legacy `manifest.json` packages are rejected

## For Developers

### Write a New Skill Package

Recommended flow:

1. Create a folder under `skills/<tool>/<skill-id>/` for built-ins, or prepare a local package folder for installation.
2. Add `SKILL.md` with concise frontmatter plus the workflow body.
3. Add `skill.json` with triggers, kind, libraries, guidance, rules, output policy, and examples.
4. Add `references/` or `examples/` only for material that should be loaded on demand.
5. Add `LICENSE` and `PROVENANCE.md` when packaging third-party material.

### Decide What Goes Where

Put in `SKILL.md`:

- task framing
- workflow
- repair strategy
- navigation to deeper references

Put in `skill.json`:

- match and routing metadata
- prompt fragments
- hard rules
- compact examples

Put in `references/`:

- longer notation guides
- schema details
- rich positive and negative examples

### Good Trigger Design

Use `triggers` for **selection**, not for dumping full knowledge.

Prefer:

- a few decisive keywords
- intent tags that map to user goals
- explicit `mode`
- a stable `priority`

Avoid:

- giant keyword lists
- long prose in trigger fields
- examples that belong in `SKILL.md` or `references/`

## Converting Open-Source Skills

Recommended normalization flow:

1. Check the upstream license.
2. Record the upstream repository and revision.
3. Convert upstream instructions into FlowDesk `SKILL.md`.
4. Convert runtime metadata into FlowDesk `skill.json`.
5. Move large references into `references/`.
6. Add `LICENSE` and `PROVENANCE.md`.
7. Validate the package through FlowDesk import.

Do not:

- copy the upstream directory tree into runtime scan directories unchanged
- omit provenance
- mix unrelated upstream assets into the package root

## Draw.io Package Guide

Use these built-ins by intent:

- `drawio-core`: normalized upstream root skill with the full offline-first workflow, CLI, references, and general fallback guidance
- `drawio-flowchart`: generic process and decision flow
- `drawio-architecture`: grouped systems, layers, repeated stacks
- `drawio-network`: topology, zones, and traffic paths
- `drawio-bpmn`: BPMN process notation with safe fallback rules
- `drawio-sequence`: lifelines, ordered message rows, and row anchors
- `drawio-er`: entities, keys, and relationships
- `drawio-edit-existing`: preserve existing XML while editing
- `drawio-replicate-image`: turn screenshots or sketches into editable XML
- `drawio-academic-export`: publication-friendly clarity and spacing
- `drawio-math-formula`: formula-heavy labels and export-safe notation
- `drawio-stencil-heavy`: vendor icon packs with strict token discipline
- `drawio-edge-audit`: routing cleanup for overlapping connectors

The current built-in split set intentionally does not include `drawio-class` or `drawio-c4`. Those local-only wrappers were removed instead of keeping packages that were not directly backed by the current mature upstream sources.

## Capability Planning

FlowDesk does not load every package body into the prompt.

Current execution path:

1. discover packages from frontmatter plus trigger metadata
2. resolve a capability plan from the user prompt
3. activate only the selected packages
4. inject guidance, rules, examples, and selected libraries

This is intentional. It keeps prompts small and makes package routing less brittle.

## Troubleshooting

### Package Does Not Show Up

Check:

- `SKILL.md` exists at the package root
- `SKILL.md` frontmatter parses
- `skill.json` exists and is valid
- package id matches its directory name

### Package Imports But Never Matches

Check:

- `tool`
- `kind`
- `triggers.keywords`
- `triggers.intents`
- `triggers.mode`
- `triggers.priority`

### Draw.io Package Fails Activation

Check:

- `libraries` reference known built-in library packs
- package guidance and rules stay JSON-serializable
- examples are compact strings, not huge embedded documents

### Sequence Diagram Still Collapses

Use `drawio-sequence` and verify:

- every message row has its own anchor pair
- edges do not reuse one tall visible lifeline cell as terminal
- rows advance downward in step order
