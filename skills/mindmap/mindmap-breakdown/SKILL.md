---
name: mindmap-breakdown
description: Adapted hierarchy-first mindmap skill for FlowDesk. Use when the task needs a structured mindmap outline from goals, meetings, priorities, decisions, or complex notes.
license: See LICENSE and PROVENANCE.md
metadata:
  version: 1.0.0
---

# Mindmap Breakdown

## Use This Skill When

- The user wants a mindmap, outline, structured breakdown, or visual decomposition.
- Notes, goals, meeting outcomes, or decisions need to be turned into a rooted hierarchy.
- The topic feels overloaded and needs branch/depth limits for readability.

## Workflow

1. Extract one root topic from the request.
2. Limit the first layer to 5-7 major branches.
3. Limit child depth to three levels below the root; summarize deeper material instead of nesting endlessly.
4. Prefer short node labels and grouped branches over paragraphs.
5. Return the result as a FlowDesk Markdown outline or `.mindmap`-compatible rooted structure.

## Output Contract

- Return one Markdown outline only.
- Start with exactly one root heading.
- Keep branch names concise.
- Preserve the main hierarchy during repair and only simplify the broken branch.

## Dropped Upstream Behaviors

- No Telegram delivery
- No PNG-first workflow
- No inline image-only response contract

## Resources

- `references/outline-template.md`
