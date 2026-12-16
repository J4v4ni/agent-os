# Live Model Benchmark

This benchmark makes real requests to a model endpoint. It does not use mocks, synthetic token estimates, or pre-written model outputs.

## What it measures

- Real task responses from the selected model(s).
- Provider-reported input/output/total token usage (if exposed by the provider).
- Wall-clock request latency.
- Deterministic task checks, pass rate, and errors.
- Optional approximate cost when you supply per-million-token prices.

It saves every response to `bench/results/*.jsonl` and writes a Markdown summary beside it.

**Scope:** this first runner is an API-level model benchmark using OpenAI-compatible `/chat/completions`. It measures real model capability and provider usage, but does not yet exercise dsh's full multi-turn tool loop, compaction, or Agent OS plugin hooks. The existing Run 5 in `bench/Test.md` documents a live dsh comparison; this runner is a repeatable way to collect comparable real-model results across configured endpoints.

## Windows PowerShell — Ollama

Make sure Ollama is running and the model is already pulled:

```powershell
$env:BENCH_BASE_URL = "http://localhost:11434/v1"
$env:BENCH_MODEL = "qwen3.5:0.8b"
node bench/live-model.mjs
```

Ollama's OpenAI-compatible endpoint may omit token usage for some models/versions. If it does, the report will show `n/a`; the runner will not estimate tokens from characters.

## Cloud OpenAI-compatible provider

Set the provider's base URL and key (do not commit keys):

```powershell
$env:BENCH_BASE_URL = "https://YOUR-PROVIDER/v1"
$env:BENCH_API_KEY = "YOUR_API_KEY"
$env:BENCH_MODEL = "provider/model-id"
node bench/live-model.mjs
```

## Compare several models

```powershell
$env:BENCH_BASE_URL = "http://localhost:11434/v1"
node bench/live-model.mjs --model qwen3.5:0.8b --model qwen3:0.6b --repeats 3
```

For a cloud provider, set `BENCH_API_KEY` first. `--model` can be repeated. `BENCH_REPEATS` is the default repeat count.

## Optional cost calculation

Set the provider's per-million-token rates. These are only used for the cost estimate; use the provider's current pricing:

```powershell
$env:BENCH_INPUT_USD_PER_1M = "0.20"
$env:BENCH_OUTPUT_USD_PER_1M = "0.60"
```

For free/local models leave both unset (cost is reported as zero when usage is available).

## Results and interpretation

- `passed` means every deterministic check for that task matched the response. It is a useful baseline, not a substitute for human review.
- Repeat runs: use at least 3–5 repeats for stochastic models before drawing conclusions.
- Compare only models run against the same task set and endpoint conditions.
- A request error is recorded and does not erase earlier results.
- Raw JSONL includes full outputs; inspect it before sharing because model responses may contain sensitive task data.

## Add tasks

Edit `bench/live-model.tasks.json`. Each task has an `id`, `category`, `prompt`, and `checks`. A check can use a case-insensitive `includes` substring or a JavaScript `regex`. All checks must pass for the task to pass.
