---
description: Work through notes sent from the Niro overlay until the queue is empty
allowed-tools: mcp__niro__niro_next, mcp__niro__niro_list, mcp__niro__niro_search, mcp__niro__niro_read, mcp__niro__niro_replace, mcp__niro__niro_finish
---

Niro must be running for this project with the "Agent through MCP" option (`niro --agent mcp`).

Repeat until `niro_next` returns `{"waiting": true}` twice in a row:

1. Call `niro_next` with `wait: 60`. If it returns a job, its `prompt` is the note. Follow that prompt exactly; it is the user's request plus Niro's rules.
2. The prompt may already contain pre-searched source snippets. Use them first; call `niro_search` or `niro_read` only for what is missing.
3. Edit only with `niro_replace`. Do not use your own file tools for these notes: Niro snapshots and stages every edit so the user can undo it.
4. Call `niro_finish` with `applied` and a one-line summary, or `skipped` with "Not enough context" when the request is vague or you cannot find the target with confidence.

Keep replies to the user short: one line per finished note.
