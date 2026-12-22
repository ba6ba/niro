# Contributing

Niro is plain Node.js (22+) and browser JavaScript, with no build step. Its one runtime dependency is `ws`.
[SPEC.md](SPEC.md) holds the behaviour and module contracts. Update it in the same change when
you change a contract.

## Setup and checks

```sh
npm ci
npm test        # node --test: every test/*.test.mjs file
npm run check   # syntax check of every source file
```

The tests start local HTTP servers on free ports, create temporary Git repositories, and spawn
`node` as a stand-in for CLI agents. They need `git` on `PATH`, but no network access, model
credentials, Claude Code or OpenCode.

## Where things live

| Path | Contents | Tests |
| --- | --- | --- |
| `server/annotations.mjs` | Note validation, numbering, review state | `annotations.test.mjs` |
| `server/store.mjs` | Atomic state file, screenshots | `store.test.mjs` |
| `server/snapshots.mjs` | Scoped workspace, Git snapshots, apply and undo | `workspace.test.mjs` |
| `server/queue.mjs` | Batches, MCP job, undo | `queue.test.mjs` |
| `server/agents/` | `index.mjs` loop, `protocol.mjs`, `tools.mjs`, one module per provider | `agents.test.mjs` |
| `server/agents/locate.mjs` | Pre-search source for a note's target | `locate.test.mjs` |
| `plugin/` | Claude Code plugin (`niro-mcp` + `/niro`) | `claude plugin validate ./plugin` |
| `server/proxy.mjs` | Dev-server proxy, overlay injection, CSP | `proxy.test.mjs` |
| `server/index.mjs` | Bridge routes and auth scopes | `bridge-auth.test.mjs`, `niro.test.mjs` |
| `server/breakpoints.mjs`, `export.mjs`, `agents/prompt.mjs` | Layout detection, Markdown export, prompt | `prompt-export.test.mjs` |
| `server/config.mjs` | CLI and launcher settings | `config.test.mjs` |
| `bin/niro-mcp` | Stdio MCP server | `mcp.test.mjs` |
| `client/geometry.js` | Stroke classification and target matching | `geometry.test.mjs` |
| `client/overlay.js`, `client/dom.js` | Injected UI and element capture | (none yet: needs a DOM) |

`test/niro.test.mjs` runs complete flows end to end: proxy plus adapter, extension, MCP stdio,
launcher, and the review queue.

## Adding an agent provider

1. Add `server/agents/<name>.mjs`. Either export `run(config, task, workspace, context)` and drive
   the model yourself (native tool use, as `anthropic.mjs` does, or over MCP, as
   `claude-code.mjs` does), or export `needsWorkdir`, an optional `prepare(cwd)`, and
   `complete(config, messages, cwd)` returning `string | { text, usage }` to reuse the JSON loop.
   Return `usage` so the note can show its cost.
2. Register it in `providers` in `server/agents/index.mjs`, and in `modes` in `server/config.mjs`.
3. Unit-test its argument building and output parsing. Pass a fake `exec` and don't call the real CLI.
4. Document its isolation in the SPEC table.

## Conventions

- Error messages are user-facing sentences. Never echo secrets or response bodies from model
  endpoints.
- Any file written under `.niro/` goes through `atomic()`.
- New bridge routes must state their scope and appear in the SPEC API table.
- Commits follow `type: summary` (`feat`, `fix`, `refactor`, `test`, `docs`, `ci`).
