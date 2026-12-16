(() => {
  const script = document.currentScript;
  const extension = globalThis.NiroExtension;
  if (document.getElementById('niro-overlay')) {
    extension?.reactivate();
    return;
  }
  const bootstrap = script?.dataset.niro;
  if (!bootstrap && !extension) return;

  const config = bootstrap ? JSON.parse(atob(bootstrap.replace(/-/g, '+').replace(/_/g, '/'))) : null;
  const { identify, pick, anchor, position, watchDialogs, pickBackground, identifyBackground } = globalThis.NiroDOM;
  const { drawShape, match, shapeStroke } = globalThis.NiroGeometry;
  const host = document.createElement('div');
  host.id = 'niro-overlay';
  const shadow = host.attachShadow({ mode: 'closed' });
  const paths = {
    mark: '<path d="M5 20V5l14 14V4"/>',
    comment: '<path d="M20 11.4c0 4.2-3.6 7.6-8 7.6-1.2 0-2.3-.2-3.3-.7L4 19.6l1.3-3.7A7.3 7.3 0 0 1 4 11.4C4 7.2 7.6 3.8 12 3.8s8 3.4 8 7.6Z"/>',
    pen: '<path d="M14.2 6.2l3.6 3.6"/><path d="M4.5 19.5l.9-4.1L15.6 5.2a1.9 1.9 0 0 1 2.7 0l.5.5a1.9 1.9 0 0 1 0 2.7L8.6 18.6l-4.1.9Z"/>',
    inbox: '<path d="M4 13.5V17.5A2.5 2.5 0 0 0 6.5 20h11a2.5 2.5 0 0 0 2.5-2.5v-4"/><path d="M4 13.5 6.3 6.6A2.3 2.3 0 0 1 8.5 5h7a2.3 2.3 0 0 1 2.2 1.6l2.3 6.9"/><path d="M4 13.5h4.2l1.1 2.2h5.4l1.1-2.2H20"/>',
    more: '<circle cx="6" cy="12" r=".9" fill="currentColor"/><circle cx="12" cy="12" r=".9" fill="currentColor"/><circle cx="18" cy="12" r=".9" fill="currentColor"/>',
    x: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
    send: '<path d="M5 12h12.5"/><path d="M12.5 6.5 18 12l-5.5 5.5"/>',
    minus: '<path d="M6 12h12"/>',
    camera: '<path d="M4 8.5h3l1.5-2h7l1.5 2h3v10H4z"/><circle cx="12" cy="13.2" r="3.2"/>',
    handoff: '<path d="M4 12h11"/><path d="M11 7.5 15.5 12 11 16.5"/><path d="M19.5 5v14"/>',
    exportMd: '<path d="M12 4v11"/><path d="M7.5 10.5 12 15l4.5-4.5"/><path d="M5 19.5h14"/>',
    undo: '<path d="M9 14.5 4.5 10 9 5.5"/><path d="M4.5 10h10a5 5 0 0 1 0 10H11"/>',
    trash: '<path d="M5 7h14"/><path d="M9.5 7V5.5h5V7"/><path d="M6.8 7l.9 11.2A1.5 1.5 0 0 0 9.2 19.6h5.6a1.5 1.5 0 0 0 1.5-1.4L17.2 7"/>',
    background: '<path d="M4.5 4.5h15v15h-15z"/><path d="M4.5 12 12 4.5M4.5 19.5l15-15M12 19.5l7.5-7.5"/>',
    check: '<path d="M5.5 12.5l4 4 9-9"/>',
    image: '<path d="M4.5 5.5h15v13h-15z"/><path d="M4.5 15.5l4-4 3.5 3.5 2.5-2.5 5 5"/><circle cx="15.5" cy="9.5" r="1.2"/>'
  };
  const icon = name => '<svg class="i" viewBox="0 0 24 24" aria-hidden="true" focusable="false">' + paths[name] + '</svg>';
  // Fonts are document-scoped: register them on the page under private names. A CSP that blocks
  // them leaves the system font.
  if (!extension && typeof FontFace === 'function' && document.fonts) {
    for (const [family, file] of [['niro-sans', 'sans'], ['niro-mono', 'mono']]) {
      try {
        const face = new FontFace(family, 'url(' + location.origin + '/__niro/fonts/' + file + '.woff2) format("woff2")', { weight: '100 900', display: 'swap' });
        document.fonts.add(face);
        face.load().catch(() => {});
      } catch { /* keep the system font */ }
    }
  }
  const style = document.createElement('style');
  if (script?.nonce) style.nonce = script.nonce;
  style.textContent = `
    :host { all: initial !important; position: fixed !important; inset: 0 !important; z-index: 2147483647 !important; pointer-events: none !important; color-scheme: dark; }
    *, *::before, *::after { box-sizing: border-box; }
    .ui {
      --bg: #111111; --raised: #191919; --hover: #1e1e1e; --active: #262626;
      --edge: #2e2e2e; --edge-strong: #4a4a4a; --rule: #242424;
      --fg: #ededed; --sub: #a3a3a3; --faint: #7c7c7c;
      --accent: #f2f2f2; --on-accent: #0b0b0b;
      --ok: #3dd68c; --warn: #f5b841; --err: #ff6369; --info: #70b8ff;
      --r: 2px;
      --font: "niro-sans", "Atkinson Hyperlegible Next", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
      --mono: "niro-mono", "Atkinson Hyperlegible Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      color: var(--fg); font: 13px/1.45 var(--font); text-align: left; direction: ltr;
      font-variant-numeric: tabular-nums; -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale;
    }
    button { font: inherit; color: inherit; background: none; border: 0; padding: 0; margin: 0; cursor: pointer; border-radius: var(--r); -webkit-tap-highlight-color: transparent; }
    button:disabled { cursor: not-allowed; color: var(--faint); }
    textarea { font: inherit; color: inherit; }
    :focus { outline: none; }
    :focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
    [hidden] { display: none !important; }
    .i { width: 17px; height: 17px; fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linecap: square; stroke-linejoin: miter; display: block; flex: none; }
    .i * { vector-effect: non-scaling-stroke; }

    /* Buttons shared by every card */
    .actions button, .footer button, .menu button, .clear-confirm button, .noteMore button, .inbox-tabs button {
      height: 28px; padding: 0 9px; display: inline-flex; align-items: center; gap: 6px; color: var(--sub); font-weight: 600; transition: background .1s, color .1s;
    }
    .actions button:hover:not(:disabled), .footer button:hover:not(:disabled), .menu button:hover:not(:disabled), .clear-confirm button:hover, .noteMore button:hover:not(:disabled) { background: var(--hover); color: var(--fg); }
    button.primary, .actions button.primary, .footer button.primary { height: 28px; padding: 0 11px; background: var(--accent); color: var(--on-accent); font-weight: 700; }
    button.primary:hover:not(:disabled) { background: #fff; color: var(--on-accent); }
    button.primary:disabled { background: var(--active); color: var(--faint); }
    .icon-btn { width: 28px; height: 28px; padding: 0 !important; justify-content: center; display: inline-grid !important; place-items: center; color: var(--sub); }
    .icon-btn .i { width: 15px; height: 15px; }

    /* Toolbar: compact strip, 32px cells, one divider */
    .toolbar, .launcher { position: absolute; z-index: 7; left: 50%; bottom: max(20px, env(safe-area-inset-bottom)); transform: translateX(-50%); display: flex; align-items: center; gap: 2px; white-space: nowrap; background: var(--bg); border: 1px solid var(--edge); border-radius: 6px; padding: 3px; pointer-events: auto; user-select: none; -webkit-user-select: none; }
    .grip { width: 22px; height: 32px; display: grid; place-items: center; color: var(--faint); border-radius: 4px; }
    .grip:hover { color: var(--fg); background: var(--hover); }
    .grip .i, .launcher .i { width: 12px; height: 12px; stroke-width: 2; }
    .launcher { width: 34px; height: 34px; padding: 0; justify-content: center; color: var(--fg); cursor: pointer; }
    .launcher:hover { background: var(--hover); }
    .launcher .count { position: absolute; top: -5px; right: -5px; min-width: 14px; height: 14px; padding: 0 3px; border-radius: 3px; background: var(--accent); color: var(--on-accent); font: 700 9.5px/14px var(--font); text-align: center; box-shadow: 0 0 0 2px var(--bg); }
    .tool { position: relative; height: 32px; min-width: 32px; border-radius: 4px; display: inline-flex; align-items: center; justify-content: center; gap: 6px; padding: 0 7px; color: var(--sub); transition: background .1s, color .1s; }
    .tool .i { width: 18px; height: 18px; }
    .tool:hover:not(:disabled) { background: var(--hover); color: var(--fg); }
    .tool[aria-pressed="true"] { background: var(--accent); color: var(--on-accent); }
    .tool[aria-pressed="true"] .i { stroke-width: 1.7; }
    .tool[aria-expanded="true"] { background: var(--active); color: var(--fg); }
    .toolbar .separator { width: 1px; height: 18px; background: var(--edge); margin: 0 3px; flex: none; }
    .count:empty { display: none; }
    .tool[data-act="inbox"] .count { position: absolute; top: 1px; right: 0; min-width: 14px; height: 14px; padding: 0 3px; border-radius: 3px; background: var(--accent); color: var(--on-accent); font: 700 9.5px/14px var(--font); text-align: center; box-shadow: 0 0 0 2px var(--bg); }
    .pen-group { display: flex; position: relative; align-items: center; }
    .sw { width: 16px; height: 32px; margin-left: -2px; display: grid; place-items: center; border-radius: 4px; }
    .sw:hover, .sw[aria-expanded="true"] { background: var(--hover); }
    .sw .swatch { width: 8px; height: 8px; }
    .swatch { display: block; width: 12px; height: 12px; border-radius: 50%; background: var(--ink, #fff); box-shadow: 0 0 0 1px rgba(0,0,0,.6); }
    .palette { position: absolute; bottom: calc(100% + 8px); left: 0; display: grid; border: 1px solid var(--edge); border-radius: var(--r); background: var(--bg); }
    .palette-row { display: flex; }
    .palette-row + .palette-row { border-top: 1px solid var(--rule); }
    .palette-row .tool { height: 30px; min-width: 30px; border-radius: 0; font-size: 12px; font-weight: 600; }
    .palette-row .tool + .tool { border-left: 1px solid var(--rule); }
    .palette-shapes .tool { padding: 0 10px; }
    .palette-shapes .tool[aria-pressed="true"], .palette-colors .tool[aria-pressed="true"] { background: var(--active); color: var(--fg); }
    .palette-colors .tool[aria-pressed="true"] .swatch { outline: 1.5px solid #fff; outline-offset: 2px; }
    [data-act="menu"] .i, [data-act="collapse"] .i { width: 17px; height: 17px; }

    /* Cards */
    .inbox, .thread, .menu, .tip, .toast { background: var(--bg); border: 1px solid var(--edge); border-radius: var(--r); animation: niro-in .12s cubic-bezier(.25,.6,.3,1); }
    .inbox { position: absolute; z-index: 4; right: 16px; bottom: 72px; width: min(360px, calc(100vw - 32px)); max-height: min(62vh, 560px); display: flex; flex-direction: column; pointer-events: auto; overflow: hidden; }
    .inbox header { display: flex; align-items: center; gap: 8px; padding: 6px 6px 6px 12px; border-bottom: 1px solid var(--edge); }
    .inbox-tabs { display: flex; align-items: baseline; gap: 12px; flex: 1; min-width: 0; }
    .inbox-tabs button { height: auto; padding: 0; font-size: 13.5px; font-weight: 700; color: var(--faint); border-radius: 0; }
    .inbox-tabs button:hover { color: var(--fg); background: none !important; }
    .inbox-tabs button[aria-pressed="true"] { color: var(--fg); }
    .inbox h2, .inbox p, .thread h2 { margin: 0; }
    .inbox h2 { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
    .inbox .page-count { color: var(--faint); font-size: 12px; font-weight: 400; white-space: nowrap; }
    .page-context { display: none; }
    .group { font-size: 12px; color: var(--faint); padding: 12px 12px 4px; display: flex; gap: 8px; align-items: baseline; }
    .notes { flex: 1; overflow: auto; padding: 0 0 4px; min-height: 0; overscroll-behavior: contain; scrollbar-width: thin; scrollbar-color: #3a3a3a transparent; }
    .empty { padding: 18px 12px 20px; color: var(--sub); line-height: 1.6; }
    .empty strong { display: block; color: var(--fg); font-weight: 700; }
    .note { border: 0; }
    .noteToggle { width: 100%; display: flex; flex-direction: column; gap: 1px; padding: 7px 12px; text-align: left; transition: background .1s; border-radius: 0; }
    .noteToggle:hover, .note.selected .noteToggle { background: var(--hover); }
    .noteToggle .metadata { margin: 0 0 0 30px; display: flex; gap: 6px; }
    .noteToggle .metadata .sel { font-family: var(--mono); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
    .noteToggle .metadata time { flex: none; }
    .noteTitle { display: flex; align-items: flex-start; gap: 10px; min-width: 0; }
    .number { min-width: 20px; height: 18px; padding: 0 4px; flex: none; display: grid; place-items: center; font: 700 11px/1 var(--font); color: var(--fg); border: 1px solid var(--edge-strong); margin-top: 1px; }
    .number .spinner { width: 9px; height: 9px; border-width: 1.5px; }
    .note[data-state="applied"] .number, .note[data-state="addressed"] .number { color: var(--ok); border-color: rgba(61,214,140,.45); }
    .note[data-state="skipped"] .number { color: var(--warn); border-color: rgba(245,184,65,.45); }
    .note[data-state="failed"] .number { color: var(--err); border-color: rgba(255,99,105,.45); }
    .note[data-state="running"] .number, .note[data-state="queued"] .number { border-color: var(--accent); }
    .noteTitle strong { flex: 1; min-width: 0; font-weight: 400; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--fg); }
    .metadata { display: block; color: var(--faint); font-size: 11.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .pending-page { padding: 4px 0; }
    .pending-page h3 { font: 12px/1.5 var(--mono); color: var(--faint); margin: 8px 12px 2px; overflow-wrap: anywhere; }
    .pending-page ol { margin: 0; padding: 0; list-style: none; }
    .pending-page li { padding: 7px 12px; }
    .pending-page li + li { border-top: 1px solid var(--rule); }
    .pending-page li p { margin: 2px 0 0; white-space: pre-wrap; overflow-wrap: anywhere; }
    .footer { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; padding: 6px 6px 6px 12px; border-top: 1px solid var(--edge); }
    .footer [data-act="clear"]:hover:not(:disabled) { color: var(--err); }
    .footer .spacer { flex: 1; }
    .footer .primary .i, .menu .i { width: 15px; height: 15px; }
    .footer .primary .i { width: 13px; height: 13px; stroke-width: 2; }
    .footer .send .count { opacity: .7; }
    .pending-actions p { width: 100%; color: var(--faint); font-size: 12px; }
    .clear-confirm { padding: 8px 6px 8px 12px; border-top: 1px solid var(--edge); color: var(--err); font-size: 12.5px; }
    .clear-confirm .actions { justify-content: flex-end; margin-top: 6px; }
    .clear-confirm [data-act="clear-confirm"] { background: var(--err); color: var(--on-accent); font-weight: 700; }
    .status-block { padding: 6px 12px 4px; display: flex; flex-direction: column; gap: 5px; font-size: 12px; }
    .srow { display: flex; align-items: center; gap: 8px; min-width: 0; }
    .srow .d { width: 6px; height: 6px; flex: none; background: var(--faint); }
    .srow .d.ok { background: var(--ok); } .srow .d.warn { background: var(--warn); } .srow .d.err { background: var(--err); }
    .srow .l { color: var(--faint); width: 56px; flex: none; }
    .srow .v, .status { color: var(--fg); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
    .mdiv { height: 1px; background: var(--edge); margin: 4px 0; }

    /* Thread and composer */
    .thread { position: absolute; z-index: 5; display: flex; flex-direction: column; width: 344px; max-height: min(520px, calc(100vh - 24px)); pointer-events: auto; overflow: hidden; }
    .thread header { display: flex; align-items: center; gap: 10px; padding: 6px 6px 6px 12px; border-bottom: 1px solid var(--edge); }
    .thread h2 { flex: 1; min-width: 0; font-size: 12px; font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .thread h2 b { display: block; font: 500 12px/1.3 var(--mono); overflow: hidden; text-overflow: ellipsis; }
    .thread h2 small { display: block; font-size: 11.5px; font-weight: 400; color: var(--faint); }
    .thread.composing header { display: none; }
    .thread-body { overflow: auto; min-height: 0; overscroll-behavior: contain; scrollbar-width: thin; scrollbar-color: #3a3a3a transparent; }
    .noteMore { padding: 2px 12px 0; }
    .messages p { margin: 0; padding: 9px 0; white-space: pre-wrap; overflow-wrap: anywhere; }
    .messages p + p { border-top: 1px solid var(--rule); }
    .noteMore .metadata { white-space: normal; padding: 1px 0; }
    .noteMore .chip, .group .chip { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 700; color: var(--fg); margin: 2px 0 4px; }
    .chip i { width: 7px; height: 7px; background: var(--sub); }
    .chip[data-state="draft"] i { background: var(--accent); }
    .chip[data-state="queued"] i { background: transparent; outline: 1.5px dashed var(--accent); outline-offset: -1.5px; }
    .chip[data-state="running"] i { background: var(--accent); animation: niro-blink 1s steps(2, jump-none) infinite; }
    .chip[data-state="applied"], .chip[data-state="addressed"] { color: var(--ok); } .chip[data-state="applied"] i, .chip[data-state="addressed"] i { background: var(--ok); }
    .chip[data-state="skipped"] { color: var(--warn); } .chip[data-state="skipped"] i { background: var(--warn); }
    .chip[data-state="failed"] { color: var(--err); } .chip[data-state="failed"] i { background: var(--err); }
    .chip[data-state="resolved"] { color: var(--sub); } .chip[data-state="resolved"] i { background: var(--faint); }
    .noteMore p.summary { margin: 0; padding: 9px 0; border-top: 1px solid var(--rule); color: var(--fg); white-space: pre-wrap; overflow-wrap: anywhere; }
    .noteMore img, .attachment img { width: 100%; max-height: 180px; object-fit: cover; object-position: top; display: block; border: 1px solid var(--edge); margin: 8px 0; background: var(--raised); }
    .noteMore > .actions { margin: 4px -12px 0; padding: 6px 6px 6px 12px; border-top: 1px solid var(--rule); }
    .thread-body:has(.editor:not([hidden])) .noteMore > .actions { display: none; }
    .editor { display: flex; flex-direction: column; }
    .thread-details:not(:empty) + .editor { border-top: 1px solid var(--edge); }
    .thread-details:not(:empty) + .editor:focus-within { background: var(--raised); }
    .editor .metadata { display: flex; align-items: baseline; gap: 6px; padding: 7px 11px; border-bottom: 1px solid var(--rule); font-size: 11.5px; white-space: nowrap; }
    .editor .metadata::before { content: "on"; color: var(--faint); font-family: var(--font); flex: none; }
    .editor .metadata b { font: 500 11.5px/1.3 var(--mono); color: var(--fg); overflow: hidden; text-overflow: ellipsis; }
    textarea { display: block; width: 100%; min-height: 60px; max-height: 160px; resize: none; border: 0; background: transparent; color: var(--fg); padding: 10px 11px 6px; font-size: 13.5px; line-height: 1.45; }
    textarea::placeholder { color: var(--faint); }
    textarea:focus-visible { outline: none; }
    .attachment { padding: 0 11px; }
    .editor .actions { display: flex; align-items: center; gap: 2px; padding: 6px 6px 6px 8px; }
    .editor .hint { display: flex; align-items: center; gap: 5px; margin: 0 4px; font-size: 11.5px; color: var(--faint); white-space: nowrap; }
    .kbd { display: inline-grid; place-items: center; min-width: 17px; height: 17px; padding: 0 4px; border: 1px solid var(--edge-strong); border-radius: var(--r); color: var(--sub); font: 600 10.5px/1 var(--font); }
    .actions .spacer { flex: 1; }
    .thread[data-side]::before { content: ""; position: absolute; display: none; }

    /* Layers and pins */
    .shield, canvas, .pins { position: absolute; inset: 0; }
    .shield { z-index: 1; pointer-events: auto; touch-action: none; cursor: crosshair; }
    canvas { pointer-events: none; z-index: 2; width: 100%; height: 100%; }
    .pins { pointer-events: none; z-index: 3; }
    .pin { position: absolute; display: grid; place-items: center; width: 22px; min-width: 22px; height: 22px; padding: 0 3px; font: 700 11.5px/1 var(--font); color: #fff; background: var(--on-accent); border: 1.5px solid #fff; outline: 1px solid rgba(0,0,0,.7); border-radius: 0; pointer-events: auto; transform: translateY(-100%); transition: background .1s, color .1s; }
    .pin::after { content: ""; position: absolute; left: -4.5px; bottom: -4.5px; width: 5px; height: 5px; background: #fff; outline: 1px solid #000; }
    .pin[data-state="skipped"] { color: var(--warn); } .pin[data-state="failed"] { color: var(--err); }
    .pin[data-state="queued"] { border-style: dashed; }
    .peek { position: absolute; z-index: 6; width: 240px; padding: 8px 10px; font-size: 12px; pointer-events: none; background: var(--bg); border: 1px solid var(--edge); border-radius: var(--r); }
    .peek .pm { display: flex; gap: 8px; align-items: baseline; color: var(--sub); font-size: 11.5px; margin-bottom: 4px; min-width: 0; }
    .peek .pm span:last-child { font-family: var(--mono); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .peek .chip { display: inline-flex; align-items: center; gap: 6px; font-weight: 700; color: var(--fg); flex: none; }
    .peek .pt { display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; white-space: pre-wrap; overflow-wrap: anywhere; }
    .hl { position: absolute; z-index: 2; left: 0; top: 0; pointer-events: none; border: 1.5px solid #fff; box-shadow: 0 0 0 1px #000, inset 0 0 0 1px #000; }
    .hl-label { position: absolute; left: -2.5px; bottom: calc(100% + 1px); display: flex; gap: 8px; align-items: baseline; padding: 2px 6px; background: #000; color: #fff; font: 500 11px/1.35 var(--mono); white-space: nowrap; }
    .hl-label.below { bottom: auto; top: calc(100% + 1px); }
    .hl-label small { font: 400 11px/1.35 var(--font); color: var(--sub); }
    .pin:hover:not(:disabled), .pin[aria-current="true"] { background: #fff; color: var(--on-accent); }
    .pin[aria-current="true"] { outline: 2px solid #000; }
    .pin.addressed { color: var(--ok); background: #2a2a2a; font-size: 13px; }
    .pin .spinner { width: 11px; height: 11px; }
    .shield:not([hidden]) ~ .pins .pin { pointer-events: none; }
    .draft-pin { border-style: dashed; }
    .spinner { display: block; width: 11px; height: 11px; border: 1.5px solid currentColor; border-right-color: transparent; border-bottom-color: transparent; border-radius: 50%; animation: niro-spin .8s linear infinite; }

    /* Tips, toasts, menu */
    .tip b { color: var(--fg); font-weight: 600; }
    .tip { position: absolute; z-index: 6; left: 50%; transform: translateX(-50%); bottom: 66px; padding: 4px 8px; font-size: 12px; color: var(--sub); white-space: nowrap; pointer-events: none; }
    .toast { position: absolute; z-index: 8; right: 16px; bottom: 16px; max-width: min(380px, calc(100vw - 32px)); min-width: 220px; padding: 9px 11px; overflow-wrap: anywhere; white-space: pre-wrap; pointer-events: auto; }
    .toast:empty, .tip:empty { display: none; }
    .menu { position: absolute; right: 0; bottom: calc(100% + 8px); display: grid; width: 240px; padding: 4px 0; }
    .menu { width: 272px; grid-template-columns: minmax(0, 1fr); overflow: hidden; }
    .menu button span:not(.muted):not(.switch) { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .menu button { width: 100%; height: auto; display: flex; align-items: center; gap: 10px; padding: 7px 12px; border-radius: 0; color: var(--fg); font-weight: 400; text-align: left; }
    .menu button .i { color: var(--sub); }
    .menu button .muted { margin-left: auto; color: var(--faint); }
    .menu button[aria-pressed="true"] .switch { background: var(--accent); border-color: var(--accent); }
    .switch { margin-left: auto; width: 13px; height: 13px; border: 1.5px solid var(--edge-strong); flex: none; }

    @keyframes niro-in { from { opacity: 0; } }
    @keyframes niro-spin { to { transform: rotate(360deg); } }
    @keyframes niro-blink { 50% { opacity: .25; } }
    @media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation-duration: 1ms !important; animation-iteration-count: 1 !important; transition-duration: 1ms !important; } }
    @media (max-width: 590px) {
      .toolbar, .launcher { bottom: max(10px, env(safe-area-inset-bottom)); }
      .send-label { display: none; }
      .inbox { right: 8px; width: calc(100vw - 16px); bottom: 60px; }
      .tip { bottom: 56px; }
      .toast { left: 16px; right: 16px; top: 16px; bottom: auto; }
    }
    @media (forced-colors: active) { .inbox, .thread, .toolbar, .menu { border: 1px solid CanvasText; } }
  
    /* ---------- Composer: breadcrumb, quick intents, keyboard footer ---------- */
    .editor .metadata { display: flex; align-items: center; gap: 0; padding: 8px 11px; border-bottom: 1px solid var(--rule); font: 11.5px/1.3 var(--mono); color: var(--faint); white-space: nowrap; overflow: hidden; }
    .editor .metadata::before { content: none; }
    .crumb { overflow: hidden; text-overflow: ellipsis; flex: 0 1 auto; min-width: 0; }
    .crumb + .crumb::before { content: "›"; margin: 0 5px; color: var(--edge-strong); font-family: var(--font); }
    .crumb:last-child { color: var(--fg); flex: 0 0 auto; max-width: 70%; }
    .crumb.kind { flex: none; font: 700 10.5px/1 var(--font); color: var(--on-accent); background: var(--accent); padding: 3px 5px; margin-right: 8px; letter-spacing: .02em; text-transform: uppercase; }
    .crumb.kind + .crumb::before { content: none; }
    .intents { display: flex; flex-wrap: wrap; gap: 4px; padding: 0 11px 8px; }
    .intents button { height: 22px; padding: 0 7px; border: 1px solid var(--edge); color: var(--sub); font-size: 11.5px; font-weight: 500; border-radius: var(--r); transition: border-color .1s, color .1s; }
    .intents button:hover { border-color: var(--edge-strong); color: var(--fg); background: var(--hover); }
    .intents:empty { display: none; }
    .editor .hint { gap: 4px; }
    .editor .hint .sep { color: var(--edge-strong); margin: 0 2px; }

    /* ---------- Inbox: summary, progress, filters, railed rows ---------- */
    .inbox-summary { padding: 10px 12px 0; display: grid; gap: 7px; }
    .inbox-summary .line { display: flex; align-items: baseline; gap: 8px; font-size: 12px; color: var(--faint); min-width: 0; }
    .inbox-summary .path { font: 11.5px/1.3 var(--mono); color: var(--sub); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; flex: 1; }
    .inbox-summary .tally b { color: var(--fg); font-weight: 700; }
    .progress { height: 2px; background: var(--active); position: relative; overflow: hidden; }
    .progress i { position: absolute; inset: 0 auto 0 0; width: 0; background: var(--ok); transition: width .3s cubic-bezier(.25,.6,.3,1); }
    .filters { display: flex; gap: 2px; padding: 8px 8px 4px; }
    .filters button { height: 24px; padding: 0 8px; display: inline-flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 600; color: var(--faint); border-radius: var(--r); }
    .filters button:hover { color: var(--fg); background: var(--hover); }
    .filters button[aria-pressed="true"] { color: var(--fg); background: var(--active); }
    .filters button span { font: 600 10.5px var(--font); color: var(--faint); }
    .group { display: none; }
    .note { position: relative; }
    .note::before { content: ""; position: absolute; left: 0; top: 6px; bottom: 6px; width: 2px; background: var(--accent); }
    .note[data-state="queued"]::before { background: transparent; border-left: 2px dashed var(--accent); }
    .note[data-state="running"]::before { animation: niro-blink 1s steps(2, jump-none) infinite; }
    .note[data-state="applied"]::before, .note[data-state="addressed"]::before { background: var(--ok); }
    .note[data-state="skipped"]::before { background: var(--warn); }
    .note[data-state="failed"]::before { background: var(--err); }
    .note[data-state="resolved"]::before { background: var(--edge-strong); }
    .noteToggle { padding: 9px 12px 9px 14px; }
    .noteTitle strong { white-space: normal; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
    .noteToggle .reply { margin: 3px 0 0 30px; font-size: 12px; color: var(--sub); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
    .noteToggle .reply::before { content: "↳ "; color: var(--faint); }
    .noteToggle .metadata .cost { flex: none; color: var(--faint); }
    .empty .keys { display: flex; gap: 14px; margin-top: 10px; color: var(--faint); font-size: 12px; }
    .empty .keys span { display: inline-flex; gap: 6px; align-items: center; }
    .inbox > .footer:not(.pending-actions) { display: flex; flex-wrap: wrap; align-items: center; gap: 2px; padding: 8px; }
    .inbox > .footer .send { order: -1; flex: 1 0 100%; height: 34px; justify-content: center; margin-bottom: 6px; font-size: 13px; }
    .inbox > .footer .agent-chip { margin-left: auto; }
    .agent-chip { height: 28px; padding: 0 8px; display: inline-flex; align-items: center; gap: 7px; font-size: 12px; font-weight: 500; color: var(--sub); border-radius: var(--r); }
    .agent-chip:hover { background: var(--hover); color: var(--fg); }
    .agent-chip i { width: 6px; height: 6px; background: var(--warn); flex: none; }
    .agent-chip.ok i { background: var(--ok); }

    /* ---------- Agent panel ---------- */
    .agent-panel { position: absolute; z-index: 6; right: 16px; bottom: 72px; width: min(380px, calc(100vw - 32px)); max-height: min(78vh, 640px); display: flex; flex-direction: column; pointer-events: auto; background: var(--bg); border: 1px solid var(--edge); border-radius: var(--r); overflow: hidden; animation: niro-in .12s cubic-bezier(.25,.6,.3,1); }
    .agent-panel header { display: flex; align-items: center; gap: 8px; padding: 6px 6px 6px 12px; border-bottom: 1px solid var(--edge); }
    .agent-panel h2 { flex: 1; margin: 0; font-size: 13.5px; font-weight: 700; }
    .agent-body { overflow: auto; overscroll-behavior: contain; scrollbar-width: thin; scrollbar-color: #3a3a3a transparent; }
    .agent-lede { margin: 0; padding: 10px 12px 4px; color: var(--sub); font-size: 12px; }
    .agent-group { padding: 10px 12px 4px; font-size: 11px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; color: var(--faint); }
    .choice { width: 100%; display: grid; grid-template-columns: 14px 1fr auto; gap: 10px; align-items: start; padding: 8px 12px; text-align: left; transition: background .1s; border-radius: 0; }
    .choice:hover { background: var(--hover); }
    .choice .dot { width: 13px; height: 13px; margin-top: 2px; border: 1.5px solid var(--edge-strong); border-radius: 50%; position: relative; }
    .choice[aria-checked="true"] .dot { border-color: var(--accent); }
    .choice[aria-checked="true"] .dot::after { content: ""; position: absolute; inset: 2px; border-radius: 50%; background: var(--accent); }
    .choice b { display: block; font-weight: 600; color: var(--fg); }
    .choice small { display: block; margin-top: 1px; font-size: 12px; color: var(--faint); line-height: 1.4; }
    .choice .tag { font-size: 11px; color: var(--faint); white-space: nowrap; margin-top: 2px; }
    .choice .tag.ok { color: var(--ok); } .choice .tag.warn { color: var(--warn); }
    .choice[aria-checked="true"] { background: var(--raised); }
    .agent-fields { display: grid; gap: 10px; padding: 12px; border-top: 1px solid var(--rule); background: var(--raised); }
    .agent-fields:empty { display: none; }
    .field-row { display: grid; gap: 5px; }
    .field-row > span { font-size: 11.5px; color: var(--faint); }
    .field-row input { height: 30px; width: 100%; padding: 0 9px; background: #0b0b0b; border: 1px solid var(--edge-strong); border-radius: var(--r); color: var(--fg); font: 12px var(--mono); }
    .field-row input:focus-visible { outline: none; border-color: var(--accent); }
    .segmented { display: flex; border: 1px solid var(--edge-strong); border-radius: var(--r); width: fit-content; }
    .segmented button { height: 26px; padding: 0 10px; font-size: 12px; font-weight: 600; color: var(--sub); border-radius: 0; }
    .segmented button + button { border-left: 1px solid var(--edge-strong); }
    .segmented button[aria-pressed="true"] { background: var(--accent); color: var(--on-accent); }
    .agent-fields pre { margin: 0; padding: 8px 10px; background: #0b0b0b; border: 1px solid var(--edge); font: 11px/1.5 var(--mono); color: var(--sub); white-space: pre; overflow: auto; }
    .agent-fields p { margin: 0; font-size: 12px; color: var(--sub); line-height: 1.5; }
    .agent-fields code { font: 11.5px var(--mono); color: var(--fg); }
    .agent-warn { margin: 8px 12px 0; padding: 8px 10px; border: 1px solid rgba(245,184,65,.35); color: var(--warn); font-size: 12px; line-height: 1.45; }
    .agent-warn code { font: 11.5px var(--mono); color: var(--fg); }
    .agent-foot { display: flex; align-items: center; gap: 8px; padding: 8px 8px 8px 12px; border-top: 1px solid var(--edge); }
    .agent-foot .msg { flex: 1; min-width: 0; font-size: 12px; color: var(--faint); }
    .agent-foot .msg.err { color: var(--err); } .agent-foot .msg.ok { color: var(--ok); }
    .agent-foot button { height: 28px; padding: 0 9px; font-weight: 600; color: var(--sub); }
    .agent-foot button:hover:not(:disabled) { background: var(--hover); color: var(--fg); }
    .agent-foot .primary { color: var(--on-accent); padding: 0 12px; }
    .menu [data-act="agent"] .muted { max-width: 110px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
`;
  const ui = document.createElement('div');
  ui.className = 'ui';
  ui.innerHTML = `
    <div class="shield" hidden></div><canvas aria-hidden="true"></canvas><div class="pins"><button type="button" class="pin draft-pin" data-act="resume-draft" aria-label="Resume draft" hidden></button><div class="saved-pins"></div></div><div class="hl" hidden><span class="hl-label"></span></div><div class="peek" hidden><div class="pm"></div><div class="pt"></div></div>
    <section class="inbox" aria-labelledby="niro-inbox" hidden>
      <header>
        <h2 id="niro-inbox">Annotations</h2>
        <div class="inbox-tabs" role="group" aria-label="Annotation views">
          <button type="button" data-act="tab-page" aria-pressed="true">This page</button>
          <button type="button" data-act="tab-pending" aria-pressed="false">All pages</button>
          <span class="page-count"></span>
        </div>
        <button type="button" class="icon-btn" data-act="close" aria-label="Close inbox" title="Close">${icon('x')}</button>
      </header>
      <div class="page-context"><span class="site"></span></div>
      <div class="inbox-summary">
        <div class="line"><span class="path"></span><span class="tally"></span></div>
        <div class="progress" aria-hidden="true"><i></i></div>
      </div>
      <div class="filters" role="group" aria-label="Filter notes">
        <button type="button" data-filter="open" aria-pressed="true">Open <span></span></button>
        <button type="button" data-filter="done" aria-pressed="false">Done <span></span></button>
        <button type="button" data-filter="all" aria-pressed="false">All <span></span></button>
      </div>
      <div class="notes" aria-label="Page notes"></div>
      <section class="clear-confirm" aria-label="Confirm clearing annotations" hidden>
        <p></p><div class="actions"><button type="button" data-act="clear-cancel">Cancel</button><button type="button" data-act="clear-confirm">Clear annotations</button></div>
      </section>
      <div class="footer">
        <button type="button" class="icon-btn" data-act="export" aria-label="Export notes as Markdown" title="Export Markdown">${icon('exportMd')}</button>
        <button type="button" class="icon-btn" data-act="undo" aria-label="Undo the last applied batch" title="Undo last batch">${icon('undo')}</button>
        <button type="button" class="icon-btn" data-act="clear" aria-label="Clear all annotations on this page" title="Clear all">${icon('trash')}</button>
        <button type="button" class="primary send" data-act="send" disabled>${icon('handoff')}<span class="send-label">Send all open</span><span class="send-count count"></span></button>
        <button type="button" class="agent-chip" data-act="agent" title="Choose the agent that applies your notes"><i></i><span class="agent-name">Agent</span></button>
      </div>
      <div class="notes pending-notes" aria-label="Pending annotations" hidden></div>
      <div class="footer pending-actions" hidden>
        <p class="pending-status" role="status"></p>
        <button type="button" data-act="approve-pending" disabled>Approve all</button>
        <button type="button" class="primary" data-act="send-approved" disabled>Send approved</button>
      </div>
    </section>
    <section class="thread" id="niro-thread" aria-labelledby="niro-thread-title" hidden>
      <header><h2 id="niro-thread-title"></h2><button type="button" class="icon-btn" data-act="close-thread" aria-label="Close thread" title="Close">${icon('x')}</button></header>
      <div class="thread-body">
        <div class="thread-details"></div>
        <form class="editor" hidden>
          <p class="metadata"></p>
          <textarea name="note" aria-label="Note" maxlength="3000" placeholder="What should change?" required></textarea>
          <div class="intents" aria-label="Quick starts"></div>
          <div class="attachment" hidden></div>
          <div class="actions">
            <button type="button" class="icon-btn" data-act="capture" aria-label="Attach a screenshot" title="Screenshot">${icon('camera')}</button>
            <button type="button" class="icon-btn" data-act="attach" aria-label="Attach an image" title="Attach image">${icon('image')}</button>
            <input type="file" accept="image/png,image/jpeg" hidden>
            <span class="hint"><span class="kbd">↵</span>post<span class="sep">·</span><span class="kbd">⇧↵</span>newline<span class="sep">·</span><span class="kbd">esc</span></span>
            <span class="spacer"></span>
            <button type="button" data-act="cancel">Cancel</button>
            <button class="primary" type="submit">Post</button>
          </div>
        </form>
      </div>
    </section>
    <section class="agent-panel" aria-labelledby="niro-agent-title" hidden>
      <header><h2 id="niro-agent-title">Agent</h2><button type="button" class="icon-btn" data-act="agent-close" aria-label="Close agent settings" title="Close">${icon('x')}</button></header>
      <div class="agent-body"></div>
      <div class="agent-foot"><span class="msg" role="status"></span><button type="button" data-act="agent-close">Cancel</button><button type="button" class="primary" data-act="agent-save">Use this agent</button></div>
    </section>
    <div class="tip" role="status"></div>
    <div class="toast" role="status"></div>
    <button type="button" class="launcher" data-act="expand" aria-label="Expand Niro" aria-controls="niro-toolbar" aria-expanded="false" title="Expand Niro" hidden>${icon('mark')}<span class="count launcher-count" aria-hidden="true"></span></button>
    <nav class="toolbar" id="niro-toolbar" aria-label="Niro annotation tools">
      <button type="button" class="grip" data-act="collapse" aria-label="Collapse Niro" title="Collapse Niro">${icon('mark')}</button>
      <button type="button" class="tool" data-act="comment" aria-pressed="false" aria-label="Comment" title="Comment">${icon('comment')}</button>
      <div class="pen-group">
        <button type="button" class="tool" data-act="pen" aria-pressed="false" aria-label="Draw in white" title="Draw">${icon('pen')}</button>
        <button type="button" class="sw" data-act="palette" aria-expanded="false" aria-controls="niro-palette" aria-label="Pen color and shape" title="Pen color and shape"><span class="swatch" aria-hidden="true"></span></button>
        <div class="palette" id="niro-palette" aria-label="Drawing options" hidden>
          <div class="palette-row palette-shapes" role="group" aria-label="Drawing tools">
            <button type="button" class="tool" data-shape="pen">Pen</button>
            <button type="button" class="tool" data-shape="circle">Circle</button>
            <button type="button" class="tool" data-shape="arrow">Arrow</button>
          </div>
          <div class="palette-row palette-colors" role="group" aria-label="Drawing colors"></div>
        </div>
      </div>
      <span class="separator" aria-hidden="true"></span>
      <button type="button" class="tool" data-act="inbox" aria-label="Inbox" title="Inbox" aria-pressed="false">${icon('inbox')}<span class="count" aria-hidden="true"></span></button>
      <button type="button" class="tool" data-act="menu" aria-label="More options" title="More options" aria-expanded="false">${icon('more')}</button>
      <div class="menu" hidden>
        <button type="button" data-act="background" aria-pressed="false">${icon('background')}<span>Comment on a background</span></button>
        <button type="button" data-act="send-menu">${icon('handoff')}<span>Send all open</span><span class="muted send-menu-count"></span></button>
        <button type="button" data-act="export-menu">${icon('exportMd')}<span>Export notes as Markdown</span></button>
        <button type="button" data-act="agent">${icon('handoff')}<span>Agent…</span><span class="muted menu-agent"></span></button>
        <div class="mdiv"></div>
        <div class="status-block">
          <div class="srow"><span class="d bridge-dot"></span><span class="l">Bridge</span><span class="v bridge-state">Connecting…</span></div>
          <div class="srow"><span class="d agent-dot"></span><span class="l">Agent</span><span class="status" id="niro-status" role="status"></span></div>
        </div>
      </div>
    </nav>
  `;
  if (extension && 'adoptedStyleSheets' in shadow) {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(style.textContent);
    shadow.adoptedStyleSheets = [sheet];
    shadow.append(ui);
  } else {
    shadow.append(style, ui);
  }
  const $ = selector => ui.querySelector(selector);
  const shield = $('.shield'), canvas = $('canvas'), ctx = canvas.getContext('2d');
  const inbox = $('.inbox'), notes = $('.notes'), pendingNotes = $('.pending-notes'), toolbar = $('.toolbar');
  const thread = $('.thread'), editor = $('.editor'), textarea = $('textarea');
  const threadDetails = $('.thread-details');
  const menu = $('.menu'), toast = $('.toast'), pins = $('.pins'), palette = $('.palette');
  const inks = { red: '#ff453a', yellow: '#ffb224', blue: '#3e8bff', white: '#ffffff' };
  const savedPins = $('.saved-pins'), draftPin = $('.draft-pin');
  const view = { notes: [], undo: false, running: false, canRun: false };
  let mode = '', page = '', selected = '', draft, points = [], hover, socket, refreshId = 0, toastTimer, drawnFrame;
  let status = 'Connecting…';
  let inboxFilter = 'open';
  let agentInfo = null, agentDraft = null;
  let submitting = false;
  let collapsed = false, draftPaused = false, drawingTool = 'pen', penColor = 'red', renderedThread;

  const currentPage = () => (config?.target || location.origin) + location.pathname;
  const viewName = () => new URL(currentPage()).host + location.pathname;
  const btn = name => $('[data-act="' + name + '"]');
  const noteById = id => view.notes.find(note => note.id === id);
  const create = (tag, className, text) => {
    const node = document.createElement(tag);
    node.className = className;
    if (text) node.textContent = text;
    return node;
  };
  for (const [name, color] of Object.entries(inks)) {
    const swatch = create('button', 'tool');
    const dot = create('span', 'swatch');
    swatch.type = 'button';
    swatch.dataset.color = name;
    swatch.title = name;
    swatch.setAttribute('aria-label', name + ' pen');
    dot.style.setProperty('--ink', color);
    dot.setAttribute('aria-hidden', 'true');
    swatch.append(dot);
    $('.palette-colors').append(swatch);
  }

  function notify(message, persistent = false) {
    clearTimeout(toastTimer);
    toast.textContent = message;
    if (!persistent) toastTimer = setTimeout(() => { toast.textContent = ''; }, 5000);
  }

  async function request(action, payload, query = {}, requestedPage = page) {
    if (extension) return extension.request(action, payload, { ...query, page: requestedPage });
    const url = new URL('/__niro/' + action, location.origin);
    if (!payload) url.search = new URLSearchParams({ ...query, page: requestedPage }).toString();
    const response = await fetch(url, {
      method: payload ? 'POST' : 'GET',
      headers: { authorization: 'Bearer ' + config.token, ...(payload ? { 'content-type': 'application/json' } : {}) },
      ...(payload ? { body: JSON.stringify({ ...payload, page: requestedPage }) } : {})
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Niro request failed.');
    return result;
  }

  async function refresh() {
    if (!sendingAll) void refreshPending();
    const key = currentPage();
    if (key !== page) {
      page = key;
      showClear(false);
      selected = '';
      cancelDraft();
      view.notes = [];
      render();
    }
    const id = ++refreshId;
    try {
      const next = await request('state', null, {}, key);
      if (id !== refreshId) return;
      status = next.canRun ? (next.running ? 'Agent working…' : 'Agent · ' + next.agent) : 'Export mode · Send requires an agent';
      const previous = noteById(selected);
      const changed = JSON.stringify(view.notes) !== JSON.stringify(next.notes);
      Object.assign(view, next);
      if (changed) {
        const current = noteById(selected);
        if (previous && (!current || (current.reviewState !== 'open' && current.reviewState !== previous.reviewState))) {
          pauseThread();
        }
        renderNotes();
        renderThread();
      }
      renderControls();
      scheduleDraw();
    } catch (error) {
      if (id !== refreshId) return;
      status = 'Bridge disconnected';
      renderControls();
      if (!inbox.hidden) $('.status').title = error.message;
    }
  }

  function connect() {
    if (!config) return;
    socket = new WebSocket('ws://' + location.host + '/__niro/events?token=' + encodeURIComponent(config.token));
    socket.onmessage = refresh;
    socket.onclose = () => { socket = null; setTimeout(connect, 2500); };
  }

  function modeTo(next) {
    mode = next;
    hover = null;
    points = [];
    shield.hidden = !mode;
    if (next) showPalette(false);
    renderControls();
    scheduleDraw();
  }

  let inboxTab = 'page', pendingVersion = 0, pendingSignature = '', approved = null, pendingError = '', sendingAll = false;
  let pendingState = { notes: [], canRun: false, running: false };

  function renderPending() {
    const pending = inboxTab === 'pending';
    btn('tab-page').setAttribute('aria-pressed', String(!pending));
    btn('tab-pending').setAttribute('aria-pressed', String(pending));
    for (const item of [notes, $('.page-context'), $('.footer:not(.pending-actions)')]) item.hidden = pending;
    pendingNotes.hidden = $('.pending-actions').hidden = pending === false;
    if (!pending) return;
    const { notes: items, canRun, running } = pendingState;
    const count = items.length;
    btn('approve-pending').disabled = !count || !canRun || running || sendingAll || Boolean(approved) || Boolean(pendingError);
    btn('send-approved').disabled = !approved || !canRun || running || sendingAll || Boolean(pendingError);
    btn('send-approved').textContent = approved ? 'Send approved (' + approved.length + ')' : 'Send approved';
    $('.pending-status').textContent = pendingError || (running ? 'The agent is working on a batch.'
      : approved ? 'Approved and ready to send.'
      : count ? (canRun ? 'Review the notes before approving.' : 'Connect an agent to send annotations.')
      : 'No pending annotations.');
  }

  async function refreshPending() {
    if (inbox.hidden || inboxTab !== 'pending') return;
    const id = ++pendingVersion;
    try {
      const next = await request('queue-state');
      if (id !== pendingVersion) return;
      const signature = JSON.stringify(next.notes.map(note => [note.id, note.revision]));
      if (signature !== pendingSignature) {
        if (approved) notify('Pending annotations changed. Review them again.');
        approved = null;
        pendingSignature = signature;
        const groups = new Map();
        for (const note of next.notes) {
          const group = groups.get(note.page) || [];
          group.push(note);
          groups.set(note.page, group);
        }
        pendingNotes.replaceChildren(...[...groups].map(([pageName, group]) => {
          const section = create('section', 'pending-page');
          const list = create('ol', '');
          for (const note of group) {
            const row = create('li', '');
            row.append(create('span', 'metadata', '#' + note.number + ' · ' + note.kind));
            for (const text of note.thread) row.append(create('p', '', text));
            list.append(row);
          }
          section.append(create('h3', '', pageName), list);
          return section;
        }));
      }
      pendingState = next;
      pendingError = '';
    } catch (error) {
      if (id !== pendingVersion) return;
      approved = null;
      pendingError = error.message;
    }
    renderPending();
  }

  async function sendApproved() {
    if (!approved || sendingAll || btn('send-approved').disabled) return;
    const batch = approved;
    approved = null;
    sendingAll = true;
    ++pendingVersion;
    renderPending();
    try {
      const { count } = await request('send-all', { approved: batch });
      notify(count + (count === 1 ? ' annotation queued.' : ' annotations queued.'));
    } catch (error) {
      notify(error.message);
    } finally {
      sendingAll = false;
      void refresh();
    }
  }

  function showInbox(open, focus = false) {
    inbox.hidden = !open;
    if (!open) {
      showClear(false);
      approved = null;
      ++pendingVersion;
    }
    renderPending();
    if (open) void refreshPending();
    if (open && focus) btn('close').focus();
    renderControls();
    scheduleDraw();
  }

  function renderControls() {
    for (const item of ['comment', 'pen', 'background']) btn(item).setAttribute('aria-pressed', String(mode === item));
    btn('inbox').setAttribute('aria-pressed', String(!inbox.hidden));
    btn('palette').querySelector('.swatch').style.setProperty('--ink', inks[penColor]);
    btn('pen').title = drawingTool === 'pen' ? 'Draw in ' + penColor : 'Draw ' + drawingTool + ' in ' + penColor;
    btn('pen').setAttribute('aria-label', btn('pen').title);
    for (const swatch of palette.querySelectorAll('[data-color]')) swatch.setAttribute('aria-pressed', String(swatch.dataset.color === penColor));
    for (const tool of palette.querySelectorAll('[data-shape]')) tool.setAttribute('aria-pressed', String(tool.dataset.shape === drawingTool));
    const total = view.notes.length;
    $('.tool[data-act="inbox"] .count').textContent = total || '';
    const open = view.notes.filter(note => note.reviewState === 'open' && !['applied', 'skipped'].includes(note.status)).length;
    $('.page-count').textContent = open ? open + ' open' : '';
    $('.status').textContent = status;
    const drawingHint = { pen: 'draw on the page', circle: 'drag corner to corner', arrow: 'drag toward the target' };
    const hint = mode === 'comment' ? ['Comment', 'click an element'] : mode === 'background' ? ['Background', 'click a section'] : mode === 'pen' ? [drawingTool === 'pen' ? 'Pen' : drawingTool[0].toUpperCase() + drawingTool.slice(1), drawingHint[drawingTool]] : null;
    $('.tip').replaceChildren(...(hint ? [create('b', '', hint[0]), document.createTextNode(' · ' + hint[1] + ' · Esc to stop')] : []));
    const count = view.notes.filter(note => note.sendable).length;
    const send = btn('send');
    const label = view.running ? 'Agent working' : count ? 'Send ' + count + (count === 1 ? ' note' : ' notes') : 'Send';
    $('.launcher-count').textContent = count || '';
    $('.send-menu-count').textContent = count || '';
    btn('send-menu').disabled = !view.canRun || !count || view.running || submitting;
    $('.bridge-state').textContent = status === 'Bridge disconnected' ? 'Offline · retrying' : 'Connected';
    $('.bridge-dot').className = 'd bridge-dot ' + (status === 'Bridge disconnected' ? 'err' : 'ok');
    $('.agent-dot').className = 'd agent-dot ' + (view.canRun ? 'ok' : 'warn');
    const agentLabel = agentNames[view.agent] || 'Export only';
    $('.agent-name').textContent = view.canRun ? agentLabel : 'Choose an agent';
    $('.agent-chip').classList.toggle('ok', Boolean(view.canRun));
    $('.menu-agent').textContent = agentLabel;
    send.disabled = !view.canRun || !count || view.running || submitting;
    send.title = !view.canRun ? status : !count && !view.running ? 'Save a note to send' : label;
    send.setAttribute('aria-label', label);
    $('.send-label').textContent = view.running ? 'Agent working' : 'Send all open';
    $('.send-count').textContent = !view.running && count ? '(' + count + ')' : '';
    const pageProcessing = view.notes.some(note => ['queued', 'running'].includes(note.status));
    btn('clear').disabled = btn('clear-confirm').disabled = !total || pageProcessing || submitting;
    $('.clear-confirm p').textContent = 'Clear ' + total + (total === 1 ? ' annotation' : ' annotations') + ' on this page?';
    if (!total && !$('.clear-confirm').hidden) showClear(false);
    btn('undo').disabled = !view.undo || view.running || submitting;
    btn('export').disabled = btn('export-menu').disabled = !view.notes.length || submitting;
  }

  function selectNote(id, fromInbox = false) {
    if (draft?.reply === id && draftPaused) return resumeDraft();
    const next = selected === id ? '' : id;
    pauseThread();
    selected = next;
    modeTo('');
    if (selected && fromInbox && innerWidth < 750) showInbox(false);
    renderNotes();
    renderThread();
    const note = noteById(selected);
    if (note) {
      btn('close-thread').focus({ preventScroll: true });
      const point = position(note.anchor);
      if (fromInbox && (point.y < 40 || point.y > innerHeight - 80)) {
        scrollBy({ top: point.y - innerHeight * 0.45, behavior: 'smooth' });
      }
    } else {
      focusNote(id);
    }
  }

  function focusNote(id) {
    const row = notes.querySelector('[data-id="' + id + '"] .noteToggle');
    const pin = savedPins.querySelector('[data-id="' + id + '"]');
    const control = !inbox.hidden && row ? row : pin && !pin.hidden ? pin : btn('inbox');
    control.focus({ preventScroll: true });
  }

  function pauseThread() {
    if (draft) draftPaused = true;
    selected = '';
  }

  function dismissThread() {
    if (thread.hidden) return;
    pauseThread();
    renderNotes();
    renderThread();
  }

  function resumeDraft() {
    if (!draft) return;
    selected = draft.reply || '';
    draftPaused = false;
    renderNotes();
    renderThread();
    textarea.focus({ preventScroll: true });
  }

  function closeThread(restoreFocus = true) {
    if (submitting) return;
    const id = selected;
    const tool = ['comment', 'background'].includes(draft?.kind) ? 'comment' : draft?.kind ? 'pen' : 'inbox';
    selected = '';
    if (!draftPaused) cancelDraft();
    else renderThread();
    renderNotes();
    if (restoreFocus) {
      if (id) focusNote(id);
      else btn(tool).focus({ preventScroll: true });
    }
  }

  function renderThread() {
    const note = noteById(selected);
    const editing = !draftPaused && draft;
    thread.hidden = collapsed || (!editing && !note);
    thread.classList.toggle('composing', Boolean(editing && !editing.reply));
    editor.hidden = !editing;
    if (renderedThread !== note) {
      const focused = threadDetails.contains(shadow.activeElement);
      threadDetails.replaceChildren(...(note ? [noteDetails(note)] : []));
      renderedThread = note;
      if (focused && note) btn('close-thread').focus({ preventScroll: true });
    }
    const title = editing?.reply ? 'Reply to note ' + note?.number
      : editing ? (editing.kind === 'comment' ? 'New comment' : editing.kind === 'background' ? 'Background comment' : 'New ' + editing.kind)
      : note ? 'Note ' + note.number : '';
    const heading = $('#niro-thread-title');
    if (note && !editing) {
      heading.replaceChildren(create('b', '', note.targets[0]?.selector || (note.surface ? 'blank · ' + note.surface.selector : note.kind === 'drawing' ? 'drawing' : 'blank')), create('small', '', 'Note ' + note.number + ' · ' + ago(note.thread[0].createdAt)));
    } else {
      heading.textContent = title;
    }
    scheduleDraw();
  }

  function ago(iso) {
    const seconds = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
    if (!Number.isFinite(seconds) || seconds < 45) return 'just now';
    if (seconds < 3600) return Math.round(seconds / 60) + 'm ago';
    if (seconds < 86400) return Math.round(seconds / 3600) + 'h ago';
    return Math.round(seconds / 86400) + 'd ago';
  }

  const peek = $('.peek');
  let peekTimer;
  function showPeek(note, pin) {
    clearTimeout(peekTimer);
    if (selected === note.id) return;
    peekTimer = setTimeout(() => {
      const state = pin.dataset.state;
      const chip = create('span', 'chip');
      chip.dataset.state = state;
      chip.append(create('i', ''), document.createTextNode(state === 'draft' ? 'Open' : state));
      peek.firstElementChild.replaceChildren(chip, create('span', '', note.targets[0]?.selector || (note.surface ? 'blank · ' + note.surface.selector : 'blank')));
      peek.lastElementChild.textContent = note.thread[0].text;
      peek.hidden = false;
      const box = pin.getBoundingClientRect(), host = ui.getBoundingClientRect();
      const right = box.right + 10 + 240 < host.right;
      peek.style.left = (right ? box.right + 10 : box.left - 250) - host.left + 'px';
      peek.style.top = Math.max(8, box.top - host.top) + 'px';
    }, 260);
  }
  function hidePeek() {
    clearTimeout(peekTimer);
    peek.hidden = true;
  }

  function renderNotes() {
    const active = shadow.activeElement;
    const focusedId = active?.closest('.note, .saved-pins .pin')?.dataset.id;
    notes.replaceChildren();
    savedPins.replaceChildren();
    const isDone = note => note.reviewState !== 'open' || ['applied', 'skipped'].includes(note.status);
    const counts = { open: view.notes.filter(note => !isDone(note)).length, done: view.notes.filter(isDone).length, all: view.notes.length };
    for (const button of inbox.querySelectorAll('[data-filter]')) {
      button.setAttribute('aria-pressed', String(button.dataset.filter === inboxFilter));
      button.lastElementChild.textContent = counts[button.dataset.filter] || '';
    }
    $('.inbox-summary .path').textContent = location.pathname + location.hash;
    $('.inbox-summary .tally').replaceChildren(create('b', '', String(counts.done)), document.createTextNode(' of ' + counts.all + ' done'));
    $('.progress i').style.width = counts.all ? Math.round(100 * counts.done / counts.all) + '%' : '0';
    const shown = view.notes.filter(note => inboxFilter === 'all' || (inboxFilter === 'done') === isDone(note));
    if (!shown.length) {
      const empty = create('div', 'empty');
      if (view.notes.length) {
        empty.append(create('strong', '', inboxFilter === 'open' ? 'Nothing open' : 'Nothing done yet'), create('span', '', inboxFilter === 'open' ? 'Every note on this page is handled.' : 'Notes move here once the agent applies them or you mark them addressed.'));
      } else {
        const keys = create('div', 'keys');
        keys.append(...[['C', 'comment'], ['P', 'draw'], ['I', 'inbox']].map(([key, word]) => { const item = create('span', ''); item.append(create('span', 'kbd', key), document.createTextNode(word)); return item; }));
        empty.append(create('strong', '', 'No notes on this page'), create('span', '', 'Point at anything and say what should change. Notes stay here until you send them.'), keys);
      }
      notes.append(empty);
    }
    const order = ['draft', 'queued', 'running', 'failed', 'skipped', 'applied', 'addressed', 'resolved'];
    const names = { draft: 'Open', queued: 'Queued', running: 'Working', failed: 'Failed', skipped: 'Skipped', applied: 'Applied', addressed: 'Addressed', resolved: 'Resolved' };
    const stateOf = note => note.reviewState !== 'open' ? note.reviewState : note.working ? 'running' : order.includes(note.status) ? note.status : 'draft';
    const sorted = [...view.notes].sort((a, b) => order.indexOf(stateOf(a)) - order.indexOf(stateOf(b)) || a.number - b.number);
    let group = '';
    for (const note of sorted) {
      const state = stateOf(note);
      if (state !== group) {
        group = state;
        const header = create('div', 'group');
        const chip = create('span', 'chip');
        chip.dataset.state = state;
        chip.append(create('i', ''), document.createTextNode(names[state]));
        header.append(chip, create('span', '', String(sorted.filter(item => stateOf(item) === state).length)));
        notes.append(header);
      }
      const addressed = note.reviewState !== 'open';
      const marker = addressed ? '✓' : String(note.number);
      const label = addressed ? note.reviewState : note.working ? 'agent working' : note.status === 'running' ? 'waiting for batch' : note.status;
      const title = note.thread[0].text;
      const card = create('article', 'note' + (selected === note.id ? ' selected' : ''));
      card.dataset.id = note.id;
      card.dataset.state = state;
      const open = create('button', 'noteToggle');
      open.type = 'button';
      open.setAttribute('aria-expanded', String(selected === note.id));
      open.setAttribute('aria-controls', 'niro-thread');
      const row = create('span', 'noteTitle');
      const badge = create('span', 'number', note.working ? '' : marker);
      if (note.working) badge.append(create('span', 'spinner'));
      if (addressed) badge.title = 'Note ' + note.number;
      row.append(badge, create('strong', '', title.length > 110 ? title.slice(0, 107) + '…' : title));
      const meta = create('span', 'metadata');
      const when = create('time', '', ago(note.thread.at(-1).createdAt));
      meta.append(create('span', 'sel', note.targets[0]?.selector || (note.surface ? 'blank · ' + note.surface.selector : note.kind === 'drawing' ? 'drawing' : 'blank')), when);
      if (note.usage?.costUsd) meta.append(create('span', 'cost', '$' + note.usage.costUsd.toFixed(note.usage.costUsd < 0.01 ? 4 : 2)));
      open.append(row, meta);
      const lastReply = note.thread.length > 1 ? note.thread.at(-1).text : note.summary;
      if (lastReply) open.append(create('span', 'reply', lastReply));
      open.onclick = () => selectNote(note.id, true);
      card.append(open);
      if (shown.includes(note)) notes.append(card);
      if (note.reviewState === 'resolved') continue;
      const pin = create('button', addressed ? 'pin addressed' : 'pin', note.working ? '' : marker);
      pin.dataset.state = state;
      pin.onpointerenter = () => showPeek(note, pin);
      pin.onpointerleave = () => hidePeek();
      if (note.working) {
        pin.append(create('span', 'spinner'));
        pin.setAttribute('aria-busy', 'true');
      }
      pin.dataset.id = note.id;
      pin.setAttribute('aria-label', 'Note ' + note.number + ', ' + label + ': ' + title);
      pin.setAttribute('aria-current', String(selected === note.id));
      pin.setAttribute('aria-expanded', String(selected === note.id));
      pin.setAttribute('aria-controls', 'niro-thread');
      pin.onclick = () => selectNote(note.id);
      savedPins.append(pin);
    }
    if (focusedId) focusNote(focusedId);
    scheduleDraw();
  }

  function noteDetails(note) {
    const detail = create('div', 'noteMore');
    const messages = create('div', 'messages');
    messages.append(...note.thread.map(item => create('p', '', item.text)));
    const state = note.reviewState === 'open' ? note.status : note.reviewState;
    const chip = create('span', 'chip');
    chip.dataset.state = note.working ? 'running' : state;
    chip.append(create('i', ''), document.createTextNode(note.working ? 'working' : state));
    detail.append(chip, messages, create('span', 'metadata', 'on ' + (note.targets[0]?.selector || (note.surface ? 'blank · ' + note.surface.selector : 'blank'))));
    detail.append(create('span', 'metadata', note.layout || note.viewport.width + ' × ' + note.viewport.height));
    if (note.summary) detail.append(create('p', 'summary', note.summary));
    const usage = note.usage;
    if (usage) {
      const parts = [];
      if (usage.turns) parts.push(usage.turns + (usage.turns === 1 ? ' turn' : ' turns'));
      if (usage.toolCalls) parts.push(usage.toolCalls + ' tool calls');
      const tokens = (usage.inputTokens || 0) + (usage.cacheReadTokens || 0) + (usage.outputTokens || 0);
      if (tokens) parts.push(Math.round(tokens / 100) / 10 + 'k tokens' + (usage.cacheReadTokens ? ' (' + Math.round(100 * usage.cacheReadTokens / tokens) + '% cached)' : ''));
      if (usage.costUsd) parts.push('$' + usage.costUsd.toFixed(usage.costUsd < 0.01 ? 4 : 2));
      if (parts.length) detail.append(create('span', 'metadata', parts.join(' · ')));
    }
    if (note.shot) {
      const preview = create('button', '', 'Show screenshot');
      preview.onclick = async () => {
        try {
          const { data } = await request('shot', null, { name: note.shot });
          const img = create('img', '');
          img.src = data;
          img.alt = 'Annotation screenshot';
          preview.replaceWith(img);
        } catch (error) { notify(error.message); }
      };
      detail.append(preview);
    }
    const actions = create('div', 'actions');
    const reply = create('button', '', 'Reply');
    const remove = create('button', '', 'Delete');
    const processing = ['queued', 'running'].includes(note.status);
    reply.disabled = remove.disabled = processing;
    reply.onclick = () => {
      if (draft) return notify('Save or cancel the current note first.');
      openDraft({ reply: note.id, targets: note.targets });
    };
    remove.onclick = () => operate('delete', { id: note.id });
    actions.append(reply, remove);
    if (!processing) {
      const label = { open: 'Mark addressed', addressed: 'Resolve', resolved: 'Restore pin' }[note.reviewState];
      const review = create('button', '', label);
      review.dataset.review = note.reviewState;
      review.onclick = () => operate('review', {
        id: note.id,
        state: note.reviewState === 'addressed' ? 'resolved' : 'addressed'
      });
      actions.append(review);
    }
    detail.append(actions);
    return detail;
  }

  function openDraft(next) {
    modeTo('');
    draft = next;
    draftPaused = false;
    const target = $('.editor .metadata');
    target.hidden = Boolean(next.reply);
    const selectors = next.targets.map(target => target.selector).join(', ');
    const label = next.kind === 'background' ? 'background · ' + selectors
      : selectors || (next.surface ? 'blank · ' + next.surface.selector : 'blank area');
    const kind = next.kind === 'comment' ? (next.targets.length ? next.targets[0].tag || 'element' : 'surface') : next.kind;
    const path = (selectors || next.surface?.selector || '').split(' > ').filter(Boolean).slice(-3);
    target.replaceChildren(create('span', 'crumb kind', kind), ...(path.length ? path : ['blank area']).map(part => create('span', 'crumb', part)));
    target.title = label;
    const intents = next.reply ? [] : next.kind === 'drawing' ? ['Remove this', 'Tighten spacing', 'Align these']
      : !next.targets.length || next.kind === 'background' ? ['Change the background', 'Reduce empty space', 'Add a divider']
      : /^(h[1-6]|p|span|a|label|strong|em|li)$/.test(next.targets[0].tag || '') ? ['Reword this', 'Make it smaller', 'Make it bolder', 'Change the colour']
      : ['Make it smaller', 'Add more spacing', 'Change the colour', 'Hide this'];
    $('.intents').replaceChildren(...intents.map(text => {
      const chip = create('button', '', text);
      chip.type = 'button';
      chip.onclick = () => {
        textarea.value = textarea.value.trim() ? textarea.value.trimEnd() + ' ' + text.toLowerCase() : text + ': ';
        textarea.focus({ preventScroll: true });
        textarea.setSelectionRange(textarea.value.length, textarea.value.length);
      };
      return chip;
    }));
    textarea.value = '';
    $('.attachment').replaceChildren();
    $('.attachment').hidden = true;
    btn('capture').hidden = btn('attach').hidden = Boolean(next.reply);
    renderThread();
    textarea.focus({ preventScroll: true });
  }

  function cancelDraft() {
    draft = null;
    draftPaused = false;
    renderThread();
  }

  function render() {
    renderControls();
    renderNotes();
    renderThread();
  }

  function scheduleDraw() {
    if (!drawnFrame) drawnFrame = requestAnimationFrame(draw);
  }

  // Ink on a 2px halo, as in the local Niro: readable on light and dark pages alike.
  function line(stroke, color) {
    if (!stroke.length) return;
    ctx.beginPath();
    ctx.moveTo(stroke[0].x, stroke[0].y);
    if (stroke.length < 3) {
      const last = stroke.at(-1);
      ctx.lineTo(last.x + 0.01, last.y);
    } else {
      for (let index = 1; index < stroke.length - 1; index++) {
        const point = stroke[index], next = stroke[index + 1];
        ctx.quadraticCurveTo(point.x, point.y, (point.x + next.x) / 2, (point.y + next.y) / 2);
      }
      ctx.lineTo(stroke.at(-1).x, stroke.at(-1).y);
    }
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.strokeStyle = color === 'white' ? 'rgba(0,0,0,.85)' : 'rgba(255,255,255,.9)';
    ctx.lineWidth = 7;
    ctx.stroke();
    ctx.strokeStyle = inks[color] ?? inks.red;
    ctx.lineWidth = 3;
    ctx.stroke();
  }

  function placeThread(toLocal, width, height) {
    const anchorPoint = (!draftPaused && draft?.anchor) || noteById(selected)?.anchor;
    if (thread.hidden || !anchorPoint) return;
    const point = toLocal(position(anchorPoint));
    const visible = window.visualViewport;
    const start = toLocal({ x: visible?.offsetLeft ?? 0, y: visible?.offsetTop ?? 0 });
    const end = toLocal({
      x: (visible?.offsetLeft ?? 0) + (visible?.width ?? innerWidth),
      y: (visible?.offsetTop ?? 0) + (visible?.height ?? innerHeight)
    });
    const margin = 10, gap = 20;
    const left = Math.max(0, start.x) + margin, right = Math.min(width, end.x) - margin;
    const top = Math.max(0, start.y) + margin;
    const toolbarTop = toLocal({ x: 0, y: toolbar.getBoundingClientRect().top }).y;
    const bottom = Math.min(height, end.y, toolbarTop > top + 45 ? toolbarTop : height) - margin;
    thread.style.width = Math.max(1, Math.min(344, right - left)) + 'px';
    thread.style.maxHeight = Math.max(1, bottom - top) + 'px';
    const panelWidth = thread.offsetWidth, panelHeight = thread.offsetHeight;
    const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
    const fitsRight = point.x + gap + panelWidth <= right;
    const fitsLeft = point.x - gap - panelWidth >= left;
    const inboxEdge = inbox.hidden ? right : toLocal({ x: inbox.getBoundingClientRect().left, y: 0 }).x;
    let x, y, side;
    if (fitsRight || fitsLeft) {
      side = fitsRight && (!fitsLeft || point.x + gap + panelWidth <= inboxEdge) ? 'right' : 'left';
      x = side === 'right' ? point.x + gap : point.x - gap - panelWidth;
      y = point.y - 19;
    } else {
      x = point.x - panelWidth / 2;
      const fitsBelow = point.y + gap + panelHeight <= bottom;
      y = fitsBelow || bottom - point.y >= point.y - top ? point.y + gap : point.y - gap - panelHeight;
    }
    const placedTop = clamp(y, top, bottom - panelHeight);
    const tailY = point.y - placedTop;
    if (side && tailY >= 8 && tailY <= panelHeight - 8 && point.x >= left - margin && point.x <= right + margin) {
      thread.dataset.side = side;
      thread.style.setProperty('--tail-y', tailY + 'px');
    } else {
      delete thread.dataset.side;
    }
    thread.style.left = clamp(x, left, right - panelWidth) + 'px';
    thread.style.top = placedTop + 'px';
  }

  function draw() {
    drawnFrame = 0;
    if (collapsed) return;
    const width = host.clientWidth, height = host.clientHeight;
    if (!width || !height) return;
    const box = host.getBoundingClientRect();
    const scaleX = box.width / width || 1, scaleY = box.height / height || 1;
    const ratio = window.devicePixelRatio || 1;
    const pixelsWide = Math.round(width * ratio), pixelsHigh = Math.round(height * ratio);
    if (canvas.width !== pixelsWide || canvas.height !== pixelsHigh) {
      canvas.width = pixelsWide;
      canvas.height = pixelsHigh;
    }
    ctx.resetTransform();
    ctx.clearRect(0, 0, pixelsWide, pixelsHigh);
    ctx.setTransform(ratio / scaleX, 0, 0, ratio / scaleY, -box.left * ratio / scaleX, -box.top * ratio / scaleY);
    const toLocal = point => ({ x: (point.x - box.left) / scaleX, y: (point.y - box.top) / scaleY });
    const place = (pin, anchorPoint) => {
      const { x, y } = toLocal(position(anchorPoint));
      pin.hidden = x < 0 || y < 0 || x > width || y > height;
      pin.style.left = x + 'px';
      pin.style.top = y + 'px';
    };
    for (const note of view.notes) {
      if (note.reviewState === 'resolved') continue;
      const pin = savedPins.querySelector('[data-id="' + note.id + '"]');
      place(pin, note.anchor);
      if (note.reviewState === 'open') line(note.stroke.map(position), note.color);
    }
    if (draft?.anchor) place(draftPin, draft.anchor);
    else draftPin.hidden = true;
    if (draft?.stroke) line(draft.stroke.map(position), draft.color);
    placeThread(toLocal, width, height);
    line(shapeStroke(drawingTool, points), penColor);
    const outline = $('.hl');
    if (hover && (mode === 'comment' || mode === 'background') && hover.isConnected) {
      const rect = hover.getBoundingClientRect();
      const start = toLocal({ x: rect.left - 2, y: rect.top - 2 }), end = toLocal({ x: rect.right + 2, y: rect.bottom + 2 });
      outline.style.transform = 'translate(' + Math.round(start.x) + 'px,' + Math.round(start.y) + 'px)';
      outline.style.width = Math.round(end.x - start.x) + 'px';
      outline.style.height = Math.round(end.y - start.y) + 'px';
      const label = $('.hl-label');
      const tag = hover.tagName.toLowerCase();
      const cls = [...hover.classList].find(name => name.length < 28 && !/^(css|sc|jsx|emotion|svelte)-|[0-9a-f]{6,}/i.test(name));
      label.replaceChildren(document.createTextNode(tag + (hover.id && hover.id.length < 28 ? '#' + hover.id : cls ? '.' + cls : '') + ' '), create('small', '', Math.round(rect.width) + '×' + Math.round(rect.height)));
      label.classList.toggle('below', rect.top < 30);
      outline.hidden = false;
    } else {
      outline.hidden = true;
    }
  }

  const pointOf = event => ({ x: event.clientX, y: event.clientY });
  const viewport = () => ({ width: innerWidth, height: innerHeight });
  shield.onpointerdown = event => {
    if (!event.isTrusted || event.button !== 0 || !event.isPrimary) return;
    event.stopPropagation();
    if (mode === 'pen') {
      shield.setPointerCapture(event.pointerId);
      points = [pointOf(event)];
    }
  };
  shield.onpointermove = event => {
    if (!event.isTrusted) return;
    const { x, y } = pointOf(event);
    if (mode === 'comment' || mode === 'background') hover = mode === 'background' ? pickBackground(x, y) : pick(x, y);
    else if (points.length && points.length < 1199) points.push({ x, y });
    scheduleDraw();
  };
  shield.onpointerleave = () => { hover = null; scheduleDraw(); };
  shield.onpointercancel = () => { points = []; scheduleDraw(); };
  shield.onpointerup = event => {
    if (!event.isTrusted || event.button !== 0 || !event.isPrimary) return;
    event.stopPropagation();
    const point = pointOf(event);
    if (mode === 'comment' || mode === 'background') {
      const background = mode === 'background';
      const target = background ? pickBackground(point.x, point.y) : pick(point.x, point.y);
      const details = background ? identifyBackground(target) : identify(target);
      if (background && !details) return notify('Choose a visible page background.');
      // A blank click still records the surface under it, so a note about that area's
      // background or spacing can be acted on. The agent skips anything else.
      const surface = !background && !details ? identifyBackground(pickBackground(point.x, point.y)) : null;
      openDraft({ kind: mode, anchor: anchor(point), targets: details ? [details] : [], viewport: viewport(), ...(surface && { surface }) });
    } else if (mode === 'pen' && points.length) {
      points.push(point);
      if ((drawingTool === 'pen' && points.length < 3) || points.every(other => Math.hypot(other.x - point.x, other.y - point.y) < 6)) {
        points = [];
        scheduleDraw();
        return;
      }
      const drawing = drawShape(drawingTool, points);
      const matches = match(drawing.stroke, drawing.shape, pick, identify);
      openDraft({
        kind: drawing.shape.kind, anchor: anchor(drawing.marker || drawing.shape.tip || point),
        targets: matches.map(item => item.target), viewport: viewport(), stroke: drawing.stroke.map(anchor), color: penColor
      });
    }
  };

  function setAttachment(data) {
    if (!draft) return;
    draft.shot = data;
    const image = create('img', '');
    image.alt = 'Attached screenshot';
    image.src = data;
    const remove = create('button', '', 'Remove screenshot');
    remove.type = 'button';
    remove.onclick = () => {
      if (draft) delete draft.shot;
      $('.attachment').hidden = true;
    };
    $('.attachment').replaceChildren(image, remove);
    $('.attachment').hidden = false;
  }

  async function capture() {
    const currentDraft = draft;
    if (extension) {
      const data = await extension.capture();
      if (draft === currentDraft) setAttachment(data);
      return;
    }
    if (!navigator.mediaDevices?.getDisplayMedia) throw new Error('Use Attach image in this browser.');
    const stream = await navigator.mediaDevices.getDisplayMedia({ video: { displaySurface: 'browser' }, audio: false, preferCurrentTab: true });
    try {
      const video = document.createElement('video');
      video.srcObject = stream;
      await video.play();
      const frame = document.createElement('canvas');
      const scale = Math.min(1, 1800 / video.videoWidth);
      frame.width = Math.round(video.videoWidth * scale);
      frame.height = Math.round(video.videoHeight * scale);
      frame.getContext('2d').drawImage(video, 0, 0, frame.width, frame.height);
      if (draft === currentDraft) setAttachment(frame.toDataURL('image/jpeg', 0.82));
    } finally { stream.getTracks().forEach(track => track.stop()); }
  }

  async function operate(action, data = {}) {
    if (submitting) return;
    const startPage = page;
    submitting = true;
    renderControls();
    try {
      const result = await request(action, data);
      if (action === 'export') notify('Saved ' + result.path, true);
      if (action === 'undo') notify('Source restored.');
      if (action === 'clear' && page === startPage) {
        showClear(false);
        if (draft?.reply) cancelDraft();
        selected = '';
        renderThread();
        if (!inbox.hidden) btn('close').focus({ preventScroll: true });
        notify('Annotations cleared.');
      }
      const saved = action === 'notes' || action === 'reply';
      if (saved && page === startPage && !draftPaused) selected = result.id;
      await refresh();
      if (saved && page === startPage) {
        cancelDraft();
        if (!thread.hidden) btn('close-thread').focus({ preventScroll: true });
      }
    } catch (error) {
      notify(error.message);
    } finally {
      submitting = false;
      renderControls();
    }
  }

  // Keep typing inside Niro before the event reaches the page's shortcut listeners.
  for (const type of ['keydown', 'keypress', 'keyup']) {
    textarea.addEventListener(type, event => event.stopPropagation());
  }

  textarea.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing || !event.isTrusted) return;
    event.preventDefault();
    postDraft();
  });
  editor.onsubmit = event => {
    event.preventDefault();
    if (event.isTrusted) postDraft();
  };
  function postDraft() {
    if (!draft) return;
    const text = textarea.value.trim();
    if (!text) return notify('Write a note first.');
    void (draft.reply ? operate('reply', { id: draft.reply, text }) : operate('notes', { ...draft, text }));
  }
  $('input[type=file]').onchange = event => {
    const [file] = event.target.files;
    if (!file) return;
    if (!['image/png', 'image/jpeg'].includes(file.type) || file.size > 4_000_000) {
      event.target.value = '';
      return notify('Choose a PNG or JPEG image under 4 MB.');
    }
    const active = draft;
    const reader = new FileReader();
    reader.onload = () => { if (active === draft) setAttachment(reader.result); };
    reader.readAsDataURL(file);
    event.target.value = '';
  };

  function showMenu(open) {
    menu.hidden = !open;
    btn('menu').setAttribute('aria-expanded', String(open));
    if (open) menu.querySelector('button:not(:disabled)')?.focus();
  }

  function showPalette(open, focus = false) {
    palette.hidden = !open;
    btn('palette').setAttribute('aria-expanded', String(open));
    if (open && focus) palette.querySelector('[data-shape][aria-pressed="true"]')?.focus();
  }

  function showClear(open) {
    $('.clear-confirm').hidden = !open;
    if (open) btn('clear-cancel').focus({ preventScroll: true });
  }

  function setCollapsed(next) {
    if (next === collapsed) return;
    collapsed = next;
    toolbar.hidden = canvas.hidden = pins.hidden = toast.hidden = next;
    btn('expand').hidden = !next;
    if (next) {
      pauseThread();
      showMenu(false);
      showPalette(false);
      showInbox(false);
      modeTo('');
      btn('expand').focus();
    } else {
      btn('collapse').focus({ preventScroll: true });
    }
    renderNotes();
    renderThread();
  }

  function startTool(tool, force = false) {
    if (draft) return resumeDraft();
    const next = force || mode !== tool ? tool : '';
    if (next && !inbox.hidden && innerWidth < 1050) showInbox(false);
    dismissThread();
    modeTo(next);
  }


  const agentNames = { anthropic: 'Claude API', adapter: 'OpenAI-compatible', builtin: 'Claude Code', opencode: 'OpenCode', mcp: 'My agent (MCP)', none: 'Export only' };
  const agentPanel = $('.agent-panel');
  const agentChoices = [
    { group: 'Use an API key' },
    { id: 'anthropic', title: 'Claude API', text: 'Niro calls Claude directly. Cheapest per note: source is pre-located and edits are batched.' },
    { id: 'adapter', title: 'OpenAI-compatible API', text: 'OpenAI, OpenRouter, or a local Ollama model.' },
    { group: 'Use a coding agent on this machine' },
    { id: 'builtin', title: 'Claude Code', text: 'Runs your signed-in Claude Code, limited to Niro’s tools.', need: 'builtin' },
    { id: 'opencode', title: 'OpenCode', text: 'Runs OpenCode in this project.', need: 'opencode' },
    { id: 'mcp', title: 'My agent, through MCP', text: 'Your own harness pulls notes with niro_next and edits with its own tools.' },
    { group: 'No agent' },
    { id: 'none', title: 'Export only', text: 'Keep notes and export them as Markdown.' }
  ];

  async function openAgent() {
    agentPanel.hidden = false;
    agentPanel.querySelector('.msg').textContent = 'Loading…';
    try {
      agentInfo = await request('agent');
      agentDraft = { agent: agentInfo.agent, model: agentInfo.model || '', effort: agentInfo.effort || 'medium', preset: agentInfo.preset || 'openai', apiKey: '' };
      agentPanel.querySelector('.msg').textContent = '';
      renderAgent();
      agentPanel.querySelector('.choice[aria-checked="true"]')?.focus();
    } catch (error) {
      agentPanel.querySelector('.msg').textContent = error.message;
    }
  }

  function field(label, input) {
    const row = create(input.tagName === 'INPUT' ? 'label' : 'div', 'field-row');
    row.append(create('span', '', label), input);
    return row;
  }
  function textInput(key, placeholder, type = 'text') {
    const input = create('input', '');
    input.type = type;
    input.placeholder = placeholder;
    input.value = agentDraft[key] || '';
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.oninput = () => { agentDraft[key] = input.value; };
    return input;
  }
  function segmented(key, values, labels = values) {
    const wrap = create('div', 'segmented');
    for (const [index, value] of values.entries()) {
      const button = create('button', '', labels[index]);
      button.type = 'button';
      button.setAttribute('aria-pressed', String(agentDraft[key] === value));
      button.onclick = () => { agentDraft[key] = value; renderAgent(); };
      wrap.append(button);
    }
    return wrap;
  }

  function renderAgent() {
    const body = agentPanel.querySelector('.agent-body');
    const fieldsSlot = create('div', 'agent-fields');
    const info = agentInfo, chosen = agentDraft.agent;
    const items = [create('p', 'agent-lede', 'Pick who applies your notes. You can switch any time; notes already queued keep their agent.')];
    if (!info.git) {
      const warn = create('p', 'agent-warn');
      warn.append(document.createTextNode('This folder is not a Git checkout, so agents cannot edit it yet. Run '), create('code', '', 'git init'), document.createTextNode(' in the project, then restart Niro.'));
      items.push(warn);
    }
    for (const choice of agentChoices) {
      if (choice.group) { items.push(create('div', 'agent-group', choice.group)); continue; }
      const button = create('button', 'choice');
      button.type = 'button';
      button.setAttribute('role', 'radio');
      button.setAttribute('aria-checked', String(chosen === choice.id));
      const words = create('span', '');
      words.append(create('b', '', choice.title), create('small', '', choice.text));
      const missing = choice.need && !info.installed[choice.need];
      const tag = info.agent === choice.id ? create('span', 'tag ok', 'in use') : missing ? create('span', 'tag warn', 'not installed') : create('span', 'tag', '');
      button.append(create('span', 'dot'), words, tag);
      button.onclick = () => { agentDraft.agent = choice.id; renderAgent(); };
      items.push(button);
      if (chosen === choice.id) items.push(fieldsSlot);
    }
    body.replaceChildren(...items);
    const fields = fieldsSlot;
    if (chosen === 'anthropic') {
      fields.append(
        field('API key', textInput('apiKey', info.agent === 'anthropic' && info.hasKey ? 'Saved for this session' : 'Empty uses ant auth login', 'password')),
        field('Model', textInput('model', 'claude-opus-5-5')),
        field('Effort', segmented('effort', ['low', 'medium', 'high'])),
        create('p', '', 'The key stays in Niro’s memory until you stop it. It is never written to disk.'));
    } else if (chosen === 'adapter') {
      fields.append(
        field('Provider', segmented('preset', ['openai', 'openrouter', 'ollama'], ['OpenAI', 'OpenRouter', 'Ollama'])),
        field('Model', textInput('model', agentDraft.preset === 'ollama' ? 'qwen2.5-coder' : agentDraft.preset === 'openrouter' ? 'anthropic/claude-opus-5-5' : 'gpt-5')),
        ...(agentDraft.preset === 'ollama' ? [] : [field('API key', textInput('apiKey', info.agent === 'adapter' && info.hasKey ? 'Saved for this session' : 'Paste a key', 'password'))]),
        create('p', '', 'For any other endpoint, start Niro with niro --app.'));
    } else if (chosen === 'mcp') {
      const steps = create('p', '');
      steps.append(document.createTextNode('Claude Code: '), create('code', '', 'claude --plugin-dir <niro>/plugin'), document.createTextNode(', then run '), create('code', '', '/niro'), document.createTextNode('. Any other harness: add this MCP server and call niro_next in a loop.'));
      fields.append(steps, create('pre', '', JSON.stringify(info.mcp, null, 2)));
    } else if (chosen === 'builtin') {
      fields.append(field('Model', textInput('model', 'default from Claude Code')), create('p', '', 'Uses the account you signed in to Claude Code with. It can only read and edit this project through Niro.'));
    }
    const save = agentPanel.querySelector('[data-act="agent-save"]');
    save.disabled = (chosen !== 'none' && !info.git) || Boolean(agentChoices.find(choice => choice.id === chosen)?.need && !info.installed[chosen]);
    save.textContent = chosen === info.agent ? 'Save' : 'Use ' + agentNames[chosen];
  }

  async function saveAgent() {
    const msg = agentPanel.querySelector('.msg');
    msg.className = 'msg';
    msg.textContent = 'Saving…';
    try {
      const { agent, model, effort, preset, apiKey } = agentDraft;
      agentInfo = await request('agent', { agent, model, effort, preset, apiKey });
      agentDraft.apiKey = '';
      renderAgent();
      msg.className = 'msg ok';
      msg.textContent = 'Now using ' + agentNames[agentInfo.agent];
      void refresh();
      setTimeout(() => { if (msg.textContent.startsWith('Now using')) agentPanel.hidden = true; }, 900);
    } catch (error) {
      msg.className = 'msg err';
      msg.textContent = error.message;
    }
  }

  inbox.querySelector('.filters').onclick = event => {
    const button = event.target.closest('[data-filter]');
    if (!button) return;
    inboxFilter = button.dataset.filter;
    renderNotes();
  };

  function act(name) {
    if (name === 'comment' || name === 'pen') return startTool(name);
    if (name === 'background') {
      showMenu(false);
      return startTool(name);
    }
    if (name === 'inbox' || name === 'close') {
      showInbox(name === 'inbox' && inbox.hidden, true);
      if (inbox.hidden) btn('inbox').focus();
    } else if (name === 'tab-page' || name === 'tab-pending') {
      inboxTab = name === 'tab-page' ? 'page' : 'pending';
      approved = null;
      showClear(false);
      renderPending();
      if (inboxTab === 'pending') void refreshPending();
      else ++pendingVersion;
    } else if (name === 'approve-pending') {
      if (!btn('approve-pending').disabled) {
        approved = pendingState.notes.map(({ id, revision }) => ({ id, revision }));
        renderPending();
        btn('send-approved').focus({ preventScroll: true });
      }
    } else if (name === 'send-approved') {
      void sendApproved();
    } else if (name === 'clear') {
      showClear($('.clear-confirm').hidden);
    } else if (name === 'clear-cancel') {
      showClear(false);
      btn('clear').focus({ preventScroll: true });
    } else if (name === 'clear-confirm') {
      void operate('clear');
    } else if (name === 'palette') {
      showPalette(palette.hidden, true);
    } else if (name === 'resume-draft') {
      resumeDraft();
    } else if (name === 'close-thread') {
      closeThread();
    } else if (name === 'cancel') {
      if (submitting) return;
      if (draft?.reply) {
        cancelDraft();
        btn('close-thread').focus({ preventScroll: true });
      } else {
        closeThread();
      }
    } else if (name === 'menu') {
      showMenu(menu.hidden);
    } else if (name === 'collapse' || name === 'expand') {
      setCollapsed(name === 'collapse');
    } else if (name === 'attach') {
      $('input[type=file]').click();
    } else if (name === 'capture') {
      capture().catch(error => notify(error.message || 'Screenshot was cancelled.'));
    } else if (name === 'agent') {
      showMenu(false);
      void openAgent();
    } else if (name === 'agent-close') {
      agentPanel.hidden = true;
    } else if (name === 'agent-save') {
      void saveAgent();
    } else if (name === 'send-menu') {
      showMenu(false);
      void operate('send');
    } else if (name === 'export-menu') {
      showMenu(false);
      btn('menu').focus();
      void operate('export');
    } else {
      void operate(name);
    }
  }

  function dismissOutside() {
    dismissThread();
    showPalette(false);
    showMenu(false);
  }

  document.addEventListener('keydown', event => {
    if (!event.isTrusted || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || collapsed) return;
    const target = event.composedPath()[0];
    if (target?.isContentEditable || /^(input|textarea|select)$/i.test(target?.tagName || '')) return;
    const key = event.key.toLowerCase();
    if (key === 'escape' && (mode || !inbox.hidden || !menu.hidden || !agentPanel.hidden)) {
      if (mode) modeTo(''); else if (!agentPanel.hidden) agentPanel.hidden = true; else { showInbox(false); showMenu(false); }
    } else if (key === 'c' || key === 'p') {
      startTool(key === 'c' ? 'comment' : 'pen');
    } else if (key === 'i') {
      act('inbox');
    } else return;
    event.preventDefault();
  }, true);
  document.addEventListener('pointerdown', event => {
    if (event.isTrusted && !event.composedPath().includes(host)) dismissOutside();
  }, true);
  shadow.addEventListener('pointerdown', event => {
    if (!event.isTrusted) return;
    const path = event.composedPath();
    const control = event.target.closest('button');
    if (!path.includes(thread) && !control?.matches('.pin, .noteToggle')) dismissThread();
    if (!path.includes($('.pen-group'))) showPalette(false);
    if (!path.includes(menu) && control !== btn('menu')) showMenu(false);
  }, true);
  ui.addEventListener('click', event => {
    if (!event.isTrusted) return;
    const control = event.target.closest('button');
    if (control?.dataset.color) {
      penColor = control.dataset.color;
      showPalette(false);
      startTool('pen', true);
      if (!draft) btn('pen').focus({ preventScroll: true });
    } else if (control?.dataset.shape) {
      drawingTool = control.dataset.shape;
      showPalette(false);
      startTool('pen', true);
      if (!draft) btn('pen').focus({ preventScroll: true });
    } else if (control?.dataset.act) {
      act(control.dataset.act);
    }
  });
  window.addEventListener('scroll', scheduleDraw, { passive: true, capture: true });
  window.addEventListener('resize', scheduleDraw);
  window.visualViewport?.addEventListener('resize', scheduleDraw);
  window.visualViewport?.addEventListener('scroll', scheduleDraw);
  new ResizeObserver(scheduleDraw).observe(thread);
  window.addEventListener('popstate', refresh);
  extension?.onActivate(() => { setCollapsed(false); void refresh(); });
  watchDialogs(host, scheduleDraw);
  render();
  void refresh();
  connect();
  setInterval(() => {
    if (currentPage() !== page || (extension && (!inbox.hidden || view.running)) || (config && !socket)) void refresh();
  }, 1500);
})();
