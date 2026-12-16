// run: execute a shell command and return only the lines that matter.
// Test runners, builds and installs print thousands of lines; the agent
// usually needs the exit code, the summary and the first real error.

import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { condense } from '../condense.js';
import { record } from '../util.js';

export function run({ command, cwd = '.', timeout = 300, maxLines = 60, full = false }) {
  return new Promise((done) => {
    const started = Date.now();
    const chunks = [];
    let size = 0;
    const CAP = 64 << 20; // stop buffering past 64 MB, keep the count going

    const child = spawn(command, {
      cwd: resolve(cwd),
      shell: true,
      env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0', CLICOLOR: '0', TERM: 'dumb', PAGER: 'cat', GIT_PAGER: 'cat' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const take = (buf) => {
      size += buf.length;
      if (size < CAP) chunks.push(buf);
    };
    child.stdout.on('data', take);
    child.stderr.on('data', take);

    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGTERM');
      setTimeout(() => child.kill('SIGKILL'), 2000).unref();
    }, Number(timeout) * 1000);

    const finish = (code, err) => {
      clearTimeout(timer);
      const raw = Buffer.concat(chunks).toString('utf8');
      const secs = ((Date.now() - started) / 1000).toFixed(1);
      const status = err ? `failed to start: ${err.message}` : timedOut ? `timed out after ${timeout}s` : `exit ${code}`;
      let body;
      let note;
      if (full) {
        body = raw.trimEnd();
        note = '';
      } else {
        const c = condense(raw, Number(maxLines));
        body = c.text;
        note = c.shown < c.total ? ` · ${c.total} lines, showing ${c.shown}` : '';
      }
      const out = `${status} · ${secs}s${note}${body ? '\n' + body : ' · no output'}`;
      record('run', raw, out);
      done(out);
    };

    child.on('error', (err) => finish(null, err));
    child.on('close', (code, signal) => finish(code ?? signal));
  });
}
