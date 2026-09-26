# Field scene (round 9 phase 10, free-roam + encounter zones + wall mobility)

Built by the field-scene builder agent, parallel to heavy attacks/burst escape, magic, and guns. Source
for the mechanics: `design/decisions.md` Round 9 rows "Free-roam scene", "Free-roam enemies", "Wall jumps
/ hangs". This file lists every choice made without a fresh user decision (per "every game feature is a
user decision", these are the *filled-in details* of a decision the user already made, not new features)
so they can be confirmed or revised, plus the doc material for the top-level "How to run/verify/profile"
sections (added here, not to CLAUDE.md, per this task's brief).

## 1. Choices to confirm

- **Field size and bounds**: 200 x 200 m, soft-bounded by a tall invisible ring at radius 90 m (a
  circle inscribed in the square, so the corners are never reachable — simpler than a square bound and
  matches the arena's existing circular-bound pattern). `src/sim/terrain.ts` `FIELD_SIZE` / `FIELD_BOUNDS`.
- **Terrain shape**: procedural, not hand-sculpted — a sum of a few sine/cosine waves (rolling hills,
  amplitude ~2-4 m) plus one steeper rise band north-east of spawn, plus a dry riverbed (a shallow trough
  along a fixed diagonal line, depth ~2.4 m, width ~8.5 m). Pure function `heightAt(x, z)`, no randomness,
  so the sim, the view and the tests all agree exactly. Picking a *procedural* terrain over a hand-authored
  heightmap was my call to keep the deliverable self-contained (no external heightmap asset/tool); if the
  user wants a specific silhouette (a named landmark, a particular sightline), it should be re-authored.
- **Ruins layout**: hand-placed (not random) so it is easy to reason about and re-tune — 12 wall segments
  (heights 2.3-6 m; two facing pairs ~2.6 m apart near spawn are the wall-kick corridors), a 6-pillar
  colonnade, a 9-step collapsed stair up to a wall-walk on one tall wall, and one tower (18 m, a square
  shaft with 5 ledge collars + a top platform) at (42, -30). Exact coordinates: `src/sim/terrain.ts`.
- **Encounter zones**: 5 zones (`ZONES` in terrain.ts), radius 7-7.5 m, spread across the field away from
  spawn. A wave is 2-3 imps + 1 wisp + 1 brute + a 60% chance of 1 gunner (`src/sim/zones.ts` `rollWave`),
  drawn from the world's seeded Rng — deterministic per seed, varies zone to zone within a run. The
  **barrier** is implemented as a position clamp (like the arena's own soft bound), not a physical Havok
  wall: while a zone is active, the hero's x/z is pulled back inside the radius every step
  (`World.stepZones` / `ZoneSystem.clampInto`). This was the pragmatic choice over spawning/toggling real
  colliders per zone (simpler, no collider-enable edge cases, same visual result with the barrier shell
  drawn in the view). The view draws a ground sigil ring (idle: dim accent; active: bright + pulsing;
  cleared: muted grey-green) plus 5 standing stones and a translucent barrier cylinder shown only while
  active.
- **No training dummies in the field**: the arena's 3 fixed dummies are a sandbox-training fixture; the
  field is free-roam, so `World` skips them there. The spawn menu / `__game.spawn` still work anywhere.
- **Wall kick-jump**: pressing Jump in the air raycasts up to 0.9 m in the direction of travel (or facing,
  if nearly still); a hit within range and roughly vertical (`|normal.y| < 0.5`) kicks the hero away from
  the wall at 6 m/s horizontal + 9.5 m/s up, restores no air-jump budget, and has a 10-frame cooldown so
  the *same* wall cannot be re-kicked instantly (a different, close wall can — the two-wall chain). Numbers
  are my tuning pass (`WALL_KICK` in `src/sim/player.ts`); not separately play-tested for feel beyond the
  headless test's "gains height, pushes away" check.
- **Ledge grab / hang / climb**: automatic (no button) whenever airborne, not mid-move, and a forward probe
  finds a roughly vertical face with a downward probe finding its top within reach (0.7-2.5 m above the
  feet). Holding is a still `"hang"` pose; Jump climbs (an 18-frame eased root motion onto the ledge);
  guarding or pushing away from the wall drops. **Shimmying was left unimplemented** (the decision text
  marks it optional) — flagged as a gap below.
- **Wall detection excludes live targets**: both mechanics raycast the same static Havok world the
  character controller walks on (terrain, ruin walls, the training arena's own ring — the raycast is not
  scene-gated, so it works in the arena too, as asked), but explicitly reject a hit that lands on a live
  dummy/enemy capsule (checked against `ctx.targets`), so standing next to a dummy in the arena cannot be
  mistaken for a wall. This was necessary to keep the existing arena mobility tests from becoming flaky.
- **Camera obstruction pull-in**: gated to the field scene only. The same raycast pulls the orbit distance
  in smoothly when it would put the camera through terrain or a wall. It is **not** enabled on the arena
  (its captures and feel were already tuned without it, and it would also react to the training dummies'
  capsules, an unrequested behavior change).
- **Scene switch**: `?scene=arena|field` URL param (default arena), `__game.gotoScene("field")` (reloads —
  a scene switch rebuilds the whole physics world, so an in-place switch was out of scope), and a
  Sandbox-tab "Scene" row in the pause menu (same reload). `__game.scene` (no parentheses) still means the
  live Babylon `Scene` object, as documented elsewhere, so the new call is named `gotoScene`, not `scene`.

## 2. Known gaps / follow-ups

- **Ledge shimmy** not implemented (decision text: optional).
- **Enemy bodies on slopes**: `VictimBody.step` now takes a local floor height (`heightAt` in the field),
  so a knocked-down enemy lands on the terrain under it rather than at world y = 0. A *held* victim
  (grabbed, thrown) and reaction-command warps still assume the hero's own y is close enough — fine on the
  field's gentle slopes, could look slightly off on a steep one.
- **Tower climb pacing** is untested beyond the mechanics themselves (wall-kick height gain, ledge grab +
  climb both have headless tests). Reaching every collar in one continuous ascent needs a real playtest
  pass to confirm the timing feels right; the numbers are a first guess.
- **perf**: only one field scenario (`field`, idle) is in the budgeted set; a field scenario with an active
  zone wave (comparable to the arena's `crowd`) was not added, to keep scope controlled. See `perf/` below.

## 3. Docs (for the top-level "How to run / verify / profile" sections)

**How to run** — add to the URL parameters list:
```
scene=arena|field   (default arena)
```
`__game.gotoScene("field")` reloads onto the field (or `"arena"` back); `__game.scene` is unchanged (the
live Babylon Scene object). Pause menu: Sandbox tab, "Scene" row (Arena / Field), also a reload.

**How to verify** — field screens live in `tools/screens/field.json` (`fd-*`):
```
npm run capture -- --screen fd-overview,fd-ruins,fd-tower,fd-zone-idle,fd-zone-fight
npm run capture -- --screen fd-walljump --burst 8 --interval 4
npm run capture -- --screen fd-ledge --burst 8 --interval 4
```
`fd-overview` has a look variant per Twilight preset (`fd-overview-neon/golden/eclipse`). `capture.mjs`
screens take an optional `"scene"` key (arena | field) alongside `"look"`; `__game.setCameraDistance(m)`
(1-120) is a new debug call the field screens use for wider establishing shots (the orbit camera has no
other way to pull back for a screenshot).

Console: `__game.gotoScene("arena"|"field")`, `__game.setCameraDistance(m)`. Field layout data (terrain
height, ruin walls, the tower, the 5 zones) is in `src/sim/terrain.ts`; `World.zones` (live) /
`world.zones.zones[i].state` ("idle"|"active"|"cleared") for sandbox inspection.

**How to profile** — one budgeted scenario:
```
npm run perf -- --scenario field       # field scene idle: hero on the terrain near the ruins, no enemies
```
Measured (this session, machine busy with other parallel work the whole time -- 4 of 6 attempts
CONTENDED and dropped, 2 clean runs kept): CPU p95 3.46 ms, GPU p95 4.65 ms, both against the 16.7 ms
budget (~20-28% of it), 210 draw calls. Full numbers: `perf/baseline.json` (`frame_cpu_p95_field`,
`frame_gpu_p95_field`), table in `perf/baseline.md`. No field-with-a-crowd scenario was added (out of
scope for this pass, see "Known gaps" above) -- only the idle field scene is budgeted.

## 4. Opus pass (quality review, same round)

### Bugs fixed (tests in `tests/field-opus.test.ts`; the three marked * were run red against the pre-pass code first)

- *A hit (or a knockout) while hanging froze the hero in the hang with the reaction never stepped: a hit now knocks him off the ledge and the flinch / knockdown plays out (`Player.letGo` from `interruptAll`).
- Dropping off a ledge (guard / push away) re-grabbed it a few frames later on the way down: 20-frame re-grab lockout (`LEDGE.regrab`).
- Ledge detection used one probe at 1.25 m: thin ledges (a slab, a roof edge) were only found when that probe happened to line up, and a probe that started inside a taller wall could "find" a floor behind it (Havok rays that start inside a box pass through it). Now four hand-height probes plus an open-air check above the found top.
- The climb lerped straight through the ledge corner and always ended 0.45 m past the face, inside the shaft behind a shallow shelf: up-then-over path, and the end point is probed onto the ledge top (up to 0.85 m in).
- Wall kicks could climb any wall forever (full lift on every kick off the same wall): the same wall again in one airtime keeps 60 % of the previous lift (`WALL_KICK.sameWallDecay`); alternating walls or landing restore it. Kicks also accept the wall the stick pushes toward or the hero faces, not only the travel direction.
- *Walking enemies kept their spawn height: on the field they floated over valleys and sank into hills (only airborne bodies used the floor). `VictimBody` now follows the floor, falls off drops over 0.6 m, and fliers keep their hover height over the terrain.
- Enemies walked through every ruin wall, pillar and the tower (they are not Havok bodies): pushed out of FIELD_SOLIDS each step (`Ground.pushOut`); spawns too (a zone wave spawned inside the hollow's wall).
- *A sandbox reset (or the spawn menu's clear) inside a zone restarted its wave on the next step, and a clear mid-wave marked the zone "cleared". Zones now arm only after the hero walks out; a clear aborts the wave back to idle.
- A wave that could not spawn (enemy cap reached) left an active barrier with nothing to kill: the hero was trapped for good. No ambush now when nothing spawns.
- A knocked-away gunner could end up outside the barrier, out of reach: a wave's enemies are held inside it like the hero.
- A wave's groups (wisp, brute, gunner) all spawned stacked on the zone centre: each group gets its own spot round the zone.
- Wall kick / ledge / camera raycasts also hit enemy and dummy capsules (the camera zoomed in whenever an enemy walked behind the hero; the builder's `hitsTarget` workaround only covered the hero's own probes): target capsules sit on `BODY_LAYER` and `castRay` skips it.
- Wall bases at the centre's terrain height left the downhill end of long walls floating by up to about 1 m: every box sinks to under its lowest corner (`baseUnder`).
- The wall walk was a visual-only 16 m plank sticking out across the rampart (no collider): now a real slab along the wall top. The stair's overlapping boxes z-fought (striped faces): drawn as one tread per step.
- Standing on a ruin top, the hero hovered about 0.15 m over it (the floor snap only knew the terrain): the floor API includes solid tops.
- Per-frame allocations: `castRay` (a new result and two clones per call, every airborne frame), the zone step (a state array, host closures and a vector every step), the ledge probes (four `new Vector3` per airborne frame).

### Flat-floor assumptions routed through the one floor API (`src/sim/ground.ts`: `World.ground` / `World.floorAt`)

Sim: enemy walking / sliding / lying bodies, corpses, a dead wisp's fall; grab pin and throw release heights (the `Math.max(0, ...)` clamps, changed minimally for the parallel throw rewrite: it can call `this.ground.floorAt(x, z, y)`); the free-from-hold airborne check; Gravity clump slots (never inside the slope) and its slam's in-air test; the Magnet orb height (it was MAGNET.height over world y = 0, i.e. inside hills); ground waves (ride the terrain); every flying shot now ends in the terrain or a wall (thunder bolts passed through hills, rockets through walls); reaction-command warps (onto the floor there, never into a wall); KH magnetism's airborne-target test; spawns. View: blob shadows (floor + tilt), every ground ring (floor + tilt on slopes; a `ground` ring more than 0.6 m up stays in the air, `floor: true` always lies on the floor), dust, the lock-on and soft-target rings, the thunder floor mark, the wave's crescent / dust / sparks, the Gravity crush ring / dust / motes, the brute's attack decal (tilted), the camera's minimum height. Burst shockwave, heavy-string splash and rocket splash hit tests are relative / flat-distance: checked, unaffected.

### Tower route (new layout, `TOWER.blocks`)

Ground -> east shelf (3.6 m): jump + grab + climb. East shelf -> south landing (9.6 m, 6 m up): stand at the shelf's south end, jump + double jump straight up, grab the landing's edge. The landing is the floor of a 2.6 m chimney between the shaft and a broken shell wall: two kicks, grab the shell top (17 m), climb, leap onto the roof (18.2 m) with its brazier. `fd-tower-climb` scripts the whole ascent in about 4 s (240 frames); `tests/field-opus.test.ts` replays that screen's script headless and checks it ends standing on the roof.

### Improvised choices to confirm (all small, all revertible)

- The tower layout above (replaces the five overhanging collars, which could not be climbed: each collar sat right over the previous one's standing room).
- Same-wall kick decay 0.6; kicks off the stick / facing wall.
- Wave enemies held inside the barrier; no ambush when the enemy cap is reached; zones re-arm only after leaving.
- Art: rim hills and two mountain ridges, masonry texture, rocks / grass / 26 low-poly trees, paths, AO, per-look field lighting (neon: lamp posts and wall neon strips; eclipse: braziers; both a lifted sky light), the KH sigil and light-wall barrier, the roof brazier.

### Art director pass (weaknesses in the builder's captures -> fix)

1. Flat single-colour ground -> mottled two-tone grass, dirt on slopes, worn paths between landmarks, wet banks and a sandy bed in the riverbed, AO at wall feet, a fine detail texture, 4000 grass tufts (thin instances).
2. Ruins as untextured boxes -> coursed masonry (world-scaled UVs, one course size everywhere), lighter coping, rubble at every wall foot, pillars with plinths and capitals, fallen drums.
3. Empty horizon / square map edge -> the terrain rises into a rim past the bound, two mountain ridges beyond; trees and boulders break the skyline.
4. Props floating / z-fighting -> sunk wall bases, the wall walk rebuilt, stair treads.
5. Weak zone sigils -> a KH ambush circle (rings, ticks, runes, eight-point star) laid on the terrain, menhirs with rune strips, idle / active / cleared states.
6. The barrier tinted the whole screen (a translucent cylinder) -> an additive light wall rising from the ground, fading upward, with scrolling bars.
7. Lighting per look: the neon and eclipse fields were near black -> lifted sky light and bounce, a sky fill opposite the sun, neon lamp posts and wall strips, eclipse braziers; the spawn "spotlight" pool removed.
8. Rain streaked across wide shots (a fixed volume at spawn, drops passing the lens) -> in the field the volume follows the camera's look point, stays smaller than the orbit distance, with finer and fainter drops. The arena's rain is unchanged.

Remaining weaknesses: enemies have no pathfinding (they slide along walls toward the hero and can get stuck behind a long wall); the sky dome's orange band reads as a shape at the top of steep downward shots (pre-existing); the tower shaft's shaded faces are still dark in the plaza look; grass tufts are one thin-instance draw for the whole field (no per-chunk culling).

### Screens / calls

```
npm run capture -- --screen fd-tower-climb --burst 12 --interval 20   # the full climb
npm run capture -- --screen fd-crowd --burst 4 --interval 20          # a zone fight, 20+ enemies on slopes
npm run capture -- --screen fd-magic-slope --burst 8 --interval 9     # Gravity + a rocket on a hillside
npm run perf -- --scenario field,fieldcrowd,crowd30                   # fieldcrowd: new
```
`World.floorAt(x, z, y?)` and `World.ground` (the floor API); `__game.gotoScene("field")`.

### Perf (`npm run perf -- --scenario field,fieldcrowd,crowd30`, RTX 5060 Ti / ANGLE D3D11, 1920x1080, clean runs)

| scenario | cpu p50 / p95 ms | gpu p50 / p95 ms | draws | enemies |
|---|---|---|---|---|
| field (idle) | 3.36 / 4.35 | 3.70 / 4.68 | 278 | 0 |
| fieldcrowd (new: towerfoot zone, 30 enemies) | 7.78 / 9.47 | 6.83 / 7.93 | 609 | 30 |
| crowd30 (arena, reference) | 7.31 / 10.55 | 5.72 / 7.94 | 579 | 30 |

All inside the 16.7 ms frame budget; the field crowd costs about what the arena crowd does.
