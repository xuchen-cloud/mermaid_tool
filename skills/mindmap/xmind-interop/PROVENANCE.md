Source URLs:
- https://agentskills.so/skills/mitscherlich-skills-xmind
- https://github.com/mitscherlich/skills
Checked date: 2026-04-09

Copied sections/resources:
- Parse/create/update/memory workflow for `.xmind`
- Markdown bridge model
- `scripts/xmind_tool.py`

Dropped behavior:
- Session-memory instructions tied to a different skill runtime layout
- Positioning as a general conversation memory layer

Local contract changes:
- Repositioned the package as import/export/repair helper rather than default authoring skill
- Updated command paths to FlowDesk's `skills/mindmap/xmind-interop/...` layout
- Kept Markdown bridge semantics while integrating with FlowDesk mindmap artifacts

License note:
- No clear root LICENSE file was available from the checked upstream repository snapshot during adaptation. See LICENSE.
