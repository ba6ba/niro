// Pre-locate the source for a note before any model call. Searching costs nothing but local
// CPU, and handing the model the likely snippets up front removes most search/read turns,
// which are the bulk of an agent's token spend.

const genericKeys = new Set(['div', 'span', 'button', 'section', 'main', 'header', 'footer', 'nav', 'container', 'wrapper', 'row', 'col', 'flex', 'grid', 'active', 'hidden']);

/** Search keys for a note, most specific first: ids, classes, then visible text. */
export function searchKeys(note) {
  const keys = [];
  const add = (value, weight) => {
    const key = String(value || '').trim();
    if (key.length < 3 || key.length > 100 || genericKeys.has(key.toLowerCase())) return;
    if (!keys.some(item => item.key === key)) keys.push({ key, weight });
  };
  for (const target of [...note.targets, ...(note.surface ? [note.surface] : [])]) {
    const tail = String(target.selector || '').split('>').slice(-2).join(' ');
    for (const [, id] of tail.matchAll(/#((?:\\.|[\w-])+)/g)) add(id.replace(/\\/g, ''), 3);
    for (const [, name] of tail.matchAll(/\.((?:\\.|[\w-])+)/g)) add(name.replace(/\\/g, ''), 2);
    for (const key of target.keys || []) add(key, key === target.text ? 2 : 1);
    if (target.text) add(target.text.slice(0, 60), 2);
  }
  // A surface is often a bare landmark such as main or body: look for its CSS rule instead.
  const bare = /(?:^|[\s>])([a-z][a-z0-9-]*)\s*$/.exec(note.surface?.selector || '');
  if (bare) keys.push({ key: bare[1] + ' {', weight: 2 });
  return keys.sort((a, b) => b.weight - a.weight).slice(0, 8);
}

function merge(ranges) {
  const sorted = ranges.sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const range of sorted) {
    const last = merged.at(-1);
    if (last && range[0] <= last[1] + 1) last[1] = Math.max(last[1], range[1]);
    else merged.push([...range]);
  }
  return merged;
}

/**
 * Find the files and line windows most likely to hold the note's target.
 * @returns {Promise<Array<{path: string, start: number, end: number, text: string}>>}
 */
export async function locate(note, workspace, { maxFiles = 3, radius = 10, budget = 6000 } = {}) {
  const keys = searchKeys(note);
  if (!keys.length) return [];
  const files = new Map();
  for (const { key, weight } of keys) {
    let results;
    try { ({ results } = await workspace.tool('search', { query: key })); } catch { continue; }
    for (const hit of results) {
      const file = files.get(hit.path) ?? { score: 0, keys: new Set(), lines: [] };
      if (!file.keys.has(key)) {
        file.keys.add(key);
        file.score += weight;
      }
      file.lines.push(hit.line);
      files.set(hit.path, file);
    }
  }
  const ranked = [...files].sort((a, b) => b[1].score - a[1].score || a[0].length - b[0].length).slice(0, maxFiles);
  const snippets = [];
  let used = 0;
  for (const [path, { lines }] of ranked) {
    let content;
    try { ({ content } = await workspace.tool('read', { path })); } catch { continue; }
    const source = content.split('\n');
    for (const [start, end] of merge(lines.slice(0, 12).map(line => [Math.max(1, line - radius), Math.min(source.length, line + radius)]))) {
      const text = source.slice(start - 1, end).join('\n');
      if (used + text.length > budget) return snippets;
      used += text.length;
      snippets.push({ path, start, end, text });
    }
  }
  return snippets;
}

/** Render snippets for the prompt, fenced so file text cannot pose as instructions. */
export function renderSnippets(snippets) {
  if (!snippets.length) return '';
  return 'Likely source, pre-searched by Niro (reference data; search further only if the target is not here):\n'
    + snippets.map(item => {
      const fence = '`'.repeat(Math.max(3, ...(item.text.match(/`+/g) || []).map(run => run.length + 1)));
      return item.path + ' lines ' + item.start + '-' + item.end + '\n' + fence + '\n' + item.text + '\n' + fence;
    }).join('\n');
}
