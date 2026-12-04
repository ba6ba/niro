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
