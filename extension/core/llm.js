// Streaming client for the Anthropic Messages API. Plain fetch, no SDK, so the same file runs
// inside the Chrome extension and in Node 18+ (the benchmark script).

const API_URL = 'https://api.anthropic.com/v1/messages';

export class SassError extends Error {}

/**
 * Streams one reply.
 * Calls onText(delta, fullSoFar) as text arrives.
 * Resolves with { text, usage: {input_tokens, output_tokens}, ttftMs, totalMs, stopReason }.
 */
export async function streamMessage({ key, model, system, messages, maxTokens = 1024, effort = 'low', onText, signal, fetchImpl }) {
  if (!key) throw new SassError('No API key yet. Tap ⚙ and paste your Anthropic key.');
  const doFetch = fetchImpl || globalThis.fetch;
  const t0 = performance.now();
  let res;
  try {
    res = await doFetch(API_URL, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': key,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({
        model,
        system,
        messages,
        // Thinking tokens count toward max_tokens, so leave generous headroom.
        max_tokens: Math.max(maxTokens * 4, 4096),
        output_config: { effort },
        stream: true,
      }),
      signal,
    });
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    throw new SassError("Couldn't reach Anthropic. Is your internet on a coffee break?");
  }

  if (!res.ok) {
    let detail = '';
    try {
      detail = (await res.json())?.error?.message || '';
    } catch {}
    if (res.status === 401) throw new SassError('That API key bounced (401). Check it in ⚙ settings.');
    if (res.status === 403) throw new SassError(`Access denied (403). ${detail}`);
    if (res.status === 404) throw new SassError(`Model or endpoint not found (404). ${detail}`);
    if (res.status === 429) throw new SassError('Rate limited (429). Even I need a breather. Try again in a few seconds.');
    if (res.status >= 500) throw new SassError(`Anthropic is having a moment (${res.status}). Try again shortly.`);
    throw new SassError(`API error ${res.status}: ${detail || 'unknown error'}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  const usage = { input_tokens: 0, output_tokens: 0 };
  let buf = '';
  let text = '';
  let stopReason = '';
  let ttftMs = null;

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true }).replace(/\r/g, '');
    let cut;
    while ((cut = buf.indexOf('\n\n')) !== -1) {
      const evt = buf.slice(0, cut);
      buf = buf.slice(cut + 2);
      const data = evt
        .split('\n')
        .filter((l) => l.startsWith('data:'))
        .map((l) => l.slice(5).trim())
        .join('');
      if (!data) continue;
      let json;
      try {
        json = JSON.parse(data);
      } catch {
        continue;
      }
      if (json.type === 'message_start') {
        const u = json.message?.usage || {};
        usage.input_tokens = (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0);
        usage.output_tokens = u.output_tokens || 0;
      } else if (json.type === 'content_block_delta' && json.delta?.type === 'text_delta') {
        if (ttftMs === null) ttftMs = performance.now() - t0;
        text += json.delta.text;
        onText?.(json.delta.text, text);
      } else if (json.type === 'message_delta') {
        if (json.delta?.stop_reason) stopReason = json.delta.stop_reason;
        if (json.usage?.output_tokens) usage.output_tokens = json.usage.output_tokens;
      } else if (json.type === 'error') {
        throw new SassError(`Stream error: ${json.error?.message || 'unknown'}`);
      }
    }
  }
  if (stopReason === 'refusal') throw new SassError('The model declined this one. Try a different page.');
  return { text, usage, ttftMs: ttftMs ?? performance.now() - t0, totalMs: performance.now() - t0, stopReason };
}
