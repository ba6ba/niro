(() => {
  const ignored = new Set(['HTML', 'BODY', 'SCRIPT', 'STYLE', 'NOSCRIPT', 'HEAD']);
  const layerSelector = 'dialog, [role="dialog"], [role="alertdialog"]';
  const openLayerSelector = 'dialog[open], [role="dialog"], [role="alertdialog"]';
  const unavailableLayer = '[hidden], [inert], [aria-hidden="true"], [data-state="closed"]';
  const surfaces = /^(main|section|article|aside|header|footer|nav|div|form|ul|ol)$/;
  const privateContent = 'input,textarea,select,[contenteditable],[data-niro-private]';
  const escapeHtml = value => String(value).replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
  const text = value => (value || '').trim().replace(/\s+/g, ' ').slice(0, 240);

  function unique(selector) {
    try { return document.querySelectorAll(selector).length === 1; }
    catch { return false; }
  }

  function selectorFor(element) {
    const parts = [];
    for (let node = element; node && node !== document.documentElement; node = node.parentElement) {
      const tag = CSS.escape(node.localName);
      const id = node.id && '#' + CSS.escape(node.id);
      if (id && unique(id)) return [id, ...parts].join(' > ');
      const classes = [...node.classList].slice(0, 2).map(name => '.' + CSS.escape(name)).join('');
      const candidate = [tag + classes, ...parts].join(' > ');
      if (unique(candidate)) return candidate;
      const siblings = node.parentElement ? [...node.parentElement.children].filter(other => other.localName === node.localName) : [];
      parts.unshift(tag + (siblings.length > 1 ? ':nth-of-type(' + (siblings.indexOf(node) + 1) + ')' : ''));
    }
    return parts.join(' > ');
  }

  function identify(element, background = false) {
    if (!element || (!background && ignored.has(element.tagName)) || element.id === 'niro-overlay' || element.closest('[data-niro-private]')) return null;
    if (element instanceof SVGElement) element = element.closest('svg') || element;
    const safeText = background || element.matches(privateContent) || element.querySelector(privateContent) ? '' : text(element.innerText);
    const attrs = ['id', 'class', 'role'].filter(name => element.hasAttribute(name))
      .map(name => ' ' + name + '="' + escapeHtml(element.getAttribute(name).slice(0, 200)) + '"').join('');
    const tag = element.localName;
    return {
      selector: selectorFor(element) || tag,
      tag,
      text: safeText,
      html: '<' + tag + attrs + '>' + escapeHtml(safeText) + '</' + tag + '>',
      keys: [...new Set([element.id, ...[...element.classList].slice(0, 5), safeText.slice(0, 100)].filter(Boolean))]
    };
  }

  function pick(x, y, { allowContainer = false } = {}) {
    const element = document.elementsFromPoint(x, y).find(node => node.id !== 'niro-overlay' && !ignored.has(node.tagName));
    if (!element || element.closest('[data-niro-private]')) return null;
    const layer = element.closest(openLayerSelector);
    if (layer === element) {
      const rect = layer.getBoundingClientRect();
      if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) return null;
    }
    if (!allowContainer && !layer && surfaces.test(element.localName) && !element.matches('[role="button"],[tabindex]')) {
      const touchesText = [...element.childNodes].some(node => {
        if (node.nodeType !== Node.TEXT_NODE || !text(node.textContent)) return false;
        const range = document.createRange();
        range.selectNode(node);
        return [...range.getClientRects()].some(rect => x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom);
      });
      if (!touchesText) return null;
    }
    return element;
  }

  function pickBackground(x, y) {
    const hit = document.elementsFromPoint(x, y).find(node => node.id !== 'niro-overlay');
    if (hit?.closest('[data-niro-private]')) return null;
    const fallback = hit?.closest(openLayerSelector) || document.body || document.documentElement;
    for (let node = hit; node; node = node.parentElement) {
      if (!surfaces.test(node.localName) && !node.matches(openLayerSelector + ', html, body')) continue;
      if (node.matches('[role="button"], [contenteditable]')) continue;
      const box = node.getBoundingClientRect();
      if (node !== document.body && node !== document.documentElement
        && (x < box.left || x > box.right || y < box.top || y > box.bottom)) continue;
      const { backgroundColor, backgroundImage } = getComputedStyle(node);
      if (backgroundImage !== 'none' || !/^(?:transparent|rgba\(.+,\s*0\))$/.test(backgroundColor)) return node;
    }
    return fallback;
  }

  function identifyBackground(element) {
    const target = identify(element, true);
    if (!target) return null;
    const style = getComputedStyle(element);
    return { ...target, backgroundColor: style.backgroundColor, backgroundImage: style.backgroundImage !== 'none' };
  }

  function anchor(point) {
    return { x: point.x + scrollX, y: point.y + scrollY };
  }

  function position(point) {
    return { x: point.x - scrollX, y: point.y - scrollY };
  }

  function watchDialogs(host, moved) {
    const root = document.documentElement;
    const canRaise = typeof host.showPopover === 'function';
    let queued = false;

    function mount() {
      queued = false;
      const focused = document.activeElement === host ? null : document.activeElement?.closest(openLayerSelector);
      const native = focused?.closest('dialog:modal') ?? [...document.querySelectorAll('dialog:modal')].at(-1);
      const layers = [...document.querySelectorAll(openLayerSelector)].filter(layer => (
        (!native || native.contains(layer)) && !layer.closest(unavailableLayer)
        && layer.getClientRects().length && getComputedStyle(layer).visibility === 'visible'
      ));
      const modalLayers = layers.filter(layer => layer === native || layer.getAttribute('aria-modal') === 'true'
        || layer.getAttribute('data-state') === 'open');
      const available = modalLayers.length ? modalLayers : layers;
      const layer = available.includes(focused) ? focused : available.at(-1) ?? native;
      const parent = layer && (canRaise || native) ? layer : root;
      const changingParent = host.parentElement !== parent || !host.isConnected;
      if (changingParent && canRaise && host.matches(':popover-open')) host.hidePopover();
      if (changingParent) {
        parent.append(host);
        if (layer) {
          host.removeAttribute('aria-hidden');
          host.removeAttribute('inert');
        }
      }
      if (parent !== root && canRaise) {
        host.popover = 'manual';
        if (!host.matches(':popover-open')) {
          try { host.showPopover(); } catch { /* The dialog can close during mounting. */ }
        }
      } else {
        host.removeAttribute('popover');
      }
      if (changingParent) moved();
    }

    function sync() {
      if (queued) return;
      queued = true;
      queueMicrotask(mount);
    }

    const containsLayer = node => node instanceof Element && node !== host && (node.matches(layerSelector) || node.querySelector(layerSelector));
    new MutationObserver(records => {
      if (!host.isConnected || records.some(record => {
        if (record.type === 'childList') return [...record.addedNodes, ...record.removedNodes].some(containsLayer);
        return record.target === host.parentElement || record.target.matches(layerSelector)
          || (['hidden', 'inert', 'aria-hidden'].includes(record.attributeName) && containsLayer(record.target));
      })) sync();
    }).observe(root, {
      subtree: true, childList: true, attributes: true,
      attributeFilter: ['open', 'role', 'aria-modal', 'aria-hidden', 'hidden', 'inert', 'data-state', 'class', 'style']
    });
    document.addEventListener('toggle', event => {
      if (event.target instanceof HTMLDialogElement) sync();
    }, true);
    mount();
  }

  globalThis.NiroDOM = { identify, pick, anchor, position, watchDialogs, pickBackground, identifyBackground };
})();
