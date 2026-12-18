// Popup-side glue: the API key, the chosen model, and structured calls through core/.

import { generateOrThrow } from '../core/structured.js';
import { streamMessage, SassError } from '../core/llm.js';
import { MODELS, DEFAULT_MODEL } from '../core/pricing.js';

export { SassError, MODELS };

let model = DEFAULT_MODEL;
let retryDemo = false;

export async function loadSettings() {
  const { model: m } = await chrome.storage.local.get('model');
  if (m && MODELS[m]) model = m;
  const { retryDemo: rd } = await chrome.storage.session.get('retryDemo');
  retryDemo = !!rd;
  return { model, retryDemo };
}

export const getModel = () => model;
export async function setModel(m) {
  if (!MODELS[m]) return;
  model = m;
  await chrome.storage.local.set({ model: m });
}

export const getRetryDemo = () => retryDemo;
export async function setRetryDemo(on) {
  retryDemo = !!on;
  await chrome.storage.session.set({ retryDemo });
}

export async function getKey() {
  // Session storage: kept only until Chrome closes, never written to disk.
  const { apiKey } = await chrome.storage.session.get('apiKey');
  return apiKey || '';
}

/** Sends a tiny request to check a key works. */
export async function testKey(key) {
  await streamMessage({ key, model: DEFAULT_MODEL, maxTokens: 5, messages: [{ role: 'user', content: 'Say hi' }] });
}

/**
 * One structured call: streams JSON, validates it, retries once with the errors if needed.
 * Retry demo (Settings) asks the FIRST attempt to drop the schema's last required field,
 * so the real validation + retry path is visible on camera.
 */
export async function structured(opts) {
  const key = await getKey();
  const req = opts.schema.required || [];
  return generateOrThrow({
    key,
    model,
    sabotageField: retryDemo ? req[req.length - 1] : undefined,
    ...opts,
  });
}
