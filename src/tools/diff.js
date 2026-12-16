// diff: what changed in git, without lockfile churn, with one line of
// context instead of three, and a cap per file.

import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { record } from '../util.js';

const SKIP = [
  ':(exclude,glob)**/package-lock.json', ':(exclude,glob)**/yarn.lock', ':(exclude,glob)**/pnpm-lock.yaml',
  ':(exclude,glob)**/Cargo.lock', ':(exclude,glob)**/poetry.lock', ':(exclude,glob)**/uv.lock', ':(exclude,glob)**/Gemfile.lock',
  ':(exclude,glob)**/composer.lock', ':(exclude,glob)**/go.sum', ':(exclude,glob)**/*.min.js', ':(exclude,glob)**/*.map',
];

function git(args, cwd) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 256 << 20, stdio: ['ignore', 'pipe', 'pipe'] });
}

export function diff({ base, staged = false, path = '.', cwd = '.', perFile = 60, context = 1 }) {
  const dir = resolve(cwd);
  const range = [];
  if (staged) range.push('--cached');
  if (base) range.push(base);

  let stat, body, rawBody;
  try {
    stat = git(['diff', ...range, '--stat=100', '--', path], dir).trimEnd();
    body = git(['diff', ...range, `-U${context}`, '--no-color', '--no-ext-diff', '--', path, ...SKIP], dir);
    rawBody = git(['diff', ...range, '--no-color', '--', path], dir);
  } catch (e) {
    return `git diff failed: ${(e.stderr || e.message).toString().trim()}`;
  }
  const untracked = staged || base ? [] : git(['ls-files', '-o', '--exclude-standard', '--', path], dir).split('\n').filter(Boolean);

  if (!stat && !untracked.length) {
    const msg = 'No changes.';
    record('diff', 0, msg);
    return msg;
  }

  // Split per file, drop the index/mode noise, cap each file's hunks.
  const files = body.split(/^diff --git /m).filter(Boolean);
  const parts = files.map((chunk) => {
    const lines = chunk.split('\n');
    const name = (lines[0].match(/ b\/(.+)$/) || [, lines[0]])[1];
    const kept = lines.filter((l) => !/^(index |--- |\+\+\+ |old mode|new mode|similarity index)/.test(l)).slice(1);
    if (kept.some((l) => l.startsWith('Binary files'))) return `## ${name} (binary)`;
    const shown = kept.slice(0, perFile);
    const more = kept.length - shown.length;
    return `## ${name}\n${shown.join('\n').trimEnd()}${more > 0 ? `\n… ${more} more lines in this file` : ''}`;
  });

  let out = stat ? `${stat}\n\n${parts.join('\n')}` : '';
  if (untracked.length) out += `${out ? '\n\n' : ''}untracked: ${untracked.slice(0, 30).join(', ')}${untracked.length > 30 ? ` … +${untracked.length - 30}` : ''}`;
  record('diff', rawBody, out);
  return out;
}
