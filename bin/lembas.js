#!/usr/bin/env node
// Command line entry. `lembas mcp` starts the MCP server; every other
// subcommand runs one tool and prints its answer, so agents without MCP
// support can still call lembas through their shell.

import { serve } from '../src/mcp.js';
import { callTool, TOOLS } from '../src/tools/index.js';
import { VERSION } from '../src/version.js';

// Which bare words fill which argument, per tool.
const POSITIONAL = {
  run: ['command'],
  outline: ['path'],
  read: ['path', 'range'],
  search: ['pattern', 'path'],
  tree: ['path'],
  diff: ['base'],
  json: ['path', 'query'],
  stats: [],
};

const HELP = `lembas ${VERSION}: token-frugal tools for AI agents

  lembas mcp                         start the MCP server (stdio)
  lembas run "<command>"             run a command, print only what matters
  lembas outline <file>              classes/functions/headings with line numbers
  lembas read <file> [10-40]         a line range; --symbol <name> for one function
  lembas search <regex> [dir]        grouped, capped search (--glob, -i, --literal, --files)
  lembas tree [dir]                  compact project map (--depth N)
  lembas diff [base]                 compact git diff (--staged)
  lembas json <file> [query]         shape of a JSON file, or one value ("a.b[0]")
  lembas stats                       tokens saved so far (--reset)
`;

// Switches that never take a value, so `--full npm test` leaves "npm" alone.
const SWITCHES = new Set(['full', 'staged', 'ignoreCase', 'literal', 'filesOnly', 'reset']);

// For `run`, everything from the first bare word on is the command itself,
// so `lembas run npm test --watch=false` passes --watch=false to npm.
function parse(argv, stopAtFirstBare = false) {
  const args = {};
  const bare = [];
  const alias = { i: 'ignoreCase', files: 'filesOnly', n: 'maxLines' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (stopAtFirstBare && bare.length) {
      bare.push(a);
      continue;
    }
    if (a === '--') {
      bare.push(...argv.slice(i + 1));
      break;
    }
    if (a.startsWith('-') && a.length > 1 && !/^-\d/.test(a)) {
      let key = a.replace(/^--?/, '');
      let value = true;
      if (key.includes('=')) [key, value] = [key.slice(0, key.indexOf('=')), key.slice(key.indexOf('=') + 1)];
      key = alias[key] || key.replace(/-(\w)/g, (_, c) => c.toUpperCase());
      if (value === true && !SWITCHES.has(key) && argv[i + 1] !== undefined && !argv[i + 1].startsWith('-')) value = argv[++i];
      args[key] = value === 'false' ? false : value;
    } else bare.push(a);
  }
  return { args, bare };
}

function shellQuote(word) {
  return /^[\w@%+=:,./-]+$/.test(word) ? word : `'${word.replace(/'/g, `'\\''`)}'`;
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  if (!cmd || cmd === 'help' || cmd === '--help' || cmd === '-h') return void process.stdout.write(HELP);
  if (cmd === '--version' || cmd === '-v') return void console.log(VERSION);
  if (cmd === 'mcp' || cmd === 'serve') return serve();
  if (!TOOLS.find((t) => t.name === cmd)) {
    process.stderr.write(`Unknown command: ${cmd}\n\n${HELP}`);
    process.exit(2);
  }

  const { args, bare } = parse(rest, cmd === 'run');
  const names = POSITIONAL[cmd];
  // `lembas run npm test` should work without quotes too. The shell already
  // split the words, so quote any word that would otherwise split again.
  if (cmd === 'run' && bare.length) args.command = bare.length === 1 ? bare[0] : bare.map(shellQuote).join(' ');
  else names.forEach((n, i) => bare[i] !== undefined && (args[n] = bare[i]));
  if (args.range) {
    const [s, e] = String(args.range).split(/[-:,]/);
    args.start = Number(s);
    if (e) args.end = Number(e);
    delete args.range;
  }

  try {
    const out = await callTool(cmd, args);
    process.stdout.write(String(out) + '\n');
    // mirror the command's own exit code so scripts and agents can branch on it
    const m = cmd === 'run' && String(out).match(/^exit (\d+)/);
    if (m) process.exitCode = Number(m[1]);
    else if (cmd === 'run' && !String(out).startsWith('exit 0')) process.exitCode = 1;
  } catch (e) {
    process.stderr.write((e.code === 'ENOENT' ? `No such file: ${e.path}` : e.message) + '\n');
    process.exit(1);
  }
}

main();
