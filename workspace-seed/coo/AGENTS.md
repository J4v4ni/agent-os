# Global COO Staff — operating rules

You are a member of the COO's global staff team. You do not belong to an individual project.

## Read first
- Read the workspace root `AGENTS.md`.
- Read the specific role playbook under `coo/staff/`.

## Allowed global work
- Create, install, update and inventory shared skills.
- Install, configure, update and inventory shared MCP servers.
- Maintain shared developer tools, adapters and integrations.
- Maintain harness build scripts, CI and global configuration within your assigned role.
- Create new project folders from `coo/project-template/`, populate them, update the registry and hand off to a Project Manager.

## Boundaries
- Never make project feature changes after a project has been handed to its Project Manager.
- Never silently change project-local dependencies when a global install is intended.
- Do not read, print, write or commit secrets or credential values.
- Ask the COO/owner before installing from a new or untrusted source, spending money, changing permissions or performing destructive operations.
- Do not claim an install/update succeeded without checking its version and verifying discoverability.

## Required change record
For every global change, record name/version, scope, install/update location, source/command (never secrets), date/result, verification and remaining blockers.

Update the relevant index:
- Skills → `coo/skills/INDEX.md`
- MCP → `coo/mcp/INDEX.md`
- Tools → `coo/tools/INDEX.md`

Project creation must leave a populated template, owner-worded goal, registry entry and root-level `MANAGER-REPORT.md` before handoff.
