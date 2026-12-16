// Small helpers shared by every tool: token estimates, file listing,
// noise filters and the savings counter.

import { execFileSync } from 'node:child_process';
import { readdirSync, statSync, existsSync, readFileSync, writeFileSync, mkdirSync, openSync, readSync, closeSync } from 'node:fs';
import { join, relative, resolve, dirname } from 'node:path';
import { homedir } from 'node:os';

// Rough rule of thumb used by most tokenizers on code and English: ~4 chars per token.
export function tokens(text) {
  return Math.ceil((text || '').length / 4);
}

// Folders nobody wants an agent to read.
const NOISE_DIRS = new Set([
  'node_modules', '.git', 'dist', 'build', 'out', '.next', '.nuxt', 'coverage',
  '__pycache__', '.venv', 'venv', 'env', '.tox', '.mypy_cache', '.pytest_cache',
  '.ruff_cache', 'target', 'vendor', '.gradle', '.idea', '.vscode', '.cache',
  '.turbo', '.parcel-cache', 'bower_components', 'Pods', 'DerivedData',
]);

const LOCKFILES = new Set([
  'package-lock.json', 'yarn.lock', 'pnpm-lock.yaml', 'bun.lockb', 'Cargo.lock',
  'poetry.lock', 'uv.lock', 'Pipfile.lock', 'Gemfile.lock', 'composer.lock',
  'go.sum', 'flake.lock', 'packages.lock.json',
]);

export function isNoiseDir(name) {
  return NOISE_DIRS.has(name);
}

export function isLockfile(path) {
  return LOCKFILES.has(path.split('/').pop());
}

// Minified bundles and source maps are huge single lines; never worth reading.
export function isGenerated(path) {
  return /\.(min\.(js|css)|map|lock)$/.test(path) || isLockfile(path);
}

// Every file under root, as paths relative to root.
// Inside a git repo we ask git, which respects .gitignore for free.
export function listFiles(root = '.', limit = 50000) {
  const abs = resolve(root);
  let files = null;
  try {
    const out = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '--', '.'], {
      cwd: abs, encoding: 'utf8', maxBuffer: 256 << 20, stdio: ['ignore', 'pipe', 'ignore'],
    });
    files = out.split('\n').filter(Boolean)
      // ls-files still lists tracked files that were deleted from disk
      .filter((f) => !f.split('/').some(isNoiseDir) && existsSync(join(abs, f)));
  } catch {
    files = null; // not a git repo, or git missing
  }
  if (!files) files = walk(abs, abs, [], limit);
  return files.slice(0, limit);
}

function walk(dir, root, acc, limit) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return acc;
  }
  for (const e of entries) {
    if (acc.length >= limit) break;
    if (e.isDirectory()) {
      if (!isNoiseDir(e.name)) walk(join(dir, e.name), root, acc, limit);
    } else if (e.isFile()) {
      acc.push(relative(root, join(dir, e.name)));
    }
  }
  return acc;
}

// A file is treated as binary if its first 8 KB contain a NUL byte.
export function isBinary(path) {
  try {
    const fd = openSync(path, 'r');
    const buf = Buffer.alloc(8192);
    const n = readSync(fd, buf, 0, buf.length, 0);
    closeSync(fd);
    return buf.subarray(0, n).includes(0);
  } catch {
    return true;
  }
}

export function fileSize(path) {
  try {
    return statSync(path).size;
  } catch {
    return 0;
  }
}

// Turn a shell-style glob into a RegExp. Supports *, **, ? and {a,b}.
// A glob with no slash matches the file name anywhere ("*.ts").
export function globToRegex(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*') {
      if (glob[i + 1] === '*') {
        re += '.*';
        i++;
        if (glob[i + 1] === '/') i++;
      } else {
        re += '[^/]*';
      }
    } else if (c === '?') re += '[^/]';
    else if (c === '{') re += '(';
    else if (c === '}') re += ')';
    else if (c === ',') re += '|';
    else re += c.replace(/[.+^$()|[\]\\]/g, '\\$&');
  }
  return glob.includes('/') ? new RegExp(`^${re}$`) : new RegExp(`(^|/)${re}$`);
}

// ---- savings counter -------------------------------------------------------
// Each tool reports how big the "naive" answer would have been (raw) and how
// much it actually sent back. We keep a running total on disk so `lembas stats`
// works across sessions and agents.

const STATS_FILE = process.env.LEMBAS_STATS || join(homedir(), '.cache', 'lembas', 'stats.json');

export function loadStats() {
  try {
    return JSON.parse(readFileSync(STATS_FILE, 'utf8'));
  } catch {
    return { since: new Date().toISOString(), calls: 0, raw: 0, sent: 0, tools: {} };
  }
}

export function record(tool, rawText, sentText) {
  if (process.env.LEMBAS_NO_STATS) return;
  const raw = typeof rawText === 'number' ? rawText : tokens(rawText);
  const sent = tokens(sentText);
  try {
    const s = loadStats();
    s.calls++;
    s.raw += raw;
    s.sent += sent;
    const t = (s.tools[tool] ||= { calls: 0, raw: 0, sent: 0 });
    t.calls++;
    t.raw += raw;
    t.sent += sent;
    mkdirSync(dirname(STATS_FILE), { recursive: true });
    writeFileSync(STATS_FILE, JSON.stringify(s));
  } catch {
    // stats are a nice-to-have; never fail a tool call because of them
  }
}

export function resetStats() {
  try {
    writeFileSync(STATS_FILE, JSON.stringify({ since: new Date().toISOString(), calls: 0, raw: 0, sent: 0, tools: {} }));
  } catch {}
}
