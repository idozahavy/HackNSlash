# Build plan: combat sandbox (milestone 1)

Scope comes from `decisions.md` rounds 1-4b. Parked ideas in `ideas.md` are out of scope.

## Architecture

- **Babylon.js 9 + Havok + TypeScript + Vite.** HUD and menus are HTML/CSS over the canvas.
- **Fixed-step simulation at 60 Hz**, rendering interpolated. Hitstop, slow-mo and pause act on sim time. A seeded RNG keeps runs reproducible.
- **`src/combat/` is pure TypeScript** (no Babylon imports): move data (frames, hitboxes, damage, launch, cancel windows), combo graph (hybrid input: mash strings, pause branches, lock + direction commands, air variants), damage + guard/perfect guard, style meter, surge meter, spells/items. Unit-tested headless with Vitest.
- **`src/sim/`** owns entities and runs the combat rules each step; Havok character controllers handle movement against the arena. Juggle physics (launch, float, slam) is custom so it stays controllable.
- **`src/view/`** draws the sim: primitive hero/enemy rigs with procedural poses (from the Feel Lab), VFX, camera rig, lighting presets. The view never changes sim state, so the rig can later be swapped for skinned models.
- **`src/input/`** maps keyboard + mouse (first) and gamepad to actions; a script player feeds recorded actions for tests and captures.
- **`src/debug/`**: `window.__game` exposes state dumps, stepping N frames, seeds, spawns and scripted input for tooling.

## Phases

1. **Scaffold + tooling + first slice**: Vite/TS project, fixed-step loop, debug API, capture tool (`npm run capture`), Twilight Plaza arena, primitive hero running with a Havok character controller, orbit camera, toggle lock-on + soft target.
2. **Combat core**: the 17-move blade set (round 5a) through the combo graph, hitbox/hurtbox overlap, damage, hit reactions with DMC-style air hang and float budget, style meter (D Dusk .. SSS Sunset Sky Shatter; rank scales surge gain), surge meter data (`SurgeDef`), projectiles (sword throw, shockwave), shake (150% default) and sparks settings, reactive training dummies, combo/damage readout data. Attack pose tracks, slash trails, sparks, hit flashes. Synthesized SFX engine.
3. **Enemies + defense**: imp swarm, wisp flyer, shield brute, gunner with simple AI and telegraphs; guard + perfect guard (stagger by default; the Counter reaction arrives with the reaction system in phase 4); player damage, style rank drop when hurt.
4. **Arsenal + HUD**: gauntlets (fast fists + grapple), twin pistols (charged piercing shot), weapon swap, dual shortcut decks (Shift magic, Tab items), Trigger Surge (DT classic), reaction commands on E (incl. Counter after a perfect guard), HUD from `design/scheme.md` (Stack health, Cells option, style rank, decks, reaction prompt, lock plate, readout panel), SFX wired to events.
5. **Sandbox tools + polish**: spawn menu, hitbox/frame-data view, settings menu, per-area lighting presets, perf baseline (`perf/`), playtest.

Status (2026-09-26): phases 1-5 done, including the first hands-on playtest (`playtest-1.md`). Decision round 8 (KH mobility: lock switching, magnetism, high + double jump, glide, Quick Run, dodge + perfect dodge, air guard, swap any time, projectile parry, Gravity + spell loadout, Explosion ability with AP) is built on top. Perf fix rounds 1-2 are closed (`perf/state.md`). Round 9 phases 6-10 are done and merged; phase 11: the hero concept sheet in the chosen direction is being drawn.

## Round 9 build phases (from playtest 1, decisions round 9)

6. **Playtest fixes + controls**: lock-on halo depth, pause-branch ready pose, Quick Run faces the run direction, RMB heavy / G lock bindings, Q melee cycle / R gun cycle, pistols auto-fire, magic deck popup picker with None.
   Done: all built (`pt-*` screens, input-check covers RMB heavy / G lock).
7. **Heavy strings + crowd control**: heavy string (L/H mixes, 360 sweep ender) for blade and gauntlets, nearby-stagger on heavies and finishers, burst escape, Gravity pull ball, Aero and Magnet spells.
   Done, with an Opus audit + feel pass (impact stop, burst hitstun break, well fixes): `round9/heavies.md`, `round9/magic.md`.
8. **Guns + grapple**: shotgun, rocket launcher (hold charges), spread burst; sky toss, giant swing, human shield / bowling, air piledriver + ground slam, aimed throws.
   Done, with an Opus pass (per-gun holds, recoil, muzzle / explosion effects): `round9/guns.md`, `round9/grapple.md`.
9. **Whip + scythe**: big crowd-control sets with heavy strings.
   Done: whip 28 moves (pulls, reels, group snap), scythe 26 moves (hook-and-drag, orbiting throw, sweeping arcs): `round9/whip.md`, `round9/scythe.md`.
10. **Free roam**: open field + ruins scene, encounter zones, wall kick-jump, ledge grab / hang / climb.
   Done, with an Opus pass (one floor API, climbable tower, field art, `fieldcrowd` perf); ledge shimmy not built (optional): `round9/field.md`.
11. **Art direction**: 2D SVG concept sheets first (`concepts/art-directions.html`, 4 directions); 3D only after the user approves one (the 3D `mockups/art-lab.html` pass was rejected).
   2D sheets for 4 directions were "not polished enough"; the user chose **DMC meets vinyl toy, anime feel (Fullmetal Alchemist 3D look), for 16-17-year-olds**. In progress: one polished hero sheet (`concepts/hero.html`), then the cast; 3D after approval.

Open round 9 choices for the user: `round9/confirm.md`.

Work split (parallel agents, one owner per folder): combat rules + sim (`src/combat`, `src/sim`), view (`src/view`), audio (`src/audio`), HUD (`src/hud`, after the scheme). The lead owns contracts (`src/combat/types.ts`, `src/combat/events.ts`), wiring (`src/game.ts`, `src/main.ts`), tools and docs.

## Default keyboard + mouse bindings (rebindable)

| Action | Key |
|--------|-----|
| Move | WASD |
| Camera | Mouse |
| Attack | LMB (hold = charge) |
| Heavy attack | RMB (guard + RMB = burst escape) |
| Lock-on toggle | G (wheel switches target) |
| Jump | Space |
| Shoot | MMB (or V), hold = auto fire |
| Guard | C (or mouse back button) |
| Melee weapon cycle | Q |
| Gun cycle | R |
| Trigger Surge | F |
| Reaction command | E |
| Magic deck | Hold Shift + 1-4 |
| Items deck | Hold Tab + 1-4 (or mouse forward button) |
| Pause / settings | Esc |

Changed from the decision round (confirmed in round 4c): the items deck was "hold Ctrl", but holding Ctrl while moving with W is Ctrl+W, which closes the browser tab, and Ctrl+1-4 switches tabs; pages cannot block these outside fullscreen. Alt is out for the same reason (Alt+F opens the browser menu).
