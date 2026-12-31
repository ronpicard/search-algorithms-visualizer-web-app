// The fourteen searches. Each takes (map, options) and returns a full trace.
// Movement is 4-connected; entering cell v costs map.cost[v]. No DOM.
import { neighbours, manhattan, reachable, rng } from './map.js';
import { Heap } from './heap.js';
import { Recorder, OP } from './trace.js';

const { OPEN, CLOSE, PRUNE, SCAN, RESET, MAP } = OP;
const INF = Infinity;

export const pathCost = (m, path) => path.reduce((s, c, i) => s + (i ? m.cost[c] : 0), 0);

function trail(parent, end) {
  const p = [];
  for (let u = end; u !== -1; u = parent[u]) p.push(u);
  return p.reverse();
}

function found(rec, m, path, extra = {}) {
  return rec.finish({ status: 'found', path, cost: pathCost(m, path), moves: path.length - 1, ...extra });
}
function none(rec, status = 'none', extra = {}) {
  return rec.finish({ status, path: null, cost: INF, moves: 0, ...extra });
}

function dfs(m) {
  const rec = new Recorder(m), n = m.wall.length, nb = [0, 0, 0, 0];
  const done = new Uint8Array(n), parent = new Int32Array(n).fill(-1);
  const stack = [[m.start, -1, 0]];
  rec.op(OPEN, m.start); rec.step('init', m.start);
  while (stack.length) {
    const [u, from, g] = stack.pop();
    if (done[u]) continue;
    done[u] = 1; parent[u] = from; // the parent is the cell we actually came from
    rec.op(CLOSE, u, g);
    if (u === m.goal) {
      const path = trail(parent, u);
      rec.step('goal', u, g, 0, { path });
      return found(rec, m, path);
    }
    for (let k = neighbours(m, u, nb); k--;) if (!done[nb[k]]) { stack.push([nb[k], u, g + 1]); rec.op(OPEN, nb[k], g + 1); }
    rec.step('expand', u, g);
  }
  rec.step('fail');
  return none(rec);
}

function bfs(m) {
  const rec = new Recorder(m), n = m.wall.length, nb = [0, 0, 0, 0];
  const depth = new Int32Array(n).fill(-1), parent = new Int32Array(n).fill(-1), q = [m.start];
  depth[m.start] = 0;
  rec.op(OPEN, m.start); rec.step('init', m.start);
  for (let head = 0; head < q.length; head++) {
    const u = q[head];
    rec.op(CLOSE, u, depth[u]);
    if (u === m.goal) {
      const path = trail(parent, u);
      rec.step('goal', u, depth[u], 0, { path });
      return found(rec, m, path);
    }
    for (let k = 0, c = neighbours(m, u, nb); k < c; k++) {
      const v = nb[k];
      if (depth[v] >= 0) continue;
      depth[v] = depth[u] + 1; parent[v] = u; q.push(v); rec.op(OPEN, v, depth[v]);
    }
    rec.step('expand', u, depth[u]);
  }
  rec.step('fail');
  return none(rec);
}

// Whole layers at a time. With both searches complete to depths a and b and no
// contact yet, every route is longer than a+b, so the first contact made while
// growing the next layer has length a+b+1 and is shortest.
function bibfs(m) {
  const rec = new Recorder(m), n = m.wall.length, nb = [0, 0, 0, 0];
  const depth = [new Int32Array(n).fill(-1), new Int32Array(n).fill(-1)];
  const parent = [new Int32Array(n).fill(-1), new Int32Array(n).fill(-1)];
  const layer = [[m.start], [m.goal]];
  depth[0][m.start] = 0; depth[1][m.goal] = 0;
  rec.op(OPEN, m.start, 0, 0); rec.op(OPEN, m.goal, 0, 1); rec.step('init', m.start);
  while (layer[0].length && layer[1].length) {
    const s = layer[0].length <= layer[1].length ? 0 : 1, next = [];
    for (const u of layer[s]) {
      rec.op(CLOSE, u, depth[s][u], s);
      for (let k = 0, c = neighbours(m, u, nb); k < c; k++) {
        const v = nb[k];
        if (depth[1 - s][v] >= 0) {
          parent[s][v] = u;
          const path = [...trail(parent[0], v), ...trail(parent[1], v).reverse().slice(1)];
          rec.step('meet', v, depth[s][u] + 1, 0, { path, side: s });
          return found(rec, m, path);
        }
        if (depth[s][v] >= 0) continue;
        depth[s][v] = depth[s][u] + 1; parent[s][v] = u; next.push(v); rec.op(OPEN, v, depth[s][v], s);
      }
      rec.step('expand', u, depth[s][u], 0, { side: s });
    }
    layer[s] = next;
  }
  rec.step('fail');
  return none(rec);
}

// Dijkstra, A*, weighted A* and greedy differ only in how the queue is ordered.
function bestFirst(m, order, { greedy = false } = {}) {
  const rec = new Recorder(m), n = m.wall.length, nb = [0, 0, 0, 0];
  const g = new Float64Array(n).fill(INF), parent = new Int32Array(n).fill(-1), done = new Uint8Array(n);
  const q = new Heap(), h = (u) => manhattan(m, u, m.goal);
  const add = (v) => { const [a, b] = order(g[v], h(v)); q.push(a, b, v, g[v]); rec.op(OPEN, v, g[v]); };
  g[m.start] = 0; add(m.start); rec.step('init', m.start, 0, h(m.start));
  while (q.size) {
    const e = q.pop(), u = e.v;
    if (done[u] ? greedy || e.g >= g[u] : e.g > g[u]) continue; // stale entry
    if (done[u] && e.g === g[u]) continue;
    done[u] = 1;
    rec.op(CLOSE, u, g[u]);
    if (u === m.goal) {
      const path = trail(parent, u);
      rec.step('goal', u, g[u], 0, { path });
      return found(rec, m, path);
    }
    for (let k = 0, c = neighbours(m, u, nb); k < c; k++) {
      const v = nb[k], ng = g[u] + m.cost[v];
      // Weighted A* may improve a closed cell; it is reopened. Greedy keeps the
      // first parent it finds, because it never looks at g.
      if (greedy ? g[v] < INF : ng >= g[v]) continue;
      g[v] = ng; parent[v] = u; done[v] = 0; add(v);
    }
    rec.step('expand', u, g[u], h(u));
  }
  rec.step('fail');
  return none(rec);
}

const dijkstra = (m) => bestFirst(m, (g) => [g, 0]);
const astar = (m) => bestFirst(m, (g, h) => [g + h, h]); // ties: closer to the goal first
const wastar = (m, o = {}) => bestFirst(m, (g, h) => [g + (o.epsilon ?? 2.5) * h, h]);
const greedy = (m) => bestFirst(m, (g, h) => [h, 0], { greedy: true });

// Depth-first branch and bound. The best complete route so far (the incumbent)
// is an upper bound; g+h is a lower bound; a branch whose lower bound cannot
// beat the incumbent is cut. A cell reached again no cheaper is also cut.
function bnb(m) {
  const rec = new Recorder(m), n = m.wall.length, nb = [0, 0, 0, 0];
  const best = new Float64Array(n).fill(INF), h = (u) => manhattan(m, u, m.goal);
  const parent = new Int32Array(n).fill(-1);
  let bound = INF, path = null, limited = false;
  const stack = [[m.start, -1, 0]];
  best[m.start] = 0;
  rec.op(OPEN, m.start); rec.step('init', m.start, 0, h(m.start));
  while (stack.length) {
    if (rec.full) { limited = true; break; }
    const [u, from, g] = stack.pop();
    if (g > best[u]) continue; // a cheaper way in was queued later
    if (g + h(u) >= bound) { rec.op(PRUNE, u, g); rec.step('prune', u, g, h(u)); continue; }
    parent[u] = from;
    rec.op(CLOSE, u, g);
    if (u === m.goal) {
      bound = g; path = trail(parent, u);
      rec.step('incumbent', u, g, 0, { path, bound });
      continue;
    }
    const kids = [];
    for (let k = 0, c = neighbours(m, u, nb); k < c; k++) {
      const v = nb[k], ng = g + m.cost[v];
      if (ng < best[v] && ng + h(v) < bound) { best[v] = ng; kids.push([v, u, ng]); rec.op(OPEN, v, ng); }
    }
    kids.sort((a, b) => b[2] + h(b[0]) - a[2] - h(a[0]) || h(b[0]) - h(a[0])); // most promising on top
    stack.push(...kids);
    rec.step('expand', u, g, h(u));
  }
  if (limited) { rec.step('limit'); return path ? found(rec, m, path, { status: 'limit' }) : none(rec, 'limit'); }
  if (!path) { rec.step('fail'); return none(rec); }
  rec.step('proved', m.goal, bound, 0, { path });
  return found(rec, m, path);
}

// Front-to-end bidirectional A*. The first contact is not good enough: stop only
// when the best joined cost is no more than the smallest f left in one queue,
// because every undiscovered route must still pass both frontiers.
function biastar(m) {
  const rec = new Recorder(m), n = m.wall.length, nb = [0, 0, 0, 0];
  const g = [new Float64Array(n).fill(INF), new Float64Array(n).fill(INF)];
  const parent = [new Int32Array(n).fill(-1), new Int32Array(n).fill(-1)];
  const q = [new Heap(), new Heap()], root = [m.start, m.goal], aim = [m.goal, m.start];
  const h = (s, u) => manhattan(m, u, aim[s]);
  let best = INF, meet = -1;
  for (const s of [0, 1]) { g[s][root[s]] = 0; q[s].push(h(s, root[s]), h(s, root[s]), root[s], 0); rec.op(OPEN, root[s], 0, s); }
  rec.step('init', m.start, 0, h(0, m.start));
  const top = (s) => { while (q[s].size && q[s].peek().g > g[s][q[s].peek().v]) q[s].pop(); return q[s].size ? q[s].peek().k1 : INF; };
  for (;;) {
    const f0 = top(0), f1 = top(1);
    if (best <= Math.max(f0, f1) || f0 === INF || f1 === INF) break;
    const s = q[0].size <= q[1].size ? 0 : 1;
    const u = q[s].pop().v, gu = g[s][u];
    rec.op(CLOSE, u, gu, s);
    let joined = false;
    for (let k = 0, c = neighbours(m, u, nb); k < c; k++) {
      const v = nb[k], ng = gu + (s ? m.cost[u] : m.cost[v]); // backward edges cost the cell being left
      if (ng >= g[s][v] || ng + h(s, v) >= best) continue;
      g[s][v] = ng; parent[s][v] = u; q[s].push(ng + h(s, v), h(s, v), v, ng); rec.op(OPEN, v, ng, s);
      if (ng + g[1 - s][v] < best) { best = ng + g[1 - s][v]; meet = v; joined = true; }
    }
    const extra = { side: s };
    if (joined) { extra.bound = best; extra.path = [...trail(parent[0], meet), ...trail(parent[1], meet).reverse().slice(1)]; }
    rec.step(joined ? 'meet' : 'expand', u, gu, h(s, u), extra);
  }
  if (meet < 0) { rec.step('fail'); return none(rec); }
  const path = [...trail(parent[0], meet), ...trail(parent[1], meet).reverse().slice(1)];
  rec.step('proved', meet, best, 0, { path });
  return found(rec, m, path);
}

// Jump point search for 4-connected grids. Every shortest route can be reordered
// to turn from horizontal to vertical only where a wall forces it, so horizontal
// jumps stop only at forced turns, and vertical jumps look sideways at each cell.
// Terrain is ignored: the pruning rule holds only when every step costs the same.
function jps(m) {
  const rec = new Recorder(m), { cols, wall } = m, n = wall.length;
  const STEP = [-cols, 1, cols, -1];
  const free = (u, d) => { // the cell one step from u in direction d, or -1
    const c = u % cols;
    if ((d === 1 && c === cols - 1) || (d === 3 && c === 0)) return -1;
    const v = u + STEP[d];
    return v < 0 || v >= n || wall[v] ? -1 : v;
  };
  const forced = (u, d) => [0, 2].filter((p) => free(u, p) >= 0 && free(u - STEP[d], p) < 0);
  let base = 0;
  const across = (u, d, mark) => {
    for (let v = free(u, d); v >= 0; v = free(v, d)) {
      if (mark) rec.op(SCAN, v, base + manhattan(m, mark, v));
      if (v === m.goal || forced(v, d).length) return v;
    }
    return -1;
  };
  const jump = (u, d) => {
    if (d & 1) return across(u, d, u);
    for (let v = free(u, d); v >= 0; v = free(v, d)) {
      rec.op(SCAN, v, base + manhattan(m, u, v));
      if (v === m.goal || across(v, 1, u) >= 0 || across(v, 3, u) >= 0) return v;
    }
    return -1;
  };
  // The direction of arrival decides the successors, so it is part of the state.
  const g = new Float64Array(n * 5).fill(INF), parent = new Int32Array(n * 5).fill(-1), done = new Uint8Array(n * 5);
  const q = new Heap(), h = (u) => manhattan(m, u, m.goal);
  const s0 = m.start * 5 + 4;
  g[s0] = 0; q.push(h(m.start), h(m.start), s0, 0);
  rec.op(OPEN, m.start); rec.step('init', m.start, 0, h(m.start));
  while (q.size) {
    const s = q.pop().v;
    if (done[s]) continue;
    done[s] = 1;
    const u = (s / 5) | 0, d = s % 5;
    base = g[s];
    rec.op(CLOSE, u, g[s]);
    if (u === m.goal) {
      const turns = trail(parent, s).map((x) => (x / 5) | 0), path = [m.start];
      for (let i = 1; i < turns.length; i++) {
        const a = turns[i - 1], b = turns[i], inc = Math.abs(a - b) >= cols && (a - b) % cols === 0 ? Math.sign(b - a) * cols : Math.sign(b - a);
        for (let v = a; v !== b;) path.push(v += inc);
      }
      rec.step('goal', u, g[s], 0, { path });
      return found(rec, m, path);
    }
    const dirs = d === 4 ? [0, 1, 2, 3] : d & 1 ? [d, ...forced(u, d)] : [d, 1, 3];
    for (const e of dirs) {
      const v = jump(u, e);
      if (v < 0) continue;
      const t = v * 5 + e, ng = g[s] + manhattan(m, u, v);
      if (ng < g[t]) { g[t] = ng; parent[t] = s; q.push(ng + h(v), h(v), t, ng); rec.op(OPEN, v, ng); }
    }
    rec.step('expand', u, g[s], h(u));
  }
  rec.step('fail');
  return none(rec);
}

function beam(m, { width = 8 } = {}) {
  const rec = new Recorder(m), n = m.wall.length, nb = [0, 0, 0, 0];
  const seen = new Uint8Array(n), depth = new Int32Array(n), parent = new Int32Array(n).fill(-1);
  const h = (u) => manhattan(m, u, m.goal);
  let layer = [m.start], cut = false;
  seen[m.start] = 1;
  rec.op(OPEN, m.start); rec.step('init', m.start, 0, h(m.start));
  while (layer.length) {
    const next = [];
    for (const u of layer) {
      rec.op(CLOSE, u, depth[u]);
      if (u === m.goal) {
        const path = trail(parent, u);
        rec.step('goal', u, depth[u], 0, { path });
        return found(rec, m, path);
      }
      for (let k = 0, c = neighbours(m, u, nb); k < c; k++) {
        const v = nb[k];
        if (seen[v]) continue;
        seen[v] = 1; depth[v] = depth[u] + 1; parent[v] = u; next.push(v); rec.op(OPEN, v, depth[v]);
      }
      rec.step('expand', u, depth[u], h(u));
    }
    next.sort((a, b) => h(a) - h(b));
    layer = next.slice(0, width);
    const lost = next.slice(width);
    if (lost.length) { cut = true; for (const v of lost) rec.op(PRUNE, v, depth[v]); rec.step('trim', -1, 0, 0, { lost: lost.length }); }
  }
  rec.step(cut ? 'missed' : 'fail');
  return none(rec, cut ? 'missed' : 'none');
}

// Textbook IDA* walks every distinct route below the threshold, which is
// exponential on a grid. A per-pass table of the cheapest arrival at each cell
// cuts repeats. It keeps the answer optimal but costs O(V) memory.
function idastar(m) {
  const rec = new Recorder(m), n = m.wall.length, nb = [0, 0, 0, 0], h = (u) => manhattan(m, u, m.goal);
  const parent = new Int32Array(n).fill(-1);
  let limit = h(m.start), pass = 0;
  rec.op(OPEN, m.start); rec.step('init', m.start, 0, limit, { bound: limit });
  for (;;) {
    pass++;
    const best = new Float64Array(n).fill(INF);
    let next = INF;
    rec.op(RESET, 0); rec.op(OPEN, m.start);
    rec.step('iterate', m.start, 0, limit, { bound: limit, pass });
    const stack = [[m.start, -1, 0]];
    best[m.start] = 0;
    while (stack.length) {
      if (rec.full) { rec.step('limit'); return none(rec, 'limit', { passes: pass }); }
      const [u, from, g] = stack.pop();
      if (g > best[u]) continue;
      parent[u] = from;
      rec.op(CLOSE, u, g);
      if (u === m.goal) {
        const path = trail(parent, u);
        rec.step('goal', u, g, 0, { path });
        return found(rec, m, path, { passes: pass });
      }
      const kids = [];
      for (let k = 0, c = neighbours(m, u, nb); k < c; k++) {
        const v = nb[k], ng = g + m.cost[v], f = ng + h(v);
        if (ng >= best[v]) continue;
        if (f > limit) { if (f < next) next = f; if (best[v] === INF) rec.op(PRUNE, v, ng); continue; }
        best[v] = ng; kids.push([v, u, ng]); rec.op(OPEN, v, ng);
      }
      kids.sort((a, b) => h(b[0]) - h(a[0]));
      stack.push(...kids);
      rec.step('expand', u, g, h(u));
    }
    if (next === INF) { rec.step('fail'); return none(rec, 'none', { passes: pass }); }
    limit = next;
  }
}

// D* Lite (Koenig and Likhachev), searching from the goal back to a moving robot.
// options.edits: [{at, cell, wall, cost}] take effect at the first move after
// step `at`, so an identical run with later edits shares the same prefix.
// options.surprises: how many obstacles appear in front of the robot by themselves.
function dstar(map, { edits = [], surprises = 0 } = {}) {
  const m = { ...map, wall: map.wall.slice(), cost: map.cost.slice() };
  const rec = new Recorder(m), n = m.wall.length, nb = [0, 0, 0, 0];
  const g = new Float64Array(n).fill(INF), rhs = new Float64Array(n).fill(INF);
  const key = new Array(n).fill(null); // live queue key per cell; anything else is stale
  let q = new Heap(), km = 0, robot = m.start, last = m.start;
  const walked = [robot], checks = [];
  const pending = [...edits].sort((a, b) => a.at - b.at);
  const calc = (u) => { const v = Math.min(g[u], rhs[u]); return [v + manhattan(m, robot, u) + km, v]; };
  const below = (a, b) => a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]);
  const put = (u) => { key[u] = calc(u); q.push(key[u][0], key[u][1], u, key[u]); };
  const update = (u) => {
    if (u !== m.goal) {
      rhs[u] = INF;
      if (!m.wall[u]) for (let k = neighbours(m, u, nb); k--;) rhs[u] = Math.min(rhs[u], g[nb[k]] + m.cost[nb[k]]);
    }
    key[u] = null;
    if (g[u] !== rhs[u]) { put(u); rec.op(OPEN, u, Math.min(g[u], rhs[u])); }
  };
  const around = (u) => { const o = [0, 0, 0, 0]; return o.slice(0, neighbours(m, u, o)); };
  const top = () => { while (q.size && q.peek().g !== key[q.peek().v]) q.pop(); return q.size ? q.peek() : null; };
  const settle = (first) => {
    let touched = 0;
    for (let e = top(); e && (below([e.k1, e.k2], calc(robot)) || rhs[robot] !== g[robot]); e = top()) {
      if (rec.full) return false;
      const u = e.v, old = [e.k1, e.k2];
      q.pop(); key[u] = null; touched++;
      if (below(old, calc(u))) { put(u); continue; }
      if (g[u] > rhs[u]) {
        g[u] = rhs[u];
        rec.op(CLOSE, u, g[u], 0);
        for (const v of around(u)) update(v);
        rec.step(first ? 'expand' : 'repair', u, g[u], manhattan(m, robot, u), { touched });
      } else {
        g[u] = INF;
        rec.op(PRUNE, u, 0);
        update(u);
        for (const v of around(u)) update(v);
        rec.step('raise', u, rhs[u], manhattan(m, robot, u), { touched });
      }
    }
    return true;
  };
  const plan = () => { // follow g downhill from the robot
    if (g[robot] === INF) return null;
    const p = [robot];
    for (let u = robot; u !== m.goal && p.length <= n;) {
      let b = -1, bc = INF;
      for (const v of around(u)) if (g[v] + m.cost[v] < bc) { bc = g[v] + m.cost[v]; b = v; }
      if (b < 0) return null;
      p.push(u = b);
    }
    return p;
  };
  const show = () => { const p = plan(); return { path: p ? [...walked.slice(0, -1), ...p] : walked.slice(), robot, walked: walked.length - 1, live: !!p }; };
  const change = (list) => { // apply map edits, then fix every edge they touched
    km += manhattan(m, last, robot); last = robot;
    let any = 0;
    for (const { cell, wall, cost } of list) {
      if (cell === robot || cell === m.goal || (m.wall[cell] === wall && m.cost[cell] === cost)) continue;
      const near = [cell, ...around(cell)]; // neighbours that could step into the cell
      m.wall[cell] = wall; m.cost[cell] = cost; any++;
      rec.op(MAP, cell, cost, wall);
      if (wall) g[cell] = INF;
      for (const u of near) update(u);
    }
    return any;
  };
  const surprise = () => { // a short bar across the planned route
    const p = plan();
    if (!p || p.length < 7) return [];
    const i = 3, c = p[i], across = Math.abs(p[i + 1] - p[i - 1]) >= 2 * m.cols ? 1 : m.cols;
    const bar = [c];
    for (const d of [-1, 1, -2, 2]) {
      const v = c + d * across;
      if (v < 0 || v >= n || (across === 1 && ((v / m.cols) | 0) !== ((c / m.cols) | 0))) continue;
      if (!m.wall[v] && v !== robot && v !== m.goal) bar.push(v);
    }
    for (const cells of [bar, [c]]) {
      const t = { ...m, wall: m.wall.slice() };
      for (const v of cells) t.wall[v] = 1;
      if (reachable(t, robot, m.goal)) return cells.map((cell) => ({ cell, wall: 1, cost: m.cost[cell] }));
    }
    return [];
  };

  rhs[m.goal] = 0; put(m.goal); rec.op(OPEN, m.goal, 0);
  rec.step('init', m.goal, 0, manhattan(m, m.start, m.goal), { robot });
  let ok = settle(true), replans = 0;
  const total = plan()?.length ?? 0;
  const due = Array.from({ length: surprises }, (_, k) => Math.floor((total * (k + 1)) / (surprises + 2)));
  if (ok) rec.step('planned', robot, g[robot], 0, show());
  for (;;) {
    if (!ok) { rec.step('limit'); return none(rec, 'limit', { replans, checks }); }
    checks.push({ robot, g: g[robot], wall: m.wall.slice(), cost: m.cost.slice() });
    const now = rec.steps - 1, list = [];
    const stuck = g[robot] === INF;
    while (pending.length && (pending[0].at <= now || stuck)) list.push(pending.shift());
    if (!stuck && due.length && walked.length > due[0]) { due.shift(); list.push(...surprise()); }
    if (list.length) {
      if (change(list)) {
        rec.step('change', list[0].cell, 0, 0, { robot, count: list.length });
        ok = settle(false); replans++;
        rec.step('planned', robot, g[robot], 0, show());
      }
      continue;
    }
    if (stuck) { rec.step('fail', robot, 0, 0, { robot }); return none(rec, 'none', { replans, checks, walked }); }
    if (robot === m.goal) break;
    let b = -1, bc = INF;
    for (const v of around(robot)) if (g[v] + m.cost[v] < bc) { bc = g[v] + m.cost[v]; b = v; }
    robot = b; walked.push(b);
    rec.step('move', robot, g[robot], 0, show());
  }
  rec.step('goal', robot, 0, 0, show());
  return found(rec, m, walked, { replans, checks });
}

// ---- RRT*: continuous space. Cell (c, r) covers [c, c+1) x [r, r+1). ----

const CLEAR = 0.16; // half-width of the traveller, in cells

export function segmentFree(m, x0, y0, x1, y1, clear = CLEAR) {
  const L = Math.hypot(x1 - x0, y1 - y0);
  if (!clear || L < 1e-9) return lineFree(m, x0, y0, x1, y1);
  const ox = (-(y1 - y0) / L) * clear, oy = ((x1 - x0) / L) * clear, ex = ((x1 - x0) / L) * clear, ey = ((y1 - y0) / L) * clear;
  return lineFree(m, x0 + ox - ex, y0 + oy - ey, x1 + ox + ex, y1 + oy + ey) && lineFree(m, x0 - ox - ex, y0 - oy - ey, x1 - ox + ex, y1 - oy + ey);
}

function lineFree(m, x0, y0, x1, y1) { // visits every cell the line crosses
  const { cols, rows, wall } = m;
  const hit = (c, r) => c < 0 || r < 0 || c >= cols || r >= rows || wall[r * cols + c] === 1;
  let c = Math.floor(x0), r = Math.floor(y0);
  const c1 = Math.floor(x1), r1 = Math.floor(y1), dx = x1 - x0, dy = y1 - y0, sc = Math.sign(dx), sr = Math.sign(dy);
  if (hit(c, r) || hit(c1, r1)) return false;
  const stepX = Math.abs(1 / dx), stepY = Math.abs(1 / dy);
  let tx = dx ? ((sc > 0 ? c + 1 : c) - x0) / dx : INF, ty = dy ? ((sr > 0 ? r + 1 : r) - y0) / dy : INF;
  for (let left = Math.abs(c1 - c) + Math.abs(r1 - r); left > 0; left--) {
    if (Math.abs(tx - ty) < 1e-9 && left > 1) { // exactly through a corner
      if (hit(c + sc, r) || hit(c, r + sr)) return false;
      c += sc; r += sr; tx += stepX; ty += stepY; left--;
    } else if (tx < ty) { c += sc; tx += stepX; } else { r += sr; ty += stepY; }
    if (hit(c, r)) return false;
  }
  return true;
}

function rrtstar(m, { samples = 4000, seed = 7 } = {}) {
  const rec = new Recorder(m), R = rng(seed), { cols, rows } = m;
  const centre = (u) => [u % cols + 0.5, ((u / cols) | 0) + 0.5];
  const [sx, sy] = centre(m.start), [ex, ey] = centre(m.goal);
  const STEP = 1.5, REACH = 2.6, BIAS = 0.06;
  const area = m.wall.reduce((s, w) => s + 1 - w, 0), gamma = 2 * Math.sqrt(1.5) * Math.sqrt(area / Math.PI) * 1.02;
  const xs = [sx], ys = [sy], first = [-1], parent = [-1], cost = [0], kids = [[]], links = [], rewires = [[]];
  let best = INF, bestAt = -1, firstCost = INF, firstAt = -1, tries = 0;
  const dist = (i, x, y) => Math.hypot(xs[i] - x, ys[i] - y);
  const route = () => {
    const p = [[ex, ey]];
    for (let i = bestAt; i !== -1; i = parent[i]) if (Math.hypot(xs[i] - p[p.length - 1][0], ys[i] - p[p.length - 1][1]) > 1e-6) p.push([xs[i], ys[i]]);
    return p.reverse();
  };
  rec.step('init', m.start, 0, Math.hypot(sx - ex, sy - ey), null, NaN);
  while (tries < samples) {
    tries++;
    const aim = R() < BIAS && best === INF;
    const px = aim ? ex : R() * cols, py = aim ? ey : R() * rows;
    let near = 0, nd = INF;
    for (let i = 0; i < xs.length; i++) { const d = (xs[i] - px) ** 2 + (ys[i] - py) ** 2; if (d < nd) { nd = d; near = i; } }
    nd = Math.sqrt(nd);
    if (nd < 0.2) continue;
    let x = 0, y = 0, t = Math.min(1, STEP / nd), clear = false;
    for (let cut = 0; cut < 3 && !clear; cut++, t /= 2) { // blocked: try a shorter move the same way
      x = xs[near] + (px - xs[near]) * t; y = ys[near] + (py - ys[near]) * t;
      clear = segmentFree(m, xs[near], ys[near], x, y);
    }
    if (!clear) continue;
    const n = xs.length, radius = Math.min(REACH, gamma * Math.sqrt(Math.log(n + 1) / (n + 1)));
    const close = [];
    let p = near, pc = cost[near] + dist(near, x, y);
    for (let i = 0; i < n; i++) {
      const d = dist(i, x, y);
      if (d > radius || i === near || !segmentFree(m, xs[i], ys[i], x, y)) continue;
      close.push([i, d]);
      if (cost[i] + d < pc) { pc = cost[i] + d; p = i; }
    }
    xs.push(x); ys.push(y); parent.push(p); first.push(p); cost.push(pc); kids.push([]); kids[p].push(n);
    const swaps = [];
    for (const [i, d] of close) {
      if (i === p || pc + d >= cost[i] - 1e-9) continue;
      const old = parent[i], gain = cost[i] - pc - d;
      kids[old].splice(kids[old].indexOf(i), 1); kids[n].push(i); parent[i] = n;
      for (const s = [i]; s.length;) { const j = s.pop(); cost[j] -= gain; s.push(...kids[j]); } // the whole subtree gets cheaper
      swaps.push([i, old]);
    }
    rewires.push(swaps);
    if (dist(n, ex, ey) <= STEP && segmentFree(m, x, y, ex, ey)) links.push(n);
    let now = INF, at = -1;
    for (const i of links) { const c = cost[i] + dist(i, ex, ey); if (c < now) { now = c; at = i; } }
    const extra = { sample: tries, swaps: swaps.length };
    let kind = swaps.length ? 'rewire' : 'expand';
    if (now < best - 1e-6) {
      if (best === INF) { kind = 'goal'; firstCost = now; firstAt = rec.steps; } else kind = 'incumbent';
      best = now; bestAt = at; extra.bound = best; extra.route = route();
    }
    rec.expanded++;
    rec.step(kind, -1, pc, 0, extra, best === INF ? NaN : best);
  }
  const tree = { xs: Float32Array.from(xs), ys: Float32Array.from(ys), first: Int32Array.from(first), rewires, cost: Float32Array.from(cost), parent: Int32Array.from(parent) };
  const done = { tree, tries, firstCost, firstAt, seriesLabel: 'Best path length', continuous: true };
  if (best === INF) { rec.step('missed', -1, 0, 0, null, NaN); return none(rec, 'missed', done); }
  rec.step('done', -1, best, 0, { route: route(), bound: best }, best);
  return rec.finish({ status: 'found', path: null, route: route(), cost: best, moves: route().length - 1, ...done });
}

export const RUN = { dfs, bfs, bibfs, bnb, dijkstra, astar, biastar, greedy, wastar, jps, beam, idastar, dstar, rrtstar };

// Cheapest route cost and fewest moves on this map; Infinity when unreachable.
export function reference(m) {
  const d = dijkstra(m), b = bfs(m);
  return { cost: d.cost, moves: b.status === 'found' ? b.moves : INF };
}
