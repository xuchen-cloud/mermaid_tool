---
name: drawio-edge-audit
description: Use when the main job is cleaning up overlapping connectors, routing clutter, or edge readability in a draw.io diagram using mature upstream edge-quality guidance.
license: ISC
---

# Draw.io Edge Audit Skill

This split package keeps connector cleanup tied to copied upstream edge-quality guidance and official draw.io references.

## Load First

- `references/docs/edge-quality-rules.md`
- `references/official/xml-reference.md`
- `references/official/style-reference.md`

## Rules

- Preserve diagram meaning while fixing crossings, overlaps, and attachment clarity.
- Prefer local rerouting and spacing fixes before large node moves.
- Keep connector labels readable and away from crowded junctions.
- Consult `../drawio-core/SKILL.md` when you need the full vendored CLI or broader export guidance.
