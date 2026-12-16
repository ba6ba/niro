# Niro plugin for Claude Code

Lets the Claude Code session you already use pick up Niro notes, so no API key or second agent is needed.

1. Put `niro-mcp` on your PATH: `npm install -g .` (or `npm link`) in the Niro checkout.
2. Start Claude Code in your project with the plugin loaded: `claude --plugin-dir /path/to/niro/plugin`.
3. In your project, start Niro with `niro --agent mcp` (or choose "Agent through MCP" in the launcher).
4. In Claude Code, run `/niro`. Leave it running while you annotate; Send in the overlay hands the notes over.

`niro-mcp` finds the bridge through `.niro/bridge.json` in the current directory, so start Claude Code in the project root.

Other MCP clients (Cursor, Codex, Windsurf…) can use the same server: add
`{"mcpServers": {"niro": {"command": "niro-mcp", "args": ["--root", "/path/to/project"]}}}`
to the client's MCP settings and give it the steps in `commands/niro.md` as a prompt.
