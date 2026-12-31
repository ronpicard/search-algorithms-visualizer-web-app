// Builds the inspector: summary, explanation, code, ranking and the timeline graph.
import { ALGOS, GROUPS, narrate, num, verdict } from './core/content.js';
import { cssRamp } from './core/colour.js';

export const icon = (id) => `<svg aria-hidden="true"><use href="#i-${id}"/></svg>`;
export const tone = (v) => `<span class="tone ${v.tone}">${icon(v.tone)}<span>${v.text}</span></span>`;
const PROMISE = { cheapest: ['good', 'Always the cheapest route'], fewest: ['good', 'Always the fewest moves'], bounded: ['info', 'Within ε of the cheapest'], limit: ['info', 'Improves toward the shortest'], none: ['warn', 'No promise about the route'] };

export const finished = (lane) => lane.shown >= lane.trace.steps - 1;

function stats(lane, app) {
  const t = lane.trace, i = Math.max(0, lane.shown), k = lane.player.sticky, done = finished(lane);
  const cost = done ? t.cost : k.bound ?? null;
  if (t.continuous) return [['Nodes', t.expandedAt[i] + 1], ['Samples', done ? t.tries : t.extra.get(i)?.sample ?? 0], ['First route', done || i >= t.firstAt && t.firstAt >= 0 ? num(t.firstCost) : '–'], ['Length', cost == null ? '–' : num(cost)]];
  const out = [['Settled', t.expandedAt[i]], ['Frontier', t.series[i]]];
  if (lane.id === 'idastar') out.push(['Limit', num(k.bound ?? 0)]);
  else if (lane.id === 'dstar') out.push(['Walked', k.walked ?? 0]);
  else out.push(['Moves', done && t.path ? t.moves : '–']);
  out.push(['Route cost', lane.id === 'idastar' && !done || cost == null ? '–' : num(cost)]);
  return out;
}

const table = (lane, app) => stats(lane, app).map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
export const mini = (lane, app) => `<p>${tone({ tone: PROMISE[ALGOS[lane.id].promise.kind][0], text: PROMISE[ALGOS[lane.id].promise.kind][1] })}</p><dl class="stats">${table(lane, app)}</dl>`;

export function headline(lane, app) {
  return finished(lane) ? tone(verdict(lane.id, lane.trace, app.ref, app.terrain, lane.params)) : `<span class="n">${lane.trace.expandedAt[Math.max(0, lane.shown)]}</span> ${lane.trace.continuous ? 'nodes' : 'settled'}`;
}

export function summary(el, app) {
  const lane = app.lanes[app.active], a = ALGOS[lane.id];
  const key = [app.lanes.map((l) => l.id).join(), app.active].join('|');
  if (el.dataset.key !== key) {
    el.dataset.key = key;
    if (app.lanes.length === 1) {
      const [t, text] = PROMISE[a.promise.kind];
      el.innerHTML = `<h2>${a.name}</h2><p class="promise">${tone({ tone: t, text })}</p><dl class="stats"></dl><p class="say"></p>`;
    } else el.innerHTML = '<h2>Side by side</h2><table class="versus"></table><p class="say"></p>';
  }
  if (app.lanes.length === 1) {
    el.querySelector('.stats').innerHTML = table(lane, app);
    el.querySelector('.say').innerHTML = narrate(lane.id, lane.trace, lane.shown, lane.params) + (finished(lane) ? '<br>' + tone(verdict(lane.id, lane.trace, app.ref, app.terrain, lane.params)) : '');
    return;
  }
  const [x, y] = app.lanes, both = finished(x) && finished(y), i = (l) => Math.max(0, l.shown), comparable = !x.trace.continuous && !y.trace.continuous;
  const row = (name, f, low = true) => {
    const p = f(x), q = f(y), win = both && low && comparable && Number.isFinite(p) && Number.isFinite(q);
    return `<tr><th scope="row">${name}</th><td${win && p < q ? ' class="win"' : ''}>${num(p)}</td><td${win && q < p ? ' class="win"' : ''}>${num(q)}</td></tr>`;
  };
  el.querySelector('.versus').innerHTML = `<tr><th></th><th>${ALGOS[x.id].short}</th><th>${ALGOS[y.id].short}</th></tr>`
    + row(comparable ? 'Settled' : 'Settled or nodes', (l) => l.trace.expandedAt[i(l)]) + row('Largest frontier', (l) => both ? l.trace.maxOpen || NaN : NaN)
    + row('Moves', (l) => finished(l) && l.trace.status !== 'none' && !l.trace.continuous && l.trace.moves || NaN) + row('Route cost', (l) => finished(l) ? l.trace.cost : NaN);
  el.querySelector('.say').textContent = both ? judge(x, y, app) : narrate(lane.id, lane.trace, lane.shown, lane.params);
}

function judge(x, y, app) {
  const nx = ALGOS[x.id].short, ny = ALGOS[y.id].short, a = x.trace, b = y.trace;
  if (x.id === y.id && JSON.stringify(x.params) === JSON.stringify(y.params)) return 'Same algorithm, same settings, same result.';
  if (a.continuous || b.continuous) return 'RRT* measures straight-line length in open space, so its number cannot be compared with grid cost.';
  if (!a.path && !b.path) return a.status === 'none' && b.status === 'none' ? 'Neither finds a route.' : 'Neither returns a route on this map.';
  if (!a.path || !b.path) return `Only ${a.path ? nx : ny} finds a route.`;
  const [f, s, nf, ns] = a.expanded <= b.expanded ? [a, b, nx, ny] : [b, a, ny, nx];
  const work = f.expanded === s.expanded ? 'Both settle the same number of cells' : `${nf} settles ${num(s.expanded / f.expanded)}× fewer cells`;
  if (a.cost === b.cost) return `${work}. Both routes cost ${num(a.cost)}${a.cost === app.ref.cost ? ', the best possible' : ''}.`;
  const cheap = f.cost < s.cost;
  return `${work}${cheap ? ' and' : ', but'} its route costs ${num(Math.abs(s.cost - f.cost))} ${cheap ? 'less' : 'more'} than ${ns}’s.`;
}

const SW = (body) => `<svg viewBox="0 0 18 18" aria-hidden="true">${body}</svg>`;
const LEGEND = {
  settled: [SW('<rect x="1" y="1" width="16" height="16" rx="2" fill="#2a9d87" stroke="none"/>'), 'Settled'],
  back: [SW('<rect x="1" y="1" width="16" height="16" rx="2" fill="#c8437b" stroke="none"/><path d="M1 9l8-8M3 17L17 3M10 17l7-7" stroke="#641f45" stroke-width="2.5"/>'), 'Settled from goal'],
  open: [SW('<rect x="2.5" y="2.5" width="13" height="13" rx="1.5" fill="#12262a" stroke="#c9f5e2" stroke-width="2"/>'), 'Frontier'],
  cut: [SW('<rect x="1" y="1" width="16" height="16" rx="2" fill="#15171c" stroke="none"/><path d="M5 5l8 8M13 5l-8 8" stroke="#e08a73"/>'), 'Cut or dropped'],
  scan: [SW('<rect x="1" y="1" width="16" height="16" rx="2" fill="#15171c" stroke="none"/><circle cx="9" cy="9" r="2.5" fill="#2a9d87" stroke="none"/>'), 'Slid across'],
  wall: [SW('<path d="M1 5h16v12H1z" fill="#3c4350" stroke="none"/><path d="M1 1h16v11H1z" fill="#6b7486" stroke="none"/>'), 'Wall'],
  hill: [SW('<rect x="1" y="1" width="16" height="16" rx="2" fill="#23272f" stroke="none"/><path d="M5 11l4-3.500 4 3.5" stroke="#8d95a5"/>'), 'Hill, cost 3'],
  peak: [SW('<rect x="1" y="1" width="16" height="16" rx="2" fill="#2c313b" stroke="none"/><path d="M5 9l4-3.500L13 9M5 13l4-3.500 4 3.5" stroke="#8d95a5"/>'), 'Peak, cost 6'],
  route: [SW('<path d="M1 9h16" stroke="#fff" stroke-width="4"/>'), 'Route'],
};
function legend(id, terrain) {
  const k = id === 'rrtstar' ? ['wall', 'route'] : ['settled', 'open'];
  if (id === 'bibfs' || id === 'biastar') k.splice(1, 0, 'back');
  if (['bnb', 'idastar', 'beam', 'dstar'].includes(id)) k.push('cut');
  if (id === 'jps') k.push('scan');
  if (id !== 'rrtstar') k.push('wall', 'route');
  if (terrain) k.push('hill', 'peak');
  return `<h3>Legend</h3><div class="legend">${k.map((x) => `<span>${LEGEND[x][0]}${x === 'cut' && id === 'dstar' ? 'Reset by a change' : LEGEND[x][1]}</span>`).join('')}</div>`;
}

export function view(el, app, tab) {
  const lane = app.lanes[app.active], a = ALGOS[lane.id];
  const key = [tab, lane.id, app.terrain, tab === 'rank' ? app.rankKey + app.lanes.map((l) => l.id) : ''].join('|');
  if (el.dataset.key !== key) {
    if (el.dataset.key?.split('|').slice(0, 2).join() !== key.split('|').slice(0, 2).join()) el.scrollTop = 0;
    el.dataset.key = key;
    const list = (x, i, c) => x.map((t) => `<li><span class="${c}">${icon(i)}</span>${t}</li>`).join('');
    const title = app.lanes.length > 1 ? `<h3>${a.name}</h3>` : '';
    if (tab === 'explain') el.innerHTML = `${title}<p>${a.how}</p><h3>Guarantee</h3><p>${app.terrain && a.promise.terrain || a.promise.text}</p><h3>What to watch</h3><p>${a.watch}</p><h3>Strengths and limits</h3><ul>${list(a.pros, 'good', 'good')}${list(a.cons, 'bad', 'bad')}</ul><h3>Complexity</h3><dl class="facts"><dt>Time</dt><dd>${a.time}</dd><dt>Space</dt><dd>${a.space}</dd></dl>${a.note ? `<p class="fine">${a.note}</p>` : ''}${legend(lane.id, app.terrain)}`;
    else if (tab === 'code') el.innerHTML = `${title}<ol class="code">${a.code.map((l) => `<li style="--in:${l.search(/\S/)}">${l.trim()}</li>`).join('')}</ol><p class="fine">V is the number of cells, E the moves between them. Entering a cell costs 1, a hill 3 and a peak 6.</p>`;
    else {
      const rows = GROUPS.flatMap((g) => g.ids).filter((id) => id !== 'rrtstar').map((id) => [id, app.rank[id]]).sort((p, q) => (p[1] ? p[1].cost - q[1].cost || p[1].expanded - q[1].expanded : 1));
      const best = (r) => !r.path ? icon('bad') : r.cost === app.ref.cost ? `<span class="good">${icon('good')}</span>` : '';
      el.innerHTML = `<table class="rank"><thead><tr><th scope="col">This map</th><th scope="col">Settled</th><th scope="col">Cost</th></tr></thead><tbody>${rows.map(([id, r]) => `<tr class="${app.lanes.some((l) => l.id === id) ? 'on' : ''}"><td><button data-algo="${id}">${ALGOS[id].short}</button></td><td>${r ? r.expanded : '…'}</td><td>${r ? (r.path ? num(r.cost) : '–') + best(r) : '…'}</td></tr>`).join('')}</tbody></table><p class="fine">Cheapest route first, then least work. A tick marks the best possible cost. “Settled” counts every expansion, repeats included. RRT* is left out because it does not move on the grid.</p>`;
    }
  }
  if (tab === 'code') {
    const on = a.lines[lane.trace.kind[Math.max(0, lane.shown)]] ?? [];
    el.querySelectorAll('.code li').forEach((li, i) => li.classList.toggle('on', on.includes(i)));
  }
}

const LANE = ['#4ade80', '#ffc46b'];
export function spark(canvas, app, dpr) {
  const w = canvas.clientWidth, h = canvas.clientHeight, x = canvas.getContext('2d');
  if (!w) return;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
  x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, w, h);
  const pad = 7, span = w - pad * 2, base = h - 8, head = pad + (app.total ? app.idx / app.total : 0) * span;
  x.fillStyle = '#23262d'; x.fillRect(pad, base, span, 2);
  app.lanes.forEach((lane, k) => {
    const t = lane.trace, shape = lane.shape ??= sample(t, 240), end = pad + ((t.steps - 1) / (app.total || 1)) * span;
    const path = new Path2D(); path.moveTo(pad, base);
    for (let i = 0; i < shape.length; i++) path.lineTo(pad + ((end - pad) * i) / (shape.length - 1), base - shape[i] * (h - 14));
    path.lineTo(end, base); path.closePath();
    for (const [from, to, a] of [[0, head, app.lanes.length > 1 ? 0.4 : 0.5], [head, w, 0.15]]) { x.save(); x.beginPath(); x.rect(from, 0, to - from, h); x.clip(); x.globalAlpha = a; x.fillStyle = LANE[k]; x.fill(path); x.restore(); }
  });
  x.fillStyle = LANE[0]; x.fillRect(pad, base, head - pad, 2);
  x.fillStyle = '#fff'; x.beginPath(); x.arc(head, base + 1, 6, 0, 7); x.fill();
}
function sample(t, n) {
  let top = 0;
  const v = Array.from({ length: Math.min(n, t.steps) }, (_, i) => {
    const a = Math.floor((i * t.steps) / Math.min(n, t.steps)), b = Math.max(a + 1, Math.floor(((i + 1) * t.steps) / Math.min(n, t.steps)));
    let m = 0;
    for (let j = a; j < b; j++) if (t.series[j] > m) m = t.series[j];
    if (m > top) top = m;
    return m;
  });
  return v.map((x) => x / (top || 1));
}
export const RAMPS = [cssRamp(0), cssRamp(1)];
