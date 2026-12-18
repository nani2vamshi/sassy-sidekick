// JSON Schemas for every reply Sassy Sidekick asks for. Display fields come first so they
// stream in first. Every schema is strict: required fields, no extra fields, bounded values.

const str = (maxLength, minLength = 1) => ({ type: 'string', minLength, maxLength });
const score = { type: 'integer', minimum: 1, maximum: 10 };
const scores = {
  type: 'object',
  properties: { logic: score, facts: score, sass: score },
  required: ['logic', 'facts', 'sass'],
  additionalProperties: false,
};

export const SCHEMAS = {
  roast: {
    type: 'object',
    properties: {
      jokes: { type: 'array', items: str(160, 5), minItems: 3, maxItems: 3 },
      target: str(80),
      burn_level: { type: 'integer', minimum: 1, maximum: 10 },
    },
    required: ['jokes', 'target', 'burn_level'],
    additionalProperties: false,
  },

  decodeParas: {
    type: 'object',
    properties: {
      paragraphs: {
        type: 'array',
        minItems: 1,
        items: {
          type: 'object',
          properties: { i: { type: 'integer', minimum: 0 }, text: str(4000) },
          required: ['i', 'text'],
          additionalProperties: false,
        },
      },
    },
    required: ['paragraphs'],
    additionalProperties: false,
  },

  debate: {
    type: 'object',
    properties: {
      reply: str(900, 20),
      user_winning: { type: 'integer', minimum: 0, maximum: 100 },
      tactic: { type: 'string', enum: ['counterexample', 'logic', 'analogy', 'reframe', 'evidence', 'humor'] },
    },
    required: ['reply', 'user_winning', 'tactic'],
    additionalProperties: false,
  },

  judge: {
    type: 'object',
    properties: {
      user: scores,
      sidekick: scores,
      winner: { type: 'string', enum: ['user', 'sidekick', 'tie'] },
      verdict: str(300),
      blind_spots: { type: 'array', items: str(200), minItems: 2, maxItems: 4 },
    },
    required: ['user', 'sidekick', 'winner', 'verdict', 'blind_spots'],
    additionalProperties: false,
  },

  summary: {
    type: 'object',
    properties: {
      topic: str(300),
      sidekick_best_point: str(300),
      user_best_point: str(300),
      where_it_landed: str(300),
      takeaway: str(300),
    },
    required: ['topic', 'sidekick_best_point', 'user_best_point', 'where_it_landed', 'takeaway'],
    additionalProperties: false,
  },
};

/** Checks beyond the schema: Decode must return every paragraph it was given, once. */
export function decodeParasCheck(count) {
  return (v) => {
    const errs = [];
    const seen = new Set();
    for (const p of v.paragraphs) {
      if (p.i >= count) errs.push(`$.paragraphs: index ${p.i} does not exist (valid indexes are 0 to ${count - 1})`);
      if (seen.has(p.i)) errs.push(`$.paragraphs: index ${p.i} appears twice`);
      seen.add(p.i);
    }
    const missing = [...Array(count).keys()].filter((i) => !seen.has(i));
    if (missing.length) errs.push(`$.paragraphs: missing paragraph index ${missing.join(', ')}`);
    return errs;
  };
}

/** Judge's winner must agree with its own scores (within a tie margin). */
export function judgeCheck(v) {
  const sum = (s) => s.logic + s.facts + s.sass;
  const u = sum(v.user);
  const k = sum(v.sidekick);
  const expected = u === k ? 'tie' : u > k ? 'user' : 'sidekick';
  if (v.winner !== expected && Math.abs(u - k) > 1) {
    return [`$.winner: "${v.winner}" contradicts the scores (user ${u} vs sidekick ${k}, so "${expected}")`];
  }
  return [];
}
