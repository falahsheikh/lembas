// The list of tools, in one place. The MCP server and the CLI both read this.
// Descriptions are kept short on purpose: agents re-read them every turn,
// so every word here costs tokens forever.

import { outline } from './outline.js';
import { read } from './read.js';
import { run } from './run.js';
import { search } from './search.js';
import { tree } from './tree.js';
import { diff } from './diff.js';
import { json } from './json.js';
import { loadStats, resetStats } from '../util.js';

function stats({ reset = false } = {}) {
  if (reset) {
    resetStats();
    return 'Stats reset.';
  }
  const s = loadStats();
  if (!s.calls) return 'No calls recorded yet.';
  const pct = (raw, sent) => (raw ? Math.round((1 - sent / raw) * 100) : 0);
  const rows = Object.entries(s.tools)
    .sort((a, b) => b[1].raw - b[1].sent - (a[1].raw - a[1].sent))
    .map(([name, t]) => `  ${name.padEnd(8)} ${String(t.calls).padStart(5)} calls  ~${(t.raw - t.sent).toLocaleString()} tokens saved (${pct(t.raw, t.sent)}%)`);
  return (
    `Since ${s.since.slice(0, 10)}: ${s.calls} calls, ~${s.raw.toLocaleString()} tokens of raw output → ~${s.sent.toLocaleString()} sent.\n` +
    `Saved ~${(s.raw - s.sent).toLocaleString()} tokens (${pct(s.raw, s.sent)}%).\n${rows.join('\n')}`
  );
}

const str = (description) => ({ type: 'string', description });
const num = (description) => ({ type: 'number', description });
const bool = (description) => ({ type: 'boolean', description });

export const TOOLS = [
  {
    name: 'run',
    fn: run,
    description: 'Run a shell command (tests, builds, installs, linters). Returns exit code plus only the useful lines: head, tail and errors. Use instead of a raw shell for anything noisy.',
    schema: { command: str('Shell command'), cwd: str('Working directory'), timeout: num('Seconds, default 300'), maxLines: num('Max lines returned, default 60'), full: bool('Return everything, uncondensed') },
    required: ['command'],
  },
  {
    name: 'outline',
    fn: outline,
    description: 'List the classes, functions and headings in a file with line numbers. Use before reading a file, then read only what you need.',
    schema: { path: str('File path') },
    required: ['path'],
  },
  {
    name: 'read',
    fn: read,
    description: 'Read a line range or one symbol ("parse", "Parser.parse") from a file. Files over 400 lines with no range return their outline.',
    schema: { path: str('File path'), start: num('First line'), end: num('Last line'), symbol: str('Function/class/heading name') },
    required: ['path'],
  },
  {
    name: 'search',
    fn: search,
    description: 'Regex search across a project, grouped by file and capped. Skips .gitignored, vendored, generated and binary files.',
    schema: { pattern: str('Regex (JS syntax)'), path: str('Folder, default .'), glob: str('e.g. *.ts or src/**/*.py'), ignoreCase: bool('Case-insensitive'), literal: bool('Treat pattern as plain text'), filesOnly: bool('Only list files with counts'), max: num('Max matches shown, default 40') },
    required: ['pattern'],
  },
  {
    name: 'tree',
    fn: tree,
    description: 'Compact project map. Skips dependency/build folders and summarises crowded folders.',
    schema: { path: str('Folder, default .'), depth: num('Default 3'), maxFiles: num('Files listed per folder, default 15') },
    required: [],
  },
  {
    name: 'diff',
    fn: diff,
    description: 'Git changes: stat, then hunks with 1 line of context, lockfiles skipped, capped per file. Lists untracked files.',
    schema: { base: str('Compare against ref, e.g. main or HEAD~3'), staged: bool('Staged changes only'), path: str('Limit to path'), cwd: str('Repo folder'), perFile: num('Max lines per file, default 60') },
    required: [],
  },
  {
    name: 'json',
    fn: json,
    description: 'Inspect a JSON/JSONL file: its shape with no query, or one value by path like "items[0].name" or "items[*].id".',
    schema: { path: str('File path'), query: str('Path into the data') },
    required: ['path'],
  },
  {
    name: 'stats',
    fn: stats,
    description: 'Tokens saved by lembas so far.',
    schema: { reset: bool('Clear the counter') },
    required: [],
  },
];

export function mcpToolList() {
  return TOOLS.map((t) => ({
    name: t.name,
    description: t.description,
    inputSchema: { type: 'object', properties: t.schema, required: t.required },
  }));
}

export async function callTool(name, args = {}) {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) throw new Error(`Unknown tool: ${name}`);
  for (const key of tool.required) {
    if (args[key] === undefined || args[key] === '') throw new Error(`Missing required argument: ${key}`);
  }
  return await tool.fn(args);
}
