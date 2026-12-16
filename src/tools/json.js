// json: look inside a big JSON file without reading all of it. With no query
// you get its shape (keys and types); with a query you get just that value.

import { readFileSync } from 'node:fs';
import { record } from '../util.js';

// "a.b[0].c", "items[*].name" or "a['weird key']"
export function parsePath(q) {
  const parts = [];
  const re = /([^.[\]]+)|\[(\d+|\*)\]|\['([^']+)'\]|\["([^"]+)"\]/g;
  let m;
  while ((m = re.exec(q))) {
    if (m[1] !== undefined) parts.push(m[1]);
    else if (m[2] !== undefined) parts.push(m[2] === '*' ? '*' : Number(m[2]));
    else parts.push(m[3] ?? m[4]);
  }
  return parts;
}

export function get(value, parts) {
  if (!parts.length) return value;
  const [head, ...rest] = parts;
  if (head === '*') {
    const list = Array.isArray(value) ? value : value && typeof value === 'object' ? Object.values(value) : [];
    return list.map((v) => get(v, rest));
  }
  if (value == null) return undefined;
  if (typeof head === 'number' && Array.isArray(value)) return get(value[head < 0 ? value.length + head : head], rest);
  return get(value[head], rest);
}

function typeName(v) {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'array';
  return typeof v;
}

// Merge the keys of many sample objects so one schema covers an array.
function mergeSamples(items) {
  const merged = {};
  const seen = {};
  for (const it of items) {
    for (const [k, v] of Object.entries(it)) {
      seen[k] = (seen[k] || 0) + 1;
      if (!(k in merged) || merged[k] === null) merged[k] = v;
    }
  }
  return { merged, seen };
}

export function shape(v, depth = 0, maxDepth = 4, pad = '') {
  const t = typeName(v);
  if (t === 'string') return v.length > 40 ? `string (${v.length} chars)` : JSON.stringify(v);
  if (t !== 'array' && t !== 'object') return t === 'number' || t === 'boolean' || t === 'null' ? `${t}` : t;
  if (t === 'array') {
    if (!v.length) return '[]';
    const sample = v.slice(0, 50);
    const types = [...new Set(sample.map(typeName))];
    if (types.length === 1 && types[0] === 'object') {
      const { merged, seen } = mergeSamples(sample);
      return `array[${v.length}] of ${objShape(merged, depth, maxDepth, pad, (k) => (seen[k] < sample.length ? '?' : ''))}`;
    }
    if (types.length === 1) return `array[${v.length}] of ${depth >= maxDepth ? types[0] : shape(v[0], depth + 1, maxDepth, pad)}`;
    return `array[${v.length}] of ${types.join(' | ')}`;
  }
  return objShape(v, depth, maxDepth, pad, () => '');
}

function objShape(obj, depth, maxDepth, pad, optional) {
  const keys = Object.keys(obj);
  if (!keys.length) return '{}';
  if (depth >= maxDepth) return `{ ${keys.length} keys }`;
  const inner = pad + '  ';
  const show = keys.slice(0, 25);
  const lines = show.map((k) => `${inner}${k}${optional(k)}: ${shape(obj[k], depth + 1, maxDepth, inner)}`);
  if (keys.length > show.length) lines.push(`${inner}… ${keys.length - show.length} more keys`);
  return `{\n${lines.join('\n')}\n${pad}}`;
}

export function json({ path, query, limit = 3000 }) {
  const text = readFileSync(path, 'utf8');
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    // JSON Lines: one object per line
    try {
      data = text.split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
    } catch (e) {
      return `Not valid JSON or JSONL: ${e.message}`;
    }
  }
  const value = query ? get(data, parsePath(query)) : data;
  let out;
  if (value === undefined) out = `Nothing at ${query}. Top level is:\n${shape(data, 0, 1)}`;
  else {
    const pretty = JSON.stringify(value, null, 2);
    out = pretty.length <= Number(limit) ? pretty : `${query || path} is ${pretty.length} chars, so here is its shape. Query a narrower path for values.\n${shape(value)}`;
  }
  record('json', text, out);
  return out;
}
