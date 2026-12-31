// Map model, seeded randomness and generators. No DOM.
// A map is {cols, rows, wall:Uint8Array, cost:Uint8Array, start, goal}. Cells are
// indexed r*cols+c. Entering a cell costs cost[cell]; every cost is at least 1.

export const HILL = 3;
export const PEAK = 6;

export function rng(seed) {
  let a = (seed >>> 0) || 1;
  return () => { // mulberry32
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function emptyMap(cols, rows, start = 0, goal = cols * rows - 1) {
  const n = cols * rows;
  return { cols, rows, wall: new Uint8Array(n), cost: new Uint8Array(n).fill(1), start, goal };
}

export const cloneMap = (m) => ({ ...m, wall: m.wall.slice(), cost: m.cost.slice() });

export function transposeMap(m) {
  const t = emptyMap(m.rows, m.cols);
  const flip = (i) => (i % m.cols) * m.rows + ((i / m.cols) | 0);
  for (let i = 0; i < m.wall.length; i++) { t.wall[flip(i)] = m.wall[i]; t.cost[flip(i)] = m.cost[i]; }
  t.start = flip(m.start); t.goal = flip(m.goal);
  return t;
}

export const hasTerrain = (m) => m.cost.some((c, i) => c !== 1 && !m.wall[i]);

export function manhattan(m, a, b) {
  const { cols } = m;
  return Math.abs(((a / cols) | 0) - ((b / cols) | 0)) + Math.abs((a % cols) - (b % cols));
}

// Open 4-neighbours of i, written to out. Returns the count.
export function neighbours(m, i, out) {
  const { cols, wall } = m;
  const c = i % cols;
  let n = 0;
  if (i >= cols && !wall[i - cols]) out[n++] = i - cols;
  if (c < cols - 1 && !wall[i + 1]) out[n++] = i + 1;
  if (i + cols < wall.length && !wall[i + cols]) out[n++] = i + cols;
  if (c > 0 && !wall[i - 1]) out[n++] = i - 1;
  return n;
}

export function reachable(m, from = m.start, to = m.goal) {
  if (m.wall[from] || m.wall[to]) return false;
  const seen = new Uint8Array(m.wall.length);
  const stack = [from], nb = [0, 0, 0, 0];
  seen[from] = 1;
  while (stack.length) {
    const u = stack.pop();
    if (u === to) return true;
    for (let k = neighbours(m, u, nb); k--;) if (!seen[nb[k]]) { seen[nb[k]] = 1; stack.push(nb[k]); }
  }
  return false;
}

// Remove as few walls as possible so that start reaches goal (0-1 BFS).
export function carve(m) {
  m.wall[m.start] = m.wall[m.goal] = 0;
  const n = m.wall.length, dist = new Int32Array(n).fill(1e9), from = new Int32Array(n).fill(-1);
  const open = emptyMap(m.cols, m.rows);
  const nb = [0, 0, 0, 0];
  let now = [m.start], next = [];
  dist[m.start] = 0;
  while (now.length) {
    while (now.length) {
      const u = now.pop();
      for (let k = neighbours(open, u, nb); k--;) {
        const v = nb[k], d = dist[u] + m.wall[v];
        if (d < dist[v]) { dist[v] = d; from[v] = u; (m.wall[v] ? next : now).push(v); }
      }
    }
    [now, next] = [next, now];
  }
  for (let u = m.goal; u !== -1; u = from[u]) m.wall[u] = 0;
  return m;
}

const odd = (v, max) => Math.max(1, Math.min(max - 2, Math.round((v - 1) / 2) * 2 + 1));

export const MAP_KINDS = [
  { id: 'terrain', name: 'Terrain', note: 'Hills cost 3 and peaks cost 6 to enter' },
  { id: 'open', name: 'Open', note: 'Open ground with a few concave traps' },
  { id: 'scatter', name: 'Scatter', note: 'Random blocks' },
  { id: 'rooms', name: 'Rooms', note: 'Rooms joined by doorways' },
  { id: 'maze', name: 'Maze', note: 'Perfect maze: exactly one route' },
];

// cols and rows must be odd and at least 7. Every generated map is solvable.
export function generate(kind, cols, rows, seed) {
  const R = rng(seed);
  const wide = cols >= rows;
  const at = (c, r) => odd(r, rows) * cols + odd(c, cols);
  const m = emptyMap(cols, rows,
    wide ? at(cols * 0.14, rows * 0.68) : at(cols * 0.22, rows * 0.84),
    wide ? at(cols * 0.86, rows * 0.3) : at(cols * 0.78, rows * 0.14));
  if (kind === 'maze') {
    m.start = wide ? at(1, rows) : at(1, rows);
    m.goal = at(cols, 1);
    maze(m, R);
  } else if (kind === 'rooms') { m.start -= cols + 1; m.goal -= cols + 1; rooms(m, R); } // even cells are never on a dividing line
  else if (kind === 'scatter') { for (let i = 0; i < m.wall.length; i++) m.wall[i] = R() < 0.29 ? 1 : 0; }
  else if (kind === 'open') traps(m, R);
  else if (kind === 'terrain') terrain(m, R);
  else throw new Error('Unknown map kind: ' + kind);
  if (kind !== 'maze' && kind !== 'rooms') m.wall[m.start + cols] = m.wall[m.goal + cols] = 0; // nothing hides the markers
  m.cost[m.start] = m.cost[m.goal] = 1;
  return carve(m);
}

function maze(m, R) { // randomised depth-first carving on odd cells
  const { cols, rows, wall } = m;
  wall.fill(1);
  const stack = [cols + 1];
  wall[cols + 1] = 0;
  while (stack.length) {
    const u = stack[stack.length - 1], r = (u / cols) | 0, c = u % cols, opts = [];
    if (r > 2 && wall[u - 2 * cols]) opts.push(-cols);
    if (r < rows - 3 && wall[u + 2 * cols]) opts.push(cols);
    if (c > 2 && wall[u - 2]) opts.push(-1);
    if (c < cols - 3 && wall[u + 2]) opts.push(1);
    if (!opts.length) { stack.pop(); continue; }
    const d = opts[(R() * opts.length) | 0];
    wall[u + d] = wall[u + 2 * d] = 0;
    stack.push(u + 2 * d);
  }
}

function rooms(m, R) { // recursive division: walls on even lines, doors on odd lines
  const { cols, rows, wall } = m;
  const pick = (lo, hi, parity) => {
    const v = [];
    for (let i = lo; i <= hi; i++) if ((i & 1) === parity) v.push(i);
    return v.length ? v[(R() * v.length) | 0] : -1;
  };
  const split = (c0, r0, c1, r1) => {
    const w = c1 - c0 + 1, h = r1 - r0 + 1;
    if (w < 7 && h < 7) return;
    const vertical = w === h ? R() < 0.5 : w > h;
    const lo = vertical ? c0 : r0, hi = vertical ? c1 : r1;
    const line = pick(lo + 2, hi - 2, 1 - (lo & 1));
    if (line < 0) return;
    const a = vertical ? r0 : c0, b = vertical ? r1 : c1;
    for (let k = a; k <= b; k++) wall[vertical ? k * cols + line : line * cols + k] = 1;
    const doors = b - a > 9 ? 2 : 1;
    for (let d = 0; d < doors; d++) {
      const mid = (a + b) >> 1;
      const at = pick(doors === 2 && d ? mid : a, doors === 2 && !d ? mid : b, a & 1);
      if (at >= 0) wall[vertical ? at * cols + line : line * cols + at] = 0;
    }
    if (vertical) { split(c0, r0, line - 1, r1); split(line + 1, r0, c1, r1); }
    else { split(c0, r0, c1, line - 1); split(c0, line + 1, c1, r1); }
  };
  split(0, 0, cols - 1, rows - 1);
}

function traps(m, R) { // cups that open toward the start, plus loose bars
  const { cols, rows } = m;
  const set = (c, r) => { if (c >= 0 && r >= 0 && c < cols && r < rows) m.wall[r * cols + c] = 1; };
  const wide = cols >= rows;
  const span = Math.max(5, Math.round((wide ? rows : cols) * 0.5)), arm = Math.max(3, Math.round(span * 0.5));
  const cc = Math.round(cols * (wide ? 0.55 : 0.55)), cr = Math.round(rows * (wide ? 0.47 : 0.45));
  if (wide) {
    const top = cr - (span >> 1);
    for (let k = 0; k < span; k++) set(cc, top + k);
    for (let k = 1; k < arm; k++) { set(cc - k, top); set(cc - k, top + span - 1); }
  } else {
    const left = cc - (span >> 1);
    for (let k = 0; k < span; k++) set(left + k, cr);
    for (let k = 1; k < arm; k++) { set(left, cr + k); set(left + span - 1, cr + k); }
  }
  const bars = Math.round((cols * rows) / 95);
  for (let b = 0; b < bars; b++) {
    const c = (R() * cols) | 0, r = (R() * rows) | 0, len = 2 + ((R() * 4) | 0), v = R() < 0.5;
    if (Math.abs(c - cc) < arm + 2 && Math.abs(r - cr) < arm + 2) continue;
    for (let k = 0; k < len; k++) set(c + (v ? 0 : k), r + (v ? k : 0));
  }
}

function terrain(m, R) { // two octaves of value noise cut into three cost bands
  const { cols, rows } = m;
  const layer = (size) => {
    const w = Math.ceil(cols / size) + 2, h = Math.ceil(rows / size) + 2;
    const v = Array.from({ length: w * h }, R);
    const s = (t) => t * t * (3 - 2 * t);
    return (c, r) => {
      const x = c / size, y = r / size, i = x | 0, j = y | 0, fx = s(x - i), fy = s(y - j);
      const a = v[j * w + i], b = v[j * w + i + 1], d = v[(j + 1) * w + i], e = v[(j + 1) * w + i + 1];
      return (a + (b - a) * fx) * (1 - fy) + (d + (e - d) * fx) * fy;
    };
  };
  const big = layer(6.2), small = layer(2.6);
  const f = Array.from({ length: cols * rows }, (_, i) => big(i % cols, (i / cols) | 0) * 0.76 + small(i % cols, (i / cols) | 0) * 0.24);
  const sorted = [...f].sort((a, b) => a - b), q = (p) => sorted[Math.floor(p * sorted.length)];
  const hill = q(0.5), peak = q(0.74), wall = q(0.93);
  for (let i = 0; i < f.length; i++) {
    m.cost[i] = f[i] > peak ? PEAK : f[i] > hill ? HILL : 1;
    m.wall[i] = f[i] > wall || R() < 0.035 ? 1 : 0;
  }
}
