import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorkspace } from '../server/snapshots.mjs';
import { locate, renderSnippets, searchKeys } from '../server/agents/locate.mjs';
import { repo } from './helpers/fixtures.mjs';

const note = (targets, surface) => ({ targets, surface });

test('searchKeys prefers ids and classes from the selector tail and drops generic names', () => {
  const keys = searchKeys(note([{ selector: 'body > div.layout > section.hero > button#buy.cta.active', text: 'Buy now', keys: ['buy', 'cta', 'ab'] }]));
  assert.deepEqual(keys.map(item => item.key), ['buy', 'hero', 'cta', 'Buy now']);
  assert.deepEqual(searchKeys(note([], { selector: 'main.page-shell' })).map(item => item.key), ['page-shell']);
  assert.deepEqual(searchKeys(note([], { selector: 'body > main' })).map(item => item.key), ['main {']);
  assert.deepEqual(searchKeys(note([{ selector: 'div > span', text: '' }])), []);
});

test('locate ranks files by distinct key hits and returns merged windows within budget', async t => {
  const filler = Array.from({ length: 40 }, (_, i) => '.filler-' + i + ' {}').join('\n');
  const root = await repo(t, {
    'src/Hero.jsx': filler + '\n<button id="buy" className="cta">Buy now</button>\n' + filler,
    'src/hero.css': '.cta { color: red; }\n',
    'README.md': 'Click Buy now to start.\n'
  });
  const snippets = await locate(note([{ selector: 'button#buy.cta', text: 'Buy now', keys: ['buy', 'cta'] }]), createWorkspace(root));
  assert.equal(snippets[0].path, 'src/Hero.jsx', 'the file matching the most keys comes first');
  assert.ok(snippets[0].start <= 41 && snippets[0].end >= 41 && snippets[0].end - snippets[0].start <= 20);
  assert.match(snippets[0].text, /className="cta"/);
  assert.ok(snippets.some(item => item.path === 'src/hero.css'));
  const tight = await locate(note([{ selector: 'button#buy.cta', text: 'Buy now', keys: [] }]), createWorkspace(root), { budget: 100 });
  assert.ok(tight.reduce((total, item) => total + item.text.length, 0) <= 100);
  assert.deepEqual(await locate(note([]), createWorkspace(root)), []);
});

test('renderSnippets fences file text with a longer fence than it contains', () => {
  assert.equal(renderSnippets([]), '');
  const text = renderSnippets([{ path: 'a.md', start: 1, end: 2, text: 'see ```` here' }]);
  assert.match(text, /a\.md lines 1-2\n`````\nsee ```` here\n`````/);
});
