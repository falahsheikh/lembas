// Squeezes noisy terminal output (tests, builds, installs, logs) down to the
// lines a person would actually look at: the start, the end, and every error.

const ANSI = /\x1b\[[0-9;?]*[ -\/]*[@-~]|\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g;

// Lines that usually explain why something broke. Checked first.
const ERROR_LINE = /\b(error|errors|failed|failure|fail|fails|exception|traceback|panic|panicked|fatal|assert\w*|expected|received|undefined reference|not found|no such file|cannot|can't|unable|denied|refused|segmentation fault|syntaxerror|typeerror|referenceerror|valueerror|keyerror|importerror|modulenotfounderror)\b|✗|✘|✖|FAIL|ERR!|^E\s|^\s*at\s.+:\d+:\d+\)?$|^\s*File ".+", line \d+/i;
// Passing tests and finished steps: fine to count, rarely worth reading.
const PASS_LINE = /^\s*(✓|✔|√|ok \d|PASS\b|PASSED\b|\[\s*(OK|PASSED)\s*\]|test .+ \.\.\. ok$)|\bPASSED\b/;
// A passing test named "reports an error" is still a pass.
const isError = (l) => ERROR_LINE.test(l) && !PASS_LINE.test(l);
// Worth showing if there is room left.
const WARN_LINE = /\b(warn|warning|deprecated|skipped|todo)\b|⚠/i;

// Strip colours and resolve carriage-return progress bars to their final state.
export function cleanLines(text) {
  return text
    .replace(ANSI, '')
    .split('\n')
    .map((line) => {
      const cr = line.lastIndexOf('\r', line.length - 2);
      return (cr >= 0 ? line.slice(cr + 1) : line).replace(/\r$/, '').trimEnd();
    });
}

// Collapse runs: blank lines, exact repeats and "same line, different numbers"
// (download progress, "test 14 passed", "compiling 3/200" ...).
export function squeeze(lines) {
  const out = [];
  const shape = (l) => l.replace(/\d+(\.\d+)?/g, '#').replace(/\s+/g, ' ').trim();
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line === '') {
      if (out.length && out[out.length - 1] !== '') out.push('');
      i++;
      continue;
    }
    let j = i + 1;
    while (j < lines.length && lines[j] === line) j++;
    if (j - i > 1) {
      out.push(`${line}  (×${j - i})`);
      i = j;
      continue;
    }
    // Error lines are never folded away, even when they look alike.
    if (!isError(line)) {
      const s = shape(line);
      j = i + 1;
      while (j < lines.length && lines[j] !== '' && shape(lines[j]) === s) j++;
      if (j - i >= 3) {
        out.push(line, `  … ${j - i - 2} similar lines …`, lines[j - 1]);
        i = j;
        continue;
      }
    }
    out.push(line);
    i++;
  }
  while (out.length && out[out.length - 1] === '') out.pop();
  while (out.length && out[0] === '') out.shift();
  return out;
}

// Pick at most maxLines lines: a little head, a bigger tail (that's where
// summaries live) and error lines with a bit of context in between.
export function condense(text, maxLines = 60) {
  let lines = squeeze(cleanLines(text));
  const total = lines.length;
  if (total <= maxLines) return { text: lines.join('\n'), total, shown: total };
  lines = foldPasses(lines);
  if (lines.length <= maxLines) return { text: lines.join('\n'), total, shown: lines.length };

  const keep = new Set();
  const head = Math.min(6, Math.floor(maxLines * 0.1));
  const tail = Math.floor(maxLines * 0.35);
  for (let i = 0; i < head; i++) keep.add(i);
  for (let i = lines.length - tail; i < lines.length; i++) keep.add(i);

  const addAround = (matches, before, after) => {
    for (let i = 0; i < lines.length && keep.size < maxLines; i++) {
      if (!matches(lines[i])) continue;
      for (let k = i - before; k <= i + after && keep.size < maxLines; k++) {
        if (k >= 0 && k < lines.length) keep.add(k);
      }
    }
  };
  addAround(isError, 1, 3);
  addAround((l) => WARN_LINE.test(l) && !PASS_LINE.test(l), 0, 0);

  const picked = [...keep].sort((a, b) => a - b);
  const out = [];
  let prev = -1;
  for (const i of picked) {
    if (i > prev + 1) out.push(`  … ${i - prev - 1} lines …`);
    out.push(lines[i]);
    prev = i;
  }
  return { text: out.join('\n'), total, shown: picked.length };
}

// Replace each run of passing-test lines with one count line.
function foldPasses(lines) {
  const out = [];
  let run = 0;
  const flush = () => {
    if (run) out.push(`  ✓ ${run} passing`);
    run = 0;
  };
  for (const l of lines) {
    if (PASS_LINE.test(l)) run++;
    else {
      flush();
      out.push(l);
    }
  }
  flush();
  return out;
}

// Cut one long line around a column so the interesting part stays visible.
export function clip(line, width = 160, focus = 0) {
  const t = line.replace(/\t/g, '  ');
  if (t.length <= width) return t;
  const start = Math.max(0, Math.min(focus - Math.floor(width / 3), t.length - width));
  return (start > 0 ? '…' : '') + t.slice(start, start + width) + (start + width < t.length ? '…' : '');
}
