const defaults = { sm: 640, md: 768, lg: 1024, xl: 1280, '2xl': 1536 };

export async function detectBreakpoints(workspace) {
  if (!workspace) return {};
  const groups = ['tailwind.config.', '.css', '.scss', '.sass', '.less'];
  const files = await Promise.all(groups.map(contains => workspace.tool('list', { contains })));
  const names = [...new Set(files.flatMap(group => group.files))]
    .filter(name => /(?:tailwind\.config\.|\.(?:css|scss|sass|less)$)/.test(name)).slice(0, 50);
  const breakpoints = {};
  let tailwind = false;
  for (const path of names) {
    let content;
    try { ({ content } = await workspace.tool('read', { path })); } catch { continue; }
    if (/tailwind\.config\.|@(?:import|tailwind)\s+["']?tailwind|@tailwind\s/.test(path + '\n' + content)) tailwind = true;
    for (const match of content.matchAll(/--breakpoint-([\w-]+)\s*:\s*([\d.]+)(px|rem|em)/g)) {
      breakpoints[match[1]] = Number(match[2]) * (match[3] === 'px' ? 1 : 16);
    }
    const screens = /\bscreens\s*:\s*\{([^}]+)\}/.exec(content);
    for (const match of screens?.[1].matchAll(/['"]?([\w-]+)['"]?\s*:\s*['"]([\d.]+)(px|rem|em)['"]/g) || []) {
      breakpoints[match[1]] = Number(match[2]) * (match[3] === 'px' ? 1 : 16);
    }
    for (const { 1: query } of content.matchAll(/@media\b([^{}]+)\{/g)) {
      for (const [, prefix, range, value, unit] of query.matchAll(/(?:(min-width|max-width)\s*:|width\s*(<=|>=|<|>))\s*([\d.]+)(px|rem|em)/g)) {
        const operator = prefix || range;
        const pixels = Number(value) * (unit === 'px' ? 1 : 16);
        const lower = operator === 'max-width' || operator === '<=' || operator === '>'
          ? Math.floor(pixels) + 1 : Math.ceil(pixels);
        breakpoints[lower + 'px'] = lower;
      }
    }
  }
  return tailwind ? { ...defaults, ...breakpoints } : breakpoints;
}

export function layoutFor(viewport, breakpoints = {}) {
  const ordered = Object.entries(breakpoints).sort((a, b) => a[1] - b[1]);
  const reached = ordered.filter(([, width]) => width <= viewport.width);
  const next = ordered.find(([, width]) => width > viewport.width);
  const size = viewport.width + ' × ' + viewport.height + ' CSS px';
  if (!ordered.length) return size + ' · no project breakpoint detected';
  const minimum = reached.at(-1)?.[1] ?? 0;
  return size + ' · ' + (reached.at(-1)?.[0] ?? 'base') + ' (' + minimum + 'px' + (next ? ' to below ' + next[1] + 'px' : ' and up') + ')';
}
