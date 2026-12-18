// Command-line version of the Model Lab. Uses exactly the same code as the extension.
//
//   ANTHROPIC_API_KEY=sk-ant-... node scripts/run-benchmark.mjs --runs 3
//
// Writes RESULTS.md and results/results.json in the repository root.

import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runBenchmark, toMarkdown } from '../extension/core/bench.js';
import { MODELS } from '../extension/core/pricing.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name, def) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : def;
};

const key = process.env.ANTHROPIC_API_KEY;
if (!key) {
  console.error('Set ANTHROPIC_API_KEY first.');
  process.exit(1);
}
const runs = Number(arg('runs', '3'));
const models = arg('models', Object.keys(MODELS).join(',')).split(',');

console.log(`Running ${models.join(' vs ')}, ${runs} run(s) per task…`);
const rows = await runBenchmark({
  key,
  models,
  runs,
  onResult: (r, done, total) => {
    const res = r.apiError ? 'API ERROR' : r.success ? (r.retried ? 'valid after retry' : 'valid') : 'INVALID';
    const name = (MODELS[r.model]?.short || r.model).padEnd(6);
    console.log(`[${String(done).padStart(3)}/${total}] ${name} ${r.task.padEnd(20)} run ${r.run}  ${res.padEnd(17)} ${(r.totalMs / 1000).toFixed(2)}s  $${r.cost.toFixed(5)}`);
    if (r.errors.length) console.log(`        ${r.errors.join('\n        ')}`);
  },
});

const md = toMarkdown(rows, { runs });
writeFileSync(join(root, 'RESULTS.md'), md);
mkdirSync(join(root, 'results'), { recursive: true });
writeFileSync(join(root, 'results', 'results.json'), JSON.stringify({ date: new Date().toISOString(), runs, rows }, null, 2));
console.log(`\n${md}\nSaved RESULTS.md and results/results.json`);
