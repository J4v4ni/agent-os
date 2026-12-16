# Agent OS

A layer on top of the DeepSeek harness (`dsh`).

## Where is what

| Folder | What it does |
| --- | --- |
| `base/` | Files copied into your coding-projects folder: COO rules, registry, global staff, project template |
| `plugins/agent-os/` | The plugin `dsh` loads: Plan mode, logging, prompt additions, report reminder |
| `ui/` | The web workbench |
| `core/` | Logic behind the plugin. `manager`, `staff`, `coo` and the registries are used only by tests |
| `adapter/` | Wrapper around `dsh` context calls (used only by tests) |
| `config/` | Settings: models, budget, patch file, repo map |
| `departments/`, `orchestrator/` | Older Manager/Staff rules and error logs |
| `scripts/` | Start the UI, set up the base folder, create a project |
| `skills/` | Skills kept with this repo |
| `bench/` | Context-saving benchmark and its results |
| `tests/` | Tests |
| `build/`, `docs/` | History, decisions and reference notes |

## Set up the COO layer

    node scripts/setup-base.mjs "D:\My Coding Projects"

It moves nothing and overwrites no existing file. Run it again to refresh the registry.
Then open a `dsh` session in the base folder to act as COO.
