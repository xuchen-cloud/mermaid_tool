---
name: xmind-interop
description: Adapted XMind import/export helper for FlowDesk. Use when the task needs to parse, create, update, repair, import, or export `.xmind` files through a Markdown bridge.
license: See LICENSE and PROVENANCE.md
metadata:
  version: 1.0.0
---

# XMind Interop

## Use This Skill When

- The user asks to open, parse, inspect, create, update, import, or export an `.xmind` file.
- A FlowDesk mindmap needs to move between Markdown outline form and XMind.
- Repair work depends on preserving XMind structure or regenerating a valid `.xmind` package.

## Positioning

- This is an interop/helper package.
- It is not the default primary authoring skill for FlowDesk mindmaps.
- Prefer `mindmap-breakdown` for first-pass structure authoring, then use this package for `.xmind` bridge work.

## Core Commands

```bash
python3 skills/mindmap/xmind-interop/scripts/xmind_tool.py --session <session-id> parse <file.xmind>
python3 skills/mindmap/xmind-interop/scripts/xmind_tool.py --session <session-id> create <output.xmind> <input.md>
python3 skills/mindmap/xmind-interop/scripts/xmind_tool.py --session <session-id> update <file.xmind> <modified.md>
python3 skills/mindmap/xmind-interop/scripts/xmind_tool.py --session <session-id> memory <file.xmind>
```

## Workflow

1. Parse `.xmind` into Markdown when you need to inspect or discuss it.
2. Edit the Markdown outline while preserving the intended hierarchy.
3. Create or update `.xmind` from the Markdown bridge only after the outline is stable.
4. When repairing, prefer retaining the existing format (`zen` or `legacy`) rather than switching unnecessarily.

## Output Contract

- Keep the Markdown bridge faithful to the hierarchy.
- Use import/export only when `.xmind` interop is explicitly needed.
- Prefer a new output path when destructive overwrite would be risky.
