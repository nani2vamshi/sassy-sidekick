# Sassy Sidekick v2

Chrome extension (Manifest V3, plain JavaScript, no build step, no dependencies). It debates, decodes and roasts the page you are on. This is Assignment 2: streaming, JSON that follows a schema, validation with one retry, and a Claude Haiku vs Claude Sonnet comparison. See README.md for the full design.

## Where things are

- `extension/core/schemas.js`: the 5 reply schemas (`SCHEMAS`) plus the extra Decode and Judge checks
- `extension/core/structured.js`: puts the schema in the prompt, validates, retries once with the errors
- `extension/core/validate.js`: JSON Schema validator. It supports only the keywords listed at the top of the file
- `extension/core/llm.js`: streaming Messages API client, shared by Chrome and Node
- `extension/core/partial.js`: parses JSON that is still streaming
- `extension/core/pricing.js`: model IDs and prices
- `extension/core/tasks.js`, `bench.js`: the 12-task benchmark
- `extension/prompts.js`: all prompts
- `extension/sidepanel/`: the popup UI (it is a popup, despite the folder name)
- `extension/bench/`: the Model Lab page

## Rules

- Every model reply goes through `structured()` with a schema. Never show unvalidated JSON as a final result.
- Retry once at most (`MAX_ATTEMPTS = 2`).
- If you change a schema, also update the prompt, the code that renders it, and the README table.
- `core/` must run in both Chrome and Node, so no `chrome.*` calls there.
- The schema is enforced by our prompt, validator and retry, not by the API's built-in structured outputs. Don't switch without asking me.
- The API key lives only in `chrome.storage.session`. Never write it to a file, log it or commit it.
- Never invent benchmark numbers. `RESULTS.md` must come from a real run.

## Developer mode

The DEV switch in the popup adds the `dev` class to `<body>`. Elements with the `dev-only` class show only when it is on: live JSON stream, model switch, stats strip, Model Lab button, Retry demo. It is off by default and saved as `devMode` in `chrome.storage.local`. New Assignment 2 UI should use `dev-only`.

## Checking changes

- Run `node scripts/self-test.mjs` after changing code (offline, no key needed).
- Then reload the extension at `chrome://extensions` and try it in the popup.
- `node scripts/run-benchmark.mjs --runs 3` calls the real API and costs money. Ask me first.
