# Skills Specification

## Purpose

FlowDesk now standardizes AI guidance as **skill packages**. The package format aligns with the common `SKILL.md` entry pattern used by open skill systems such as OpenHands microagents and Agent Skills style registries:

- OpenHands microagents: https://docs.all-hands.dev/usage/prompting/microagents-overview
- Agent Skills: https://app.mentat.ai/docs/skills/overview

The FlowDesk runtime adds a sidecar `skill.json` so package discovery stays lightweight while capability execution remains deterministic.

## Package Layout

```text
<skill-id>/
├── SKILL.md
├── skill.json
├── references/          # optional
├── examples/            # optional
├── assets/              # optional
├── scripts/             # optional
├── LICENSE              # required for vendored packages, recommended for all
├── NOTICE               # optional
└── PROVENANCE.md        # required for vendored packages, recommended for all
```

Rules:

- `SKILL.md` is the single standard entry file.
- `skill.json` is the FlowDesk runtime sidecar.
- `manifest.json` is no longer supported.
- Built-in and local packages both live in the same registry model.
- Local registry root is `<app-config>/skill-packages/<tool>/<skill-id>/`.

## `SKILL.md`

`SKILL.md` must start with YAML frontmatter followed by Markdown body content.

Required frontmatter:

```yaml
name: drawio-sequence
description: Use when the task is a draw.io sequence diagram or a repair of collapsed sequence rows.
```

Optional frontmatter:

```yaml
license: Apache-2.0
metadata:
  version: 1.0.0
```

Body expectations:

- use cases
- non-goals
- workflow
- output requirements
- repair guidance
- links to `references/` or `examples/` when deeper context is needed

## `skill.json`

`skill.json` carries runtime metadata used by FlowDesk capability planning and prompt compilation.

```json
{
  "schemaVersion": 1,
  "tool": "drawio",
  "kind": "notation",
  "triggers": {
    "keywords": ["sequence diagram", "lifeline"],
    "intents": ["sequence"],
    "mode": ["new", "modify"],
    "inputSources": ["text", "url", "pdf", "image"],
    "priority": 92
  },
  "libraries": ["flowchart"],
  "guidance": {
    "generate": ["..."],
    "repair": ["..."]
  },
  "rules": ["..."],
  "output": {
    "preferVisibleLabels": true,
    "fallbackToStandardShapes": true
  },
  "examples": ["..."]
}
```

Field definitions:

- `schemaVersion`: current value is `1`
- `tool`: `mermaid`, `drawio`, or `mindmap`
- `kind`: `domain`, `layout`, or `notation`
- `triggers`: discovery-time routing hints
- `libraries`: runtime library packs activated for the selected package
- `guidance`: prompt fragments injected only after activation
- `rules`: package-specific guardrails injected only after activation
- `output`: output policy flags
- `examples`: compact prompt examples injected only after activation

Legacy mapping:

| Old field | New field |
| --- | --- |
| `match` | `triggers` |
| `libraryRefs` | `libraries` |
| `promptFragments` | `guidance` |
| `protocolRules` | `rules` |
| `outputPolicy` | `output` |

## Runtime Lifecycle

### Discovery

Discovery is intentionally cheap.

FlowDesk reads:

- `SKILL.md` frontmatter
- `skill.json.tool`
- `skill.json.kind`
- `skill.json.triggers`

FlowDesk does **not** inject package body text, examples, references, assets, or scripts during discovery.

### Activation

Activation happens only after `resolveCapabilityPlan` selects packages.

FlowDesk then loads:

- `skill.json.guidance`
- `skill.json.rules`
- `skill.json.examples`
- `skill.json.libraries`

Prompt compilation uses only activated packages.

### On-Demand Resources

`references/`, `examples/`, `assets/`, and `scripts/` are reserved for targeted loading. They are not added to prompt context during first-pass matching.

## Capability Selection

Selection is based on:

- `tool`
- `triggers.keywords`
- `triggers.intents`
- `triggers.mode`
- `triggers.inputSources`
- `triggers.priority`
- `kind`

Current behavior:

- one primary package is chosen first
- up to two auxiliary packages may be added
- selected packages are then activated to resolve libraries, guidance, rules, and examples

## Built-In Draw.io Packages

Current built-ins:

- `drawio-core`
- `drawio-flowchart`
- `drawio-architecture`
- `drawio-network`
- `drawio-bpmn`
- `drawio-sequence`
- `drawio-er`
- `drawio-edit-existing`
- `drawio-replicate-image`
- `drawio-academic-export`
- `drawio-math-formula`
- `drawio-stencil-heavy`
- `drawio-edge-audit`

These draw.io built-ins are normalized vendoring of mature upstream `drawio-skills` material plus selected `next-ai-draw-io` references where that upstream ships dedicated flowchart, network, BPMN, sequence, or ER guidance.

`drawio-class` and `drawio-c4` are intentionally not shipped in the current built-in set because this vendored upstream baseline did not provide equally mature standalone packages for them.

Special requirement for `drawio-sequence`:

- positive per-row anchor example
- negative example that forbids reusing one tall lifeline cell as every message terminal
- repair guidance for collapsed rows and overlapping arrows

## Vendoring Rules

Vendored third-party packages must include:

- `LICENSE`
- `PROVENANCE.md`
- normalized `SKILL.md`
- normalized `skill.json`

Vendored packages must not be scanned in raw upstream layout. They must be normalized into FlowDesk package structure first.

`PROVENANCE.md` should record:

- upstream source URL
- commit, tag, or release
- local normalization notes
- any removed or rewritten files

## Public API Names

Desktop commands:

- `list_skill_packages`
- `install_skill_package`
- `uninstall_skill_package`
- `set_skill_package_enabled`
- `resolve_capability_plan`

Frontend service names:

- `listSkillPackages`
- `installSkillPackage`
- `uninstallSkillPackage`
- `setSkillPackageEnabled`
- `resolveCapabilityPlan`

Primary public types:

- `SkillPackageConfig`
- `SkillPackageDescriptor`
- `SkillTriggerRule`
- `CapabilityPlanSnapshot`
- `CapabilityPlanReasonItem`

## Migration From `manifest.json`

Old `manifest.json` packages are rejected at import time.

Migration checklist:

1. Create `SKILL.md` with frontmatter and package body.
2. Move runtime metadata into `skill.json`.
3. Rename old fields to the new schema names.
4. Add `LICENSE` and `PROVENANCE.md` if the package is vendored.
5. Install through the package registry instead of dropping raw manifests into the repo.
