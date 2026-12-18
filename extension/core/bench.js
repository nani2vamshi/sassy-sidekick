// Runs the baseline task set on several models and builds the results table.
// Shared by the in-extension Model Lab (bench/bench.html) and scripts/run-benchmark.mjs.

import { generateStructured } from './structured.js';
import { MODELS } from './pricing.js';
import { TASKS } from './tasks.js';

/**
 * Runs every task `runs` times on every model, interleaving models so both see the same network
 * conditions. Calls onResult(row, done, total) after each call.
 */
export async function runBenchmark({ key, models, runs = 1, tasks = TASKS, onResult, signal, fetchImpl }) {
  const rows = [];
  const total = models.length * tasks.length * runs;
  for (let run = 1; run <= runs; run++) {
    for (const task of tasks) {
      for (const model of models) {
        if (signal?.aborted) return rows;
        let row;
        try {
          const r = await generateStructured({
            key, model, schema: task.schema, system: task.system, messages: task.messages,
            maxTokens: task.maxTokens, extraCheck: task.extraCheck, signal, fetchImpl,
          });
          row = {
            model, task: task.id, mode: task.mode, run,
            success: r.valid,
            firstTryValid: r.firstTryValid,
            firstTryParsed: r.firstTryParsed,
            retried: r.retried,
            totalMs: Math.round(r.totalMs),
            ttftMs: Math.round(r.ttftMs),
            inputTokens: r.usage.input_tokens,
            outputTokens: r.usage.output_tokens,
            cost: r.cost,
            errors: r.attempts.flatMap((a) => a.errors.map((e) => `attempt ${a.n}: ${e}`)),
            output: r.data,
          };
        } catch (e) {
          if (e.name === 'AbortError') return rows;
          row = {
            model, task: task.id, mode: task.mode, run, success: false, firstTryValid: false, firstTryParsed: false,
            retried: false, totalMs: 0, ttftMs: 0, inputTokens: 0, outputTokens: 0, cost: 0,
            errors: [`request failed: ${e.message}`], output: null, apiError: true,
          };
        }
        rows.push(row);
        onResult?.(row, rows.length, total);
      }
    }
  }
  return rows;
}

const pct = (n, d) => (d ? `${Math.round((n / d) * 100)}%` : 'n/a');
const median = (xs) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const secs = (ms) => `${(ms / 1000).toFixed(2)} s`;
const usd = (n) => `$${n < 0.01 ? n.toFixed(5) : n.toFixed(4)}`;

export function summarize(rows) {
  const by = {};
  for (const r of rows) (by[r.model] ||= []).push(r);
  return Object.entries(by).map(([model, rs]) => {
    const ok = rs.filter((r) => !r.apiError);
    const lat = ok.map((r) => r.totalMs);
    return {
      model,
      label: MODELS[model]?.label || model,
      calls: rs.length,
      apiErrors: rs.length - ok.length,
      success: rs.filter((r) => r.success).length,
      firstTryValid: rs.filter((r) => r.firstTryValid).length,
      firstTryParsed: rs.filter((r) => r.firstTryParsed).length,
      retried: rs.filter((r) => r.retried).length,
      fixedByRetry: rs.filter((r) => r.retried && r.success).length,
      medianMs: median(lat),
      meanMs: mean(lat),
      p95Ms: lat.length ? [...lat].sort((a, b) => a - b)[Math.min(lat.length - 1, Math.ceil(lat.length * 0.95) - 1)] : 0,
      ttftMs: mean(ok.map((r) => r.ttftMs)),
      inputTokens: rs.reduce((a, r) => a + r.inputTokens, 0),
      outputTokens: rs.reduce((a, r) => a + r.outputTokens, 0),
      cost: rs.reduce((a, r) => a + r.cost, 0),
    };
  });
}

export function toMarkdown(rows, { runs = 1, date = new Date() } = {}) {
  const S = summarize(rows);
  const modes = [...new Set(rows.map((r) => r.mode))];
  const tasks = [...new Set(rows.map((r) => r.task))].length;
  let md = `# Results: Claude Haiku 5.5 vs Claude Sonnet 5.5\n\n`;
  md += `Baseline task set: ${tasks} tasks × ${runs} run${runs > 1 ? 's' : ''} per model (${rows.length} calls in total). Run on ${date.toISOString().slice(0, 10)}.\n\n`;
  md += `| Model | Success | Valid JSON (first try) | Retries needed | Fixed by retry | Median latency | p95 latency | Avg first token | Cost per task | Total cost |\n`;
  md += `|---|---|---|---|---|---|---|---|---|---|\n`;
  for (const s of S) {
    md += `| ${s.label} | ${s.success}/${s.calls} (${pct(s.success, s.calls)}) | ${s.firstTryValid}/${s.calls} (${pct(s.firstTryValid, s.calls)}) | ${s.retried} | ${s.fixedByRetry}/${s.retried} | ${secs(s.medianMs)} | ${secs(s.p95Ms)} | ${secs(s.ttftMs)} | ${usd(s.cost / s.calls)} | ${usd(s.cost)} |\n`;
  }
  md += `\n## By feature\n\n| Feature | ${S.map((s) => `${s.label} success`).join(' | ')} | ${S.map((s) => `${s.label} median latency`).join(' | ')} |\n|---|${S.map(() => '---|').join('')}${S.map(() => '---|').join('')}\n`;
  for (const m of modes) {
    const cells = S.map((s) => {
      const rs = rows.filter((r) => r.model === s.model && r.mode === m);
      return `${rs.filter((r) => r.success).length}/${rs.length}`;
    });
    const lats = S.map((s) => secs(median(rows.filter((r) => r.model === s.model && r.mode === m && !r.apiError).map((r) => r.totalMs))));
    md += `| ${m} | ${cells.join(' | ')} | ${lats.join(' | ')} |\n`;
  }
  const failures = rows.filter((r) => r.errors.length);
  if (failures.length) {
    md += `\n## Validation errors seen\n\n`;
    for (const r of failures) md += `- ${MODELS[r.model]?.short || r.model}, ${r.task}, run ${r.run}: ${r.errors.join('; ')}${r.success ? ' (fixed by retry)' : ''}\n`;
  }
  md += `\n## How to read this\n\n`;
  md += `- **Success**: the final reply is valid JSON that matches the task's schema and passes its extra checks (Decode returns every paragraph once; the judge's winner agrees with its scores), allowing one retry.\n`;
  md += `- **Valid JSON (first try)**: the first reply parsed as JSON, matched the schema and passed the task's extra checks, with no retry.\n`;
  md += `- **Retries needed / Fixed by retry**: when validation fails, the extension retries once and sends the validation errors back to the model.\n`;
  md += `- **Latency**: wall-clock time for the whole call, including any retry, streamed. **First token** is when the first text arrived.\n`;
  md += `- **Cost**: input and output tokens reported by the API × list price (Haiku 5.5: $0.10 / $0.50, Sonnet 5.5: $2 / $10 per million tokens). Output tokens include thinking. Both models run with effort \`low\`.\n`;
  return md;
}
