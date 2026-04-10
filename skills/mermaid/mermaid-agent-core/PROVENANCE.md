Source URL: https://playbooks.com/skills/partme-ai/full-stack-skills/mermaid-agent
Checked date: 2026-04-09

Copied sections/resources:
- Mermaid diagram-type routing guidance
- Version compatibility notes for beta Mermaid declarations
- Example-driven authoring pattern
- Example files adapted from the upstream examples folder: flowchart, sequence, class, state, er, mindmap

Dropped behavior:
- File-saving instructions to arbitrary project folders
- PlantUML disambiguation workflow
- Markdown-fence output requirement from the upstream skill

Local contract changes:
- Converted the skill to FlowDesk raw-artifact output rules: return Mermaid source only
- Added FlowDesk-compatible repair guidance for validator-triggered retries
- Scoped the resource set to the example files most relevant to FlowDesk v1

License note:
- Upstream skill frontmatter referenced LICENSE.txt, but the checked package snapshot did not expose a simple OSS license artifact for the skill body. See LICENSE.
