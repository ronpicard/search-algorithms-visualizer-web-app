import test from 'node:test';
import assert from 'node:assert/strict';
import { RUN, segmentFree, reference } from '../js/core/algorithms.js';
import { Player, STEP_LIMIT, ST } from '../js/core/trace.js';
import { emptyMap, generate, MAP_KINDS, hasTerrain, rng } from '../js/core/map.js';
import { bruteForce, randomMap, checkPath } from './helpers.js';

const MAPS = 400;
const cheapest = ['dijkstra', 'astar', 'biastar', 'bnb', 'idastar', 'dstar'];
const shortest = ['bfs', 'bibfs', 'jps'];
const complete = [...cheapest, ...shortest, 'dfs', 'greedy', 'wastar'];

for (const terrain of [false, true]) {
  const maps = Array.from({ length: MAPS }, (_, s) => randomMap(s, terrain));
  const cost = maps.map((m) => bruteForce(m)), moves = maps.map((m) => bruteForce(m, m.start, m.goal, true));
  const label = terrain ? 'weighted terrain' : 'uniform cost';

  test(`the ${label} set covers solvable and unsolvable maps`, () => {
    const bad = cost.filter((c) => c === Infinity).length;
    assert.ok(bad > 30 && bad < MAPS - 200, `${bad} unsolvable`);
  });
  for (const id of complete) {
    test(`${id} on ${MAPS} maps, ${label}`, () => {
      maps.forEach((m, i) => {
        const r = RUN[id](m), at = `${id} map ${i}`;
        if (cost[i] === Infinity) { assert.equal(r.status, 'none', at); return; }
        assert.equal(r.status, 'found', at);
        checkPath(assert, m, r.path, at);
        if (cheapest.includes(id)) assert.equal(r.cost, cost[i], at + ': cheapest');
        if (shortest.includes(id)) assert.equal(r.moves, moves[i], at + ': fewest moves');
      });
    });
  }
  test(`beam never invents a route, ${label}`, () => {
    let missed = 0;
    maps.forEach((m, i) => {
      const r = RUN.beam(m, { width: 3 });
      if (r.status === 'found') checkPath(assert, m, r.path, 'beam ' + i);
      else if (cost[i] === Infinity) assert.ok(['none', 'missed'].includes(r.status));
      else { assert.equal(r.status, 'missed'); missed++; }
    });
    assert.ok(missed > 0, 'a narrow beam should sometimes miss');
  });
  test(`weighted A* stays within epsilon of the best cost, ${label}`, () => {
    for (const epsilon of [1, 1.5, 2.5, 5]) maps.forEach((m, i) => {
      if (cost[i] === Infinity) return;
      const r = RUN.wastar(m, { epsilon });
      assert.ok(r.cost <= epsilon * cost[i] + 1e-9, `map ${i}, epsilon ${epsilon}`);
      if (epsilon === 1) assert.equal(r.cost, cost[i]);
    });
  });
}

test('BFS, DFS and greedy really are not cheapest on some terrain', () => {
  for (const id of ['bfs', 'dfs', 'greedy', 'jps']) {
    let worse = 0;
    for (let s = 0; s < 60; s++) { const m = randomMap(s, true), r = RUN[id](m); if (r.path && r.cost > bruteForce(m)) worse++; }
    assert.ok(worse > 0, id);
  }
});

test('D* Lite replans to the true optimum after every change', () => {
  let changes = 0, blocked = 0;
  for (let s = 0; s < 250; s++) {
    const m = randomMap(s, s % 2 === 1);
    if (bruteForce(m) === Infinity) continue;
    const R = rng(s + 999), edits = [];
    for (let k = 0; k < 12; k++) {
      const cell = (R() * m.wall.length) | 0, wall = R() < 0.6 ? 1 : 0;
      edits.push({ at: (R() * 60) | 0, cell, wall, cost: 1 + ((R() * 6) | 0) });
    }
    const r = RUN.dstar(m, { edits, surprises: s % 3 });
    changes += r.replans;
    assert.ok(['found', 'none'].includes(r.status));
    if (r.status === 'none') blocked++;
    for (const c of r.checks) assert.equal(c.g, bruteForce({ ...m, wall: c.wall, cost: c.cost }, c.robot), `map ${s}`);
  }
  assert.ok(changes > 200, `${changes} replans`);
  assert.ok(blocked > 0);
});

test('D* Lite stays optimal on long walks with bursts of changes', () => {
  let changes = 0;
  for (let s = 1; s <= 160; s++) {
    const m = generate(s % 2 ? 'terrain' : 'scatter', 21, 15, s), R = rng(s), edits = [];
    for (let k = 0; k < 40; k++) {
      const at = 100 + ((R() * 400) | 0), cell = (R() * m.wall.length) | 0;
      edits.push({ at, cell, wall: R() < 0.45 ? 1 : 0, cost: 1 + ((R() * 6) | 0) });
    }
    const r = RUN.dstar(m, { edits });
    changes += r.replans;
    for (const c of r.checks) assert.equal(c.g, bruteForce({ ...m, wall: c.wall, cost: c.cost }, c.robot), `map ${s}`);
  }
  assert.ok(changes > 300, `${changes} replans`);
});

test('a later D* Lite edit leaves the earlier steps untouched', () => {
  const m = generate('scatter', 25, 17, 4), a = RUN.dstar(m, { surprises: 1 }), at = Math.floor(a.steps * 0.9);
  const cell = a.path.at(-3), b = RUN.dstar(m, { surprises: 1, edits: [{ at, cell, wall: 1, cost: 1 }] });
  assert.deepEqual([...a.cur.slice(0, at)], [...b.cur.slice(0, at)]);
  assert.notDeepEqual(a.path, b.path);
});

test('no search runs away on generated maps, sealed goals included', () => {
  for (const { id: kind } of MAP_KINDS) for (const [c, r] of [[45, 27], [19, 31]]) for (let s = 1; s <= 6; s++) {
    const m = generate(kind, c, r, s), sealed = generate(kind, c, r, s);
    for (const d of [-1, 1, -c, c]) if (sealed.goal + d !== sealed.start) sealed.wall[sealed.goal + d] = 1;
    for (const id of Object.keys(RUN)) {
      const t = performance.now(), a = RUN[id](m, { samples: 600 }), b = RUN[id](sealed, { samples: 600 });
      assert.ok(performance.now() - t < 1500, `${id} on ${kind} took too long`);
      assert.ok(a.steps <= STEP_LIMIT + 2 && b.steps <= STEP_LIMIT + 2);
      assert.equal(b.path, null, `${id} cannot reach a sealed goal`);
    }
  }
});

test('stepping backward matches a fresh forward replay', () => {
  for (const kind of ['terrain', 'scatter']) {
    const m = generate(kind, 21, 15, 3);
    for (const id of Object.keys(RUN)) {
      const t = RUN[id](m, { samples: 500, surprises: 2 }), p = new Player(t, m).seek(t.steps - 1);
      for (const f of [0.8, 0.31, 0.6, 0, 1]) {
        const i = Math.floor((t.steps - 1) * f), q = new Player(t, m).seek(i);
        p.seek(i);
        assert.deepEqual(p.s, q.s, `${id} at ${i}`);
        assert.deepEqual(p.sticky, q.sticky);
      }
    }
  }
});

test('recorded frontier size matches the replayed cells', () => {
  const m = generate('terrain', 21, 15, 5);
  for (const id of ['bfs', 'astar', 'biastar', 'dstar', 'beam']) {
    const t = RUN[id](m, {}), p = new Player(t, m);
    for (let i = 0; i < t.steps; i += 17) assert.equal(p.seek(i).s.status.filter((x) => x === ST.OPEN).length, t.series[i], id);
  }
});

test('RRT* routes are clear, respect the lower bound and improve toward it', () => {
  const m = emptyMap(15, 11);
  m.start = 5 * 15 + 1; m.goal = 5 * 15 + 13;
  for (let r = 2; r < 9; r++) m.wall[r * 15 + 7] = 1;
  // Exact any-angle optimum around the bar for a point: both top corners.
  const best = 2 * Math.hypot(5.5, 3.5) + 1;
  for (let seed = 1; seed <= 6; seed++) {
    const t = RUN.rrtstar(m, { samples: 4000, seed });
    assert.equal(t.status, 'found');
    let L = 0;
    for (let i = 1; i < t.route.length; i++) {
      const [a, b] = t.route[i - 1], [c, d] = t.route[i];
      L += Math.hypot(a - c, b - d);
      for (let k = 0; k <= 200; k++) assert.ok(!m.wall[Math.floor(b + ((d - b) * k) / 200) * 15 + Math.floor(a + ((c - a) * k) / 200)]);
    }
    assert.ok(Math.abs(L - t.cost) < 1e-6, 'reported cost is the drawn length');
    assert.ok(t.cost >= best && t.cost < best * 1.05, `${t.cost} against ${best}`);
    assert.ok(t.cost <= t.firstCost);
    for (let i = 1; i < t.tree.xs.length; i++) { // costs stay consistent through rewiring
      const p = t.tree.parent[i];
      assert.ok(Math.abs(t.tree.cost[i] - t.tree.cost[p] - Math.hypot(t.tree.xs[i] - t.tree.xs[p], t.tree.ys[i] - t.tree.ys[p])) < 1e-3);
    }
  }
});

test('segments cannot slip between diagonal walls', () => {
  const m = emptyMap(2, 2);
  m.wall[1] = m.wall[2] = 1;
  assert.equal(segmentFree(m, 0.5, 0.5, 1.5, 1.5, 0), false);
  assert.equal(segmentFree(emptyMap(2, 2), 0.5, 0.5, 1.5, 1.5), true);
});

test('reference agrees with brute force', () => {
  for (let s = 0; s < 40; s++) { const m = randomMap(s, true); assert.deepEqual(reference(m), { cost: bruteForce(m), moves: bruteForce(m, m.start, m.goal, true) }); }
  assert.ok(hasTerrain(generate('terrain', 21, 15, 1)));
});
