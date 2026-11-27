const form = document.querySelector('form');
const bridge = document.querySelector('input');
const status = document.querySelector('[role=status]');
const button = document.querySelector('button');

async function start() {
  const { connection } = await chrome.storage.local.get('connection');
  if (connection) bridge.value = connection.origin + '/#' + connection.token;
}

form.onsubmit = async event => {
  event.preventDefault();
  button.disabled = true;
  status.textContent = 'Connecting…';
  try {
    const url = new URL(bridge.value.trim());
    const token = url.hash.slice(1);
    if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || !url.port
      || url.username || url.password || !/^[\w-]{43}$/.test(token)) {
      throw new Error('Paste the local link printed by niro --extension.');
    }
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const result = await chrome.runtime.sendMessage({ type: 'activate', tabId: tab?.id, origin: url.origin, token });
    if (result?.error) throw new Error(result.error);
    window.close();
  } catch (error) {
    status.textContent = error.message || 'Could not start Niro.';
    button.disabled = false;
  }
};
void start();
