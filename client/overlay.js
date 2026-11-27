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
  const { identify, pick, anchor, position } = globalThis.NiroDOM;
  const { classify, match } = globalThis.NiroGeometry;
  const host = document.createElement('div');
  host.id = 'niro-overlay';
  const shadow = host.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  if (script?.nonce) style.nonce = script.nonce;
  style.textContent = `
    :host { all: initial !important; position: fixed !important; inset: 0 !important; z-index: 2147483647 !important; pointer-events: none !important; color-scheme: dark; }
    :host([hidden]) { display:none !important; }
    * { box-sizing: border-box; }
    .ui { --bg:#171717; --raised:#222; --edge:#343434; --sub:#a6a6a6; --fg:#f5f5f5; color:var(--fg); font:13px/1.45 Inter, ui-sans-serif, system-ui, -apple-system, sans-serif; }
    button, textarea { font:inherit; }
    button { border:1px solid transparent; background:transparent; color:var(--fg); border-radius:7px; cursor:pointer; padding:7px 9px; }
    button:hover { background:#303030; }
    button:focus-visible, textarea:focus-visible, summary:focus-visible { outline:2px solid #ececec; outline-offset:3px; }
    button:disabled { opacity:.42; cursor:default; }
    button.primary { background:#e9e9e9; color:#171717; font-weight:700; }
    button.primary:hover:not(:disabled) { background:#fff; }
    [hidden] { display:none !important; }
    .toolbar { position:absolute; z-index:5; left:50%; bottom:max(19px, env(safe-area-inset-bottom)); transform:translateX(-50%); display:flex; align-items:center; gap:4px; white-space:nowrap; background:#181818; border:1px solid #424242; border-radius:13px; padding:6px; pointer-events:auto; box-shadow:0 9px 32px #0008; }
    .brand { display:flex; align-items:center; gap:7px; padding:0 9px 0 3px; font-size:15px; letter-spacing:-.6px; font-weight:750; }
    .mark { display:grid; place-items:center; width:27px; height:27px; border-radius:7px; background:#ededed; color:#161616; font-size:19px; font-weight:850; font-style:italic; line-height:1; }
    .tool { display:flex; align-items:center; gap:6px; min-height:33px; color:#d2d2d2; }
    .tool[aria-pressed="true"] { background:#e6e6e6; border-color:#fff; color:#161616; font-weight:700; }
    .icon { display:inline-grid; place-items:center; min-width:14px; font:17px/1 ui-monospace, monospace; }
    .separator { border-left:1px solid var(--edge); height:23px; margin:0 2px; }
    .count { background:#353535; color:#eee; border-radius:4px; min-width:17px; text-align:center; font:10px/17px ui-monospace, monospace; }
    .tool[aria-pressed="true"] .count { background:#c8c8c8; color:#222; }
    kbd { color:inherit; opacity:.65; border:1px solid currentColor; border-radius:3px; padding:0 3px; font:10px/15px ui-monospace, monospace; }
    .inbox { position:absolute; z-index:4; right:18px; top:18px; bottom:86px; width:min(365px, calc(100vw - 36px)); max-height:660px; display:flex; flex-direction:column; pointer-events:auto; background:var(--bg); border:1px solid #414141; border-radius:12px; overflow:hidden; box-shadow:0 14px 40px #0007; }
    .inbox header { display:flex; align-items:center; justify-content:space-between; padding:16px 15px 14px 18px; border-bottom:1px solid var(--edge); }
    .inbox h2, .inbox h3, .inbox p { margin:0; }
    .inbox h2 { font-size:17px; letter-spacing:-.25px; }
    .site { color:var(--sub); font:11px/1.5 ui-monospace, monospace; max-width:255px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    .notes { flex:1; overflow:auto; padding:12px; min-height:0; }
    .empty { padding:24px 12px; color:var(--sub); }
    .empty strong { display:block; color:var(--fg); font-size:14px; margin-bottom:5px; }
    .note { background:#202020; border:1px solid var(--edge); border-radius:9px; margin-bottom:7px; }
    .note.selected { border-color:#929292; }
    .noteToggle { display:block; width:100%; text-align:left; padding:11px; }
    .noteTitle { display:flex; align-items:flex-start; gap:9px; }
    .number, .pin { background:#ededed; color:#161616; font:700 11px/1 ui-monospace, monospace; display:grid; place-items:center; min-width:22px; height:22px; border-radius:6px; }
    .noteTitle strong { flex:1; overflow-wrap:anywhere; }
    .metadata { color:var(--sub); display:block; font:11px/1.6 ui-monospace, monospace; margin-top:5px; overflow-wrap:anywhere; }
    .noteMore { padding:0 11px 11px; }
    .noteMore p { margin:8px 0; white-space:pre-wrap; overflow-wrap:anywhere; }
    .noteMore img, .attachment img { width:100%; max-height:130px; object-fit:contain; display:block; border-radius:5px; margin:7px 0; background:#101010; }
    .editor { padding:13px 14px; background:var(--raised); border-top:1px solid var(--edge); }
    .editor h3 { font-size:14px; }
    .editor .metadata { margin:2px 0 9px; }
    textarea { background:#141414; color:var(--fg); border:1px solid #515151; border-radius:7px; resize:vertical; min-height:74px; width:100%; padding:9px; }
    .actions, .footer { display:flex; align-items:center; gap:5px; flex-wrap:wrap; }
    .actions { margin-top:5px; }
    .actions .primary, .footer .primary { margin-left:auto; }
    .footer { padding:11px 12px 12px; border-top:1px solid var(--edge); }
    .status { color:var(--sub); font-size:11px; padding:0 13px 8px; overflow-wrap:anywhere; }
    .status:empty { display:none; }
    .shield, canvas, .pins { position:absolute; inset:0; }
    .shield { z-index:1; pointer-events:auto; touch-action:none; cursor:crosshair; }
    canvas { pointer-events:none; z-index:2; width:100%; height:100%; }
    .pins { pointer-events:none; z-index:3; }
    .pin { position:absolute; padding:0 6px; pointer-events:auto; border-radius:50%; height:27px; min-width:27px; transform:translate(-50%, -50%); box-shadow:0 0 0 2px #242424,0 3px 12px #0009; }
    .pin:hover, .pin[aria-current="true"] { background:#fff; }
    .tip, .toast { position:absolute; z-index:5; left:50%; transform:translateX(-50%); max-width:calc(100vw - 24px); text-align:center; border:1px solid #3e3e3e; border-radius:8px; padding:7px 12px; background:#1b1b1b; font-size:12px; box-shadow:0 4px 16px #0006; }
    .tip { bottom:72px; }
    .toast { bottom:113px; overflow-wrap:anywhere; }
    .toast:empty, .tip:empty { display:none; }
    .menu { position:absolute; right:0; bottom:calc(100% + 7px); display:grid; min-width:202px; border:1px solid #464646; background:#1b1b1b; padding:5px; border-radius:9px; box-shadow:0 6px 20px #0007; }
    .menu button { text-align:left; }
    @media(max-width:590px) {
      .toolbar { gap:2px; bottom:max(11px, env(safe-area-inset-bottom)); }
      .toolbar kbd, .brandName, .tool .icon { display:none; }
      .tool { padding:6px; }
      .brand { padding-right:4px; }
      .inbox { right:8px; top:8px; width:min(365px, calc(100vw - 16px)); bottom:70px; }
      .tip { bottom:60px; }
      .toast { bottom:100px; }
    }
  `;
  const ui = document.createElement('div');
  ui.className = 'ui';
  ui.innerHTML = `
    <div class="shield" hidden></div><canvas aria-hidden="true"></canvas><div class="pins"></div>
    <section class="inbox" aria-labelledby="niro-inbox" hidden>
      <header><div><h2 id="niro-inbox">Inbox</h2><p class="site"></p></div><button data-act="close" aria-label="Close inbox">✕</button></header>
      <div class="notes" aria-label="Page notes"></div>
      <form class="editor" hidden>
        <h3></h3><p class="metadata"></p>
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
      <div class="footer"><button data-act="export">Export</button><button data-act="undo">Undo</button><button data-act="send" class="primary">Send</button></div>
      <div class="status"></div>
    </section>
    <div class="tip" role="status"></div>
    <div class="toast" role="status"></div>
    <nav class="toolbar" aria-label="Niro annotation tools">
      <span class="brand"><span class="mark" aria-hidden="true">n</span><span class="brandName">niro</span></span>
      <span class="separator" aria-hidden="true"></span>
      <button class="tool" data-act="comment" aria-pressed="false" title="Comment (C)"><span class="icon" aria-hidden="true">⊞</span> Comment <kbd aria-hidden="true">C</kbd></button>
      <button class="tool" data-act="pen" aria-pressed="false" title="Pen (P)"><span class="icon" aria-hidden="true">⌁</span> Pen <kbd aria-hidden="true">P</kbd></button>
      <button class="tool" data-act="inbox" aria-pressed="false" title="Inbox (I)"><span class="icon" aria-hidden="true">▤</span> Inbox <span class="count" aria-hidden="true">0</span></button>
      <span class="separator" aria-hidden="true"></span>
      <button data-act="menu" aria-label="More options" aria-expanded="false">•••</button>
      <div class="menu" hidden><button data-act="export-menu">Export notes as Markdown</button><button data-act="hide">Hide Niro</button></div>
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
  document.documentElement.append(host);
  const $ = selector => ui.querySelector(selector);
  const shield = $('.shield'), canvas = $('canvas'), ctx = canvas.getContext('2d');
  const inbox = $('.inbox'), editor = $('.editor'), notes = $('.notes'), textarea = $('textarea');
  const menu = $('.menu'), toast = $('.toast'), pins = $('.pins');
  const view = { notes: [], undo: false, running: false, canRun: false };
  let mode = '', page = '', selected = '', draft, points = [], hover, socket, refreshId = 0, toastTimer, drawnFrame;
  let status = 'Connecting…';
  let submitting = false;

  const currentPage = () => (config?.target || location.origin) + location.pathname;
  const viewName = () => location.pathname === '/' ? location.host : location.host + location.pathname;
  const btn = name => $('[data-act="' + name + '"]');
  const noteById = id => view.notes.find(note => note.id === id);
  const create = (tag, className, text) => {
    const node = document.createElement(tag);
    node.className = className;
    if (text) node.textContent = text;
    return node;
  };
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
    if (host.hidden) return;
    const key = currentPage();
    if (key !== page) {
      page = key;
      selected = '';
      cancelDraft();
      view.notes = [];
      render();
    }
    const id = ++refreshId;
    try {
      const next = await request('state', null, {}, key);
      if (id !== refreshId) return;
      status = next.canRun ? (next.running ? 'Agent working…' : 'Agent · ' + next.agent) : 'Markdown export available';
      const changed = JSON.stringify(view.notes) !== JSON.stringify(next.notes);
      Object.assign(view, next);
      if (changed) renderNotes();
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
    renderControls();
    scheduleDraw();
  }

  function showInbox(open = true, focus = false) {
    inbox.hidden = !open;
    host.toggleAttribute('data-inbox', open);
    if (open && focus) btn('close').focus();
    renderControls();
  }

  function renderControls() {
    for (const item of ['comment', 'pen']) btn(item).setAttribute('aria-pressed', String(mode === item));
    btn('inbox').setAttribute('aria-pressed', String(!inbox.hidden));
    $('.count').textContent = view.notes.length;
    $('.site').textContent = viewName();
    $('.status').textContent = status;
    $('.tip').textContent = mode === 'comment' ? 'Click an element to add a comment · Esc to exit'
      : mode === 'pen' ? 'Draw a circle, arrow, underline, or freehand stroke' : '';
    const count = view.notes.filter(note => ['draft', 'failed', 'undone'].includes(note.status)).length;
    btn('send').disabled = !view.canRun || !count || view.running || submitting;
    btn('send').textContent = count ? 'Send ' + count : 'Send';
    btn('undo').disabled = !view.undo || view.running || submitting;
    btn('export').disabled = btn('export-menu').disabled = !view.notes.length || submitting;
  }

  function selectNote(id) {
    if (draft) return notify('Save or cancel the current note first.');
    selected = selected === id ? '' : id;
    modeTo('');
    showInbox();
    renderNotes(id);
    const note = noteById(selected);
    if (note) {
      const point = position(note);
      if (point.y < 40 || point.y > innerHeight - 80) scrollBy({ top: point.y - innerHeight * 0.45, behavior: 'smooth' });
    }
  }

  function renderNotes(focusId) {
    notes.replaceChildren();
    pins.replaceChildren();
    if (!view.notes.length) {
      const empty = create('div', 'empty');
      empty.append(create('strong', '', 'No notes on this page'), create('span', '', 'Use Comment or Pen to mark something you want to change.'));
      notes.append(empty);
    }
    let focus;
    view.notes.forEach((note, index) => {
      const number = String(index + 1);
      const title = note.thread[0].text;
      const card = create('article', 'note' + (selected === note.id ? ' selected' : ''));
      const open = create('button', 'noteToggle');
      open.type = 'button';
      open.setAttribute('aria-expanded', String(selected === note.id));
      const row = create('span', 'noteTitle');
      row.append(create('span', 'number', number), create('strong', '', title.length > 110 ? title.slice(0, 107) + '…' : title));
      open.append(row, create('span', 'metadata', note.status + ' · ' + note.kind + ' · ' + (note.targets[0]?.selector || 'blank')));
      open.onclick = () => selectNote(note.id);
      if (focusId === note.id) focus = open;
      card.append(open);
      if (selected === note.id) card.append(noteDetails(note));
      notes.append(card);
      const pin = create('button', 'pin', number);
      pin.dataset.id = note.id;
      pin.title = title;
      pin.setAttribute('aria-label', 'Note ' + number + ': ' + title);
      pin.setAttribute('aria-current', String(selected === note.id));
      pin.onclick = () => selectNote(note.id);
      pins.append(pin);
    });
    if (focus) focus.focus({ preventScroll: true });
    scheduleDraw();
  }

  function noteDetails(note) {
    const detail = create('div', 'noteMore');
    if (note.thread[0].text.length > 110) detail.append(create('p', '', note.thread[0].text));
    for (const item of note.thread.slice(1)) detail.append(create('p', '', item.text));
    detail.append(create('span', 'metadata', note.layout || note.viewport.width + ' × ' + note.viewport.height));
    if (note.summary) detail.append(create('p', '', note.summary));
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
    reply.disabled = remove.disabled = ['queued', 'running'].includes(note.status);
    reply.onclick = () => {
      if (draft) return notify('Save or cancel the current note first.');
      openDraft({ reply: note.id, targets: note.targets });
    };
    remove.onclick = () => operate('delete', { id: note.id });
    actions.append(reply, remove);
    detail.append(actions);
    return detail;
  }

  function openDraft(next) {
    modeTo('');
    draft = next;
    editor.hidden = false;
    $('form h3').textContent = next.reply ? 'Reply to note' : next.kind === 'comment' ? 'New comment' : 'New ' + next.kind;
    $('form .metadata').textContent = next.targets.map(target => target.selector).join(', ') || 'blank';
    textarea.value = '';
    $('.attachment').replaceChildren();
    $('.attachment').hidden = true;
    btn('capture').hidden = btn('attach').hidden = Boolean(next.reply);
    showInbox();
    textarea.focus();
    scheduleDraw();
  }

  function cancelDraft() {
    draft = null;
    editor.hidden = true;
    scheduleDraw();
  }

  function render() {
    renderControls();
    renderNotes();
  }

  function scheduleDraw() {
    if (!drawnFrame) drawnFrame = requestAnimationFrame(draw);
  }

  function line(stroke, active) {
    if (!stroke.length) return;
    ctx.beginPath();
    ctx.moveTo(stroke[0].x, stroke[0].y);
    for (const point of stroke.slice(1)) ctx.lineTo(point.x, point.y);
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.strokeStyle = '#111';
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.strokeStyle = active ? '#fff' : '#bdbdbd';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  function draw() {
    drawnFrame = 0;
    const ratio = window.devicePixelRatio || 1;
    const width = Math.round(innerWidth * ratio), height = Math.round(innerHeight * ratio);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    const local = stroke => stroke.map(point => ({ x: point.x - scrollX, y: point.y - scrollY }));
    for (const note of view.notes) {
      const pin = pins.querySelector('[data-id="' + note.id + '"]');
      const point = position(note);
      pin.hidden = point.x < 0 || point.y < 0 || point.x > innerWidth || point.y > innerHeight;
      pin.style.left = point.x + 'px';
      pin.style.top = point.y + 'px';
      line(local(note.stroke), selected === note.id);
    }
    if (draft?.stroke) line(local(draft.stroke), true);
    line(points, true);
    if (hover && mode === 'comment' && hover.isConnected) {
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
    if (mode === 'comment') hover = pick(x, y);
    else if (points.length && points.length < 1199) points.push({ x, y });
    scheduleDraw();
  };
  shield.onpointerleave = () => { hover = null; scheduleDraw(); };
  shield.onpointercancel = () => { points = []; scheduleDraw(); };
  shield.onpointerup = event => {
    if (!event.isTrusted || event.button !== 0 || !event.isPrimary) return;
    event.stopPropagation();
    const point = pointOf(event);
    if (mode === 'comment') {
      const target = pick(point.x, point.y);
      const details = identify(target);
      openDraft({ kind: 'comment', anchor: anchor(point, [target]), targets: details ? [details] : [], viewport: viewport() });
    } else if (mode === 'pen' && points.length) {
      points.push(point);
      if (points.length < 3 || points.every(other => Math.hypot(other.x - point.x, other.y - point.y) < 6)) {
        points = [];
        scheduleDraw();
        return;
      }
      const shape = classify(points);
      const matches = match(points, shape, pick, identify);
      const stroke = points.map(other => ({ x: other.x + scrollX, y: other.y + scrollY }));
      openDraft({
        kind: shape.kind, anchor: anchor(shape.tip || point, matches.map(item => item.element)),
        targets: matches.map(item => item.target), viewport: viewport(), stroke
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
    submitting = true;
    renderControls();
    try {
      const result = await request(action, data);
      if (action === 'export') notify('Saved ' + result.path, true);
      if (action === 'undo') notify('Source restored.');
      if (action === 'notes' || action === 'reply') cancelDraft();
      await refresh();
    } catch (error) {
      notify(error.message);
    } finally {
      submitting = false;
      renderControls();
    }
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

  function act(name) {
    if (name === 'comment' || name === 'pen') {
      if (draft) return notify('Save or cancel the current note first.');
      const next = mode === name ? '' : name;
      if (next && innerWidth < 1050) showInbox(false);
      modeTo(next);
      return;
    }
    if (name === 'inbox' || name === 'close') {
      if (!inbox.hidden && draft) return notify('Save or cancel the current note first.');
      showInbox(inbox.hidden, true);
      if (inbox.hidden) btn('inbox').focus();
    } else if (name === 'cancel') {
      cancelDraft();
      btn('close').focus();
    } else if (name === 'menu') {
      menu.hidden = !menu.hidden;
      btn('menu').setAttribute('aria-expanded', String(!menu.hidden));
      if (!menu.hidden) (menu.querySelector('button:not(:disabled)')).focus();
    } else if (name === 'hide') {
      menu.hidden = true;
      btn('menu').setAttribute('aria-expanded', 'false');
      host.hidden = true;
      showInbox(false);
      modeTo('');
    } else if (name === 'attach') {
      $('input[type=file]').click();
    } else if (name === 'capture') {
      capture().catch(error => notify(error.message || 'Screenshot was cancelled.'));
    } else if (name === 'export-menu') {
      menu.hidden = true;
      btn('menu').setAttribute('aria-expanded', 'false');
      btn('menu').focus();
      void operate('export');
    } else {
      void operate(name);
    }
  }

  ui.addEventListener('click', event => {
    const name = event.target.closest('button[data-act]')?.dataset.act;
    if (name && event.isTrusted) act(name);
  });
  window.addEventListener('keydown', event => {
    if (!event.isTrusted || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.repeat) return;
    if (event.key === 'Enter' && mode === 'comment' && !host.hidden) {
      const element = document.activeElement;
      const details = identify(element);
      if (!details) return;
      const rect = element.getBoundingClientRect();
      const point = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      openDraft({ kind: 'comment', anchor: anchor(point, [element]), targets: [details], viewport: viewport() });
    } else if (event.key === 'Escape' && !host.hidden) {
      if (!menu.hidden) act('menu');
      else if (draft) {
        if (!textarea.value.trim() && !draft.shot) act('cancel');
        else return;
      } else if (mode) modeTo('');
      else if (!inbox.hidden) act('close');
      else return;
    } else {
      if (event.composedPath().some(node => node instanceof Element && node.matches('input,textarea,select,[contenteditable]'))) return;
      const key = event.key.toLowerCase();
      if (host.hidden) {
        if (key !== 'i') return;
        host.hidden = false;
        showInbox(true);
        void refresh();
      } else if (key === 'p') act('pen');
      else if (key === 'c') act('comment');
      else if (key === 'i') act('inbox');
      else return;
    }
    event.preventDefault();
    event.stopPropagation();
  }, { capture: true });
  window.addEventListener('scroll', scheduleDraw, { passive: true, capture: true });
  window.addEventListener('resize', scheduleDraw);
  window.addEventListener('popstate', refresh);
  extension?.onActivate(() => { host.hidden = false; showInbox(true); void refresh(); });
  if (document.documentElement.hasAttribute('data-niro-demo') && innerWidth >= 1050) showInbox(true);
  render();
  void refresh();
  connect();
  setInterval(() => {
    if (currentPage() !== page || (extension && (!inbox.hidden || view.running)) || (config && !socket)) void refresh();
  }, 1500);
})();
