---
name: drawio-replicate-image
description: Use when the task is recreating a screenshot, sketch, or existing image as an editable draw.io diagram using mature upstream replicate guidance.
license: ISC
---

# Draw.io Replicate Image Skill

This split package keeps image-to-drawio work tied to copied upstream replicate workflow and color-guidance material.

## Load First

- `references/workflows/replicate.md`
- `references/docs/design-system/color-guide.md`
- `references/docs/migration-readiness.md`

## Rules

- Extract structure and palette first, then rebuild the editable diagram.
- Preserve the source palette by default unless the user explicitly asks for recoloring or brand normalization.
- When structure is ambiguous, prefer semantic fidelity over decorative detail.
- Consult `../drawio-core/SKILL.md` when you need the full vendored CLI or broader export guidance.
