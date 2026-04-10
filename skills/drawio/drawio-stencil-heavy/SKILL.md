---
name: drawio-stencil-heavy
description: Use when the task needs vendor icon packs or stencil-heavy draw.io output and should follow mature upstream stencil guidance instead of guessed icon syntax.
license: ISC
---

# Draw.io Stencil Heavy Skill

This split package keeps icon-heavy work tied to copied upstream stencil and icon-mapping guidance.

## Load First

- `references/docs/stencil-library-guide.md`
- `references/docs/design-system/icons.md`
- `references/official/xml-reference.md` and `references/official/style-reference.md` when raw XML or token repair is unavoidable

## Rules

- Load only the libraries that are actually needed for the requested vendor icons.
- If exact icon syntax is uncertain, fall back to semantic labeled shapes instead of inventing tokens.
- Keep icon-heavy diagrams readable; icons should clarify, not overwhelm.
- Consult `../drawio-core/SKILL.md` when you need the full vendored CLI or broader export guidance.
