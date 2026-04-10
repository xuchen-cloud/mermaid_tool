---
name: drawio-er
description: Use when the task is a draw.io entity-relationship diagram or database schema map and the user wants mature upstream ER guidance rather than a local made-up notation.
license: ISC AND Apache-2.0
---

# Draw.io ER Skill

This split package keeps ER and database-schema work tied to copied upstream create/edit workflows, official draw.io references, and upstream system-prompt guidance from next-ai.

## Load First

- `references/workflows/create.md` for new ER diagrams.
- `references/workflows/edit.md` for changes to an existing ER draft.
- `references/upstream/next-ai-system-prompts.ts` when upstream ER or schema authoring guidance is useful.
- `references/official/xml-reference.md` and `references/official/style-reference.md` when raw XML or style repair is unavoidable.

## Rules

- Keep entities, keys, and relationship labels explicit and readable.
- Prefer ER-style tables and relationship lines over drifting into UML class notation.
- Repair missing key markers, relationship labels, and cardinality before polishing style.
- Consult `../drawio-core/SKILL.md` when you need the full vendored CLI or broader export guidance.
