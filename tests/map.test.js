import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP_KINDS, carve, emptyMap, generate, reachable, transposeMap } from '../js/core/map.js';
import { bruteForce } from './helpers.js';

const SIZES = [[41, 25], [19, 31], [7, 7], [13, 9], [63, 35], [9, 41]];

test('every generated map is solvable, sized as asked and repeatable', () => {
  for (const { id } of MAP_KINDS) for (const [c, r] of SIZES) for (let s = 1; s <= 25; s++) {
    const m = generate(id, c, r, s);
    assert.equal(m.wall.length, c * r);
    assert.notEqual(m.start, m.goal);
    assert.ok(reachable(m) && bruteForceOk(m), `${id} ${c}x${r} seed ${s}`);
    assert.deepEqual(m, generate(id, c, r, s));
  }
});
const bruteForceOk = (m) => m.wall.length > 400 || bruteForce(m) < Infinity;

test('mazes are perfect: connected with exactly cells-1 openings', () => {
  for (const [c, r] of SIZES) {
    const m = generate('maze', c, r, 9);
    let cells = 0, edges = 0;
    for (let y = 0; y < r; y++) for (let x = 0; x < c; x++) {
      const i = y * c + x;
      if (m.wall[i]) continue;
      cells++;
      if (x < c - 1 && !m.wall[i + 1]) edges++;
      if (y < r - 1 && !m.wall[i + c]) edges++;
    }
    assert.equal(edges, cells - 1);
    for (let i = 0; i < m.wall.length; i++) if (!m.wall[i]) assert.ok(reachable(m, m.start, i));
  }
});

test('carving opens a sealed map with the fewest walls', () => {
  const m = emptyMap(9, 5, 18, 26);
  for (let r = 0; r < 5; r++) m.wall[r * 9 + 4] = 1;
  carve(m);
  assert.ok(reachable(m));
  assert.equal(m.wall.reduce((a, b) => a + b), 4);
});

test('transposing keeps the best cost and undoes itself', () => {
  for (let s = 1; s < 8; s++) {
    const m = generate('terrain', 15, 11, s), t = transposeMap(m);
    assert.equal(bruteForce(m), bruteForce(t));
    assert.deepEqual(transposeMap(t), m);
  }
});
