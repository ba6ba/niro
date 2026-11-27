(() => {
  if (globalThis.NiroExtension) return;
  let handler;
  const call = async message => {
    const result = await chrome.runtime.sendMessage(message);
    if (result?.error) throw new Error(result.error);
    if (!result) throw new Error('The extension is disconnected. Open Niro from the toolbar again.');
    return result.value;
  };
  globalThis.NiroExtension = {
    request: (action, payload, query) => call({ type: 'request', action, payload, query }),
    capture: () => call({ type: 'capture' }),
    onActivate(callback) { handler = callback; },
    reactivate() { handler?.(); }
  };
})();
