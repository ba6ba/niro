(() => {
  const ignored = new Set(['HTML', 'BODY', 'SCRIPT', 'STYLE', 'NOSCRIPT', 'HEAD']);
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

  function identify(element) {
    if (!element || ignored.has(element.tagName) || element.id === 'niro-overlay' || element.closest('[data-niro-private]')) return null;
    if (element instanceof SVGElement) element = element.closest('svg') || element;
    const safeText = element.matches(privateContent) || element.querySelector(privateContent) ? '' : text(element.innerText);
    const attrs = ['id', 'class', 'role'].filter(name => element.hasAttribute(name))
      .map(name => ' ' + name + '="' + escapeHtml(element.getAttribute(name).slice(0, 200)) + '"').join('');
    const tag = element.localName;
    return {
      selector: selectorFor(element),
      tag,
      text: safeText,
      html: '<' + tag + attrs + '>' + escapeHtml(safeText) + '</' + tag + '>',
      keys: [...new Set([element.id, ...[...element.classList].slice(0, 5), safeText.slice(0, 100)].filter(Boolean))]
    };
  }

  function pick(x, y, { allowContainer = false } = {}) {
    const element = document.elementsFromPoint(x, y).find(node => node.id !== 'niro-overlay' && !ignored.has(node.tagName));
    if (!element || element.closest('[data-niro-private]')) return null;
    if (!allowContainer && surfaces.test(element.localName) && !element.matches('[role="button"],[tabindex]')) {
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

  function anchor(point, targets) {
    const element = targets[0];
    const rect = element?.getBoundingClientRect();
    return {
      x: point.x + scrollX,
      y: point.y + scrollY,
      ...(rect?.width && rect.height ? { rx: (point.x - rect.left) / rect.width, ry: (point.y - rect.top) / rect.height } : {})
    };
  }

  function position(note) {
    const point = note.anchor;
    if (note.kind === 'comment' && point.rx !== undefined && note.targets[0]) {
      try {
        const rect = document.querySelector(note.targets[0].selector)?.getBoundingClientRect();
        if (rect?.width && rect.height) return { x: rect.left + rect.width * point.rx, y: rect.top + rect.height * point.ry };
      } catch { /* Fall back when the element moved or disappeared. */ }
    }
    return { x: point.x - scrollX, y: point.y - scrollY };
  }

  globalThis.NiroDOM = { identify, pick, anchor, position };
})();
