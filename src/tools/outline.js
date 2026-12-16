// outline: the skeleton of a source file (classes, functions, headings) with
// line numbers, so an agent can read just the part it needs.

import { readFileSync } from 'node:fs';
import { extname, basename } from 'node:path';
import { record } from '../util.js';

const KEYWORDS = new Set(['if', 'for', 'while', 'switch', 'catch', 'return', 'function', 'else', 'do', 'try', 'with', 'new', 'sizeof', 'typeof', 'await', 'match', 'elif', 'when']);

// Each language is a list of [regex, kind]. Group 1 of the regex is the name.
const JS = [
  [/^\s*describe\s*\(\s*['"`](.+?)['"`]/, 'test'],
  [/^\s*(?:it|test)\s*\(\s*['"`](.+?)['"`]/, 'test'],
  [/^\s*(?:export\s+)?(?:default\s+)?(?:declare\s+)?(?:async\s+)?function\s*\*?\s*([\w$]+)/, 'fn'],
  [/^\s*(?:export\s+)?(?:default\s+)?(?:declare\s+)?(?:abstract\s+)?class\s+([\w$]+)/, 'class'],
  [/^\s*(?:export\s+)?(?:declare\s+)?(?:interface|enum|namespace|module)\s+([\w$]+)/, 'type'],
  [/^\s*(?:export\s+)?(?:declare\s+)?type\s+([\w$]+)\s*(?:<[^>]*>)?\s*=/, 'type'],
  [/^\s*(?:export\s+)?(?:const|let|var)\s+([\w$]+)\s*(?::[^=]+)?=\s*(?:async\s+)?(?:function\b|\([^)]*\)\s*(?::\s*[^=]+)?=>|[\w$]+\s*=>)/, 'arrow'],
  [/^\s+(?:(?:public|private|protected|static|async|readonly|override|abstract|get|set)\s+)*\*?#?([\w$]+)\s*(?:<[^>]*>)?\s*\([^)]*\)?\s*(?::\s*[^{]+)?\{\s*$/, 'method'],
];

const LANGS = {
  js: JS, jsx: JS, ts: JS, tsx: JS, mjs: JS, cjs: JS, mts: JS, cts: JS, vue: JS, svelte: JS,
  py: [
    [/^\s*(?:async\s+)?def\s+(\w+)/, 'fn'],
    [/^\s*class\s+(\w+)/, 'class'],
  ],
  go: [
    [/^func\s+(?:\([^)]*\)\s*)?(\w+)/, 'fn'],
    [/^type\s+(\w+)/, 'type'],
  ],
  rs: [
    [/^\s*(?:pub(?:\([^)]*\))?\s+)?(?:const\s+)?(?:async\s+)?(?:unsafe\s+)?(?:extern\s+"\w+"\s+)?fn\s+(\w+)/, 'fn'],
    [/^\s*(?:pub(?:\([^)]*\))?\s+)?(?:struct|enum|trait|union|type|mod)\s+(\w+)/, 'type'],
    [/^\s*impl(?:<[^>]*>)?\s+(.+?)\s*\{?\s*$/, 'impl'],
  ],
  java: [
    [/^\s*(?:(?:public|private|protected|static|final|abstract|sealed|non-sealed)\s+)*(?:class|interface|enum|record|@interface)\s+(\w+)/, 'class'],
    [/^\s+(?:(?:public|private|protected|static|final|abstract|synchronized|native|default)\s+)*(?:<[^>]+>\s+)?[\w<>\[\],.?\s]+\s+(\w+)\s*\([^;]*$/, 'method'],
  ],
  kt: [
    [/^\s*(?:(?:public|private|protected|internal|open|abstract|sealed|data|enum|inner|annotation)\s+)*(?:class|interface|object)\s+(\w+)/, 'class'],
    [/^\s*(?:(?:public|private|protected|internal|open|override|suspend|inline|operator|infix|abstract)\s+)*fun\s+(?:<[^>]+>\s+)?(?:[\w.]+\.)?(\w+)/, 'fn'],
  ],
  cs: [
    [/^\s*(?:(?:public|private|protected|internal|static|sealed|abstract|partial|readonly)\s+)*(?:class|interface|struct|enum|record)\s+(\w+)/, 'class'],
    [/^\s+(?:(?:public|private|protected|internal|static|virtual|override|async|abstract|sealed|extern|unsafe|new)\s+)+[\w<>\[\],.?\s]+\s+(\w+)\s*\([^;]*$/, 'method'],
  ],
  swift: [
    [/^\s*(?:(?:public|private|fileprivate|internal|open|final)\s+)*(?:class|struct|enum|protocol|extension|actor)\s+(\w+)/, 'class'],
    [/^\s*(?:(?:public|private|fileprivate|internal|open|static|class|override|mutating|final|@\w+)\s+)*func\s+(\w+)/, 'fn'],
  ],
  rb: [
    [/^\s*(?:class|module)\s+([\w:]+)/, 'class'],
    [/^\s*def\s+(?:self\.)?([\w?!=]+)/, 'fn'],
  ],
  php: [
    [/^\s*(?:(?:abstract|final)\s+)?(?:class|interface|trait|enum)\s+(\w+)/, 'class'],
    [/^\s*(?:(?:public|private|protected|static|abstract|final)\s+)*function\s+(\w+)/, 'fn'],
  ],
  c: [
    [/^(?:typedef\s+)?(?:struct|union|enum|class)\s+(\w+)\s*[:{]?[^;]*$/, 'type'],
    [/^(?!\s)(?!#)[\w\s\*&:<>,~]*?\b([\w:~]+)\s*\([^;]*\)\s*(?:const\s*)?(?:noexcept\s*)?\{?\s*$/, 'fn'],
  ],
  sh: [[/^\s*(?:function\s+)?([\w-]+)\s*\(\)\s*\{?/, 'fn']],
  lua: [[/^\s*(?:local\s+)?function\s+([\w.:]+)/, 'fn']],
  ex: [
    [/^\s*defmodule\s+([\w.]+)/, 'class'],
    [/^\s*defp?\s+(\w+[?!]?)/, 'fn'],
  ],
  scala: [
    [/^\s*(?:(?:case|abstract|sealed|final|implicit)\s+)*(?:class|object|trait)\s+(\w+)/, 'class'],
    [/^\s*(?:(?:override|private|protected|implicit|final)\s+)*def\s+(\w+)/, 'fn'],
  ],
  md: [[/^(#{1,6})\s+(.*)/, 'heading']],
};
for (const [alias, lang] of Object.entries({
  h: 'c', cpp: 'c', cc: 'c', cxx: 'c', hpp: 'c', hh: 'c', m: 'c', mm: 'c',
  bash: 'sh', zsh: 'sh', kts: 'kt', exs: 'ex', markdown: 'md', mdx: 'md', pyi: 'py', rake: 'rb',
})) LANGS[alias] = LANGS[lang];

export function langOf(path) {
  const ext = extname(path).slice(1).toLowerCase();
  if (LANGS[ext]) return ext;
  if (['Makefile', 'Dockerfile'].includes(basename(path))) return null;
  return null;
}

// Returns [{line, name, kind, indent, text}] for one file's text.
export function symbols(text, lang) {
  const rules = LANGS[lang];
  if (!rules) return [];
  const lines = text.split('\n');
  const out = [];
  let inBlockComment = false;
  let fence = false;
  const stack = []; // enclosing symbols, used to drop locals and stray calls
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (lang === 'md' || LANGS[lang] === LANGS.md) {
      if (/^\s*(```|~~~)/.test(line)) fence = !fence;
      if (fence) continue;
      const m = line.match(/^(#{1,6})\s+(.*)/);
      if (m) out.push({ line: i + 1, name: m[2].trim(), kind: 'heading', indent: m[1].length - 1, text: line.trim() });
      continue;
    }
    // skip comment-only lines so commented-out code doesn't show up
    const t = line.trim();
    if (inBlockComment) {
      if (t.includes('*/')) inBlockComment = false;
      continue;
    }
    if (t.startsWith('/*') && !t.includes('*/')) {
      inBlockComment = true;
      continue;
    }
    if (!t || t.startsWith('//') || t.startsWith('*') || (t.startsWith('#') && lang !== 'c')) continue;
    for (const [re, kind] of rules) {
      const m = line.match(re);
      if (!m || KEYWORDS.has(m[1])) continue;
      const indent = line.match(/^\s*/)[0].replace(/\t/g, '    ').length;
      while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop();
      const parent = stack[stack.length - 1]?.kind;
      // "methods" only exist inside classes; anywhere else that line is a call
      if (kind === 'method' && !['class', 'type', 'impl'].includes(parent)) break;
      // a const arrow inside a function is a local helper, not part of the API
      if (kind === 'arrow' && ['fn', 'method', 'arrow'].includes(parent)) break;
      const sym = { line: i + 1, name: m[1], kind: kind === 'arrow' ? 'fn' : kind, indent, text: t };
      out.push(sym);
      stack.push({ indent, kind });
      break;
    }
  }
  return out;
}

// Normalise indents into nesting levels (0, 1, 2 ...) for display.
function levels(syms) {
  const stack = [];
  return syms.map((s) => {
    if (s.kind === 'heading') return s.indent;
    while (stack.length && stack[stack.length - 1] >= s.indent) stack.pop();
    stack.push(s.indent);
    return stack.length - 1;
  });
}

export function renderOutline(syms, width = 110) {
  const lv = levels(syms);
  return syms
    .map((s, i) => {
      let sig = s.text.replace(/\s*\{\s*$/, '').replace(/\s*:\s*$/, s.kind === 'fn' || s.kind === 'class' ? '' : ':');
      if (s.kind === 'heading') sig = s.text;
      if (sig.length > width) sig = sig.slice(0, width - 1) + '…';
      return `${String(s.line).padStart(5)}  ${'  '.repeat(lv[i])}${sig}`;
    })
    .join('\n');
}

export function outline({ path }) {
  const text = readFileSync(path, 'utf8');
  const lineCount = text.split('\n').length;
  const lang = langOf(path);
  if (!lang) {
    const msg = `${path}: ${lineCount} lines, no outline for this file type. Use read with start/end.`;
    record('outline', msg, msg);
    return msg;
  }
  const syms = symbols(text, lang);
  const body = syms.length ? renderOutline(syms) : '(no symbols found)';
  const out = `${path} · ${lineCount} lines · ${syms.length} symbols\n${body}`;
  record('outline', text, out);
  return out;
}
