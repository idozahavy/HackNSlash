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
- `src/sim/`: world, player controller (Havok character controller), lock-on, arena colliders, targets
- `src/view/`: stage (engine, lights, post), Twilight looks, arena visuals, rigs (primitive hero, dummies), camera rig
- `src/combat/`: pure combat rules and data (`types.ts` and `events.ts` are the shared contract; `moves/` holds move data)
- `src/audio/`: synthesized WebAudio SFX (`sfx.ts` API, `recipes.ts` sound design, `eventSounds.ts` event -> sound)
- `src/core/settings.ts`: validated player settings in localStorage (shake, sparks, hitstop, HUD layout, volume, mouse)
- `src/hud/`: combat HUD (`hudState.ts` reads the sim, `hud.ts` renders, `presets.ts` for captures), frame-data panel; `src/ui/`: fonts, generated `tokens.css`, area accent, `menus/` (pause menu, settings apply, binding list)
- `src/debugview/`: hitbox / hurtbox overlay (`__game.hitboxes(true)`), fed by `world.debugShapes()`
- `src/debug/debugApi.ts`: `window.__game` for tools (advance frames, run scripts, snapshot, set look/camera, perf, scene)
- `tests/`: Vitest; `tests/helpers/headlessWorld.ts` runs the real World on a NullEngine with Havok in Node
- `tools/capture.mjs` + `tools/screens.json`: named deterministic screens -> screenshots
- `design/`: decisions, ideas (parked), plan, mockups (`feel-lab.html`, published at https://claude.ai/artifact/9swCYYM2FL3JRtDLd6Pays)

## How to run

```
npm install
npm run dev          # http://localhost:5190, click the canvas to capture the mouse
```

URL parameters (all validated): `?look=plaza|neon|golden|eclipse`, `seed=<1-9 digits>`, `paused=1`, `debug=1`, `script=<JSON input timeline>`.

## How to test

```
npm test             # Vitest: core + headless World with Havok (determinism, movement, lock-on)
npm run lint         # tsc --noEmit (strict); also runs as part of npm run build
```

## How to verify

```
npm run capture                                   # all screens in tools/screens.json at 1600x900 + 1280x720
npm run capture -- --screen run --burst 8 --interval 3   # frame burst (motion)
npm run capture -- --screen lock --size 1920x1080
```

Writes `qa/captures/<screen>-<width>[-fNN].png` and `qa/captures/report.json` (sim snapshot, perf, console errors per screen); exits non-zero on page errors. It starts its own Vite server and drives the installed Microsoft Edge headless via playwright-core on the real GPU (ANGLE / D3D11; `BROWSER_GPU=swiftshader` for the CPU software path). Browser tools (capture, input-check, sfx-check) take a machine-wide lock: one headless Edge at a time, parallel runs wait.
Screens are deterministic: seed 1, paused, input from the screen's script. Add a screen by adding an entry to `tools/screens.json`.
```
npm run input-check                               # real (CDP) mouse + keyboard: pointer lock, G lock-on (RMB = heavy, must not lock), look while a button is held, chords, WASD
```

```
npm run sfx-check                                 # renders every synthesized sound offline in headless Edge -> qa/audio/*.wav + peak/RMS/length table; fails on silence or clipping
```

With `npm run dev` running, http://localhost:5190/tools/sfx-check.html is a listening page. Which event plays which sound: `src/audio/eventSounds.ts`.

Scripted screens bypass the device layer, so `input-check` is the check for anything in `src/input/keyboardMouse.ts`. Mouse buttons come from Pointer Events (`buttons` bitmask); Babylon's scene pointer handling is detached because it cancels `pointerdown`, which makes browsers drop mouse events while a button is held.

Combat screens live in `tools/screens/combat.json` (`cb-string`, `cb-finisher`, `cb-launch`, `cb-air`, `cb-plunge`, `cb-thrust`, `cb-throw`, `cb-lunge`, `cb-wave`): `npm run capture -- --screen cb-launch --burst 8 --interval 3`.

Mobility (round 8): X tap = dodge, hold while moving = Quick Run; Jump in the air = double jump, hold after it = glide; guard works in the air; wheel / right-stick flick switches the lock target; Q/R swap any time; perfect guard or a slash reflects enemy projectiles. `__game.equip("explosion")`, `__game.setSpells(["fire","ice","thunder","gravity"])`; screens `tools/screens/mobility.json` (`mo-*`, `reflect-*`); view previews `r8-*`, `lv-*` in `tools/screens/view.json`.

Arsenal: Q cycles melee weapons, R cycles guns, RMB = heavy attack, G = lock-on, Shoot = hold for auto fire (rocket launcher: hold = charge), hold Shift/Tab + 1-4 = magic/items, F = Trigger Surge, E = reaction command; screens `tools/screens/arsenal.json` (`ar-*`); `__game.giveMeter(1-10)`, `__game.resetSandbox()`.

Pause menu: Esc / Start / lost mouse capture (live play only); `__game.menu("controls"|"video"|"audio"|"hud"|"sandbox"|"closed")`, `__game.framePanel(true)`. Menu screens: `tools/screens/menus.json` (`menu-<tab>-<look>`, `frames-combo-<look>`). Enemy/arsenal visual screens: `tools/screens/view-enemies.json`, previews `pv-*` / `lv-*` in `tools/screens/view.json`.

HUD screens: `tools/screens/hud.json` (`hud-<preset>-<look>`, `hud-live`, `hud-rankup`); `__game.hudDemo("full"|"cells"|"deck-magic"|"deck-items"|"reaction"|"low-hp"|"sss"|"empty"|"error"|"live"|"hidden")`. Hitbox overlay screens: `tools/screens/debugview.json` (`dv-*`).

Enemy screens live in `tools/screens/enemies.json` (`en-imps`, `en-wisp`, `en-brute-block`, `en-brute-launch`, `en-gunner`, `en-perfect`).

Console: `__game.snapshot()`, `__game.camera()`, `__game.readout()`, `__game.style()`, `__game.resetDummies()`, `__game.placePlayer(x, z, yaw)`, `__game.spawn("imp"|"wisp"|"brute"|"gunner", 1-30, x?, z?)`, `__game.clearEnemies()`, `__game.setAi(false)`, `__game.hitboxes(true)`, `__game.frameData("blade.s1")`, `__game.setTimeScale(0.25)`, `__game.setHitstop(frames)`, `__game.enemyCounts()`, `__game.advance(60)`, `__game.runScript([{ "at": 0, "move": [0, 1] }], 60)`, `__game.perf()`, `__game.scene`.

Mockup: `design/mockups/feel-lab.html` (standalone, Babylon from jsDelivr), deterministic views via `?look=...&step=N&t=S`.

Art-direction sheets (2D SVG): figures are hand-drawn paths in `design/concepts/src/<kh|dmc|lowpoly|toy>.mjs`; `node design/concepts/build.mjs` writes `design/concepts/art-directions.html`, `node tools/concept-capture.mjs` screenshots it (`qa/captures/concept-<overview|kh|dmc|lowpoly|toy>.png`, full page at 1440 and 820, fails on horizontal scroll); `--zoom "#cast-kh" --frac x,y,w,h --scale 3 --out name` crops a region.

## How to profile

```
npm run perf                                   # real-GPU frame timing (CPU/GPU p50/p95, draws, phases) for empty/crowd/fx -> prof/perf/last.json
npm run perf -- --scenario crowd30,crowd60     # scaling; also spawn, startup, --ab <switches>, --profile, --dpr 2, --cpu-throttle 3
npm run bench:sim                              # headless sim step cost at 0/16/30 enemies
```

Budgets, tradeoffs and current numbers: `perf/baseline.md` (numbers in `perf/baseline.json`); audit: `perf/report.md`, `perf/state.md`. Regression check: `/perf-fix check`.

## How to deploy

Not decided yet (`npm run build` produces a static `dist/`).
