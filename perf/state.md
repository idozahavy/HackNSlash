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
- Status: reported.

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
- Status: reported.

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
- Status: reported. Correction (quiet re-measure in the fix round): at DPR 2 crowd GPU p50 is 5.9 ms vs 5.3 ms
  at DPR 1 (+12 %), not 1.7x as measured under load; the impact rests on weaker GPUs (not measurable here).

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
- Status: reported.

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
- Status: reported.

### PERF-008 - The hero's blade trail re-poses the arm up to TRAIL_MAX times every frame
- Location: src/view/rig/heroRig.ts:532 (`updateTrail`: sampleMove + computeWorldMatrix(true) per sample).
- Evidence (Measured): 3.5 % of busy CPU in the fx profile (1.0 % in crowd30).
- Repro: `npm run perf -- --scenario fx --profile` (inclusive `updateTrail`).
- Impact: Low (~0.1-0.2 ms per frame while a trail is live). Effort: M. Confidence: Medium. Risk: Careful
  (trail shape must stay identical).
- Fix: record blade base / tip once per sim frame into a ring buffer (like View's root history) and
  interpolate, instead of re-sampling the move for every trail point each render.
- Status: reported.

### PERF-009 - Each sound builds its own WebAudio node graph on the main thread; occasional audio-phase spikes
- Location: src/audio/sfx.ts:131 (`play`), recipes / synth voices. (Area owned by another agent: report only.)
- Evidence (Measured): audio phase p50 ~0 ms, p95 0.3-0.7 ms, max 1.3-4.0 ms (quiet baseline); 1.5-1.7 % of
  busy CPU in the profiles.
- Repro: `npm run perf -- --scenario fx` (phases.audio in prof/perf/last.json).
- Impact: Low. Effort: M. Confidence: Low. Risk: Careful.
- Fix: pool gain / panner nodes per voice, cap voices per frame, pre-render the noise buffers at unlock.
- Status: reported.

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
- Freezing static arena world matrices / bounds (arena.ts @ eafd0ef): no measurable gain (A/B -0.04..+0.13 ms).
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

## Resume point
Approved fixes done (PERF-001 fixed, PERF-006 rejected). Remaining findings stay reported until the user
decides on them. Next run: `/perf-fix check` re-runs perf/baseline.json; re-measure any A/B magnitude taken
under load before using it as the "before" of a fix.
