# Perf audit state

Mode: full audit (first baseline), 2026-09-26. Scope: whole repo (commit 901cce1 + the uncommitted working
tree of that morning: parallel agents were editing src/view, src/hud, src/audio, src/game.ts).
No `/cleanup` hand-off found (no `.cleanup-state.md`). No CLEANUP.md.
Status: report written; waiting for the lead's fix question. No product code changed.

Measuring machine: Ryzen 5 5600X + RTX 5060 Ti, Edge 153 headless on the REAL GPU
(`ANGLE (NVIDIA, NVIDIA GeForce RTX 5060 Ti (0x00002D04) Direct3D11 vs_5_0 ps_5_0, D3D11)`), 1920x1080 @1x,
production build, look plaza, seed 1. Other agents' SwiftShader captures kept the CPU 25-99 % busy for most
of the audit: baseline numbers come from the quiet runs (system CPU 4-8 %); "(loaded)" marks numbers taken
under load (used only for relative comparisons; draw-call counts are exact either way).

## Priority hot paths (user answer)
1. Crowd fights: frame rate with many enemies (imp swarms + brutes / gunners / wisps).
2. Heavy effects moments: Trigger Surge + spells + sparks + trails at once.
3. First load / startup (user: ~30 s first load is acceptable; still measured).

## Hypotheses and verdicts
- H1 (crowds render-bound by draw calls, ~25 draws per enemy): PARTLY CONFIRMED. Draws grow 26-27 per enemy
  (335 empty, 704 at 14 enemies, 1121 at 30, 1941 at 60) and Babylon `scene.render` is 87-89 % of the frame's
  CPU time, but the cost is CPU-side scene traversal and submission, not the GPU: CPU p50 grows ~0.15 ms per
  enemy (2.19 / 4.55 / 6.57 / 11.7 ms at 0 / 14 / 30 / 60), GPU p50 ~0.09 ms per enemy (3.57 / 4.85 / 6.12 /
  8.9 ms). Budgets hold at 14 enemies (CPU p95 6.3 ms); at the 60-enemy cap CPU p95 is 14.9-16.7 ms and p99
  17.9 ms (near-quiet runs), i.e. at the edge of 60 fps on a fast desktop.
- H2 (sim step cheap, well under 1 ms at n <= 30): CONFIRMED. Headless p95 0.157 / 0.206 / 0.223 ms at 0 / 16 /
  30 enemies (`npm run bench:sim`); in the browser 0.36 ms p50 at 30 and 0.66 ms p50 / 1.16 p95 at 60
  (input sampling included). Havok wasm is ~28 % of a step; GC ~7 ms/s.
- H3 (heavy-effects frames dominated by post + shadow re-render, not particles): PARTLY REFUTED. `fx` costs
  only ~0.4 ms CPU and ~0.35 ms GPU (p50) more than `crowd`; particles and trails are small (ParticleField
  update+write ~1.3 % of busy CPU, hero trail 1-3.5 %). On the GPU, post-processing is the largest single
  item (~1.0-2.2 ms of a 5-6 ms GPU frame, A/B loaded) and shadows 0.3-0.7 ms; on the CPU the shadow pass is
  ~11 % and the glow pass ~8 % of busy time. The frame is CPU-bound on per-mesh work, not on post.
- H4 (HUD not a meaningful cost): CONFIRMED on the real GPU: HUD phase p50 0.02-0.05 ms, p95 0.03-0.16 ms,
  max 1.2 ms; 0.3-1.1 % of busy CPU in the profiles.
- H5 (startup dominated by Havok instantiation + shader compilation): REFUTED. Startup to `__game.ready` is
  1.05 s cold / 0.58 s warm (local server); Havok instantiate takes 8-14 ms and synchronous shader link
  waits ~1 ms (35 programs, parallel compile). Cold time is JS download + parse (JS loaded at ~0.35-0.44 s,
  1.67 MB gzip) and scene construction (~0.6 s from wasm start to ready).

## Findings (IDs stable; sorted by Impact / Effort, then Confidence, then path)

### PERF-001 - Rig pools are never prewarmed: a fresh spawn wave builds every rig on the main thread
- Location: src/view/rig/targetRigs.ts:45 (`prewarm`, never called) and :57 (`acquire` -> `BUILD`); pool
  owner created in src/view/view.ts `setLook` (rigs = new TargetRigs).
- Problem: the first time N enemies of a kind are alive at once (and whenever kills leave corpses holding
  their rigs for CORPSE_FRAMES), `TargetRigs.acquire` constructs new rigs (MergeMeshes, vertex colours,
  materials) inside the frame that shows them.
- Evidence (Measured): wave of 8 imps + 2 brutes + 2 gunners + 2 wisps blocks the main thread 164-239 ms
  (median 228 ms, loaded) with empty pools vs 25-44 ms (median 42 ms, which includes 4 renders of ~3 ms)
  with pooled rigs; 8 imps alone 90-131 ms cold vs 6-10 ms pooled; 2 new shader programs linked. CPU profile
  of a cold 8-imp spawn (`prof/perf/spawn-imp8.cpuprofile`): 46 % ImpRig construction (MergeMeshes /
  applyToMesh / setVerticesData), ~50 % the first render of the new rigs (isReadyForSubMesh 19 %, first
  draws 18 %). In the crowd scenarios the once-a-second wave top-up shows as 36-88 ms frame intervals.
- Repro: `npm run perf -- --scenario spawn --runs 3` (prints cold vs pooled per run; `--print spawn.coldWaveMs`).
- Impact: High - a ~0.15-0.25 s freeze (10+ dropped frames) when a fresh wave arrives mid-fight; ~10-15 ms per
  newly built enemy vs ~1 ms pooled. Not visible in the sandbox menu (spawns while paused), visible in waves.
- Effort: S. Confidence: High. Risk: Safe (prewarm is the existing API; trade: startup time and memory).
- Fix: call `rigs.prewarm(kind, n)` for each kind in `View.setLook` behind the loading screen (n = the
  expected peak alive per kind), then render one warm-up frame with the pooled rigs enabled off-screen so
  their materials and buffers are ready. Measure the startup cost it adds (budget: warm <= 10 s).
- Status: **fixed in 933103c** (rollback: revert that commit). Applied: `View.setLook` calls
  `TargetRigs.prewarmAll()` with `RIG_PREWARM` = 12 imps / 4 wisps / 4 brutes / 4 gunners; no warm-up frame
  was needed (`scene.whenReadyAsync()` at startup already readies disabled meshes' materials).
  Before -> after, same command, quiet machine, HEAD 585f9fc -> 933103c: fresh-page wave 159.9 ms
  [159, 159.9, 180.8] -> 39.3 ms [39.3, 39, 52.4] (-75 %); pooled wave 23.3 -> 24.9 ms; shader programs linked
  mid-fight 2 -> 0. Startup: cold 961 -> 1177 ms (+216), warm 601 -> 803 ms (+202; budget 10 s), heap at ready
  46 -> 61 MB. Idle frame cost (control run without the prewarm, same tree): empty CPU p50 2.67 -> 2.86 ms,
  p95 3.38 -> 3.61; crowd CPU p50 5.19 -> 5.31, p95 6.44 -> 6.79 (Babylon's per-frame loops walk the ~250
  disabled pooled meshes; shadow caster list 76 -> 200). Tests: lint clean, 286 + 3 new tests pass
  (`tests/view-rigpool.test.ts`, red without the fix), input-check 8/8 PASS.

### PERF-002 - The outline pass draws every outlined mesh twice more (1 draw becomes 3)
- Location: src/view/stage.ts:138 (`outline`); callers src/view/rig/enemy/kit.ts:41, heroRig.ts:149/271-278,
  dummyRig.ts:52, arena.ts:92 (30 houses) and :121 (clock tower), projectiles.ts:106/224.
- Problem: Babylon's OutlineRenderer adds a colour draw before and a depth-only draw after each outlined mesh,
  plus per-mesh hooks on every mesh rendered. 82 meshes are outlined in the empty plaza (30 houses + tower,
  ~25 hero parts, 3 dummies x 7) and 6-11 more per enemy (imp 7, wisp 6, brute 10, gunner 11).
- Evidence (Measured): A/B in the same page (crowd30, near-quiet): outlines off -369 of ~1120 draws (-33 %),
  scene.render -0.42 ms CPU, GPU -0.55 ms p50; fx (loaded): -240 draws, -0.6 ms CPU, -0.6 ms GPU. Profile
  (crowd30): OutlineRenderer `_beforeRenderingMesh` + `_afterRenderingMesh` = 11.3 % of busy main-thread time.
- Repro: `npm run perf -- --scenario crowd30 --ab outline --ab-rounds 3`.
- Impact: Medium (~7 % CPU, ~9 % GPU, a third of all draws at 30 enemies; grows with every enemy).
- Effort: S for dropping outlines on the 31 background buildings (38-74 m away); L for the structural option.
  Confidence: High. Risk: Careful (it changes the look: a user decision).
- Fix: options, recommended first: (a) no outline on distant background buildings; (b) replace per-mesh outlines
  with one screen-space edge post-process (depth + normal edges: constant cost, no per-enemy draws).
- Status: **rejected - under 10 %** (fix round 2). Option (a), no outline on the 30 houses + clock tower:
  `npm run perf -- --scenario empty,crowd --runs 3`, quiet: draws 339 -> 325 (empty), 692 -> 679 (crowd), CPU p50
  2.80 -> 2.73 / 5.29 -> 5.19 ms (-2..-3 %), GPU unchanged; only ~7 houses are in view. Reverted, no commit.
  Option (b) (screen-space outline) stays a separate look decision; the quiet A/B upper bound of removing every
  outline is -0.6 ms CPU / -0.9 ms GPU p50 at 30 enemies (-9 % / -14 %).

### PERF-003 - The glow layer renders every non-excluded mesh into its own target every frame
- Location: src/view/stage.ts:49 (`new GlowLayer(... mainTextureSamples: 2, blurKernelSize: 40)`); only
  `noGlow` exclusions are used, no include-only list.
- Problem: the glow main texture re-renders the scene's meshes (black when they have no emissive) at 2x MSAA,
  then blurs with a 40-tap kernel, although only eyes, windows, bulbs and magic actually glow.
- Evidence (Measured): profile (crowd30) glow `_renderMainTexture` 8.2 % of busy CPU; A/B glow off (crowd30,
  partly loaded): -126 draws, -0.9 to -1.1 ms CPU, -0.7 ms GPU p50; fx (loaded): -32 to -80 draws, -0.2 to
  -0.3 ms CPU.
- Repro: `npm run perf -- --scenario crowd30 --ab glow --ab-rounds 3`.
- Impact: Medium. Effort: S. Confidence: Medium. Risk: Careful (an include-only list stops non-glowing
  meshes from occluding glow behind them; check with /visual-check).
- Fix: `glow.addIncludedOnlyMesh` for the emissive meshes (or `mainTextureRatio` 0.5 -> 0.25 and
  `mainTextureSamples` 2 -> 1), then compare captures.
- Status: **rejected - upper bound under 10 %** (fix round 2, not implemented). Quiet in-page A/B at 30 enemies
  (3 clean rounds): turning the glow layer OFF entirely saves CPU p50 0.42 ms (6 %) and GPU p50 0.45 ms (8 %); an
  include-only list can only save part of that, and it would also drop the glow occlusion by non-glowing meshes
  (a look change). Repro: `npm run perf -- --scenario crowd30 --ab glow --ab-rounds 3`.

### PERF-004 - GPU cost scales with devicePixelRatio; post-processing is about a third of the GPU frame
- Location: src/view/stage.ts:66 (`new Engine(canvas, true, {...}, true)`: adaptToDeviceRatio) and
  stage.ts:51-60 (DefaultRenderingPipeline: 4x MSAA, FXAA, bloom kernel 64, chromatic aberration, grain).
- Problem: on a HiDPI screen the game renders every pixel of the device (4x the pixels at DPR 2) through the
  full post chain; there is no render-scale setting.
- Evidence (Measured): post off saves 1.9-2.2 ms GPU p50 of ~6.1 ms (crowd30) and ~1.0 ms (fx) (A/B, loaded);
  at `--dpr 2` (3840x2160 pixels) GPU p50 is 8.2-8.4 ms (crowd) and 9.1 ms (fx) vs 4.85 / 5.2 ms at DPR 1,
  p95 9.7-11.2 ms (loaded). Still inside the budget on an RTX 5060 Ti; a laptop / integrated GPU is several
  times slower (not measurable here).
- Repro: `npm run perf -- --scenario crowd,fx --dpr 2` and `npm run perf -- --scenario crowd30 --ab post,msaa`.
- Impact: Medium (headroom on HiDPI and weaker GPUs). Effort: S. Confidence: Medium. Risk: Careful (a
  quality setting is a user decision).
- Fix: a "render scale" / quality option (engine.setHardwareScalingLevel, capped DPR by default, e.g. 1.5),
  optionally dropping FXAA while the pipeline runs 4x MSAA.
- Status: **rejected - under 10 %** (fix round 2). Implemented `renderScale` (settings "auto" = DPR capped at 1.5,
  "1" / "0.85" / "0.7" / "native", validated + tested, Stage.applyRenderScale re-applied on DPR change) and measured
  `npm run perf -- --scenario crowd,fx --dpr 2 --runs 3` quiet, native -> auto: crowd GPU p50 5.91 -> 5.63 (-4.6 %),
  p95 7.33 -> 6.94 (-5.3 %); fx GPU p50 6.25 -> 5.93 (-5.2 %), p95 flat. Even 0.7 of the CSS resolution at DPR 2
  (12 % of the native pixels) saves only 0.09 ms GPU p50 in an in-page A/B: on this GPU the frame is not
  fill-bound. Reverted; the patch is kept in perf/rejected/PERF-004-render-scale.patch (UI: do not wire a Video
  control unless the user wants the option for weak GPUs as a feature). Correction (quiet re-measure): DPR 2
  costs +12 % GPU over DPR 1, not the 1.7x measured under load.

### PERF-005 - Every rig part casts a shadow: the shadow map redraws ~76 + 4-11 per enemy meshes each frame
- Location: src/view/rig/enemy/kit.ts:40 (`part` -> `stage.caster` unless shadow: false), heroRig.ts:148/265,
  dummyRig.ts:51, arena.ts:144; generator src/view/stage.ts:45 (2048, PCF medium, auto-extend).
- Problem: 76 casters in the empty plaza (hero ~33 parts including 5 blade pieces, dummies ~26, 8 lamp posts)
  plus imp 4 / wisp 2 / brute 10 / gunner 11 per enemy; 227 casters at 30 enemies, 369 at 60.
- Evidence (Measured): profile (crowd30) `_renderForShadowMap` 10.6 % of busy CPU; A/B shadows off (crowd30,
  near-quiet): -98 draws, -0.57 ms CPU, -0.3 ms GPU p50; fx (loaded): -53 draws, -0.36 to -0.45 ms CPU,
  -0.64 to -0.69 ms GPU. Auto-extend refit is only 1.8 % of busy (~0.1 ms): not worth changing.
- Repro: `npm run perf -- --scenario crowd30 --ab shadows --ab-rounds 3`.
- Impact: Medium. Effort: M. Confidence: Medium. Risk: Careful (shadow shapes change slightly).
- Fix: cast from 1-3 body parts per rig (torso / legs), not claws, blade edges, fullers and trims; keep the
  lamp posts; consider a cheaper blob shadow for crowds beyond ~20.
- Status: **rejected - under 10 %** (fix round 2). Casters cut to 1-2 trunk parts per rig + the lamp posts
  (227 -> 57 at 30 enemies). `npm run perf -- --scenario crowd30,fx --runs 3`, quiet: crowd30 draws 1147 -> 996
  (-13 %), CPU p50 7.85 -> 7.26 ms (-7.5 %), p95 9.52 -> 9.29, GPU p50 6.53 -> 6.05 (-7.4 %), p95 7.89 -> 7.30
  (-7.5 %); fx CPU p50 -8 %, GPU flat. Consistent but under the 10 % bar: reverted, patch kept in
  perf/rejected/PERF-005-shadow-casters.patch (it may pay together with other sub-10 % changes).

### PERF-006 - preserveDrawingBuffer: true and a multisampled default framebuffer on the WebGL context
- Location: src/view/stage.ts:66 (`{ stencil: true, preserveDrawingBuffer: true, antialias: true }`).
- Problem: preserveDrawingBuffer forces a copy of the back buffer every frame (it is only needed for
  screenshots) and `antialias: true` multisamples a default framebuffer that the post pipeline overwrites with
  a full-screen pass (the pipeline has its own 4x MSAA target).
- Evidence (Suspected): fresh-page runs with each attribute forced off (init script) showed no difference
  above the run-to-run noise (+-1 ms) under load: fx GPU p95 7.3-8.8 ms (antialias off) and 8.2-10.5 ms
  (preserveDrawingBuffer off) vs 9.4-9.9 ms (both on) at different load levels.
- Repro: `npm run perf -- --scenario fx --ablate pdb,ctxaa --runs 3` on a quiet machine.
- Impact: Low (on this GPU). Effort: S. Confidence: Low. Risk: Safe if captures turn it on
  (tools launch with `paused=1`).
- Fix: preserveDrawingBuffer only for tool runs; antialias false when the pipeline is on.
- Status: **rejected - no measurable gain** (fix round, 2026-09-26; no product code changed). Measured the
  exact player-side change (both attributes forced off by init script, same page and tool path) on a quiet
  machine, 3 runs each: crowd CPU p50 5.9 -> 5.36 ms, p95 7.5 -> 7.19, GPU p50 5.30 -> 5.10, p95 6.83 -> 6.81;
  fx (clean runs) CPU p95 7.9 -> 7.8, GPU p95 7.0 -> 7.2; crowd at DPR 2: GPU p50 5.93 -> 6.04, CPU p95
  6.84 -> 6.68. All under 10 % and inside run-to-run noise, so per "Applying a fix" step 5 it is not applied.
  Repro: `npm run perf -- --scenario crowd,fx --ablate pdb+ctxaa --runs 3` (and `--scenario crowd --dpr 2`).

### PERF-007 - Per-enemy draw and scene-graph cost is structural (8.5 meshes, 14 nodes, 3 materials each)
- Location: src/view/rig/enemy/kit.ts:34 (`part`: one merged mesh per rig node), base.ts, imp.ts, brute.ts,
  gunner.ts, wisp.ts (one material set per rig instance).
- Problem: each enemy adds ~8.5 enabled meshes, ~14 transform nodes, ~2.9 materials and ~26 draw calls (main
  + outline x2 + shadow + glow). Babylon then spends per mesh: world matrix, bounding box, frustum test,
  isReady and bind. Per-rig materials rule out instancing across enemies of the same kind.
- Evidence (Measured): CPU p50 +0.15 ms per enemy (2.19 -> 11.7 ms from 0 to 60 enemies); profile (crowd30)
  `_evaluateActiveMeshes` 26 % of busy (computeWorldMatrix 15 %, isInFrustum 7 %, bounding info 7 %),
  material isReady + bind 11.5 %. With the main thread 3x slower (`--cpu-throttle 3`, a low-end laptop)
  crowd (14) runs at CPU p50 26 ms / p95 40 ms and crowd30 at 34-36 / 47-51 ms (loaded): 25-35 fps.
  Frustum culling itself pays off (turning it off costs +1.5-2 ms CPU and +1.7-2.3 ms GPU); freezing static
  arena world matrices gains nothing measurable.
- Repro: `npm run perf -- --scenario empty,crowd,crowd30,crowd60` (slope) and
  `npm run perf -- --scenario crowd,crowd30 --cpu-throttle 3`.
- Impact: High for the 60-enemy cap and weaker CPUs (Medium on this machine). Effort: L. Confidence: Medium.
  Risk: Risky (touches every enemy rig and the hit-flash path).
- Fix: share geometry and one material per kind and draw rig parts as instances (per-enemy tint / flash via
  instanced colour buffers), or one skinned mesh per enemy with a skeleton, so draws per kind stop growing with
  the count. Do PERF-001/002/003/005 first; re-measure crowd60 before deciding.
- Status: **fixed in 43258c6** (fix round 2; rollback = revert that commit). Skin parts are instances of one
  mesh set per kind (kit.part keyed by build order) with one shared skin; HitReact's flash / Ice tint go into a
  per-instance vec4 that InstanceFlashPlugin adds to the rim fresnel (same formula). Eyes, brute emblem, wisp
  halo / orb keep per-rig materials. `npm run perf -- --scenario crowd30,crowd60 --runs 3`, quiet, same session:
  crowd30 draws 1147 -> 569, CPU p50 7.92 -> 7.34, p95 10.15 -> 9.46, GPU p50 6.84 -> 5.60 (-18 %), p95 8.53 -> 6.88
  (-19 %); crowd60 draws 2006 -> 675, CPU p50 12.94 -> 10.09 (-22 %), p95 16.17 -> 13.10, p99 20.8 -> 15.7, GPU p50
  9.82 -> 6.65 (-32 %). Trade (control run, same session): at 14 enemies crowd CPU p50 5.27 -> 5.5-5.6 (+5-7 %),
  GPU p95 6.02 -> 6.57-6.68 (+9-11 %), fx CPU p95 6.95 -> 7.52 (+8 %) - Babylon refills instance buffers per pass;
  an imp-only variant was nearly neutral at 14 but kept only half the gain at 30-60, so full instancing was kept.
  Startup warm 803 -> 714 ms, heap at ready 61 -> 54 MB; spawn wave 39 -> 48 ms (one instanced variant links on
  the first wave). Checks: sim snapshots identical on 20 screens, pixels at the capture-noise floor (looker:
  same look), hit-flash and frost bursts pixel-identical; lint, 287 tests (new: instancing guard, red before),
  input-check pass. Captures: qa/captures/before-007 vs after-007.

### PERF-008 - The hero's blade trail re-poses the arm up to TRAIL_MAX times every frame
- Location: src/view/rig/heroRig.ts:532 (`updateTrail`: sampleMove + computeWorldMatrix(true) per sample).
- Evidence (Measured): 3.5 % of busy CPU in the fx profile (1.0 % in crowd30).
- Repro: `npm run perf -- --scenario fx --profile` (inclusive `updateTrail`).
- Impact: Low (~0.1-0.2 ms per frame while a trail is live). Effort: M. Confidence: Medium. Risk: Careful
  (trail shape must stay identical).
- Fix: record blade base / tip once per sim frame into a ring buffer (like View's root history) and
  interpolate, instead of re-sampling the move for every trail point each render.
- Status: **fixed in f13e76e** (fix round 2). Not a ring buffer (that changes the trail shape): each sample
  forced computeWorldMatrix(true) on all 9 chain nodes, and a forced call recomputes every ancestor, so a sample
  built ~55 matrices; now only base and tip are forced (~20, same values), and the sampler blends only the chain's
  joints. `node bench/trail.mjs`: 169 -> 74 us per updateTrail call (-56 %), p95 303 -> 128 us, ribbon vertices
  bitwise identical (hash 68881bf2..., max difference 0 m). In game (fx): View.render mean 0.546 -> 0.481 ms, p95
  1.41 -> 0.85 ms. Snapshots identical, captures at noise (qa/captures/before-008 vs after-008).

### PERF-009 - Each sound builds its own WebAudio node graph on the main thread; occasional audio-phase spikes
- Location: src/audio/sfx.ts:131 (`play`), recipes / synth voices. (Area owned by another agent: report only.)
- Evidence (Measured): audio phase p50 ~0 ms, p95 0.3-0.7 ms, max 1.3-4.0 ms (quiet baseline); 1.5-1.7 % of
  busy CPU in the profiles.
- Repro: `npm run perf -- --scenario fx` (phases.audio in prof/perf/last.json).
- Impact: Low. Effort: M. Confidence: Low. Risk: Careful.
- Fix: pool gain / panner nodes per voice, cap voices per frame, pre-render the noise buffers at unlock.
- Status: **rejected - not worth it at its measured size** (fix round 2, not implemented). Timing the bus
  build inside Sfx.play in the running game: 2.4 of 13.9 ms of audio-phase time in a 5 s fx window (17 %), 3.8 of
  23.1 ms at 30 enemies - about 0.01 ms per frame (0.1 % of the frame). A pool still resets 2-3 AudioParams per
  sound (cancelScheduledValues + value), so the net gain would be under ~10 % of the audio phase, with risk to the
  voice-steal / duck automation that runs on those same gain params.

## Top 5 quick wins
Only PERF-001 meets all three criteria (High impact, Safe, High confidence). The next four are the best
Impact / Effort items; each is Careful because it changes the look, so each needs a user decision first.
1. PERF-001 prewarm rig pools: removes the ~150-230 ms freeze per fresh 14-enemy wave (~10-15 ms per new enemy).
2. PERF-002 (a) no outlines on background buildings; (b) screen-space outline later: up to -33 % draws,
   ~0.4-0.6 ms CPU and ~0.55 ms GPU at 30 enemies for (b).
3. PERF-003 glow include-only list: up to -126 draws, ~0.5-1 ms CPU, ~0.7 ms GPU at 30 enemies.
4. PERF-005 fewer shadow casters per rig: part of -98 draws / -0.57 ms CPU / -0.3 ms GPU at 30 enemies.
5. PERF-004 render-scale / DPR cap setting: -40 % GPU time on HiDPI (DPR 2 -> 1.5), more on weaker GPUs.
Estimated total for 2-5: ~1.5-2.5 ms of the 6.6 ms CPU p50 and ~1.5 ms of the 6.1 ms GPU p50 at 30 enemies
(~25-35 %); at the 60-enemy cap that is the difference between p95 ~15-17 ms and ~11-12 ms. PERF-001 removes
the spawn freezes outright.

## Checked, found fine (last commit touching the area)
- Sim step / combat (src/sim, src/combat @ 08a6a18): p95 0.22 ms at 30 enemies headless; Havok 28 % of it.
- HUD (src/hud @ 901cce1): p50 0.02-0.05 ms, p95 <= 0.16 ms on the real GPU.
- Fixed loop (src/core/loop.ts @ eafd0ef): one sim step per frame (1.04-1.05 mean); the 8-step guard
  prevents a spiral.
- Startup (src/main.ts @ 901cce1, src/game.ts create): 1.05 s cold / 0.58 s warm; Havok 8-14 ms; 35 shader
  programs with ~1 ms of synchronous link waits; no shader is compiled mid-fight except 2 on a kind's first spawn.
- Memory (src/view/rig/targetRigs.ts @ 4f3b2fd, look changes in src/view/view.ts): 12 look changes keep
  428 meshes / 153 materials (no leak); rig pools are bounded by the peak alive count; 60 s crowd soak heap
  floor 66 -> 57-58 MB (falling); JS heap max 69 / 92 / 115 / 134-154 MB at 0 / 14 / 30 / 60 enemies.
- GC: allocation 10-34 MB/s (56 at 60 enemies) but GC is 0.1-0.2 % of busy CPU.
- Particles and ribbons (src/view/fx @ a824c26): pooled SoA buffers, one draw per field; ~1.3 % of busy CPU.
- Frustum culling: keep it (A/B off costs +1.5-2 ms CPU, +1.7-2.3 ms GPU, +409-505 draws).
- Freezing static arena world matrices / bounds (arena.ts @ eafd0ef): CORRECTED in fix round 2 - the audit's A/B
  switch never ran (a dangling else in tools/perf.mjs, fixed). Measured properly: -0.34 ms CPU p50 (~5 %), -0.54 ms
  p95 at 30 enemies, GPU flat. Under the 10 % bar; not an approved fix. New observation (not approved, reported):
  PERF-010 src/view/rig/enemy/gunner.ts:139/166/190 force computeWorldMatrix(true) on each node of a chain (the
  PERF-008 pattern) every frame per gunner.
- Shadow auto-extend refit: 1.8 % of busy (~0.1 ms), no measurable A/B gain.
- Freezing materials: <= 0.3 ms CPU and it breaks draws (fewer meshes drawn): not recommended.
- Logging on hot paths: none (only console.warn on invalid URL params and a failed audio resume).
- I/O / network: no runtime requests after load; caching and compression: static hashed assets, deploy not
  decided (vite preview already serves 1.67 MB gzip JS).
- Bundle (vite.config.ts @ eafd0ef): 7374 KB JS (1670 KB gzip) + 2045 KB wasm, all of Babylon in the main chunk
  (Materials 1129 KB, Meshes 641 KB, Engines 504 KB, FrameGraph 359 KB, XR 301 KB unused, game src ~150 KB):
  the intentional tradeoff in perf/baseline.md; startup is 1 s, so it stays closed.
- Build and tests (developer speed): `npm run build` 3.6 s (tsc ~1 s + vite 2.4-4 s), `npm test` 5.2 s.
- Database: not applicable. Section 11 CI: no CI configured.

## Repro commands (all from the repo root)
- Baseline frames: `npm run perf -- --scenario empty,crowd,fx,crowd30 --runs 3`
- Scaling: `npm run perf -- --scenario crowd60`; weaker CPU: `npm run perf -- --scenario crowd,crowd30 --cpu-throttle 3`
- HiDPI: `npm run perf -- --scenario crowd,fx --dpr 2`
- Switch A/B: `npm run perf -- --scenario crowd30 --ab post,glow,shadows,outline,msaa,hud,culling,matcheck,autoextend,static --ab-rounds 3`
- Context attributes: `npm run perf -- --scenario fx --ablate pdb,ctxaa --runs 3`
- Spawn waves: `npm run perf -- --scenario spawn --runs 3`
- Profiles: `npm run perf -- --scenario crowd30,fx --profile` (prof/perf/*.cpuprofile, DevTools > Performance)
- Sim: `npm run bench:sim`; bundle: `node bench/bundle.mjs`; startup: `npm run perf -- --scenario startup --runs 3`

## Fix decision (2026-09-26)
User answer: **all Safe fixes** -> PERF-001 (prewarm rig pools) and PERF-006 (context attributes). PERF-002..005 and 007..009 stay reported (look changes / structural need a separate decision).

## Fix round results (2026-09-26)
- PERF-001: fixed, 933103c. PERF-006: rejected (no measurable gain). Baseline rebaselined (perf/baseline.json
  history entries tagged PERF-001; frame metrics now at the Round 8 + PERF-001 tree).

## Fix decision 2 (2026-09-26)
User: "implement more perf fixes that keep the current physics and logic". Approved: every remaining finding
whose change stays in the view / audio layers (no change to src/sim, src/combat, the fixed-step loop or input):
PERF-002 option (a) (no outlines on the distant background buildings), PERF-003 (glow include-only list),
PERF-005 (fewer shadow casters per rig), PERF-004 (render-scale setting, capped DPR by default), PERF-008
(trail ring buffer), PERF-007 (shared geometry / materials, instancing), PERF-009 (audio node pooling).
Constraint for every fix: sim state and determinism identical (headless tests + a same-seed snapshot diff),
and the least visible look change: before/after captures compared through looker.

## Fix round 2 results (2026-09-26)
- Fixed: PERF-008 (f13e76e), PERF-007 (43258c6). Rejected with measurements: PERF-002 (a), PERF-003, PERF-004,
  PERF-005, PERF-009. Rejected patches kept in perf/rejected/. Every fix: sim snapshots identical on the
  determinism screens (cb-string, en-imps, mo-magnet-chain) - see qa/captures/before-<ID> / after-<ID>.
- Measurement tool fix found on the way: tools/perf.mjs --ab had a dangling else (static / fullres / enemydraw
  switches never ran); corrected, and the audit's static-freeze note above is corrected.
- Final vs audit (quiet): crowd30 CPU p95 8.24 -> 8.88 ms (Round 8 content added cost; same-session PERF-007:
  10.15 -> 9.46), GPU p95 7.22 -> 6.98; crowd60 CPU p95 14.9 -> 13.1, p99 17.9 -> 15.7, GPU p95 10.7 -> 8.4.

## Resume point
Approved fixes done (PERF-001 fixed, PERF-006 rejected). Remaining findings stay reported until the user
decides on them. Next run: `/perf-fix check` re-runs perf/baseline.json; re-measure any A/B magnitude taken
under load before using it as the "before" of a fix.

## 100+ enemies (fix mode, 2026-10-03)
Request (user): "make the game perform well when over 100 enemies around me". MAX_ENEMIES was 60, so 100+ could
not even spawn: raised to 150 (27a5740) with scenarios crowd100 / crowd150 / fieldcrowd100 / fieldcrowd150,
bench:sim at 60 / 100 / 150 (+ `--scene field`) and a behaviour hash (FNV-1a of the full-precision sim state
every 60 steps). Final numbers are on the code merged with main b2f03cc (attack director, run speed, style
meter...), before = main b2f03cc with only the cap raised: every hash equal (arena 0/16/30/60/100/150 and field
30/60/100/150 at 1800 steps, arena 100/150 and field 60/100/150 at 3600) and `npm run crowd-check -- --flank`
(the director's metrics, prof/crowd.json) identical.
The machine ran other agents' work at 40-100 % CPU the whole session: every browser run is CONTENDED, so
browser numbers are alternated before / after medians or same-page A/B deltas; sim numbers are alternated
headless runs.

Growth, sim step (bench:sim, 3 alternated rounds, median ms, before -> after; arena / field):
p50 30: 0.221 -> 0.169 / 0.339 -> 0.275; 60: 0.339 -> 0.241 / 0.445 -> 0.298; 100: 0.600 -> 0.370 / 0.717 -> 0.446;
150: 0.978 -> 0.562 / 1.136 -> 0.652. p95 150: 1.572 -> 0.700 / 1.647 -> 0.834. Roughly linear now (was
superlinear: separate() O(n^2) through closures and hypot).
Browser frame (3 alternated rounds, system 40-55 % busy, median of per-run medians, before -> after):
crowd100 CPU p50 / p95 22.4 / 30.8 -> 19.0 / 27.0 ms, GPU p50 / p95 10.3 / 14.0 -> 8.9 / 12.6, 852 draws;
crowd150 31.8 / 43.1 -> 25.7 / 36.0, GPU 13.1 / 19.5 -> 11.0 / 16.1, 1042 draws; crowd30 / crowd60 within noise
(11.9 / 16.6 -> 11.9 / 18.3 and 15.8 / 23.3 -> 14.6 / 21.1); field courtyards within noise (fieldcrowd100
21.6 -> 25.9, fieldcrowd150 34.5 -> 33.8 CPU p50: the sim is 2-4 ms of a 20-35 ms frame there). The frame is
render-bound: Babylon scene.render is ~75-85 % of it at 100-150.

Where the time goes at 150 enemies (browser CPU profile, `npm run perf -- --scenario crowd150 --profile`,
loaded, pre-merge): Babylon `scene.render` 77.5 % of busy (`_evaluateActiveMeshes` 29.9 % with
computeWorldMatrix 24 %, `_updateInstancedBuffers` 13.2 % (instance buffers refilled per pass), glow main
texture 9.7 %, shadow map 6.7 %, frustum + bounding info ~10 %), the sim 9.4 %, View.render 6.7 %
(TargetRigs.sync 5.7 %, enemy rig update 4.9 %, gunner pose 1.4 %), audio 2.3 %, HUD 0.6 %.
Sim step at 150 after the fixes (merged, bench:sim --profile): Havok executeStep 40 % (the prestep teleport of
every collider 19 %, the world step ~20 %), stepEnemies 25 % (offerSlots 6.5 %, sense 4.5 %, director decide
4.3 %, impSlots 3.4 %, director step 2.9 %, EnemyMind.step 5 %), separate 12 %, the hero's controller 7.6 %.

### PERF-011 - separate() visited every target pair through closures and Math.hypot (fixed, 9938c06)
- src/sim/world.ts `separate`: 31.7 % of the 150-enemy sim step (pre-merge). Flat arrays, exact early out,
  same order. Merged code, 5 alternated rounds: arena 150 p50 1.025 -> 0.781 (-24 %), field 150 0.872 -> 0.712
  (-18 %), arena 100 -12.5 %. Hash unchanged; tests/perf-crowd.test.ts compares it with the old loop bit for bit.

### PERF-012 - Havok read every enemy collider back into its node after each step (fixed, e4b76f7)
- Babylon syncs non-static bodies by default (HP_Body_GetQTransform + node write), for nothing (syncCollider
  rewrites the node before each step). `disableSync`. Merged code, 5 rounds: arena 150 p50 0.673 -> 0.585
  (-13 %), field 150 0.742 -> 0.658 (-11 %); 100: -8..-9 %. Hash unchanged.

### PERF-013 - enemy capsules paired with each other in Havok's narrowphase (REVERTED, ccedebe -> eaa694a)
- filterCollideMask = ~BODY_LAYER on enemy / dummy capsules saved 18 % of the 150 step and kept the hash
  before the merge, but on the merged main the field at 100 enemies hashed differently (bisected to this fix
  alone; likely Havok islands / activation of the packed crowd reordering the hero controller's contacts).
  Reverted per the rule. Do not retry without a way to prove the controller sees the same contacts.

### PERF-014 - every grounded enemy capsule paired with the floor / terrain / ruins (fixed, adf11e8 + eaa694a)
- Static colliders get filterCollideMask = ~BODY_LAYER (arenaColliders.ts ignoreBodies). The hero's capsule,
  which main had put on BODY_LAYER for the camera fix (playtest-2 #8), moves to HERO_LAYER so the static world
  still collides with him; world probes skip both layers. Merged code, 5 rounds: field 150 p50 0.853 -> 0.628
  (-26 %), field 100 0.639 -> 0.488 (-24 %); arena 150 -9 %, arena 100 -6 % (the arena floor is one box).
  Hash unchanged (arena, field); crowd-check identical.

### Measured but not fixed (sim)
- The prestep teleport of every collider (Babylon `setPhysicsBodyTransformation`: `_getTransformInfos` +
  HP_Body_SetQTransform, Havok's broadphase update per body): 19 % of the 150 step (~0.1 ms). Only 10 % of
  colliders are unmoved between steps and 19 % parked, so skipping unchanged teleports saves ~3 %; teleporting
  only bodies near the hero (the controller is the only Havok reader of them) would save most of it but
  changes Havok's broadphase state like PERF-013 did: not applied.
- stepEnemies 25 % at 150: offerSlots / sense / impSlots / the director belong to the attack-director work
  (another builder's area): per-enemy allocations (Sense, toPlayer, slot objects, the `{...sense}` spread,
  impSlots' Map) are the cheap win there (~5 % of the step); not changed.
- The hero's character controller (Babylon PhysicsCharacterController): 7.6 % at 150; behaviour-bearing.

### Render-side proposals (for after the ink outline merges; shadow box already on main)
In-page A/B at 150 (`npm run perf -- --scenario crowd150 --ab outline,shadows,glow,enemydraw,autoextend,static,post
--ab-rounds 3`, two pages, pre-merge tree with Babylon's outline, machine 98 % busy: CPU deltas inflated ~2-3x,
compare them with each other), frame CPU p50 49.5 ms / GPU p50 20.7 ms loaded, 1057 draws:
- PERF-015 enemy meshes (`enemydraw`: every enemy rig mesh hidden, matrices still computed): CPU -18.3..-19.7 ms
  p50, GPU -11.8..-11.9 ms, -525..-568 draws, the largest item by far. Babylon evaluates every InstancedMesh
  (world matrix, bounds, frustum) and refills the instance buffers per pass (`_updateInstancedBuffers` 13 %).
  Proposal: thin instances per kind part written once per frame from the rigs' poses (one buffer, no per-instance
  node evaluation), or fewer parts per rig (merge the rigid ones), plus a far LOD (one merged mesh per enemy past
  ~20 m, the field). Expected -25..35 % frame CPU at 150. Rig code is off limits this round.
- PERF-016 shadows: the pass (`shadows`) CPU -6.2..-7.2 ms, GPU -3.5..-4.6 ms, -86..-102 draws, plus the
  arena's auto-extend refit over every caster (`autoextend`: CPU -1.9..-4.4 ms; it walks every caster's bounds
  each frame). The field already uses main's fixed shadow box (autoUpdateExtends off); the arena still refits.
  Proposal: a fixed box for the arena too (the plaza is 15 m: one static box), and enemy parts as casters only
  within ~12-15 m of the hero / inside the box (blob shadows already ground the rest). Expected -8..-12 % frame
  CPU at 150, -15 % GPU.
- PERF-017 outline: Babylon's outline at 150 cost CPU -2.9..-3.1 ms, GPU -1.9..-2.4 ms, -185..-196 draws. The ink
  hull (branch worktree-agent-add3c2855b6f8a804) already halves the pass (one draw per outlined batch instead of
  two: 0.46 vs 1.04 ms at crowd60, -13..-15 % draws). Further: outline enemies only within ~15-20 m of the camera
  (far ones are a few pixels high), expected another -40..50 % of the remaining outline cost at 150.
- PERF-018 glow layer (`glow`): GPU -2.9..-5.9 ms, -231..-277 draws, CPU noisy. PERF-003 (include-only list:
  only emissive parts) was rejected at 30 enemies; at 150 it is worth re-measuring.
- PERF-019 spawn freeze of a 100+ wave (FIXED, see below): RIG_PREWARM is sized for ~14 enemies, so a fresh wave
  of 100-150 built ~90-130 rigs in the frame it appeared.

### PERF-019 - a fresh 100-150 wave built every missing rig in one frame (fixed)
- Coordinator decision: build incrementally. TargetRigs.sync binds pooled rigs at once and builds at most
  RIG_BUILDS_PER_FRAME = 4 new rigs per frame (target order); the rest pop in (spawn pop) over the next frames.
  Tools that spawn and draw one frame (debug `spawn`, captures) flush: every rig in that frame, as before.
  Prewarming 150 rigs instead was rejected: Babylon walks every pooled (disabled) mesh each frame (PERF-001
  measured ~0.1-0.2 ms per 24 pooled rigs) and startup grows.
- `npm run perf -- --scenario wave` (new: `__game.spawnWave` puts the crowd100 / crowd150 mix into the running
  sim without drawing, like a courtyard wave), 3 alternated rounds, A = unlimited builds (the old behaviour) vs B,
  system 30-55 % busy: worst frame 100: 133.6 -> 55.6 ms (runs 115 / 134 / 134 -> 46 / 56 / 97), 150: 168.3 ->
  44.9 ms (166 / 168 / 188 -> 45 / 45 / 49); every rig shown after 1 -> 19 frames (100) / 1 -> 32 frames (150, ~0.5 s).
  What is left in the worst frame (dev profile): the crowd's own frame (~25-35 ms loaded at 150) plus a one-time
  shader link for the first instanced draws (~7 ms createEffect, isReadyForSubMesh ~16 ms over 2 frames). The
  ~33 ms target is not met at 150 on the loaded machine because the steady 150-enemy frame itself is p95 ~36 ms.
- Trade: a wave larger than the pools appears over up to ~0.5 s (150) instead of in one frozen frame.
- PERF-010 (still open) gunner.ts force computeWorldMatrix(true) along its arm chain each frame: gunner pose
  1.4 % of busy at 150 (20 gunners).

Budget verdict (proposed, perf/baseline.md): sim p95 <= 2 ms at 150 is met (arena 0.70, field 0.83 ms). Frame CPU
p95 <= 16.7 ms at 100 enemies is NOT met (crowd100 27 ms p95 on the loaded machine; the sim is ~1-2 ms of it):
it needs the render-side items above, PERF-015 first.

## 100+ enemies, render side (fix mode, 2026-10-03)

How it is measured: before / after builds side by side (`npx vite build --outDir <dir> --emptyOutDir` per commit,
`npm run perf -- --dist <dir>` serves one), alternated per round (a b, b a, a b), one fresh page per scenario and
round; the table is the median of the rounds. The machine ran other agents' work the whole session (system CPU
25-45 % busy, every run marked CONTENDED): absolute numbers are inflated, the alternation keeps the comparison fair.
Look check: the crowd screens (`tools/screens/crowd.json`: cr-100 in the four looks with models on and off, cr-150,
cr-field-100, cr-hit = a burst across two blade hits) plus md-crowd / en-imps / en-brute-block / en-gunner, captured
before and after and pixel-diffed (share of pixels off by > 8 / > 32 of 255); the same screen captured twice on one
build gives the noise floor (the animated film grain): 0.4-4 % / 0.01-0.4 %.

Profile at 150 before the round (crowd150, dev build, loaded): scene.render 83 % of busy; `_evaluateActiveMeshes`
36 % (computeWorldMatrix 26 % incl. the parent-sync checks, isInFrustum 10.6 %, bounding info 6.6 %), instance
buffer refills 10.6 %, glow main texture 10 %, shadow map 6.2 %, the arena's auto-extend shadow fit 4.4-4.7 % self;
1543 active meshes, ~1150 of them the enemies' InstancedMesh skin parts (7-11 per rig).

### PERF-015 - every enemy skin part was a scene mesh (fixed: thin instances)
- Cause: PERF-007 made each rig's skin part an InstancedMesh of its kind part's source (one draw per kind part), but
  Babylon still evaluated every InstancedMesh each frame (world matrix with the recursive parent-sync checks, box,
  frustum, activation) and refilled the instance buffers from them in every pass: ~1150 meshes at 150 enemies.
- Fix (src/view/rig/enemy/thinParts.ts, kit.ts): each kind part is ONE mesh with a thin-instance buffer. Before each
  render ThinCrowd.flush composes, per shown rig, the world matrices of the nodes its parts hang from (local TRS x
  parent, Babylon's product without its checks) and writes one matrix + the rig's flash vec4 per part; the mesh's box
  is fitted round the instances (frustum culling, the arena's shadow fit). Same geometry, material, outline, shadow
  casting, character light and per-rig flash / tint (InstanceFlashPlugin reads the thin `flash` attribute). The
  model turntable (a rig's parts without a rig) keeps the InstancedMesh path.
- Before -> after (3 alternated rounds, models on; CPU / GPU p50 / p95 ms, active meshes):
  crowd30 8.63 / 12.81, 6.78 / 8.92 -> 6.21 / 8.43, 5.61 / 7.16 (371 -> 201 active);
  crowd60 11.44 / 15.72, 7.12 / 8.90 -> 7.76 / 11.03, 6.30 / 7.98 (653 -> 269);
  crowd100 15.82 / 21.87, 7.18 / 10.64 -> 10.03 / 14.17, 6.97 / 8.52 (1035 -> 361);
  crowd150 22.61 / 29.13, 9.53 / 13.22 -> 12.67 / 17.20, 7.71 / 9.12 (1539 -> 480). Draw calls unchanged (506-950).
  Field, 2 rounds: fieldcrowd100 16.32 / 22.70 -> 12.29 / 16.04 CPU, fieldcrowd150 24.34 / 31.95 -> 15.19 / 20.10.
  Models off, 2 rounds: crowd100 15.05 / 21.38 -> 9.75 / 12.66, crowd150 23.70 / 33.27 -> 12.09 / 15.22.
- Look: before / after diffs at the noise floor on every screen (cr-hit hit flashes included); the effect has
  FLASHINST and the `flash` attribute (checked in the browser).
- Trade: the rig nodes' world matrices are composed twice where a glow mesh (eyes) still hangs below them (Babylon
  for the eyes, the flush for the parts); enemy parts are no longer separate scene meshes (picking, per-mesh debug
  tools see one mesh per kind part; tools/model-turntable keeps InstancedMeshes).

After PERF-015, what each remaining pass costs at 150 (`npm run perf -- --dist <thin build> --scenario crowd150 --ab
enemyglow,blobs,shadows,autoextend,outline,glow,enemyskin --ab-rounds 3`, two pages, loaded; saving when switched
off, CPU p50 / p95, GPU p50 ms, draws): enemy glow meshes 1.9-2.3 / 4.9-5.3, 1.8-2.1, 330 draws; the glow layer
1.4-3.9 / 1.4-6.0, 0.6-2.5, 204-249; blobs -0.2..1.1 / -1.7..2.3, 0.2-0.8, 132; the skin parts themselves
0.2-0.9 / -1.1..-0.3, 0.2-1.0, 85-114; shadows -0.2..0.7 / -0.6..0.6, 0.1-0.3, 91-95; autoextend 0.1-0.5 / 0.5-0.9;
outline -0.3..0.1 / -1.2..0.2, 0.2-0.3, 90-95. Profile (dev): the flush 6.5 % of busy (emit 4.8 %), computeWorldMatrix
still 18.9 % (eyes, blobs, the arena), TargetRigs.sync 7.2 %, glow main texture 12.7 %.
So the proposals (2)-(4) of the round brief no longer pay: a far LOD can only save part of the skin parts' ~0.2-0.9 ms,
near-only shadow casters part of the shadow pass's ~0-0.7 ms (plus autoextend's 0.1-0.5 ms: with ~40 casters instead
of ~920 the arena's refit is cheap), near-only outlines part of the outline's ~0.1-0.3 ms; each under the 10 % rule at
150 (frame p50 ~12-13 ms). Not applied. The enemy glow meshes are next.

### PERF-020 - every enemy's eyes / visor / halo / emblem were their own scene meshes and materials (fixed)
- Cause: glow parts keep a material per rig (telegraphs brighten it, a death fades it), so each was a separate mesh,
  evaluated by Babylon (with its node chain: the eyes sit 8 nodes deep) and drawn twice (main pass + glow layer):
  ~210 meshes / ~420 draws at 150.
- Fix (thinParts.ts GlowSlot, kit.ts rigGlow): per kind glow part a shared copy (same geometry, a clone of the
  material at its build colour) drawn with thin instances. Each frame the flush puts every rig whose glow material
  shows exactly its build colour (an idle enemy: no telegraph, no attack flare, no block flash, alive) into the
  shared copy and disables the rig's own mesh; a rig whose material deviates shows its own mesh as before. The
  wisp's orb (toggled by its rig) is left out (`share: false`).
- Before -> after (PERF-015 build vs this, 3 alternated rounds, loaded 30-65 %; CPU p50 / p95, GPU p50 / p95, draws):
  crowd30 7.10 / 9.48, 6.06 / 7.76, 507 -> 5.49 / 7.70, 5.51 / 6.65, 451;
  crowd60 8.79 / 12.89, 6.72 / 8.37, 614 -> 6.31 / 8.93, 5.91 / 7.45, 481;
  crowd100 10.26 / 14.76, 6.97 / 8.70, 761 -> 8.30 / 11.91, 5.73 / 7.51, 530;
  crowd150 14.68 / 20.77, 7.67 / 10.32, 949 -> 9.46 / 14.27, 5.94 / 7.58, 583. b beat a in every round.
- Look: before (the base build) / after diffs at the noise floor on every crowd screen (telegraphs and blocks run
  in them) and the cr-hit burst.
- Trade: an idle enemy's glow is drawn from a shared material: a future per-rig glow effect must change the rig's
  material (which takes the rig out of the shared copy) or mark the part `share: false`; the rig's own glow mesh is
  disabled while shared (nothing may toggle it but the flush).

After PERF-020, at 150 (`--ab blobs,glow,shadows,autoextend,outline,enemyskin,enemyglow --ab-rounds 3`, two pages,
loaded; saving when switched off, CPU p50 / p95, GPU p50 ms, draws): blobs 1.4-2.1 / 0.8-3.2, 0.35-0.4, 135-152; the
glow layer 0.9-1.2 / 0.6-1.2, 0.5-0.7, 94-108; skin parts 0.6-0.9 / 2.4-2.6, 0.5-0.8; shadows -0.3..0.5 / -0.9..1.5,
0.1-0.6; outline -0.2..0.2; autoextend ~0; the remaining glow meshes (telegraphing rigs, the orbs) ~0-0.3. Profile
(dev, busy 3.9 s of 5): scene.render 69 % (active-mesh evaluation 19.5 %, opaque 12.8 %, transparent 8.5 %, glow main
texture 8.2 %, shadow map 3.8 %), the flush 10.3 % (emit 8.4 %: TRS compose + multiply per rig node), TargetRigs.sync
(the rigs' poses) 9.9 %, the sim 10.7 %.

### PERF-021 - every enemy's blob shadow is its own transparent mesh (REJECTED, under 10 %)
- Tried: one thin-instanced blob mesh per look (instance colour alpha = each blob's visibility; the rig keeps only a
  placement node), drawn first of the transparent meshes (alphaIndex 0: one draw cannot be depth-sorted blob by blob).
- PERF-020 build vs this, 3 alternated rounds (CPU p50 / p95 ms, draws): crowd60 7.62 / 10.94 -> 7.07 / 9.38, 481 ->
  423; crowd100 9.01 / 12.69 -> 8.48 / 12.23, 531 -> 435; crowd150 10.23 / 13.77 -> 9.85 / 14.10, 581 -> 438. -4..-7 %
  on p50, p95 within noise: under the 10 % rule. It also changed the look: transparent floor effects (the blade's slash
  fan) were no longer darkened where an enemy's blob had sorted after them (cr-150 > 32 diff 0.34 % vs the 0.02 % noise
  floor). Reverted.

Not applied (measured above, each under the 10 % rule at 150 after PERF-020): a far LOD for the skin parts, enemy
shadow casters only near the hero, a fixed arena shadow box (the refit walks ~40 casters now, not ~920), outlines only
near the hero, the glow include-only list (PERF-018: the whole glow layer is 0.9-1.2 ms; an include list saves part
of it and drops the glow occlusion by unlisted meshes). What is left that scales with the crowd: the flush's per-node
compose (~8 %; flat matrix math could halve it), the rigs' own pose updates (~10 %), the sim (~11 %).

### Round result (base build 65d81d8 vs PERF-015 + PERF-020, 3 alternated rounds, rebaselined in baseline.json)
CPU p50 / p95, GPU p50 / p95 ms, draws (crowd100 from its own 3-round rerun: 2 of the first set's after-runs ran at
~60 % system CPU):

| scenario | before | after |
|---|---|---|
| crowd (14) | 7.40 / 10.90, 6.79 / 9.11, 452 | 7.04 / 9.54, 6.18 / 7.78, 434 |
| crowd30 | 9.21 / 12.04, 7.33 / 9.48, 508 | 7.35 / 11.06, 6.50 / 8.54, 452 |
| crowd60 | 13.04 / 17.48, 7.97 / 9.94, 612 | 7.97 / 11.35, 6.54 / 8.25, 480 |
| crowd100 | 20.13 / 29.03, 8.87 / 12.82, 762 | 10.32 / 13.62, 6.40 / 8.46, 528 |
| crowd150 | 26.32 / 31.38, 11.23 / 14.57, 948 | 10.71 / 14.31, 6.69 / 8.34, 581 |
| fieldcrowd100 | 21.07 / 30.34, 9.28 / 13.61, 780 | 10.86 / 15.77, 6.52 / 8.15, 574 |
| fieldcrowd150 | 30.41 / 40.66, 12.49 / 16.00, 943 | 14.23 / 19.22, 7.01 / 9.06, 616 |
| fx | 8.12 / 12.01, 7.16 / 9.48, 411 | 7.20 / 10.32, 6.52 / 8.65, 416 |

Same session, one `--runs 3` per build: first wave (spawn) 79.4 -> 74.4 ms, pooled 47.4 -> 31.8 ms, worst frame after a
fresh 100 / 150 wave 47.4 / 55.3 -> 42.8 / 50.4 ms (every rig shown after 18-19 / 32 frames, unchanged), startup cold /
warm 1645 / 1072 -> 1504 / 1058 ms, heap at ready 65 -> 63 MB. Sim untouched (no change under src/sim, src/combat,
src/core): bench:sim hashes 6a40d0ae / d1fef2b0 / a42c5aa5 (60 / 100 / 150) and field 150 9bf2eb90, as before.

Budget verdict (proposed): frame CPU p95 <= 16.7 ms at 100 enemies MET (13.6 ms on the loaded machine), GPU p95 met
(8.5 ms); the 150 cap meets it too (14.3 / 8.3 ms); the field courtyard at 150 does not (19.2 ms p95, not budgeted).
Re-measure on a quiet machine before using these as tight guards.

Review fixes (7454bae): the crowd box now grows each part by radius x its node matrix's stretch bound (was a fixed
x 1.6 margin), and a shadow-casting glow part's shared copy casts too. Merged with main 3bcf715 (slopes, run / dodge,
camera, ink hull + new hero.glb, director, style meter): main vs merged, 3 alternated rounds, machine 27-58 % busy, CPU
p50 / p95, GPU p50 / p95 ms, draws: crowd100 23.41 / 33.87, 9.81 / 14.44, 755 -> 10.20 / 14.78, 6.58 / 8.50, 521;
crowd150 30.15 / 40.80, 11.51 / 17.43, 947 -> 13.00 / 17.93, 7.20 / 9.26, 578 (baseline.json crowd100 / crowd150
rebaselined from these). Budget at 100 still met. Captures (cr-150, cr-100-neon, cr-100-off-plaza, cr-hit burst) main vs
merged at the noise floor.

