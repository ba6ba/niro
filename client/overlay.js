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
  const style = document.createElement('style');
  if (script?.nonce) style.nonce = script.nonce;
  style.textContent = `
    :host { all: initial !important; position: fixed !important; inset: 0 !important; z-index: 2147483647 !important; pointer-events: none !important; color-scheme: dark; }
    * { box-sizing: border-box; }
    .ui {
      --bg: #111111; --raised: #191919; --hover: #1e1e1e; --active: #262626;
      --edge: #2e2e2e; --edge-strong: #4a4a4a; --rule: #242424;
      --fg: #ededed; --sub: #a3a3a3; --faint: #7c7c7c;
      --accent: #f2f2f2; --on-accent: #0b0b0b;
      --ok: #3dd68c; --warn: #f5b841; --err: #ff6369; --info: #70b8ff;
      --r: 6px; --r-sm: 4px;
      --mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      color: var(--fg); font: 13px/1.5 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
      -webkit-font-smoothing: antialiased;
    }
    button, textarea { font: inherit; }
    button { border: 1px solid transparent; background: transparent; color: var(--fg); border-radius: var(--r-sm); cursor: pointer; padding: 6px 10px; transition: background-color .12s, border-color .12s, color .12s; }
    button:hover:not(:disabled) { background: var(--hover); }
    button:focus-visible, textarea:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
    button:disabled { color: var(--faint); cursor: default; }
    button.primary { background: var(--accent); color: var(--on-accent); font-weight: 600; min-height: 30px; padding: 0 14px; }
    button.primary:hover:not(:disabled) { background: #fff; }
    button.primary:disabled { background: var(--active); color: var(--faint); border-color: var(--edge); }
    [hidden] { display: none !important; }
    .toolbar, .launcher { position: absolute; z-index: 7; left: 50%; bottom: max(18px, env(safe-area-inset-bottom)); transform: translateX(-50%); display: flex; align-items: center; gap: 4px; white-space: nowrap; background: var(--bg); border: 1px solid var(--edge-strong); border-radius: var(--r); padding: 5px; pointer-events: auto; }
    .brand { display: grid; place-items: center; flex: 0 0 28px; width: 28px; height: 28px; margin: 0 2px; border: 1px solid var(--edge-strong); border-radius: var(--r-sm); background: transparent; color: var(--fg); font: 700 15px/1 ui-sans-serif, system-ui, sans-serif; }
    .launcher { min-height: 40px; padding: 5px 10px 5px 5px; gap: 6px; }
    .launcher:hover:not(:disabled) { border-color: #6a6a6a; background: var(--raised); }
    .tool { display: inline-flex; place-items: center; justify-content: center; gap: 6px; min-width: 34px; min-height: 34px; padding: 4px 8px; border-radius: var(--r-sm); color: var(--sub); }
    .tool:hover:not(:disabled) { background: var(--hover); color: var(--fg); }
    .tool[aria-pressed="true"], .tool[aria-expanded="true"] { background: var(--accent); color: var(--on-accent); }
    .toolbar .separator { border-left: 1px solid var(--edge); height: 20px; margin: 0 3px; }
    .count { color: inherit; font: 600 11px var(--mono); }
    .count:empty { display: none; }
    .bubble-icon { position: relative; width: 15px; height: 12px; border: 1.5px solid currentColor; border-radius: 4px; }
    .bubble-icon::after { position: absolute; content: ""; width: 4px; height: 4px; left: 2px; bottom: -3px; background: inherit; border-left: 1.5px solid currentColor; border-bottom: 1.5px solid currentColor; transform: skewY(-36deg); }
    .inbox-icon { width: 15px; height: 12px; border: 1.5px solid currentColor; border-top-width: 3px; border-radius: 2px; }
    .send-icon { width: 15px; height: 15px; background: currentColor; clip-path: polygon(0 40%, 100% 0, 72% 100%, 42% 61%, 77% 24%, 33% 54%); }
    .send { min-width: 72px; padding-inline: 12px; }
    .toolbar .send:not(:disabled) { background: var(--accent); color: var(--on-accent); font-weight: 600; }
    .toolbar .send:not(:disabled):hover { background: #fff; }
    .pen-group { display: flex; position: relative; align-items: center; }
    .pen-group > .tool:first-child { border-top-right-radius: 0; border-bottom-right-radius: 0; }
    .pen-group > .tool:nth-child(2) { min-width: 22px; padding-inline: 4px; border-top-left-radius: 0; border-bottom-left-radius: 0; }
    .chevron { width: 6px; height: 6px; border-right: 1.5px solid currentColor; border-bottom: 1.5px solid currentColor; transform: translateY(-1px) rotate(45deg); }
    .swatch { display: block; width: 14px; height: 14px; border: 1px solid #ffffff55; border-radius: 50%; background: var(--ink, #fff); }
    .palette-row { display: flex; gap: 4px; }
    .palette-row + .palette-row { border-top: 1px solid var(--rule); padding-top: 6px; }
    .palette-shapes .tool { padding-inline: 10px; }
    .palette { position: absolute; bottom: calc(100% + 10px); left: 0; display: grid; gap: 6px; border: 1px solid var(--edge-strong); border-radius: var(--r); padding: 6px; background: var(--bg); }
    [data-act="menu"], [data-act="collapse"] { font-size: 17px; line-height: 1; }
    .inbox { position: absolute; z-index: 4; right: 16px; top: 16px; bottom: 80px; width: min(360px, calc(100vw - 32px)); max-height: 720px; display: flex; flex-direction: column; pointer-events: auto; background: var(--bg); border: 1px solid var(--edge-strong); border-radius: var(--r); overflow: hidden; }
    .inbox header { display: flex; min-height: 52px; align-items: center; justify-content: space-between; padding: 0 8px 0 16px; border-bottom: 1px solid var(--rule); }
    .inbox h2, .inbox p, .thread h2 { margin: 0; }
    .inbox-title { display: flex; align-items: center; gap: 10px; color: var(--sub); }
    .inbox h2 { font-size: 14px; font-weight: 600; color: var(--fg); }
    .inbox [data-act="close"], .thread [data-act="close-thread"] { font-size: 18px; line-height: 1; width: 32px; height: 32px; padding: 0; color: var(--sub); }
    .inbox [data-act="close"]:hover, .thread [data-act="close-thread"]:hover { color: var(--fg); }
    .inbox-tabs { display: flex; gap: 4px; padding: 8px 12px; border-bottom: 1px solid var(--rule); }
    .inbox-tabs button { flex: 1; color: var(--sub); border-color: var(--edge); }
    .inbox-tabs button[aria-pressed="true"] { background: var(--active); border-color: var(--edge-strong); color: var(--fg); font-weight: 600; }
    .pending-page { padding: 10px 4px; }
    .pending-page h3 { font: 11px/1.6 var(--mono); color: var(--sub); overflow-wrap: anywhere; margin: 0 0 6px; }
    .pending-page ol { margin: 0; padding: 0; list-style: none; }
    .pending-page li { border-bottom: 1px solid var(--rule); padding: 10px 4px; }
    .pending-page li p { white-space: pre-wrap; overflow-wrap: anywhere; margin-top: 4px; }
    .pending-actions { justify-content: space-between; gap: 8px; }
    .pending-actions p { width: 100%; color: var(--sub); font-size: 12px; }
    .page-context { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 10px 16px; border-bottom: 1px solid var(--rule); color: var(--faint); font: 11px/1.4 var(--mono); }
    .site { min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .page-count { flex-shrink: 0; color: var(--sub); }
    .notes { flex: 1; overflow: auto; padding: 6px 8px; min-height: 0; }
    .empty { padding: 20px 8px; color: var(--sub); }
    .empty strong { display: block; color: var(--fg); font-weight: 600; margin-bottom: 6px; }
    .note { border: 1px solid transparent; border-bottom-color: var(--rule); border-radius: var(--r-sm); margin-bottom: 2px; }
    .note.selected { border-color: var(--edge-strong); background: var(--raised); }
    .noteToggle { display: grid; gap: 4px; width: 100%; text-align: left; padding: 12px 10px; border-radius: var(--r-sm); }
    .noteToggle .metadata { margin: 0 0 0 32px; }
    .noteToggle:focus-visible { outline-offset: -3px; }
    .noteTitle { display: flex; align-items: flex-start; gap: 10px; }
    .number { display: grid; place-items: center; flex: 0 0 22px; width: 22px; min-height: 22px; border: 1px solid var(--edge-strong); border-radius: var(--r-sm); color: var(--fg); font: 600 11px/1 var(--mono); }
    .noteTitle strong { flex: 1; align-self: center; font-weight: 500; overflow-wrap: anywhere; }
    .metadata { color: var(--faint); display: block; font: 11px/1.6 var(--mono); margin-top: 6px; overflow-wrap: anywhere; }
    .thread { position: absolute; z-index: 5; display: flex; flex-direction: column; width: 360px; pointer-events: auto; background: var(--bg); border: 1px solid var(--edge-strong); border-radius: var(--r); }
    .thread header { display: flex; flex-shrink: 0; align-items: center; justify-content: space-between; min-height: 46px; gap: 8px; padding: 0 8px 0 16px; border-bottom: 1px solid var(--rule); }
    .thread h2 { font-size: 13px; font-weight: 600; }
    .thread-body { overflow: auto; min-height: 0; overscroll-behavior: contain; }
    .thread[data-side]::before { content: ""; position: absolute; z-index: -1; top: var(--tail-y); width: 8px; height: 8px; background: var(--bg); border: solid var(--edge-strong); border-width: 0 0 1px 1px; transform: translateY(-50%) rotate(45deg); pointer-events: none; }
    .thread[data-side="right"]::before { left: -5px; }
    .thread[data-side="left"]::before { right: -5px; transform: translateY(-50%) rotate(225deg); }
    .noteMore { padding: 4px 16px 14px; }
    .noteMore p { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
    .messages p { padding: 12px 0; line-height: 1.55; }
    .messages p + p { border-top: 1px solid var(--rule); }
    .noteMore p.summary { margin-top: 8px; color: var(--sub); }
    .noteMore img, .attachment img { width: 100%; max-height: 140px; object-fit: contain; display: block; border: 1px solid var(--edge); border-radius: var(--r-sm); margin: 10px 0; background: #0b0b0b; }
    .editor { padding: 14px 16px 16px; }
    .thread-details:not(:empty) + .editor { border-top: 1px solid var(--rule); background: var(--raised); }
    .noteMore .actions { justify-content: flex-end; }
    .thread-body:has(.editor:not([hidden])) .noteMore > .actions { display: none; }
    .editor .metadata { width: fit-content; max-width: 100%; margin: 0 0 10px; padding: 3px 8px; border: 1px solid var(--edge); border-radius: var(--r-sm); color: var(--sub); }
    textarea { display: block; background: #0b0b0b; color: var(--fg); border: 1px solid var(--edge-strong); border-radius: var(--r-sm); resize: vertical; min-height: 84px; width: 100%; padding: 10px 12px; line-height: 1.5; }
    textarea::placeholder { color: var(--faint); }
    textarea:focus-visible { outline: none; border-color: var(--accent); }
    .actions, .footer { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    .actions { margin-top: 12px; }
    .actions button:not(.primary) { color: var(--sub); }
    .actions button:not(.primary):hover:not(:disabled) { color: var(--fg); }
    .actions .primary { margin-left: auto; }
    .footer { padding: 10px 12px; border-top: 1px solid var(--rule); }
    .footer [data-act="clear"] { margin-left: auto; color: var(--err); }
    .clear-confirm { padding: 14px 16px; border-top: 1px solid var(--edge-strong); background: var(--raised); }
    .clear-confirm .actions { justify-content: flex-end; }
    .clear-confirm [data-act="clear-confirm"] { background: var(--err); color: var(--on-accent); font-weight: 600; }
    .status { color: var(--sub); font-size: 12px; padding: 0 16px 12px; overflow-wrap: anywhere; }
    .status:empty { display: none; }
    .shield, canvas, .pins { position: absolute; inset: 0; }
    .shield { z-index: 1; pointer-events: auto; touch-action: none; cursor: crosshair; }
    canvas { pointer-events: none; z-index: 2; width: 100%; height: 100%; }
    .pins { pointer-events: none; z-index: 3; }
    .pin { position: absolute; display: grid; place-items: center; padding: 0 6px; font: 700 11px var(--mono); color: var(--on-accent); background: var(--accent); border: 1px solid var(--on-accent); pointer-events: auto; border-radius: var(--r-sm); height: 24px; min-width: 24px; transform: translate(-50%, -50%); box-shadow: 0 0 0 1.5px var(--accent); }
    .pin:hover:not(:disabled), .pin[aria-current="true"] { background: #fff; box-shadow: 0 0 0 2px var(--on-accent), 0 0 0 3.5px #fff; }
    .pin.addressed { font-size: 15px; color: var(--ok); background: var(--bg); border-color: var(--ok); box-shadow: none; }
    .shield:not([hidden]) ~ .pins .pin { pointer-events: none; }
    .draft-pin { opacity: .9; }
    .spinner { display: block; width: 13px; height: 13px; border: 2px solid currentColor; border-right-color: transparent; border-radius: 50%; animation: spin .75s linear infinite; }
    @keyframes spin { to { transform: rotate(360deg); } }
    @media (prefers-reduced-motion: reduce) { .spinner { animation: none; } button { transition: none; } }
    .tip, .toast { position: absolute; z-index: 6; left: 50%; transform: translateX(-50%); max-width: calc(100vw - 24px); text-align: center; border: 1px solid var(--edge-strong); border-radius: var(--r-sm); padding: 8px 12px; background: var(--bg); font-size: 12px; }
    .tip { bottom: 74px; color: var(--sub); }
    .toast { bottom: 116px; overflow-wrap: anywhere; }
    .toast:empty, .tip:empty { display: none; }
    .menu { position: absolute; right: 0; bottom: calc(100% + 10px); display: grid; min-width: 210px; border: 1px solid var(--edge-strong); background: var(--bg); padding: 5px; border-radius: var(--r); }
    .menu button { text-align: left; padding: 8px 10px; }
    @media (max-width: 590px) {
      .toolbar, .launcher { bottom: max(10px, env(safe-area-inset-bottom)); gap: 2px; }
      .tool { min-width: 30px; padding-inline: 5px; }
      .brand { margin-inline: 2px; }
      .send { min-width: 34px; }
      .send-label { display: none; }
      .inbox { right: 8px; top: 8px; width: min(360px, calc(100vw - 16px)); bottom: 66px; }
      .tip { bottom: 62px; }
      .toast { bottom: 100px; }
    }
  `;
  const ui = document.createElement('div');
  ui.className = 'ui';
  ui.innerHTML = `
    <div class="shield" hidden></div><canvas aria-hidden="true"></canvas><div class="pins"><button type="button" class="pin draft-pin" data-act="resume-draft" aria-label="Resume draft" hidden>+</button><div class="saved-pins"></div></div>
    <section class="inbox" aria-labelledby="niro-inbox" hidden>
      <header><div class="inbox-title"><span class="inbox-icon" aria-hidden="true"></span><h2 id="niro-inbox">Annotations</h2></div><button data-act="close" aria-label="Close inbox">×</button></header>
      <div class="inbox-tabs" role="group" aria-label="Annotation views">
        <button type="button" data-act="tab-page" aria-pressed="true">This page</button>
        <button type="button" data-act="tab-pending" aria-pressed="false">All pending</button>
      </div>
      <div class="page-context"><span class="site"></span><span class="page-count"></span></div>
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
      <header><h2 id="niro-thread-title"></h2><button type="button" data-act="close-thread" aria-label="Close thread">×</button></header>
      <div class="thread-body">
        <div class="thread-details"></div>
        <form class="editor" hidden>
          <p class="metadata"></p>
          <textarea name="note" aria-label="Note" maxlength="3000" placeholder="What should change?" required></textarea>
          <div class="attachment" hidden></div>
          <div class="actions">
            <button type="button" data-act="capture">Screenshot</button>
            <button type="button" data-act="attach">Attach image</button>
            <input type="file" accept="image/png,image/jpeg" hidden>
            <button type="button" data-act="cancel">Cancel</button>
            <button class="primary" type="submit">Save note</button>
          </div>
        </form>
      </div>
    </section>
    <div class="tip" role="status"></div>
    <div class="toast" role="status"></div>
    <button type="button" class="launcher" data-act="expand" aria-label="Expand Niro" aria-controls="niro-toolbar" aria-expanded="false" hidden>
      <span class="brand" aria-hidden="true">N</span><span aria-hidden="true">+</span>
    </button>
    <nav class="toolbar" id="niro-toolbar" aria-label="Niro annotation tools">
      <span class="brand" aria-hidden="true">N</span>
      <span class="separator" aria-hidden="true"></span>
      <button type="button" class="tool" data-act="comment" aria-pressed="false" aria-label="Comment" title="Comment"><span class="bubble-icon" aria-hidden="true"></span></button>
      <div class="pen-group">
        <button type="button" class="tool" data-act="pen" aria-pressed="false" aria-label="Draw in white" title="Draw in white"><span class="swatch" aria-hidden="true"></span></button>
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
      <button type="button" class="tool" data-act="inbox" aria-label="Inbox" title="Inbox" aria-pressed="false"><span class="inbox-icon" aria-hidden="true"></span><span class="count" aria-hidden="true"></span></button>
      <span class="separator" aria-hidden="true"></span>
      <button type="button" class="tool primary send" data-act="send" aria-label="Send" disabled><span class="send-icon" aria-hidden="true"></span><span class="send-label" aria-hidden="true">Send</span><span class="send-count count" aria-hidden="true"></span></button>
      <button type="button" class="tool" data-act="menu" aria-label="More options" title="More options" aria-expanded="false">⋯</button>
      <button type="button" class="tool" data-act="collapse" aria-label="Collapse Niro" title="Collapse Niro">−</button>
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
    detail.append(messages, create('span', 'metadata', state + ' · ' + (note.targets[0]?.selector || (note.surface ? 'blank · ' + note.surface.selector : 'blank'))));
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
    target.textContent = next.kind === 'background' ? 'Background · ' + selectors
      : selectors || (next.surface ? 'Blank area · on ' + next.surface.selector : 'Blank area');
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

  editor.onsubmit = event => {
    event.preventDefault();
    if (!draft || !event.isTrusted) return;
    const text = textarea.value.trim();
    if (!text) return notify('Write a note first.');
    void (draft.reply ? operate('reply', { id: draft.reply, text }) : operate('notes', { ...draft, text }));
  };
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
