// Tolerant parser for JSON that is still streaming in. It reads as far as the text goes and
// returns whatever object it has so far, so the UI can show fields while they arrive.
// Example: '{"jokes":["one","tw' -> { jokes: ["one", "tw"] }

export function parsePartial(text) {
  const s = String(text || '');
  const start = s.indexOf('{');
  if (start === -1) return null;
  let i = start;

  const ws = () => {
    while (i < s.length && /\s/.test(s[i])) i++;
  };

  function str() {
    // assumes s[i] === '"'
    i++;
    let out = '';
    while (i < s.length) {
      const c = s[i];
      if (c === '"') {
        i++;
        return { v: out, done: true };
      }
      if (c === '\\') {
        if (i + 1 >= s.length) break;
        const n = s[i + 1];
        const map = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', '"': '"', '\\': '\\', '/': '/' };
        if (n === 'u') {
          const hex = s.slice(i + 2, i + 6);
          if (hex.length < 4) {
            i = s.length;
            break;
          }
          out += String.fromCharCode(parseInt(hex, 16));
          i += 6;
          continue;
        }
        out += map[n] ?? n;
        i += 2;
        continue;
      }
      out += c;
      i++;
    }
    return { v: out, done: false };
  }

  function value() {
    ws();
    if (i >= s.length) return { v: undefined, done: false };
    const c = s[i];
    if (c === '{') return obj();
    if (c === '[') return arr();
    if (c === '"') return str();
    const m = s.slice(i).match(/^(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)/);
    if (m) {
      const end = i + m[0].length;
      const complete = end < s.length; // a number at the very end might still be growing
      i = end;
      return { v: JSON.parse(m[0]), done: complete };
    }
    i = s.length;
    return { v: undefined, done: false };
  }

  function arr() {
    i++;
    const out = [];
    for (;;) {
      ws();
      if (i >= s.length) return { v: out, done: false };
      if (s[i] === ']') {
        i++;
        return { v: out, done: true };
      }
      if (s[i] === ',') {
        i++;
        continue;
      }
      const r = value();
      if (r.v !== undefined) out.push(r.v);
      if (!r.done) return { v: out, done: false };
    }
  }

  function obj() {
    i++;
    const out = {};
    for (;;) {
      ws();
      if (i >= s.length) return { v: out, done: false };
      if (s[i] === '}') {
        i++;
        return { v: out, done: true };
      }
      if (s[i] === ',') {
        i++;
        continue;
      }
      if (s[i] !== '"') {
        i = s.length;
        return { v: out, done: false };
      }
      const k = str();
      if (!k.done) return { v: out, done: false };
      ws();
      if (s[i] !== ':') return { v: out, done: false };
      i++;
      const r = value();
      if (r.v !== undefined) out[k.v] = r.v;
      if (!r.done) return { v: out, done: false };
    }
  }

  try {
    return value().v ?? null;
  } catch {
    return null;
  }
}
