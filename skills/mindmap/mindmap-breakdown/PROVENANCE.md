Source URL: https://github.com/openclaw/skills/tree/main/skills/parasharnagle/mindmap-generator
Checked date: 2026-04-09

Copied sections/resources:
- Hierarchy extraction rules
- Branch and depth limits
- Mindmap-oriented shape and template ideas
- Meeting/priority/decision use cases

Dropped behavior:
- Telegram photo delivery
- PNG-first rendering pipeline
- Chat-delivery phrasing tied to Telegram

Local contract changes:
- Changed the primary artifact from PNG to FlowDesk Markdown outline / `.mindmap`
- Preserved hierarchy rules but converted them into a validator-friendly authoring contract
- Added FlowDesk repair guidance for invalid outlines and overly deep trees

License note:
- No clear package-local OSS license artifact was available from the checked skill snapshot during adaptation. See LICENSE.
