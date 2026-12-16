<p align="center"><img src="assets/icon.svg" width="96" alt=""></p>

<h1 align="center">Lembas</h1>

<p align="center"><i>"One small bite is enough to fill the stomach of a grown man."</i></p>

Lembas gives AI coding agents (Claude Code, Codex, Cursor, Gemini CLI, Windsurf, Cline, or anything that can run a shell command) a set of tools that return the same information as their usual commands, in far fewer tokens.

Agents burn most of their context on things a person would skim: 3,000 passing test lines to find one failure, a whole 2,000-line file to change one function, every `grep` hit in the repo, lockfile churn in a diff. Lembas does that skimming in plain code, before anything reaches the model.

- **No model calls.** Everything is deterministic text processing, so it is free and fast.
- **No dependencies.** One Node package, nothing to install from npm.
- **Works everywhere.** It is an MCP server for agents that speak MCP and a CLI for the ones that don't.

## Measured

On a real 608-file TypeScript monorepo, tokens counted as characters / 4:

| Task | Usual way | Usual | Lembas | Saved |
|---|---|---:|---:|---:|
| Run a test suite (291 tests, 4 failing) | `vitest run --reporter=verbose` | 9,442 | 1,203 | 87% |
| Look at one function in a 1,840-line file | read the whole file | 14,256 | 678 | 95% |
| Search a common word | `grep -rn import .` | 42,935 | 874 | 98% |
| Get a map of the project | `find . -type f` (minus node_modules) | 8,152 | 1,627 | 80% |
| Review the last 15 commits | `git diff HEAD~15` | 55,505 | 19,878 | 64% |

The condensed test run still shows all four failures with their messages and stack frames; the 285 passing tests become two `✓ N passing` lines. Search results are capped and grouped, so the agent sees which files matter and can narrow down from there.

The tool list costs about 860 tokens of context per session. One condensed test run pays that back.

`lembas stats` shows what you have saved so far.

## Tools

| Tool | What it does |
|---|---|
| `run` | Runs a command. Returns the exit code, the first few lines, the last lines (where summaries live) and every error with context. Folds progress bars, repeated lines and passing tests. |
| `outline` | Classes, functions, methods and headings in a file, with line numbers. JS/TS, Python, Go, Rust, Java, Kotlin, C#, C/C++, Swift, Ruby, PHP, Scala, Elixir, Lua, shell, Markdown. |
| `read` | A line range, or one symbol by name (`parse`, `Parser.parse`). A file over 400 lines with no range returns its outline instead. |
| `search` | Regex search grouped by file, busiest files first, capped. Respects `.gitignore` and skips `node_modules`, builds, lockfiles, minified and binary files. |
| `tree` | Project map that stops at a depth and summarises crowded folders (`… 36 more (30 .png, 6 .jpg)`). |
| `diff` | `git diff` with one line of context, no lockfiles, a cap per file, plus untracked files. |
| `json` | The shape of a JSON or JSONL file (keys, types, array lengths), or one value by path (`users[0].name`, `items[*].id`). |
| `stats` | Tokens saved so far. |

## Install

You need Node 18 or newer.

### Claude Code

As a plugin (adds the MCP server, and puts the `lembas` command on the agent's PATH):

```
/plugin marketplace add falahsheikh/lembas
/plugin install lembas@lembas
```

Or just the MCP server:

```sh
claude mcp add lembas -- npx -y github:falahsheikh/lembas mcp
```

### Codex

In `~/.codex/config.toml`:

```toml
[mcp_servers.lembas]
command = "npx"
args = ["-y", "github:falahsheikh/lembas", "mcp"]
```

### Cursor, Windsurf, Cline, Gemini CLI and other MCP clients

Add this to the client's MCP config (`.cursor/mcp.json`, `~/.gemini/settings.json`, and so on):

```json
{
  "mcpServers": {
    "lembas": { "command": "npx", "args": ["-y", "github:falahsheikh/lembas", "mcp"] }
  }
}
```

### Any agent with a shell

Install the CLI once:

```sh
npm install -g github:falahsheikh/lembas
```

and paste [AGENTS.md](AGENTS.md) into your project's `AGENTS.md`, `CLAUDE.md` or system prompt so the agent knows to use it.

## CLI

```sh
lembas run npm test                     # exit code is passed through
lembas outline src/server.ts
lembas read src/server.ts --symbol handleRequest
lembas read src/server.ts 120-180
lembas search "TODO|FIXME" --glob "*.py"
lembas tree --depth 2
lembas diff main
lembas json data/users.json "users[*].email"
lembas stats
```

`run` takes `--max-lines 120` for more output or `--full` for all of it. `search` takes `-i`, `--literal`, `--files` and `--max`.

## How it decides what to keep

`run` reads the whole output, then:

1. strips colour codes and resolves `\r` progress bars to their last frame;
2. folds exact repeats (`line (×40)`) and runs of lines that differ only in numbers (`downloading 3/500`);
3. if it is still too long, folds passing tests into a count;
4. keeps the first few lines, the last third of the budget, and every error-looking line with one line before and three after, until the budget (60 lines by default) is used.

The rest of the tools are simpler: they cap, group and summarise. [GUIDE.md](GUIDE.md) walks through the code.

## Limits

- `outline` uses patterns, not a parser. It handles ordinary code well and can miss unusual formatting.
- Token counts are estimates (4 characters per token), so treat the savings as approximate.
- Condensing hides lines. If the agent needs everything, it can pass `full: true` or use its normal shell.

## Name

Lembas is the elvish waybread in *The Lord of the Rings*: a small cake wrapped in a leaf that keeps a traveller going for a whole day. This is the same idea for a context window.

## License

MIT
