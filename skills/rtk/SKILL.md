---
name: rtk
description: "Compress noisy command output before it enters the conversation. Use for test runs, git status/log/diff, lint and typecheck output, directory listings, searches, docker and kubectl output, and log files — anywhere the command prints far more than the agent needs. Skips small or precision-critical output."
---

# rtk — output compression

`rtk` is a CLI proxy (Rust, single binary, Apache-2.0) that runs the real command and filters its
output. It does **not** compress the conversation, and it is not a substitute for compaction or
memory curation — it only shrinks what a single command returns.

## Use it for

| Instead of | Run |
| --- | --- |
| `git status`, `git log`, `git diff` | `rtk git status`, `rtk git log`, `rtk git diff` |
| `npm test`, `pytest`, `cargo test`, `go test` | `rtk test <same args>` |
| `eslint`, `ruff`, `tsc`, `cargo clippy` | `rtk err <same args>` |
| `ls`, `tree`, `find` | `rtk ls`, `rtk tree`, `rtk find …` |
| `grep -rn`, `rg` | `rtk grep …`, `rtk rg …` |
| `docker ps`, `kubectl get` | `rtk docker …`, `rtk kubectl …` |
| reading a huge log file | `rtk log <file>` |
| a command whose output you need summarised | `rtk summary <command>` |

## Do not use it for

- **Small output.** Under roughly 20 lines there is nothing to win and one more process to spawn.
- **Content you must reproduce exactly** — files you are about to edit, lockfiles, schemas. Read
  those directly.
- **The command whose failure you are debugging.** Filters hide the context that explains a failure.
  Run it raw first, then use `rtk` once you know what you are looking for.
- **Anything you will diff against a previous run.** If output is filtered differently between
  versions, the comparison lies.

## Rules

1. One filter per command. Never nest `rtk` inside `rtk`.
2. If a filtered result looks truncated in a way that matters, re-run without `rtk` for that one
   command and say why in the report.
3. Never let compressed output be the only evidence in a task report. Test results and diffs that
   justify a claim are quoted raw.
4. `rtk gain` shows accumulated savings; treat its percentages as indicative, since token counts are
   estimated as bytes/4.

## Limitation

`dsh` is not one of rtk's supported agents, so there is no hook: nothing is compressed automatically.
Using `rtk` is a decision the agent makes, which is why this skill exists. The durable fix is for the
orchestrator to route its sandbox shell through `rtk` in code — recorded as a Phase 1 task.
