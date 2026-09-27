# Round 9: the whip

> Round 11 changed the lock commands (lock + toward / side light = Comet Lash / Horizon Lash; the reel and the pull moved to lock + toward / side + heavy; Comet Reaver removed): see `design/round11/combat.md`. The tables below are the round 9 build.

Scope: decision round 9 row "New weapons" (whip half: big set, ~14 moves, crowd-control focus; the user
revises it after trying it) plus the whip's share of "Heavy strings" (H H H with a 360 ender, L/H mixes,
heavy launcher, air heavy) and "Crowd control". Weapon id `whip`, third on Q (blade -> gauntlets -> whip).

Files: `src/combat/moves/whip.ts` (moves, combo graph, timing), `src/combat/movesets.ts` (`WHIP`, `MELEE`),
sim mechanics in `src/sim/world.ts` (pulls) and `src/sim/player.ts` (reel), view in
`src/view/rig/whipAnims.ts` (pose tracks + lash curves), `src/view/rig/whipRig.ts` (mesh), `src/view/whipFx.ts`
(cracks, catch flashes, anchor), sounds `whipCrack` / `whipHit` / `whipReel` (`src/audio/recipes.ts`).

## Move list (28 moves)

"lock" = locked on (G), stick relative to the target. Same command slots as the blade and gauntlets.

| Input | Id | Name | Frames (startup / total / cancel) | What it does |
|---|---|---|---|---|
| L | `whip.l1` | Dusk Lash | 8 / 28 / 15 | forehand sweep, 5.5 m, -40..70 deg |
| L L | `whip.l2` | Night Lash | 8 / 28 / 15 | backhand sweep, 5.5 m, -70..40 deg |
| L L L | `whip.l3` | Star Crack | 10 / 30 / 17 | overhead crack straight ahead, 6.2 m, narrow |
| L x4 | `whip.l4` | Twilight Figure | 7 / 32 / 20 | figure eight: forehand then backhand, 5 m |
| L x5 | `whip.l5` | Sunset Crack | 11 / 46 / 32 | 240 deg finisher, 6 m, knockback + splash |
| L, pause, L | `whip.spin` | Orbit Lash | 10 / 56 / 42 | **360 spin lash**: two turns (hits every 10 f), then a knockback crack all round, 5-5.5 m |
| L L, pause, L | `whip.gather` | Nightfall Gather | 12 / 52 / 38 | **group snap**: a 200 deg, 6 m lash drags everything it catches into a pile 2.4 m ahead (12 f), then an overhead crack on the pile (knockback + splash) |
| lock + toward + L, or L at a far target (6-9 m) | `whip.zip` | Comet Tether | 6 / 38 / 26 | **pull yourself to an enemy**: 8.5 m latch, the hero is reeled to it (up to 20 f, 30 m/s), arrival strike knocks back |
| lock + side + L | `whip.snatch` | Dusk Snare | 8 / 34 / 22 | **lash-pull an enemy to you**: 7.5 m, drags it to 1.5 m in front (10 f), it stays stunned (38 f). A brute is too heavy: the hero is reeled to it instead |
| lock + away + L | `whip.launcher` | Moonrise Lash | 8 / 40 / 26 | launcher at 4.5 m that also yanks the target in (to 1.6 m); hold L to follow it up |
| hold L, release (lvl 1) | `whip.charge` | Eclipse Crack | 12 / 48 / 36 | 7 m straight crack: breaks guards, staggers, splash |
| hold L, release (lvl 2) | `whip.charge2` | Eclipse Tempest | 13 / 56 / 42 | one explosive 360 at 6.5 m: breaks guards, knockback, splash |
| air L x3 | `whip.a1` / `a2` / `a3` | Sky Lash, Sky Lash II, Meteor Crack | 6 / 24, 6 / 24, 8 / 32 | air sweeps (juggle), then a downward crack (knockback down) |
| air lock + toward + L | `whip.airZip` | Sky Tether | 5 / 34 / 22 | air reel to the target, arrival juggle |
| air lock + side + L | `whip.airSnatch` | Sky Snare | 6 / 32 / 20 | air pull (juggle) |
| air lock + away + L | `whip.airSpin` | Nebula Whirl | 6 / 40 / 32 | **air spin**: 360 lash every 6 f for 24 f, juggles |
| H | `whip.h1` | Dusk Rend | 11 / 40 / 26 | heavy overhead crack, 6.2 m |
| H H | `whip.h2` | Night Rend | 11 / 42 / 28 | heavy 180 deg sweep, 5.8 m |
| H H H | `whip.h3` | Twilight Cyclone | 11 / 56 / 42 | **360 ender**: two full turns at 5.5 / 6 m, knockback, the second splashes (radius 4.5) |
| L H | `whip.lh` | Dusk Hook | 9 / 38 / 24 | hooks the target, drags it to 1.8 m and slams it down |
| L L H | `whip.llh` | Rising Star Lash | 10 / 40 / 26 | rising crack that launches |
| L L L H | `whip.lllh` | Starfall Scourge | 11 / 46 / 32 | huge descending crack, 6.5 m, knockback |
| H L | `whip.hl` | Night Flick | 6 / 28 / 16 | quick backhand snap |
| lock + away + H | `whip.heavyLauncher` | Lunar Noose | 9 / 44 / 30 | hooks in and hoists higher (up 17), splash; hold H to follow |
| lock + toward + H | `whip.heavyToward` | Comet Reaver | 6 / 46 / 32 | reel into a big arrival strike |
| air H | `whip.airHeavy` | Meteor Scourge | 9 / 36 / 26 | downward heavy crack that slams |

Combos carry on: Comet Tether / Dusk Snare + L continue at Night Lash (air versions at Sky Lash II).
Swap continuation works like the other weapons (blade s2 -> whip l3, whip l2 -> gauntlets j3).

Frame-data rationale: the whip trades startup for reach. Its string lashes connect 2-4 frames later than
the blade's cuts (8 vs 6) and recover about as fast, but hit 5-6 m out (the blade ~2.4 m) and sweep wide
arcs, so one lash reaches a whole group. Damage per hit is a little under the blade's (8 vs 10) because
it lands on more targets. Pull moves carry no knockback (it would fight the drag) and stun longer than the
drag plus 10 frames, so a pulled enemy arrives still reeling. KH magnetism covers the strings and heavies;
the reels and pulls do their own moving. The gap-closer (`far`) starts at 6 m for the whip (3.5 m for the
others), past its own reach, so an unlocked L at 5 m lashes instead of zipping.

## New sim mechanics

- `HitDef.pull { to, frames, spread? }` (`combat/types.ts`): a landed hit drags the victim to the point `to`
  m in front of the hero (fixed when it lands), eased (fast start) over `frames`; `spread` stops each victim
  that far short of the point on its own side, so a group forms a pile, not a stack. `World.pulls` holds the
  running drags (the view reads it); `World.stepPulls` moves them after the hero's hits, waits during hitstop,
  and drops a victim that died, got grabbed or fell into a Gravity / Magnet well.
- `HitDef.reel { frames, gap }`: a landed hit reels the hero to the victim (`Player.startReel`): 30 m/s,
  in 3D (an airborne target pulls him up), stopping `gap` m from its body; the move holds its frame
  (`Fighter.stall`, like KH magnetism) until he arrives, then its arrival strike plays. Getting hit, a
  blocked path or the target dying ends it.
- Heavy kinds (`PULL_ANCHORED`: the brute) are never dragged: a pull on one reels the hero instead, and a
  blocked lash still hooks a raised shield (the hero is reeled, the arrival strike is blocked).
- Event `lash { kind: "pull" | "reel", target, pos }` (sound + flash). Snapshot: `pulls`, `reel`.
- `Player`: the unlocked gap-closer threshold now reads the equipped weapon's `timing.farMin` (was the
  blade's constant; blade and gauntlets are both 3.5, so no change for them).

## (a) Improvised choices - please confirm or correct

1. **Inputs.** toward = reel to the target (every weapon's toward is its gap-closer), side = pull it to you
   (the whip's version of the gauntlets' side-grab), away = launcher. The 360 spin lash and the group snap
   are the two pause branches (like Crescent Sweep / Spinning Backfist), so they need no lock-on.
2. **Brutes are too heavy to pull** (DMC4 Snatch / Hell Hound): the lash reels the hero to them.
   Dummies and imps / wisps / gunners are pulled.
3. **Reach numbers**: string 5-6.2 m, reels 8.5 m, pulls 7.5 m, charge 7 m. The ender 360 is 5.5-6 m.
4. **Names** in the Dusk / Night / Star / Sunset / Twilight / Comet / Moon / Lunar / Eclipse / Sky family.
5. **Charge**: both levels, like the other weapons (Eclipse Crack straight, Eclipse Tempest 360); both
   break guards.
6. **Heavy mixes**: L H hooks and slams (a pull), L L H launches, L L L H is the big crack, H L a quick flick.
7. **Look**: dark leather lash with an emissive core in the hero's glow colour that heats to the slash
   colour on the active frames, a bright bead at the tip, a trail band along the last 20 % of the lash,
   white crack sparks + a small ring at the tip of every lash, a zip sound when it catches. When drawn
   (swap), it unrolls out of the fist and cracks once. In the charge stance it twirls overhead like a lasso.
   At rest it trails on the floor behind the right hand.

## (b) Screens and console

- `tools/screens/whip.json`: `wh-idle`, `wh-string`, `wh-crack`, `wh-finisher`, `wh-spin`, `wh-gather`,
  `wh-snatch`, `wh-zip`, `wh-launch`, `wh-air`, `wh-airspin`, `wh-hhh`, `wh-h1`, `wh-charge`, `wh-reel-brute`.
  ```
  npm run capture -- --screen wh-string,wh-spin,wh-gather,wh-snatch,wh-zip,wh-hhh --burst 8 --interval 3 --size 1280x720
  ```
- Console: `__game.setWeapon("whip")` (new: puts a melee weapon in hand, like Q), `__game.frameData("whip.gather")`,
  `__game.previewWeapon("whip")`; the existing `spawn`, `setAi(false)`, `hitboxes(true)` cover the rest.
- Perf: `npm run perf -- --scenario crowd30whip` (crowd30 with the whip equipped).

## (c) Visual review and fixes made this session

All 15 screens captured with `--burst 8 --interval 3 --size 1280x720` (no page errors) and reviewed frame by
frame. Fixed on the first pass:

1. **Windups read as a crumpled squiggle / a vertical hoop** beside the hero: the cocked tip sat 2 m out and
   high, so the whip's slack drooped into a U. Windups now lay the lash out behind the hero on the floor
   (4-5 m) and lift it into the sweep; a slack whip also snakes sideways in an S instead of lying as a stick.
2. **Airborne, the resting whip hung straight to the floor like a pole**: sag is now capped at 1.4 m.
3. **The charge twirl collapsed into a drooping line**: it is now flung out taut (4 m radius at head
   height) and reads as a helicopter spin.
4. **The launchers threw the whip straight up into a tall pole** on the follow-through: it now curls over the
   shoulder and falls behind.
5. **The ground reel slid the hero along the floor**: the reel now flies on a low arc (0.8 m at mid-flight).
6. Lock-on screens aimed with the side camera (the lock picks by camera direction): they now aim from
   behind and switch the camera after the script.
7. Sound levels set from `npm run sfx-check`: `whipHit` into the impact band (loud -13.9 dBFS), `whipCrack`
   under -3 dBFS peak, `whipReel` at -20 dBFS.

Remaining, not fixed (first pass, cosmetic): at 1280x720 the lash between cracks is a ~2 px line (the tip
bead and the trail carry it); the ground reel's hop is subtle in a side view; the Twilight Cyclone ender with
8 imps is mostly hit-flash bloom for two frames (the existing hit feedback, not the whip); the reel arrival
strike reads lighter than the blade's lunges.

## (d) Performance

`npm run perf -- --scenario crowd30,crowd30whip` (machine contended by parallel agents, 25-50 % busy, so only
the side-by-side comparison is meaningful): crowd30 CPU p50/p95 10.00 / 16.02 ms, GPU p95 9.49 ms, 600 draws;
crowd30whip 10.19 / 15.30 ms, GPU p95 9.59 ms, 633 draws; view phase p50 0.67 vs 0.68 ms. The whip is one
tube mesh whose vertex buffer is rewritten in place (30 x 6 vertices), no per-frame allocations; +33 draws are
the tube, handle, bead and their outline / shadow passes.
