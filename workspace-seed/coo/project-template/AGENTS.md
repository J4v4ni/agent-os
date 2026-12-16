# AGENTS.md — {{name}}

Goal: (one sentence, using the owner's words)

## Ownership

**Project Manager**
- Owns this project's goal, plan, architecture and delivery.
- Reads this file and `MANAGER-REPORT.md` at the start of every session.
- Delegates implementation/research/review/testing to project staff.
- Reviews staff output and verifies acceptance criteria.
- Updates `MANAGER-REPORT.md` before ending every session.

**Project Staff**
- Works only inside this project and within the assigned task.
- Reports changed files, commands, actual outputs, test results and errors to the Project Manager.
- Does not install/update global skills, MCP servers, tools or harness configuration.

## Session protocol
1. Read `MANAGER-REPORT.md` before acting.
2. Inspect relevant code and existing tests before changing anything.
3. State the task goal and acceptance check; ask one question if a key requirement is ambiguous.
4. Delegate and execute project work. Verify it with real commands.
5. Update `MANAGER-REPORT.md` in this session, even if no files changed.
6. Report what was done, changed, verified, not verified and blocked.

## Global dependencies
Use globally available skills, MCP servers and tools. If a global capability is missing or needs an update, record the need and ask the COO through the Project Manager. Do not change the shared installation yourself.

Routine project plans and code changes do not require COO approval. Cross-project impacts, shared resources, workspace administration and owner-approval actions go to the COO.
