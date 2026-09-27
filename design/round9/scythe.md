# Round 9: the scythe

> Round 11 changed the lock commands (lock + side = Horizon Reap; the orbit throw moved to the s1 s2 pause branch and orbits the lock target; the hook is only lock + side + heavy): see `design/round11/combat.md`. The tables below are the round 9 build.

Scope: decision round 9 row "New weapons" (scythe half: big set, crowd-control focus, "wide front arcs,
full-circle reap, hook-and-drag a group toward you, spinning scythe throw orbiting the hero, air reap,
plunge"), plus the "Heavy strings" row for the scythe. The user revises after trying it.

Weapon id `scythe` (third on Q after blade and gauntlets). Data: `src/combat/moves/scythe.ts`; moveset
`SCYTHE` in `src/combat/movesets.ts`; poses `src/view/rig/scytheAnims.ts`; mesh `src/view/rig/scytheMesh.ts`.

## Move list (26 moves)

Frames are 60 Hz: startup = first active frame, active = hit windows, total = move length, cancel = where
a buffered press chains. "Sweep" = the arc's live band travels across it over the window (see below).

| Input | Id | Name | Startup | Active | Total / cancel | Hit shape | What it does |
|---|---|---|---|---|---|---|---|
| attack | `scythe.s1` | Dusk Reap | 8 | 8-13 | 30 / 16 | arc 3.2 m, -100..80 (180 deg), sweep R->L | flinch |
| attack x2 | `scythe.s2` | Night Reap | 8 | 8-13 | 30 / 16 | arc 3.2 m, -80..100, sweep L->R | flinch (backhand) |
| attack x3 | `scythe.s3` | Harvest Moon | 9 | 9-14 | 34 / 19 | arc 3.3 m, 220 deg, tall, sweep R->L | rising, small pop-up |
| attack x4 | `scythe.s4` | Sunset Requiem | 12 | 12-19 | 50 / 34 | arc 3.5 m, 220 deg, sweep R->L | knockback + splash 3.5 m |
| far / lock+toward | `scythe.lunge` | Comet Reap | 5 | 5-18, 19-25 | 42 / 28 | dash ball, then arc 3.2 m 200 deg | gap-closer, wide arc on arrival |
| s1, pause, attack | `scythe.reap` | Eclipse Reap | 9 | 9-15, 22-29 | 52 / 38 | 360 deg, 3.3 / 3.5 m | two full-circle reaps, knockback, splash |
| s1 s2, pause, attack / lock+side+H | `scythe.hook` | Harvest Hook | 10 | 10-15, 28-33 | 54 / 40 | hook arc 3.7 m 200 deg; cut 2.7 m 240 deg sweep | hook-and-drag, then a cut through the pile |
| lock+away | `scythe.launcher` | Rising Crescent | 8 | 8-13 | 42 / 27 | arc 2.9 m 120 deg | launch; hold attack = follow |
| lock+side | `scythe.throw` | Orbit Reaper | 11 (spawn) | 150 frames | 34 / 22 | orbit ring 2.5 m, ball 1.15 m | the scythe circles the hero ~2.5 s |
| hold, release lvl 1 | `scythe.charge` | Eclipse Harvest | 13 | 13-19 | 50 / 36 | arc 3.4 m 200 deg | stagger, breaks guard, splash 4 m |
| hold, release lvl 2 | `scythe.charge2` | Grim Eclipse | 12 | 12-18, 26-33 | 62 / 46 | 360 deg 3.5 / 3.8 m | two turns, breaks guard, splash 4.5 m |
| air: attack | `scythe.a1` | Night Scythe | 6 | 6-10 | 26 / 13 | arc 3 m 175 deg, sweep | juggle |
| air: attack x2 | `scythe.a2` | Night Scythe II | 6 | 6-10 | 26 / 13 | mirrored, sweep | juggle |
| air: attack x3 | `scythe.a3` | Falling Crescent | 8 | 8-13 | 34 / 23 | arc 3.2 m 220 deg | knockback down |
| air: lock+toward | `scythe.airSpin` | Star Wheel | 6 | 6-36 (every 6) | 44 / 36 | 360 deg 3 m | multi-hit air spin |
| air: lock+away | `scythe.plunge` | Reaper's Fall | 6 | until landing | 90 / - (+24 landing) | ball under the feet; landing 360 deg 3.6 m | slam, landing reap + splash 4 m |
| H | `scythe.h1` | Dusk Harvest | 10 | 10-16 | 40 / 26 | arc 3.3 m 200 deg, sweep R->L | heavy flinch |
| H H | `scythe.h2` | Night Harvest | 10 | 10-16 | 42 / 28 | mirrored, sweep L->R | heavy flinch |
| H H H | `scythe.h3` | Twilight Reaping | 11 | 11-17, 25-32 | 58 / 42 | 360 deg 3.5 / 3.7 m | two turns, knockback, splash 4.5 m |
| H L | `scythe.hl` | Night Sickle | 8 | 8-12 | 32 / 19 | arc 3.1 m 180 deg, sweep L->R | quick follow-up |
| L H | `scythe.lh` | Crescent Reversal | 9 | 9-14 | 38 / 25 | arc 3.3 m 220 deg, sweep L->R | knockback |
| L L H | `scythe.llh` | Rising Harvest | 10 | 10-15 | 42 / 27 | arc 3 m 140 deg, tall | launch |
| L L L H | `scythe.lllh` | Requiem Cleave | 11 | 11-17 | 48 / 33 | arc 3.4 m 180 deg | overhead cleave, knockback |
| lock+away+H | `scythe.heavyLauncher` | Moonrise Harvest | 9 | 9-14 | 46 / 31 | arc 3 m 120 deg | big launch + splash; hold H = follow |
| lock+toward+H | `scythe.heavyToward` | Comet Harvest | 5 | 5-24 | 48 / 33 | dash ball | charging heavy |
| air: H | `scythe.airHeavy` | Eclipse Fall | 9 | 9-14 | 38 / 27 | arc 3.2 m 220 deg | slam |

Frame data rationale: the scythe is the slow, wide weapon. Light string startup 8 frames (blade 6),
moves 4 frames longer, ~40% more reach (3.2 m vs 2.3 m) and ~30% wider arcs (180-220 deg vs 150),
damage a little above the blade to pay for the slower pace. The heavies stay close to the blade's
heavy numbers (same role), the enders and charges get bigger splash radii because crowd control is the
weapon's job. `SCYTHE_TIMING` = the blade's windows with chain grace 12 (was 10) for the slower swings.

## New sim mechanics

- **Hook-and-drag** (`HitDef.hook`, `hookGoal` in `moves/scythe.ts`, `VictimBody.dragTo` in
  `combat/reaction.ts`, `World.hookDrag`): a landed hook hit (not blocked by a shield, not armored,
  not a kill) drags each victim along the floor over 12 frames to 1.6 m from the hero, with its bearing
  off the hero's facing scaled by 0.45 (a spread group bunches up in front of the blade). The drag is
  kinematic (fast first, settling; each step closes 2 / (frames left + 1) of the gap), keeps separation
  pushes (the pile never overlaps), is frozen by hitstop and ends on any new hit. A `hook` event feeds
  the yank VFX and sound.
- **Orbiting projectile** (`ProjectileDef.orbit`, `Projectile.stepOrbit`): the thrown scythe circles the
  hero's chest (following him) at 2.5 m, 9 rad/s, for 150 frames, growing out / shrinking back over 10
  frames, then it is caught. It hits anyone its 1.15 m ball touches, each target again every 16 frames.
  While it flies, scythe moves are refused (`Fighter.scytheOut`, like the blade throw's `bladeOut`); the
  hero can swap to the blade / gauntlets, shoot and cast meanwhile.
- **Sweeping arcs** (`HitDef.sweep`, `activeShape` in `combat/geometry.ts`): on a wide swing the live
  band (~2.2 frame-steps wide) travels across the arc from one end to the other over the active window,
  so a 200-degree reap reaches each victim when the blade gets there instead of the whole group at once
  on the first frame. The hitbox view draws the live band.
- **Splash fix** (`World.applySplash`): a splash no longer re-staggers a victim the same swing already hit
  directly (it overwrote their knockback with a weaker stagger whenever a later victim's splash went off;
  every wide finisher hitting a group had this). `HitTracker.hasHit` answers "did this use hit it".
- `World.spawnProjectile` looks the projectile up in the move's own moveset first (a weapon swap between
  a move's start and its spawn frame no longer loses the shot and leaves the weapon "out" forever).

## Choices improvised for the user to confirm

1. **Inputs.** Kept the blade's layout so muscle memory carries over: lock+toward = gap-closer dash (also
   the unlocked "far" attack), lock+away = launcher, lock+side = the throw, air lock+toward = air spin,
   air lock+away = plunge, hold = charge. The **hook** has two inputs: the s2 pause branch (s1 s2, pause,
   attack) and **lock + side + heavy** - the scythe is the first weapon to use the `heavySide` command.
   The **full-circle reap** is the s1 pause branch (blade: Crescent Sweep).
2. **The throw is Round Trip style**: the scythe orbits the hero (not the lock target) for ~2.5 s; the hero is
   empty-handed for scythe moves meanwhile but can swap weapons. Alternatives: recall it early with another
   scythe press, or make it orbit the lock target.
3. **Hook numbers**: 3.7 m reach, 200 degrees, drag to 1.6 m in 12 frames, bunch 0.45, then the cut at frame
   28. A shielded brute facing the hero blocks the hook (it is not dragged); breaking the guard first works.
4. **Names** (Dusk / Night / Star / Sunset / Eclipse / Moon / Harvest / Requiem family): see the table.
5. **Carry pose**: standing, the scythe is held upright at the side (blade over the head); moving or airborne
   it trails low behind at arm's length. It disappears while a gun is out or it is thrown (summoned, KH
   style), and the sword is not shown on the back while the scythe is equipped.
6. **Sweeping arcs** are scythe-only for now; the blade and gauntlets could use them too.

## Visual review (bursts at 1280x720, reviewed frame by frame) and fixes

1. **The crescent trail was invisible.** Its anchors ran along the blade, and the blade points along the swing,
   so the ribbon collapsed to a line. Fixed: the anchors now run radially (upper shaft -> blade belly), and
   every sweep leaves a wide crescent (`sc-string`, `sc-s3`, `sc-reap`, `sc-hhh`).
2. **A 200-degree arc hit the whole group on frame one while the scythe was still coiled on the right.** Fixed
   with sweeping arcs (see above): the right side is hit first, the left when the blade arrives.
3. **Blades ploughed through the floor** in low wind-ups (Harvest Moon, the launchers, Rising Harvest) and
   follow-throughs (Sunset Requiem, Dusk / Night Harvest, the slams): at 2.4 m of reach a shaft pitched below
   about -0.45 buries the head. All low keys were lifted so the crescent skims or bites the floor.
4. **The hook's yank flipped the scythe upright** (bending the elbows tips the shaft, which continues the
   forearm). Fixed: the wrists counter-rotate, so the shaft stays pointed down at the pile while the hands haul
   in and the body leans back (`sc-hook`, side view).
5. **The idle carry leaned across the back** like a stray pole. Solved with a small pose search (hand at the
   chest, shaft vertical, blade out to the side), and the sword + scabbard are hidden while the scythe is
   equipped (also saves ~40 draw calls).
6. **Hook and overhead slams connected before the blade came over** (contact frame = first active frame, pose
   still raised): the throw-over now happens at the end of the wind-up.
7. Screens: 30 idle lead-in frames so spawn rings are gone before the action; the hook / throw screens unlock
   after the move starts so their side cameras apply.

Remaining weaknesses (not fixed): the blade is dark when seen from its unlit back (reads as a silhouette,
not a highlight); magnetism stalls the first frame of string moves, so the big wind-ups sometimes hold a few
frames longer than their frame data; the plunge landing uses the blade's generic landing pose; the upright
carry hides the hand from some angles.

## Performance

`npm run perf -- --scenario crowd30 --weapon scythe` (new `--weapon` switch): CPU p95 12.3 ms, GPU p95 8.1 ms,
586 draws, on a contended machine (other agents' runs); blade same session: 18.1 ms / 10.0 ms, 584 draws. First
scythe pass was 647 draws; merging the trim meshes and hiding the unused sword brought it back to the blade's
count. No per-frame allocations in the new sim / view code (scratch objects for the sweep band and hook goal).
`npm run bench:sim`: 30 enemies p95 0.30 ms (budget 2 ms).

## Screens and console

- `tools/screens/scythe.json`: `sc-idle`, `sc-run`, `sc-swap`, `sc-string`, `sc-s3`, `sc-finisher`,
  `sc-reap`, `sc-hook`, `sc-throw`, `sc-hhh`, `sc-lh`, `sc-launch`, `sc-air`, `sc-airspin`, `sc-plunge`,
  `sc-charge`, `sc-charge2`, `sc-lunge`.
  ```
  npm run capture -- --screen sc-string --burst 8 --interval 3 --size 1280x720
  npm run capture -- --screen sc-hook,sc-throw,sc-hhh --burst 8 --interval 3 --size 1280x720
  ```
- Console: `__game.weapon("scythe")` (new: puts a melee weapon in hand directly), `__game.frameData("scythe.hook")`,
  `__game.previewMove("scythe.reap", 20)`, `__game.previewWeapon("scythe")`, `__game.hitboxes(true)` (shows the
  sweeping band), `__game.spawn("imp", 8)` + `__game.setAi(false)` for a still crowd.
- Tests: `tests/combat/scythe.test.ts` (combo edges, shapes, sweep, hookGoal, drag, orbit, throw arming),
  `tests/scythe-world.test.ts` (headless World: wide arc hits a group, not behind; 360 reap; hook-and-drag;
  orbiting throw; H H H ender splash; determinism).
