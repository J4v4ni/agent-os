# Agent OS

An orchestration and context-management layer on top of the DeepSeek harness (`dsh`). The harness repository and the owner's projects workspace are separate.

## The two-level operating model

1. **COO / global level:** runs from the projects workspace root. Reads the project registry and each compact Manager report, oversees all projects, and delegates global work to the COO staff team.
2. **Project level:** each project has a Project Manager and project staff. They own that project's code, plans, implementation, tests and decisions. They report upward through the project's `MANAGER-REPORT.md`.

The COO does **not** approve routine project plans or micromanage project implementation. Project Managers do not independently install or change shared global skills, MCP servers or tools; they request those changes from the COO.

Read [ARCHITECTURE.md](ARCHITECTURE.md) for the full ownership contract and lifecycle.

## Folder map

| Path | Responsibility |
| --- | --- |
| `agents/coo/` | Global COO staff roster used by the runtime registry. |
| `agents/project/` | Default project Manager/Staff configuration and roster. |
| `adapter/` | The only layer allowed to depend on dsh internals. |
| `core/` | Harness logic: COO oversight, Manager/Staff policy, registries, budgets, logging, context and output controls. |
| `plugins/agent-os/` | Cordis plugin loaded by dsh. |
| `config/` | Harness-wide settings: dsh patch, budgets, provider and Repo Map configuration. |
| `skills/` | Repository-managed skills; user-scope installed skills may live under `~/.agents/skills`. |
| `scripts/` | Setup, project provisioning, skill linking, compaction and UI launch commands. |
| `workspace-seed/` | Source files copied into the separate projects workspace: COO instructions, registry, global staff playbooks and project template. |
| `ui/` | React/Vite workbench. |
| `bench/` | Context and model benchmark assets and recorded results. |
| `tests/` | Automated harness and policy tests. |
| `build/` | Harness build history, decisions and build-time error log. |
| `docs/` | Reference documentation, including runtime error history. |

## Workspace locations

- Harness repository: `D:\Coding\harness\agent-os`
- Projects workspace: `D:\Coding\project`

## Set up or refresh the COO workspace layer

Run from the harness repository:

```powershell
node scripts/setup-base.mjs "D:\Coding\project"
```

By default this creates missing workspace files and preserves existing ones. To refresh only the harness-owned COO and project-template instruction files, run:

```powershell
node scripts/setup-base.mjs "D:\Coding\project" --refresh-managed
```

The refresh option does not overwrite the project registry's owner-maintained text, shared-resource indexes or existing project folders/reports.

## Create a project

The COO's Project Creator staff member runs:

```powershell
node scripts/new-project.mjs "D:\Coding\project" "Project Name"
```

The creator fills the goal using the owner's words, verifies the template and registry entry, then hands the folder to its Project Manager. Project staff do not create or provision workspace projects.
