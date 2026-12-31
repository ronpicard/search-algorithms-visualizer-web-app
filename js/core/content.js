// Teaching text, pseudocode and per-step narration. No DOM.
// `code` lines are highlighted through `lines`: step kind -> line indexes.
// promise.kind: cheapest | fewest | bounded | none | limit. `terrain` says what
// the promise becomes when moves have different costs.

export const GROUPS = [
  { name: 'Uninformed', ids: ['dfs', 'bfs', 'bibfs', 'dijkstra'] },
  { name: 'Heuristic', ids: ['astar', 'biastar', 'greedy', 'wastar', 'jps', 'beam'] },
  { name: 'Bounded and iterative', ids: ['bnb', 'idastar'] },
  { name: 'Dynamic', ids: ['dstar'] },
  { name: 'Sampling', ids: ['rrtstar'] },
];

const FAIL = 'return no route';

export const ALGOS = {
  dfs: {
    name: 'Depth-first search', short: 'DFS', time: 'O(V + E)', space: 'O(V)',
    promise: { kind: 'none', text: 'Finds a route if one exists. It can be far from the shortest.' },
    how: 'Keeps a stack and always continues from the newest cell. It commits to one corridor until it hits a dead end, then backs up to the last choice it skipped.',
    watch: 'One long tendril instead of a spreading wave. In a maze that is a fair strategy. On open ground the route wanders.',
    pros: ['Tiny bookkeeping: a stack and a visited set', 'Can get lucky and reach the goal early'],
    cons: ['Route quality is a matter of luck', 'Can sweep a whole region before trying the right turn'],
    code: ['push start on the stack', 'while the stack is not empty', '  u = pop the newest cell', '  if u was visited: skip it', '  if u is the goal: return the route', '  push every unvisited neighbour', FAIL],
    lines: { init: [0], expand: [2, 5], goal: [4], fail: [6] },
  },
  bfs: {
    name: 'Breadth-first search', short: 'BFS', time: 'O(V + E)', space: 'O(V)',
    promise: { kind: 'fewest', text: 'Fewest moves, always. That is also the cheapest route when every move costs the same.', terrain: 'Fewest moves, but it cannot see terrain cost, so the route may be expensive.' },
    how: 'Keeps a queue and always continues from the oldest cell. Everything at distance d is finished before anything at distance d + 1.',
    watch: 'An even wave. With four-way movement the ring is a diamond, not a circle. On terrain it rolls straight over peaks as if they were flat.',
    pros: ['Shortest route in moves, guaranteed', 'No heuristic to design'],
    cons: ['Spreads away from the goal as eagerly as toward it', 'Holds the whole frontier in memory'],
    code: ['add start to the queue', 'while the queue is not empty', '  u = take the oldest cell', '  if u is the goal: return the route', '  add every unseen neighbour', FAIL],
    lines: { init: [0], expand: [2, 4], goal: [3], fail: [5] },
  },
  bibfs: {
    name: 'Bidirectional BFS', short: 'Bi-BFS', time: 'O(V + E)', space: 'O(V)',
    promise: { kind: 'fewest', text: 'Fewest moves, provided each side finishes whole layers before the meeting is accepted.', terrain: 'Fewest moves only. Terrain cost is ignored.' },
    how: 'Runs one wave from the start and one from the goal, always growing the smaller one by a full layer. The first contact joins the two halves.',
    watch: 'Two waves in two colours, the backward one hatched. In open space two half-size diamonds cover about half the area of one full diamond. Near walls and edges the saving shrinks.',
    pros: ['Two small searches cost less than one big one', 'On branching trees the saving is exponential: b^(d/2) against b^d'],
    cons: ['You must know the goal and be able to walk edges backward', 'Alternating cell by cell, not layer by layer, can return a longer route'],
    code: ['start a wave at each end', 'while both waves have cells', '  pick the wave with the smaller edge', '  for each cell u in its whole layer', '    if a neighbour is in the other wave:', '      return the joined route', '    add every unseen neighbour', FAIL],
    lines: { init: [0], expand: [3, 6], meet: [4, 5], fail: [7] },
  },
  dijkstra: {
    name: "Dijkstra's algorithm", short: 'Dijkstra', time: 'O(E log V)', space: 'O(V)',
    promise: { kind: 'cheapest', text: 'Cheapest route on any map with no negative costs.' },
    how: 'Always settles the unsettled cell with the smallest cost so far, g. Once a cell is settled no cheaper way to it can exist, so its cost is final.',
    watch: 'The wave follows cost, not distance: it runs quickly along flat ground and climbs peaks late. On uniform ground it is the same wave as BFS.',
    pros: ['Handles different move costs correctly', 'One run gives the best cost to every settled cell'],
    cons: ['No idea where the goal is', 'Priority queue costs more than a plain queue'],
    code: ['g[start] = 0, add start to the queue', 'while the queue is not empty', '  u = take the smallest g', '  if u is the goal: return the route', '  for each neighbour v', '    if g[u] + cost(v) < g[v]:', '      g[v] = g[u] + cost(v), queue v', FAIL],
    lines: { init: [0], expand: [2, 4, 5, 6], goal: [3], fail: [7] },
  },
  astar: {
    name: 'A* search', short: 'A*', time: 'O(E log V)', space: 'O(V)',
    promise: { kind: 'cheapest', text: 'Cheapest route, because the Manhattan estimate never overestimates: every move costs at least 1.' },
    how: 'Orders the queue by f = g + h: cost so far plus an estimate of the cost left. The estimate pulls the search toward the goal without giving up the guarantee.',
    watch: 'A narrow beam on open ground that widens where walls or hills make the estimate wrong. Peaks weaken h, so on terrain A* looks more like Dijkstra.',
    pros: ['Never settles a cell with f above the best cost', 'The standard choice for grids, games and maps'],
    cons: ['Still holds every reached cell in memory', 'Only as good as its estimate'],
    code: ['g[start] = 0, add start with f = h', 'while the queue is not empty', '  u = take the smallest f = g + h', '  if u is the goal: return the route', '  for each neighbour v', '    if g[u] + cost(v) < g[v]:', '      g[v] = g[u] + cost(v), queue v', FAIL],
    lines: { init: [0], expand: [2, 4, 5, 6], goal: [3], fail: [7] },
  },
  biastar: {
    name: 'Bidirectional A*', short: 'Bi-A*', time: 'O(E log V)', space: 'O(V)',
    promise: { kind: 'cheapest', text: 'Cheapest route, but only because it keeps going after the first contact until one queue has no f below the best joined cost.' },
    how: 'Two A* searches aim at each other’s origin. When they touch, the joined route is only a candidate. The search stops when the candidate costs no more than the smallest f left in one of the queues.',
    watch: 'The candidate route appears, then both sides keep working to prove nothing beats it. That proof is why it often settles as many cells as plain A*.',
    pros: ['Helps when one end sits in a pocket that A* would flood', 'Keeps the guarantee with the right stopping rule'],
    cons: ['The two beams can pass each other and repeat work', 'Stopping at first contact is a classic bug that loses the guarantee'],
    code: ['start an A* queue at each end, best = infinity', 'until best <= the smallest f in one queue', '  u = take the smallest f on one side', '  relax the neighbours of u', '  if a neighbour was reached by the other side:', '    best = min(best, joined cost)', 'return the best joined route', FAIL],
    lines: { init: [0], expand: [2, 3], meet: [4, 5], proved: [1, 6], fail: [7] },
  },
  greedy: {
    name: 'Greedy best-first', short: 'Greedy', time: 'O(E log V)', space: 'O(V)',
    promise: { kind: 'none', text: 'Finds a route if one exists. No promise about its cost.' },
    how: 'Orders the queue by h alone: whichever open cell looks closest to the goal goes next. What it cost to get there is ignored.',
    watch: 'A straight dash at the goal, right into the cup of a trap, then a slow fill until it spills over the edge.',
    pros: ['Often settles the fewest cells of all', 'Simple, and fine when any route will do'],
    cons: ['Walks over peaks without noticing', 'Dead ends facing the goal are bait'],
    code: ['add start to the queue', 'while the queue is not empty', '  u = take the smallest h', '  if u is the goal: return the route', '  queue every unseen neighbour', FAIL],
    lines: { init: [0], expand: [2, 4], goal: [3], fail: [5] },
  },
  wastar: {
    name: 'Weighted A*', short: 'Weighted A*', time: 'O(E log V)', space: 'O(V)',
    promise: { kind: 'bounded', text: 'Never more than ε times the cheapest cost. At ε = 1 it is A*.' },
    how: 'A* with the estimate inflated: f = g + ε·h. A larger ε trusts the estimate more, so the search is greedier, and the possible loss is capped at the same factor.',
    watch: 'Move ε and compare settled cells with route cost. The real loss is usually far below the cap.',
    pros: ['A dial between A* and greedy', 'You know the worst case in advance'],
    cons: ['The cheapest route is no longer promised', 'A larger ε does not always settle fewer cells'],
    code: ['g[start] = 0, add start with f = ε·h', 'while the queue is not empty', '  u = take the smallest f = g + ε·h', '  if u is the goal: return the route', '  for each neighbour v', '    if g[u] + cost(v) < g[v]:', '      g[v] = g[u] + cost(v), queue v', FAIL],
    lines: { init: [0], expand: [2, 4, 5, 6], goal: [3], fail: [7] },
  },
  jps: {
    name: 'Jump point search', short: 'Jump point', time: 'O(E log V)', space: 'O(V)',
    promise: { kind: 'fewest', text: 'Same cost as A* when every move costs the same. This is the four-way variant.', terrain: 'Fewest moves only. Its pruning assumes equal costs, so it treats this terrain as flat.' },
    how: 'Most routes on a grid are reorderings of each other. This variant keeps one order: vertical first, then horizontal, turning back to vertical only where a wall forces it. It slides along straight lines and queues only cells where a turn can matter.',
    watch: 'Small dots are cells it slid across. Only a few jump points are settled. The original algorithm also moves diagonally; the idea is the same.',
    pros: ['Very few queue operations, which are the slow part of A*', 'Needs no preprocessing'],
    cons: ['Equal move costs only', 'Still has to scan the cells it skips'],
    code: ['add start to the queue', 'while the queue is not empty', '  u = take the smallest f = g + h', '  if u is the goal: return the route', '  for each direction worth trying from u', '    slide until a forced turn, the goal or a wall', '    queue the jump point found', FAIL],
    lines: { init: [0], expand: [2, 4, 5, 6], goal: [3], fail: [7] },
  },
  beam: {
    name: 'Beam search', short: 'Beam', time: 'O(k·d·log k)', space: 'O(k) per layer',
    promise: { kind: 'none', text: 'No promise at all: it can miss a route that exists.' },
    how: 'Breadth-first, but after each layer only the k cells nearest the goal survive. The rest are dropped for good.',
    watch: 'Crossed cells were thrown away. Narrow the beam until it fails, then widen it until it succeeds: a wide enough beam is BFS.',
    pros: ['The working set never grows past k', 'Standard in translation and speech decoding, where the full search is impossible'],
    cons: ['Incomplete: a dropped cell may have been the only way', 'k has to be tuned by trial'],
    note: 'Complexity counts the beam itself. This page also stores a visited set and parents so it can draw the route.',
    code: ['layer = [start]', 'while the layer is not empty', '  for each cell u in the layer', '    if u is the goal: return the route', '    collect its unseen neighbours', '  keep the k nearest the goal, drop the rest', 'give up: a route may still exist'],
    lines: { init: [0], expand: [2, 4], goal: [3], trim: [5], missed: [6], fail: [1] },
  },
  bnb: {
    name: 'Branch and bound', short: 'Branch & bound', time: 'Exponential worst case', space: 'O(V)',
    promise: { kind: 'cheapest', text: 'Cheapest route, once every branch is explored or cut.' },
    how: 'Dives for any complete route and records its cost as the bound. Then it keeps searching, cutting each branch whose cost so far plus estimate cannot beat the bound. Every better route tightens the bound.',
    watch: 'A quick first route, then steady improvement as the bound drops. The last stretch finds nothing new: it is proving that nothing better is left.',
    pros: ['Has a usable answer early and improves it', 'The general method behind integer programming solvers'],
    cons: ['Revisits cells whenever it finds a cheaper way in', 'A weak first bound means little gets cut'],
    code: ['bound = infinity, push start', 'while the stack is not empty', '  u = pop the newest branch', '  if g[u] + h[u] >= bound: cut it', '  if u is the goal: bound = g[u], keep the route', '  push neighbours reached more cheaply than before', 'return the best route', FAIL],
    lines: { init: [0], expand: [2, 5], prune: [3], incumbent: [4], proved: [6], fail: [7] },
  },
  idastar: {
    name: 'Iterative deepening A*', short: 'IDA*', time: 'Exponential worst case', space: 'O(d) textbook',
    promise: { kind: 'cheapest', text: 'Cheapest route, with the same estimate as A*.' },
    how: 'A depth-first search that refuses to pass a limit on f = g + h. If the goal is not found, the limit rises to the smallest f that was refused and the search starts again from nothing.',
    watch: 'The field clears at each new limit and refills a little further. All that repetition replaces the big queue A* carries.',
    pros: ['Textbook form stores only the current route', 'Solved the 15-puzzle when A* ran out of memory'],
    cons: ['Repeats the early work on every pass', 'Many different f values mean many passes'],
    note: 'On a grid, textbook IDA* walks exponentially many equal routes. This version remembers the cheapest arrival at each cell during a pass. That needs O(V) memory, and it is what keeps the run finite in practice.',
    code: ['limit = h[start]', 'repeat', '  search depth first from the start', '    if g + h > limit: refuse the cell', '    if it is the goal: return the route', '    go deeper into its neighbours', '  limit = the smallest refused f', '  if nothing was refused: ' + FAIL],
    lines: { init: [0], iterate: [1, 2, 6], expand: [5, 3], goal: [4], fail: [7] },
  },
  dstar: {
    name: 'D* Lite', short: 'D* Lite', time: 'O(E log V) per plan', space: 'O(V)',
    promise: { kind: 'cheapest', text: 'Each plan is cheapest for the map known at that moment. The full walk can cost more, because surprises force detours.' },
    how: 'Plans backward from the goal, so every cell knows its cost to go. A robot follows the plan. When the map changes, only cells whose cost is now inconsistent are queued again. The rest of the plan is reused.',
    watch: 'An obstacle drops in front of the robot. Repairs spread only as far as needed. Draw walls while it walks, or press “Block the way”.',
    pros: ['Repairs a plan instead of starting over', 'Finds the same plan a fresh search would'],
    cons: ['Two values per cell and a delicate queue key', 'Changes near the goal can disturb most of the map'],
    code: ['plan backward from the goal', 'while the robot is not at the goal', '  step to the neighbour with least cost to go', '  if the map changed:', '    update the cells next to each change', '    while the plan is inconsistent', '      a cheaper value: settle it', '      a stale value: reset it, queue again', 'no route from here'],
    lines: { init: [0], expand: [0], planned: [0], move: [1, 2], change: [3, 4], repair: [5, 6], raise: [5, 7], goal: [1], fail: [8] },
  },
  rrtstar: {
    name: 'RRT*', short: 'RRT*', time: 'O(n²) here, O(n log n) with a spatial index', space: 'O(n)',
    promise: { kind: 'limit', text: 'Approaches the shortest route as samples grow. At any finite moment there is no guarantee.', terrain: 'Approaches the shortest length as samples grow. Terrain cost is ignored.' },
    how: 'Throws random points at continuous space, not cells. Each one extends the nearest branch of a tree, picks its cheapest parent nearby, then rewires neighbours that are better served through it.',
    watch: 'The first route is crooked. Keep watching: rewiring pulls it tight. Doorways one cell wide are hard, because few samples land in them.',
    pros: ['Needs no grid, so it scales to robot arms with many joints', 'Keeps improving for as long as you let it run'],
    cons: ['Narrow passages starve it', 'Failing to find a route proves nothing'],
    note: 'It moves at any angle, so its length is not comparable with grid cost.',
    code: ['tree = [start]', 'repeat for n samples', '  p = random point (sometimes the goal)', '  x = move from the nearest node toward p', '  if the way is clear: join x to its cheapest neighbour', '  rewire neighbours that are cheaper through x', '  if x can see the goal: keep the best route', 'no route within n samples'],
    lines: { init: [0], expand: [2, 3, 4], rewire: [4, 5], goal: [6], incumbent: [5, 6], done: [1], missed: [7] },
  },
};

export const num = (v) => !Number.isFinite(v) ? '–' : Number.isInteger(v) ? String(v) : v.toFixed(1);
const s = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

// One plain sentence for step i.
export function narrate(id, t, i, p = {}) {
  if (i < 0) return 'Ready.';
  const k = t.kind[i], g = num(t.g[i]), h = num(t.h[i]), f = num(t.g[i] + t.h[i]), e = t.extra.get(i) ?? {}, n = t.openedAt[i];
  const side = e.side === 1 ? 'Goal side: ' : e.side === 0 ? 'Start side: ' : '';
  if (id === 'rrtstar') {
    if (k === 'init') return 'The tree is a single node at the start.';
    if (k === 'goal') return `Sample ${e.sample} connects to the goal. First route: length ${num(e.bound)}.`;
    if (k === 'incumbent') return `Sample ${e.sample} shortens the route to ${num(e.bound)}.`;
    if (k === 'rewire') return `Sample ${e.sample} rewires ${s(e.swaps, 'neighbour')} through the new node.`;
    if (k === 'done') return `Out of samples. Length ${num(t.cost)}, down from ${num(t.firstCost)} at first.`;
    if (k === 'missed') return `No route after ${t.tries} samples. That is not proof that none exists.`;
    return `Sample ${e.sample} adds a node ${g} from the start.`;
  }
  switch (k) {
    case 'init': return id === 'dstar' ? 'Plan from the goal back to the robot.' : id === 'bibfs' || id === 'biastar' ? 'One search at each end.' : 'Begin at the start.';
    case 'goal': return id === 'dstar' ? `Arrived. The walk cost ${num(t.cost)} with ${s(t.replans, 'replan')}.` : id === 'idastar' ? `Goal reached on pass ${t.passes}. Cost ${num(t.cost)}.` : `Goal reached. Route cost ${num(t.cost)} in ${s(t.moves, 'move')}.`;
    case 'fail': return id === 'dstar' ? 'The robot is cut off. No route is left.' : 'Nothing left to explore. No route exists.';
    case 'missed': return 'The beam ran dry. A route may exist among the cells it dropped.';
    case 'limit': return 'Stopped at the step limit of this page.';
    case 'meet': return id === 'bibfs' ? `The waves meet. ${s(t.moves, 'move')}, and no shorter route is possible.` : `${side}contact. Best joined cost is now ${num(e.bound)}.`;
    case 'proved': return id === 'bnb' ? `Every other branch is cut. ${num(t.cost)} is the cheapest cost.` : `No open cell can beat ${num(t.cost)}. Done.`;
    case 'incumbent': return `Complete route found. The bound drops to ${num(e.bound)}.`;
    case 'prune': return `Cut: g ${g} + h ${h} = ${f} cannot beat the bound.`;
    case 'trim': return `Layer done. Drop ${s(e.lost, 'cell')}, keep the nearest ${p.width ?? 8}.`;
    case 'iterate': return `Pass ${e.pass}: start over with limit f ≤ ${num(e.bound)}.`;
    case 'planned': return t.extra.get(i)?.live === false ? 'No route from here.' : `Plan ready. Cost to go: ${g}.`;
    case 'move': return `The robot steps. Cost to go: ${g}.`;
    case 'change': return `${s(e.count, 'cell')} changed. Queue only what that affects.`;
    case 'repair': return `Repair: cost to go here is ${g}.`;
    case 'raise': return 'This value relied on a blocked way. Reset it.';
  }
  const opens = n ? `, open ${n}` : '';
  if (id === 'dfs') return `Go deeper: ${s(t.g[i], 'move')} from the start${opens}.`;
  if (id === 'bfs' || id === 'bibfs') return `${side}${side ? 'settle' : 'Settle'} a cell at distance ${g}${opens}.`;
  if (id === 'greedy' || id === 'beam') return `Settle the cell with h ${h}${opens}.`;
  if (id === 'dijkstra') return `Settle g ${g}${opens}.`;
  if (id === 'dstar') return `Settle a cell ${g} from the goal${opens}.`;
  if (id === 'wastar') { const e2 = p.epsilon ?? 2.5; return `Settle g ${g} + ${num(e2)} × h ${h} = ${num(t.g[i] + e2 * t.h[i])}${opens}.`; }
  return `${side}${side ? 'settle' : 'Settle'} g ${g} + h ${h} = ${f}${opens}.`;
}

// How the finished result compares with the true best on this map.
export function verdict(id, t, ref, terrain, p = {}) {
  const a = ALGOS[id];
  if (t.status === 'none') return { tone: 'bad', text: id === 'dstar' ? 'Cut off by obstacles' : 'No route exists' };
  if (t.status === 'missed') return { tone: 'bad', text: ref.cost < Infinity ? 'Missed: a route does exist' : 'No route found' };
  if (t.status === 'limit') return { tone: 'bad', text: 'Stopped at the step limit' };
  if (t.continuous) return { tone: 'info', text: `${Math.max(0, Math.round((1 - t.cost / t.firstCost) * 100))}% shorter than its first route` };
  if (id === 'dstar' && t.replans) return { tone: 'info', text: `${s(t.replans, 'replan')}, each one optimal` };
  if (t.cost <= ref.cost) return { tone: 'good', text: a.promise.kind === 'none' || (a.promise.kind === 'bounded' && p.epsilon !== 1) || (terrain && a.promise.kind === 'fewest') ? 'Cheapest here, though not promised' : 'Cheapest route, guaranteed' };
  const over = `${num(((t.cost / ref.cost) - 1) * 100)}% above the best cost`;
  return { tone: 'warn', text: terrain && t.moves === ref.moves && a.promise.kind === 'fewest' ? `Fewest moves, but ${over}` : over[0].toUpperCase() + over.slice(1) };
}
