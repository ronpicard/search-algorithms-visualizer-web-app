import { emptyMap, rng, HILL, PEAK } from '../js/core/map.js';

// Bellman-Ford over every edge until nothing changes. Shares no code with the
// searches under test, so it is an independent reference.
export function bruteForce(m, from = m.start, to = m.goal, unit = false) {
  const { cols, rows, wall, cost } = m, d = new Array(cols * rows).fill(Infinity);
  d[from] = 0;
  for (let changed = true; changed;) {
    changed = false;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const v = r * cols + c;
      if (wall[v]) continue;
      for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const y = r + dr, x = c + dc;
        if (y < 0 || x < 0 || y >= rows || x >= cols || wall[y * cols + x]) continue;
        const n = d[y * cols + x] + (unit ? 1 : cost[v]);
        if (n < d[v]) { d[v] = n; changed = true; }
      }
    }
  }
  return d[to];
}

// Raw random maps, deliberately not repaired: many have no route.
export function randomMap(seed, terrain) {
  const R = rng(seed * 7919 + 13), cols = 4 + ((R() * 14) | 0), rows = 4 + ((R() * 12) | 0), n = cols * rows;
  const m = emptyMap(cols, rows), density = 0.05 + R() * 0.4;
  for (let i = 0; i < n; i++) {
    m.wall[i] = R() < density ? 1 : 0;
    if (terrain) { const t = R(); m.cost[i] = t < 0.5 ? 1 : t < 0.8 ? HILL : PEAK; }
  }
  m.start = (R() * n) | 0;
  do m.goal = (R() * n) | 0; while (m.goal === m.start);
  m.wall[m.start] = m.wall[m.goal] = 0;
  return m;
}

export function checkPath(assert, m, path, label) {
  assert.equal(path[0], m.start, label + ': begins at the start');
  assert.equal(path.at(-1), m.goal, label + ': ends at the goal');
  for (let i = 0; i < path.length; i++) {
    assert.ok(!m.wall[path[i]], label + ': avoids walls');
    if (!i) continue;
    const a = path[i - 1], b = path[i];
    const step = Math.abs((a % m.cols) - (b % m.cols)) + Math.abs(((a / m.cols) | 0) - ((b / m.cols) | 0));
    assert.equal(step, 1, label + ': moves one cell at a time');
  }
}
