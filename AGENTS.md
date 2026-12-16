# Using lembas

Paste this into your project's AGENTS.md, CLAUDE.md or system prompt if your agent runs lembas through the shell. Agents that load it as an MCP server get the same advice automatically.

---

This machine has `lembas`, which returns the same information as common commands in far fewer tokens. Prefer it:

- `lembas run <command>` instead of running tests, builds, installs or linters directly. It prints the exit code, the summary and every error. Add `--full` only if you need every line.
- `lembas outline <file>` before reading a file, then `lembas read <file> --symbol <name>` or `lembas read <file> <start>-<end>` for just the part you need.
- `lembas search <regex> [dir]` instead of grep or rg (`--glob "*.ts"`, `-i`, `--literal`, `--files`).
- `lembas tree [dir]` instead of ls -R or find.
- `lembas diff [base]` instead of git diff (`--staged` for staged changes).
- `lembas json <file> [path]` instead of printing a JSON file.
