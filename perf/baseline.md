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
| Frame CPU p95, scenarios `empty`, `crowd`, `fx`, `field` | <= 16.7 ms | the game targets 60 fps |
| Frame GPU p95, scenarios `empty`, `crowd`, `fx`, `field` | <= 16.7 ms | same, on the measuring machine's GPU |
| Sim step p95 at 30 enemies (headless) | <= 2 ms | leaves the frame to rendering |
| Sim step p95 at 150 enemies (headless, arena and field) | <= 2 ms (PROPOSED, 2026-10-03) | the 100+ enemy request: the sim must stay a small part of the frame at the cap |
| Frame CPU p95, scenario `crowd100` (100 enemies round the hero) | <= 16.7 ms (PROPOSED, 2026-10-03) | the user's "perform well with over 100 enemies around me": 60 fps on this machine |
| Frame GPU p95, scenario `crowd100` | <= 16.7 ms (PROPOSED, 2026-10-03) | same |
| Startup to `__game.ready`, warm (second visit) | <= 10 s | |
| Startup to `__game.ready`, cold (fresh browser, empty caches) | <= 30 s | the user accepts a ~30 s first load |

`crowd30`, `crowd60` and `crowd150` (the MAX_ENEMIES cap since the 100+ enemy work; it was 60) are scaling
probes, not budgeted scenarios. The PROPOSED rows wait for the user's yes; until then a miss is reported, not
treated as a regression.

Last budget check (2026-09-26 audit): Budget violations: none (9 budgets checked: frame CPU p95 and GPU p95
for `empty` / `crowd` / `fx`, sim step p95 at 30 enemies, startup warm and cold). Closest to its limit:
`crowd60` (not budgeted) at CPU p95 14.9 ms, p99 17.9 ms.
Re-checked after PERF-001 (933103c): none violated; empty / crowd / fx CPU p95 3.61 / 6.79 / 7.80 ms, GPU p95
5.14 / 6.47 / 7.28 ms, startup warm 0.80 s, cold 1.18 s.
Re-checked after PERF-008 + PERF-007 (43258c6): none violated; empty / crowd / fx CPU p95 3.63 / 7.04 / 7.52 ms,
GPU p95 4.93 / 6.68 / 7.15 ms, startup warm 0.71 s, cold 1.10 s. crowd60 (not budgeted): CPU p95 13.1 ms,
p99 15.7 ms (was 16.2 / 20.8).
Round 9 phase 10 (field scene, terrain + ruins + encounter zones, no enemies): `field` added to the
budgeted set. Not violated: CPU p95 3.46 ms, GPU p95 4.65 ms -- both close to the `empty` numbers above
(210 draws vs. empty's ~339 on the arena; the field's terrain, ruin walls, colonnade, tower and zone
sigils cost less than the plaza's houses + lamps + weather). Measured on a machine busy with other
parallel work the whole session (4 of 6 attempts CONTENDED, kept the 2 clean runs); re-run on a quiet
machine for a tighter number, but both clean runs sit at ~20-28% of the 16.7 ms budget.
Round 10 (external 3D models, `public/models/*.glb` via the drop-in loader): `crowd30` / `crowd60` p95,
CPU / GPU ms, same session, background load 10-15% (clean runs):
primitives (`--models off`) 10.32 / 7.85 and 14.41 / 9.39; ChatGPT v1 models (`--models on`, 48k
triangles for the 14 files) 10.16 / 8.00 and 14.39 / 9.77; the same models at 4x triangles
(`npm run model-densify -- --dir public/models <out> 1`, swapped in with raised limits) 9.46 / 7.67 and
13.92 / 9.69; at 16x (about 3 M triangles on screen with 60 enemies) 9.65 / 8.44 and 15.23 / 9.52.
Triangles are not the cost on this GPU (per-mesh CPU work is); the contract's `maxTriangles` sit at the
4x level to leave headroom for weaker GPUs (`design/models/README.md`). Re-measure the same way before
raising them.
Round 10 per-look character light (`src/view/charLight.ts`: characters' own hemi / sun / camera key instead of
the world hemi + sun + arena lamp + hero key, plus a few ALU in the character shader): `--scenario
crowd30,crowd60,empty --runs 3`, same session, busy machine (system CPU 10-14%, CONTENDED runs retried), CPU / GPU
p95 ms before -> after: crowd30 12.00 / 8.38 -> 10.85 / 8.22, crowd60 16.05 / 9.18 -> 16.60 / 9.32, empty 5.58 / 5.54
-> 4.98 / 5.25; draw calls unchanged (626-629 / 742 / 400). Within noise; `baseline.json` not re-measured.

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
- **PERF-007 instanced enemy parts (43258c6): large crowds faster, small crowds slightly slower.** Enemy skin
  parts are instances of one mesh set per kind with one shared material (src/view/rig/enemy/kit.ts; hit flash
  and tint per instance through InstanceFlashPlugin). Same session, quiet machine: crowd30 CPU p95 10.15 ->
  9.46 ms, GPU p95 8.53 -> 6.88; crowd60 CPU p95 16.17 -> 13.10, p99 20.8 -> 15.7, GPU p95 10.95 -> 8.38. Paid for
  at 14 enemies and in fx: crowd CPU p95 6.75 -> ~6.9-7.0 (+2..4 %), GPU p95 6.02 -> 6.57-6.68 (+9..11 %); fx
  CPU p95 6.95 -> 7.52 (+8 %), GPU p95 6.81 -> 7.15 (+5 %) (Babylon refills the instance buffers for every render
  pass: shadow, main, 2 outline passes), and the first fresh wave links one shader variant (spawn wave 39 -> 48
  ms). Startup got faster (warm 0.80 -> 0.71 s, heap at ready 61 -> 54 MB). To undo: revert 43258c6.
- **PERF-011 flat separate() (9938c06): ~8 typed arrays of module scratch for a flat pair loop.** World.separate()
  copies positions into Float64Arrays (grown to the target count, shared by every World), runs the same pairs
  in the same order with an exact early out (|dx| or |dz| >= the radii sum), writes back once. Still O(n^2)
  (11.7k pairs at 150, ~0.1 ms). bench:sim hash unchanged. 150 enemies: sim step p50 1.68 -> 0.87 ms.
- **PERF-012 no collider read-back (e4b76f7): a collider node no longer mirrors Havok's pose.** Enemy and
  Dummy colliders set `disableSync = true`; syncCollider() writes the node before every step and nothing reads
  it back. Anything that wants the body's pose must ask Havok or call syncCollider(). 150: sim step mean -15 %.
- **PERF-013 no body-body pairs (ccedebe): enemy / dummy capsules ignore each other in Havok.**
  `filterCollideMask = ~BODY_LAYER`; two animated bodies cannot push each other (separate() spaces them), the
  hero's controller and the static world still collide with them. A future dynamic body that must bounce off
  enemies needs its own layer. 150: sim step mean -18 %.
- **PERF-014 static world ignores the capsules (adf11e8): enemy / dummy capsules pair with nothing in Havok.**
  Arena floor / walls and field terrain / solids / seals get `filterCollideMask = ~BODY_LAYER`
  (arenaColliders.ts `ignoreBodies`); only the hero's controller queries meet the capsules. A future dynamic
  BODY_LAYER body would fall through the world unless it gets its own layer. Field 150: sim step p50 -40 %.

## How to measure

```
npm run perf                                        # empty, crowd, fx: one run each, table + prof/perf/last.json
npm run perf -- --scenario field                    # field scene (round 9): hero on the terrain near the ruins, no enemies
npm run perf -- --scenario crowd,crowd30,crowd60    # scaling with the enemy count
npm run perf -- --scenario crowd30 --ab outline,shadows,glow,post --ab-rounds 3   # in-page A/B of view switches
npm run perf -- --scenario crowd --cpu-throttle 3   # a 3x slower main thread (low-end laptop CPU)
npm run perf -- --scenario fx --dpr 2               # HiDPI: 3840x2160 pixels
npm run perf -- --scenario spawn --runs 3           # spawn-wave freeze: empty rig pools vs pooled
npm run perf -- --scenario startup --runs 3         # cold + warm load
npm run perf -- --scenario fx --profile             # CPU profile -> prof/perf/fx.cpuprofile (DevTools > Performance)
npm run perf -- --scenario crowd100,crowd150,fieldcrowd100,fieldcrowd150   # 100+ enemies (arena / courtyard); "setup ms" = spawn freeze
npm run perf -- --scenario crowd150 --ab outline,shadows,glow,enemydraw,autoextend --ab-rounds 3   # what each render pass costs at the cap
npm run bench:sim                                   # headless sim step at 0 / 16 / 30 / 60 / 100 / 150 enemies + behaviour hash
npm run bench:sim -- --scene field                  # the same in the field's towerfoot courtyard
node bench/bundle.mjs                               # bundle composition from the source maps
node bench/baseline-table.mjs                       # regenerate the table below
```

## Current numbers

<!-- numbers:start -->
Generated from perf/baseline.json (2026-09-26T12:30:00) by `node bench/baseline-table.mjs`.

| Metric | Median | Unit | Runs | Budget | Notes |
|---|---|---|---|---|---|
| `runtime_floor_node` | 40.4 | ms | 42.8, 39.7, 40.4, 40.3, 41.6 | - | floor for the Node-side benches; the browser floor is the empty scenario |
| `frame_cpu_p95_empty` | 3.63 | ms | 3.84, 3.63, 3.595 | <= 16.7 | CPU time of the whole rAF tick (sim + view + HUD + scene.render). PERF-001 trade: +0.2 ms p95 (pooled rigs are walked by Babylon's per-frame mesh loops) |
| `frame_gpu_p95_empty` | 4.928 | ms | 4.928, 5.019, 4.907 | <= 16.7 | EXT_disjoint_timer_query, sampled |
| `frame_cpu_p95_field` | 3.463 | ms | 3.685, 3.24 | <= 16.7 | field scene (round 9): hero on the terrain near the ruins, no enemies. Only 2 of 3 runs came back clean (this machine ran other parallel work the whole session; 4 of 6 attempts were CONTENDED at 19-93% system CPU and dropped) -- re-run on a quiet machine for a tighter number, but both clean runs sit well under budget |
| `frame_gpu_p95_field` | 4.649 | ms | 4.667, 4.631 | <= 16.7 | same run as frame_cpu_p95_field; EXT_disjoint_timer_query, sampled |
| `frame_cpu_p95_crowd` | 7.04 | ms | 7.06, 6.87, 7.04 | <= 16.7 | 14 enemies, AI on, blade-string loop. PERF-007 trade: +2..4 % vs the same tree without instancing (6.75) |
| `frame_gpu_p95_crowd` | 6.675 | ms | 6.611, 6.901, 6.675 | <= 16.7 | PERF-007 trade: +9..11 % vs 6.02 without instancing (instance buffers are refilled per pass) |
| `frame_cpu_p95_fx` | 7.515 | ms | 7.515, 7.61, 7.42 | <= 16.7 | crowd + Trigger Surge + spells. PERF-007 trade: +8 % vs 6.95 without instancing |
| `frame_gpu_p95_fx` | 7.148 | ms | 7.238, 7.129, 7.148 | <= 16.7 | PERF-007 trade: +5 % vs 6.81 without instancing |
| `frame_cpu_p95_crowd30` | 8.875 | ms | 8.57, 8.875, 8.885 | - | scaling probe (30 enemies); PERF-007: 10.15 -> 9.46 (same session) |
| `frame_gpu_p95_crowd30` | 6.982 | ms | 7.118, 6.813, 6.982 | - | scaling probe; PERF-007: 8.53 -> 6.88 (same session) |
| `frame_cpu_p95_crowd60` | 13.095 | ms | 12.845, 13.185, 13.095 | - | the MAX_ENEMIES cap; PERF-007: 16.17 -> 13.10, p99 20.8 -> 15.7 |
| `frame_gpu_p95_crowd60` | 8.382 | ms | 8.637, 7.992, 8.382 | - | PERF-007: 10.95 -> 8.38 |
| `draws_p50_crowd60` | 675 | draw calls | 675, 675, 675 | - | PERF-007: 2006 -> 675 |
| `spawn_wave_cold` | 47.8 | ms | 46.4, 57, 47.8 | - | fresh page (prewarmed pools); PERF-001: 159.9 -> 39.3, PERF-007 trade: 39.3 -> 47.8 (one instanced shader variant links on the first wave) |
| `spawn_wave_pooled` | 27.8 | ms | 22.8, 27.8, 28.9 | - | same wave after clearEnemies (pooled rigs; includes the 4 frames the spawn calls draw) |
| `draws_p50_empty` | 339 | draw calls | 339, 339, 339 | - |  |
| `draws_p50_crowd` | 504 | draw calls | 504, 504, 504 | - | PERF-007: 692 -> 504 |
| `draws_p50_crowd30` | 566 | draw calls | 569, 566, 566 | - | PERF-007: 1147 -> 566 |
| `heap_max_crowd30` | 91.167 | MB | 91.283, 91.167, 91.099 | - | JS heap (performance.memory, precise) |
| `sim_step_p95_0` | 0.157 | ms | 0.157 | - |  |
| `sim_step_p95_16` | 0.2064 | ms | 0.2064 | - |  |
| `sim_step_p95_30` | 0.2226 | ms | 0.2226 | <= 2 | 1800 timed steps, each timed alone; Node 24, NullEngine + Havok |
| `startup_cold` | 1096 | ms | 1117, 1093, 1096 | <= 30000 | fresh browser, local preview server, navigation to __game.ready (PERF-001 +216 ms, PERF-007 -80 ms) |
| `startup_warm` | 714 | ms | 706, 714, 731 | <= 10000 | PERF-001 trade: +202 ms |
| `startup_heap` | 54 | MB | 54, 54, 54 | - | JS heap at __game.ready (cold); PERF-001 trade: +15 MB (24 prewarmed rigs) |
| `build` | 3643 | ms | 3845.3, 3643, 3613.4 | - | tsc --noEmit + vite build (writes dist/) |
| `test_suite` | 5202.8 | ms | 5202.8 | - | one run (machine under load from parallel captures) |
| `bundle_js` | 7374 | KB | - | - | reads prof/perf-dist (npm run perf builds it); intentional tradeoff, see baseline.md |
| `bundle_js_gzip` | 1710086 | bytes | - | - |  |
| `havok_wasm` | 2094563 | bytes | - | - |  |
| `trail_update_us` | 73.87 | us | 73.95, 73.87, 73.54 | - | headless HeroRig.updateTrail per call over 1833 trail cases; PERF-008: 169 -> 74; shape hash 68881bf2... must not change |
<!-- numbers:end -->
