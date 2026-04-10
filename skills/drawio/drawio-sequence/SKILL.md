---
name: drawio-sequence
description: Use when the task is a draw.io sequence diagram, interaction flow, or call flow and the user wants mature upstream sequence guidance instead of local improvised row logic.
license: ISC AND Apache-2.0
---

# Draw.io Sequence Skill

This split package keeps sequence-diagram work tied to copied upstream edit workflows, official draw.io references, and the upstream next-ai sequence example.

## Load First

- `references/workflows/create.md` for new sequence diagrams.
- `references/workflows/edit.md` for changes to an existing sequence draft.
- `references/upstream/next-ai-claude-plugin.md` for the upstream sequence use case example.
- `references/official/xml-reference.md` and `references/official/style-reference.md` when raw XML or style repair is unavoidable.

## Rules

- Give every message row its own anchor pair and keep rows progressing downward in step order.
- Do not reuse one tall visible lifeline cell as every message terminal.
- Repair collapsed rows, overlapping arrows, and missing participant labels before styling.
- Consult `../drawio-core/SKILL.md` when you need the full vendored CLI or broader export guidance.
