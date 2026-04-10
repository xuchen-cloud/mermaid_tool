---
name: drawio-bpmn
description: Use when the task is a draw.io BPMN workflow, swimlane process, or business process map and the user wants mature upstream BPMN references instead of local improvised rules.
license: ISC AND Apache-2.0
---

# Draw.io BPMN Skill

This split package keeps BPMN work tied to copied upstream create/edit workflows and the upstream BPMN shape-library reference.

## Load First

- `references/workflows/create.md` for new process diagrams.
- `references/workflows/edit.md` for BPMN changes.
- `references/shape-libraries/bpmn.md` for the upstream BPMN shape catalog and parameters.

## Rules

- Use BPMN notation first for events, gateways, and tasks.
- If an exact BPMN token is unsupported or uncertain, fall back to visible labeled shapes while preserving BPMN semantics.
- Keep swimlanes, gateways, and event directionality explicit.
- Consult `../drawio-core/SKILL.md` when you need the full vendored CLI or broader export guidance.
