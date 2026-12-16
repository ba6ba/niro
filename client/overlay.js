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
    .brand { width: 22px; height: 32px; display: grid; place-items: center; color: var(--faint); }
    .brand .i { width: 12px; height: 12px; stroke-width: 2; }
    .launcher { width: 36px; height: 36px; padding: 0; justify-content: center; }
    .launcher .brand { color: var(--fg); }
    .launcher:hover { background: var(--hover); }
    .tool { position: relative; height: 32px; min-width: 32px; border-radius: 4px; display: inline-flex; align-items: center; justify-content: center; gap: 6px; padding: 0 7px; color: var(--sub); transition: background .1s, color .1s; }
    .tool .i { width: 18px; height: 18px; }
    .tool:hover:not(:disabled) { background: var(--hover); color: var(--fg); }
    .tool[aria-pressed="true"] { background: var(--accent); color: var(--on-accent); }
    .tool[aria-pressed="true"] .i { stroke-width: 1.7; }
    .tool[aria-expanded="true"] { background: var(--active); color: var(--fg); }
    .toolbar .separator { width: 1px; height: 18px; background: var(--edge); margin: 0 3px; flex: none; }
    .count:empty { display: none; }
    .tool[data-act="inbox"] .count { position: absolute; top: 1px; right: 0; min-width: 14px; height: 14px; padding: 0 3px; border-radius: 3px; background: var(--accent); color: var(--on-accent); font: 700 9.5px/14px var(--font); text-align: center; box-shadow: 0 0 0 2px var(--bg); }
    .send { padding: 0 10px 0 8px; font-weight: 700; }
    .toolbar .send:not(:disabled) { background: var(--accent); color: var(--on-accent); }
    .toolbar .send:not(:disabled):hover { background: #fff; }
    .send .i { width: 15px; height: 15px; stroke-width: 2; }
    .send-count { font: 700 11px var(--font); opacity: .7; }
    .pen-group { display: flex; position: relative; align-items: center; }
    .tool[data-act="pen"] { padding-right: 4px; }
    .tool[data-act="pen"] .swatch { width: 7px; height: 7px; margin-left: -4px; align-self: flex-end; margin-bottom: 7px; }
    .tool[data-act="palette"] { min-width: 16px; width: 16px; padding: 0; margin-left: -2px; }
    .chevron { width: 5px; height: 5px; border-right: 1.5px solid currentColor; border-bottom: 1.5px solid currentColor; transform: translateY(-1px) rotate(45deg); }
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
    .inbox h2, .inbox p, .thread h2 { margin: 0; }
    .inbox-title { flex: 1; display: flex; align-items: baseline; gap: 8px; min-width: 0; }
    .inbox h2 { font-size: 13.5px; font-weight: 700; }
    .inbox .page-count { color: var(--faint); font-size: 12px; }
    .inbox-tabs { display: flex; padding: 0 6px; gap: 2px; border-bottom: 1px solid var(--rule); }
    .inbox-tabs button { height: 32px; padding: 0 8px; border-radius: 0; border-bottom: 2px solid transparent; color: var(--faint); }
    .inbox-tabs button:hover { color: var(--fg); }
    .inbox-tabs button[aria-pressed="true"] { color: var(--fg); border-bottom-color: var(--accent); }
    .page-context { display: flex; align-items: baseline; gap: 8px; padding: 10px 12px 4px; color: var(--faint); font-size: 12px; }
    .site { min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-family: var(--mono); font-size: 11.5px; }
    .notes { flex: 1; overflow: auto; padding: 0 0 4px; min-height: 0; overscroll-behavior: contain; scrollbar-width: thin; scrollbar-color: #3a3a3a transparent; }
    .empty { padding: 18px 12px 20px; color: var(--sub); line-height: 1.6; }
    .empty strong { display: block; color: var(--fg); font-weight: 700; }
    .note { border: 0; }
    .noteToggle { width: 100%; display: flex; flex-direction: column; gap: 1px; padding: 7px 12px; text-align: left; transition: background .1s; border-radius: 0; }
    .noteToggle:hover, .note.selected .noteToggle { background: var(--hover); }
    .noteToggle .metadata { margin: 0 0 0 30px; }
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
    .footer [data-act="clear"] { margin-left: auto; }
    .footer [data-act="clear"]:hover:not(:disabled) { color: var(--err); }
    .pending-actions p { width: 100%; color: var(--faint); font-size: 12px; }
    .clear-confirm { padding: 8px 6px 8px 12px; border-top: 1px solid var(--edge); color: var(--err); font-size: 12.5px; }
    .clear-confirm .actions { justify-content: flex-end; margin-top: 6px; }
    .clear-confirm [data-act="clear-confirm"] { background: var(--err); color: var(--on-accent); font-weight: 700; }
    .status { color: var(--faint); font-size: 12px; padding: 0 12px 8px; overflow-wrap: anywhere; }
    .status:empty { display: none; }

    /* Thread and composer */
    .thread { position: absolute; z-index: 5; display: flex; flex-direction: column; width: 344px; max-height: min(520px, calc(100vh - 24px)); pointer-events: auto; overflow: hidden; }
    .thread header { display: flex; align-items: center; gap: 10px; padding: 6px 6px 6px 12px; border-bottom: 1px solid var(--edge); }
    .thread h2 { flex: 1; min-width: 0; font-size: 12px; font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .thread.composing header { display: none; }
    .thread-body { overflow: auto; min-height: 0; overscroll-behavior: contain; scrollbar-width: thin; scrollbar-color: #3a3a3a transparent; }
    .noteMore { padding: 2px 12px 0; }
    .messages p { margin: 0; padding: 9px 0; white-space: pre-wrap; overflow-wrap: anywhere; }
    .messages p + p { border-top: 1px solid var(--rule); }
    .noteMore .metadata { white-space: normal; padding: 1px 0; }
    .noteMore .chip { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 700; color: var(--fg); margin: 2px 0 4px; }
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
    .pin { position: absolute; display: grid; place-items: center; width: 22px; min-width: 22px; height: 22px; padding: 0 3px; font: 700 11.5px/1 var(--font); color: #fff; background: var(--on-accent); border: 1.5px solid #fff; outline: 1px solid rgba(0,0,0,.7); border-radius: 0; pointer-events: auto; transform: translate(-50%, -50%); transition: background .1s, color .1s; }
    .pin:hover:not(:disabled), .pin[aria-current="true"] { background: #fff; color: var(--on-accent); }
    .pin[aria-current="true"] { outline: 2px solid #000; }
    .pin.addressed { color: var(--ok); background: #2a2a2a; font-size: 13px; }
    .pin .spinner { width: 11px; height: 11px; }
    .shield:not([hidden]) ~ .pins .pin { pointer-events: none; }
    .draft-pin { border-style: dashed; }
    .spinner { display: block; width: 11px; height: 11px; border: 1.5px solid currentColor; border-right-color: transparent; border-bottom-color: transparent; border-radius: 50%; animation: niro-spin .8s linear infinite; }

    /* Tips, toasts, menu */
    .tip, .toast { position: absolute; z-index: 6; left: 50%; transform: translateX(-50%); max-width: calc(100vw - 24px); padding: 6px 10px; font-size: 12.5px; pointer-events: none; }
    .tip { bottom: 66px; color: var(--sub); white-space: nowrap; }
    .toast { bottom: 104px; overflow-wrap: anywhere; pointer-events: auto; }
    .toast:empty, .tip:empty { display: none; }
    .menu { position: absolute; right: 0; bottom: calc(100% + 8px); display: grid; width: 240px; padding: 4px 0; }
    .menu button { width: 100%; height: auto; padding: 7px 12px; border-radius: 0; color: var(--fg); font-weight: 400; text-align: left; }
    .menu button[aria-pressed="true"] { color: var(--fg); background: var(--active); }

    @keyframes niro-in { from { opacity: 0; } }
    @keyframes niro-spin { to { transform: rotate(360deg); } }
    @keyframes niro-blink { 50% { opacity: .25; } }
    @media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation-duration: 1ms !important; animation-iteration-count: 1 !important; transition-duration: 1ms !important; } }
    @media (max-width: 590px) {
      .toolbar, .launcher { bottom: max(10px, env(safe-area-inset-bottom)); }
      .send-label { display: none; }
      .inbox { right: 8px; width: calc(100vw - 16px); bottom: 60px; }
      .tip { bottom: 56px; }
      .toast { bottom: 92px; }
    }
    @media (forced-colors: active) { .inbox, .thread, .toolbar, .menu { border: 1px solid CanvasText; } }
  `;
  const ui = document.createElement('div');
  ui.className = 'ui';
  ui.innerHTML = `
    <div class="shield" hidden></div><canvas aria-hidden="true"></canvas><div class="pins"><button type="button" class="pin draft-pin" data-act="resume-draft" aria-label="Resume draft" hidden></button><div class="saved-pins"></div></div>
    <section class="inbox" aria-labelledby="niro-inbox" hidden>
      <header><div class="inbox-title"><h2 id="niro-inbox">Annotations</h2><span class="page-count"></span></div><button type="button" class="icon-btn" data-act="close" aria-label="Close inbox" title="Close">${icon('x')}</button></header>
      <div class="inbox-tabs" role="group" aria-label="Annotation views">
        <button type="button" data-act="tab-page" aria-pressed="true">This page</button>
        <button type="button" data-act="tab-pending" aria-pressed="false">All pending</button>
      </div>
      <div class="page-context"><span class="site"></span></div>
      <div class="notes" aria-label="Page notes"></div>
      <section class="clear-confirm" aria-label="Confirm clearing annotations" hidden>
        <p></p><div class="actions"><button type="button" data-act="clear-cancel">Cancel</button><button type="button" data-act="clear-confirm">Clear annotations</button></div>
      </section>
      <div class="footer"><button data-act="export">Export</button><button data-act="undo">Undo</button><button data-act="clear">Clear all</button></div>
      <div class="notes pending-notes" aria-label="Pending annotations" hidden></div>
      <div class="footer pending-actions" hidden>
        <p class="pending-status" role="status"></p>
        <button type="button" data-act="approve-pending" disabled>Approve all</button>
        <button type="button" class="primary" data-act="send-approved" disabled>Send approved</button>
      </div>
      <div class="status" id="niro-status" role="status"></div>
    </section>
    <section class="thread" id="niro-thread" aria-labelledby="niro-thread-title" hidden>
      <header><h2 id="niro-thread-title"></h2><button type="button" class="icon-btn" data-act="close-thread" aria-label="Close thread" title="Close">${icon('x')}</button></header>
      <div class="thread-body">
        <div class="thread-details"></div>
        <form class="editor" hidden>
          <p class="metadata"></p>
          <textarea name="note" aria-label="Note" maxlength="3000" placeholder="What should change?" required></textarea>
          <div class="attachment" hidden></div>
          <div class="actions">
            <button type="button" class="icon-btn" data-act="capture" aria-label="Attach a screenshot" title="Screenshot">${icon('camera')}</button>
            <button type="button" class="icon-btn" data-act="attach" aria-label="Attach an image" title="Attach image">${icon('image')}</button>
            <input type="file" accept="image/png,image/jpeg" hidden>
            <span class="hint"><span class="kbd">↵</span>post</span>
            <span class="spacer"></span>
            <button type="button" data-act="cancel">Cancel</button>
            <button class="primary" type="submit">Post</button>
          </div>
        </form>
      </div>
    </section>
    <div class="tip" role="status"></div>
    <div class="toast" role="status"></div>
    <button type="button" class="launcher" data-act="expand" aria-label="Expand Niro" aria-controls="niro-toolbar" aria-expanded="false" hidden>
      <span class="brand" aria-hidden="true">${icon('mark')}</span>
    </button>
    <nav class="toolbar" id="niro-toolbar" aria-label="Niro annotation tools">
      <span class="brand" aria-hidden="true">${icon('mark')}</span>
      <button type="button" class="tool" data-act="comment" aria-pressed="false" aria-label="Comment" title="Comment">${icon('comment')}</button>
      <div class="pen-group">
        <button type="button" class="tool" data-act="pen" aria-pressed="false" aria-label="Draw in white" title="Draw in white">${icon('pen')}<span class="swatch" aria-hidden="true"></span></button>
        <button type="button" class="tool" data-act="palette" aria-expanded="false" aria-controls="niro-palette" aria-label="Drawing tools and colors" title="Drawing tools and colors"><span class="chevron" aria-hidden="true"></span></button>
        <div class="palette" id="niro-palette" aria-label="Drawing options" hidden>
          <div class="palette-row palette-shapes" role="group" aria-label="Drawing tools">
            <button type="button" class="tool" data-shape="pen">Pen</button>
            <button type="button" class="tool" data-shape="circle">Circle</button>
            <button type="button" class="tool" data-shape="arrow">Arrow</button>
          </div>
          <div class="palette-row palette-colors" role="group" aria-label="Drawing colors"></div>
        </div>
      </div>
      <button type="button" class="tool" data-act="inbox" aria-label="Inbox" title="Inbox" aria-pressed="false">${icon('inbox')}<span class="count" aria-hidden="true"></span></button>
      <span class="separator" aria-hidden="true"></span>
      <button type="button" class="tool primary send" data-act="send" aria-label="Send" disabled><span class="send-label" aria-hidden="true">Send</span><span class="send-count count" aria-hidden="true"></span>${icon('send')}</button>
      <button type="button" class="tool" data-act="menu" aria-label="More options" title="More options" aria-expanded="false">${icon('more')}</button>
      <button type="button" class="tool" data-act="collapse" aria-label="Collapse Niro" title="Collapse Niro">${icon('minus')}</button>
      <div class="menu" hidden><button data-act="background" aria-pressed="false">Select background</button><button data-act="export-menu">Export notes as Markdown</button></div>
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
  const inks = { red: '#ff5c68', blue: '#5596ff', yellow: '#ffd44d', white: '#fff' };
  const savedPins = $('.saved-pins'), draftPin = $('.draft-pin');
  const view = { notes: [], undo: false, running: false, canRun: false };
  let mode = '', page = '', selected = '', draft, points = [], hover, socket, refreshId = 0, toastTimer, drawnFrame;
  let status = 'Connecting…';
  let submitting = false;
  let collapsed = false, draftPaused = false, drawingTool = 'pen', penColor = 'white', renderedThread;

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
    btn('pen').querySelector('.swatch').style.setProperty('--ink', inks[penColor]);
    btn('pen').title = drawingTool === 'pen' ? 'Draw in ' + penColor : 'Draw ' + drawingTool + ' in ' + penColor;
    btn('pen').setAttribute('aria-label', btn('pen').title);
    for (const swatch of palette.querySelectorAll('[data-color]')) swatch.setAttribute('aria-pressed', String(swatch.dataset.color === penColor));
    for (const tool of palette.querySelectorAll('[data-shape]')) tool.setAttribute('aria-pressed', String(tool.dataset.shape === drawingTool));
    const total = view.notes.length;
    $('.tool[data-act="inbox"] .count').textContent = total || '';
    $('.page-count').textContent = total + (total === 1 ? ' note' : ' notes');
    $('.site').textContent = viewName();
    $('.status').textContent = status;
    const drawingHint = { pen: 'Draw on the page', circle: 'Drag from corner to corner to draw a circle', arrow: 'Drag toward the target to draw an arrow' };
    $('.tip').textContent = mode === 'comment' ? 'Click an element to add a comment'
      : mode === 'background' ? 'Click the page or section background'
      : mode === 'pen' ? drawingHint[drawingTool] : '';
    const count = view.notes.filter(note => note.sendable).length;
    const send = btn('send');
    const label = view.running ? 'Agent working' : count ? 'Send ' + count + (count === 1 ? ' note' : ' notes') : 'Send';
    send.disabled = !view.canRun || !count || view.running || submitting;
    send.title = !view.canRun ? status : !count && !view.running ? 'Save a note to send' : label;
    send.setAttribute('aria-label', label);
    $('.send-label').textContent = view.running ? 'Sending' : 'Send';
    $('.send-count').textContent = !view.running && count ? count : '';
    if (view.canRun && !view.running && !count && !submitting) $('.status').textContent = status + ' · Save a note to send';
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
    $('#niro-thread-title').textContent = title;
    scheduleDraw();
  }

  function renderNotes() {
    const active = shadow.activeElement;
    const focusedId = active?.closest('.note, .saved-pins .pin')?.dataset.id;
    notes.replaceChildren();
    savedPins.replaceChildren();
    if (!view.notes.length) {
      const empty = create('div', 'empty');
      empty.append(create('strong', '', 'No annotations yet'), create('span', '', 'Use Comment to pin a note or Pen to mark an area.'));
      notes.append(empty);
    }
    for (const note of view.notes) {
      const addressed = note.reviewState !== 'open';
      const marker = addressed ? '✓' : String(note.number);
      const label = addressed ? note.reviewState : note.working ? 'agent working' : note.status === 'running' ? 'waiting for batch' : note.status;
      const title = note.thread[0].text;
      const card = create('article', 'note' + (selected === note.id ? ' selected' : ''));
      card.dataset.id = note.id;
      card.dataset.state = addressed ? note.reviewState : note.working ? 'running' : note.status;
      const open = create('button', 'noteToggle');
      open.type = 'button';
      open.setAttribute('aria-expanded', String(selected === note.id));
      open.setAttribute('aria-controls', 'niro-thread');
      const row = create('span', 'noteTitle');
      const badge = create('span', 'number', note.working ? '' : marker);
      if (note.working) badge.append(create('span', 'spinner'));
      if (addressed) badge.title = 'Note ' + note.number;
      row.append(badge, create('strong', '', title.length > 110 ? title.slice(0, 107) + '…' : title));
      open.append(row, create('span', 'metadata', label + ' · ' + note.kind + ' · ' + (note.targets[0]?.selector || (note.surface ? 'blank · ' + note.surface.selector : 'blank'))));
      open.onclick = () => selectNote(note.id, true);
      card.append(open);
      notes.append(card);
      if (note.reviewState === 'resolved') continue;
      const pin = create('button', addressed ? 'pin addressed' : 'pin', note.working ? '' : marker);
      if (note.working) {
        pin.append(create('span', 'spinner'));
        pin.setAttribute('aria-busy', 'true');
      }
      pin.dataset.id = note.id;
      pin.title = title;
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
    target.replaceChildren(create('b', '', label));
    target.title = label;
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

  function line(stroke, color) {
    if (!stroke.length) return;
    ctx.beginPath();
    ctx.moveTo(stroke[0].x, stroke[0].y);
    for (const point of stroke.slice(1)) ctx.lineTo(point.x, point.y);
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.strokeStyle = '#111';
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.strokeStyle = inks[color] ?? inks.white;
    ctx.lineWidth = 2;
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
    if (hover && (mode === 'comment' || mode === 'background') && hover.isConnected) {
      const rect = hover.getBoundingClientRect();
      ctx.fillStyle = '#dfdfdf25';
      ctx.strokeStyle = '#eee';
      ctx.lineWidth = 1.5;
      ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
      ctx.strokeRect(rect.x, rect.y, rect.width, rect.height);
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
