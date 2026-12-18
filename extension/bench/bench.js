import { runBenchmark, summarize, toMarkdown } from '../core/bench.js';
import { TASKS } from '../core/tasks.js';
import { MODELS, fmtUSD } from '../core/pricing.js';
import { testKeyFn } from './key.js';

const $ = (s) => document.querySelector(s);
let rows = [];
let controller = null;
let lastRuns = 1;

// Task list
for (const t of TASKS) {
  const li = document.createElement('li');
  const b = document.createElement('b');
  b.textContent = t.mode;
  li.append(b, ` · ${t.title} `);
  const c = document.createElement('code');
  c.textContent = t.id;
  li.append(c);
  $('#taskList').append(li);
}

async function getKey() {
  const typed = $('#keyInput').value.trim();
  if (typed) {
    await chrome.storage.session.set({ apiKey: typed });
    return typed;
  }
  const { apiKey } = await chrome.storage.session.get('apiKey');
  return apiKey || '';
}

function selectedModels() {
  return [...document.querySelectorAll('.model:checked')].map((c) => c.value);
}

function updateEstimate() {
  const n = selectedModels().length * TASKS.length * Number($('#runs').value);
  $('#estimate').textContent = `${n} calls`;
}

function cell(tr, text, cls) {
  const td = document.createElement('td');
  td.textContent = text;
  if (cls) td.className = cls;
  tr.append(td);
  return td;
}

function addLogRow(r, i) {
  const tr = document.createElement('tr');
  tr.className = 'new';
  cell(tr, String(i));
  cell(tr, MODELS[r.model]?.short || r.model);
  cell(tr, r.task);
  cell(tr, String(r.run));
  const res = r.apiError ? '⚠ API error' : r.success ? (r.retried ? '✅ valid after retry' : '✅ valid, first try') : '❌ invalid';
  cell(tr, res, r.apiError ? 'warn' : r.success ? (r.retried ? 'warn' : 'ok') : 'bad');
  cell(tr, `${(r.totalMs / 1000).toFixed(2)} s`);
  cell(tr, `${(r.ttftMs / 1000).toFixed(2)} s`);
  cell(tr, `${r.inputTokens} / ${r.outputTokens}`);
  cell(tr, fmtUSD(r.cost));
  const td = document.createElement('td');
  const det = document.createElement('details');
  const sum = document.createElement('summary');
  sum.textContent = 'view';
  const pre = document.createElement('pre');
  pre.textContent = (r.errors.length ? `// ${r.errors.join('\n// ')}\n` : '') + JSON.stringify(r.output, null, 2);
  det.append(sum, pre);
  td.append(det);
  tr.append(td);
  $('#log tbody').prepend(tr);
}

function renderSummary() {
  const S = summarize(rows);
  // Bars
  const metrics = [
    ['Success rate', (s) => s.success / s.calls, (s) => `${Math.round((s.success / s.calls) * 100)}%`, false],
    ['Valid JSON, first try', (s) => s.firstTryValid / s.calls, (s) => `${Math.round((s.firstTryValid / s.calls) * 100)}%`, false],
    ['Median latency', (s) => s.medianMs, (s) => `${(s.medianMs / 1000).toFixed(2)} s`, true],
    ['Cost per task', (s) => s.cost / s.calls, (s) => fmtUSD(s.cost / s.calls), true],
  ];
  const cards = $('#cards');
  cards.innerHTML = '';
  for (const [name, val, fmt] of metrics) {
    const card = document.createElement('div');
    card.className = 'card';
    const h = document.createElement('h3');
    h.textContent = name;
    card.append(h);
    const max = Math.max(...S.map(val), 1e-9);
    for (const s of S) {
      const row = document.createElement('div');
      row.className = 'bar-row';
      const l = document.createElement('span');
      l.textContent = MODELS[s.model]?.short || s.model;
      const track = document.createElement('div');
      track.className = 'bar-track';
      const fill = document.createElement('div');
      fill.className = `bar-fill ${s.model.includes('haiku') ? 'haiku' : 'sonnet'}`;
      fill.style.width = `${Math.max(2, (val(s) / max) * 100)}%`;
      track.append(fill);
      const v = document.createElement('span');
      v.className = 'bar-val';
      v.textContent = fmt(s);
      row.append(l, track, v);
      card.append(row);
    }
    cards.append(card);
  }
  // Table
  const table = document.createElement('table');
  const head = ['Model', 'Success', 'Valid JSON (first try)', 'Retries', 'Fixed by retry', 'Median latency', 'p95 latency', 'Avg first token', 'Cost / task', 'Total cost'];
  const thead = document.createElement('thead');
  const htr = document.createElement('tr');
  head.forEach((h) => {
    const th = document.createElement('th');
    th.textContent = h;
    htr.append(th);
  });
  thead.append(htr);
  const tbody = document.createElement('tbody');
  for (const s of S) {
    const tr = document.createElement('tr');
    const p = (n) => `${n}/${s.calls} (${Math.round((n / s.calls) * 100)}%)`;
    [s.label, p(s.success), p(s.firstTryValid), String(s.retried), `${s.fixedByRetry}/${s.retried}`,
      `${(s.medianMs / 1000).toFixed(2)} s`, `${(s.p95Ms / 1000).toFixed(2)} s`, `${(s.ttftMs / 1000).toFixed(2)} s`,
      fmtUSD(s.cost / s.calls), fmtUSD(s.cost)].forEach((v) => cell(tr, v));
    tbody.append(tr);
  }
  table.append(thead, tbody);
  $('#summary').innerHTML = '';
  $('#summary').append(table);
  ['#btnCopy', '#btnMd', '#btnJson'].forEach((b) => ($(b).disabled = !rows.length));
}

function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

async function run() {
  const models = selectedModels();
  if (!models.length) return ($('#status').textContent = 'Pick at least one model.');
  const key = await getKey();
  if (!key) {
    $('#keyRow').classList.remove('hidden');
    $('#status').textContent = 'Paste your Anthropic API key first.';
    return;
  }
  try {
    await testKeyFn(key);
  } catch (e) {
    $('#keyRow').classList.remove('hidden');
    $('#status').textContent = e.message;
    return;
  }
  rows = [];
  lastRuns = Number($('#runs').value);
  $('#log tbody').innerHTML = '';
  $('#btnRun').disabled = true;
  $('#btnStop').classList.remove('hidden');
  controller = new AbortController();
  const t0 = performance.now();
  $('#status').textContent = 'Running…';
  rows = await runBenchmark({
    key, models, runs: lastRuns, signal: controller.signal,
    onResult: (r, done, total) => {
      rows.push(r);
      addLogRow(r, done);
      renderSummary();
      $('#bar').style.width = `${(done / total) * 100}%`;
      $('#status').textContent = `${done} / ${total} calls · ${((performance.now() - t0) / 1000).toFixed(0)} s elapsed`;
    },
  });
  renderSummary();
  $('#btnRun').disabled = false;
  $('#btnStop').classList.add('hidden');
  $('#status').textContent = controller.signal.aborted ? `Stopped after ${rows.length} calls.` : `Done: ${rows.length} calls in ${((performance.now() - t0) / 1000).toFixed(0)} s.`;
}

$('#btnRun').addEventListener('click', run);
$('#btnStop').addEventListener('click', () => controller?.abort());
$('#runs').addEventListener('change', updateEstimate);
document.querySelectorAll('.model').forEach((c) => c.addEventListener('change', updateEstimate));
$('#btnCopy').addEventListener('click', async () => {
  await navigator.clipboard.writeText(toMarkdown(rows, { runs: lastRuns }));
  $('#status').textContent = 'Markdown table copied.';
});
$('#btnMd').addEventListener('click', () => download('RESULTS.md', toMarkdown(rows, { runs: lastRuns }), 'text/markdown'));
$('#btnJson').addEventListener('click', () => download('results.json', JSON.stringify({ date: new Date().toISOString(), runs: lastRuns, rows }, null, 2), 'application/json'));

(async () => {
  const { apiKey } = await chrome.storage.session.get('apiKey');
  if (!apiKey) $('#keyRow').classList.remove('hidden');
  updateEstimate();
})();
