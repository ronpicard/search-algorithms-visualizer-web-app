// Draws one field: tiles, walls, search state, route, traveller and markers.
// It owns no search logic. Call the setters when state changes, then frame().
import * as SH from './shaders.js';
import { ST } from '../core/trace.js';
import { ramp } from '../core/colour.js';

const PAD = 3, FLOATS = 16, WALL_H = 0.9, HILL_H = 0.5, FOV = 0.3; // FOV: tangent of half the vertical view angle * 2
const TILT = 1.04, FLAT = 1.5533; // camera pitch in radians
const levelOf = (cost) => cost <= 1 ? 0 : cost <= 3 ? 0.5 : 1;
export const heightOf = (wall, cost) => wall ? WALL_H : levelOf(cost) * HILL_H;

const TILE = (() => { // top and four sides of a unit box, y in 0..1
  const v = [], quad = (n, ...p) => { for (const i of [0, 1, 2, 0, 2, 3]) v.push(...p[i], ...n); };
  const a = -0.5, b = 0.5;
  quad([0, 1, 0], [a, 1, a], [a, 1, b], [b, 1, b], [b, 1, a]);
  quad([0, 0, 1], [a, 0, b], [b, 0, b], [b, 1, b], [a, 1, b]);
  quad([0, 0, -1], [b, 0, a], [a, 0, a], [a, 1, a], [b, 1, a]);
  quad([1, 0, 0], [b, 0, b], [b, 0, a], [b, 1, a], [b, 1, b]);
  quad([-1, 0, 0], [a, 0, a], [a, 0, b], [a, 1, b], [a, 1, a]);
  return new Float32Array(v);
})();
const facets = (tris) => {
  const v = [];
  for (const [a, b, c] of tris) {
    const u = b.map((x, i) => x - a[i]), w = c.map((x, i) => x - a[i]);
    let n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const m = [0, 1, 2].map((i) => a[i] + b[i] + c[i]), L = Math.hypot(...n) * Math.sign(n[0] * m[0] + n[1] * m[1] + n[2] * m[2] || 1);
    n = n.map((x) => x / L);
    for (const p of [a, b, c]) v.push(...p, ...n);
  }
  return new Float32Array(v);
};
const GEM = facets([0, 1, 2, 3].flatMap((k) => {
  const p = (i) => [Math.cos((i * Math.PI) / 2), 0, Math.sin((i * Math.PI) / 2)];
  return [[[0, 1, 0], p(k), p(k + 1)], [[0, -1, 0], p(k), p(k + 1)]];
}));
const PUCK = facets(Array.from({ length: 28 }, (_, k) => {
  const p = (i, y) => [Math.cos((i * Math.PI) / 14), y, Math.sin((i * Math.PI) / 14)];
  return [[[0, 1, 0], p(k, 1), p(k + 1, 1)], [p(k, 1), p(k, -1), p(k + 1, 1)], [p(k + 1, 1), p(k, -1), p(k + 1, -1)]];
}).flat());

export class Stage {
  constructor(canvas) {
    this.canvas = canvas;
    this.still = false; this.quiet = false; this.pitch = TILT; this.pitchTo = TILT;
    this.inset = { t: 14, r: 14, b: 14, l: 14 };
    this.w = this.h = 1; this.dpr = 1; this.time = 0; this.age = 0;
    this.route = null; this.tree = null; this.orbs = new Float32Array(8 * 24);
    this.run = { s: 0, wait: 0, robot: false };
    this.gl = canvas.getContext('webgl2', { alpha: false, antialias: true, powerPreference: 'high-performance' });
    if (!this.gl) return;
    this.#init();
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; });
    canvas.addEventListener('webglcontextrestored', () => { this.lost = false; this.#init(); if (this.cols) this.#alloc(); this.dirty = this.treeDirty = this.routeDirty = true; });
  }

  #init() {
    const gl = this.gl, P = this.P = {};
    for (const [name, src] of Object.entries(SH)) {
      const p = gl.createProgram();
      for (const [type, text] of [[gl.VERTEX_SHADER, src.vs], [gl.FRAGMENT_SHADER, src.fs]]) {
        const s = gl.createShader(type);
        gl.shaderSource(s, text); gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(name + ': ' + gl.getShaderInfoLog(s));
        gl.attachShader(p, s);
      }
      gl.linkProgram(p);
      const u = {};
      for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) { const { name: k } = gl.getActiveUniform(p, i); u[k] = gl.getUniformLocation(p, k); }
      P[name] = { p, u };
    }
    const buf = (data) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); if (data) gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); return b; };
    const vao = (...parts) => {
      const a = gl.createVertexArray();
      gl.bindVertexArray(a);
      for (const [b, stride, attrs, div] of parts) {
        gl.bindBuffer(gl.ARRAY_BUFFER, b);
        let off = 0;
        for (const [loc, size] of attrs) { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride * 4, off * 4); if (div) gl.vertexAttribDivisor(loc, 1); off += size; }
      }
      gl.bindVertexArray(null);
      return a;
    };
    const tile = buf(TILE);
    this.bCells = buf(); this.bRibbon = buf(); this.bTree = buf(); this.bOrbs = buf();
    this.vCells = vao([tile, 6, [[0, 3], [1, 3]]], [this.bCells, FLOATS, [[2, 4], [3, 4], [4, 4], [5, 4]], true]);
    this.vTile = vao([tile, 6, [[0, 3]]]);
    this.vRibbon = vao([this.bRibbon, 7, [[0, 3], [1, 4]]]);
    this.vTree = vao([tile, 6, [[0, 3]]], [this.bTree, 8, [[1, 4], [2, 4]], true]);
    this.vOrbs = vao([tile, 6, [[0, 3]]], [this.bOrbs, 8, [[1, 4], [2, 4]], true]);
    this.vGem = vao([buf(GEM), 6, [[0, 3], [1, 3]]]);
    this.vPuck = vao([buf(PUCK), 6, [[0, 3], [1, 3]]]);
    this.tGlow = gl.createTexture(); this.tHeight = gl.createTexture();
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
    gl.clearColor(0.031, 0.035, 0.041, 1);
  }

  #alloc() {
    const gl = this.gl, W = this.cols + 2 * PAD, H = this.rows + 2 * PAD;
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    for (const [t, f, i] of [[this.tGlow, gl.RGBA, gl.RGBA8], [this.tHeight, gl.RED, gl.R8]]) {
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, i, W, H, 0, f, gl.UNSIGNED_BYTE, null);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bCells);
    gl.bufferData(gl.ARRAY_BUFFER, this.cols * this.rows * FLOATS * 4, gl.DYNAMIC_DRAW);
  }

  // A new map. `fresh` replays the entrance, tiles rising outward from the start.
  setMap(map, fresh = true) {
    const same = this.cols === map.cols && this.rows === map.rows;
    this.map = map;
    if (!same) {
      const n = map.cols * map.rows, W = map.cols + 2 * PAD, H = map.rows + 2 * PAD;
      this.cols = map.cols; this.rows = map.rows;
      this.inst = new Float32Array(n * FLOATS); this.target = new Float32Array(n * FLOATS); this.visits = new Uint16Array(n);
      this.emit = new Float32Array(W * H * 3); this.blur = new Float32Array(W * H * 3);
      this.glow = new Uint8Array(W * H * 4); this.high = new Uint8Array(W * H);
      if (this.gl) this.#alloc();
      this.goalAt = this.startAt = null;
    }
    if (fresh || !same) {
      this.age = this.still ? 9 : 0;
      const sr = (map.start / this.cols) | 0, sc = map.start % this.cols;
      this.delay = Float32Array.from({ length: map.wall.length }, (_, i) => Math.hypot(((i / this.cols) | 0) - sr, (i % this.cols) - sc) * 0.018);
      if (!this.still) for (let i = 0; i < map.wall.length; i++) { this.inst[i * FLOATS] = -0.5; this.inst[i * FLOATS + 12] = 0; }
      this.setRoute(null); this.setTree(null);
    }
    this.dirty = true;
  }

  // state: Player.s. Cells newly settled since the last call flash.
  setState(s, maxG, current = -1, overlay = null) {
    const T = this.target, n = this.cols * this.rows, col = this.tmp ??= [0, 0, 0];
    for (let i = 0; i < n; i++) {
      const o = i * FLOATS, st = s.status[i], wall = overlay?.has(i) ? overlay.get(i).wall : s.wall[i], cost = overlay?.has(i) ? overlay.get(i).cost : s.cost[i];
      const live = wall ? 0 : st;
      T[o] = heightOf(wall, cost) + (live === ST.OPEN ? 0.07 : 0);
      T[o + 1] = live === ST.CLOSED ? 1 : 0; T[o + 2] = live === ST.OPEN ? 1 : 0;
      if (live) { ramp(s.g[i] / maxG, s.side[i], col); T[o + 4] = col[0]; T[o + 5] = col[1]; T[o + 6] = col[2]; T[o + 7] = s.side[i]; }
      T[o + 8] = wall; T[o + 9] = levelOf(cost); T[o + 10] = live === ST.PRUNED ? 1 : 0; T[o + 11] = live === ST.SCANNED ? 1 : 0;
      T[o + 13] = i === current ? 1 : 0;
      if (s.visits[i] > this.visits[i] && live === ST.CLOSED && !this.still && !this.quiet) { this.inst[o + 3] = 1; for (let k = 4; k < 8; k++) this.inst[o + k] = T[o + k]; }
      this.visits[i] = s.visits[i];
    }
    this.dirty = true;
  }

  // points: [[x, z, lift]] in world units, or null. keep: how many leading points
  // are unchanged since the last route, so only the new part draws itself. whole:
  // swap in a refined route without drawing it again.
  setRoute(points, { keep = 0, walked = 0, robot = false, whole = false } = {}) {
    if (!points || points.length < 2) { this.route = null; this.run.s = 0; this.run.robot = robot; return; }
    const line = [], arcAt = [0];
    let s = 0, last = null;
    const add = (x, z, y) => { if (last) s += Math.hypot(x - last[0], z - last[1]); last = [x, z]; line.push(x, y, z, s); };
    const P = points, mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.max(a[2], b[2])];
    add(...P[0]);
    for (let i = 1; i < P.length - 1; i++) { // round each corner with a quadratic curve
      const a = mid(P[i - 1], P[i]), b = mid(P[i], P[i + 1]), p = P[i];
      const turn = Math.abs((p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0])) > 1e-4;
      const steps = turn ? 5 : 1;
      if (i === 1) add(...a);
      for (let k = 1; k <= steps; k++) {
        const t = k / steps, u = 1 - t;
        if (k === Math.ceil(steps / 2)) arcAt[i] = s;
        add(u * u * a[0] + 2 * u * t * p[0] + t * t * b[0], u * u * a[1] + 2 * u * t * p[1] + t * t * b[1], u * u * a[2] + 2 * u * t * p[2] + t * t * b[2]);
      }
    }
    add(...P[P.length - 1]); arcAt[P.length - 1] = s;
    const from = whole ? s : this.route && keep > 0 ? Math.min(this.route.head, arcAt[Math.min(keep, P.length) - 1] ?? 0) : 0;
    this.route = { line, arcAt, total: s, head: this.still ? s : from, begin: from, walked: arcAt[walked] ?? 0 };
    if (!robot && from < 0.5) this.run.s = 0;
    this.run.robot = robot; this.run.wait = 0;
    this.routeDirty = true;
  }

  // tree: {n, xs, ys, parent, cost, flash:Set} in cell coordinates, or null.
  setTree(tree, maxCost = 1) {
    if (!tree && !this.tree) return;
    this.tree = tree; this.treeDirty = true; this.dirty = true;
    if (!tree) return;
    const d = this.treeData?.length >= tree.n * 8 ? this.treeData : (this.treeData = new Float32Array(tree.n * 16));
    const col = [0, 0, 0], ox = this.cols / 2, oz = this.rows / 2;
    for (let i = 1; i < tree.n; i++) {
      const o = (i - 1) * 8, p = tree.parent[i];
      ramp(tree.cost[i] / maxCost, 0, col);
      d[o] = tree.xs[p] - ox; d[o + 1] = tree.ys[p] - oz; d[o + 2] = tree.xs[i] - ox; d[o + 3] = tree.ys[i] - oz;
      d[o + 4] = col[0]; d[o + 5] = col[1]; d[o + 6] = col[2]; d[o + 7] = tree.flash.has(i) ? 1 : 0;
    }
  }

  setFlat(flat) { this.pitchTo = flat ? FLAT : TILT; if (this.still) this.pitch = this.pitchTo; }

  resize(w, h, dpr) {
    if (w === this.w && h === this.h && dpr === this.dpr) return;
    this.w = w; this.h = h; this.dpr = dpr;
    this.canvas.width = Math.max(1, Math.round(w * dpr)); this.canvas.height = Math.max(1, Math.round(h * dpr));
  }

  #camera() {
    const { w, h, cols, rows, inset } = this, p = this.pitch, asp = w / h, f = 1 / (FOV / 2);
    const sin = Math.sin(p), cos = Math.cos(p);
    const X = cols / 2 + 0.2, Z = rows / 2 + 0.2;
    // forward = (0,-sin,-cos), up = (0,cos,-sin); eye sits back along -forward
    const extent = (d) => {
      let x0 = 9, x1 = -9, y0 = 9, y1 = -9;
      for (const x of [-X, X]) for (const z of [-Z, Z]) for (const y of [-0.1, WALL_H]) {
        const depth = d - y * sin - z * cos, nx = (x * f) / asp / depth, ny = ((y * cos - z * sin) * f) / depth;
        x0 = Math.min(x0, nx); x1 = Math.max(x1, nx); y0 = Math.min(y0, ny); y1 = Math.max(y1, ny);
      }
      return [x0, x1, y0, y1];
    };
    const aw = (2 * (w - inset.l - inset.r)) / w, ah = (2 * (h - inset.t - inset.b)) / h;
    let lo = Math.max(X, Z) * cos + 2, hi = 2000;
    for (let i = 0; i < 36; i++) { const d = (lo + hi) / 2, [a, b, c, e] = extent(d); if (b - a > aw || e - c > ah) lo = d; else hi = d; }
    const d = hi, [x0, x1, y0, y1] = extent(d);
    const ox = (inset.l - inset.r) / w - (x0 + x1) / 2, oy = (inset.b - inset.t) / h - (y0 + y1) / 2;
    const near = Math.max(0.5, d - rows - cols), far = d + rows * 2 + 60, A = (far + near) / (near - far), B = (2 * far * near) / (near - far);
    // rows of view: right(1,0,0), up(0,cos,-sin), back(0,sin,cos) with eye = back*d
    const fx = f / asp, m = this.vp ??= new Float32Array(16);
    // clip.x = fx*x + ox*w ; clip.y = f*(cos*y - sin*z) + oy*w ; clip.w = d - sin*y - cos*z ; clip.z = -A*w + B
    m[0] = fx; m[4] = -ox * sin; m[8] = -ox * cos; m[12] = ox * d;
    m[1] = 0; m[5] = f * cos - oy * sin; m[9] = -f * sin - oy * cos; m[13] = oy * d;
    m[2] = 0; m[6] = A * sin; m[10] = A * cos; m[14] = -A * d + B;
    m[3] = 0; m[7] = -sin; m[11] = -cos; m[15] = d;
    this.cam = { d, sin, cos, f, asp, ox, oy, eye: [0, d * sin, d * cos] };
  }

  project(x, y, z) {
    const m = this.vp, w = m[3] * x + m[7] * y + m[11] * z + m[15];
    return [((m[0] * x + m[4] * y + m[8] * z + m[12]) / w * 0.5 + 0.5) * this.w, (0.5 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / w * 0.5) * this.h];
  }
  cellPoint(i, y = 0) { return this.project((i % this.cols) - this.cols / 2 + 0.5, y, ((i / this.cols) | 0) - this.rows / 2 + 0.5); }

  // Cell under a canvas position. With solid, wall and hill faces are hit first.
  pick(px, py, solid = false) {
    if (!this.cam) return -1;
    const { d, sin, cos, f, asp, ox, oy, eye } = this.cam;
    const nx = ((px / this.w) * 2 - 1 - ox) * asp / f, ny = (1 - (py / this.h) * 2 - oy) / f;
    const dir = [nx, -sin + ny * cos, -cos - ny * sin];
    for (const y of solid ? [WALL_H, HILL_H, HILL_H / 2, 0] : [0]) {
      const t = (y - eye[1]) / dir[1], c = Math.floor(eye[0] + dir[0] * t + this.cols / 2), r = Math.floor(eye[2] + dir[2] * t + this.rows / 2);
      if (c < 0 || r < 0 || c >= this.cols || r >= this.rows) continue;
      const i = r * this.cols + c;
      if (y === 0 || heightOf(this.map.wall[i], this.map.cost[i]) >= y - 0.01) return i;
    }
    return -1;
  }

  #tween(dt) {
    const I = this.inst, T = this.target, n = this.cols * this.rows;
    const fast = this.still ? 1 : 1 - Math.exp(-dt * 16), slow = this.still ? 1 : 1 - Math.exp(-dt * 11), fade = Math.exp(-dt * 4.2);
    let moving = this.age < 1.6;
    for (let i = 0; i < n; i++) {
      const o = i * FLOATS;
      if (this.age < this.delay[i] && !this.still) continue;
      if (I[o + 3] > 0) { I[o + 3] = I[o + 3] < 0.01 || this.still ? 0 : I[o + 3] * fade; moving = true; }
      const lift = I[o + 3] * 0.2;
      for (let k = 0; k < 14; k++) {
        if (k === 3) continue;
        const goal = k === 12 ? 1 : k === 0 ? T[o] + lift : T[o + k], d = goal - I[o + k];
        if (d === 0) continue;
        if (Math.abs(d) < 0.002) I[o + k] = goal; else { I[o + k] += d * (k === 0 ? slow : fast); moving = true; }
      }
    }
    return moving;
  }

  #light() { // blur what the tiles emit; walls and ground pick it up
    const { cols, rows, inst: I, emit: E, blur: B, glow: G, high } = this, W = cols + 2 * PAD, H = rows + 2 * PAD;
    E.fill(0); high.fill(0);
    for (let i = 0; i < cols * rows; i++) {
      const o = i * FLOATS, k = (((i / cols) | 0) + PAD) * W + (i % cols) + PAD, p = I[o + 1] * 0.34 + I[o + 2] * 0.42 + I[o + 3] * 1.5 + I[o + 11] * 0.1;
      high[k] = Math.max(0, Math.min(255, (I[o] / 1.6) * 255));
      if (p > 0.003 && I[o + 8] < 0.5) for (let c = 0; c < 3; c++) E[k * 3 + c] = I[o + 4 + c] ** 2.2 * p;
    }
    if (this.tree) for (let i = 1; i < this.tree.n; i++) {
      const o = (i - 1) * 8, k = ((this.tree.ys[i] | 0) + PAD) * W + (this.tree.xs[i] | 0) + PAD;
      for (let c = 0; c < 3; c++) E[k * 3 + c] = Math.min(1, E[k * 3 + c] + this.treeData[o + 4 + c] ** 2.2 * (0.05 + this.treeData[o + 7] * 0.4));
    }
    const K = [0.26, 0.2, 0.11, 0.05];
    for (const [src, dst, step, len, span] of [[E, B, 3, W, 1], [B, E, W * 3, H, 0]]) {
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const at = (y * W + x) * 3, pos = span ? x : y;
        for (let c = 0; c < 3; c++) {
          let v = src[at + c] * K[0];
          for (let j = 1; j < 4; j++) { if (pos >= j) v += src[at + c - j * step] * K[j]; if (pos + j < len) v += src[at + c + j * step] * K[j]; }
          dst[at + c] = v;
        }
      }
    }
    for (let i = 0; i < W * H; i++) for (let c = 0; c < 3; c++) G[i * 4 + c] = Math.min(255, E[i * 3 + c] * 400);
    const gl = this.gl;
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.bindTexture(gl.TEXTURE_2D, this.tGlow); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, G);
    gl.bindTexture(gl.TEXTURE_2D, this.tHeight); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, W, H, gl.RED, gl.UNSIGNED_BYTE, high);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bCells); gl.bufferSubData(gl.ARRAY_BUFFER, 0, I);
  }

  #ribbon() {
    const L = this.route.line, n = L.length / 4, v = new Float32Array(n * 14);
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1) * 4, b = Math.min(n - 1, i + 1) * 4, dx = L[b] - L[a], dz = L[b + 2] - L[a + 2], m = Math.hypot(dx, dz) || 1;
      for (let k = 0; k < 2; k++) v.set([L[i * 4], L[i * 4 + 1] + 0.13, L[i * 4 + 2], -dz / m, dx / m, k ? 1 : -1, L[i * 4 + 3]], i * 14 + k * 7);
    }
    this.ribbonN = n * 2;
    this.gl.bindBuffer(this.gl.ARRAY_BUFFER, this.bRibbon);
    this.gl.bufferData(this.gl.ARRAY_BUFFER, v, this.gl.DYNAMIC_DRAW);
  }

  #along(s) {
    const L = this.route.line, n = L.length / 4;
    let i = 0, j = n - 1;
    while (j - i > 1) { const k = (i + j) >> 1; if (L[k * 4 + 3] <= s) i = k; else j = k; }
    const a = i * 4, b = j * 4, t = Math.max(0, Math.min(1, (s - L[a + 3]) / (L[b + 3] - L[a + 3] || 1)));
    return [L[a] + (L[b] - L[a]) * t, L[a + 1] + (L[b + 1] - L[a + 1]) * t, L[a + 2] + (L[b + 2] - L[a + 2]) * t];
  }

  #travel(dt) { // fills the billboard buffer; returns how many to draw
    const r = this.route, run = this.run, o = this.orbs;
    let n = 0;
    const put = (p, y, size, c, k) => { if (n < 24) o.set([p[0], p[1] + y, p[2], size, ...c, k], n++ * 8); };
    if (!r) return 0;
    r.head = Math.min(r.total, r.head + dt * Math.max(14, (r.total - r.begin) / 0.85));
    if (this.still) r.head = r.total;
    const drawn = r.head >= r.total;
    if (run.robot) run.s += (r.walked - run.s) * (this.still ? 1 : 1 - Math.exp(-dt * 14));
    else if (this.still) run.s = r.total;
    else if (drawn) {
      if (run.s < r.total) {
        const p = this.#along(run.s), i = Math.min(this.rows - 1, Math.max(0, Math.floor(p[2] + this.rows / 2))) * this.cols + Math.min(this.cols - 1, Math.max(0, Math.floor(p[0] + this.cols / 2)));
        run.s = Math.min(r.total, run.s + (dt * Math.max(8, r.total / 5)) / Math.sqrt(this.tree ? 1 : this.map.cost[i])); // slower uphill
      } else if ((run.wait += dt) > 1.1) { run.s = 0; run.wait = 0; }
    } else { put(this.#along(r.head), 0.2, 1.5, [0.8, 1, 0.88], 0.9); return n; }
    const fadeOut = run.robot ? 1 : Math.max(0, 1 - run.wait * 1.2);
    if (!this.still) for (let k = 12; k > 0; k--) { const s = run.s - k * 0.2; if (s > 0) put(this.#along(s), 0.2, 0.36 * (1 - k / 14), [0.35, 0.95, 0.6], 0.5 * (1 - k / 13) * fadeOut); }
    const at = this.#along(run.s);
    put(at, 0.24, 1.7, [0.3, 0.95, 0.58], 0.75 * fadeOut);
    put(at, 0.24, 0.3, [0.72, 1, 0.83], 2);
    return n;
  }

  frame(dt) {
    if (!this.gl || this.lost || !this.map || this.w < 8 || this.h < 8) return;
    const gl = this.gl, P = this.P;
    dt = Math.min(dt, 0.05);
    this.age += dt; if (!this.still) this.time += dt;
    this.pitch += (this.pitchTo - this.pitch) * (this.still ? 1 : 1 - Math.exp(-dt * 7));
    this.#camera();
    if (this.#tween(dt) || this.dirty) { this.#light(); this.dirty = false; }
    if (this.routeDirty && this.route) { this.#ribbon(); this.routeDirty = false; }
    if (this.treeDirty) { this.treeDirty = false; if (this.tree?.n > 1) { gl.bindBuffer(gl.ARRAY_BUFFER, this.bTree); gl.bufferData(gl.ARRAY_BUFFER, this.treeData.subarray(0, (this.tree.n - 1) * 8), gl.DYNAMIC_DRAW); } }
    const orbs = this.#travel(dt);

    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const use = (name) => {
      const { p, u } = P[name];
      gl.useProgram(p);
      gl.uniformMatrix4fv(u.uVP, false, this.vp);
      if (u.uGrid) gl.uniform2f(u.uGrid, this.cols, this.rows);
      if (u.uTime) gl.uniform1f(u.uTime, this.time);
      if (u.uGlow) { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tGlow); gl.uniform1i(u.uGlow, 0); }
      if (u.uHeight) { gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.tHeight); gl.uniform1i(u.uHeight, 1); gl.activeTexture(gl.TEXTURE0); }
      return u;
    };
    gl.disable(gl.BLEND); gl.depthMask(true);
    use('GROUND'); gl.bindVertexArray(this.vTile); gl.drawArrays(gl.TRIANGLES, 0, 6);
    use('CELLS'); gl.bindVertexArray(this.vCells); gl.drawArraysInstanced(gl.TRIANGLES, 0, 30, this.cols * this.rows);

    const ease = this.still ? 1 : 1 - Math.exp(-dt * 18);
    const world = (i) => [(i % this.cols) - this.cols / 2 + 0.5, ((i / this.cols) | 0) - this.rows / 2 + 0.5];
    for (const [k, i] of [['startAt', this.map.start], ['goalAt', this.map.goal]]) {
      const t = world(i), a = this[k] ??= t;
      a[0] += (t[0] - a[0]) * ease; a[1] += (t[1] - a[1]) * ease;
    }
    let u = use('MESH');
    const grow = Math.min(1, Math.max(0, (this.age - 0.25) * 2.4)), pop = grow * (1 + 0.5 * (1 - grow) * grow);
    gl.uniform4f(u.uAt, this.startAt[0], 0.1, this.startAt[1], 0); gl.uniform3f(u.uScale, 0.44 * pop, 0.14, 0.44 * pop); gl.uniform3f(u.uTint, 0.26, 0.86, 0.5);
    gl.bindVertexArray(this.vPuck); gl.drawArrays(gl.TRIANGLES, 0, PUCK.length / 6);
    gl.uniform4f(u.uAt, this.goalAt[0], 0.85 + Math.sin(this.time * 2.2) * 0.07, this.goalAt[1], this.time * 1.1); gl.uniform3f(u.uScale, 0.46 * pop, 0.74 * pop, 0.46 * pop); gl.uniform3f(u.uTint, 1, 0.72, 0.36);
    gl.bindVertexArray(this.vGem); gl.drawArrays(gl.TRIANGLES, 0, GEM.length / 6);

    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
    if (this.tree?.n > 1) { use('TREE'); gl.bindVertexArray(this.vTree); gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, this.tree.n - 1); }
    if (this.route) {
      const r = this.route;
      u = use('RIBBON'); gl.bindVertexArray(this.vRibbon);
      gl.uniform1f(u.uHead, r.head + (r.head >= r.total ? 1 : 0)); gl.uniform1f(u.uWalked, this.run.robot ? this.run.s : -1);
      gl.uniform1f(u.uMotion, this.still ? 0 : 1); gl.uniform3f(u.uTint, 0.5, 1, 0.7);
      const pass = (halo, width, alpha) => { gl.uniform1f(u.uHalo, halo); gl.uniform1f(u.uWidth, width); gl.uniform1f(u.uAlpha, alpha); gl.drawArrays(gl.TRIANGLE_STRIP, 0, this.ribbonN); };
      pass(1, 0.85, 0.8);
      gl.depthFunc(gl.GREATER); pass(0, 0.17, 0.38); // faint where a wall hides it
      gl.depthFunc(gl.LEQUAL); pass(0, 0.2, 1);
    }
    if (orbs) {
      u = use('ORB'); const c = this.cam;
      gl.uniform3f(u.uRight, 1, 0, 0); gl.uniform3f(u.uUp, 0, c.cos, -c.sin); gl.uniform3f(u.uEye, ...c.eye);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.bOrbs); gl.bufferData(gl.ARRAY_BUFFER, this.orbs.subarray(0, orbs * 8), gl.DYNAMIC_DRAW);
      gl.bindVertexArray(this.vOrbs); gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, orbs);
    }
    gl.bindVertexArray(null);
  }
}
