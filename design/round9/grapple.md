# Round 9: grapple additions (gauntlets)

Scope: decision round 9 row "Grapple" (`design/decisions.md`): sky toss, giant swing, human shield, bowling,
air piledriver, ground slam, plus throws aimed at other enemies. Built on the existing grab -> Hold -> throw /
suplex (`src/combat/moves/gauntlets.ts`) and the heavy commands (`heavy`, `heavyToward` / `heavyAway` /
`heavySide`). Data: `src/combat/moves/grapple.ts` (spread into the gauntlets set). Pose tracks:
`src/view/rig/grappleAnims.ts`. Feedback: `src/view/heavyFx.ts` + `src/view/fx/shockwave.ts`.

## Input map (please confirm)

Grab first: gauntlets + lock + side + attack, or attack on a staggered enemy in reach (unchanged). While
holding it ("stick" directions are relative to the lock target, or to the facing when unlocked, the same as
the existing throw / suplex commands):

| Input while holding | Move (frame-data name) | What it does |
|---|---|---|
| attack (or toward / side + attack) | Twilight Toss (existing) | Thrown forward, now **aimed**: at the lock target, else the nearest enemy within 35 degrees / 14 m ahead; it homes in slightly in flight |
| away + attack | Horizon Suplex (existing) | Unchanged |
| **heavy** | **Twilight Cyclone** (giant swing) | ~3 turns (the hero really turns), the swung body clips everyone within ~2.5 m (5 sweep windows), let go **toward the stick** (aimed at the nearest enemy that way) |
| **away + heavy** | **Heaven's Toss** (sky toss) | Straight up into a juggle (launch, 80 stun). Keep heavy held to follow it up (like the heavy launcher), or tap jump (cancel from frame 20), then continue the air combo |
| **toward + heavy** | **Dusk Bowler** (bowling) | Bowled along the floor at a steady 16 m/s for up to 42 frames, bowling over everything in the line (pins fly up); aimed like the toss |
| **side + heavy** | **Earthbreaker** (ground slam) | Overhead, slammed right, left, right (three blows while still held), then a last slam left that lets go; a shockwave on each side |
| **guard** | **Human Shield** | Held up chest high; the hero walks at 45% speed; enemy shots and blows from the front (75 degrees) hit the held enemy (its damage, no reaction; "Human Shield" style); any throw command above ends it, else it is shoved away (Twilight Toss) after 150 frames |
| Air grab (Sky Grapple: air lock + side + attack), then **heavy** | **Starfall Driver** (air piledriver) | Hop up, swing it over and under, dive; on landing the victim is slammed head-first (36 damage) and a 3.8 m shockwave knocks the crowd back |

## Improvised choices (please confirm or correct)

1. **The mapping above.** Heavy = the big grapple, the stick picks which (away = up, matching the launcher
   grammar; toward = along the ground; side = left-right slams); guard = shield (the guard now never drops a
   hold, it used to: guard during the Hold interrupted it and dropped the enemy). The existing light commands
   (toss / suplex) are unchanged.
2. **Aimed throws.** Every thrown throw (toss, giant swing, bowling) picks a mark: the plain toss goes at the
   lock target wherever it is (what the old frame-0 facing snap did), otherwise the nearest target in a 35 degree
   cone of the throw direction (lock target first if it is within 52 degrees); the hero turns to it at the
   release and the body bends toward it at up to 3.5 rad/s (a slight home-in, it can still miss a dodging target).
   Training dummies count as marks too.
3. **Grapple moves keep the facing.** A holding move that already has its victim (every follow-up out of the
   Hold) no longer snaps / tracks toward the aim target on frame 0 (the lock could have hopped to a bystander and
   swung the held body round with it).
4. **Giant swing = real sim turning.** A new `MotionSeg.turn` (deg/s) spins the hero's facing ~1100 degrees;
   the swung body is carried 2 m out, so the hitbox is simply a sphere in front that sweeps round with him.
5. **Sky toss follow-up.** Both "hold heavy" (the heavy launcher's follow rule, jump speed 15) and a jump cancel
   from frame 20 work; the victim goes ~2.4 m above the release point (a juggle height the air string reaches).
6. **Human shield rules.** Frontal only (shots coming at the hero's front that would reach him or the held body, blows from within 75 degrees);
   blows from behind still hit the hero (and a hit on the hero drops the victim, like every hold). The victim
   takes the full damage of what it caught and can die in the grip. No meter cost; 150 frames max.
7. **Piledriver branch.** Sky Grapple's cancel frame moved 30 -> 11 (right after its grab window) so heavy can
   branch before its automatic slam at frame 20. Side effect: after frame 11 the air lock commands (dive kick,
   ground pound) can also cancel it, dropping the victim. A heavy on a missed air grab still dives (it is a
   heavy ground pound without a victim).
8. **Frame data / damage (first pass):** Cyclone 5 x 7 sweep + 18 release; Toss 14; Bowler 12 on the victim,
   14 on each pin; Earthbreaker 9 + 9 + 10 + 24 on the victim, 8 per shockwave; Driver 36 + 16 shockwave.
   Heavy impacts use the new `HitDef.stop` (see heavies.md, Opus pass).

## Engine additions (all additive)

- `MoveDef.carry` (victim path while held, attacker-local keys), `heldHits` (blows on the held victim without
  letting go, fighter event `heldHit`), `walk` (move at a fraction of run speed during a hold), `shield`;
  `release.stick` / `onLand` / `roll`; `MotionSeg.turn`; `FighterMotion.turn`.
- World: carry-path pinning, aimed / rolling throws (`THROW_AIM`, `BOWL_HIT` in grapple.ts), held hits, the
  shield catching enemy blows and shots, the landing shockwave sparing the piledriver's victim.
- `throw` event carries the releasing move id (sky toss sound / FX).
- View: the held body is aimed away from the hero's hands along its carry path (swung out, overhead, head-first
  under him) or held upright facing out (shield) - `HitReact.holdPose`, `HELD_POSE`; shockwaves for the slams
  and the piledriver landing; giant swing motion smear, sky toss up-draft, bowling dust trail, shield catch flash.
  The shield walk keeps the legs' run cycle (arms stay on the victim).
- Audio: `toss` (sky toss whoosh), `grappleSlam` (piledriver / ground slam / suplex body slam).

## Screens and console

`tools/screens/grapple.json`: `gr-skytoss`, `gr-swing`, `gr-swing-release`, `gr-bowling`, `gr-slam`,
`gr-shield` (a gunner fires into the shield), `gr-piledriver`, `gr-aimed`.

```
npm run capture -- --screen gr-skytoss,gr-bowling,gr-aimed,gr-piledriver --burst 8 --interval 4 --size 1280x720
npm run capture -- --screen gr-swing,gr-slam,gr-shield --burst 8 --interval 7 --size 1280x720
npm run capture -- --screen gr-swing-release --burst 8 --interval 2 --size 1280x720
```

Console: `__game.frameData("gauntlets.giantSwing")` (also `skyToss`, `bowling`, `groundSlam`, `shield`,
`piledriver`), `__game.spawn("imp", 1, x, z)`, `__game.setAi(false)`. Tests: `tests/combat-grapple.test.ts`
(one headless-World test per move, each from a real scripted grab).

## Visual review (captures above, reviewed frame by frame) and fixes

1. **Ground slam hit the wrong side**: the follow-ups snapped the facing to the aim target on their first frame,
   the lock had hopped to a bystander, so the hero turned and slammed it into the enemy in front instead of the
   ones at his sides. Holding moves with the victim in hand now keep the facing (choice 3 above).
2. **Human shield let angled shots through**: a gunner ~15 degrees off the facing clipped the hero's shoulder past
   the small imp. A frontal shot that would reach the hero OR the held body is now caught by the body (the same
   rule as for blows); the headless test uses that off-axis gunner.
3. **Giant swing smear read as pink clumps**: replaced the motes by a continuous smear band along the body's
   circle (re-sampled from the move's turn rate, so it is identical at any frame rate and in paused captures).
4. Sky toss, bowling, piledriver and aimed toss read as intended (up-draft + follow jump, floor dust trail +
   pins, landing shockwave wall, visible home-in onto the mark).

Remaining weaknesses: held imps are dark and small against the hero's coat (hard to read at 1280x720 until
they fly); overhead in the ground slam the victim stands on the hero's hands rather than lying across them.
