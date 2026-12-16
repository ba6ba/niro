# Niro

[Visit the Niro landing page and try the interactive demo.](https://ba6ba.github.io/niro/)

Comment or draw on a running web app. Niro saves each annotation with the element, the page, and the viewport where you made it. From the inbox, send the notes to your coding agent or export them as Markdown with their screenshots.

Niro uses Node.js and vanilla JavaScript. There is no frontend build step. [UITalk](https://github.com/haytham-breaka/uitalk) inspired the local proxy and in-page workflow.

## Run Niro

Requires Node.js 22 or later. Git is required for source editing and undo.

```sh
cd ~/niro
npm ci
npm start
```

Open the Niro URL shown in the terminal. Enter your project directory and dev server URL, select an agent, and choose **Connect**. The project directory accepts full paths, file URLs, and paths relative to your home folder. **Open annotated app** opens your project through Niro. Save a note before sending it to the agent.

Select **Export only** to use annotations without model credentials. To connect a deployed page, check **Enable Chrome extension** and follow the pairing instructions shown after connecting.

## Connect directly from the command line

Start your app's dev server as usual. From the root of its Git checkout, run:

```sh
~/niro/bin/niro --target http://127.0.0.1:5173
```

Open the URL printed by Niro. Select **Comment**, **Pen**, or **Inbox** in the toolbar. Select an active tool again to exit it. Use **Collapse Niro** to shrink the toolbar to one button and keep your current draft. Select **N** to reopen it. Select the Inbox icon to open the inbox.

- **Comment** opens the editor beside the pin and captures the element's selector and source-search hints. Select a saved pin to open its thread and reply. Click outside a thread to dismiss it. Your draft stays available through its pin. Comment and Pen also work inside native dialogs and side sheets that expose a dialog role. Click open page space to make a note marked `blank`.
- **Pen** uses the toolbar’s color swatch. Open its picker to choose Pen, Circle, or Arrow and a color. Drag a circle around elements or draw an arrow toward a target. Pen also recognizes freehand shapes and underlines.
- **Select background** in the toolbar menu captures the page or section surface, including its rendered background color. Use its comment to request a background change.
- **Inbox** lists the notes on the current page. Select a note to open its thread beside the pin and review its layout, show its screenshot, add a follow-up, or delete it. Applied edits mark their notes addressed. For a fix made outside Niro, choose **Mark addressed**. An addressed note shows a checkmark pin and clears its drawing. Choose **Resolve** to remove its pin from the page while keeping the thread in the inbox. **Clear all** removes saved annotations on the current page after confirmation.
- **Screenshot** captures a browser tab with permission, or the active tab when using the extension. **Attach image** accepts PNG and JPEG files up to 4 MB.
- **All pending** in the Annotations panel lists drafts across the project. Review the list, select **Approve all**, then select **Send approved**.
- **Send** in the toolbar queues the page's drafts. The active pin shows a loading indicator while the agent works on its note. The agent receives the captured viewport and any detected width breakpoints. A comment pinned on empty space is sent with the surface under it: the agent changes that surface (for example its background) when the note asks for it, and otherwise answers **Not enough context**. Each finished note shows its turns, tokens and cost.
- **Undo** restores the files from the latest applied batch. If a file changed after the batch, Niro reports the conflict before restoring any files.
- **Export** saves a `notes.md` file and its screenshot folder under `.niro/exports/`. The report contains a ready-to-use agent prompt for each note.

Niro stores notes and screenshots under `.niro/` in the selected project. Add that directory to your local Git excludes if you want to keep it out of `git status`. Source snapshots use private `refs/niro/` references and preserve your branch and index.

## Use the Chrome extension on a deployed page

1. Run `~/niro/bin/niro --extension` from the directory where you want to save the notes.
2. Open `chrome://extensions`, turn on Developer mode, and load the unpacked directory printed by Niro.
3. Open the site. Click Niro in the Chrome toolbar, paste the pairing link from the terminal, and choose **Annotate this tab**.

Extension-only sessions default to export mode and work in a directory without Git. To send notes about a deployed page to a local checkout, run the command from that checkout with an explicit `--agent` mode. To also proxy a local version of the app, pass `--target`. Pair again after restarting Niro.

## Choose an agent

Pick the agent in the page: open the inbox and click the agent name at the bottom (or **⋯ → Agent…**). The choice applies right away, without a restart. From the page, an OpenAI-compatible endpoint can only be OpenAI, OpenRouter or a local Ollama; for any other URL, start Niro with `niro --app` or `--agent adapter`. You can also set the agent at start-up with `--agent`:

| Mode | Setup |
| --- | --- |
| `anthropic` | Claude API with your key: enter it in `niro --app`, set `ANTHROPIC_API_KEY`, or sign in with `ant auth login`. `--model` (default `claude-opus-5-5`) and `--effort` (default `medium`). Install the optional `@anthropic-ai/sdk` dependency. |
| `builtin` | Default for a dev server. Runs your installed Claude Code headless with only Niro's file tools, under its existing sign-in. |
| `adapter` | Set `NIRO_API_URL` to a full OpenAI-compatible chat completions URL, `NIRO_MODEL` to the model name, and `NIRO_API_KEY` if the endpoint requires one. Local HTTP endpoints are supported. Add `--vision` to pass captured screenshots to a compatible model. |
| `opencode` | Use OpenCode 2.x with a configured provider. Pass `--model provider/model` to select a model. |
| `mcp` | Your own agent pulls the notes. For Claude Code, start it in the project with `claude --plugin-dir /path/to/niro/plugin` and run `/niro` (see [plugin/README.md](plugin/README.md)). For other clients, add the stdio server below. |
| `none` | Use the annotation and Markdown export workflow without an agent. |

Niro gives these integrations tools to list, search, read, and stage exact replacements in the project's existing text source files. Before calling a model, Niro pre-searches the source for the note's target and includes the likely snippets, so most notes finish in two or three turns. An MCP client can retrieve the current sent note with `niro_next` (pass `wait` to long-poll), use its job ID for the file tools, and complete it with `niro_finish`.

```json
{
  "mcpServers": {
    "niro": {
      "command": "/absolute/path/to/niro/bin/niro-mcp",
      "args": ["--root", "/absolute/path/to/your/project"]
    }
  }
}
```

The proxy is for loopback development origins. Use the Chrome extension for deployed pages and pages whose browser policies prevent proxy injection. Annotation scope is the top-level page and its pathname. Use one bridge per project directory.

## Development

```sh
npm test        # unit tests for every server module, the agent loop, MCP stdio, plus end-to-end flows
npm run check   # syntax check, no build step
```

The test suite starts local servers on ephemeral ports and needs only `git` on `PATH`. See [SPEC.md](SPEC.md) for behaviour and module contracts, and [CONTRIBUTING.md](CONTRIBUTING.md) for the module map and how to add an agent provider.
