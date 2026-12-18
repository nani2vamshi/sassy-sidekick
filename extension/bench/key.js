import { streamMessage } from '../core/llm.js';
import { DEFAULT_MODEL } from '../core/pricing.js';

export async function testKeyFn(key) {
  await streamMessage({ key, model: DEFAULT_MODEL, maxTokens: 5, messages: [{ role: 'user', content: 'Say hi' }] });
}
