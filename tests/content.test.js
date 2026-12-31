import test from 'node:test';
import assert from 'node:assert/strict';
import { ALGOS, GROUPS, narrate, verdict } from '../js/core/content.js';
import { RUN, reference } from '../js/core/algorithms.js';
import { generate, hasTerrain, emptyMap } from '../js/core/map.js';
import { ramp } from '../js/core/colour.js';

test('all fourteen algorithms are listed once with content', () => {
  const ids = GROUPS.flatMap((g) => g.ids);
  assert.equal(ids.length, 14);
  assert.deepEqual([...ids].sort(), Object.keys(RUN).sort());
  assert.deepEqual([...ids].sort(), Object.keys(ALGOS).sort());
});

test('every step of every run has narration and a valid code line', () => {
  const sealed = emptyMap(9, 9, 40, 80);
  sealed.wall[79] = sealed.wall[71] = 1;
  for (const m of [generate('terrain', 21, 15, 2), generate('scatter', 21, 15, 3), generate('maze', 13, 13, 3), sealed]) for (const id in RUN) {
    const t = RUN[id](m, { samples: 400, surprises: 2, width: 3 });
    for (let i = 0; i < t.steps; i++) {
      const line = ALGOS[id].lines[t.kind[i]];
      assert.ok(line?.length, `${id}: no code line for ${t.kind[i]}`);
      for (const l of line) assert.ok(ALGOS[id].code[l], id);
      const text = narrate(id, t, i, {});
      assert.ok(text && !/undefined|NaN|null|Infinity/.test(text), `${id} ${t.kind[i]}: ${text}`);
    }
    assert.ok(!/undefined|NaN/.test(verdict(id, t, reference(m), hasTerrain(m)).text));
  }
});

test('guarantees are only claimed when they hold', () => {
  for (let s = 1; s < 60; s++) for (const kind of ['terrain', 'scatter', 'open']) {
    const m = generate(kind, 21, 15, s), ref = reference(m), terrain = hasTerrain(m);
    for (const id in RUN) {
      const t = RUN[id](m, { samples: 50 }), v = verdict(id, t, ref, terrain);
      if (['dijkstra', 'astar', 'biastar', 'bnb', 'idastar', 'dstar'].includes(id)) assert.equal(v.text, 'Cheapest route, guaranteed', id);
    }
  }
});

test('colour ramps rise steadily in lightness', () => {
  const lin = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  for (const side of [0, 1]) {
    const L = Array.from({ length: 21 }, (_, i) => {
      const [r, g, b] = ramp(i / 20, side), y = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
      return 116 * Math.cbrt(y) - 16;
    });
    const steps = L.slice(1).map((v, i) => v - L[i]);
    assert.ok(Math.min(...steps) > 0 && Math.max(...steps) / Math.min(...steps) < 2.2, `${steps.map((x) => x.toFixed(1))}`);
  }
});
