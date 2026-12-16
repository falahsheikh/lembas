// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

process.env.LEMBAS_NO_STATS = '1';

const { condense, squeeze, cleanLines } = await import('../src/condense.js');
const { symbols, outline } = await import('../src/tools/outline.js');
const { read } = await import('../src/tools/read.js');
const { run } = await import('../src/tools/run.js');
const { search } = await import('../src/tools/search.js');
const { tree } = await import('../src/tools/tree.js');
const { diff } = await import('../src/tools/diff.js');
const { json, shape, parsePath, get } = await import('../src/tools/json.js');
const { globToRegex } = await import('../src/util.js');

const BIN = fileURLToPath(new URL('../bin/lembas.js', import.meta.url));

function scratch(files) {
  const dir = mkdtempSync(join(tmpdir(), 'lembas-'));
  for (const [name, body] of Object.entries(files)) {
    mkdirSync(join(dir, name, '..'), { recursive: true });
    writeFileSync(join(dir, name), body);
  }
  return dir;
}

test('cleanLines strips colour codes and resolves progress bars', () => {
  assert.deepEqual(cleanLines('\x1b[31mred\x1b[0m\n10%\r50%\r100%'), ['red', '100%']);
});

test('squeeze folds repeats and look-alike lines but never errors', () => {
  const out = squeeze(['a', 'a', 'a', 'step 1', 'step 2', 'step 3', 'step 4', 'Error 1', 'Error 2', 'Error 3']);
  assert.equal(out[0], 'a  (×3)');
  assert.equal(out[1], 'step 1');
  assert.match(out[2], /2 similar lines/);
  assert.equal(out[3], 'step 4');
  assert.deepEqual(out.slice(4), ['Error 1', 'Error 2', 'Error 3']);
});

test('condense keeps errors buried in the middle of long output', () => {
  const lines = [];
  for (let i = 0; i < 2000; i++) lines.push(`ok ${i} - test case ${i % 7 === 0 ? 'alpha' : 'beta'} ${'x'.repeat(i % 5)}`);
  lines[900] = 'AssertionError: expected 3 to equal 4';
  lines.push('Tests: 1 failed, 1999 passed');
  const { text, shown } = condense(lines.join('\n'), 40);
  assert.ok(shown <= 40);
  assert.match(text, /AssertionError/);
  assert.match(text, /1 failed/);
});

test('outline finds JS, Python and Markdown symbols', () => {
  const js = symbols(
    'export class A {\n  constructor(x) {\n    this.x = x;\n  }\n  async go(y) {\n    const h = () => 1;\n    doThing(y)\n  }\n}\nexport const f = async (a) => a;\nfunction g() {}\n',
    'js',
  );
  assert.deepEqual(js.map((s) => s.name), ['A', 'constructor', 'go', 'f', 'g']);
  const py = symbols('class A:\n    def m(self):\n        pass\n\nasync def top():\n    pass\n', 'py');
  assert.deepEqual(py.map((s) => s.name), ['A', 'm', 'top']);
  const md = symbols('# Title\n```\n# not a heading\n```\n## Part\n', 'md');
  assert.deepEqual(md.map((s) => s.name), ['Title', 'Part']);
});

test('read pulls one symbol by name, with decorators and nested braces', () => {
  const dir = scratch({
    'a.ts': 'function one() {\n  if (x) { y(); }\n  return "}";\n}\n\nfunction two() {\n  return 2;\n}\n',
    'b.py': 'class K:\n    @staticmethod\n    def m():\n        return 1\n\n    def n(self):\n        return 2\n',
  });
  const ts = read({ path: join(dir, 'a.ts'), symbol: 'one' });
  assert.match(ts, /:1-4\n/);
  assert.doesNotMatch(ts, /two/);
  const py = read({ path: join(dir, 'b.py'), symbol: 'K.m' });
  assert.match(py, /@staticmethod/);
  assert.match(py, /return 1/);
  assert.doesNotMatch(py, /def n/);
  assert.match(read({ path: join(dir, 'a.ts'), symbol: 'nope' }), /No symbol/);
});

test('read answers big files with an outline unless given a range', () => {
  const body = Array.from({ length: 600 }, (_, i) => (i % 50 === 0 ? `function f${i}() {` : i % 50 === 49 ? '}' : '  x++;')).join('\n');
  const dir = scratch({ 'big.js': body });
  assert.match(read({ path: join(dir, 'big.js') }), /600 lines, so here is its outline/);
  assert.match(read({ path: join(dir, 'big.js'), start: 10, end: 12 }), /^10 {2}/);
});

test('run reports the exit code and condenses output', async () => {
  const out = await run({ command: 'for i in $(seq 1 300); do echo "line $i"; done; echo "Error: broke" >&2; exit 4' });
  assert.match(out, /^exit 4/);
  assert.match(out, /Error: broke/);
  assert.ok(out.split('\n').length < 20);
});

test('search groups by file, skips lockfiles and respects globs', () => {
  const dir = scratch({
    'src/a.js': 'const needle = 1;\nneedle++;\n',
    'src/b.py': 'needle = 2\n',
    'package-lock.json': '{"needle": true}',
    'node_modules/x/index.js': 'needle',
  });
  const all = search({ pattern: 'needle', path: dir });
  assert.match(all, /^3 matches in 2 files/);
  assert.doesNotMatch(all, /lock|node_modules/);
  assert.match(search({ pattern: 'needle', path: dir, glob: '*.py' }), /^1 matches in 1 files/);
  assert.match(search({ pattern: '(', path: dir }), /Bad regex/);
  assert.match(search({ pattern: '(', path: dir, literal: true }), /No matches/);
});

test('globToRegex handles the common shapes', () => {
  assert.ok(globToRegex('*.ts').test('src/deep/a.ts'));
  assert.ok(globToRegex('src/**/*.py').test('src/x/y/z.py'));
  assert.ok(globToRegex('*.{js,ts}').test('a.js'));
  assert.ok(!globToRegex('src/*.py').test('src/x/y.py'));
});

test('tree collapses crowded folders', () => {
  const files = {};
  for (let i = 0; i < 40; i++) files[`img/p${i}.png`] = 'x';
  files['README.md'] = '#';
  const out = tree({ path: scratch(files), maxFiles: 5 });
  assert.match(out, /41 files/);
  assert.match(out, /… 36 more \(36 \.png\)/);
});

test('diff hides lockfiles and lists untracked files', () => {
  const dir = scratch({ 'a.txt': 'one\ntwo\nthree\n', 'package-lock.json': '{}' });
  const git = (...a) => execFileSync('git', a, { cwd: dir, stdio: 'ignore' });
  git('init', '-q');
  git('-c', 'user.name=t', '-c', 'user.email=t@t', 'add', '.');
  git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'init');
  writeFileSync(join(dir, 'a.txt'), 'one\nTWO\nthree\n');
  writeFileSync(join(dir, 'package-lock.json'), '{"big": "change"}');
  writeFileSync(join(dir, 'new.txt'), 'hi');
  const out = diff({ cwd: dir });
  assert.match(out, /## a\.txt\n/);
  assert.match(out, /\+TWO/);
  assert.doesNotMatch(out, /## package-lock/);
  assert.match(out, /untracked: new\.txt/);
});

test('json shows shape for big data and values for queries', () => {
  const data = { users: Array.from({ length: 500 }, (_, i) => ({ id: i, name: `u${i}`, tags: ['a'], ...(i % 2 ? { admin: true } : {}) })) };
  const dir = scratch({ 'd.json': JSON.stringify(data) });
  const out = json({ path: join(dir, 'd.json') });
  assert.match(out, /array\[500\] of/);
  assert.match(out, /admin\?: boolean/);
  assert.equal(json({ path: join(dir, 'd.json'), query: 'users[3].name' }), '"u3"');
  assert.deepEqual(get(data, parsePath('users[*].id')).length, 500);
  assert.equal(shape([1, 2, 3]), 'array[3] of number');
});

test('MCP server answers initialize, tools/list and tools/call', async () => {
  const child = spawn(process.execPath, [BIN, 'mcp'], { stdio: ['pipe', 'pipe', 'inherit'], env: process.env });
  const msgs = [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } },
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    { jsonrpc: '2.0', id: 2, method: 'tools/list' },
    { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'run', arguments: { command: 'echo hi' } } },
  ];
  child.stdin.end(msgs.map((m) => JSON.stringify(m)).join('\n') + '\n');
  let out = '';
  for await (const chunk of child.stdout) out += chunk;
  const replies = Object.fromEntries(out.trim().split('\n').map((l) => JSON.parse(l)).map((r) => [r.id, r]));
  assert.equal(replies[1].result.serverInfo.name, 'lembas');
  assert.ok(replies[2].result.tools.some((t) => t.name === 'outline'));
  assert.match(replies[3].result.content[0].text, /^exit 0 .*\nhi$/);
});
