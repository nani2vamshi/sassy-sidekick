# Sassy Sidekick v2: validated JSON and a Haiku vs Sonnet showdown

Sassy Sidekick is a Chrome extension with opinions. It **debates** the article you are reading, **decodes** confusing paragraphs into a world you pick (Harry Potter, Marvel, football…), and **roasts** the page you are on.

Version 2 (Assignment 2) adds the features below. To see the model switch, stats strip and Model Lab, [turn on the **DEV** switch](#turn-on-developer-mode) in the popup.

- **Two models, one click.** Switch between **Claude Haiku 5.5** and **Claude Sonnet 5.5** in the popup.
- **Streaming.** Every reply streams in token by token, even though it is JSON: a tolerant parser reads the half-finished JSON and the UI shows each field as it arrives.
- **Structured output.** Every model reply must be one JSON object that matches a JSON Schema (`extension/core/schemas.js`).
- **Validation on every reply, one retry.** If a reply fails, the extension retries once and sends the model its own reply plus the exact validation errors. A stats strip under the mascot shows the result of every call: valid or not, retried or not, latency, tokens and cost. Click **{ } JSON** to see the validated JSON (and the failed first attempt, if there was one).
- **Model Lab (🧪).** A benchmark page that runs a fixed 12-task baseline on both models and builds the results table. Results: [RESULTS.md](RESULTS.md).

## Install (2 minutes)

1. Open `chrome://extensions` and switch on **Developer mode**.
2. Click **Load unpacked** and pick the `extension` folder (the one with `manifest.json`).
3. Pin the extension and click its icon. Paste your Anthropic API key (`sk-ant-...`).
   The key is checked with a tiny request and kept in `chrome.storage.session`, so it is forgotten when Chrome closes. It is never written to disk or into the code. **⚙ → Log out** forgets it immediately.

## Turn on developer mode

The Assignment 2 controls are hidden by default. Click the **DEV** switch at the top of the popup to show them:

- the model switch (Haiku or Sonnet)
- the live JSON stream
- the stats strip, with its **{ } JSON** button
- the 🧪 Model Lab button
- the **Retry demo** checkbox in ⚙ Settings

The popup remembers the setting. Turning DEV off also turns off the Retry demo.

## How the structured output works

```
 popup / Model Lab
       │  system prompt = task instructions + "reply with ONE JSON object matching this schema: {...}"
       ▼
 core/llm.js ── streams from the Messages API (stream: true) ──► text deltas
       │                                                        │
       │                                core/partial.js turns half-finished JSON into
       │                                an object, so jokes / replies render live
       ▼
 core/validate.js  parse + JSON Schema check (+ task checks)
       │
   valid? ── yes ──► render, show ✅ stats
       │
       no ──► core/structured.js retries ONCE:
              messages + { assistant: <bad reply> } + { user: "failed validation: <errors>, reply with corrected JSON" }
              └─► validate again ──► ✅ valid after retry, or ❌ show a friendly error
```

| Feature | Schema | Fields | Extra check |
|---|---|---|---|
| Roast | `roast` | `jokes` (exactly 3), `target`, `burn_level` (1–10) | |
| Decode (page or selection) | `decodeParas` | `paragraphs[]` of `{ i, text }` | every paragraph returned exactly once |
| Debate turn | `debate` | `reply`, `user_winning` (0–100, drives the meter), `tactic` (enum) | |
| Judge | `judge` | `user` / `sidekick` scores (1–10), `winner` (enum), `verdict`, `blind_spots` (2–4) | winner agrees with the scores |
| Summary | `summary` | `topic`, `sidekick_best_point`, `user_best_point`, `where_it_landed`, `takeaway` | |

Every schema is strict: required fields, `additionalProperties: false`, string lengths, number ranges and enums. The validator in `core/validate.js` is about 60 lines with no dependencies and returns readable errors such as `$.jokes: must have at least 3 items, got 2`. Those errors are what the retry sends back to the model.

**Retry demo.** With **DEV** on, open ⚙ Settings and tick **Retry demo**. The next reply's first attempt is asked to leave out one required field, so you can see a real validation failure, the retry with the error message, and the fixed reply.

## Benchmark: baseline task set

`extension/core/tasks.js` holds 12 fixed tasks that cover every feature, with made-up sample pages so runs are repeatable:

| # | Feature | Task |
|---|---|---|
| 1–3 | Roast | Clickbait billionaire listicle, overhyped AI water bottle, recipe blog with a life story |
| 4–6 | Decode selection | Blockchain consensus as Harry Potter, terms of service as Marvel, quantum entanglement as football |
| 7–8 | Decode page | 3 paragraphs on remote work as Minecraft, 5 paragraphs on coffee as Formula 1 |
| 9–10 | Debate | Opening against a homework ban, answering a rebuttal mid-debate |
| 11 | Judge | Score a 3-round debate |
| 12 | Summary | Summarize the same debate |

**Metrics** (per model):

- **Success**: final reply is schema-valid and passes the task's extra check, allowing one retry.
- **Valid JSON (first try)**: the first reply parsed, matched the schema and passed the task's extra check, with no retry.
- **Retries needed / fixed by retry**.
- **Latency**: median and p95 wall-clock time per task (including any retry), plus average time to first token.
- **Cost**: input and output tokens reported by the API × list price (Haiku 5.5 $0.10 / $0.50, Sonnet 5.5 $2 / $10 per million tokens; output includes thinking tokens). Prices live in `core/pricing.js`.

Both models run with `effort: "low"` and the same prompts.

### Run it

**In the extension:** turn on **DEV**, then click 🧪 in the popup. Pick runs per task (3 is the default), press **Run benchmark** and watch the table fill in. Then **⬇ RESULTS.md** and **⬇ results.json** and commit both.

**From a terminal** (Node 18+, same code):

```bash
ANTHROPIC_API_KEY=sk-ant-... node scripts/run-benchmark.mjs --runs 3
```

This writes `RESULTS.md` and `results/results.json`.

## Tests

```bash
node scripts/self-test.mjs
```

Offline, no key needed. A fake API streams replies to check the validator, the streaming JSON parser, the retry path (including the exact retry message), the retry demo, and a full 12-task × 2-model benchmark run.

## Files

```
extension/
  manifest.json            MV3 config
  background.js            right-click menu
  content.js               reads and rewrites page text
  prompts.js               every prompt
  core/
    llm.js                 streaming Messages API client (works in Chrome and Node)
    structured.js          generate → validate → retry once with errors
    validate.js            JSON Schema validator + JSON extraction
    partial.js             parser for JSON that is still streaming
    schemas.js             the 5 schemas + extra checks
    tasks.js               the 12-task baseline
    bench.js               benchmark runner + Markdown table
    pricing.js             models and prices
  sidepanel/               popup UI (panel.html/css/js, api.js, sounds, voice, share card)
  bench/                   Model Lab page
scripts/
  run-benchmark.mjs        command-line benchmark
  self-test.mjs            offline tests
RESULTS.md                 results table
```

## Demo video

[Watch the demo on YouTube](https://youtu.be/j6skc1D5jYg)
