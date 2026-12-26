# RECIPES: task to exact files

Open these files in this order instead of exploring. `CODE_MAP.md` lists every file; `CLAUDE.md` has the screen lists and console tools. Recipes name symbols, not line numbers: search for the symbol. Every backticked path here is checked by `node tools/code-map.mjs --check-recipes` (generated output such as qa/captures/ and prof/ is left out of backticks: a fresh clone does not have it).

Every recipe assumes:

- A new feature or game rule is a user decision: offer options, record the answer in `design/decisions.md`, leave `design/ideas.md` parked.
- `src/combat/` has no Babylon imports; the sim (`src/sim/`) never reads the view; the view never changes the sim; randomness goes through `Rng` (`src/core/rng.ts`).
- Finish with `npm run lint` and `npm test`. Anything that moves is checked with a frame burst, not one screenshot.

## Attack and move animation

1. `src/combat/moves/blade.ts` (or `src/combat/moves/gauntlets.ts`, `src/combat/moves/grapple.ts`, `src/combat/moves/whip.ts`, `src/combat/moves/scythe.ts`): `move({...})` holds `frames`, `cancelFrom`, `motion` and `hits`. `anim` defaults to the move id; moves share a pose by naming another's (`blade.wave` uses `blade.charge`).
2. Same file, `BLADE_COMBOS` and its siblings (`ComboEdge`: `from`, `on`, `to`, `air`), plus the string lists in `src/combat/movesets.ts`: how the move is reached.
3. The pose track, by owner. All of them merge into `TRACKS` in `src/view/rig/moveAnims.ts`:
   - blade: `TRACK_DEFS` in `src/view/rig/moveAnims.ts`
   - gauntlets, spells, items, reactions, abilities: `ARSENAL_TRACKS` in `src/view/rig/arsenalAnims.ts`
   - blade and gauntlet heavies, burst escape: `HEAVY_TRACKS` in `src/view/rig/heavyAnims.ts`
   - grapple: `GRAPPLE_TRACKS` in `src/view/rig/grappleAnims.ts`; scythe: `SCYTHE_TRACKS` in `src/view/rig/scytheAnims.ts`; whip: `WHIP_TRACKS` and `WHIP_LASH` in `src/view/rig/whipAnims.ts`
4. Key vocabulary: `src/view/rig/trackKit.ts` (`KeyDef`, `TrackDef`, `A`, `STANCE`, `EASE`) and `src/view/rig/poses.ts` (`POSES`, `Aim`).
5. Tables that name move ids, if the move needs one: `TRAIL_HIST` in `src/view/rig/heroRig.ts`, `DASH_MOVES` in `src/view/view.ts`, `src/view/heavyFx.ts`, `GRAPPLE_SLAMS` in `src/audio/eventSounds.ts`.

Gotchas:

- A key's `p` is a position in anchor space, not time. `anchorsOf` cuts the move at its hit windows (0, first `from`, first `to`, next `from`, ..., `frames`), so retuning frame numbers keeps the pose on its active frames, but adding or removing a hit shifts what every later `p` means.
- A hero move whose `anim` has no track throws while `src/view/rig/moveAnims.ts` loads (`no pose track for anim`), so the game does not start.
- `sweep` on a `HitDef` must match the way the arm swings in the track; `tests/sweep-poses.test.ts` reads the tracks and fails otherwise.
- Style variety needs no list: `src/combat/styleKeys.ts` derives its entries from the combo graphs. `tests/style-budget.test.ts` can still shift.
- Enemy attacks have no tracks: see the enemy recipe.

Verify:

- `npm test -- tests/sweep-poses.test.ts tests/combat/framedata.test.ts tests/combat/combo.test.ts`
- `npm run capture -- --screen cb-string --burst 8 --interval 3 --size 1280x720` (others: `hv-blade-hhh`, `wh-string`, `sc-hhh`, `gr-swing`)
- Console: `__game.previewMove("blade.s1", 6)`, `__game.frameData("blade.s1")`

## Locomotion and the hero rig

1. `src/sim/player.ts`: `MOVE` (run, acceleration, jump), `MOBILITY` (air jump, glide, Quick Run), `DODGE`, `WALL_KICK`, `LEDGE`; `Player.step` runs them.
2. `src/sim/gait.ts`: `FOOTFALL` (cadence by speed, `stairStride`) and `Gait` (`World.gait`), the one clock behind both the footstep events and the legs.
3. `src/view/view.ts`: fills `HeroAct`, including `a.gait = this.world.gait.at(alpha)`, then calls `hero.update` and `hero.roll`.
4. `src/view/rig/heroRig.ts`: `HeroRig.update` runs the layers: `runLayer` with `plantLeg` and `swingLeg` (legs on the floor profile, `buildProfile`), `armLayer` (arm swing, sword carry), `rollTarget` and `rollLayer` (dodge roll), `flipLayer`. Tuning lives in the `RUN_*`, `ROLL_*`, `STAIR_*` constants and `SWING_LIFT`.
5. `src/view/rig/poses.ts` (`POSES`), `src/view/rig/heroGear.ts` (`HeroGear`, `GUN_ANCHORS`), `src/view/rig/backCarry.ts` (`fitBackCarry`).

Gotchas:

- `CLAUDE.md` still names `runLeg`; no such function exists in `src/view/rig/heroRig.ts`. The legs are `runLayer` plus `plantLeg` and `swingLeg`.
- Speeds are written into other tables. A change to `MOVE.runSpeed` or `MOBILITY.rushRun` also touches `FOOTFALL`, `SWING_LIFT` and `SLOPE.climb` in `src/sim/slope.ts`, all keyed to the 11.25 and 18 m/s of decision #13.
- Two bodies: the primitive one and `buildModelBody` from `public/models/hero.glb`. Plain `an-*` screens use the model, the `-off` twins the primitives; check both.
- Moving a joint trips `tests/models-contract-sync.test.ts` (against `design/models/contract.json`), `tests/gun-muzzles.test.ts` (prints the re-measured `GUN_BARRELS` and `PISTOL_BARRELS` for `src/combat/guns.ts`) and `tests/weapon-carry.test.ts`.

Verify:

- `npm test -- tests/hero-locomotion.test.ts tests/hero-roll.test.ts tests/run-cycle-feet.test.ts` (helper: `tests/helpers/heroMotion.ts`)
- `npm run capture -- --screen an-run-side,an-qr-side,an-dodge-side --burst 12 --interval 2 --size 1280x720`; stairs: `an-stair-up-run,an-stair-down-run --burst 12 --interval 3`
- `npm run step-log` (the feet against the footstep sounds); console: `__game.heroBoots()`

## Camera

1. `src/view/cameraRig.ts`: `CameraRig.update` runs once per render: `follow`, `obstruct` (with `reach`, `aimAround`, `duck`, `overhead`, `treeHit`), `frameLock`; shake is `addTrauma` and `punch`. Tuning: `FOLLOW_ACROSS`, `FOLLOW_ALONG`, `AIR_LAG`, `CLIMB_MAX`, `WALL_GAP`, `DUCK`, `LOCK_TURN`.
2. Same file, `usesObstructionRay` and `sceneTrees`: what the camera avoids per scene.
3. `src/view/view.ts`: builds the rig and passes the look delta, hero position and lock target.
4. `src/sim/lockon.ts`: `LOCK` decides who is locked; the rig only frames it. `src/sim/wallSense.ts`: `castRay`, `BODY_LAYER`, `HERO_LAYER`.

Gotchas:

- The sim does see the camera's yaw, as input: `src/game.ts` calls `input.sample(view.camera.yaw)`, so `InputFrame.cameraYaw` steers movement, lock-on picks (`src/sim/lockon.ts`) and the director's camera cone (`World.camYaw`). A yaw change can change live fights.
- The rig runs per display frame, not per sim step. `tests/camera-follow.test.ts` checks 60, 144 and 240 Hz, so rates must not depend on the frame rate.
- The arena has no obstruction ray on purpose (`usesObstructionRay`): its ring wall is invisible, so the camera may sit outside it.
- `castRay` skips both body layers. When the hero's capsule was hit, the ray pulled the camera into his face (`src/sim/wallSense.ts` explains).

Verify:

- `npm test -- tests/camera-follow.test.ts` (helper: `tests/helpers/cameraProbe.ts`, the real rig headless)
- `npm run capture -- --screen cam-field-toward,cam-arena-rush,cam-court-toward,cam-court-lock,cam-court-door --burst 8 --interval 3 --size 1280x720`; lock switch: `cam-lock-switch --burst 10 --interval 4`
- Console: `__game.camera()`, `__game.setCamera(0, 0.3)`, `__game.setCameraDistance(10)`

## Add an enemy type (and the attack director)

1. `src/combat/types.ts`: add to `EnemyKind`. `npm run lint` then lists every `Record<EnemyKind, ...>`: `ENEMIES`, `BRAINS`, `ENGAGE`, `BLOB`, `RIG_PREWARM`, `BUILD`, `spawnCounts`, and the `AI.catchUp` lookup.
2. `src/combat/moves/enemies.ts`: `ENEMY_MOVES`, `ENEMIES` (stats, `attacks`, `slot`, `hover`, `guards`), `ENEMY_PROJECTILES`, and append to `ENEMY_KINDS`.
3. `src/combat/ai.ts`: tuning in `AI`, a brain in `BRAINS`, an `ENGAGE` rule, `AI.catchUp`.
4. Director: normally no code. `EnemyStats.slot` gives `cost` and `priority`; ranged-ness comes from `EnemyAttack.melee`. `src/combat/director.ts` (`AttackDirector`, `DIRECTOR`, `SurroundRing`, `stretchWindup`; its header has the protocol). Presets: `AI_RULES` and `DAMAGE_TAKEN` in `src/combat/difficulty.ts`.
5. `src/sim/world.ts`: review `offerSlots`, `sense`, `stepEnemies`. Attack state is `EnemyMind` in `src/combat/enemy.ts`; the body is `Enemy` in `src/sim/enemies.ts`.
6. Rig: copy `src/view/rig/enemy/imp.ts` (walker) or `src/view/rig/enemy/wisp.ts` (hovering caster). Extend `EnemyRig` (`src/view/rig/enemy/base.ts`: abstract `reset`, `pose`, `eyes`), build with `src/view/rig/enemy/kit.ts` (`node`, `part`, `K`, `movePhase`), then register in `BUILD` and `RIG_PREWARM` (`src/view/rig/targetRigs.ts`) and `BLOB`.
7. Menus and names: `ENEMY_ROWS` in `src/ui/menus/pauseMenu.ts`, `ENEMY_NAMES` in `src/hud/hudState.ts`. Waves: `rollWave` and `WAVE` in `src/sim/zones.ts`.
8. Optional 3D model (no file means the primitive rig): `design/models/contract.json`, `ModelId` in `src/view/models/modelSet.ts`, `FRONT` in `src/view/models/modelCheck.mjs`, `buildEnemyModel` in `src/view/rig/enemy/modelParts.ts`, then `npm run model-prompts`.

Gotchas:

- The compiler does not catch `ENEMY_KINDS` (a plain array: without it `isEnemyKind` and `World.spawn` refuse the kind), `ENEMY_ROWS`, `ENEMY_NAMES` (`Record<string, string>`, falls back to the raw kind) or `rollWave` (fixed groups).
- Kind checks hard-coded in `src/sim/world.ts`: `impSlots` puts only imps on the waiting ring, `separate` weighs dummies and brutes x3, Aero launches imps as light bodies. A new kind gets the default in each until you say otherwise.
- Enemy poses are code, not tracks: `pose` reads the move id, so nothing checks at load that an attack has a pose. Its windup can run longer than its frame data: difficulty stretches it (`stretchWindup`, `minTell`), and `__game.frameData("imp.claw")` shows it under `asRun`.
- Skin parts are thin instances: `src/view/rig/enemy/kit.ts` matches the n-th part of every rig of a kind to the same geometry, so build parts in one fixed order. `ThinRig.prepare` (`src/view/rig/enemy/thinParts.ts`) refuses nodes that are not plain `TransformNode`s.
- `tools/perf.mjs` and `bench/sim-step.mjs` have fixed crowd mixes; a new kind is not in them until added, and adding it changes the bench hash.

Verify:

- `npm test -- tests/combat/director.test.ts tests/combat/enemies.test.ts tests/enemies-world.test.ts tests/director-world.test.ts tests/view-rigpool.test.ts`
- `npm run crowd-check` (attackers at once, gaps, share from behind the camera, per difficulty; `-- --flank` adds the flank bots)
- `npm run capture -- --screen en-imps,dr-crowd-normal,dr-court-normal --burst 8 --interval 10 --size 1280x720`
- Console: `__game.spawn("imp", 3)`, `__game.enemyAi("hard")`, `__game.previewEnemy("imp", "imp.claw", 10)`

## Slopes, collision and momentum

1. `src/sim/slope.ts`: `SLOPE` (`walkMax`, `climb`, `climbCap`, `steepDecay`, `slideMax`) and the pure rules `climbLimit`, `uphillScale`, `steepClamp`, `climbGate`.
2. `src/sim/player.ts`: `slopeRules` applies them (`climbRef` is the momentum reference), `stepUp` and `STEP` handle box steps, `integrate` drives the Havok controller and settles on the floor.
3. `src/sim/ground.ts`: the `Ground` interface (`floorAt`, `supportAt`, `restLift`, `pushOut`, `capsuleClear`, `normalAt`), `FieldGround`, `FLAT_GROUND`, `STEP_UP`.
4. `src/sim/fieldColliders.ts` and `src/sim/arenaColliders.ts` (`ignoreBodies`): the Havok side. `src/combat/reaction.ts` (`VictimBody`): knocked bodies, floor through `FloorFn`.

Gotchas:

- Two collision systems must agree. The hero is a Havok character controller plus `Ground`; enemies and thrown bodies are `Ground` math only. `tests/field-opus.test.ts` holds them together.
- Only the terrain obeys the slope rules (`onTerrain`). Walls, cliffs and every box are vertical faces or steps.
- Do not hand the controller a level velocity: `integrate` aims it along the ground because a level one lost speed on every slope and stopped him at 30 degrees (its comment explains).
- Fences are infinitely tall to bodies not on Havok but real height to the hero (`Solid.fence`, `capsule` in `pushOut`). `pushOut` needs `prev` so fast bodies cannot tunnel.
- `tests/helpers/rampWorld.ts` keeps its own copy of the `restLift` sampling from `capsuleLift`; change both.

Verify:

- `npm test -- tests/slopes-world.test.ts tests/field-floor.test.ts tests/field-opus.test.ts`
- `npm run capture -- --screen fd-hc-gate-run,fd-hc-hill-rush,fd-stair-run --burst 8 --interval 6 --size 1280x720`

## HUD

1. `.claude/skills/design-system/SKILL.md` first; it is the rule for any UI.
2. `src/hud/hudState.ts`: `HudState`, `createHudState`, `buildHudState`, `HudSource`. Reads the sim into plain data, no DOM.
3. `src/hud/hud.ts`: `Hud` builds the DOM once; `Hud.update` writes only what changed. Styles in `src/hud/hud.css`.
4. `src/hud/presets.ts`: `HUD_PRESETS` and `hudPreset`. Add new states here so captures can force them.
5. `src/game.ts`: calls `buildHudState` and `hud.update` once per render.
6. Tokens: `design/tokens.json`, rebuilt into `src/ui/tokens.css` by `node design/scripts/build.mjs`; `design/components.json`, `design/scheme.md`. Frame-data panel: `src/hud/framePanel.ts`, `src/hud/frameTimeline.ts`.

Gotchas:

- `src/ui/tokens.css` is generated: never edit it by hand.
- No layout reads per frame. One-shot motion is timed with the `dt` passed in (sim time), or paused captures stop being deterministic.
- `buildHudState` fills a reused `HudState` in place; keep new fields that way (it runs every render).
- A field the sim must supply goes on `HudSource`, which `World` has to satisfy.

Verify:

- `npm test -- tests/hud/hudState.test.ts`
- `node design/scripts/verify-design.mjs --summary` (fails on hard-coded colors, off-scale spacing, fonts, contrast)
- `npm run capture -- --screen hud-live,hud-rankup --burst 8 --interval 10 --size 1280x720`; fixed states: `hud-full-plaza`, all in `tools/screens/hud.json`
- Console: `__game.hudDemo("full")`

## Field and level geometry

1. `src/sim/terrain.ts`: the authored tables: `HILLS`, `VALLEY`, `GORGE`, `PADS`, `RAMPS`, `RUIN_WALLS`, `PILLARS`, `STAIRS`, `TOWER`, `SWORD`, `MOON_GATE`, `BRIDGE`, `ZONES`, `COURT`, `courtPieces`, `COURT_TRIM`, `courtTrim`. Height: `designHeight` into `HEIGHT_GRID`, read by `heightAt`.
2. `src/sim/ground.ts`: `buildSolids` turns the tables into `FIELD_SOLIDS`, `FIELD_SEALS` and `FIELD_TREES`. A new shape needs a `SolidKind`, and a look at `NO_PERCH` and `fence`.
3. `src/sim/fieldColliders.ts`: `buildTerrainMesh`, `buildFieldColliders`. Built from that same data; usually no edit.
4. `src/sim/fieldProps.ts`: `DOORS`, `PATHS`, `placeTrees`, `PROP_SEED`, `TREE_DRAW`, `PROP_IGNORES`, `clearOfRamps`.
5. `src/sim/zones.ts`: `ZoneSystem`, `SEAL`, `WAVE`, `ESCAPE_OUT`.
6. `src/view/field.ts`: `buildField` walks `FIELD_SOLIDS` and `FIELD_TREES`; `RAMP_CLEAR`. Art in `src/view/fieldArt.ts`. Arena: `ARENA_RADIUS` in `src/sim/arenaColliders.ts`, visuals in `src/view/arena.ts`.
7. Builder notes: `design/round11/field.md`.

Gotchas:

- Use `World.floorAt(x, z, y?)`; never assume y = 0.
- A sealed courtyard must take 2+ wall kicks to leave. Anything that could act as a step out (jambs, keystones) must be no perch; `tests/helpers/escapeProbe.ts` climbs it by brute force.
- What you see must be solid and the reverse: add the solid and the visual from one table. `tests/field-solid-dressing.test.ts`.
- Trees are placed by clearance from the solids (`placeTrees` from `solidClearance`), and trunks are solid, so moving a wall can move trees and with them the sim.
- Literal field coordinates live elsewhere and will not fail loudly: `tools/screens/field.json`, `FIELD` in `tests/camera-follow.test.ts`, `FIELD_CROWD` in `tools/perf.mjs`, the towerfoot courtyard in `bench/sim-step.mjs`. Re-check them after moving geometry.
- `DOORS` must stay in `FIELD_SEALS` order; `buildFieldColliders` throws `field seals out of sync` if the seal boxes do not match.
- A doorway on a slope needs a ramp (`RAMPS`): `tests/slopes-world.test.ts` runs through every doorway both ways against the flat-ground time.

Verify:

- `npm test -- tests/field-map.test.ts tests/field-opus.test.ts tests/field-solid-dressing.test.ts tests/field-zones.test.ts tests/slopes-world.test.ts`
- `npm run capture -- --screen fd-avenue,fd-ruins,fd-court-idle,fd-walltop --size 1280x720`; seals in motion: `fd-court-seal --burst 8 --interval 2`
- `npm run perf -- --scenario field,fieldcrowd`; console: `__game.gotoScene("field")`, `__game.zones()`

## Crowd performance (100+ enemies)

1. `perf/baseline.md` (budgets), `perf/baseline.json` (every metric with its command) and `perf/state.md` (PERF-011 to PERF-021: what was fixed, reverted and rejected, with numbers). Read them before proposing anything.
2. Measure first, see Verify.
3. Render side, which dominates: `src/view/rig/enemy/thinParts.ts` (`ThinCrowd.flush`, `ThinRig`), `src/view/rig/enemy/kit.ts` (`part`, `rigGlow`, `modelSkinPart`, `sharedSkin`), `src/view/rig/enemy/instanceFlash.ts`, `src/view/rig/targetRigs.ts` (`TargetRigs.sync`, `RIG_PREWARM`, `RIG_BUILDS_PER_FRAME`), `src/view/inkOutline.ts`, `src/view/shadowBox.ts`.
4. Sim side: `src/sim/world.ts` (`stepEnemies`, `offerSlots`, `impSlots`, `sense`, `separate`, `nearby`, `MAX_ENEMIES`, `MAX_SPAWN`), `src/sim/actors.ts` (`syncCollider`, `disableSync`), `src/sim/arenaColliders.ts` (`ignoreBodies`), the spatial hash in `src/sim/ground.ts` (`buildGrid`).

Gotchas:

- A sim performance change must keep the `bench:sim` hash of every count, arena and field. PERF-013 (enemy capsule filter) kept the hash until a merge, then broke it at 100 enemies in the field, and was reverted. Do not retry it without proving the controller sees the same contacts.
- Do not raise `RIG_PREWARM` to fix spawn freezes: PERF-019 rejected prewarming 150, because Babylon walks every pooled mesh each frame. Big waves build `RIG_BUILDS_PER_FRAME` rigs a frame instead.
- `tools/perf.mjs` retries runs on a busy machine and marks them CONTENDED; a number measured under load is not comparable. Use alternated rounds (`--ab`, or `--dist` against an older build).
- Budgets for `crowd100` and the sim at 150 are still PROPOSED in `perf/baseline.md`: report a miss, do not treat it as a regression.

Verify:

- `npm run bench:sim` and `npm run bench:sim -- --scene field`, compared before and after
- `npm run perf -- --scenario crowd100,crowd150,fieldcrowd100,fieldcrowd150`; a fresh wave: `npm run perf -- --scenario wave --runs 3`
- What a draw or pass costs: `npm run perf -- --scenario crowd150 --ab enemyskin,enemyglow,blobs,glow,shadows,outline --ab-rounds 3`
- `npm test -- tests/perf-crowd.test.ts tests/view-rigpool.test.ts`
- `npm run capture -- --screen cr-100,cr-150,cr-field-100 --size 1280x720`; hit flashes: `cr-hit --burst 10 --interval 2`
- Console: `__game.perf()`, `__game.rigStatus()`, `__game.spawnWave([["imp", 30, 0, -1]])`

## Add a capture screen for QA

1. `tools/screens/<area>.json`: add one key to the area's file (one file per area so parallel work does not collide; `tools/screens.json` holds only the first few):

   ```json
   "my-shot": {"look": "plaza", "camera": [0, 0.3], "setup": [{"call": "placePlayer", "args": [0, -3, 0]}], "script": [{"at": 0, "tap": ["attack"]}], "frames": 20}
   ```

2. Script steps: `parseScript` in `src/input/scriptInput.ts` (`at`, `move`, `press`, `release`, `tap`); action names: `ACTIONS` in `src/input/actions.ts`.
3. `setup` and `after` call `__game` functions by name: `src/debug/debugApi.ts`, plus `registerDebug` in `src/game.ts`, `src/view/view.ts` and `src/debugview/hitboxOverlay.ts`. Need a new state? Add a validated call there.
4. `tools/capture.mjs` is the runner, normally no edit. Its header documents the screen fields.

Gotchas:

- A screen without `frames` runs 30 frames, not until its script ends (`__game.runScript` alone would): a longer script is cut off silently.
- `scene` and `models` are page-load URL parameters; `setup` runs after load. Field screens need `"scene": "field"`.
- `after` runs before every shot of a burst, so use it for HUD or menu states that must hold.
- A name used in two files makes the run exit 2 (`defined twice`). The prefix names the file: `CODE_MAP.md` lists them under `tools/screens/`.
- Never run `npm run capture` bare while iterating: it shoots all 500+ screens at two sizes.
- Browser tools share a machine-wide lock: one headless Edge at a time, parallel runs wait.
- Scripted screens bypass the device layer, so they cannot test `src/input/keyboardMouse.ts`; use `npm run input-check`.

Verify:

- `npm run capture -- --screen my-shot --size 1280x720`, or `--burst 8 --interval 3` for motion. It writes qa/captures/ and a report with the sim snapshot and console errors; it exits non-zero on page errors.

## Add an input action or binding

1. `src/input/actions.ts`: `ACTIONS`.
2. `src/input/bindings.ts`: `DEFAULT_BINDINGS` (the compiler forces an entry), `PAD_BINDINGS` and `WHEEL_BINDINGS` (partial, it does not).
3. `src/ui/menus/bindingsView.ts`: `ACTION_LABELS`.
4. Read it where it acts, usually `src/sim/player.ts` (`input.pressed.rush`, `input.held.quickRun`).

Gotchas:

- Never bind Ctrl or Alt as hold modifiers (browser shortcuts). Right Shift stays unbound: `DEFAULT_BINDINGS` explains why.
- `parseScript` validates against `ACTIONS`, so scripts get the action for free, but only `npm run input-check` tests the real device path.

Verify:

- `npm test -- tests/controls-shift-run.test.ts tests/ui/menus.test.ts`, then `npm run input-check`

## Add a player setting

1. `src/core/settings.ts`: `Settings`, `DEFAULT_SETTINGS`, `RULES`. No version bump needed: `sanitizeSettings` gives missing keys their default.
2. `src/ui/menus/settingsApply.ts`: `applySettings` and `SettingsTargets`, when it reaches audio, the sim or input. `PinnedSettings` for page-only values.
3. `src/ui/menus/pauseMenu.ts`: `segRow`, `sliderRow`, `toggleRow`. UI rules as in the HUD recipe.
4. Optional URL override: `readLaunchOptions` in `src/core/params.ts` (validated).

Verify:

- `npm test -- tests/settings.test.ts tests/ui/menus.test.ts`
- `npm run capture -- --screen menu-difficulty-plaza --size 1280x720`; console: `__game.menu("sandbox", "Enemy AI difficulty")`

## Add or retune a sound

1. `src/audio/sfx.ts` (`SfxName`) and `src/audio/recipes.ts` (`RECIPES`; `level` is set from `npm run sfx-check` measurements, not by ear). Building blocks: `src/audio/synth.ts`.
2. `src/audio/eventSounds.ts`: `playEvents` is the only place that maps events to sounds. A new event goes in `GameEvent` (`src/combat/events.ts`).
3. Running and gliding: `FOOTFALL` in `src/sim/gait.ts`, `src/audio/footsteps.ts`, `src/audio/loops.ts`.

Gotchas:

- `BANDS` in `tools/sfx-check.mjs` lists impact and UI sounds by name; a new one is only loudness-checked against its band once listed there.

Verify:

- `npm test -- tests/audio-events.test.ts`, then `npm run sfx-check`; running sounds: `npm run step-log`
- By ear: `npm run dev`, then open <http://localhost:5190/tools/sfx-check.html>

## Elsewhere

- 3D model pipeline (contract, prompts, conversion, turntable): `design/models/README.md`.
- Scene lifetime and the in-page switch: `src/session.ts`, `switchScene` in `src/game.ts`, `World.dispose` / `carry` / `adopt` in `src/sim/world.ts`, `src/ui/status.ts` (the cover). Something new on the engine, in Havok or on `window` needs its dispose; something new the hero should keep goes in `CarryOver`. Verify: `tests/scene-switch.test.ts`, `npm run scene-check`.
- Character light per look: `src/view/charLight.ts`, `Look.character` in `src/view/looks.ts`, `npm run charlight-check`.
