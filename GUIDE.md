# How lembas works

A short tour of the code, in the order a request travels through it.

## The idea

An agent's context window fills up with output nobody reads closely. A person running `npm test` glances at the summary and the red lines; an agent reads all 3,000 lines. Lembas sits between the agent and the command and does the glancing in ordinary code. There are no model calls anywhere, so it costs nothing to run and gives the same answer every time.

## Layout

```
bin/lembas.js        command line: `lembas <tool> ...`, or `lembas mcp` to start the server
src/mcp.js           the MCP server (JSON-RPC over stdin/stdout)
src/tools/index.js   the list of tools: name, description, arguments, function
src/tools/*.js       one file per tool
src/condense.js      the output squeezer used by `run`
src/util.js          file listing, glob matching, token estimate, savings counter
test/                node:test suite, run with `npm test`
.claude-plugin/      Claude Code plugin + marketplace manifests
.mcp.json            tells Claude Code how to start the server when installed as a plugin
```

## Two ways in

**MCP.** Claude Code, Codex, Cursor and others start `lembas mcp` as a child process and talk to it with one JSON message per line. `src/mcp.js` answers four things: `initialize` (who we are, plus a one-paragraph hint telling the agent when to prefer lembas), `tools/list`, `tools/call` and `ping`. That is the whole protocol a tools-only server needs, which is why there is no SDK dependency. Errors from a tool go back as text with `isError: true` so the model can read them and try again.

**CLI.** `bin/lembas.js` maps bare words to arguments (`lembas read file.ts 10-40` becomes `{path, start: 10, end: 40}`) and calls the same function. `lembas run` exits with the command's own exit code, so scripts can still branch on it.

Both paths go through `callTool` in `src/tools/index.js`, so a tool behaves the same either way.

## The tools

**run** (`src/tools/run.js` + `src/condense.js`). Spawns the command with colours turned off, collects stdout and stderr together, then condenses:

1. `cleanLines` strips ANSI codes and keeps only the last frame of `\r` progress bars.
2. `squeeze` folds exact repeats into `line (×N)` and runs of look-alike lines (same text, different numbers) into first, `… N similar lines …`, last. Error lines are never folded.
3. If it is still over budget, `foldPasses` turns runs of passing tests (`✓`, `PASS`, `ok 3`) into `✓ N passing`.
4. `condense` keeps a small head, a larger tail (test summaries are at the end), then error lines with one line before and three after, then warnings, until the budget is spent. Gaps become `… N lines …`.

A passing test called "reports an error" starts with ✓, so it counts as a pass, not an error. That rule is `isError`.

**outline** (`src/tools/outline.js`). A table of regular expressions per language. Each match records the line number, name and indentation. Indentation gives nesting, which is also used to drop noise: a "method" only counts inside a class (elsewhere `doThing(x) {` is a call), and an arrow function assigned inside another function is a local helper, not part of the file's shape.

**read** (`src/tools/read.js`). With a range it prints those lines, numbered. With a symbol it finds the symbol in the outline and works out where it ends: by counting braces (after removing strings and comments) for C-like languages, by indentation for Python and Ruby, by the next heading of the same level for Markdown. Decorators above a Python function come along. A file over 400 lines with no range returns its outline and asks for a range, which is the single biggest saving in practice.

**search** (`src/tools/search.js`). Lists files with `git ls-files` (so `.gitignore` is respected) or a folder walk outside git, skips generated and binary files, then runs a JavaScript regex over each file. Results are grouped by file, busiest file first, at most 5 lines per file and 40 overall, with the remaining files named at the end so the agent knows where else to look.

**tree** (`src/tools/tree.js`). Builds a nested folder map from the same file list, prints it to a depth, and replaces long folders with a count by extension.

**diff** (`src/tools/diff.js`). Runs `git diff` three ways: `--stat` for the overview, `-U1` without lockfiles for the body, and a plain diff only to measure the savings. Each file's hunks are capped. Untracked files are listed by name.

**json** (`src/tools/json.js`). Parses JSON (or JSON Lines). With a path like `users[*].email` it returns that value. If the answer is long it prints the shape instead: keys, types and array lengths, merging the keys of the first 50 array items and marking keys that are not in all of them with `?`.

## Counting savings

Every tool calls `record(tool, raw, sent)` in `src/util.js`. `raw` is what the usual approach would have produced (the full output, the full file, every grep line), `sent` is what lembas returned. Totals are kept in `~/.cache/lembas/stats.json`; `lembas stats` prints them. Set `LEMBAS_NO_STATS=1` to turn it off (the tests do).

## Adding a tool

1. Write `src/tools/<name>.js` exporting a function that takes one arguments object and returns a string (or a promise of one). Call `record` before returning.
2. Add an entry to `TOOLS` in `src/tools/index.js`. Keep the description to one or two sentences: agents re-read it on every turn.
3. Add its positional arguments to `POSITIONAL` in `bin/lembas.js`.
4. Add a test in `test/lembas.test.js`.
