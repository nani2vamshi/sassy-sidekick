// Structured output with validation and one retry.
//
// 1. Stream a reply. The system prompt carries the JSON schema.
// 2. Parse it and validate it against the schema.
// 3. If it fails, send ONE retry that includes the bad reply and the exact validation errors.
// 4. Return the data plus everything the results table needs: attempts, validity, latency, tokens, cost.

import { streamMessage, SassError } from './llm.js';
import { check } from './validate.js';
import { parsePartial } from './partial.js';
import { costUSD } from './pricing.js';

export const MAX_ATTEMPTS = 2; // first try + one retry

export function schemaInstructions(schema) {
  return `OUTPUT FORMAT (strict): reply with ONE JSON object and nothing else. No markdown fences, no text before or after it.
It must validate against this JSON Schema:
${JSON.stringify(schema)}`;
}

export function retryMessage(errors) {
  return `Your previous reply failed JSON Schema validation:
${errors.map((e) => `- ${e}`).join('\n')}
Reply again with ONLY one corrected JSON object that fixes every error above and follows the schema exactly. No markdown fences, no commentary.`;
}

/**
 * @param {object} o
 * @param {string} o.key, o.model
 * @param {object} o.schema         JSON Schema the reply must match
 * @param {string} o.system         task instructions (schema instructions are appended here)
 * @param {Array}  o.messages       conversation so far
 * @param {(partial:object, raw:string, attempt:number)=>void} [o.onPartial]  called while JSON streams in
 * @param {(info:object)=>void} [o.onRetry]  called when a retry starts
 * @param {string} [o.sabotageField] demo only: ask the first attempt to leave this field out, to show the retry
 * @param {(value:object)=>string[]} [o.extraCheck] task-specific checks, run after the schema passes
 */
export async function generateStructured({ key, model, schema, system, messages, maxTokens = 800, effort = 'low', onPartial, onRetry, sabotageField, extraCheck, signal, fetchImpl }) {
  const fullSystem = `${system}\n\n${schemaInstructions(schema)}`;
  const attempts = [];
  let convo = [...messages];
  const t0 = performance.now();

  for (let n = 1; n <= MAX_ATTEMPTS; n++) {
    const sys = n === 1 && sabotageField
      ? `${fullSystem}\n\nTEST MODE, THIS REPLY ONLY: leave the "${sabotageField}" field out of the JSON entirely.`
      : fullSystem;
    const r = await streamMessage({
      key, model, system: sys, messages: convo, maxTokens, effort, signal, fetchImpl,
      onText: onPartial ? (_d, raw) => onPartial(parsePartial(raw) || {}, raw, n) : undefined,
    });
    const v = check(schema, r.text);
    if (v.ok && extraCheck) v.errors = extraCheck(v.value) || [];
    const ok = v.ok && v.errors.length === 0;
    attempts.push({ n, raw: r.text, ok, parsed: v.parsed, errors: v.errors, usage: r.usage, ttftMs: r.ttftMs, totalMs: r.totalMs, stopReason: r.stopReason });
    if (ok) return finish(true, v.value);
    if (n < MAX_ATTEMPTS) {
      onRetry?.({ attempt: n + 1, errors: v.errors });
      convo = [
        ...messages,
        ...(r.text.trim() ? [{ role: 'assistant', content: r.text.trim() }] : []),
        { role: 'user', content: retryMessage(v.errors) },
      ];
    }
  }
  return finish(false, null);

  function finish(valid, data) {
    const usage = attempts.reduce(
      (u, a) => ({ input_tokens: u.input_tokens + a.usage.input_tokens, output_tokens: u.output_tokens + a.usage.output_tokens }),
      { input_tokens: 0, output_tokens: 0 }
    );
    return {
      valid,
      data,
      model,
      firstTryValid: attempts[0].ok,
      firstTryParsed: attempts[0].parsed,
      retried: attempts.length > 1,
      attempts,
      errors: attempts[attempts.length - 1].errors,
      raw: attempts[attempts.length - 1].raw,
      usage,
      cost: costUSD(model, usage),
      ttftMs: attempts[0].ttftMs,
      totalMs: performance.now() - t0,
    };
  }
}

/** Like generateStructured, but throws a friendly error if both attempts fail. Used by the popup. */
export async function generateOrThrow(opts) {
  const r = await generateStructured(opts);
  if (!r.valid) {
    const err = new SassError(`The model's JSON failed validation twice: ${r.errors.slice(0, 2).join('; ')}`);
    err.result = r;
    throw err;
  }
  return r;
}
