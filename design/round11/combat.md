# Round 11: combat rules and weapon visuals (plan phases 17-18)

Scope: every "Combat", "Magic", "Guns" and "Whip and scythe" row of decisions round 11 (`design/decisions.md`).
The free-roam field rows are another builder's (phase 19). Everything below was built; "Decisions made without the
user" lists each detail the decisions left open, for review.

## What changed, by decision

| Decision | Built | Where |
|---|---|---|
| Burst escape | Cost (1 Surge bar) and i-frames 0-12 kept. It no longer breaks a flinch, a guard-break stagger or a knockdown: a guard + heavy press while reeling is refused with the deny sound (`castFail` reason `stunned`) and is not kept for later. | `src/sim/player.ts` step / `tryBurst` |
| Whip / scythe commands | Whip light: lock + toward = **Comet Lash** (new dash crack, also the unlocked gap-closer), lock + away = Moonrise Lash, lock + side = **Horizon Lash** (new 220 deg sweep). Whip heavy: lock + toward = Comet Tether (reel), lock + side = Dusk Snare (pull; brutes still reel the hero), lock + away = Lunar Noose. Comet Reaver (`whip.heavyToward`) removed. Scythe light: lock + toward = Comet Reap, lock + away = Rising Crescent, lock + side = **Horizon Reap** (new 260 deg sweep); lock + side + heavy = Harvest Hook (only); s1 s2 (pause) attack = Orbit Reaper. | `src/combat/moves/whip.ts`, `scythe.ts` |
| Heavy strings | A heavy branches off every light step of every weapon: string steps, finishers, pause branches, the gap-closer / lock strikes, and H L (H L H). Air strings end in the air heavy (whip and scythe gained the `"*"` air edge). | `heavyBranches()` in `src/combat/combo.ts`, every moveset |
| Magnetism | The lock-on heavies (toward / away / side + heavy) slide the hero into reach like the plain strings. A whip reel never does (it flies the hero itself); grab holds never do. | `MAGNET_COMMANDS` in `combo.ts` |
| Splash | Splash deals 3-5 damage (`splash.damage`), no style, no hit event; it can kill (death event). It now reaches juggled enemies (they get a small juggle lift instead of a stagger, push halved) and knocked-down ones (they stay down, nudged). Held / thrown / well / armoured / front-guarding / already hit by the swing stay excluded. | `types.ts`, `world.ts applySplash` |
| Grapple throws | Aimed throws turn at 14 rad/s (was 3.5) and, while they have an un-hit mark, keep at least 14 m/s along the ground (no friction stall short of the mark). | `THROW_AIM` in `grapple.ts`, `world.ts stepThrown` |
| Grapple facing | Holding moves turn the hero toward his lock target at 7 rad/s (not a snap). See "lock hops" below. | `fighter.ts motion().trackLock`, `player.ts` |
| Sky toss | Victim launched at 15.5 m/s = ~4 m above the release (was 12.5 = 2.6 m); the hold-heavy follow jump rises at 17.5 m/s (was 15) so the air string still meets it. | `grapple.ts` |
| Empty magic slot | A `castFail` (reason `empty`, `deck: "magic"`, `index`) flashes that slot ("Empty slot") with the deny sound; still no MP, no move. | `player.ts useSlot`, `hudState.ts`, `hud.ts` |
| Gravity / Magnet on dummies | Wells pull training dummies too: lifted into the clump, the crush (Gravity) / end crush (Magnet) knocks them down, they get up where they land. | `world.ts nearby()` |
| Magnet | The hold ends in a small crush (`MAGNET_CRUSH_HIT`: 8 damage, slam pushed out from the orb): the whole clump lands knocked down. A re-cast / Gravity taking over still just lets go. View: flash, floor shock ring, dust, streaks; sound: a lighter Gravity thud. | `decks.ts`, `world.ts crushMagnetWell`, `spellFx.ts MagnetFx.crush` |
| Aero | The cast shoves everything within 4.5 m (+ its radius) away (`AERO_PULSE_HIT`: 4 damage, knockback 9 m/s); the 6 s barrier then runs as built (its first contact tick waits `tickEvery` after the pulse). View: a wide ground ring + dust. | `decks.ts`, `world.ts startAero`, `AeroFx.burst` |
| Fire rates | Pistols 7 -> 5, shotgun 26 -> 20, spread 14 -> 11 frames, rocket cooldown 40 -> 30. | `GUN_DEFS` |
| Shotgun | Point-blank blast removed. Pellet damage by distance flown: 5 up to 2 m, falling linearly to 1.5 at the 7 m range (7 pellets x 5 = 35 point blank vs the old 7 x 3 + 12 = 33). | `pelletDamage()` in `guns.ts` |
| Rocket | The enemy it touches takes the direct hit (8 / 14 charged) plus the splash (22 / 40). | `world.ts burst` |
| Spread burst | Seeded random angles: one shot per equal slice of the 70 deg fan, jittered inside it (never all on one side), from its own Rng stream; shots still flinch. | `randomSpreadDirs()`, `World.gunRng` |
| Scythe throw | Thrown while locked on, the ring's centre glides (22 m/s) to the target's chest and follows it; the ring tightens to 1.2 m round it so the blade passes through the target every turn (and anyone next to it). It heads home 30 frames before the end, or at once when the target dies / leaves, and is caught at the hero. Unlocked: orbits the hero as before. | `projectiles.ts stepOrbit`, `world.ts spawnProjectile` |
| Sweeping arcs | Every wide partial arc (90-359 deg, window of 2+ frames) of blade, gauntlets and whip sweeps progressively, in the direction its pose / lash tip actually travels (read from the view data by `tests/sweep-poses.test.ts`, which fails if a pose and its sweep ever disagree). Straight punches, hammer blows, cracks and launchers stay unswept; 360s too (no far side). A sweeping hit's splash leaves the rest of its arc to the direct hit. | move files, `world.ts applySplash` |
| Chain whip | The lash is 54 oval steel links (one thin-instanced torus, every other link turned 90 deg, 11 cm wide at the handle tapering to 6.5 cm at the tip) laid by arc length along the same keyed curve, a thin glowing core inside them that heats on hits (the old leather glow), and a weighted steel dart tip. whip.glb stays handle-only (no contract change). | `src/view/rig/whipRig.ts` |
| Scythe carry | On the back whenever it is not attacking; in hand during scythe moves, the charge stance, the guard, a pause-branch ready pose and 0.45 s after. | `heroGear.ts placeScythe`, `heroRig.ts` |

## New moves

| Input | Id | Name | Startup / total / cancel | What it does |
|---|---|---|---|---|
| lock + toward + L (or L at a far target, 6-9 m) | `whip.lunge` | Comet Lash | 5 / 38 / 26 | dash at 20 m/s (frames 2-16) cracking the lash straight ahead (4.2 m, +-22 deg); the dash stops when it lands: 13 damage, knockback |
| lock + side + L | `whip.sweep` | Horizon Lash | 9 / 36 / 22 | flat 220 deg sweep at 5.6 m, right to left: 11 damage, push |
| lock + side + L | `scythe.sweep` | Horizon Reap | 10 / 40 / 25 | flat 260 deg reap at 3.6 m, right to left: 13 damage, push |

All three chain into the string's second step on attack and into the L H mix on heavy. Frame data panel entries
come from the move data (`src/combat/framedata.ts`), so they show up by themselves.

## Decisions made without the user (please review)

1. **Burst while knocked down / getting up**: refused with the deny sound too (the decision only named flinch / guard-break; knockdowns were already refused silently).
2. **Whip unlocked gap-closer** (far target) is the new Comet Lash (blade-style), not the reel. The reel is only lock + toward + heavy now.
3. **Whip air commands**: air lock + toward / away + L = Nebula Whirl (spin), air lock + side + L = the air string; air lock + toward + H = Sky Tether (air reel), air lock + side + H = Sky Snare (air pull), other air heavies = Meteor Scourge. (The decision only covered the ground commands.)
4. **Comet Tether / Dusk Snare numbers unchanged** as heavies (Comet Tether's arrival strike stays 14 damage; the dropped Comet Reaver hit 26).
5. **Heavy branch targets**: step 1 and the gap-closer / lock strikes -> L H, step 2 and the s1 pause branch -> L L H, steps 3+ (and whip l4, gauntlets j4 / j5) and the s2 pause branch -> L L L H, the finisher -> the H H H ender, H L -> H2 (H L H). The thrown scythe has none (the scythe is away).
6. **Magnetism** also applies to Dusk Snare (reach 7.5 m, so it only ever slides the last few decimetres) but never to a reel; the light lock commands still keep their own reach.
7. **Splash damage values**: 3 for string finishers, pause branches, heavy launchers and the scythe plunge; 4 for the heavy enders and level-1 charges; 5 for level-2 charges (blade wave, Sunbreaker Max, Grim Eclipse, Eclipse Tempest). No style or Surge meter for splash damage, no hit event (only the death event if it kills).
8. **Splash on a juggled enemy**: a small juggle (3 m/s lift, half the push) instead of the stagger; on a downed one the floor rule keeps it down (nudged, 20 more frames down).
9. **Sweeping swing and splash**: an enemy standing in the rest of a sweeping swing's arc is left to the swing (no splash on it a frame before the blade reaches it).
10. **Throw homing**: 14 rad/s turn and a 14 m/s speed floor while the mark is un-hit (a steered missile, not a seeker: a mark that dodges far aside can still be missed).
11. **Grapple lock tracking and lock hops**: the hero turns (7 rad/s, not a snap) toward the lock target he had when the hold began, or one he switches to on purpose (lock press, wheel / flick). A lock that hops by itself (its target died) is not followed, and the aimed throw ignores it too (the cone search ahead of the facing picks the mark instead). The victim in hand is never tracked (when he grabbed his own lock target, the facing is kept, as before). The giant swing's spin still owns the facing while it turns.
12. **Sky toss follow**: follow jump 17.5 m/s (was 15) so the hero's apex (~5.1 m) meets the higher victim.
13. **Empty magic slot**: the HUD shows "Empty slot" (items keep "None left").
14. **Dummies after a well** get up where they land (like any knockdown); they do not walk back to their posts (Sandbox reset / `__game.resetDummies()` puts them back).
15. **Magnet end crush**: 8 damage, slam pushed 3 m/s out from the orb; a re-cast or Gravity taking over still just lets go (no crush).
16. **Aero pulse**: 4.5 m (+ the target's radius), 4 damage, knockback 9 m/s up 1.5; it hits dummies too (the barrier does) and a shield brute facing the hero blocks it like the barrier's ticks (still pushed back).
17. **Shotgun falloff**: 5 per pellet up to 2 m, linear to 1.5 at 7 m.
18. **Spread burst**: stratified random (one shot per slice), own seeded stream (seed ^ 0x5eed5) so shooting never shifts the enemy AI's rolls.
19. **Rocket**: the direct victim's two hits land in the same step (8 then 22).
20. **Scythe orbit on a target**: ring tightened to 1.2 m round the target (the 2.5 m hero ring would circle an imp without ever touching it); glide 22 m/s; home 30 frames before the end; a target that dies sends it home at once to finish its time round the hero.
21. **Sweep exceptions**: gauntlets Cross, Body Blow, Rising Knuckle, Rising Sun, Sky Jab I / II, Sky Hammer and Dawn Follow are straight blows (no sweep) even though the arm travels sideways from its chamber. Full 360s stay unswept.
22. **Chain look**: 54 links, 11 cm -> 6.5 cm wide, link length 1.5x the pitch (they overlap so they read interlocked), blackened steel with a bright spec edge and a faint heat tint that follows the core; the core glows cool at rest and hot in active windows; the tip is a steel dart (elongated octahedron) whose glow follows the core. **Rest look (decided)**: a short loop hanging from the right hand, the tip just off the floor beside the right leg, all within ~2 m of the hand (round 9's leather lash trailed 3.2 m across the floor).
23. **Scythe on the back**: diagonal (10 deg off vertical, tilted 9 deg back, following a third of the torso twist and a third of its lean), head up behind the LEFT shoulder with the crescent curving over the head to the right, butt tucked behind the right hip: the shaft crosses hero.glb's harness strap (right shoulder -> left hip) in an X instead of continuing its line (the first build had the head behind the right shoulder). The sword stays hidden while the scythe is equipped (as in round 9: one weapon on the back); the scythe is not shown at all while another weapon is equipped. It stays in hand 0.45 s after an attack so combo gaps do not flicker it to the back; a jump / glide / cast / shot puts it away at once.

## Screens

- Whip: `wh-lunge`, `wh-sweep`, `wh-chain` (close, at rest), `wh-chain-crack`, `wh-zip`, `wh-snatch`, `wh-reel-brute` (now on heavy), `wh-idle`
- Scythe: `sc-sweep`, `sc-throw` (the pause branch, unlocked), `sc-throw-lock` (orbit round the lock target), `sc-back`, `sc-back-front`, `sc-run`
- Magic: `mg-magnet-crush`, `mg-aero-pulse`, `mg-empty-press`, `mg-gravity-dummy`
- Guns: `gn-shotgun`, `gn-spread`

```
npm run capture -- --screen wh-lunge,wh-sweep,wh-chain,sc-sweep,sc-throw-lock,sc-back,mg-magnet-crush,mg-aero-pulse --burst 8 --interval 3 --size 1280x720
```

Removed / changed: `wh-zip`, `wh-snatch`, `wh-reel-brute` press heavy; `sc-throw` and `md-scythe-throw` use the s1 s2 pause branch.

## Review fixes (after the first merge)

- Scythe back carry (superseded after playtest 2, see "Playtest 2" below: the "pole through the chest" was hero.glb's harness strap, second review): it was parented to the torso, so the idle twist (-25 deg) and the run's 22 deg lean swung the 2.2 m pole through the chest. It now sits in the hero root's frame at the torso joint, following half the twist and a third of the lean, tilted back 9 deg (`HeroGear.followBack`); the empty right hand hangs relaxed while standing. `tests/weapon-carry.test.ts` checks head, butt, shaft middle and blade tip stay behind the back, idle and running.
- Chain: rests 2.4 m out (was 3.2 m: 3 m of chain trailed across the floor toward the camera); lighter steel links (contrast on the orange looks); the chain lets go of a caught victim over 0.22 s (right after a reel it shot 8 m out past the target); no trail on a reel's latch window; whip trails at 55% brightness and cut where the hero dashed / reeled between samples; Comet Lash flings the chain straight out instead of an overhead roll.
- Gravity / Magnet on dummies: the dummies were pulled all along; the framing cut them off and an untinted upright post in the clump read as untouched. Dummies now tint and drift in a well like enemies.
- Magnet end crush: the hold ticks left an air hang on the victims, so the slam's bounce floated ~1 m up tilted; a slam now clears the hang (`VictimBody`, bounce ~0.4 m).
- Empty magic slot: `.hud-slot.empty` came after `.hud-slot.denied` in hud.css and overrode its red flash; the denied rules now come last.
- Not bugs: the magenta / cyan glows in the neon screens are the neon look's own lamps (`neonLights` at (3, 2.5, -9) and (8, 2.5, 6), next to those screens' spawn points: the screens moved to the eclipse look); the stray letter by the style meter is the rank-up word ("Blazing") wiping in mid-animation.

Second review:
- The dark diagonal bar across the chest in the scythe front view is hero.glb's own harness strap (contract: "harness strap across the chest", material `heroStrap`); `sc-strap-ref` (gauntlets, no scythe) shows the same bar. The model's colours stay as designed (decision round 10), so it was left as is. `tests/weapon-carry.test.ts` also checks the shaft never enters the chest volume. The free right hand now swings when running (it bobbed like a sword arm and read as stiff).
- Chain slack: after a move's last hit the chain is reeled back to the rest loop within 9 frames; windups start gathered (2.6 m, not 4-5 m out on the floor); the rest loop lies beside the right hand (115 deg, 2.1 m) instead of straight back toward the chase camera.
- Bloom: the Gravity ball's light is a small dim flare (a full-size one every frame stacked into a white ball over the victims); whip crack flashes and the generic heavy-hit flash / rings are smaller, so the victim stays visible.

Third review (structural chain fix):
- The chain now has a drawn length of its own (`whipRig.ts` REST_LEN / REEL_IN / PAY_OUT): it pays out to the full 6.2 m for a move's windup and hit windows (and the charge twirl, or to reach a caught victim) and is reeled in to 2 m at 32 m/s as soon as the last hit window is over; no chain point is ever farther from the hand than that length, and the sag is measured against it. After a lash has caught a victim (reel / pull) it only pays out again for a later strike window. `tests/whip-chain.test.ts` runs every ground whip move on the real View and fails if any chain point is more than 2.4 m from the hand 10 frames after the last hit window or under the floor (it failed on the previous build: 2.4-3.5 m), plus the rest pose and a real Comet Tether reel.
- Hit flash: the heavy-hit flare is smaller and dimmer (the victim reads through it).
- Scythe carry mirrored (decision 23 above) so the shaft no longer lines up with the harness strap.

Fourth review:
- The chain length was integrated with the render dt, so a capture burst (one draw per 3 sim steps) reeled it 3x slower than the game: it is now a pure function of the move frame (`WhipRig.chainLength`), reeled in at 60 m/s (4 frames), and `tests/whip-chain.test.ts` renders every step and every 3rd step and allows 5 frames after the last hit (red on the previous build: 27 failures).
- Rest look (decided, supersedes the "loop at the waist" note): the chain hangs from the right hand down the right side, tip just off the floor beside the foot (REST_LASH 0.75 m out, 0.3 m up).
- The "baton" under the right fist in the scythe front views was the whip handle (whip.glb): `visible` started false, so the constructor's setVisible(false) returned early and the handle stayed shown under every other weapon. Fixed; `tests/weapon-carry.test.ts` checks it. The scythe butt is tucked behind the right hip (20 -> 10 deg off vertical).
- Heavy-hit burst: fewer, smaller sparks and a dimmer ring on top of the smaller flare.

Fifth review:
- The chain started where the fist was a moment before: `handStart` forced only the lash anchor's world matrix, which reused its parent's (the handle's) cached one, and any shape blend moved the hand end too. The whole node chain is now recomputed top down and the hand end stays pinned through blends; `tests/whip-chain.test.ts` checks on every frame that the first chain point is the handle's lash anchor, the links run from it and the dart sits on the chain's end.
- Rest look (final): the tip rests under the held-out right fist, just off the floor, so the chain hangs from the fist in a loop down to the floor and up to the dart.
- Windups: the chain stays gathered (REST_LEN) until 4 frames before the first hit window, then pays out; the sweep windup is held up beside the hero. `wh-sweep` is filmed from the front so the swing's start (behind the hero) is not drawn across the HUD.

Playtest 2 (#3, "the scythe seems to float when walking, not attached"):
- The carry sat in the hero root's frame and followed 35% of the torso's lean / twist, read back with atan2 (which wraps at +-180 deg when the hips roll or somersault). Measured shaft-to-back gap (rays from behind against the torso and hips): 0.13-0.17 m standing, 0.21-0.22 m walking and running, ~0.3 m in Quick Run and the glide; the dodge roll, Quick Run's roll and the air-jump flip drifted it up to 1.4 m off and turned it ~126 deg in one frame through the body; the hurt poses sank it 0.5-0.7 m into him. The `sc-back*` screens look from the front and hid the gap.
- Now strapped to the torso like the sword: `heroScytheBack` is a child of the torso with a fixed transform (the same roll and flip, so the tall carry with the blade above the head stays); `followBack` is gone.
- Follow-up 1, contact along the back: a fixed 9 deg backward tilt touched only at the waist and stood ~10 cm off hero.glb's shoulder blades (its shaft already grazed his hair in the glide). The tilt, the depth and the sideways place are now fitted once when the rig is built (`fitBackCarry`, `src/view/rig/backCarry.ts`): the straight shaft rests on both the shoulder blades and the lower back (5 mm off the torso; the pelvis, as it sits in the idle stance, turned 25 deg under the strap, may touch it 5 mm deep). A shaft resting on both lies where the back of the head is (head, shoulder blades and seat line up when standing straight), so the middle slides left, 1 cm at a time (up to 14 cm), until the shaft clears the head by 1.5 cm in every stance pose's head turn; when no place does, it stays put and tilts as far forward as the head allows. Fits: hero.glb 9 cm left, tilt -1.7 deg, both points 5 mm off; fixtures 6 cm left, tilt 0 deg; primitives (five hair spikes reaching back and out) stay at the old place, tilt -5.8 deg, head-limited: 1.3 cm off the shoulder blades, 5 mm off the belt. With the shaft beside the head instead of behind it the butt comes in toward the spine.
- Follow-up 2, the floor (`HeroGear.placeScythe`, every frame; the floor from `stage.ground.floorAt` under the hero; the pole went up to 1.24 m under it in the rolls): the carried scythe is hidden for the whole ground roll (the dodge roll in any direction, standing, running or locked on, and Quick Run's burst roll: the rig's roll is on) and back the first frame after it that all of it is 2 cm above the floor; outside rolls it hides from the frame any of it would be drawn under the floor and shows again once it has stayed 2 cm above it for 0.1 s. A plain 3 cm cut-off blinked with hero.glb's lying sway (its blade rocks 0.3-3.2 cm under the floor), and the floor check alone popped hero.glb's crescent in for one frame mid-roll in forward and back dodges (`BBBBBB--------B----BBBB`: the butt dips 1-2 cm under the floor again as he rises). Measured: every dodge roll hides it for exactly its 21 frames (`---------------------BBBB`), Quick Run's burst roll for 15, knocked down the whole time (all bodies, no blinking); shown after a roll, its lowest point is 0.25 m or more over the floor. The sheathed sword dips up to 0.26 m in the same rolls (its hilt, beside his shoulder) and 0.11 m knocked down (the scabbard under him); left unchanged: in side captures it stays hidden by his body and the roll's smear.
- `tests/weapon-carry.test.ts` plays idle, walk, run, Quick Run with its roll, dodge rolls in four directions (from standing, out of a run and locked on a dummy; hidden in every frame of the roll, red on the floor-check-only build: 28 of 48 failed), the air-jump flip, the glide and the stagger / blown / down hurt previews (down for a whole sway period) on the real View with the primitives and the fixture models: in every frame the scythe keeps its place on the torso, the shaft-to-back gap stays within -0.015 .. 0.03 m, the shaft keeps 1 cm from the head and the shown scythe is never more than 3 cm under the floor; it hides and shows at most once per scenario, is shown throughout idle, walk, run, the flip and the glide and in Quick Run after its roll; standing, the shoulder blades and the lower back are each within 2 cm (red on the first build: 20 of 24 failed). Side views: `sc-carry-*` screens in `tools/screens/scythe.json`, each with an `-off` primitive twin.

## Performance (chain whip)

`npm run perf -- --scenario crowd30,crowd30whip --runs 3`, the old tube whip swapped back in for the "before"
(same session, the machine was busy with the other builder's tools: most runs were CONTENDED and left out; the
numbers below are the clean runs only, so treat them as rough):

| Scenario | CPU p95 before -> after (ms) | GPU p95 before -> after (ms) | Draws p50 before -> after |
|---|---|---|---|
| crowd30 | 8.92 -> 7.59 | 7.40 -> 6.85 | 623 -> 628 |
| crowd30whip | 8.07 -> 8.29 | 7.63 -> 7.55 | 654 -> 672 |

The chain adds one thin-instanced mesh (render, outline, shadow passes: ~+18 draws with the whip out); CPU and GPU
stay inside the run-to-run noise, far under the 16.7 ms budget (`perf/baseline.md`). Link matrices are rewritten
in place every frame (54 x 16 floats, no allocation).

## Tests

`tests/sweep-poses.test.ts` (new: every sweep matches its pose), plus round 11 cases in `tests/combat/combo.test.ts`,
`whip.test.ts`, `scythe.test.ts`, `arsenal.test.ts`, `tests/combat-grapple.test.ts`, `combat-heavies.test.ts`,
`heavies-audit-world.test.ts`, `mobility-world.test.ts`, `arsenal-world.test.ts`, `whip-world.test.ts`,
`scythe-world.test.ts`, `round9-review.test.ts`, `tests/hud/hudState.test.ts`.
