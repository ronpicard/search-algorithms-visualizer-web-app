// Page state and wiring. A lane is one algorithm running on one stage; compare
// mode has two lanes on the same map, driven by a single step clock.
import { generate, transposeMap, hasTerrain, reachable, cloneMap, HILL, PEAK, MAP_KINDS } from './core/map.js';
import { RUN, reference } from './core/algorithms.js';
import { Player } from './core/trace.js';
import { ALGOS, GROUPS, narrate, verdict } from './core/content.js';
import { Stage, heightOf } from './render/stage.js';
import { headline, icon, mini, spark, summary, view, finished, RAMPS } from './panel.js';

const $ = (id) => document.getElementById(id);
const WIDE = matchMedia('(min-width: 1000px) and (min-height: 560px)');
const SIDE = matchMedia('(max-height: 559px) and (orientation: landscape) and (min-width: 560px)');
const CALM = matchMedia('(prefers-reduced-motion: reduce)');
const ORDER = GROUPS.flatMap((g) => g.ids);
const SPEEDS = [0.25, 0.5, 1, 2, 4];
const dpr = () => Math.min(2, window.devicePixelRatio || 1);
const defaults = () => ({ epsilon: 2.5, width: 8, samples: 4000 });

const app = {
  lanes: [], active: 0, map: null, kind: 'terrain', seed: 10, edited: false,
  ref: { cost: Infinity, moves: Infinity }, terrain: false, rank: {}, rankKey: 0,
  idx: 0, total: 0, rate: 60, playing: false, speed: 1, brush: 'wall', tab: 'explain', flat: false,
};

// ---------- lanes and runs ----------

function makeLane(id) {
  const el = document.createElement('div');
  el.className = 'lane';
  el.innerHTML = `<canvas aria-label="Map"></canvas>
    <button class="knob" data-knob="start" aria-label="Start. Arrow keys move it."><span>Start</span></button>
    <button class="knob" data-knob="goal" aria-label="Goal. Arrow keys move it."><span>Goal</span></button>
    <div class="head"><button><b></b><span></span></button><span class="count"></span></div>
    <div class="foot"><div class="param" hidden></div><div class="key"><span>Cost so far</span><i></i></div></div>`;
  $('stages').append(el);
  const lane = { id, el, params: defaults(), edits: [], base: null, trace: null, player: null, shown: -2, stage: new Stage(el.querySelector('canvas')) };
  if (!lane.stage.gl) el.insertAdjacentHTML('beforeend', '<p class="nogl">This field needs WebGL 2, which this browser has turned off.</p>');
  lane.stage.still = CALM.matches;
  lane.stage.setFlat(app.flat); lane.stage.pitch = lane.stage.pitchTo;
  lane.head = el.querySelector('.head button');
  lane.head.onclick = () => { setActive(app.lanes.indexOf(lane)); };
  lane.count = el.querySelector('.count');
  lane.knobs = { start: el.querySelector('[data-knob=start]'), goal: el.querySelector('[data-knob=goal]') };
  bindField(lane);
  watcher.observe(el);
  return lane;
}

function compute(lane, live = false) {
  if (!live) { lane.base = cloneMap(app.map); lane.edits = []; }
  const options = { ...lane.params, seed: app.seed };
  if (lane.id === 'dstar') { options.edits = lane.edits; options.surprises = 1; }
  lane.trace = RUN[lane.id](lane.base, options);
  lane.player = new Player(lane.trace, lane.base);
  lane.stage.map = { ...lane.base, wall: lane.player.s.wall, cost: lane.player.s.cost };
  lane.shape = null; lane.shown = -2;
}

function measure() {
  app.total = Math.max(...app.lanes.map((l) => l.trace.steps)) - 1;
  $('seek').max = app.total;
}
function pace() { // steps per second at 1x: long runs are compressed, short ones savoured
  app.rate = Math.max(6, app.total / Math.min(16, Math.max(4.5, 3.5 + app.total / 85)));
}

function restart(play = true) {
  for (const l of app.lanes) compute(l);
  measure(); pace();
  app.idx = 0;
  if (CALM.matches) { app.idx = app.total; play = false; }
  setPlaying(play);
}

function newMap({ kind = app.kind, seed = 1 + ((Math.random() * 99999) | 0), fresh = true } = {}) {
  app.kind = kind; app.seed = seed; app.edited = false;
  const [c, r] = dims();
  app.map = generate(kind, c, r, seed);
  mapChanged();
  restart();
  for (const l of app.lanes) l.stage.setMap(l.stage.map, fresh);
  paintKinds();
}

function mapChanged() {
  app.ref = reference(app.map);
  app.terrain = hasTerrain(app.map);
  clearTimeout(app.rankTimer);
  app.rankTimer = setTimeout(rankAll, 350);
}

// Runs every algorithm on the current map, one per tick so playback stays smooth.
function rankAll() {
  const map = cloneMap(app.map), todo = ORDER.filter((id) => id !== 'rrtstar'), key = ++app.rankRun || (app.rankRun = 1), params = app.lanes[app.active].params, out = {};
  const next = () => {
    if (key !== app.rankRun) return;
    const id = todo.shift();
    if (!id) {
      app.rank = out; app.rankKey++;
      for (const b of $('algos').querySelectorAll('.algo')) {
        const r = out[b.dataset.algo];
        if (!r) continue;
        b.style.setProperty('--share', Math.min(1, r.expanded / map.wall.length)); b.querySelector('.n').textContent = r.expanded;
      }
      app.stale = true;
      return;
    }
    const { cost, expanded, path, status } = RUN[id](map, { ...params, surprises: 0 });
    out[id] = { cost, expanded, path: !!path, status };
    setTimeout(next, 12);
  };
  next();
}

// Space kept clear around the board for the labels and controls over the field.
function insets() {
  const wide = WIDE.matches, one = app.lanes.length === 1, param = app.lanes.some((l) => !l.el.querySelector('.param').hidden);
  return { l: 12, r: 12, t: wide && one ? 26 : 40, b: wide ? (one ? 52 : param ? 58 : 14) : one && param ? 60 : 10 };
}

// Grid shape follows the space it has to fill, so a phone gets a tall map.
function dims() {
  const el = app.lanes[0].el, i = insets(), w = Math.max(120, el.clientWidth - i.l - i.r), h = Math.max(90, el.clientHeight - i.t - i.b);
  const cell = Math.sqrt(w * h) / (21 + 8 * Math.min(1, Math.max(0, (Math.sqrt(w * h) - 380) / 380)));
  const oddly = (v) => Math.max(9, Math.round((v - 1) / 2) * 2 + 1);
  return [oddly(w / cell), oddly(h / cell / 0.8)];
}

const watcher = new ResizeObserver(() => { clearTimeout(app.sizeTimer); app.sizeTimer = setTimeout(refit, app.map ? 160 : 0); });
function refit() {
  if (!app.lanes[0]?.el.clientWidth) return;
  if (!app.map) return newMap({ kind: app.kind, seed: app.seed });
  const [c, r] = dims(), m = app.map;
  if (app.edited) {
    if ((c > r) === (m.cols > m.rows) || Math.abs(c - r) < 5) return;
    app.map = transposeMap(m); // keep a drawn map, turned to fit
    mapChanged(); restart();
    for (const l of app.lanes) l.stage.setMap(l.stage.map);
  } else if (Math.abs(c - m.cols) > 2 || Math.abs(r - m.rows) > 2) newMap({ kind: app.kind, seed: app.seed });
}

function setAlgo(id, k = app.active) {
  const lane = app.lanes[k];
  lane.id = id;
  compute(lane);
  lane.stage.setRoute(null); lane.stage.setTree(null); lane.lastPath = null;
  for (const l of app.lanes) if (l !== lane && l.id === 'dstar') compute(l);
  measure(); pace();
  app.idx = CALM.matches ? app.total : 0;
  setPlaying(!CALM.matches);
  paintLanes();
}

function setActive(k) { app.active = k; app.stale = true; paintLanes(); }

function setCompare(on) {
  if (on === app.lanes.length > 1) return;
  if (on) {
    const a = app.lanes[0].id, lane = makeLane(a === 'dijkstra' ? 'astar' : 'dijkstra');
    app.lanes.push(lane); app.active = 1;
  } else {
    const keep = app.active, gone = app.lanes[1 - keep];
    watcher.unobserve(gone.el); gone.stage.gl?.getExtension('WEBGL_lose_context')?.loseContext(); gone.el.remove();
    app.lanes = [app.lanes[keep]]; app.active = 0;
  }
  $('stages').classList.toggle('compare', on);
  layoutStages();
  if (!app.edited) newMap({ kind: app.kind, seed: app.seed });
  else { restart(); for (const l of app.lanes) l.stage.setMap(l.stage.map); }
  paintLanes();
}
function layoutStages() {
  const el = $('stages');
  el.classList.toggle('stack', app.lanes.length > 1 && el.clientHeight > el.clientWidth * 0.95);
}

// ---------- playback ----------

function setPlaying(on) {
  if (on && app.idx >= app.total) app.idx = 0;
  app.playing = on;
  $('play').innerHTML = icon(on ? 'pause' : 'play');
  $('play').setAttribute('aria-label', on ? 'Pause' : 'Play');
}
function seek(i) { setPlaying(false); app.idx = Math.max(0, Math.min(app.total, i)); }

function finish() {
  setPlaying(false);
  $('live').textContent = app.lanes.map((l) => `${ALGOS[l.id].name}: ${narrate(l.id, l.trace, l.trace.steps - 1, l.params)} ${verdict(l.id, l.trace, app.ref, app.terrain, l.params).text}.`).join(' ');
}

// Bring one lane's picture up to the current step.
function sync(lane) {
  const i = Math.min(Math.floor(app.idx), lane.trace.steps - 1);
  if (i === lane.shown) return false;
  const jump = Math.abs(i - lane.shown), t = lane.trace, st = lane.stage;
  lane.player.seek(i);
  const k = lane.player.sticky, m = lane.stage.map;
  let overlay = null;
  for (const e of lane.edits) if (e.at <= i) (overlay ??= new Map()).set(e.cell, e);
  st.quiet = !app.playing && jump > 40;
  st.setState(lane.player.s, t.maxG, t.kind[i] === 'move' || i === t.steps - 1 ? -1 : t.cur[i], overlay);
  const cx = m.cols / 2, cz = m.rows / 2;
  if (t.continuous) {
    const whole = !!lane.lastPath;
    st.setTree(treeAt(lane, i), t.cost < Infinity ? t.cost * 1.1 : m.cols + m.rows);
    if (k.route !== lane.lastPath) { lane.lastPath = k.route; st.setRoute(k.route?.map(([x, y]) => [x - cx, y - cz, 0]) ?? null, { whole }); }
  } else if (k.path !== lane.lastPath || lane.id === 'dstar') {
    const p = k.path, old = lane.lastPath;
    let keep = 0;
    if (p && old && jump < 40) while (keep < p.length && p[keep] === old[keep]) keep++;
    lane.lastPath = p;
    if (p !== old) st.setRoute(p?.map((c) => [(c % m.cols) - cx + 0.5, ((c / m.cols) | 0) - cz + 0.5, heightOf(0, m.cost[c])]) ?? null, { keep, walked: k.walked, robot: lane.id === 'dstar' && t.kind[i] !== 'goal', whole: !!old && (t.kind[i] === 'incumbent' || t.kind[i] === 'meet') });
  }
  lane.shown = i;
  return true;
}

function treeAt(lane, i) { // node j appears at step j; rewires are undone when going back
  const tr = lane.trace.tree, st = lane.treeState?.of === tr ? lane.treeState : (lane.treeState = { of: tr, n: 1, parent: tr.first.slice(), cost: new Float32Array(tr.xs.length) });
  const n = Math.min(i + 1, tr.xs.length), flash = new Set();
  while (st.n < n) { for (const [c] of tr.rewires[st.n]) st.parent[c] = st.n; st.n++; }
  while (st.n > n) { st.n--; for (const [c, old] of tr.rewires[st.n]) st.parent[c] = old; }
  if (n > 1 && i < lane.trace.steps - 1) for (const [c] of tr.rewires[n - 1]) flash.add(c);
  st.cost.fill(-1, 0, n); st.cost[0] = 0;
  for (let a = 1; a < n; a++) {
    const way = [];
    let b = a;
    while (st.cost[b] < 0) { way.push(b); b = st.parent[b]; }
    while (way.length) { const c = way.pop(), p = st.parent[c]; st.cost[c] = st.cost[p] + Math.hypot(tr.xs[c] - tr.xs[p], tr.ys[c] - tr.ys[p]); }
  }
  return { n, xs: tr.xs, ys: tr.ys, parent: st.parent, cost: st.cost, flash };
}

let last = 0;
function tick(now) {
  requestAnimationFrame(tick);
  const dt = Math.min(0.1, (now - last) / 1000 || 0);
  last = now;
  if (!app.map || document.hidden) return;
  if (app.dirtyMap) flush();
  if (app.playing && app.lanes[0].stage.age > 0.7) {
    app.idx += dt * app.rate * app.speed;
    if (app.idx >= app.total) { app.idx = app.total; finish(); }
  }
  let changed = app.stale;
  const inset = insets(), high = inset.t > 30 ? 84 : 52;
  for (const l of app.lanes) {
    changed = sync(l) || changed;
    const el = l.el;
    l.stage.inset = inset;
    if (l.w !== el.clientWidth || l.h !== el.clientHeight || l.d !== dpr()) { l.w = el.clientWidth; l.h = el.clientHeight; l.d = dpr(); l.stage.resize(l.w, l.h, l.d); layoutStages(); }
    l.stage.frame(dt);
    if (l.stage.cam) for (const [name, i, up] of [['start', app.map.start, 0.2], ['goal', app.map.goal, 1.1]]) {
      const [x, y] = l.stage.cellPoint(i, up), at = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;
      if (l.knobs[name].at === at) continue;
      l.knobs[name].style.transform = l.knobs[name].at = at;
      l.knobs[name].classList.toggle('under', y < high); // label below when the top edge is near
    }
  }
  if (changed) { app.stale = false; paint(); }
  else if (app.playing) spark($('spark'), app, dpr());
}

function paint() {
  const lane = app.lanes[app.active];
  $('seek').value = Math.round(app.idx);
  $('seek').setAttribute('aria-valuetext', `Step ${Math.floor(app.idx)} of ${app.total}`);
  $('now').textContent = narrate(lane.id, lane.trace, lane.shown, lane.params);
  for (const l of app.lanes) { const h = headline(l, app); if (l.count.at !== h) l.count.innerHTML = l.count.at = h; }
  if (WIDE.matches || $('panel').classList.contains('open')) { summary($('summary'), app); view($('view'), app, app.tab); }
  if (SIDE.matches) $('mini').innerHTML = mini(lane, app);
  spark($('spark'), app, dpr());
}

// ---------- drawing on the map ----------

const VALUES = { wall: { wall: 1, cost: 1 }, hill: { wall: 0, cost: HILL }, peak: { wall: 0, cost: PEAK }, erase: { wall: 0, cost: 1 } };

function put(cell, value) {
  const m = app.map;
  if (cell < 0 || cell === m.start || cell === m.goal || (m.wall[cell] === value.wall && m.cost[cell] === value.cost)) return;
  m.wall[cell] = value.wall; m.cost[cell] = value.cost;
  app.edited = true; app.dirtyMap = true;
  for (const l of app.lanes) {
    if (l.id !== 'dstar' || l.shown < 1 || l.trace.kind[l.shown] === 'goal' || cell === l.player.sticky.robot) continue;
    l.edits.push({ at: l.shown, cell, ...value }); l.live = true;
  }
}

function flush() {
  app.dirtyMap = false;
  const end = app.idx >= app.total, before = app.total;
  mapChanged();
  let live = false, again = false;
  for (const l of app.lanes) {
    if (l.id === 'dstar' && !l.live) again = true; // the robot had arrived: walk the new map
    live ||= l.live; compute(l, l.live); l.live = false;
  }
  measure();
  if (!live) pace();
  if (again && app.lanes.length === 1) { app.idx = 0; setPlaying(!CALM.matches); } else if (end) {
    if (live && app.total > before) setPlaying(true); else app.idx = app.total;
  } else app.idx = Math.min(app.idx, app.total);
}

function moveMarker(which, cell) {
  const m = app.map;
  if (cell < 0 || cell === m.start || cell === m.goal) return;
  m[which] = cell; m.wall[cell] = 0; m.cost[cell] = 1;
  app.edited = true; app.dirtyMap = true;
  for (const l of app.lanes) l.live = false;
}

function blockRoute(lane) {
  const k = lane.player.sticky, m = lane.player.s, p = k.path;
  if (!p || lane.trace.kind[lane.shown] === 'goal') return false;
  for (let i = (k.walked ?? 0) + 3; i < p.length - 1; i++) {
    const t = { ...lane.base, wall: m.wall.slice() };
    t.wall[p[i]] = 1;
    if (!reachable(t, k.robot, lane.base.goal)) continue;
    put(p[i], VALUES.wall);
    return true;
  }
  return false;
}

function line(m, a, b, visit) { // every cell between two samples of a fast stroke
  let x = a % m.cols, y = (a / m.cols) | 0;
  const x1 = b % m.cols, y1 = (b / m.cols) | 0, dx = Math.abs(x1 - x), dy = Math.abs(y1 - y), sx = Math.sign(x1 - x), sy = Math.sign(y1 - y);
  let err = dx - dy;
  for (;;) {
    visit(y * m.cols + x);
    if (x === x1 && y === y1) return;
    if (2 * err > -dy) { err -= dy; x += sx; } else { err += dx; y += sy; }
  }
}

function bindField(lane) {
  const canvas = lane.stage.canvas;
  let drag = null;
  const at = (e, solid) => { const b = canvas.getBoundingClientRect(); return lane.stage.pick(e.clientX - b.left, e.clientY - b.top, solid); };
  const down = (e, which) => {
    if (drag || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault(); // keep the pointer from selecting text or scrolling
    e.currentTarget.setPointerCapture(e.pointerId);
    if (which) { drag = { id: e.pointerId, which }; e.currentTarget.focus({ preventScroll: true }); return; }
    const top = at(e, true);
    if (top < 0) return;
    if (top === app.map.start || top === app.map.goal) { drag = { id: e.pointerId, which: top === app.map.start ? 'start' : 'goal' }; return; }
    const m = lane.player.s, is = (v) => m.wall[top] === v.wall && m.cost[top] === v.cost;
    const erase = app.brush === 'erase' || (app.brush === 'wall' ? m.wall[top] : is(VALUES[app.brush])); // drawing on the same thing removes it
    drag = { id: e.pointerId, value: erase ? VALUES.erase : VALUES[app.brush], solid: !!erase, last: top };
    put(top, drag.value);
  };
  const move = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const c = at(e, drag.solid ?? false);
    if (c < 0) return;
    if (drag.which) { moveMarker(drag.which, c); return; }
    line(app.map, drag.last, c, (i) => put(i, drag.value));
    drag.last = c;
  };
  const up = (e) => { if (drag?.id === e.pointerId) drag = null; };
  for (const [el, which] of [[canvas, null], [lane.knobs.start, 'start'], [lane.knobs.goal, 'goal']]) {
    el.addEventListener('pointerdown', (e) => down(e, which));
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('lostpointercapture', up);
    if (which) el.addEventListener('keydown', (e) => {
      const { cols, rows } = app.map, c = app.map[which], x = c % cols, y = (c / cols) | 0;
      const d = { ArrowLeft: x > 0 && -1, ArrowRight: x < cols - 1 && 1, ArrowUp: y > 0 && -cols, ArrowDown: y < rows - 1 && cols }[e.key];
      if (d === undefined) return;
      e.preventDefault(); e.stopPropagation();
      if (d) moveMarker(which, c + d);
    });
  }
}

// ---------- controls ----------

function paintLanes() {
  const two = app.lanes.length > 1;
  $('mode-one').setAttribute('aria-pressed', !two); $('mode-two').setAttribute('aria-pressed', two); $('mode-mini').setAttribute('aria-pressed', two);
  for (const b of $('algos').querySelectorAll('.algo')) {
    const on = app.lanes.map((l, k) => (l.id === b.dataset.algo ? k : -1)).filter((k) => k >= 0);
    b.setAttribute('aria-pressed', on.length > 0);
    b.querySelector('span').innerHTML = (two ? on.map((k) => `<b class="${k ? 'b' : ''}">${'AB'[k]}</b>`).join('') : '') + ALGOS[b.dataset.algo].short;
  }
  app.lanes.forEach((l, k) => {
    l.el.classList.toggle('active', k === app.active);
    l.head.querySelector('b').textContent = 'AB'[k]; l.head.querySelector('b').hidden = !two;
    l.head.querySelector('span').textContent = ALGOS[l.id].short;
    l.head.disabled = !two; l.head.style.opacity = 1;
    l.el.querySelector('.head').hidden = !two && WIDE.matches;
    l.el.querySelector('.key').hidden = two || l.id === 'rrtstar';
    l.el.querySelector('.key span').textContent = l.id === 'dfs' || l.id === 'bfs' || l.id === 'beam' || l.id === 'bibfs' ? 'Moves so far' : l.id === 'dstar' ? 'Cost to goal' : 'Cost so far';
    l.el.querySelector('.key i').style.background = RAMPS[0];
    paintParam(l);
  });
  app.stale = true;
}

function paintParam(lane) {
  const el = lane.el.querySelector('.param'), P = { wastar: ['epsilon', 'ε', 1, 5, 0.1], beam: ['width', 'k', 1, 30, 1], rrtstar: ['samples', 'Samples', 500, 8000, 500] }[lane.id];
  el.hidden = !P && lane.id !== 'dstar';
  if (el.dataset.id === lane.id) return;
  el.dataset.id = lane.id;
  if (lane.id === 'dstar') {
    el.innerHTML = '<button>Block the way</button>';
    el.firstChild.onclick = () => { if (!blockRoute(lane)) $('live').textContent = 'The route cannot be blocked right now.'; else if (!app.playing) setPlaying(true); };
  } else if (P) {
    const [key, name, min, max, step] = P, label = { epsilon: 'Epsilon, how far to trust the estimate', width: 'Beam width', samples: 'Samples' }[key];
    const text = () => (step < 1 ? lane.params[key].toFixed(1) : lane.params[key]);
    el.innerHTML = `<span>${name}</span><input type="range" min="${min}" max="${max}" step="${step}" value="${lane.params[key]}" aria-label="${label}"><output class="n">${text()}</output>`;
    el.querySelector('input').oninput = (e) => {
      lane.params[key] = +e.target.value; el.querySelector('output').textContent = text();
      const end = app.idx >= app.total;
      compute(lane); measure();
      app.idx = end ? app.total : Math.min(app.idx, app.total);
      clearTimeout(app.rankTimer); app.rankTimer = setTimeout(rankAll, 400);
    };
  }
}

function paintKinds() { for (const b of $('kinds').children) b.setAttribute('aria-pressed', b.dataset.kind === app.kind); }
function setBrush(b) { app.brush = b; for (const x of $('brushes').children) x.setAttribute('aria-pressed', x.dataset.brush === b); }
function setFlat(on) { app.flat = on; $('flat').setAttribute('aria-pressed', on); for (const l of app.lanes) l.stage.setFlat(on); }
function setSpeed(v) { app.speed = v; $('speed').textContent = (v < 1 ? { 0.5: '½', 0.25: '¼' }[v] : v) + '×'; $('speed').setAttribute('aria-label', `Speed, ${v} times`); }

let opener = null;
function sheet(id) { // null closes
  for (const [name, button] of [['panel', 'open-panel'], ['maptools', 'open-map']]) {
    const on = name === id;
    $(name).classList.toggle('open', on); $(button).setAttribute('aria-expanded', on);
    if (on) { opener = $(button); app.stale = true; $(name).querySelector('.sheet-close').focus({ preventScroll: true }); }
  }
  $('scrim').hidden = !id;
  $('app').querySelectorAll('header, nav, main, footer').forEach((e) => { e.inert = !!id; });
  if (!id && opener) { opener.focus({ preventScroll: true }); opener = null; }
}

function setTab(tab) {
  app.tab = tab;
  for (const t of ['explain', 'code', 'rank']) { const on = t === tab, b = $('tab-' + t); b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; if (on) $('view').setAttribute('aria-labelledby', b.id); }
  app.stale = true;
}

function place() { // map tools sit in the header when there is room, else in a sheet
  if (WIDE.matches) { sheet(null); $('map-slot').append($('maptools')); } else document.body.insertBefore($('maptools'), $('scrim'));
  if (app.lanes.length) paintLanes();
}

function reveal(id, smooth) { $('algos').querySelector(`[data-algo=${id}]`).scrollIntoView({ block: 'nearest', inline: 'center', behavior: smooth && !CALM.matches ? 'smooth' : 'auto' }); }

function build() {
  $('algos').innerHTML = GROUPS.map((g) => `<div class="group">${g.name}</div>${g.ids.map((id) => `<button class="algo" data-algo="${id}" title="${ALGOS[id].name}"><span></span><span class="n"></span><i></i></button>`).join('')}`).join('');
  const choose = (e) => {
    const b = e.target.closest('[data-algo]');
    if (!b) return;
    setAlgo(b.dataset.algo);
    reveal(b.dataset.algo, true);
  };
  $('algos').onclick = choose; $('view').onclick = choose;
  $('kinds').innerHTML = MAP_KINDS.map((k) => `<button data-kind="${k.id}" title="${k.note}">${k.name}</button>`).join('');
  $('kinds').onclick = (e) => { const b = e.target.closest('button'); if (b) newMap({ kind: b.dataset.kind }); };
  $('brushes').innerHTML = [['wall', 'Wall', 'Impassable'], ['hill', 'Hill', 'Costs 3 to enter'], ['peak', 'Peak', 'Costs 6 to enter'], ['erase', 'Erase', 'Back to flat ground']].map(([id, n, t]) => `<button data-brush="${id}" title="${n}: ${t.toLowerCase()}" aria-label="${n}">${icon(id)}<span>${n}</span></button>`).join('');
  $('brushes').onclick = (e) => { const b = e.target.closest('button'); if (b) setBrush(b.dataset.brush); };
  $('new-map').onclick = () => newMap(); $('flat').onclick = () => setFlat(!app.flat);
  $('mode-one').onclick = () => setCompare(false); $('mode-two').onclick = () => setCompare(true); $('mode-mini').onclick = () => setCompare(app.lanes.length === 1);
  $('play').onclick = () => setPlaying(!app.playing);
  $('restart').onclick = () => { app.idx = 0; setPlaying(true); };
  $('back').onclick = () => seek(Math.ceil(app.idx) - 1); $('next').onclick = () => seek(Math.floor(app.idx) + 1);
  $('speed').onclick = () => setSpeed(SPEEDS[(SPEEDS.indexOf(app.speed) + 1) % SPEEDS.length]);
  $('seek').oninput = (e) => seek(+e.target.value);
  $('open-panel').onclick = () => sheet('panel'); $('open-map').onclick = () => sheet('maptools'); $('scrim').onclick = () => sheet(null);
  document.querySelectorAll('.sheet-close').forEach((b) => { b.onclick = () => sheet(null); });
  $('keys').onclick = () => $('help').showModal();
  for (const t of ['explain', 'code', 'rank']) {
    $('tab-' + t).onclick = () => setTab(t);
    $('tab-' + t).onkeydown = (e) => {
      const all = ['explain', 'code', 'rank'], d = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (!d) return;
      e.stopPropagation(); e.preventDefault();
      const n = all[(all.indexOf(t) + d + 3) % 3]; setTab(n); $('tab-' + n).focus();
    };
  }
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('scrim').hidden) return sheet(null);
    if (e.metaKey || e.ctrlKey || e.altKey || $('help').open || (e.target.matches?.('input, textarea, select') && e.target.id !== 'seek')) return;
    const onButton = e.target.matches?.('button') && (e.key === ' ' || e.key === 'Enter');
    if (onButton) return;
    const step = e.shiftKey ? 10 : 1;
    const act = {
      ' ': () => setPlaying(!app.playing), ArrowRight: () => seek(Math.floor(app.idx) + step), ArrowLeft: () => seek(Math.ceil(app.idx) - step),
      Home: () => seek(0), End: () => seek(app.total), n: () => newMap(), c: () => setCompare(app.lanes.length === 1), v: () => setFlat(!app.flat),
      1: () => setBrush('wall'), 2: () => setBrush('hill'), 3: () => setBrush('peak'), 4: () => setBrush('erase'), '?': () => $('help').showModal(),
      '[': () => cycle(-1), ']': () => cycle(1),
    }[e.key.length === 1 ? e.key.toLowerCase() : e.key];
    if (act) { e.preventDefault(); act(); }
  });
  const cycle = (d) => { const id = ORDER[(ORDER.indexOf(app.lanes[app.active].id) + d + ORDER.length) % ORDER.length]; setAlgo(id); reveal(id, true); };
  WIDE.addEventListener('change', place); SIDE.addEventListener('change', () => { app.stale = true; });
  CALM.addEventListener('change', () => { for (const l of app.lanes) l.stage.still = CALM.matches; });
}

// Links can preset the view: ?algo=astar&vs=dijkstra&map=maze&seed=7
const q = new URLSearchParams(location.search), ask = (k, ok) => (ok.includes(q.get(k)) ? q.get(k) : null);
app.kind = ask('map', MAP_KINDS.map((k) => k.id)) ?? app.kind;
app.seed = Math.max(1, parseInt(q.get('seed'), 10) || app.seed);
build(); place(); setBrush('wall'); setSpeed(1);
app.lanes.push(makeLane(ask('algo', ORDER) ?? 'astar'));
if (q.has('vs')) { app.lanes.push(makeLane(ask('vs', ORDER) ?? 'dijkstra')); app.active = 1; $('stages').classList.add('compare'); layoutStages(); }
paintLanes(); reveal(app.lanes[app.active].id);
requestAnimationFrame(tick);
