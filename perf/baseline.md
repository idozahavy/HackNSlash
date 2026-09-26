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

## Intentional tradeoffs (never reported as findings)

- **Large bundle / wasm accepted for feel** (decision round 1, `design/decisions.md`, Framework row: "load
  size does not matter (30 s first load is fine)"): the whole of Babylon.js ships in the main chunk
  (~7.2 MB JS, ~1.6 MB gzip) plus the 2 MB Havok wasm. Only a startup-time budget violation would reopen it.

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
Generated from perf/baseline.json (2026-09-26T08:55:00) by `node bench/baseline-table.mjs`.

| Metric | Median | Unit | Runs | Budget | Notes |
|---|---|---|---|---|---|
| `runtime_floor_node` | 40.4 | ms | 42.8, 39.7, 40.4, 40.3, 41.6 | - | floor for the Node-side benches; the browser floor is the empty scenario |
| `frame_cpu_p95_empty` | 3.195 | ms | 2.79, 3.6 | <= 16.7 | CPU time of the whole rAF tick (sim + view + HUD + scene.render) |
| `frame_gpu_p95_empty` | 4.862 | ms | 4.898, 4.827 | <= 16.7 | EXT_disjoint_timer_query, sampled |
| `frame_cpu_p95_crowd` | 6.32 | ms | 6.325, 6.1, 6.32 | <= 16.7 | 14 enemies, AI on, blade-string loop |
| `frame_gpu_p95_crowd` | 6.311 | ms | 6.418, 6.311, 6.271 | <= 16.7 |  |
| `frame_cpu_p95_fx` | 6.85 | ms | 6.58, 7.155, 6.85 | <= 16.7 | crowd + Trigger Surge + Fire/Blizzard/Thunder + blade strings |
| `frame_gpu_p95_fx` | 6.828 | ms | 6.541, 6.828, 7.004 | <= 16.7 |  |
| `frame_cpu_p95_crowd30` | 8.235 | ms | 8.235 | - | scaling probe (30 enemies), not budgeted; one quiet run, the other two ran under load |
| `frame_gpu_p95_crowd30` | 7.222 | ms | 7.222 | - | scaling probe |
| `frame_cpu_p95_crowd60` | 14.945 | ms | 14.945 | - | the MAX_ENEMIES cap (60), not budgeted; one near-quiet run (system CPU 15.4 %); p50 11.7, p99 17.9 |
| `frame_gpu_p95_crowd60` | 10.748 | ms | 10.748 | - | scaling probe |
| `spawn_wave_cold` | 227.6 | ms | 239.3, 227.6, 164.1 | - | main-thread block of spawning 8 imps + 2 brutes + 2 gunners + 2 wisps with empty rig pools (PERF-001); measured under load (system CPU 34-95 %): re-measure quiet before a fix |
| `spawn_wave_pooled` | 41.5 | ms | 44, 41.5, 25.3 | - | same wave with pooled rigs (includes the 4 frames the spawn calls draw); loaded |
| `draws_p50_empty` | 335 | draw calls | 335, 335 | - |  |
| `draws_p50_crowd` | 704 | draw calls | 704, 702, 704 | - |  |
| `draws_p50_crowd30` | 1121 | draw calls | 1121 | - |  |
| `heap_max_crowd30` | 114.774 | MB | 114.774 | - | JS heap (performance.memory, precise) |
| `sim_step_p95_0` | 0.157 | ms | 0.157 | - |  |
| `sim_step_p95_16` | 0.2064 | ms | 0.2064 | - |  |
| `sim_step_p95_30` | 0.2226 | ms | 0.2226 | <= 2 | 1800 timed steps, each timed alone; Node 24, NullEngine + Havok |
| `startup_cold` | 1045 | ms | 1048, 989, 1045 | <= 30000 | fresh browser (empty HTTP, code and GPU program caches), local preview server, navigation to __game.ready |
| `startup_warm` | 581 | ms | 596, 574, 581 | <= 10000 |  |
| `build` | 3643 | ms | 3845.3, 3643, 3613.4 | - | tsc --noEmit + vite build (writes dist/) |
| `test_suite` | 5202.8 | ms | 5202.8 | - | one run (machine under load from parallel captures) |
| `bundle_js` | 7374 | KB | - | - | reads prof/perf-dist (npm run perf builds it); intentional tradeoff, see baseline.md |
| `bundle_js_gzip` | 1710086 | bytes | - | - |  |
| `havok_wasm` | 2094563 | bytes | - | - |  |
<!-- numbers:end -->
