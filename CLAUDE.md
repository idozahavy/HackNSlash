# HackNSlash

Web hack-and-slash inspired by Devil May Cry 3/4/5 and Kingdom Hearts 1/2.
Stack: Babylon.js 9 + Havok physics + TypeScript + Vite. Keyboard + mouse first, gamepad supported.

## Working rules for this project

- **Every game idea or feature is a user decision.** Offer options (recommended first) and record the answer in `design/decisions.md` before building it.
- **`design/ideas.md` is a parked backlog.** Never implement anything listed there until the user explicitly says so. NieR: Automata mechanics need a full plain-language explanation first.
- `design/plan.md` holds the milestone-1 (combat sandbox) phases; keep it current.
- Combat rules (frame data, combos, damage, style meter) go in `src/combat/` as plain TypeScript with no Babylon imports, so they run headless in tests.
- The sim (`src/sim/`) never reads the view; the view (`src/view/`) never changes the sim. Randomness goes through `Rng` (seeded).
- Feel and fun beat load size: a ~30 s first load is acceptable.
- Never bind Ctrl or Alt as hold modifiers: Ctrl+W / Ctrl+1-8 / Alt+F are browser shortcuts a page cannot block outside fullscreen.

<!-- design-scheme:start -->
## Design system (HUD and menus)

Read `.claude/skills/design-system/SKILL.md` before any UI work. Tokens: `design/tokens.json` (source of truth) -> `src/ui/tokens.css` (generated); components: `design/components.json`; decisions: `design/scheme.md`; reference look: `design/references/chosen.html`. Rebuild with `node design/scripts/build.mjs`; check with `node design/scripts/verify-design.mjs --summary` (fails on hard-coded colors, off-scale spacing, fonts outside the scheme, contrast). Fonts: `@fontsource/big-shoulders-display` + `@fontsource/sofia-sans-condensed` (self-hosted via npm).
<!-- design-scheme:end -->

## Layout

- `src/core/`: fixed-step loop (60 Hz), seeded RNG, URL launch options (validated)
- `src/input/`: actions, default bindings, keyboard+mouse (pointer lock), gamepad, scripted input, input hub
- `src/sim/`: world, player controller (Havok character controller; wall kick + ledge grab via `wallSense.ts`), lock-on, arena / field colliders, targets; field scene (round 11 map, `design/round11/field.md`): `terrain.ts` (the authored map: hills, the dry valley, pads, the rim polygon, a 1 m height grid that `heightAt` and the Havok terrain share; ruins, landmarks (tower, Giant Sword, Moon Gate, bridge, colonnade, rampart), the 8 courtyard zones and their wall pieces), `zones.ts` (courtyard waves in two seeded parts, doorway seals the sim opens / closes), `ground.ts` (the one floor API, `World.floorAt(x, z, y?)`: use it, never assume y = 0; every solid incl. rim cliffs and seals, a spatial hash, fences), `fieldColliders.ts` (the Havok side, seal boxes moved in / out)
- `src/view/`: stage (engine, lights, shadows, post; `shadowBox.ts`: the field's sun shadow box, fixed size, follows the hero, texel-snapped), Twilight looks, `charLight.ts` (per-look character light: characters' own three lights, exposure, bloom guard; numbers in `Look.character`), arena + field visuals (`field.ts`, `fieldArt.ts`), rigs (primitive hero, dummies, `whipRig`, `scytheMesh`, per-weapon pose tracks `rig/*Anims.ts`), `fx/` (shockwave, spells, particles), camera rig
- `src/view/models/`: external 3D models (`public/models/<id>.glb`, design/models/README.md): `modelSet.ts` (preload before the View, `?models=`, refusal = one warning + primitives), `modelCheck.mjs` (the contract checker, shared with `npm run model-check`), `glb.ts` (bounds-checked GLB reader), `rebase.ts` (bakes the glTF X mirror, parts per joint + material), `modelMeshes.ts` (meshes / materials / anchors for the rigs); enemy parts go through `rig/enemy/modelParts.ts` (instanced per kind)
- `src/combat/`: pure combat rules and data (`types.ts` and `events.ts` are the shared contract; `moves/` = blade, gauntlets + `grapple.ts`, whip, scythe, enemies; `movesets.ts` `MELEE` = Q order; `guns.ts` `GUN_ORDER` = R order; `decks.ts` spells; `wells.ts` Gravity / Magnet clumps; `burst.ts` burst escape)
- `src/audio/`: synthesized WebAudio SFX (`sfx.ts` API, `recipes.ts` sound design, `eventSounds.ts` event -> sound, `footsteps.ts` + `loops.ts` running / gliding sounds; the gait clock is `src/sim/gait.ts`)
- `src/core/settings.ts`: validated player settings in localStorage (shake, sparks, hitstop, HUD layout, volume, mouse)
- `src/hud/`: combat HUD (`hudState.ts` reads the sim, `hud.ts` renders, `presets.ts` for captures), frame-data panel; `src/ui/`: fonts, generated `tokens.css`, area accent, `menus/` (pause menu, settings apply, binding list)
- `src/debugview/`: hitbox / hurtbox overlay (`__game.hitboxes(true)`), fed by `world.debugShapes()`
- `src/debug/debugApi.ts`: `window.__game` for tools (advance frames, run scripts, snapshot, set look/camera, perf, scene)
- `tests/`: Vitest; `tests/helpers/headlessWorld.ts` runs the real World on a NullEngine with Havok in Node
- `tools/capture.mjs` + `tools/screens.json` + `tools/screens/*.json`: named deterministic screens -> screenshots; `perf.mjs`, `input-check.mjs`, `sfx-check.mjs`, `step-log.mjs`, `concept-capture.mjs`
- `design/`: decisions, ideas (parked), plan, `round9/` (builder notes per feature; `confirm.md` = the open improvised choices), `round11/` (round 11 builder notes, e.g. `field.md`), `concepts/` (2D art-direction sheets), `models/` (drop-in 3D model contract: `contract.json`, ChatGPT prompts, reference skeletons), mockups (`feel-lab.html`, published at https://claude.ai/artifact/9swCYYM2FL3JRtDLd6Pays)

## How to run

```
npm install
npm run dev          # http://localhost:5190, click the canvas to capture the mouse
```

URL parameters (all validated): `?look=plaza|neon|golden|eclipse`, `scene=arena|field` (default arena), `seed=<1-9 digits>`, `paused=1`, `debug=1`, `script=<JSON input timeline>`, `models=on|off|fixtures` (external 3D models: `on` (default) = the files in `public/models/`, `off` = the built-in primitive rigs, `fixtures` = the test models in `design/models/fixtures/`, dev server only). Switching scene reloads the page: pause menu Sandbox tab "Scene" row, or `__game.gotoScene("field")` (no argument returns the current scene).

Controls (keyboard + mouse / gamepad): LMB attack (hold = charge) / X; RMB heavy / RB; G lock-on (wheel switches target) / R3: it stays armed across fights until G is pressed again (a dying target hops to the nearest live one; with none in range the HUD shows "Lock on searching", camera and hero go free, and the first enemy within 12 m and 60 degrees of the camera's view is locked by itself, never while hanging / shimmying / climbing; the wheel / flick then picks one as G does; tuning `LOCK` in `src/sim/lockon.ts`); Space jump / A; C or mouse back guard / LB; guard + heavy = burst escape (1 Trigger Surge bar; refused while staggered); X dodge / Quick Run / L3; Q melee cycle blade -> gauntlets -> whip -> scythe / D-pad right; R gun cycle pistols -> shotgun -> rocket -> spread / D-pad down; MMB or V shoot (hold = auto fire, rocket: hold = charge) / B; F Trigger Surge / D-pad up; E reaction / Y; hold Shift / Tab + 1-4 magic / items / LT / RT + face buttons; Esc pause / Start. Grapple (gauntlets, grab = lock + side + attack): attack toss, away + attack suplex, heavy giant swing, away + heavy sky toss, toward + heavy bowling, side + heavy ground slam, guard human shield, air grab + heavy piledriver. Whip (round 11): lock + toward / side + attack = Comet Lash (dash crack, also the far gap-closer) / Horizon Lash (wide sweep); lock + toward / side + heavy = Comet Tether (reel to it) / Dusk Snare (pull it in). Scythe: lock + side + attack = Horizon Reap (wide sweep), lock + side + heavy = Harvest Hook, s1 s2 (pause) attack = Orbit Reaper (orbits the lock target, else the hero). A heavy branches off every light step of every weapon. Field: Jump next to a wall in the air = wall kick (full lift every time); ledges grab automatically, the stick along the ledge shimmies, Jump climbs, guard / push away drops. Walking into a ruin courtyard starts its wave and seals its doorways until the wave (two parts) is cleared; climbing out over its walls resets the wave (its enemies vanish, the seals open).

## How to test

```
npm test             # Vitest: core + headless World with Havok (determinism, movement, lock-on)
npm run lint         # tsc --noEmit (strict); also runs as part of npm run build
```

`AGENTS.md` and `.agents/skills/` are generated copies of this file and `.claude/skills/` for other agent tools: after editing either, run `npm run agents-sync` (`-- --check` exits 1 when they drift).

## How to verify

```
npm run capture                                   # all screens in tools/screens.json at 1600x900 + 1280x720
npm run capture -- --screen run --burst 8 --interval 3   # frame burst (motion)
npm run capture -- --screen lock --size 1920x1080
```

Writes `qa/captures/<screen>-<width>[-fNN].png` and `qa/captures/report.json` (sim snapshot, perf, console errors per screen); exits non-zero on page errors. It starts its own Vite server and drives the installed Microsoft Edge headless via playwright-core on the real GPU (ANGLE / D3D11; `BROWSER_GPU=swiftshader` for the CPU software path). Browser tools (capture, input-check, sfx-check, step-log) take a machine-wide lock: one headless Edge at a time, parallel runs wait.
Screens are deterministic: seed 1, paused, input from the screen's script. Add a screen by adding an entry to `tools/screens.json`.
```
npm run input-check                               # real (CDP) mouse + keyboard: pointer lock, G lock-on (RMB = heavy, must not lock), look while a button is held, chords, WASD
```

```
npm run sfx-check                                 # renders every synthesized sound offline in headless Edge -> qa/audio/*.wav + peak/RMS/length table; fails on silence or clipping
npm run step-log                                  # running sounds vs the feet in the real game (arena + field; -- --scene field): qa/steps/<scene>-log.txt, -frames.tsv, -sheet.png
```

With `npm run dev` running, http://localhost:5190/tools/sfx-check.html is a listening page (incl. walk / run / Quick Run steps per surface and the glide / Quick Run wind loops). Which event plays which sound: `src/audio/eventSounds.ts`.

Running and gliding sounds: every number in `FOOTFALL` (`src/sim/gait.ts`). The sim's gait clock (`World.gait`) emits a `footstep` event per foot plant (stone / earth / metal from the level data) and the hero rig's legs swing to the same clock; `src/audio/footsteps.ts` maps steps to `stepStone` / `stepEarth` / `stepMetal` and steers the `glideWind` / `rushWind` loops (`src/audio/loops.ts`, `Sfx.loop`). sfx-check also lists `step-<surface>-<gait>` and the loops (4 dB under a slash and a dodge, plain and A-weighted; every step's 1-4 kHz band within 22 dB of a dodge's so it reads on laptop / phone speakers; click-free fades, nodes released, a hidden tab fades the loops out, a 60 s leak run) and writes `qa/audio/running-demo.wav`; every sound line now has `A` (A-weighted) and `1-4k` loudness. Trigger log: launch with `?debug=1` (console.debug lines `[sound] f<frame> ...` with the run-cycle phase) or `__game.stepLog(true)` then `__game.stepLog()`; `__game.heroBoots()` (boot soles), `__game.audioStats()` (live voices / loops / nodes). `npm run step-log` fails when a step fires in the air or with its boot off the floor, or the glide loop misses the glide.

Scripted screens bypass the device layer, so `input-check` is the check for anything in `src/input/keyboardMouse.ts`. Mouse buttons come from Pointer Events (`buttons` bitmask); Babylon's scene pointer handling is detached because it cancels `pointerdown`, which makes browsers drop mouse events while a button is held.

Combat screens live in `tools/screens/combat.json` (`cb-string`, `cb-finisher`, `cb-launch`, `cb-air`, `cb-plunge`, `cb-thrust`, `cb-throw`, `cb-lunge`, `cb-wave`): `npm run capture -- --screen cb-launch --burst 8 --interval 3`.

Mobility (round 8): X tap = dodge, hold while moving = Quick Run; Jump in the air = double jump, hold after it = glide; guard works in the air; wheel / right-stick flick switches the lock target; Q/R swap any time; perfect guard or a slash reflects enemy projectiles. `__game.equip("explosion")`, `__game.setSpells(["fire","ice","thunder","gravity"])`; screens `tools/screens/mobility.json` (`mo-*`, `reflect-*`); view previews `r8-*`, `lv-*` in `tools/screens/view.json`.

Arsenal (controls under "How to run"): screens `tools/screens/arsenal.json` (`ar-*`); `__game.giveMeter(1-10)`, `__game.resetSandbox()`, `__game.weapon("whip")` / `__game.setWeapon("scythe")` (melee weapon in hand, like Q).

Round 9 screens (all take `--burst 8 --interval 3 --size 1280x720` for motion; builder notes with every screen in `design/round9/<feature>.md`):
- `tools/screens/playtest.json` (`pt-*`: lock halo, pause-branch ready pose, Quick Run while locked): `npm run capture -- --screen pt-halo,pt-rush-lock`
- `tools/screens/heavies.json` (`hv-*`: H H H, L/H mixes, heavy launcher, air heavy, burst escape, splash): `npm run capture -- --screen hv-blade-hhh,hv-burst --burst 8 --interval 3`
- `tools/screens/magic.json` (`mg-*`: Gravity, Aero, Magnet, deck picker per look, empty slot): `npm run capture -- --screen mg-gravity --burst 8 --interval 5`, `--screen mg-picker-plaza`
- `tools/screens/guns.json` (`gn-*`: live shots, `gn-hud-<gun>` chip, `gn-pose-<gun>` holds; playtest 2 #14: held twin pistols firing R, L, R, L, each shot from its own barrel, from behind / above / the side `gn-burst-back`, `gn-burst-top`, `gn-burst-side` (`gn-burst-side-off`: models off), running `gn-burst-run`, through an air jump (no somersault with guns out) `gn-burst-airjump`, side views `gn-shotgun-side`, `gn-rocket-side`, `gn-spread-side`, the gunner's shot frame `gn-gunner-shot`, field: pistols fired against a ruin wall stop on its near face `gn-wall`): `npm run capture -- --screen gn-rocket-charged --burst 8 --interval 3`, `npm run capture -- --screen gn-burst-side,gn-burst-top --burst 10 --interval 1 --size 1280x720`. Shots leave the drawn muzzles: `GUN_BARRELS` / `PISTOL_BARRELS` in `src/combat/guns.ts` (and the gunner's `barrel` in `src/combat/moves/enemies.ts`) are measured on the rig's gun stance; `tests/gun-muzzles.test.ts` fails when a hold, the stance or the skeleton moves a muzzle off them (and prints the re-measured numbers); `tests/gun-parity.test.ts` holds the round-11 shotgun / spread damage at 2-6 m (seeded scenarios in `tests/helpers/gunParity.ts`) that the guns must still give
- `tools/screens/grapple.json` (`gr-*`: sky toss, giant swing, bowling, slam, shield, piledriver, aimed toss): `npm run capture -- --screen gr-swing,gr-shield --burst 8 --interval 7`
- `tools/screens/whip.json` (`wh-*`, 28 moves): `npm run capture -- --screen wh-string,wh-gather,wh-zip --burst 8 --interval 3`
- `tools/screens/scythe.json` (`sc-*`, 26 moves): `npm run capture -- --screen sc-hook,sc-throw,sc-hhh --burst 8 --interval 3`
- `tools/screens/field.json` (`fd-*`, screens take `"scene": "field"`; round 11 map): overviews `fd-overview-<look>`; landmarks `fd-avenue`, `fd-ruins`, `fd-sword`, `fd-moongate`, `fd-bridge`, `fd-rampart`, `fd-tower`; the edge `fd-edge`, `fd-edge-neon`; courtyards `fd-court-idle`, `fd-court-fight`, and in bursts `fd-court-seal` (gate drops), `fd-court-rubble` (arch caves in), `fd-court-open` (seals open), `fd-slam` (an imp slammed into a seal): `npm run capture -- --screen fd-court-seal,fd-slam --burst 8 --interval 2 --size 1280x720`; `fd-court-open --burst 8 --interval 6` (the whole opening), `fd-shimmy --burst 8 --interval 8`, `fd-tower-climb --burst 12 --interval 20` (the whole climb); sun shadows (playtest 2 #10, the box that follows the hero: `src/view/shadowBox.ts`, `tests/shadow-box.test.ts`, `tests/shadow-follow-view.test.ts`): `fd-shadow-towerfoot-<look>` (the playtest screenshot: once cut on a straight line), `fd-shadow-hollow-<look>` (once no character shadows at all), `fd-shadow-towerfoot-top` (the shadow area from 20 m up), `fd-shadow-open` (open ground), `fd-shadow-run --burst 8 --interval 3` (running down the colonnade: shimmer check): `npm run capture -- --screen fd-shadow-towerfoot-plaza,fd-shadow-hollow-plaza,fd-shadow-open --size 1280x720`

Round 11 combat + weapon visuals (builder notes and every self-made choice: `design/round11/combat.md`): `npm run capture -- --screen wh-lunge,wh-sweep,wh-chain,wh-chain-crack,sc-sweep,sc-throw-lock,sc-back,sc-back-front,mg-magnet-crush,mg-aero-pulse,mg-empty-press,mg-gravity-dummy --burst 8 --interval 3 --size 1280x720`. `tests/sweep-poses.test.ts` fails when a sweeping arc's direction and its pose disagree.

Camera follow (playtest-2 #8, `src/view/cameraRig.ts`): screens `tools/screens/camera.json`, no lock: `cam-field-toward` / `cam-field-rush` and `cam-arena-toward` / `cam-arena-rush` (running / Quick Run straight at the camera), `cam-field-strafe`, `cam-field-away`, `cam-court-toward` (a courtyard wall still pulls the camera in), `cam-arena-edge` (the hero at the arena's invisible ring wall, the camera outside it): `npm run capture -- --screen cam-field-toward,cam-arena-rush,cam-court-toward --burst 8 --interval 3 --size 1280x720`, with `lock`, `pt-rush-lock`, `fd-court-fight` for lock-on and courtyards. `tests/camera-follow.test.ts` drives the real rig headless next to the World (`tests/helpers/cameraProbe.ts`: per frame camera-to-chest, the hero's size and feet on screen, the lock target across the screen; speeds up to 18 m/s).

Round 9 console: `__game.gotoScene("arena"|"field")`, `__game.setCameraDistance(1-120)`, `__game.setSpells(["fire", null, "thunder", "aero"])` (null = empty slot), `__game.spellPicker(0-3)`, `__game.hudDemo("deck-magic-empty")`, `__game.previewGuns(charge, "pistols"|"shotgun"|"rocket"|"spread")`, `__game.previewWeapon("whip"|"scythe")`, `__game.previewMove("scythe.reap", 20)`, `__game.frameData("burst.escape")` / `("gauntlets.giantSwing")` / `("whip.gather")` / `("scythe.hook")`; sim state: `world.zones.zones[i].state`, snapshot `pulls` / `reel` / `zones`, `World.fields` (active wells / Aero). Round 11 field: `__game.zones()` (state, wave part, seal shut values per courtyard), `__game.knock(id, vx, vy, vz)` (knocks an enemy, e.g. into a seal).

Pause menu: Esc / Start / lost mouse capture (live play only); `__game.menu("controls"|"video"|"audio"|"hud"|"abilities"|"spells"|"sandbox"|"closed")`, `__game.framePanel(true)`. Menu screens: `tools/screens/menus.json` (`menu-<tab>-<look>`, `frames-combo-<look>`). Enemy/arsenal visual screens: `tools/screens/view-enemies.json`, previews `pv-*` / `lv-*` in `tools/screens/view.json`.

Style meter (playtest 2 #2, option A "DMC drain": the meter drains even while hitting, 12-use variety memory in which every weapon's openers and first branches share one entry, each command gesture across weapons one entry and the reaction commands one (`src/combat/styleKeys.ts`, derived from the combo graphs), crowd share, kill bonus (splash kills too), a hit costs two ranks (a blocked hit nothing), a points band around each threshold against letter flicker and cut slams, a quiet regain instead of a replayed slam, variety gates (user decision: SS needs 3 move categories and SSS 4 plus 2 melee weapons among the last 12 s of moves, else the gauge stops at 95% of the rank below; categories light / heavy / air / command / gun / magic / reaction in `styleKeys.ts`); rules and tuning notes in `src/combat/style.ts`): `tests/style-budget.test.ts` runs scripted bots (`tests/helpers/styleBots.ts`) in the headless World (mashing on 5 imps stays below S; random L / H / Q / E / gun mashing, unlocked or locked with a random stick, over several seeds tops out at S and sits at or below A; L + Q weapon cycling tops out at S; one weapon reaches SS, never SSS; two weapons reach SSS within 25 s, all weapons within 30 s; a hit at SSS lands at S; good play never shows a rank with an empty gauge or replays a slam); `tests/style-world.test.ts` (blocked hits, Aero ticks, splash kills). `npm run style-table` prints the full bot table (seconds to each rank, SSS share, sits / max rank, points/s, Surge/min, letter changes and blinks per minute, quiet regains / slams, empty-gauge frames, hit recovery) to `qa/style/table.txt`; `-- --only rand,casual`, `-- --rules "{\"bandSeconds\":0.5}" --tag try` (tuning override for one run). HUD check: `npm run capture -- --screen hud-live,hud-rankup --burst 8 --interval 10 --size 1280x720`.

HUD screens: `tools/screens/hud.json` (`hud-<preset>-<look>`, `hud-live`, `hud-rankup`); `__game.hudDemo("full"|"cells"|"deck-magic"|"deck-magic-empty"|"deck-items"|"reaction"|"low-hp"|"sss"|"empty"|"error"|"lock-armed"|"live"|"hidden")`. Hitbox overlay screens: `tools/screens/debugview.json` (`dv-*`).

Lock-on armed across fights (playtest 2): screens `tools/screens/lock.json`: `lock-armed` (locked fight -> the last imp dies -> the armed line, free camera, the hero runs unlocked), `lock-reacquire` (armed, an imp walks in from 17 m -> locked at 12 m), `lock-armed-enemy` (armed, the enemy bar on an unlocked imp knocked far away: hollow lock mark), `lock-armed-hud`, `lock-armed-hud-golden`, `lock-armed-hud-eclipse` (the armed HUD line): `npm run capture -- --screen lock-armed,lock-reacquire --burst 8 --interval 10 --size 1280x720`. Tests: `tests/lock-armed.test.ts`; snapshot `lockArmed`.

Enemy screens live in `tools/screens/enemies.json` (`en-imps`, `en-wisp`, `en-brute-block`, `en-brute-launch`, `en-gunner`, `en-perfect`, `en-brute-back`: s1 s2 into a brute's back, side view; `--burst 8 --interval 4 --size 1280x720` = the hits (it lurches forward, no snap round), `--interval 16` = its slow stomp round to the hero and the bash that follows). Enemies keep their facing when hit and turn back at their own `turnRate` (only training dummies face each hit); the brute attacks only within `AI.brute.attackCone` (30 deg) of facing the hero.

External 3D models (design/models/README.md): screens `tools/screens/models.json` (`md-*`, all with `"models": "fixtures"`: hero back / front (with `-off` primitive twins and `-golden` / `-neon` looks), `md-blade-string`, `md-gauntlets`, `md-scythe`, `md-throw`, `md-scythe-throw`, `md-pistols`, `md-shotgun`, `md-imp(-claw)`, `md-wisp`, `md-brute(-bash)`, `md-gunner(-aim)`, `md-crowd`, `md-dummy`): `npm run capture -- --screen md-blade-string,md-gauntlets --burst 8 --interval 3 --size 1280x720`. A screen's `"models"` is a launch param; the capture fails when a fixture falls back to a primitive and `report.json` lists the model status. Fixtures: `npm run model-fixtures` (regenerate + check), `npm run model-check -- design/models/fixtures/hero.glb`. Console: `__game.models()` (loaded / failed + reason / absent). Perf with models: `npm run perf -- --scenario crowd30,crowd60 --models fixtures` (vs `--models off`).

Character light (round 10, per look; `src/view/charLight.ts`, numbers in `Look.character` in `src/view/looks.ts`): characters (hero + weapons, enemies, dummies) take only their own hemi / sun / camera-side key, a per-group exposure, a saturation pull-back and a bloom guard; every other light skips them (`CHAR_LAYER`). Screens `tools/screens/charlight.json` (`cl-<hero|enemies|dummy>-<front|back>-<plaza|neon|golden|eclipse>`, real models): `npm run capture -- --screen cl-hero-front-plaza,cl-enemies-back-neon --size 1280x720`. Numbers: `npm run charlight-check` (all 24; `-- --look plaza --subject hero-front,hero-back`, `--ablate` adds what each light contributes, `--step 2` catches thin parts such as the brass trim, `--save <dir>` keeps the display / linear shots, `--json <file>`) prints per character material the displayed median colour vs the contract colour (CIE76 dE), linear luminance and the share of its pixels over the look's bloom threshold (must stay 0%). Environment-only check after a character-light change: `npm run capture -- --screen lock,neon,golden,eclipse` before / after, only the characters may differ.

Image-to-3D conversion (Blender 4.2+, `BLENDER` or PATH or the default install): `npm run model-convert -- --id hero --in <tool export .glb/.obj/.fbx> --preview` writes `public/models/<id>.glb` only when it passes the contract check, plus `<id>.preview-{front,side,threequarter,parts}.png`; `npm run model-convert -- --selftest` (~5 min; `all` adds the other 11 models and a fused hero, ~15 min) converts T/A-pose image-to-3D-like inputs made from the v1 hero, imp and scythe back and scores them (files in `qa/model-convert/`); rules per model in `tools/model-convert/rules.mjs`, workflow and `--colors` in design/models/README.md "From an image-to-3D tool"; in-game look at what is in `public/models/`: `npm run capture -- --screen md-live-hero,md-live-imp,md-live-scythe`.

Console: `__game.snapshot()`, `__game.camera()`, `__game.readout()`, `__game.style()`, `__game.resetDummies()`, `__game.placePlayer(x, z, yaw)`, `__game.spawn("imp"|"wisp"|"brute"|"gunner", 1-30, x?, z?)`, `__game.clearEnemies()`, `__game.setAi(false)`, `__game.hitboxes(true)`, `__game.frameData("blade.s1")`, `__game.setTimeScale(0.25)`, `__game.setHitstop(frames)`, `__game.enemyCounts()`, `__game.advance(60)`, `__game.runScript([{ "at": 0, "move": [0, 1] }], 60)`, `__game.perf()`, `__game.scene`.

Mockup: `design/mockups/feel-lab.html` (standalone, Babylon from jsDelivr), deterministic views via `?look=...&step=N&t=S`.

Art direction: chosen = DMC meets vinyl toy, anime feel (FMA 3D look), 16-17-year-olds. 3D models come from ChatGPT (user decision) through a drop-in contract: `design/models/README.md` (rules), `design/models/contract.json` (source of truth: node names, parents, translations in glTF file space with the character's right at -X, materials, budgets, size boxes), `design/models/prompts/<id>.md` (one self-contained prompt per model, with a Python self-check), `design/models/reference/<id>.reference.glb` (skeleton with placeholders, attach it in ChatGPT). Delivered files go to `public/models/<id>.glb` and the game uses them on the next page load (no conversion; a file failing the contract is refused with one console warning and the primitive rig stays; `src/view/models/`). `npm run model-check` checks every present file (or `-- path.glb [--as hero]`); `npm run model-prompts` regenerates prompts + references after editing the contract; `npm run model-fixtures` regenerates the test models; `npm run model-densify -- --dir public/models <out> 1` makes 4x-triangle stress copies for budget checks (numbers in `perf/baseline.md`); triangle budgets are min-max per model (min = quality floor: prompts fail under it, model-check warns, the game loads anyway); `tests/model-contract.test.ts` covers the checker, `tests/models-contract-sync.test.ts` fails when the contract drifts from the rigs, `tests/models-load.test.ts` loads the fixtures into a headless View. The contract mirrors the procedural rigs: change both together. The earlier four-direction sheets (2D SVG, rejected as not polished): figures are hand-drawn paths in `design/concepts/src/<kh|dmc|lowpoly|toy>.mjs`; `node design/concepts/build.mjs` writes `design/concepts/art-directions.html`, `node tools/concept-capture.mjs` screenshots it (`qa/captures/concept-<overview|kh|dmc|lowpoly|toy>.png`, full page at 1440 and 820, fails on horizontal scroll); `--zoom "#cast-kh" --frac x,y,w,h --scale 3 --out name` crops a region.

## How to profile

```
npm run perf                                   # real-GPU frame timing (CPU/GPU p50/p95, draws, phases) for empty/crowd/fx -> prof/perf/last.json
npm run perf -- --scenario crowd30,crowd60     # scaling; also spawn, startup, --ab <switches>, --profile, --dpr 2, --cpu-throttle 3
npm run perf -- --scenario field,fieldcrowd     # field scene idle / a sealed courtyard with 30 enemies
npm run perf -- --scenario crowd30,crowd30whip  # crowd30 with the whip; any scenario: --weapon scythe (melee weapon in hand)
npm run perf -- --scenario crowd30,crowd60 --models fixtures   # with the external-model test fixtures (--models off = primitives)
npm run bench:sim                              # headless sim step cost at 0/16/30 enemies
```

Budgets, tradeoffs and current numbers: `perf/baseline.md` (numbers in `perf/baseline.json`); audit: `perf/report.md`, `perf/state.md`. Regression check: `/perf-fix check`.

## How to deploy

Not decided yet (`npm run build` produces a static `dist/`).
