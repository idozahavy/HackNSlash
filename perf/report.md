# Performance audit report (2026-09-26)

Full audit, first baseline. Measured on the real GPU: `ANGLE (NVIDIA, NVIDIA GeForce RTX 5060 Ti (0x00002D04) Direct3D11 vs_5_0 ps_5_0, D3D11)`, Ryzen 5 5600X, Edge 153 headless, 1920x1080 @1x, production build. Details, evidence and hypothesis verdicts: `perf/state.md`. Numbers and commands: `perf/baseline.json`; budgets: `perf/baseline.md`.

## 1. Budget violations

Budget violations: none (9 budgets checked: frame CPU p95 and GPU p95 for `empty` / `crowd` / `fx`, sim step p95 at 30 enemies, startup warm and cold). Closest to a limit: `crowd60` (the 60-enemy cap, not budgeted) at CPU p95 14.9 ms, p99 17.9 ms.

| Scenario | CPU p95 | GPU p95 | Budget |
|---|---|---|---|
| empty plaza | 3.2 ms | 4.9 ms | 16.7 ms |
| crowd (14 enemies, fighting) | 6.3 ms | 6.3 ms | 16.7 ms |
| fx (crowd + Surge + spells + strings) | 6.9 ms | 6.8 ms | 16.7 ms |
| sim step at 30 enemies (headless) | 0.22 ms | - | 2 ms |
| startup cold / warm | 1.05 s / 0.58 s | - | 30 s / 10 s |

## 2. Tooling

| Tool | Status |
|---|---|
| `tools/perf.mjs` (`npm run perf`): real-GPU frame timing, phases, draws, A/B switches, CPU profiles, DPR and CPU throttle | built in this audit |
| `bench/sim-step.mjs` (`npm run bench:sim`), `bench/bundle.mjs`, `bench/baseline-table.mjs` | built in this audit |
| bench.ps1 (`$HOME/.claude/scripts/bench.ps1`, a local tool outside this repo) | present |
| Chrome DevTools CPU profiles via CDP (`--profile`, output in `prof/perf/`, gitignored) | present |
| hyperfine | missing (`winget install sharkdp.hyperfine`) |
| lighthouse, source-map-explorer | missing (replaced by `bench/bundle.mjs`; startup is 1 s, so not needed) |
| ESLint perf rules | no ESLint config in the repo |

Runtime floor: `node -e 0` 40 ms (Node-side benches); the browser floor is the `empty` scenario.

## 3. Summary

| ID | Location | Impact | Effort | Confidence | Risk | Evidence | Status |
|---|---|---|---|---|---|---|---|
| PERF-001 | src/view/rig/targetRigs.ts:45 | High: 164-239 ms main-thread freeze per fresh 14-enemy wave | S | High | Safe | M | fixed (933103c): 159.9 -> 39.3 ms |
| PERF-002 | src/view/stage.ts:138 | Medium: outlines are 33% of draws, -0.4 ms CPU / -0.55 ms GPU at 30 enemies | S | High | Careful (look) | M | (a) rejected - draws -4 %, CPU -2 % |
| PERF-003 | src/view/stage.ts:49 | Medium: glow pass 8% of CPU, -126 draws, -0.7 ms GPU | S | Medium | Careful (look) | M | rejected - upper bound 6 % CPU / 8 % GPU |
| PERF-004 | src/view/stage.ts:66 | Medium: post ~1/3 of GPU; no render-scale option (DPR 2 re-measured quiet: +12 % GPU, not 1.7x) | S | Medium | Careful (setting) | M | rejected - GPU -5 % at DPR 2 (patch kept) |
| PERF-005 | src/view/rig/enemy/kit.ts:40 | Medium: shadow pass 11% of CPU, -98 draws, -0.57 ms CPU | M | Medium | Careful (look) | M | rejected - CPU/GPU -7.5 % (patch kept) |
| PERF-007 | src/view/rig/enemy/kit.ts:34 | High on weak CPUs / 60 enemies: +0.15 ms CPU, +26 draws per enemy | L | Medium | Risky | M | fixed (43258c6): crowd60 CPU p95 16.2 -> 13.1, crowd30 GPU p95 8.5 -> 6.9; +5-9 % at 14 enemies |
| PERF-006 | src/view/stage.ts:66 | Low: preserveDrawingBuffer + context antialias | S | Low | Safe | M | rejected - no measurable gain (< 3 %) |
| PERF-008 | src/view/rig/heroRig.ts:532 | Low: blade trail re-samples the move per point (3.5% CPU in fx) | M | Medium | Careful | M | fixed (f13e76e): 169 -> 74 us per call, bit-identical |
| PERF-009 | src/audio/sfx.ts:131 | Low: per-sound node graphs, audio p95 0.3-0.7 ms | M | Low | Careful | M | rejected - bus build is 17 % of audio phase, 0.1 % of frame |

## 4. Findings

Each finding's location, problem, evidence, Repro command, impact, effort, confidence, fix and risk are written in full in `perf/state.md` (same IDs). Short form:
- **PERF-001** (fixed, 933103c): `TargetRigs.prewarm` existed but was never called, so the first wave of each enemy kind built every rig (merge meshes, materials) inside the frame that shows it. Fix applied: `View.setLook` prewarms `RIG_PREWARM` rigs per kind (12 imps, 4 wisps, 4 brutes, 4 gunners); their materials compile in `scene.whenReadyAsync()` at startup. Before -> after (`npm run perf -- --scenario spawn --runs 3`, quiet): fresh-page wave 159.9 -> 39.3 ms, shader programs linked mid-fight 2 -> 0. Trade: startup +0.2 s (cold 0.96 -> 1.18 s, warm 0.60 -> 0.80 s), heap at ready +15 MB, idle CPU +0.1-0.2 ms per frame (Babylon walks the disabled pooled meshes). Guard: `tests/view-rigpool.test.ts`.
- **PERF-002**: Babylon's outline renderer adds two draws per outlined mesh (82 in the empty plaza, 6-11 per enemy). Fix: (a) no outlines on the distant background buildings; (b) later, one screen-space edge post-process. Repro: `npm run perf -- --scenario crowd30 --ab outline --ab-rounds 3`.
- **PERF-003**: the glow layer re-renders every non-excluded mesh at 2x MSAA with a 40-tap blur. Fix: an include-only list of emissive meshes (or lower glow resolution). Repro: `--ab glow`.
- **PERF-004**: the engine adapts to devicePixelRatio and runs the full post chain at native resolution. Fix: a render-scale / quality setting with a capped DPR by default. Repro: `npm run perf -- --scenario crowd,fx --dpr 2`. Correction (quiet re-measure during the fix round): at DPR 2 crowd GPU p50 is 5.9 ms vs 5.3 ms at DPR 1 (+12 %), not the 1.7x measured under load; the impact rests on weaker GPUs, which this machine cannot measure.
- **PERF-005**: every rig part casts a shadow (227 casters at 30 enemies). Fix: 1-3 caster parts per rig. Repro: `--ab shadows`.
- **PERF-007**: each enemy is ~8.5 meshes with its own ~3 materials, so nothing instances. Fix (structural): shared geometry + one material per kind, instanced parts. Do 001-005 first and re-measure `crowd60`.
- **PERF-006**: rejected after measurement. Forcing `preserveDrawingBuffer: false` and `antialias: false` on the WebGL context (the exact change the fix would make for players, injected by init script so the page and tool path stay identical) gave no gain above noise on a quiet machine: crowd CPU p50 5.9 -> 5.4 ms but p95 7.5 -> 7.2 ms and GPU p95 6.83 -> 6.81 ms; fx unchanged (CPU p95 7.9 -> 7.8, GPU p95 7.0 -> 7.2); at DPR 2 GPU p50 5.93 -> 6.04 ms. Under the 10 % bar, so no product change. Repro: `npm run perf -- --scenario crowd,fx --ablate pdb+ctxaa --runs 3` (add `--dpr 2`).
- **Fix round 2** (user: "implement more perf fixes that keep the current physics and logic"): PERF-008 fixed (f13e76e; the trail re-posed its arm chain quadratically: 169 -> 74 us per call, bit-identical trail), PERF-007 fixed (43258c6; enemy skin parts instanced per kind with a per-instance flash plugin: crowd60 CPU p95 16.2 -> 13.1 ms, p99 20.8 -> 15.7, crowd30 GPU p95 8.5 -> 6.9, draws -50..-66 %, at the price of +5-9 % at 14 enemies). Rejected with numbers: PERF-002 (a), 003, 004, 005, 009 (details and patches: `perf/state.md`, `perf/rejected/`). Tool fix: the `--ab` dangling else made the static / fullres / enemydraw switches no-ops in the audit; the static-freeze note under section 6 is corrected in `perf/state.md` (-5 % CPU, not approved).

## 5. Top 5 quick wins

Only PERF-001 meets all three criteria (High impact, Safe fix, High confidence). The next four are the best Impact / Effort items but change the look or add a setting, so each needs a user decision.
1. PERF-001 prewarm rig pools: removes the ~150-230 ms freeze when a fresh wave arrives.
2. PERF-002 (a) no outlines on background buildings: part of -33% draws, ~0.4 ms CPU, ~0.55 ms GPU at 30 enemies.
3. PERF-003 glow include-only list: up to -126 draws, ~0.5-1 ms CPU, ~0.7 ms GPU at 30 enemies.
4. PERF-005 fewer shadow casters per rig: part of -98 draws, -0.57 ms CPU at 30 enemies.
5. PERF-004 render-scale / DPR cap: about -40% GPU time on HiDPI screens.
Estimated total for 2-5: ~25-35% of CPU and GPU frame time at 30 enemies; at the 60-enemy cap, p95 from ~15-17 ms to ~11-12 ms. PERF-001 removes spawn freezes outright.

## 6. Checked, found fine

Sim / combat (p95 0.22 ms at 30 enemies), HUD (p95 <= 0.16 ms), fixed loop, startup (Havok 8-14 ms, ~1 ms shader link waits), memory (no leak over 12 look changes, falling heap in a 60 s soak), GC (0.1-0.2% of CPU), particles and ribbons (~1.3% of CPU), frustum culling (keep), shadow auto-extend (no gain); static world-matrix freeze measured -5 % CPU in fix round 2 (the audit's no-gain reading came from a broken A/B switch; below the bar), logging, network, bundle (intentional tradeoff), build 3.6 s and tests 5.2 s. Commit hashes per area are in `perf/state.md`. Not applicable: database, CI.
