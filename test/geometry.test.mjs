import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';

const context = vm.createContext({});
vm.runInContext(await readFile(new URL('../client/geometry.js', import.meta.url), 'utf8'), context);
const { classify, match } = context.NiroGeometry;
const identify = element => element;

test('pen classifications attach annotations to the intended part of the stroke', () => {
  const circle = Array.from({ length: 49 }, (_, i) => ({
    x: 40 + 30 * Math.cos(i * Math.PI / 24), y: 40 + 28 * Math.sin(i * Math.PI / 24)
  }));
  const inside = { selector: '.inside' };
  const outside = { selector: '.outside' };
  const circleTarget = (x, y) => Math.hypot(x - 40, y - 40) < 20 ? inside : (x > 65 && y > 65 ? outside : null);
  assert.equal(classify(circle).kind, 'circle');
  assert.equal(match(circle, classify(circle), circleTarget, identify).map(item => item.target.selector).join(), '.inside');

  const arrow = [{ x: 10, y: 75 }, { x: 30, y: 60 }, { x: 58, y: 35 }, { x: 48, y: 36 }, { x: 53, y: 46 }];
  const arrowTarget = (x, y) => x === 58 && y === 35 ? inside : null;
  assert.equal(classify(arrow).kind, 'arrow');
  assert.equal(match(arrow, classify(arrow), arrowTarget, identify)[0].target, inside);

  const underline = [{ x: 10, y: 80 }, { x: 50, y: 80 }, { x: 90, y: 82 }];
  const underlineTarget = (x, y) => (y < 78 ? { textContent: 'Text above' } : null);
  assert.equal(classify(underline).kind, 'underline');
  assert.equal(match(underline, classify(underline), underlineTarget, identify)[0].target.textContent, 'Text above');

  const scribble = [{ x: 0, y: 0 }, { x: 20, y: 30 }, { x: 30, y: 7 }, { x: 10, y: 25 }, { x: 40, y: 40 }];
  assert.equal(classify(scribble).kind, 'scribble');
});

test('explicit circle and arrow tools produce consistent targets from a drag', () => {
  const { drawShape } = context.NiroGeometry;
  const path = [{ x: 10, y: 20 }, { x: 60, y: 80 }];
  const circle = drawShape('circle', path);
  assert.equal(circle.shape.kind, 'circle');
  assert.equal(circle.shape.box.left, 10);
  assert.equal(circle.shape.box.bottom, 80);
  assert.equal(circle.marker.x, 60);
  assert.equal(circle.marker.y, 50);
  const arrow = drawShape('arrow', path);
  assert.equal(arrow.shape.kind, 'arrow');
  assert.equal(arrow.shape.tip, path[1]);
  assert.equal(arrow.stroke.length, 5);
  assert.notEqual(arrow.stroke[2].x, arrow.stroke[4].x);
});

const { drawShape, shapeStroke } = context.NiroGeometry;
// Objects built inside the vm context have their own prototypes, so compare plain copies.
const plain = value => JSON.parse(JSON.stringify(value));

test('shape tools turn a drag into a clean circle or arrow stroke', () => {
  const drag = [{ x: 0, y: 0 }, { x: 5, y: 3 }, { x: 100, y: 50 }];
  assert.equal(shapeStroke('pen', drag), drag);
  const circle = shapeStroke('circle', drag);
  assert.equal(circle.length, 65);
  assert.deepEqual(plain(circle[0]), { x: 100, y: 25 });
  assert.ok(circle.every(point => point.x >= -1e-9 && point.x <= 100 + 1e-9 && point.y >= -1e-9 && point.y <= 50 + 1e-9));
  const arrow = shapeStroke('arrow', drag);
  assert.deepEqual(plain(arrow.slice(0, 2)), [drag[0], drag.at(-1)]);
  assert.equal(arrow.length, 5);
  assert.deepEqual(plain(shapeStroke('circle', [{ x: 1, y: 1 }])), [{ x: 1, y: 1 }], 'single points are left alone');
});

test('drawShape reports a marker where the composer docks', () => {
  const drag = [{ x: 0, y: 0 }, { x: 100, y: 50 }];
  const arrow = drawShape('arrow', drag);
  assert.deepEqual(plain([arrow.shape.kind, arrow.marker, arrow.shape.tip]), ['arrow', { x: 100, y: 50 }, { x: 100, y: 50 }]);
  const circle = drawShape('circle', drag);
  assert.deepEqual([circle.shape.kind, Math.round(circle.marker.x), Math.round(circle.marker.y)], ['circle', 100, 25]);
  const pen = drawShape('pen', drag);
  assert.equal(pen.marker, null);
  assert.equal(pen.shape.kind, classify(drag).kind);
});

test('matching stops at 12 targets and skips repeated or unidentifiable elements', () => {
  const scribble = Array.from({ length: 200 }, (_, i) => ({ x: i, y: (i % 2) * 3 }));
  const elements = Array.from({ length: 40 }, (_, i) => ({ selector: '.e' + i }));
  const pick = x => x % 5 === 0 ? null : elements[Math.floor(x / 4) % 40];
  const matches = match(scribble, { kind: 'scribble' }, pick, element => element.selector === '.e1' ? null : element);
  assert.equal(matches.length, 12);
  assert.equal(new Set(matches.map(item => item.element)).size, 12);
  assert.ok(!matches.some(item => item.target.selector === '.e1'));
});
