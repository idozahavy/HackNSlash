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
