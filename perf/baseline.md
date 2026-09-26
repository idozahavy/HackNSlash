# Performance baseline

Numbers live in `perf/baseline.json` (every metric with the exact command that produced it, runnable from
the repo root). This file holds the budgets, the intentional tradeoffs and the threshold; the table at the
bottom is regenerated from `baseline.json` by `node bench/baseline-table.mjs` and never hand-edited.

regression_threshold_pct: 10

## Measuring machine

- AMD Ryzen 5 5600X (6 cores / 12 threads), 64 GB RAM, NVIDIA GeForce RTX 5060 Ti, Windows 10 Pro.
- Browser: installed Microsoft Edge 153, headless, real GPU through ANGLE / Direct3D 11
  (`tools/perf.mjs` prints the renderer string from `WEBGL_debug_renderer_info` on every run and flags a
  software renderer). Viewport 1920x1080 at devicePixelRatio 1, look `plaza`, seed 1.
- Headless Edge paces requestAnimationFrame at ~57 Hz (median interval 17.4 ms even for an empty page), so
  the rAF interval cannot show headroom. Frame budgets are therefore checked on the per-frame **CPU time**
  of the whole rAF tick (sim steps + view + HUD + Babylon `scene.render`) and the **GPU frame time**
  (`EXT_disjoint_timer_query`, sampled), each against 16.7 ms.
- Parallel agents on this machine run SwiftShader captures that take ~10 of 12 threads. `tools/perf.mjs`
  waits for a quiet machine, records the system CPU % over each window, and retries / drops runs above 15 %.
  A number measured under load is not comparable; re-run it.

## Budgets

| Metric | Budget | Why |
|---|---|---|
| Frame CPU p95, scenarios `empty`, `crowd`, `fx` | <= 16.7 ms | the game targets 60 fps |
| Frame GPU p95, scenarios `empty`, `crowd`, `fx` | <= 16.7 ms | same, on the measuring machine's GPU |
| Sim step p95 at 30 enemies (headless) | <= 2 ms | leaves the frame to rendering |
| Startup to `__game.ready`, warm (second visit) | <= 10 s | |
| Startup to `__game.ready`, cold (fresh browser, empty caches) | <= 30 s | the user accepts a ~30 s first load |

`crowd30` (30 enemies) and `crowd60` (the MAX_ENEMIES cap) are scaling probes, not budgeted scenarios.

Last budget check (2026-09-26 audit): Budget violations: none (9 budgets checked: frame CPU p95 and GPU p95
for `empty` / `crowd` / `fx`, sim step p95 at 30 enemies, startup warm and cold). Closest to its limit:
`crowd60` (not budgeted) at CPU p95 14.9 ms, p99 17.9 ms.
Re-checked after PERF-001 (933103c): none violated; empty / crowd / fx CPU p95 3.61 / 6.79 / 7.80 ms, GPU p95
5.14 / 6.47 / 7.28 ms, startup warm 0.80 s, cold 1.18 s.

## Intentional tradeoffs (never reported as findings)

- **Large bundle / wasm accepted for feel** (decision round 1, `design/decisions.md`, Framework row: "load
  size does not matter (30 s first load is fine)"): the whole of Babylon.js ships in the main chunk
  (~7.2 MB JS, ~1.6 MB gzip) plus the 2 MB Havok wasm. Only a startup-time budget violation would reopen it.
- **PERF-001 rig prewarm (933103c): startup and idle frame cost for no rig building mid-fight.** Each look
  builds `RIG_PREWARM` enemy rigs (12 imps, 4 wisps, 4 brutes, 4 gunners; src/view/rig/targetRigs.ts):
  a fresh 14-enemy wave blocks the main thread 39 ms instead of 160 ms, and no shader compiles mid-fight.
  Paid for with startup +0.2 s (cold 0.96 -> 1.18 s, warm 0.60 -> 0.80 s), JS heap at ready +15 MB
  (46 -> 61 MB), and ~+0.1-0.2 ms CPU per frame because Babylon's per-frame mesh loops (active-mesh
  evaluation, shadow caster list) still walk the ~250 disabled pooled meshes (empty CPU p50 2.67 -> 2.86 ms,
  crowd 5.19 -> 5.31 ms). To undo: remove `this.rigs.prewarmAll()` in `View.setLook` or lower `RIG_PREWARM`.

## How to measure

```
npm run perf                                        # empty, crowd, fx: one run each, table + prof/perf/last.json
npm run perf -- --scenario crowd,crowd30,crowd60    # scaling with the enemy count
npm run perf -- --scenario crowd30 --ab outline,shadows,glow,post --ab-rounds 3   # in-page A/B of view switches
npm run perf -- --scenario crowd --cpu-throttle 3   # a 3x slower main thread (low-end laptop CPU)
npm run perf -- --scenario fx --dpr 2               # HiDPI: 3840x2160 pixels
npm run perf -- --scenario spawn --runs 3           # spawn-wave freeze: empty rig pools vs pooled
npm run perf -- --scenario startup --runs 3         # cold + warm load
npm run perf -- --scenario fx --profile             # CPU profile -> prof/perf/fx.cpuprofile (DevTools > Performance)
npm run bench:sim                                   # headless sim step at 0 / 16 / 30 enemies
node bench/bundle.mjs                               # bundle composition from the source maps
node bench/baseline-table.mjs                       # regenerate the table below
```

## Current numbers

<!-- numbers:start -->
Generated from perf/baseline.json (2026-09-26T10:30:00) by `node bench/baseline-table.mjs`.

| Metric | Median | Unit | Runs | Budget | Notes |
|---|---|---|---|---|---|
| `runtime_floor_node` | 40.4 | ms | 42.8, 39.7, 40.4, 40.3, 41.6 | - | floor for the Node-side benches; the browser floor is the empty scenario |
| `frame_cpu_p95_empty` | 3.61 | ms | 3.53, 3.655, 3.61 | <= 16.7 | CPU time of the whole rAF tick (sim + view + HUD + scene.render). PERF-001 trade: +0.2 ms p95 (pooled rigs are walked by Babylon's per-frame mesh loops) |
| `frame_gpu_p95_empty` | 5.135 | ms | 5.14, 4.8, 5.135 | <= 16.7 | EXT_disjoint_timer_query, sampled |
| `frame_cpu_p95_crowd` | 6.785 | ms | 6.785, 6.87, 6.69 | <= 16.7 | 14 enemies, AI on, blade-string loop. PERF-001 trade: +0.3 ms p95 vs 6.44 without the prewarm |
| `frame_gpu_p95_crowd` | 6.471 | ms | 6.788, 6.471, 6.028 | <= 16.7 |  |
| `frame_cpu_p95_fx` | 7.795 | ms | 7.795, 8.025, 7.19 | <= 16.7 | crowd + Trigger Surge + Fire/Blizzard/Thunder + blade strings (Round 8 tree) |
| `frame_gpu_p95_fx` | 7.278 | ms | 7.278, 7.286, 6.96 | <= 16.7 |  |
| `frame_cpu_p95_crowd30` | 9.54 | ms | 9.47, 9.54, 9.785 | - | scaling probe (30 enemies), not budgeted |
| `frame_gpu_p95_crowd30` | 7.666 | ms | 7.543, 7.666, 8.071 | - | scaling probe |
| `frame_cpu_p95_crowd60` | 14.945 | ms | 14.945 | - | the MAX_ENEMIES cap (60), not budgeted; one near-quiet run (system CPU 15.4 %); p50 11.7, p99 17.9 |
| `frame_gpu_p95_crowd60` | 10.748 | ms | 10.748 | - | scaling probe |
| `spawn_wave_cold` | 39.3 | ms | 39.3, 39, 52.4 | - | main-thread block of spawning 8 imps + 2 brutes + 2 gunners + 2 wisps on a fresh page; PERF-001 (933103c): 159.9 -> 39.3 ms, 0 shader links mid-fight |
| `spawn_wave_pooled` | 24.9 | ms | 21.2, 24.9, 29.4 | - | same wave after clearEnemies (pooled rigs; includes the 4 frames the spawn calls draw) |
| `draws_p50_empty` | 339 | draw calls | 339, 339, 339 | - |  |
| `draws_p50_crowd` | 692 | draw calls | 692, 692, 692 | - |  |
| `draws_p50_crowd30` | 1147 | draw calls | 1162, 1147, 1147 | - |  |
| `heap_max_crowd30` | 103.814 | MB | 104.027, 103.764, 103.814 | - | JS heap (performance.memory, precise) |
| `sim_step_p95_0` | 0.157 | ms | 0.157 | - |  |
| `sim_step_p95_16` | 0.2064 | ms | 0.2064 | - |  |
| `sim_step_p95_30` | 0.2226 | ms | 0.2226 | <= 2 | 1800 timed steps, each timed alone; Node 24, NullEngine + Havok |
| `startup_cold` | 1177 | ms | 1224, 1147, 1177 | <= 30000 | fresh browser, local preview server, navigation to __game.ready. PERF-001 trade: +216 ms (prewarmed rigs built and compiled at load) |
| `startup_warm` | 803 | ms | 803, 754, 803 | <= 10000 | PERF-001 trade: +202 ms |
| `startup_heap` | 61 | MB | 61, 61, 61 | - | JS heap at __game.ready (cold); PERF-001 trade: +15 MB (24 prewarmed rigs) |
| `build` | 3643 | ms | 3845.3, 3643, 3613.4 | - | tsc --noEmit + vite build (writes dist/) |
| `test_suite` | 5202.8 | ms | 5202.8 | - | one run (machine under load from parallel captures) |
| `bundle_js` | 7374 | KB | - | - | reads prof/perf-dist (npm run perf builds it); intentional tradeoff, see baseline.md |
| `bundle_js_gzip` | 1710086 | bytes | - | - |  |
| `havok_wasm` | 2094563 | bytes | - | - |  |
<!-- numbers:end -->
