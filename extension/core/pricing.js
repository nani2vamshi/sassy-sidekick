// The two models Sassy Sidekick compares, with Anthropic list prices (USD per 1M tokens).
// Check https://www.anthropic.com/pricing before you publish numbers; edit here if they change.

export const MODELS = {
  'claude-haiku-5-5': { label: 'Claude Haiku 5.5', short: 'Haiku', input: 0.1, output: 0.5 },
  'claude-sonnet-5-5': { label: 'Claude Sonnet 5.5', short: 'Sonnet', input: 2.0, output: 10.0 },
};

export const DEFAULT_MODEL = 'claude-haiku-5-5';

export function costUSD(model, usage) {
  const p = MODELS[model];
  if (!p || !usage) return 0;
  return ((usage.input_tokens || 0) * p.input + (usage.output_tokens || 0) * p.output) / 1e6;
}

export function fmtUSD(n) {
  if (!n) return '$0';
  if (n < 0.01) return `$${n.toFixed(5)}`;
  return `$${n.toFixed(4)}`;
}
