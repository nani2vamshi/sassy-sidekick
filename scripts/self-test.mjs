// Offline self-test: no API key, no network. A fake Anthropic API streams replies so we can check
// the validator, the partial-JSON parser, the retry path and the benchmark table.
//
//   node scripts/self-test.mjs

import assert from 'node:assert/strict';
import { validate, check } from '../extension/core/validate.js';
import { parsePartial } from '../extension/core/partial.js';
import { generateStructured, retryMessage } from '../extension/core/structured.js';
import { SCHEMAS, decodeParasCheck } from '../extension/core/schemas.js';
import { runBenchmark, toMarkdown } from '../extension/core/bench.js';
import { TASKS } from '../extension/core/tasks.js';

let passed = 0;
const test = async (name, fn) => {
  await fn();
  passed++;
  console.log(`✓ ${name}`);
};

/* ---------- fake API ---------- */
export function sampleFor(schema, ctx = {}) {
  if (schema.enum) return schema.enum[0];
  switch (schema.type) {
    case 'object': {
      const o = {};
      for (const [k, v] of Object.entries(schema.properties || {})) {
        if (k === 'paragraphs' && ctx.paraCount) {
          o[k] = [...Array(ctx.paraCount).keys()].map((i) => ({ i, text: `Rewritten paragraph ${i}.` }));
        } else o[k] = sampleFor(v, ctx);
      }
      return o;
    }
    case 'array':
      return Array.from({ length: schema.minItems || 1 }, (_, i) => sampleFor(schema.items, { ...ctx, i }));
    case 'integer':
      return schema.minimum ?? 0;
    case 'string':
      return 'A perfectly sassy sample sentence.'.slice(0, schema.maxLength || 999);
    default:
      return null;
  }
}

function sse(events) {
  const enc = new TextEncoder();
  return new ReadableStream({
    start(c) {
      for (const e of events) c.enqueue(enc.encode(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`));
      c.close();
    },
  });
}

/** A fake fetch. `mode`: 'good' | 'badFirst' (first call per conversation is invalid) | 'alwaysBad'. */
export function fakeFetch(mode = 'good') {
  const calls = [];
  const fn = async (_url, init) => {
    const body = JSON.parse(init.body);
    calls.push(body);
    const schema = JSON.parse(body.system.split('JSON Schema:\n')[1].split('\n')[0]);
    const lastUser = body.messages[body.messages.length - 1].content;
    const isRetry = lastUser.startsWith('Your previous reply failed');
    const paraCount = (body.messages[0].content.match(/^\[\d+\]/gm) || []).length;
    let obj = sampleFor(schema, { paraCount });
    const sabotage = body.system.match(/leave the "([^"]+)" field out/);
    if ((mode === 'badFirst' && !isRetry) || mode === 'alwaysBad' || (sabotage && !isRetry)) {
      delete obj[sabotage ? sabotage[1] : schema.required[schema.required.length - 1]];
    }
    const text = JSON.stringify(obj);
    const chunks = text.match(/.{1,7}/gs);
    const events = [
      { type: 'message_start', message: { usage: { input_tokens: 500, output_tokens: 1 } } },
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
      ...chunks.map((t) => ({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: t } })),
      { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 120 } },
      { type: 'message_stop' },
    ];
    return new Response(sse(events), { status: 200, headers: { 'content-type': 'text/event-stream' } });
  };
  fn.calls = calls;
  return fn;
}

/* ---------- tests ---------- */
await test('validator accepts a good roast', () => {
  assert.deepEqual(validate(SCHEMAS.roast, { jokes: ['a joke!', 'b joke!', 'c joke!'], target: 'x', burn_level: 7 }), []);
});

await test('validator reports precise errors', () => {
  const errs = validate(SCHEMAS.roast, { jokes: ['only one'], burn_level: 11, extra: true });
  assert.ok(errs.some((e) => e.includes('missing required field "target"')));
  assert.ok(errs.some((e) => e.includes('at least 3 items')));
  assert.ok(errs.some((e) => e.includes('<= 10')));
  assert.ok(errs.some((e) => e.includes('unexpected field "extra"')));
});

await test('check() handles fences, prose and broken JSON', () => {
  assert.equal(check(SCHEMAS.debate, '```json\n{"reply":"You are wrong and here is why, friend.","user_winning":40,"tactic":"logic"}\n```').ok, true);
  assert.equal(check(SCHEMAS.debate, 'Sure! Here you go').errors[0], 'reply did not contain a JSON object');
  assert.match(check(SCHEMAS.debate, '{"reply": "oops",}').errors[0], /not valid JSON/);
});

await test('decode check catches missing paragraphs', () => {
  assert.deepEqual(decodeParasCheck(3)({ paragraphs: [{ i: 0, text: 'a' }, { i: 2, text: 'c' }] }), ['$.paragraphs: missing paragraph index 1']);
});

await test('partial parser reads JSON that is still streaming', () => {
  assert.deepEqual(parsePartial('{"jokes":["one","tw'), { jokes: ['one', 'tw'] });
  assert.deepEqual(parsePartial('{"reply":"Hel'), { reply: 'Hel' });
  assert.deepEqual(parsePartial('{"paragraphs":[{"i":0,"text":"A"},{"i":1,"te'), { paragraphs: [{ i: 0, text: 'A' }, { i: 1 }] });
  assert.deepEqual(parsePartial('{"a":"line\\nbreak \\"quoted\\"","b":tr'), { a: 'line\nbreak "quoted"' });
  assert.equal(parsePartial(''), null);
});

await test('valid first reply: no retry, partials stream in', async () => {
  const f = fakeFetch('good');
  const partials = [];
  const r = await generateStructured({ key: 'k', model: 'claude-haiku-5-5', schema: SCHEMAS.roast, system: 'Roast.', messages: [{ role: 'user', content: 'page' }], fetchImpl: f, onPartial: (p) => partials.push(p) });
  assert.equal(r.valid, true);
  assert.equal(r.retried, false);
  assert.equal(f.calls.length, 1);
  assert.ok(partials.length > 5);
  assert.equal(f.calls[0].model, 'claude-haiku-5-5');
  assert.equal(f.calls[0].stream, true);
  assert.equal(f.calls[0].output_config.effort, 'low');
  assert.ok(r.cost > 0);
});

await test('invalid first reply: retries once and sends the validation error', async () => {
  const f = fakeFetch('badFirst');
  let retryInfo;
  const r = await generateStructured({ key: 'k', model: 'claude-sonnet-5-5', schema: SCHEMAS.debate, system: 'Debate.', messages: [{ role: 'user', content: 'go' }], fetchImpl: f, onRetry: (i) => (retryInfo = i) });
  assert.equal(r.valid, true);
  assert.equal(r.retried, true);
  assert.equal(r.firstTryValid, false);
  assert.equal(f.calls.length, 2);
  const retry = f.calls[1].messages;
  assert.equal(retry[retry.length - 2].role, 'assistant');
  assert.equal(retry[retry.length - 1].content, retryMessage(['$: missing required field "tactic"']));
  assert.deepEqual(retryInfo.errors, ['$: missing required field "tactic"']);
  assert.equal(r.usage.input_tokens, 1000);
});

await test('still invalid after retry: gives up after exactly 2 attempts', async () => {
  const f = fakeFetch('alwaysBad');
  const r = await generateStructured({ key: 'k', model: 'claude-haiku-5-5', schema: SCHEMAS.summary, system: 'S.', messages: [{ role: 'user', content: 'x' }], fetchImpl: f });
  assert.equal(r.valid, false);
  assert.equal(f.calls.length, 2);
});

await test('retry demo removes a field on attempt 1 only', async () => {
  const f = fakeFetch('good');
  const r = await generateStructured({ key: 'k', model: 'claude-haiku-5-5', schema: SCHEMAS.roast, system: 'E.', messages: [{ role: 'user', content: 'x' }], fetchImpl: f, sabotageField: 'burn_level' });
  assert.equal(r.retried, true);
  assert.equal(r.valid, true);
  assert.ok(!f.calls[1].system.includes('TEST MODE'));
});

await test('benchmark runs all 12 tasks on both models and writes the table', async () => {
  const rows = await runBenchmark({ key: 'k', models: ['claude-haiku-5-5', 'claude-sonnet-5-5'], runs: 1, fetchImpl: fakeFetch('good') });
  assert.equal(TASKS.length, 12);
  assert.equal(rows.length, 24);
  assert.ok(rows.every((r) => r.success), rows.filter((r) => !r.success).map((r) => `${r.task}: ${r.errors}`).join('\n'));
  const md = toMarkdown(rows, { runs: 1 });
  assert.match(md, /\| Claude Haiku 5\.5 \| 12\/12 \(100%\)/);
  assert.match(md, /\| Claude Sonnet 5\.5 \| 12\/12 \(100%\)/);
});

console.log(`\nAll ${passed} tests passed.`);
