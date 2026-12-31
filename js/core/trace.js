// A trace is the full recording of one run: per-step cell operations that the
// player replays forward, or restores from snapshots to go backward. No DOM.

export const OP = { OPEN: 1, CLOSE: 2, PRUNE: 3, SCAN: 4, RESET: 5, MAP: 6 };
export const ST = { NONE: 0, SCANNED: 1, OPEN: 2, CLOSED: 3, PRUNED: 4 };
export const STEP_LIMIT = 150000;

class Grow {
  constructor(T, n = 4096) { this.a = new T(n); this.n = 0; }
  push(v) {
    if (this.n === this.a.length) { const b = new this.a.constructor(this.n * 2); b.set(this.a); this.a = b; }
    this.a[this.n++] = v;
  }
}

export class Recorder {
  constructor(map) {
    this.cells = map.wall.length;
    this.status = new Uint8Array(this.cells);
    this.type = new Grow(Uint8Array); this.cell = new Grow(Int32Array);
    this.val = new Grow(Float32Array); this.side = new Grow(Uint8Array);
    this.end = new Grow(Uint32Array); this.kind = []; this.cur = new Grow(Int32Array);
    this.g = new Grow(Float32Array); this.h = new Grow(Float32Array);
    this.expandedAt = new Grow(Uint32Array); this.openedAt = new Grow(Uint8Array); this.series = new Grow(Float32Array);
    this.extra = new Map(); // step -> {path, robot, bound, ...}
    this.open = 0; this.expanded = 0; this.maxOpen = 0; this.maxG = 1; this.opened = 0;
  }
  get steps() { return this.end.n; }
  get full() { return this.end.n >= STEP_LIMIT; }
  op(t, cell, val = 0, side = 0) {
    this.type.push(t); this.cell.push(cell); this.val.push(val); this.side.push(side);
    if (t === OP.RESET) { this.status.fill(0); this.open = 0; return; }
    if (t === OP.MAP) return;
    const was = this.status[cell];
    if (t === OP.SCAN) { if (!was) this.status[cell] = ST.SCANNED; return; }
    if (was === ST.OPEN && t !== OP.OPEN) this.open--;
    if (was !== ST.OPEN && t === OP.OPEN) this.open++;
    this.status[cell] = t === OP.OPEN ? ST.OPEN : t === OP.CLOSE ? ST.CLOSED : ST.PRUNED;
    if (t === OP.OPEN) this.opened++;
    if (t === OP.CLOSE) this.expanded++;
    if (val > this.maxG && val < Infinity) this.maxG = val;
  }
  step(kind, cell = -1, g = 0, h = 0, extra = null, series = this.open) {
    if (this.open > this.maxOpen) this.maxOpen = this.open;
    if (extra) this.extra.set(this.end.n, extra);
    this.openedAt.push(this.opened); this.opened = 0;
    this.end.push(this.type.n); this.kind.push(kind); this.cur.push(cell);
    this.g.push(g); this.h.push(h); this.expandedAt.push(this.expanded); this.series.push(series);
  }
  finish(result) {
    const trim = (x) => x.a.subarray(0, x.n);
    return {
      cells: this.cells, steps: this.end.n, type: trim(this.type), cell: trim(this.cell), val: trim(this.val),
      side: trim(this.side), end: trim(this.end), kind: this.kind, cur: trim(this.cur), g: trim(this.g), h: trim(this.h),
      expandedAt: trim(this.expandedAt), openedAt: trim(this.openedAt), series: trim(this.series), seriesLabel: 'Frontier size', extra: this.extra,
      maxG: this.maxG, maxOpen: this.maxOpen, expanded: this.expanded, ...result,
    };
  }
}

// Replays a trace. State arrays always describe "after step i"; i = -1 is blank.
export class Player {
  constructor(trace, map) {
    this.t = trace; this.map = map; this.i = -1;
    const n = trace.cells;
    this.s = { status: new Uint8Array(n), side: new Uint8Array(n), g: new Float32Array(n), wall: map.wall.slice(), cost: map.cost.slice(), visits: new Uint16Array(n) };
    this.every = Math.max(250, Math.ceil(trace.steps / 200)); // steps between snapshots
    this.snaps = [this.#copy()];
    this.sticky = { path: null, robot: -1, bound: null, walked: 0, pass: 0 };
    this.marks = [...trace.extra.entries()].filter(([, e]) => 'path' in e || 'robot' in e || 'bound' in e || 'route' in e).sort((a, b) => a[0] - b[0]);
    this.mark = 0;
  }
  #copy() { const s = this.s; return { status: s.status.slice(), side: s.side.slice(), g: s.g.slice(), wall: s.wall.slice(), cost: s.cost.slice(), visits: s.visits.slice() }; }
  #apply(i) {
    const t = this.t, s = this.s;
    for (let k = i ? t.end[i - 1] : 0; k < t.end[i]; k++) {
      const c = t.cell[k], ty = t.type[k];
      if (ty === OP.RESET) { s.status.fill(0); s.visits.fill(0); continue; }
      if (ty === OP.MAP) { s.wall[c] = t.side[k]; s.cost[c] = t.val[k]; if (t.side[k]) s.status[c] = 0; continue; }
      if (ty === OP.SCAN) { if (!s.status[c]) { s.status[c] = ST.SCANNED; s.g[c] = t.val[k]; s.side[c] = t.side[k]; } continue; }
      s.status[c] = ty === OP.OPEN ? ST.OPEN : ty === OP.CLOSE ? ST.CLOSED : ST.PRUNED;
      s.side[c] = t.side[k]; s.g[c] = t.val[k];
      if (ty === OP.CLOSE) s.visits[c]++;
    }
    if ((i + 1) % this.every === 0 && this.snaps.length === (i + 1) / this.every) this.snaps.push(this.#copy());
  }
  seek(i) {
    i = Math.max(-1, Math.min(this.t.steps - 1, i));
    if (i < this.i) {
      const k = Math.min(this.snaps.length - 1, Math.floor((i + 1) / this.every)), from = this.snaps[k];
      for (const key in from) this.s[key].set(from[key]);
      this.i = k * this.every - 1;
      this.mark = 0; this.sticky = { path: null, robot: -1, bound: null, walked: 0, pass: 0 };
    }
    while (this.i < i) this.#apply(++this.i);
    while (this.mark < this.marks.length && this.marks[this.mark][0] <= i) Object.assign(this.sticky, this.marks[this.mark++][1]);
    return this;
  }
}
