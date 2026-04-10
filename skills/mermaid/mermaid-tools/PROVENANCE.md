Source URL: https://github.com/daymade/claude-code-skills/tree/main/mermaid-tools
Checked date: 2026-04-09

Copied sections/resources:
- Core extract/render/validate workflow
- `scripts/extract_diagrams.py`
- `references/setup_and_troubleshooting.md`

Dropped behavior:
- Upstream `extract-and-generate.sh` wrapper and `.claude`-specific packaging assumptions
- WSL2-specific shell orchestration as a required execution path

Local contract changes:
- Repointed paths from `~/.claude/...` to FlowDesk's `skills/mermaid/mermaid-tools/...`
- Positioned the package as a helper workflow rather than default Mermaid authoring
- Kept resource structure compatible with FlowDesk skill indexing

License note:
- Upstream repository LICENSE checked on 2026-04-09: MIT
