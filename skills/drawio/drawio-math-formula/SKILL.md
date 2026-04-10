---
name: drawio-math-formula
description: Use when the task includes formulas, equations, LaTeX, or MathJax in a draw.io diagram and should follow mature upstream math typesetting guidance.
license: ISC
---

# Draw.io Math Formula Skill

This split package keeps math-heavy diagrams tied to copied upstream formula and MathJax guidance.

## Load First

- `references/docs/math-typesetting.md`
- `references/docs/design-system/formulas.md`

## Rules

- Use only the upstream-supported delimiters for formulas.
- Keep formula labels readable and export-safe.
- Repair delimiter mistakes and escaping before changing diagram layout.
- Consult `../drawio-core/SKILL.md` when you need the full vendored CLI or broader export guidance.
