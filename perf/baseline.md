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
Check of the PROPOSED rows (2026-10-03, merged with main b2f03cc, machine 40-55 % busy from other agents): sim step
p95 at 150 MET (arena 0.70 ms, field 0.83 ms, was 1.57 / 1.65); frame CPU p95 at `crowd100` NOT MET (27.0 ms, was
30.8; p50 19.0): the frame is render-bound (Babylon scene.render ~75-85 %), see perf/state.md PERF-015..019;
GPU p95 at `crowd100` met (12.6 ms).
Re-checked after the render-side round (PERF-015 thin-instanced enemy parts, PERF-020 shared idle glow parts; perf/state.md
"100+ enemies, render side"; machine 20-60 % busy from other agents, alternated with the base build 65d81d8): frame
CPU p95 at `crowd100` MET, 13.6 ms (base 29.0 in the same rounds; p50 10.3, base 20.1), GPU p95 8.5 ms (base 12.8);
at the 150 cap 14.3 / 8.3 ms (base 31.4 / 14.6); the field courtyard 15.8 ms at 100, 19.2 ms at 150 (not budgeted).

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
Playtest 2 #16 ink outline (`src/view/inkOutline.ts`: the inverted hull draws ONE outline pass per outlined batch, after
the mesh; Babylon's outline drew two, the hull's front faces before the mesh and its depth after it): draw calls,
deterministic, this tree before -> after: crowd30 602 -> 506-515 (median 509, -15%), crowd60 718-719 -> 626 (-13%).
Timing: the machine ran other agents' captures the whole session (system CPU 86-100%, every run CONTENDED), so the
plain runs are not comparable to the table (crowd30 / crowd60 CPU p95 19.6 / 28.4 -> 20.2 / 29.1 ms, GPU p95 11.3 /
14.5 -> 12.5 / 15.0 ms, before / after in separate windows). The same-page A/B
(`npm run perf -- --scenario crowd30,crowd60 --ab inkhull --ab-rounds 3`, ink hull vs Babylon's outline in alternating
3 s windows, two sessions), hull minus Babylon's, runs crowd30, crowd30, crowd60, crowd60: CPU p95 -0.3 / -0.8 / -1.0 /
+1.0 ms and +0.1 / +1.3 / +1.0 / 0.0 ms, GPU p95 -0.4 / +1.7 / +0.3 / -0.8 ms and +0.3 / -0.7 / +1.4 / -0.8 ms, draws
-33 to -95 per window; no clean round (system CPU 90-100%): within noise either way. `baseline.json` not re-measured
(contended); re-run the draws metrics on a quiet machine.
The outline pass's own CPU cost, isolated (review of the above): performance.now() around the outline component's
mesh steps in the real game, crowd60 mix (36 imps, 8 wisps, 8 brutes, 8 gunners, paused, 1920x1080, 82 outlined
meshes), 240 frames per block, 4 alternating blocks each: ink hull 0.37-0.46 ms per frame (median 0.46) vs Babylon's
two-step outline 0.89-1.14 ms (median 1.04); draws 640 vs 732. The hull's own per-draw JS adds no allocation or matrix
work (cached determinant, one state switch); what remains is Babylon's OutlineRenderer.render, which the old outline
called twice per mesh.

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
- PERF-013 (enemy / dummy capsules ignore each other in Havok, ccedebe) was REVERTED (eaa694a): on the merged
  main it changed the simulation (field, 100 enemies), although it saved ~18 % of the 150-enemy step.
- **PERF-014 static world ignores the capsules (adf11e8, eaa694a): no capsule-floor / -wall pairs in Havok.**
  Arena floor / walls and field terrain / solids / seals get `filterCollideMask = ~BODY_LAYER`
  (arenaColliders.ts `ignoreBodies`); the hero's capsule moved from BODY_LAYER to its own HERO_LAYER so the
  static world still collides with him (world probes skip both layers, as before). A future dynamic BODY_LAYER
  body (debris) would fall through the world unless it gets its own layer. Field 100: sim step p50 -25 %.
- **PERF-015 enemy skin parts as thin instances (src/view/rig/enemy/thinParts.ts): one scene mesh per kind part.**
  Each frame before the render, the rigs' part-node world matrices are composed outside Babylon and written into
  one thin-instance buffer per kind part (plus the per-rig flash). crowd100 / crowd150 CPU p95 21.9 / 29.1 -> 14.2 /
  17.2 ms (alternated, loaded machine). Paid for with: enemy parts are no longer individual scene meshes (picking or
  per-mesh debug tools see one mesh per kind part), rig nodes must stay plain TransformNodes (no pivot / billboard),
  and the nodes above a glow mesh (eyes) are composed twice (Babylon for the eyes, the flush for the parts). To undo:
  revert the commit (kit.ts falls back to PERF-007's InstancedMeshes).
- **PERF-020 idle enemies' glow parts drawn from a shared copy (thinParts.ts GlowSlot, kit.ts rigGlow).** While a
  rig's glow material (eyes, visor, halo, emblem) shows exactly its build colour, its part is a thin instance of the
  kind's shared copy and the rig's own mesh is disabled; telegraphs, flares and death fades switch the rig back to its
  own mesh. crowd100 / crowd150 CPU p95 14.8 / 20.8 -> 11.9 / 14.3 ms, draws 761 / 949 -> 530 / 583 (alternated,
  loaded). Paid for with: a per-rig glow effect must go through the rig's material (or `share: false`), and nothing
  but the flush may toggle a shared glow mesh. To undo: revert the commit.
- **PERF-019 rigs built 4 per frame (targetRigs.ts RIG_BUILDS_PER_FRAME): a big wave pops in over a few frames.**
  A fresh wave larger than the pools used to build every missing rig in one frame (worst frame 134 ms at 100, 168 ms
  at 150); now 56 / 45 ms, and every rig shows after 19 / 32 frames (~0.5 s at 150). Debug spawns / captures flush
  (all rigs in their one frame). To undo: RIG_BUILDS_PER_FRAME = Infinity.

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
npm run perf -- --scenario wave --runs 3                 # first-wave freeze: worst frame / interval after a fresh 100 / 150 wave (--wave 100,150)
npm run perf -- --scenario crowd150 --ab outline,shadows,glow,enemydraw,autoextend --ab-rounds 3   # what each render pass costs at the cap
npm run perf -- --scenario crowd150 --ab enemyskin,enemyglow,blobs --ab-rounds 3   # the enemies' skin parts / own glow meshes / blob shadows
npm run perf -- --dist <dir> --scenario crowd100   # a build made elsewhere (npx vite build --outDir <dir> --emptyOutDir on the old commit): alternated before / after rounds, one fresh page each
npm run bench:sim                                   # headless sim step at 0 / 16 / 30 / 60 / 100 / 150 enemies + behaviour hash
npm run bench:sim -- --scene field                  # the same in the field's towerfoot courtyard
node bench/bundle.mjs                               # bundle composition from the source maps
node bench/baseline-table.mjs                       # regenerate the table below
```

## Current numbers

<!-- numbers:start -->
Generated from perf/baseline.json (2026-10-03T19:40:55) by `node bench/baseline-table.mjs`.

| Metric | Median | Unit | Runs | Budget | Notes |
|---|---|---|---|---|---|
| `runtime_floor_node` | 40.4 | ms | 42.8, 39.7, 40.4, 40.3, 41.6 | - | floor for the Node-side benches; the browser floor is the empty scenario |
| `frame_cpu_p95_empty` | 3.63 | ms | 3.84, 3.63, 3.595 | <= 16.7 | CPU time of the whole rAF tick (sim + view + HUD + scene.render). PERF-001 trade: +0.2 ms p95 (pooled rigs are walked by Babylon's per-frame mesh loops) |
| `frame_gpu_p95_empty` | 4.928 | ms | 4.928, 5.019, 4.907 | <= 16.7 | EXT_disjoint_timer_query, sampled |
| `frame_cpu_p95_field` | 3.463 | ms | 3.685, 3.24 | <= 16.7 | field scene (round 9): hero on the terrain near the ruins, no enemies. Only 2 of 3 runs came back clean (this machine ran other parallel work the whole session; 4 of 6 attempts were CONTENDED at 19-93% system CPU and dropped) -- re-run on a quiet machine for a tighter number, but both clean runs sit well under budget |
| `frame_gpu_p95_field` | 4.649 | ms | 4.667, 4.631 | <= 16.7 | same run as frame_cpu_p95_field; EXT_disjoint_timer_query, sampled |
| `frame_cpu_p95_crowd` | 9.545 | ms | 12.073, 8.853, 9.545 | <= 16.7 | PERF-015 + PERF-020 (thin-instanced enemy skin parts, shared idle glow parts): loaded machine (system CPU 19-42 %, CONTENDED); the B side of 3 alternated rounds vs the base build 65d81d8 (A, median cpu p95 10.898, p50 7.4 -> 7.035) |
| `frame_gpu_p95_crowd` | 7.783 | ms | 9.107, 7.646, 7.783 | <= 16.7 | PERF-015 + PERF-020 (thin-instanced enemy skin parts, shared idle glow parts): loaded machine (system CPU 19-42 %, CONTENDED); the B side of 3 alternated rounds vs the base build 65d81d8 (A, median gpu p95 9.106) |
| `frame_cpu_p95_fx` | 10.317 | ms | 10.317, 8.105, 11.045 | <= 16.7 | PERF-015 + PERF-020 (thin-instanced enemy skin parts, shared idle glow parts): loaded machine (system CPU 19-32 %, CONTENDED); the B side of 3 alternated rounds vs the base build 65d81d8 (A, median cpu p95 12.013, p50 8.122 -> 7.195) |
| `frame_gpu_p95_fx` | 8.646 | ms | 8.646, 8.11, 8.778 | <= 16.7 | PERF-015 + PERF-020 (thin-instanced enemy skin parts, shared idle glow parts): loaded machine (system CPU 19-32 %, CONTENDED); the B side of 3 alternated rounds vs the base build 65d81d8 (A, median gpu p95 9.483) |
| `frame_cpu_p95_crowd30` | 11.065 | ms | 8.733, 11.065, 11.288 | - | PERF-015 + PERF-020 (thin-instanced enemy skin parts, shared idle glow parts): loaded machine (system CPU 19-29 %, CONTENDED); the B side of 3 alternated rounds vs the base build 65d81d8 (A, median cpu p95 12.043, p50 9.21 -> 7.353) |
| `frame_gpu_p95_crowd30` | 8.535 | ms | 7.5, 8.535, 8.548 | - | PERF-015 + PERF-020 (thin-instanced enemy skin parts, shared idle glow parts): loaded machine (system CPU 19-29 %, CONTENDED); the B side of 3 alternated rounds vs the base build 65d81d8 (A, median gpu p95 9.478) |
| `frame_cpu_p95_crowd60` | 11.345 | ms | 11.345, 10.175, 15.335 | - | PERF-015 + PERF-020 (thin-instanced enemy skin parts, shared idle glow parts): loaded machine (system CPU 19-38 %, CONTENDED); the B side of 3 alternated rounds vs the base build 65d81d8 (A, median cpu p95 17.483, p50 13.038 -> 7.968) |
| `frame_gpu_p95_crowd60` | 8.248 | ms | 8.248, 8.131, 9.163 | - | PERF-015 + PERF-020 (thin-instanced enemy skin parts, shared idle glow parts): loaded machine (system CPU 19-38 %, CONTENDED); the B side of 3 alternated rounds vs the base build 65d81d8 (A, median gpu p95 9.935) |
| `draws_p50_crowd60` | 480 | draw calls | 480.5, 480, 479.5 | - | PERF-015 + PERF-020 (thin-instanced enemy skin parts, shared idle glow parts): the B side of 3 alternated rounds; base build 65d81d8: 612 |
| `frame_cpu_p95_crowd100` | 13.618 | ms | 13.618, 13.37, 14.18 | <= 16.7 (PROPOSED) | PERF-015 + PERF-020 (thin-instanced enemy skin parts, shared idle glow parts): loaded machine (system CPU 26-30 %, CONTENDED); the B side of 3 alternated rounds vs the base build 65d81d8 (A, median cpu p95 29.03, p50 20.127 -> 10.325) |
| `frame_gpu_p95_crowd100` | 8.456 | ms | 8.484, 8.235, 8.456 | <= 16.7 (PROPOSED) | PERF-015 + PERF-020 (thin-instanced enemy skin parts, shared idle glow parts): loaded machine (system CPU 26-30 %, CONTENDED); the B side of 3 alternated rounds vs the base build 65d81d8 (A, median gpu p95 12.825) |
| `draws_p50_crowd100` | 528 | draw calls | 528, 529.5, 527 | - | PERF-015 + PERF-020 (thin-instanced enemy skin parts, shared idle glow parts): the B side of 3 alternated rounds; base build 65d81d8: 761.5 |
| `frame_cpu_p95_crowd150` | 14.313 | ms | 13.61, 14.313, 15.178 | - | PERF-015 + PERF-020 (thin-instanced enemy skin parts, shared idle glow parts): loaded machine (system CPU 22-28 %, CONTENDED); the B side of 3 alternated rounds vs the base build 65d81d8 (A, median cpu p95 31.38, p50 26.322 -> 10.71) |
| `frame_gpu_p95_crowd150` | 8.343 | ms | 8.34, 8.624, 8.343 | - | PERF-015 + PERF-020 (thin-instanced enemy skin parts, shared idle glow parts): loaded machine (system CPU 22-28 %, CONTENDED); the B side of 3 alternated rounds vs the base build 65d81d8 (A, median gpu p95 14.571) |
| `draws_p50_crowd150` | 580.5 | draw calls | 582.5, 580.5, 579 | - | PERF-015 + PERF-020 (thin-instanced enemy skin parts, shared idle glow parts): the B side of 3 alternated rounds; base build 65d81d8: 948 |
| `frame_cpu_p95_fieldcrowd100` | 15.768 | ms | 12.11, 15.768, 20.393 | - | PERF-015 + PERF-020 (thin-instanced enemy skin parts, shared idle glow parts): loaded machine (system CPU 20-67 %, CONTENDED); the B side of 3 alternated rounds vs the base build 65d81d8 (A, median cpu p95 30.343, p50 21.065 -> 10.863) |
| `frame_gpu_p95_fieldcrowd100` | 8.154 | ms | 7.613, 8.154, 9.941 | - | PERF-015 + PERF-020 (thin-instanced enemy skin parts, shared idle glow parts): loaded machine (system CPU 20-67 %, CONTENDED); the B side of 3 alternated rounds vs the base build 65d81d8 (A, median gpu p95 13.605) |
| `draws_p50_fieldcrowd100` | 574 | draw calls | 574, 574, 574 | - | PERF-015 + PERF-020 (thin-instanced enemy skin parts, shared idle glow parts): the B side of 3 alternated rounds; base build 65d81d8: 780 |
| `frame_cpu_p95_fieldcrowd150` | 19.218 | ms | 19.218, 16.81, 24.84 | - | PERF-015 + PERF-020 (thin-instanced enemy skin parts, shared idle glow parts): loaded machine (system CPU 24-44 %, CONTENDED); the B side of 3 alternated rounds vs the base build 65d81d8 (A, median cpu p95 40.655, p50 30.415 -> 14.233) |
| `frame_gpu_p95_fieldcrowd150` | 9.06 | ms | 9.06, 8.418, 10.294 | - | PERF-015 + PERF-020 (thin-instanced enemy skin parts, shared idle glow parts): loaded machine (system CPU 24-44 %, CONTENDED); the B side of 3 alternated rounds vs the base build 65d81d8 (A, median gpu p95 16.004) |
| `draws_p50_fieldcrowd150` | 615.5 | draw calls | 613.5, 615.5, 617 | - | PERF-015 + PERF-020 (thin-instanced enemy skin parts, shared idle glow parts): the B side of 3 alternated rounds; base build 65d81d8: 942.5 |
| `spawn_wave_cold` | 74.4 | ms | 74.4, 61.9, 104.2 | - | PERF-015 + PERF-020 (thin-instanced enemy skin parts, shared idle glow parts): fresh page, the crowd mix's first wave; loaded machine (CONTENDED runs); same session, base build 65d81d8: 66.8, 79.4, 84.1 (median 79.4) |
| `spawn_wave_pooled` | 31.8 | ms | 31.8, 24.8, 46.1 | - | PERF-015 + PERF-020 (thin-instanced enemy skin parts, shared idle glow parts): the same wave after clearEnemies; loaded machine (CONTENDED runs); same session, base build 65d81d8: 35.7, 47.4, 54.7 (median 47.4) |
| `wave_worst_frame_150` | 50.4 | ms | 56.9, 50.4, 42.6 | <= 33 (target) | PERF-015 + PERF-020 (thin-instanced enemy skin parts, shared idle glow parts): worst frame after a fresh 150 wave; loaded machine (CONTENDED runs); same session, base build 65d81d8: 43, 63.1, 55.3 (median 55.3) |
| `wave_worst_frame_100` | 42.8 | ms | 42.8, 48.2, 41.2 | - | PERF-015 + PERF-020 (thin-instanced enemy skin parts, shared idle glow parts): worst frame after a fresh 100 wave; loaded machine (CONTENDED runs); same session, base build 65d81d8: 47.4, 49.7, 44.1 (median 47.4) |
| `draws_p50_empty` | 339 | draw calls | 339, 339, 339 | - |  |
| `draws_p50_crowd` | 434 | draw calls | 433.5, 434, 434 | - | PERF-015 + PERF-020 (thin-instanced enemy skin parts, shared idle glow parts): the B side of 3 alternated rounds; base build 65d81d8: 452 |
| `draws_p50_crowd30` | 452 | draw calls | 454, 452, 451 | - | PERF-015 + PERF-020 (thin-instanced enemy skin parts, shared idle glow parts): the B side of 3 alternated rounds; base build 65d81d8: 507.5 |
| `heap_max_crowd30` | 91.167 | MB | 91.283, 91.167, 91.099 | - | JS heap (performance.memory, precise) |
| `sim_step_p95_0` | 0.157 | ms | 0.157 | - |  |
| `sim_step_p95_16` | 0.2064 | ms | 0.2064 | - |  |
| `sim_step_p95_30` | 0.2226 | ms | 0.2226 | <= 2 | 1800 timed steps, each timed alone; Node 24, NullEngine + Havok. Quiet value from 2026-09-26, kept: PERF-011..014 made 30 enemies faster in alternated loaded runs (p50 0.292 -> 0.201, p95 0.458 -> 0.361; the 2026-10-03 runs had the machine at 60-100 % CPU from other agents), so this guard is looser than the code; re-measure on a quiet machine before tightening |
| `sim_step_p95_60` | 0.375 | ms | 0.375, 0.337, 0.38 | - | 36 imps + 8 + 8 + 8. Merged code (main b2f03cc + PERF-011/012/014), alternated with main + the 150 cap, 3 rounds, machine 20-50 % busy from other agents: p50 0.339 -> 0.241, p95 0.544 -> 0.375. Hash 6a40d0ae (same as main) |
| `sim_step_p95_100` | 0.498 | ms | 0.626, 0.485, 0.498 | - | 61 imps + 13 + 13 + 13, merged code, alternated: p50 0.600 -> 0.370, p95 0.969 -> 0.498. Hash d1fef2b0 (same as main) |
| `sim_step_p95_150` | 0.7 | ms | 0.7, 0.683, 0.802 | <= 2 (PROPOSED) | 90 imps + 20 + 20 + 20 (MAX_ENEMIES), merged code, alternated: p50 0.978 -> 0.562 (-43 %), p95 1.572 -> 0.700 (-55 %). PERF-011 separate, PERF-012 no read-back, PERF-014 static world ignores the capsules (PERF-013 reverted). Hash a42c5aa5 (same as main) |
| `sim_step_p95_field_150` | 0.834 | ms | 0.834, 0.782, 0.944 | <= 2 (PROPOSED) | the towerfoot courtyard with 150 enemies, merged code, alternated: p50 1.136 -> 0.652 (-43 %), p95 1.647 -> 0.834 (-49 %). Hash 9bf2eb90 (same as main) |
| `startup_cold` | 1504 | ms | 1571, 1504, 1464 | <= 30000 | PERF-015 + PERF-020 (thin-instanced enemy skin parts, shared idle glow parts): fresh browser to __game.ready; loaded machine (CONTENDED runs); same session, base build 65d81d8: 1686, 1645, 1541 (median 1645) |
| `startup_warm` | 1058 | ms | 1085, 1058, 1019 | <= 10000 | PERF-015 + PERF-020 (thin-instanced enemy skin parts, shared idle glow parts): second visit; loaded machine (CONTENDED runs); same session, base build 65d81d8: 1186, 1072, 985 (median 1072) |
| `startup_heap` | 63 | MB | 63, 63, 63 | - | PERF-015 + PERF-020 (thin-instanced enemy skin parts, shared idle glow parts): JS heap at ready (cold); loaded machine (CONTENDED runs); same session, base build 65d81d8: 65, 65, 65 (median 65) |
| `build` | 3643 | ms | 3845.3, 3643, 3613.4 | - | tsc --noEmit + vite build (writes dist/) |
| `test_suite` | 5202.8 | ms | 5202.8 | - | one run (machine under load from parallel captures) |
| `bundle_js` | 7374 | KB | - | - | reads prof/perf-dist (npm run perf builds it); intentional tradeoff, see baseline.md |
| `bundle_js_gzip` | 1710086 | bytes | - | - |  |
| `havok_wasm` | 2094563 | bytes | - | - |  |
| `trail_update_us` | 73.87 | us | 73.95, 73.87, 73.54 | - | headless HeroRig.updateTrail per call over 1833 trail cases; PERF-008: 169 -> 74; shape hash 68881bf2... must not change |
<!-- numbers:end -->
