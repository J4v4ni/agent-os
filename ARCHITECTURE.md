# Agent OS architecture and ownership

This is the authoritative architecture contract. If another prompt, roster, script or old note disagrees with this file, update the stale source; do not invent a third interpretation.

## 1. Physical boundaries

```text
D:\Coding\
├── harness\
│   └── agent-os\                 # This repository: runtime, shared tooling, UI, tests
│       ├── agents\               # Machine-readable agent rosters/configuration
│       ├── adapter\              # dsh compatibility boundary
│       ├── bench\                # Benchmarks and recorded results
│       ├── build\                # Harness build notes and build errors
│       ├── config\               # Global harness configuration
│       ├── core\                 # Runtime logic
│       ├── docs\                 # Reference and runtime error documentation
│       ├── plugins\              # dsh plugins
│       ├── scripts\              # Setup and operational scripts
│       ├── skills\               # Repository-managed skills
│       ├── tests\                # Automated tests
│       ├── ui\                   # Workbench
│       └── workspace-seed\       # Files copied into the projects workspace
└── project\                      # COO workspace; all coding projects live here
    ├── AGENTS.md                 # COO operating instructions
    ├── REGISTRY.md               # Project inventory
    ├── coo\                     # Global staff playbooks, shared-resource indexes, project template
    ├── Atlas\                   # Example project
    │   ├── AGENTS.md             # Project Manager/Staff rules
    │   └── MANAGER-REPORT.md     # Compact upward report
    └── ...
```

The repository's `workspace-seed/` is a bootstrap source, not the live projects workspace. The live workspace is a separate folder. Never put project repositories inside the harness repository, and never copy the harness runtime into each project.

## 2. Management hierarchy

### Level 1 — COO (workspace owner)

The COO runs with the live projects workspace as its working directory. It is the top-most management agent for the entire workspace.

The COO:
- Can inspect and read all non-secret project files under the workspace.
- Reads `REGISTRY.md` first, then each project's `MANAGER-REPORT.md`.
- Uses reports for routine status; opens project source only when a report is missing, stale, unclear or a cross-project review is required.
- Assigns global work to the COO staff team.
- Owns project provisioning and the handoff from the global team to a Project Manager.
- Owns shared skills, MCP servers, developer tools and harness-wide configuration.
- Tracks global changes in the appropriate shared-resource index and harness audit log.

The COO does **not** approve each Project Manager plan, execute routine project tasks or replace project-level management.

### COO global staff

Global staff work for the COO, not for an individual project.

| Role | Owns |
| --- | --- |
| Project Creator | Provisions a project from the approved template, fills the owner's goal, updates the registry, verifies the report and hands it to the Project Manager. |
| Skills Manager | Creates, installs, updates and inventories globally shared skills. |
| MCP Manager | Installs, configures, updates and inventories globally shared MCP servers. |
| Tools Manager | Maintains shared developer tools, adapters and integrations. |
| Build Lead | Maintains harness build scripts and CI. |
| Config Manager | Maintains global routing, budgets, permissions and harness configuration. |

Global staff must record changes in the relevant index or log. Secrets and credential values never belong in those indexes or the repository.

### Level 2 — Project Manager and Project Staff

Every project has its own Project Manager and project staff.

The Project Manager owns the project's goal, plan, architecture and delivery; reads `AGENTS.md` and `MANAGER-REPORT.md` at the start of every session; delegates work; reviews output; verifies acceptance criteria; and updates the report before ending the session.

Project Staff work only within the assigned project. They implement, research, test, review and document project work. They report exact commands, outputs, changed files and failures to the Project Manager. They do not install or mutate globally shared skills, MCP servers, tools or harness configuration.

Project Managers do not need COO approval for ordinary project plans or code changes. They escalate cross-project impacts, shared-resource changes, workspace administration and owner-approval actions.

## 3. Project creation and handoff

Only the COO's global Project Creator provisions a new workspace project.

1. The COO confirms the project name and owner-provided goal.
2. Project Creator runs `scripts/new-project.mjs` against the live workspace.
3. The creator verifies `AGENTS.md`, `MANAGER-REPORT.md`, `README.md` and `.gitignore`.
4. The creator writes the goal in the owner's words, not an invented interpretation.
5. The creator verifies the registry lists the project and report.
6. The COO hands the project to its Project Manager.
7. After handoff, the Project Manager and project staff own project execution. Global staff do not build project features.

## 4. Manager report contract

Every project has a root-level `MANAGER-REPORT.md`, the durable and compact status channel from the Project Manager to the COO.

Required fields: current state, next action, blocker, per-session completed work, changed files, errors and fixes, and compact verification evidence.

Rules:
- Update it in every session, including sessions with no code changes.
- Update it before ending the session.
- Keep it under 60 lines and retain the latest five session entries.
- Fold older sessions into a short `Earlier` summary.
- Do not paste transcripts, verbose plans or full logs into it.
- Never claim a test passed unless it was actually run; mark unrun checks as `not run`.

The COO reads the report first. A missing report is a project governance issue and must be surfaced.

## 5. Shared resources and project isolation

Global/shared resources are owned by the COO and maintained in the harness/global installation scope: harness configuration in `config/`; repository-managed skills in `skills/` and user-scope skills in `~/.agents/skills`; dsh plugins and shared MCP configuration; shared tools and adapters; and the shared-resource indexes deployed under workspace `coo/skills`, `coo/mcp` and `coo/tools`.

Project-local code, dependencies, configuration, documentation and project memory belong inside that project. A project may use globally installed capabilities but may not silently change the global installation.

## 6. Documentation freshness

- This file defines architecture and ownership.
- `README.md` defines the harness folder map and setup commands.
- `workspace-seed/AGENTS.md` defines live COO workspace instructions.
- `workspace-seed/coo/AGENTS.md` defines global staff behaviour.
- `workspace-seed/coo/project-template/AGENTS.md` defines project Manager/Staff behaviour.
- `agents/coo/staff-roster.json` and `agents/project/staff-roster.json` define deployable role metadata.
- Any change to these contracts must update related files in the same commit.
- Do not create a new folder or agent role without documenting its owner, purpose and allowed scope.

## 7. Safety

Ask the owner before deleting or moving an existing project, spending money, pushing or merging, deploying, changing account permissions, changing approval policy, or installing from a new/untrusted source. Never read or expose secret files. Report uncertainty and blockers explicitly.
