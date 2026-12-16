// search: grep for a pattern across a project, grouped by file and capped,
// so one common word doesn't flood the context with 4,000 matches.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { listFiles, isBinary, isGenerated, fileSize, globToRegex, record } from '../util.js';
import { clip } from '../condense.js';

export function search({ pattern, path = '.', glob, ignoreCase = false, literal = false, filesOnly = false, max = 40, perFile = 5 }) {
  const source = literal ? pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : pattern;
  let re;
  try {
    re = new RegExp(source, ignoreCase ? 'i' : '');
  } catch (e) {
    return `Bad regex: ${e.message}. Pass literal: true to search plain text.`;
  }
  const globRe = glob ? globToRegex(glob) : null;

  const files = listFiles(path).filter((f) => !isGenerated(f) && (!globRe || globRe.test(f)));
  const hits = []; // [file, [[lineNo, text, col]...], totalInFile]
  let rawChars = 0;
  let total = 0;

  for (const f of files) {
    const full = join(path, f);
    if (fileSize(full) > 2_000_000 || isBinary(full)) continue;
    let text;
    try {
      text = readFileSync(full, 'utf8');
    } catch {
      continue;
    }
    if (!re.test(text)) continue; // quick reject before splitting lines
    const lines = text.split('\n');
    const found = [];
    let count = 0;
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(re);
      if (!m) continue;
      count++;
      rawChars += f.length + lines[i].length + 8; // what `grep -rn` would have printed
      if (found.length < perFile) found.push([i + 1, lines[i], m.index]);
    }
    if (count) {
      hits.push([f, found, count]);
      total += count;
    }
  }

  if (!hits.length) {
    const out = `No matches for /${source}/ in ${files.length} files.`;
    record('search', 0, out);
    return out;
  }

  // Files with the most matches are usually the most relevant; show them first.
  hits.sort((a, b) => b[2] - a[2]);
  const out = [];
  let shown = 0;
  let filesShown = 0;
  for (const [f, found, count] of hits) {
    if (filesOnly) {
      out.push(`${f} (${count})`);
      filesShown++;
      if (filesShown >= max * 2) break;
      continue;
    }
    if (shown >= max) break;
    out.push(`${f}${count > 1 ? ` (${count})` : ''}`);
    for (const [n, line, col] of found) {
      if (shown >= max) break;
      out.push(`  ${n}: ${clip(line.trim(), 150, col - (line.length - line.trimStart().length))}`);
      shown++;
    }
    if (count > found.length) out.push(`  … ${count - found.length} more in this file`);
    filesShown++;
  }
  const restFiles = hits.length - filesShown;
  const header = `${total} matches in ${hits.length} files`;
  const footer = restFiles > 0 ? `\n… ${restFiles} more files: ${hits.slice(filesShown, filesShown + 12).map((h) => h[0]).join(', ')}${restFiles > 12 ? ', …' : ''}` : '';
  const result = `${header}\n${out.join('\n')}${footer}`;
  record('search', Math.ceil(rawChars / 4), result);
  return result;
}
