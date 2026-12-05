const actions = new Set(['state', 'shot', 'queue-state', 'send-all', 'notes', 'reply', 'delete', 'review', 'clear', 'send', 'undo', 'export']);
const reads = new Set(['state', 'shot', 'queue-state']);

function pageOf(raw) {
  const url = new URL(raw);
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Open an HTTP or HTTPS page first.');
  return url.origin + url.pathname;
}

async function request(connection, action, payload, query) {
  const read = reads.has(action);
  const url = new URL('/__niro/' + action, connection.origin);
  if (read) url.search = new URLSearchParams(query);
  let response;
  try {
    response = await fetch(url, {
      method: read ? 'GET' : 'POST', redirect: 'error',
      headers: { authorization: 'Bearer ' + connection.token, ...(read ? {} : { 'content-type': 'application/json' }) },
      ...(read ? {} : { body: JSON.stringify({ ...payload, page: query.page }) })
    });
  } catch {
    throw new Error('Could not reach the local bridge. Run niro --extension and check the link.');
  }
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Niro request failed.');
  return result;
}

async function handle(message, sender) {
  if (message.type === 'activate' && sender.url === chrome.runtime.getURL('popup.html')) {
    const { tabId, origin, token } = message;
    const parsed = new URL(origin);
    if (parsed.origin !== origin || parsed.protocol !== 'http:' || parsed.hostname !== '127.0.0.1'
      || !parsed.port || !/^[\w-]{43}$/.test(token)) throw new Error('The bridge link is invalid.');
    const tab = await chrome.tabs.get(tabId);
    const page = pageOf(tab.url);
    const connection = { origin, token };
    await request(connection, 'state', null, { page });
    await chrome.storage.local.set({ connection });
    await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js', 'client/dom.js', 'client/geometry.js', 'client/overlay.js'] });
    return true;
  }
  if (!sender.tab?.id || sender.frameId !== 0 || !sender.url) throw new Error('Activate Niro from the Chrome toolbar.');
  const page = pageOf(sender.url);
  if (message.type === 'capture') {
    const [active] = await chrome.tabs.query({ active: true, windowId: sender.tab.windowId });
    if (active?.id !== sender.tab.id) throw new Error('Activate this tab before taking a screenshot.');
    const data = await chrome.tabs.captureVisibleTab(sender.tab.windowId, { format: 'jpeg', quality: 76 });
    const [stillActive] = await chrome.tabs.query({ active: true, windowId: sender.tab.windowId });
    if (stillActive?.id !== sender.tab.id) throw new Error('The active tab changed during capture.');
    return data;
  }
  if (message.type !== 'request' || !actions.has(message.action)) throw new Error('Unknown Niro operation.');
  const { connection } = await chrome.storage.local.get('connection');
  if (!connection) throw new Error('Connect to the local bridge first.');
  const query = { page };
  if (message.action === 'shot') query.name = message.query?.name;
  return request(connection, message.action, message.payload, query);
}

chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' }).catch(() => {});
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id) return;
  handle(message, sender).then(value => respond({ value }), error => respond({ error: error.message }));
  return true;
});
