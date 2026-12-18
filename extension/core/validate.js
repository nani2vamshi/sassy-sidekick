// A small JSON Schema validator (the subset Sassy Sidekick's schemas use) plus a JSON extractor.
// Supported keywords: type, properties, required, additionalProperties:false, items,
// enum, minimum, maximum, minLength, maxLength, minItems, maxItems.

const typeOf = (v) => {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'array';
  if (typeof v === 'number') return Number.isInteger(v) ? 'integer' : 'number';
  return typeof v;
};

const typeOk = (want, v) => {
  const got = typeOf(v);
  if (want === 'number') return got === 'number' || got === 'integer';
  return got === want;
};

/** Returns a list of human-readable errors. An empty list means the value is valid. */
export function validate(schema, value, path = '$', errors = []) {
  const types = schema.type ? [].concat(schema.type) : null;
  if (types && !types.some((t) => typeOk(t, value))) {
    errors.push(`${path}: expected ${types.join(' or ')}, got ${typeOf(value)}`);
    return errors;
  }
  if (schema.enum && !schema.enum.includes(value)) {
    errors.push(`${path}: must be one of ${schema.enum.map((e) => JSON.stringify(e)).join(', ')}, got ${JSON.stringify(value)}`);
  }
  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) errors.push(`${path}: must be >= ${schema.minimum}, got ${value}`);
    if (schema.maximum !== undefined && value > schema.maximum) errors.push(`${path}: must be <= ${schema.maximum}, got ${value}`);
  }
  if (typeof value === 'string') {
    if (schema.minLength !== undefined && value.trim().length < schema.minLength) errors.push(`${path}: must have at least ${schema.minLength} characters`);
    if (schema.maxLength !== undefined && value.length > schema.maxLength) errors.push(`${path}: must have at most ${schema.maxLength} characters, got ${value.length}`);
  }
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) errors.push(`${path}: must have at least ${schema.minItems} items, got ${value.length}`);
    if (schema.maxItems !== undefined && value.length > schema.maxItems) errors.push(`${path}: must have at most ${schema.maxItems} items, got ${value.length}`);
    if (schema.items) value.forEach((v, i) => validate(schema.items, v, `${path}[${i}]`, errors));
  }
  if (typeOf(value) === 'object') {
    const props = schema.properties || {};
    for (const k of schema.required || []) {
      if (!(k in value)) errors.push(`${path}: missing required field "${k}"`);
    }
    for (const [k, v] of Object.entries(value)) {
      if (props[k]) validate(props[k], v, `${path}.${k}`, errors);
      else if (schema.additionalProperties === false) errors.push(`${path}: unexpected field "${k}"`);
    }
  }
  return errors;
}

/**
 * Pulls one JSON object out of a model reply. Accepts a bare object or one wrapped in ``` fences.
 * Returns { value } or { error }.
 */
export function extractJSON(text) {
  const t = String(text || '').trim();
  if (!t) return { error: 'reply was empty' };
  const fenced = t.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  const body = fenced ? fenced[1] : t;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start === -1 || end <= start) return { error: 'reply did not contain a JSON object' };
  const candidate = body.slice(start, end + 1);
  try {
    return { value: JSON.parse(candidate) };
  } catch (e) {
    return { error: `reply was not valid JSON (${e.message})` };
  }
}

/** Parse + validate in one step. Returns { ok, value, errors }. */
export function check(schema, text) {
  const { value, error } = extractJSON(text);
  if (error) return { ok: false, value: null, errors: [error], parsed: false };
  const errors = validate(schema, value);
  return { ok: errors.length === 0, value, errors, parsed: true };
}
