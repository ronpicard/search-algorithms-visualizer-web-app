# Search Algorithms Visualizer

An interactive field where fourteen search algorithms explore the same map. Draw walls and hills, move the start and goal, scrub through every step, and race two algorithms side by side.

Live at <https://ronpicard.github.io/search-algorithms-visualizer-web-app/>.

## Features

- **Uninformed:** DFS, BFS, bidirectional BFS, Dijkstra
- **Heuristic:** A*, bidirectional A*, greedy best-first, weighted A* (ε slider), four-way jump point search, beam search (width slider)
- **Bounded and iterative:** depth-first branch and bound, IDA*
- **Dynamic:** D* Lite, with obstacles that appear while the robot walks
- **Sampling:** RRT*, which keeps improving its route until its samples run out
- Five map generators (terrain, open, scatter, rooms, perfect maze). Every generated map is solvable.
- Weighted terrain: flat ground costs 1 to enter, hills 3, peaks 6
- Step recording: play, pause, step either way, scrub. The timeline graph shows frontier size.
- Explanation, pseudocode synced to the current step, and a ranking of all grid algorithms on the current map
- WebGL 2 rendering, phone and desktop layouts, reduced-motion support

## Controls

- **Draw:** drag across the field with the chosen brush. Drawing on the same thing removes it.
- **Start and goal:** drag them, or focus one and use the arrow keys.
- **Keyboard:** Space plays or pauses, ← and → step (Shift for 10), Home and End jump, [ and ] change algorithm, C compares, N makes a new map, 1 to 4 pick a brush, V flattens the view, ? lists the shortcuts.
- **Links:** `?algo=dijkstra&vs=astar&map=terrain&seed=10` presets the page. Algorithm ids are the keys of `RUN` in `js/core/algorithms.js`.

## Run

There is no build step. Serve the folder over HTTP, because browsers block ES modules on `file://`:

```sh
python3 -m http.server 8000
```

## Test

Needs Node 20 or later and has no dependencies.

```sh
npm test
```

The tests compare every optimal algorithm with an independent brute-force reference on 800 seeded maps, including maps with no route. They also check D* Lite after every replan, step-back accuracy, map solvability and RRT* against a known shortest length.

## Layout

- `js/core/`: maps, algorithms, recording, teaching text and colour ramps. No DOM.
- `js/render/`: the WebGL field.
- `js/app.js`, `js/panel.js`: page state, controls and the inspector.

## Deploy

GitHub Pages serves the root of `main`. Pushing to `main` deploys it.
