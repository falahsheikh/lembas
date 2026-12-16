// read: a line range or one named symbol from a file. Big files without a
// range get the outline instead of 3,000 lines nobody asked for.

import { readFileSync } from 'node:fs';
import { langOf, symbols, renderOutline } from './outline.js';
import { record } from '../util.js';

const BIG_FILE = 400; // lines; past this we answer with the outline first

const INDENT_LANGS = new Set(['py', 'pyi', 'rb', 'rake', 'ex', 'exs']);

// Find where a symbol's body ends, starting at its 0-based line index.
export function symbolEnd(lines, start, lang) {
  const indentOf = (l) => l.match(/^\s*/)[0].replace(/\t/g, '    ').length;

  if (lang === 'md' || lang === 'markdown' || lang === 'mdx') {
    const level = lines[start].match(/^(#+)/)[1].length;
    for (let i = start + 1; i < lines.length; i++) {
      const m = lines[i].match(/^(#{1,6})\s/);
      if (m && m[1].length <= level) return i - 1;
    }
    return lines.length - 1;
  }

  if (INDENT_LANGS.has(lang)) {
    const base = indentOf(lines[start]);
    let last = start;
    // a multi-line signature can run until the line ending with ':'
    let i = start + 1;
    for (; i < lines.length; i++) {
      const l = lines[i];
      if (l.trim() === '') continue;
      if (indentOf(l) <= base) {
        if (/^\s*(end|\)|\]|\}|"""|''')/.test(l) && indentOf(l) === base) last = i;
        break;
      }
      last = i;
    }
    return last;
  }

  // Brace languages: count { and } with strings and comments removed.
  let depth = 0;
  let opened = false;
  let inBlock = false;
  for (let i = start; i < lines.length; i++) {
    let l = lines[i];
    if (inBlock) {
      const end = l.indexOf('*/');
      if (end < 0) continue;
      l = l.slice(end + 2);
      inBlock = false;
    }
    l = l
      .replace(/\/\*.*?\*\//g, '')
      .replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`/g, '""')
      .replace(/\/\/.*$/, '');
    if (l.includes('/*')) {
      l = l.slice(0, l.indexOf('/*'));
      inBlock = true;
    }
    for (const c of l) {
      if (c === '{') {
        depth++;
        opened = true;
      } else if (c === '}') depth--;
    }
    if (opened && depth <= 0) return i;
    // one-liners like `const f = x => x + 1;` never open a brace
    if (!opened && i - start >= 0 && /;\s*$/.test(l) && depth === 0) return i;
    if (!opened && i - start > 8) return start;
  }
  return lines.length - 1;
}

function numbered(lines, from) {
  const w = String(from + lines.length).length;
  return lines.map((l, i) => `${String(from + i).padStart(w)}  ${l}`).join('\n');
}

export function read({ path, start, end, symbol }) {
  const text = readFileSync(path, 'utf8');
  const lines = text.split('\n');
  const lang = langOf(path);

  if (symbol) {
    const syms = symbols(text, lang);
    // allow "Class.method" as well as "method"
    const parts = symbol.split('.');
    const name = parts.pop();
    let matches = syms.filter((s) => s.name === name);
    if (parts.length && matches.length > 1) {
      const parent = syms.find((s) => s.name === parts[parts.length - 1]);
      if (parent) matches = matches.filter((s) => s.line > parent.line);
    }
    if (!matches.length) {
      const near = syms.filter((s) => s.name.toLowerCase().includes(name.toLowerCase())).slice(0, 8);
      const msg = `No symbol "${symbol}" in ${path}.` + (near.length ? `\nClose matches:\n${renderOutline(near)}` : '');
      record('read', 0, msg);
      return msg;
    }
    const out = matches
      .slice(0, 3)
      .map((s) => {
        let from = s.line - 1;
        while (from > 0 && /^\s*@/.test(lines[from - 1])) from--; // keep decorators
        const to = symbolEnd(lines, s.line - 1, lang);
        return `${path}:${from + 1}-${to + 1}\n${numbered(lines.slice(from, to + 1), from + 1)}`;
      })
      .join('\n\n');
    record('read', text, out);
    return out;
  }

  if (start == null && end == null && lines.length > BIG_FILE) {
    const syms = lang ? symbols(text, lang) : [];
    const out =
      `${path} has ${lines.length} lines, so here is its outline instead. ` +
      `Call read again with start/end or symbol.\n` +
      (syms.length ? renderOutline(syms) : `(no outline for this file type) first lines:\n${numbered(lines.slice(0, 40), 1)}`);
    record('read', text, out);
    return out;
  }

  const s = Math.max(1, Number(start) || 1);
  const e = Math.min(lines.length, Number(end) || lines.length);
  const out = numbered(lines.slice(s - 1, e), s) + (e < lines.length ? `\n… ${lines.length - e} more lines` : '');
  // Reading a range is the honest baseline: the naive alternative reads the whole file.
  record('read', text, out);
  return out;
}
