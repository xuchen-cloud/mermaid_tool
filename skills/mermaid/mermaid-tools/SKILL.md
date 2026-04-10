---
name: mermaid-tools
description: Adapted Mermaid tooling skill for FlowDesk. Use when the task needs Mermaid extraction, render validation, or export-oriented debugging around existing Markdown documents.
license: MIT
metadata:
  version: 1.0.0
---

# Mermaid Tools

## Use This Skill When

- A Markdown document already contains Mermaid blocks and they need to be extracted.
- The model must validate that Mermaid source renders cleanly before handing it back.
- The task needs render-oriented troubleshooting or static export help.

## Workflow

1. Extract Mermaid blocks from Markdown with `scripts/extract_diagrams.py`.
2. Validate each extracted `.mmd` file with `mmdc` or the local FlowDesk Mermaid validator.
3. If rendering is required, generate PNG or SVG assets from the extracted `.mmd` files.
4. When validation fails, repair the Mermaid source first, then rerun extraction or render.

## FlowDesk Paths

- Skill root: `skills/mermaid/mermaid-tools`
- Extractor: `skills/mermaid/mermaid-tools/scripts/extract_diagrams.py`
- Troubleshooting reference: `skills/mermaid/mermaid-tools/references/setup_and_troubleshooting.md`

## Example Commands

```bash
python3 skills/mermaid/mermaid-tools/scripts/extract_diagrams.py docs/architecture.md docs/diagrams
```

```bash
mmdc -i docs/diagrams/01-system-architecture.mmd -o docs/diagrams/01-system-architecture.png
```

## Output Requirements

- Keep extracted `.mmd` filenames stable and ordered.
- Prefer validation before export.
- Treat this package as a helper workflow, not the default authoring skill.
