---
name: drawio-edit-existing
description: Use when the main job is editing an existing draw.io file or mxfile and the user wants mature upstream edit workflow guidance rather than a full redraw.
license: ISC
---

# Draw.io Edit Existing Skill

This split package keeps edit work tied to copied upstream edit and migration-readiness guidance.

## Load First

- `references/workflows/edit.md`
- `references/docs/mcp-tools.md`
- `references/docs/migration-readiness.md`

## Rules

- Preserve the existing structure, ids, and geometry when targeted edits are enough.
- Use a live backend only when the required edit capabilities exist; otherwise fall back to the offline bundle flow.
- Make the smallest safe edit set instead of redrawing the entire diagram.
- Consult `../drawio-core/SKILL.md` when you need the full vendored CLI or broader export guidance.
