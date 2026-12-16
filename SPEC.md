# Niro: spec and module contracts

This file describes how Niro behaves and the contract each module keeps. The README covers
how to use it. When the code and this file disagree, fix one of them in the same change.

## Product rules

1. **Nothing runs automatically.** Notes reach an agent only when the user selects **Send**
   (one page) or **Approve all, then Send approved** (every page in the project).
2. **An annotation is a thread.** It has the user's first note and up to 24 follow-ups (25
   messages in all). A follow-up turns the note back into a draft and clears its manual review.
3. **Blank notes are never sent.** A note with no target goes straight to `skipped` with
   *Not enough context*, without calling the agent.
4. **An agent cannot claim success without an edit.** If it finishes with `applied` but staged no
   change, the note becomes `skipped` / *Not enough context*.
5. **User edits win.** Apply and Undo both refuse to touch a file whose bytes or mode changed
   since Niro read it, and they change nothing when any file in the batch conflicts.
6. **Layouts are kept.** Every note records its viewport. The prompt names the project breakpoint
   range it falls in, and the agent keeps the change to that layout.
7. **Untrusted text stays data.** Selectors, markup, page text and file contents reach the model
   as reference data. Only the user's own thread is an instruction.

## Process layout

```
bin/niro ──► server/app.mjs (launcher, --app)
        └──► server/index.mjs startBridge()
               ├─ proxy.mjs        dev server proxy + overlay injection
               ├─ annotations.mjs  note validation and review state
               ├─ store.mjs        .niro/annotations.json + screenshots
               ├─ queue.mjs        batches, the agent job, undo
               │    ├─ agents/index.mjs   run loop (adapter, builtin, opencode)
               │    └─ snapshots.mjs      scoped workspace + git snapshots
               ├─ breakpoints.mjs  project breakpoint detection
               └─ export.mjs       Markdown export
bin/niro-mcp ──► POST /__niro/mcp on the bridge (stdio MCP server)
client/*.js    injected into the page (proxy) or the tab (extension)
extension/     Chrome MV3 extension that relays the client's requests to the bridge
```

## State: `.niro/annotations.json`

The file is written atomically with mode `0600`, and `.niro/` is created with mode `0700`.
`store.update(mutator)` serialises writes. A mutator works on a clone, and a mutator that throws
leaves both the file and the in-memory state unchanged.

```js
{
  notes: [Note],
  batches: [Batch],
  noteSequences: { [page]: lastNumber }   // numbers are never reused on a page
}

Note = {
  id, number, page,             // page = origin + pathname
  kind,                         // comment | background | circle | arrow | underline | scribble
  anchor: { x, y },             // document coordinates
  viewport: { width, height },
  targets: [{ selector, text, html, tag, keys[], backgroundColor?, backgroundImage? }],  // ≤ 12
  stroke: [{ x, y }],           // drawings only, ≤ 1200 points
  color?,                       // drawings: red | blue | yellow | white
  thread: [{ text, createdAt }],
  shot?,                        // <uuid>.png|jpg under .niro/shots/
  status,                       // see below
  summary?, batchId?,
  review?                       // addressed | resolved (manual)
}

Batch = { id, status, ids: [noteId], files: [SnapshotFile] }
```

### Note status

```
draft ──send──► queued ──► running ──► applied | skipped | failed
  ▲                                       │
  └──── reply ◄───────────────────────────┘
applied ──undo──► undone
```

`failed` and `undone` notes can be sent again. When the bridge starts, it marks any batch still
`queued` or `running` as `interrupted`, and its notes as `failed`.

### Review state

`reviewState(note)` is `note.review`, or else `addressed` if the note is `applied`, or else
`open`. You can mark any note `addressed`. Only a note that isn't `open` can be marked
`resolved`. A note can be sent only while its review state is `open` and its status is `draft`,
`failed` or `undone`.

A project-wide send must list `{ id, revision }` for each note it sends, where `revision` is
`thread.length + ':' + lastMessage.createdAt`. If any note changed after it was approved, the
whole send is refused.

## Bridge HTTP API

Every route is under `/__niro/` on `127.0.0.1`. A request whose `Host` header isn't the bridge's
own gets `421`. Tokens are 32 random bytes in base64url and are compared in constant time.

| Scope | Token from | Accepted when |
| --- | --- | --- |
| `dev` | `data-niro` bootstrap injected into proxied HTML | `Origin` is the bridge, or absent |
| `extension` | `#token` in the pairing link | `Origin` is `chrome-extension://<id>`, or absent |
| `mcp` | `.niro/bridge.json` (mode `0600`) | no `Origin`, and the session uses `--agent mcp` |

| Method | Action | Body / query | Result |
| --- | --- | --- | --- |
| GET | `dom.js`, `geometry.js`, `overlay.js` | (none) | Client scripts (proxy sessions only) |
| GET | `state` | `?page` | Notes on the page with layout, review state, sendable, working; `undo`, `running`, `canRun`, `agent` |
| GET | `shot` | `?page&name` | `{ data }` screenshot data URL, only for a note on that page |
| GET | `queue-state` | (none) | Every sendable note in the project, with its revision |
| POST | `notes` | Note input | The new note |
| POST | `reply` | `{ id, text }` | Updated note |
| POST | `review` | `{ id, state }` | Updated note |
| POST | `delete` | `{ id }` | `{ ok }` |
| POST | `clear` | (none) | `{ count }` |
| POST | `send` | (none) | Queue the page's sendable notes |
| POST | `send-all` | `{ approved: [{ id, revision }] }` | `{ count }` |
| POST | `undo` | (none) | Restore the latest batch that changed files |
| POST | `export` | (none) | `{ path }` to `notes.md` |
| POST | `mcp` | `{ action, args }` | MCP job operations (mcp scope only) |
| WS | `events?token=` | (none) | Sends `changed` whenever state changes (dev scope) |

Every POST body, apart from the `mcp` action, includes `page`. For `dev` sessions, the page must
be on the proxied dev server's origin. JSON bodies are limited to 6 MB and must be objects.
Errors come back as `400 { error }` with a message the user can read.

## Agent contract

Agents never see the disk. `createWorkspace(root)` exposes four tools over the files that Git
lists (tracked, plus untracked files that aren't ignored) and that pass `eligible()`:

| Tool | Args | Limits |
| --- | --- | --- |
| `list` | `contains?` | 250 paths per call |
| `search` | `query`, `pathContains?` | literal, case-insensitive, 30 results, 2500 files |
| `read` | `path`, `start?` | 500 lines / 30 000 chars per call |
| `replace` | `path`, `before`, `after` | `before` must match exactly once. Staged in memory. |

`eligible()` refuses hidden paths, `node_modules`, `vendor`, `dist`, `build`, `coverage`, folders
named `secret(s)` or `credential(s)`, names that look like env, secret, credential or password
files, and lockfiles. Files must be regular, single-link, valid UTF-8 without NUL bytes, and
under 180 KB, and must not sit behind a symlinked folder. A batch can edit at most 30 files.

### Chat-loop providers (`server/agents/`)

| Module | Transport | Isolation |
| --- | --- | --- |
| `adapter.mjs` | `fetch` to an OpenAI-compatible endpoint | HTTPS required unless loopback. Redirects refused. |
| `builtin.mjs` | `claude --print` | `--safe-mode --tools '' --disallowedTools '*' --strict-mcp-config` in an empty temp dir |
| `opencode.mjs` | `opencode run --standalone` | deny-all `niro` agent config in an empty temp dir |

A provider exports `needsWorkdir`, an optional `prepare(cwd)`, and
`complete(config, messages, cwd) → string`. `agents/index.mjs` runs the loop:

1. Send `[system: protocol, user: prompt]`. Vision adapters get the screenshot as an `image_url` part.
2. Decode the answer as one JSON object (a single ``` fence is tolerated).
3. `{ status: 'applied' | 'skipped' }` ends the loop. `{ tool, args }` runs on the workspace, and
   the result, or `{ error }`, goes back as the next user turn.
4. The loop fails after 18 turns, or when the transcript passes 100 000 chars.

CLI providers time out after 120 s and are killed if their output passes 250 000 chars.

### MCP (`bin/niro-mcp`)

`bin/niro-mcp` is a stdio JSON-RPC server with no dependencies. It supports protocol versions
`2024-11-05` through `2025-11-25`. It reads `.niro/bridge.json`, which must name an
`http://127.0.0.1:<port>` origin, and forwards each tool call to `POST /__niro/mcp`.

| Tool | Meaning |
| --- | --- |
| `niro_next` | The active job `{ id, prompt, screenshot }`, or `{ waiting: true }` |
| `niro_list`, `niro_search`, `niro_read`, `niro_replace` | Workspace tools, scoped to job `id` |
| `niro_finish` | `{ id, status: applied \| skipped, summary }` |

One job is active at a time. A job that isn't finished within 15 minutes fails.

## Snapshots and undo

Before a batch is written, `snapshot()` stores each file's before and after bytes as Git blobs,
puts them in a tree under `refs/niro/<batchId>`, and leaves the branch and index alone.
`applySnapshot(root, files, 'apply' | 'undo')` first checks every file against the expected
bytes and mode, then writes each one atomically. If a write fails partway, it rolls back the
files it already wrote. If that rollback also fails, the error carries `partial: true` and the
batch keeps its file list so Undo can recover it.

## Proxy

- The proxy only targets loopback dev servers, and it requests `accept-encoding: identity`.
- On a `200 text/html` GET, it injects three `<script defer nonce>` tags before `</head>`. A page
  without `</head>` gets them at the end, and a page whose first 256 KB has no `</head>` gets them
  at the start.
- It extends any CSP to allow the nonce in `script-src-elem`/`style-src-elem`, and `'self'` in
  `connect-src`. Other directives are left alone.
- It strips `Domain=` from cookies, turns same-origin redirects into relative ones, and removes
  `etag`, `last-modified` and `content-length` from injected responses.
- It passes WebSocket upgrades outside `/__niro/` through to the dev server, so HMR keeps working.

## Breakpoints

`detectBreakpoints(workspace)` scans up to 50 CSS, SCSS, Sass, Less and Tailwind config files for:
`@media` min/max-width and range syntax (rem/em count as 16 px), Tailwind `screens`, and
Tailwind v4 `--breakpoint-*`. If a project uses Tailwind, the default screens are added. The
bridge caches the result for 5 s.

## Security model, in one place

- Everything listens on `127.0.0.1` only, and every route checks the `Host` header.
- Each session gets fresh tokens. The MCP token is stored in a `0600` file and accepted only on
  the MCP route.
- Agents edit through the workspace, never directly. Edits are staged, then applied only if
  nothing changed underneath, and each batch can be undone.
- The launcher page (`server/app.mjs`) sends a strict CSP and requires a per-launch header token
  on its API.
