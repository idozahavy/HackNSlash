# Playtest 2 (user, keyboard + mouse, arena + field, 2026-10-03)

Raw notes from the user's second hands-on session. Each item is either a bug (verified by a sub-agent,
fixed, then the fix verified by a sub-agent) or a feature (a decision in `decisions.md` first). Big items
may be parked for their own session so each fix gets a clear context.

| # | Note | Kind | Status |
|---|------|------|--------|
| 1 | Hero hair looks good from the front but not from the sides. Check **every** 3D model from all sides: 16 directions around plus some views from above and below | Bug (art) + tooling | Done (merged): all-sides model check tool + new hero hair and eyes |
| 2 | Style ranks are too easy: SSS comes very quickly. Rethink the scoring | Feature (decision) | Done (merged) |
| 3 | The scythe floats beside / in front of the hero while walking and is not attached to him (images 1, 4) | Bug | Fixed (merged) |
| 4 | Changing scene reloads the page on another URL; it needs to be seamless for real gameplay | Feature (tech) | Done (merged 2026-12-26): switches in the page, `npm run scene-check` |
| 5 | Field: the hero has a hard time moving forward at a courtyard doorway (image 2) | Bug | Fixed (merged) |
| 6 | Field: upper wall surfaces flicker, and the hero ends up inside the wall structure on a courtyard wall top (image 3) | Bug | Fixed (merged) |
| 7 | Shift should run; the magic deck moves to another key (the note was cut off before naming the key) | Feature (input, ask) | Done (merged) |
| 8 | Moving straight toward the camera with no lock-on, the camera ends up very close to the hero, even with no wall in the way; distracting | Bug (feel) | Fixed (merged); 11a built, review PASS WITH NOTES, smoothing fixes in progress |
| 9 | Hitting the shield brute from behind makes it face the hero instantly, with no turn and no animation; it should not turn that fast | Bug | Fixed (merged 6c26479); flanking counter open |
| 10 | Some shadows are cut off with a straight edge (image 4, left side) | Bug (render) | Fixed (merged) |
| 11 | More than 3 enemies at once is very hard: they all attack at the same time. Maybe an enemy AI difficulty mode | Feature (decision) | Done (merged); brute walk-round speed follow-up running |
| 12 | Field: thin blue lines run down the courtyard's brick walls (image 5) | Bug (render) | Fixed (merged) |
| 13 | Make running 50% faster (normal run is 7.5 m/s, Quick Run 1.6x = 12 m/s; which one is asked) | Feature (user specified) | Done (merged): run 11.25 m/s, dodge 21 m/s |
| 14 | Gun projectiles come out of only one side: dual pistols fire every shot from one gun (image 6) | Bug | Fixed (merged) |
| 15 | When running, the hero should carry more momentum so he can run up steeper climbs | Feature (user specified) | Done (merged) |
| 16 | (found by the #1 check) The ink outline hides every surface within 14 mm of another: dark patches on the hair, no eye whites, hidden coat lining, glow seams and soles | Bug (render) | Fixed (merged) |
| 17 | (found by the #8 fix) Field decor trees have no collision: the hero runs through trunks and the camera can sit inside a canopy | Bug | Fixed (merged) |
| 18 | Add running and gliding sounds | Feature (user specified) | Done (merged) |
| 19 | No sound when the style rank drops (`src/audio/eventSounds.ts:82` plays rankDown) | Feature (user specified) | Done (merged) |
| 20 | Some enemies with arms should climb and jump to reach the hero, even when he stands on a wall | Feature (decision) | Built on a branch, not merged: visual fixes and the code review are open (see "End of session (2026-12-26)") |
| 21 | Lock-on stays armed after a fight: once the last enemy dies, the next enemy that comes close is locked automatically, so G is pressed once, not once per fight | Feature (user specified) | Done (merged) |
| 22 | The game must perform well with over 100 enemies around the hero | Perf (user specified) | Done (merged): sim 2x faster, render: 100 enemies within 16.7 ms CPU p95 |
| 23 | Add more enemy types | Feature (decision) | Decided (charger, blink, harrier, bomber, knight); own session |
| 24 | More scenes, 100 times bigger, maybe procedurally generated so they are light on network and can be edited and changed dynamically over time | Feature (decision) | Plan done (design/round12/worlds.md); D1-D12 answered 2026-12-26; M1 built on a branch, not merged: review fixes half done (see "End of session (2026-12-26)") |
| 25 | (found reviewing #12a) The dodge roll reads badly at 21 m/s: a headstand / breakdance pose mid-roll, a flat body sliding ~1 m per frame, a 90 deg yaw pop mid-roll, a blocked roll keeps playing in place against a wall with the sword poking through it, the blade flails in the recovery ; also the run / Quick Run upper body: the sword arm frozen straight back, the free arm swinging on a straight elbow, speed lines drawn over the hero ; the held sword still clips the floor in 5 roll frames (deepest 0.59 m) and the boots skid 10-13 cm after touchdown with the real model | Bug (animation) | Rounds 1-3 merged (round 3, 2026-12-26: stairs, chase / wall roll, coat tails); leftovers under "End of session (2026-12-26)" |

## Images

- `playtest-2/1-arena-scythe.png`: arena, the hero stands with his hands at his sides while the scythe
  stands upright beside him, not in a hand and not on the back. (The note put "image 1" on the
  scene-change line; the picture shows the scythe, so it is filed under item 3.)
- `playtest-2/2-field-doorway.webp`: field, the hero from behind facing a courtyard doorway between two
  purple brick pillars, the courtyard floor visible through the opening; the spot where moving forward
  is hard (item 5). The scythe rides high on his back here.
- `playtest-2/3-field-wall-top.webp`: field, from above: the hero on a red brick courtyard wall walk,
  his legs inside a pink brick crenellation block; the flicker is on the upper wall surfaces (item 6).
- Image 4 (sent in chat, not saved): a field courtyard (brick paving; first noted as the arena, the arena floor is cobbles), the hero from behind facing a shield brute, his arms spread
  wide while the scythe hangs in front of his upper body; on the left of the brute a dark shadow patch
  ends in a straight edge (items 3, 10).
- `playtest-2/5-field-wall-lines.png`: field, inside a courtyard next to its brick wall: thin blue-purple
  vertical lines, evenly spaced, run the full height of the wall and down one corner (item 12).
- Image 6 (sent in chat, not saved): field, the hero with both pistols raised, firing: the muzzle flash
  and the line of shots come only from the gun on the screen's right; the left gun never fires (item 14).

## Verification notes

**#9 brute snap-turn** (verified headless): `src/sim/world.ts:713` sets an enemy's yaw to face every hero
hit in one step (159-180 deg; the brute's own turn is 2.1 deg per step), and `:803` does the same for
splash hits. It is training-dummy behaviour carried over to all enemies. Imps, gunners and wisps snap too.
Hidden behind it: `bruteBrain` (`src/combat/ai.ts:127`) attacks without checking its facing. Fix
(follows the note "turn slowly like a moving enemy"): enemies turn at their own turn rate after a hit,
the brute attacks only within 30 deg of facing the hero, hit reactions follow the hit direction,
legs step while turning in place, training dummies keep facing the hit.

**#11 crowd pressure** (measured headless, 20 s, seeds 1-3): melee attack tokens exist (max 2,
`src/combat/ai.ts:171`), but ranged enemies bypass them, a freed token is taken on the next step, 50-62%
of attack starts come from behind the camera, the imp claw telegraph is 12 frames and nothing grants a
grace window after a hit. Six mixed enemies deal 13 HP/s to a standing hero (KO in 3-4 s); guarding
with lock-on still takes about 1 hit/s, mostly from behind (guard covers +-75 deg). No difficulty
setting exists. Options (measured in-memory variants): an attack director with Easy / Normal / Hard
presets (ranged share the slots, a gap after a slot frees, no slot for enemies behind the camera on
Easy / Normal, damage scaling): Normal = 7.2 / 3.3 HP/s standing / guarding with 6 enemies.

**#2 style scoring** (measured headless, real World, 90 s per bot; a JS copy of `style.ts` replays the
recorded hit streams frame for frame): mashing the blade light string on 5 imps reaches SSS in 8.7 s and
holds it 100% of the time (24 s on a dummy). Three causes, all needed: (1) decay waits 1.5 s after the
last gain, so it never runs while hitting: SSS is a bank of 560 points, not a rate to hold; (2) every
target a swing touches pays full points, so crowds multiply (55-62% of a masher's points come from the
2nd+ target); (3) a repeated 4-move string still pays x0.7, so variety barely pays (masher 24 pts/s vs
all-weapons 26 on a dummy). Options: A. DMC-style drain that runs even while hitting and rises with
rank, 12-use repetition memory, extra targets capped, a hit drops two ranks (mashing sits at C, varied
two-weapon play reaches SSS in 21-24 s and holds it about half the time); B. retune today's rules
(only a fresh move pauses decay, 8-use memory, extra targets pay 30%, a hit drops two ranks: varied
play reaches SSS in 13-15 s); C. B plus variety gates (S / SS / SSS need 6 / 8 / 10 distinct moves in
the last 10 s, SSS across two weapons).

**#14 one-sided shots** (verified, models on and off): every gun spawns its shots from one hero-local
point (+0.30, 1.30, 0.50) (`src/combat/guns.ts:29`, `src/sim/world.ts:1463`), 0.72 m from the right
pistol and 0.84 m from the left; the view alternates the flash and recoil R / L on its own
(`src/view/feedback.ts:48`), so every second shot flashes left while its bullet leaves the right elbow.
Tracers start 1 m behind the spawn point for ~3 frames (`src/view/projectiles.ts:553`). Shotgun, rocket
and spread shots start 0.45-0.66 m behind their barrels; the enemy gunner's 0.89 m behind its gun. Fix:
the sim alternates the pistol hand per shot (Ebony & Ivory; the flash already alternates) and spawns
from each gun's muzzle with a barrel check, the view follows the sim's hand, tails never reach behind
the spawn point, damage per distance from the hero unchanged. Noticed in passing: enemy bullets look
the same as the hero's (`projectiles.ts:95`, `:258`).

**#1 models from every side** (24 views per model: 16 around, 4 from above, 4 from below, through the
game's own model code; sheets in the session scratchpad): the hero hair reads only from the front. The
locks are wide flat petals that turn into blades from the side; the temples and ear area are bare; the
back is a smooth white dome with a seam, six short horns and two nape claws (a helmet); from above a
bald dome with spikes around the rim; one long lock floats 6-8 cm off the left cheek; three locks fold
over themselves. `public/models/hero.glb` is byte-identical to `design/models/production/characters.py`
`hero()` (ChatGPT pack v1): hair is 4,104 of 19,256 triangles, and every model is under the contract's
triangle minimum (hero 32-80k). Other models: hero coat tails and collar back are flat boards, the eyes
are plates standing off the cheeks; imp ears, mouth plate and tail tip are flat cards; wisp mask is a
flat plate; a faceted brute hump hides its head from behind and above; gunner skirt and back plate are
boards; the spread gun's grip block floats 6 mm off its body. Clean from every angle: dummy, sword,
scabbard, gauntlets, whip, scythe, pistol, shotgun, rocket.

**#16 outline** (found by the #1 check): the ink outline (0.014 m in every look) writes the depth of
its inflated mesh and opaque meshes draw in creation order, so anything within 14 mm of an earlier
surface is inked over: 21% of the hair (the dark patches on its sides and back in the game), 78% of the
irises and the eye whites, all of the red coat lining, the bracer glow seams, half the soles.

**#8 camera too close** (verified, field): the camera's wall ray starts at its trailing orbit centre and
hits the hero's own physics capsule when he runs toward the camera (the character controller's capsule
was never moved to `BODY_LAYER`, `src/sim/player.ts:357`), so the camera eases to 0.5-0.8 m from his
chest (idle 6.4 m). The ray is on in the field only (`src/view/view.ts:181`). Milder, both scenes: the
look-at point lags twice (`src/view/cameraRig.ts:95`), so the hero grows 7 / 12 / 20% at 7.5 / 12 /
18 m/s and his feet drop behind the HP bar. Fix: the hero's capsule joins `BODY_LAYER`; the camera
follows the along-view distance at 30/s (sideways lag kept); the wall ray on in the arena too.
Noticed in passing: trees have no colliders, so the camera can pass through a canopy.

**#3 scythe carry** (verified, models on and off, arena and field): the back-carry node is a child of
the hero root, not the torso (`src/view/rig/heroGear.ts:315`), placed at the torso joint plus a fixed
offset that follows only 35% of the twist and none of the lean, so the shaft hangs 0.13-0.31 m off the
back (idle to Quick Run), flips 126 deg in one frame through the body in rolls and flips (atan2 wrap),
and sits up to 0.69 m inside the chest in hurt poses (image 4). It was moved off the torso in round 11
for a "pole through the chest" that turned out to be hero.glb's harness strap. The sword's scabbard
(a torso child) stays at 0.027 m. Fix: strap the scythe to the torso like the sword, keeping today's
tall carry, with the rest depth measured per body. Open looks for the user: a lower diagonal carry;
a stow animation instead of the instant hand-to-back jump.

**#10 cut shadows** (verified in the field, plaza towerfoot courtyard, an exact match of image 4; the
arena cannot produce it): one 2048 PCF shadow generator on the sun, pinned 34 m up-sun of the world
origin with a fixed depth range 1-90 m (`src/view/stage.ts:63-69`, `:117-119`), sized for the arena
(radius 17.5 m). The field's play area reaches ~89 m, so receivers past the range read as lit and
casters past it are clipped: shadows stop on a straight line. 30-100% of courtyard floors get no
character shadows (plaza hollow: none). Also the merged tree meshes stretch the shadow map to
260 x 152 m (12.7 cm texels: blurry blobs). Fix (queued): a fixed-size shadow box that follows the hero
(texel-snapped, depth 0-160 m, edge falloff, bias retuned): no measurable cost, 2.9 cm texels, shadows
fade 30-40 m from the hero instead of cutting off. Cascades would cost ~2.4 ms GPU + 4 ms CPU.

**#5 doorway / #15 slopes** (verified, all 17 doorways walked headless, image 2 = highcourt south gate
in plaza): the hero cannot climb about 28 deg or more at run or Quick Run. `src/sim/player.ts:1491-1493`
copies the controller's slope-bent velocity back into the hero's speed (a cos^2 loss every step that the
run's acceleration cannot refill) and the floor snap (`:1503-1518`) pushes the capsule into the uphill
face; Havok's own slope / step settings are never set (`:357`). Ramp sweep: 20 deg 5.7 m/s, 26 deg 3.5,
30+ deg dead stop; Quick Run is slower than running above 20 deg. Courtyard pads blend over 5 m
(`src/sim/terrain.ts:510`), so the hillside courtyards get 33-45 deg ramps right at their gates: 7
doorways block in one direction (the crossing north gate by a 0.35 m bridge-deck lip; steps over 0.2 m
block the hero, so the rampart stair's 0.55 m steps do too). 7.2% of the map is 28+ deg. A prototype
of the velocity / snap fix climbs 30 deg at 5.6 m/s and 40 deg at 4.4. Also: a Jump pressed just
before a ledge grab fires after the climb.

**#6 wall tops / #12 lines** (verified): merlons and doorway pilasters are visual only (no colliders;
`src/view/field.ts:700-731` vs `src/sim/ground.ts:205-219`), so a wall-kick climb lands the hero
inside a merlon (image 3 reproduced). The flicker is the coping box's top lying exactly on the wall's
top (`field.ts:701`, `coping()` `:237-243`, the tower shell) plus the outline's inflated depth (#16):
the navy outline colour wins the depth fight on 7-19% of the wall top, varying per frame. The blue
lines are outline pixels on near-coplanar faces too (a doorway pilaster's side face on the doorway's
end plane); one full-height jamb line reproduced, the evenly spaced lines on a plain wall did not.

**#4 seamless scene switch** (analysed; a throwaway in-page prototype ran 10 arena <-> field switches:
no growth in meshes, materials, GPU textures, effects or observers, Havok creates = releases, the
switched field's sim snapshot equals a fresh `?scene=field` load): today's reload takes 3.7-4.2 s into
the field and ~1.0 s into the arena and drops pointer lock, the audio unlock and the loadout. In-page:
~3.2 s to the field, ~0.5 s to the arena (3.0 / 0.37 s with `Effect.PersistentMode`). 84% of the field
build is its terrain heightfield (`src/view/fieldArt.ts:106`): `rimDistance` (`src/sim/terrain.ts:110`)
runs twice per height sample and is 61% of the build (also the freeze on changing Area in the field);
caching it brings the field to ~1 s. Plan: one Session per scene (`{stage, world, view, debugView}`, a
new Babylon Scene each switch); `World.dispose()` (enemies, the hero's controller, dummies, before the
Stage); `Game.switchScene()` behind a fade with a re-entrancy guard; fix three retainers that keep old
scenes alive (`game.ts:148` closure, the menu's captured world `game.ts:281`, Babylon's cached CHARLIGHT
effect); `?scene=` kept in the URL with `history.replaceState`; a one-command `npm run scene-check`
(N cycles, counts, Havok balance, GC reachability, frame time, parity). Size M (4-6 h) + the field
speed-up S-M. Needs the user's choices: transition, what carries over, menu behaviour.

**#9 fix review** (independent, PASS WITH NOTES; 626 tests green, captures with models on): a brute hit
in the back keeps its shield away, lurches forward, turns back in about 1 s with stepping legs, and its
bash after the turn lands; front hits are still blocked; imps and gunners stay turned through hitstun.
Open for the user: a hero who steps back behind the brute after every string can keep it helpless (a
bot killed it in ~9 s while it attacked 0 times; with the old snap it attacked 10 times). That matches
"slow turners can be flanked" (`decisions.md:50`), but a counter (armor after N back hits, a telegraphed
shield sweep or a turn-around shove) is a design choice. Builder choices to confirm: the brute starts
an attack only within 30 deg of facing the hero; a flanked brute turns on the spot and walks slower the
further it faces away; Gravity / Magnet turn their victims at 10 rad/s instead of instantly. With the
sandbox AI off, an enemy hit in the back now stays turned away (before, it faced every hit).

**#8 fix** (dabf61e, before review): field camera-to-chest running at the camera 6.20 / 6.04 / 5.96 m at
7.5 / 12 / 18 m/s (was 0.76 / 0.52 / 0.40); arena hero size +2.5 / +4.8 / +6.3% (was +7.2 / +13.6 /
+19.7), feet 73-75% of screen height (was 79-89%); courtyard walls still pull the camera in. The arena
ray stays off: its ring wall is an invisible collider with open plaza beyond, and the ray pulled the
camera to 1.2 m there. Leftovers: lock-on strafe target at 43-48% across (was 49-50%); courtyard
pull-in leaves the camera 1.4 m from the chest with the feet under the HP bar (pre-existing); arena
lamp posts near the camera outside the ring wall.

**#3 fix** (e4b5bd2, follow-up in progress): the carried scythe is a torso child with a fixed transform
and a rest depth fitted once per body by rays from behind (primitives z -0.276, hero.glb -0.245); its
slide relative to the torso went from up to 2.07 m per frame to 0. Gap to the back, models on: idle
0.173 -> -0.003 m, Quick Run -0.43..0.95 -> 0.025..0.033, dodge roll -0.42..0.97 -> -0.003..0.033,
blown -0.52 -> -0.007, down -0.71 -> 0.014. New artifact sent back: strapped, the long pole stabs up to
1.27 m through the floor for 5-7 frames of each ground roll (rule being added: the carried scythe hides
while it would sink below the floor), and the 9 deg tilt leaves it ~10 cm off the shoulder blades (tilt
being fitted for two-point contact). Found in passing (hero rig, pre-existing): Quick Run cuts the
dodge roll at ~80% and the whole body snaps ~90 deg in one frame.

**#20 enemies reaching a hero on a wall** (investigated): enemies are direct-chase walkers on the
ground plane with no pathfinding and no vertical logic (`src/combat/ai.ts:103-165`; `Enemy.act` moves
only in x / z, `src/sim/enemies.ts:109`); they step up 0.6 m (`src/sim/ground.ts:46`) and treat
courtyard walls (9.2-11 m, fence solids) as infinitely tall. With the hero on a wall top, melee enemies
stall at its base and their attacks miss on the height check (`src/combat/geometry.ts:28`); gunners and
wisps still hit him. A courtyard wall top counts as inside the courtyard, so the wave stays live
(`src/sim/zones.ts:156`). The imp is the natural climber: long clawed arms, speed 6, a lunge pose to
reuse; `MotionSeg.up` / `gravity` exist for the hero and could drive an enemy leap.

**#8 fix review** (independent, PASS WITH NOTES; 622 tests green): no regression from the hero capsule
joining `BODY_LAYER` (10 headless scenarios incl. wall kicks, ledge climb, tower climb, courtyard escape,
seals closing, a crowd and grapple throws: every frame identical old vs new); running at the camera the
hero grows +2.8 / +5.3 / +6.3% at 7.5 / 12 / 18 m/s and the camera stays at 5.96 m or more; lock-on
framing balanced around the centre (target 43-48%, hero 53-60%). Follow-up applied before merge: the
follow made refresh-rate independent (was +1 point at 144 Hz). Open (pre-existing): a courtyard wall
still pulls the camera to ~1.4 m from the chest (hero fills half the screen, feet under the HP bar),
right where courtyard fights happen; arena lamp posts outside the ring wall sweep past the camera.

**#14 fix review** (independent, PASS WITH NOTES; 642 tests, 23 bursts): pistols alternate R / L and
each shot and flash comes from its own gun; reach is unchanged for every gun, pistol and rocket damage
equal old vs new (seeded side-by-side); point-blank reflects, hugging imps, seals (old code leaked 1-7
shots through a closed seal from 0.6-1.2 m; new none) and walls all check out. Sent back before merge:
the shotgun / spread cone now starting 0.6 m forward is a 20-43% close-range buff (cone to be widened
by the distance ratio); shots with no target fly 0.35 m higher and miss imps past 9 m (regression); the
flash is a fixed world spot left behind while running / jumping; firing in the air-jump flip points the
guns down; rocket splash (and Fire) reach through walls. The new upper-body gun stance while running /
in the air is kept (reads like Dante).

**#16 / #1 fix review** (independent, FAIL on the tool, outline PASS WITH NOTES): the ink hull keeps
silhouettes outlined in every look (mirrored left pistol included), no outline through other
characters, eyes / lining / shoulder caps / pistol glow / hair no longer inked, the navy shards between
field walls gone, fewer draws (hero 282 vs 331, crowd 565 vs 661). Sent back: the turntable's neutral
mode never cleared the canvas between views (smeared sheets; `--strict` counted on them); the hull's
winding is read from the source mesh, not the drawn instance (latent mirror bug); silhouette lines are
about 2/3 as wide as before (to be matched to the old look); CPU cost of the custom pass to be measured.
For the hair rework: hair spikes seen end-on at 3/4-back views read as ink ovals (the back of the head
looks like a face).

**Eyes after the ink hull** (user: "the ink hull made the player's model eyes ugly"): the liked look was
an accident of the old outline bug: ink flooded the brow and upper lid, so each eye read as one heavy
dark wedge, half-lidded and calm, with a small iris crescent and a catchlight. The real geometry, now
visible, is pale almond whites, a large saturated slit-pupil iris and near-invisible brows: a blank
stare. Fix in the generator together with the hair rewrite (one head rework): a deliberate thick ink
upper lid and brow, less white, a darker round iris with a catchlight. The outline fix waits to merge
until the new head is ready.

## Session state (2026-10-03, stopped by the account's spend limit)

Every branch lives in `.claude/worktrees/agent-<id>` (branch `worktree-agent-<id>`). Uncommitted work
stays on disk there. Resume = re-run the review / finish the builder, then merge into main after an
independent review, running `npm test` + `npm run lint` on main after each merge.

| Item | Branch id | Commit | State |
|------|-----------|--------|-------|
| #9 brute facing | - | 6c26479 | **Merged** |
| #8 camera distance | - | c6608af | **Merged** |
| #14 guns | a5b1a69d709519878 | 06123f4 | Built + review follow-ups committed; final re-review was running |
| #10 shadows | acfa7eac7fa133218 | 6fa93eb | Built; review was running |
| #18 / #19 sounds | a4d20e2a59f99b0e8 | ea92ff4 | Built; review was running |
| #2 style | a150e172b94d19f7a | 7f4359b | Built; review was running |
| #21 lock-on | a8261e5edf9af4b48 | fc05730 | Built; review was running |
| #3 scythe | a3807738d5b2a7660 | 236a00a | Built + follow-up (two-point contact, hidden under the floor) committed; needs review |
| #5 / #15 / #13 slopes + run speed | a099be72e68789ed8 | 5fe75f1 + uncommitted | In progress (run speed 11.25 being added) |
| #16 / #1 outline + turntable | add3c2855b6f8a804 | 35b367c + uncommitted | Review FAIL follow-ups in progress (canvas clear, line width, CPU cost); merge together with the new head |
| #1 head (hair + eyes) | aead5a1f6bbe69808 | 623af17 + uncommitted | In progress (based on the outline branch) |
| #7 Shift run / 1-4 magic | af74a6b01dd57e7d4 | uncommitted (33 files) | In progress |
| #11 / #9 director + difficulty + brute stagger | a55c92c1ba651c352 | 597b3fb (WIP) + uncommitted | In progress |
| #22 perf 100+ | adadf5db3a8df1bd6 | a32a47b + uncommitted | In progress |
| 11a camera near walls | a9fba6c504a7e8afd | uncommitted | In progress (tests green with the climb, red-on-old check was next) |
| #6 / #12 wall geometry + merlon colliders, #17 tree colliders | - | - | Not started (after the outline merge) |
| #4 scene switch, #20 climbing imps, #23 new enemies | - | - | Decided; each its own session |

Worktrees a43d498bd31a6257a and a9bb467ce6216baea are reviewers' scratch copies of main (safe to remove).
After merging main moves on: new feature branches merge main in first. The gait clock from the sounds
branch (`src/sim/gait.ts` FOOTFALL) is where the run cadence for 11.25 / 18 m/s gets set after both merge.

**#10 fix review** (independent, PASS WITH NOTES; 633 tests, all four looks, no acne / shimmer, arena
shadows pixel-identical, no perf regression): one cheap tuning before merge: the 29-35 m fade shows at
the normal camera (a tree shadow ~30 m ahead disappears). Recommended in `src/view/shadowBox.ts:120`:
half 45, falloff 0.2, back 120, depth 230, bias 0.00057 (full shadows to 40 m, fade by 45 m, 4.4 cm
texels; covers the measured -116..+107 m depth sweep). Harder shadow edges: keep (match the arena).

**#5 / #15 / #13 built** (branch a099be72e68789ed8: 5fe75f1 slopes + steps, d14a49c run 11.25 m/s;
619 tests, 8 of 12 new fail on old code): all 68 doorway walks pass (worst 1.10x flat; 12 never got
through before); walkable to 33 deg, runs onto 38 deg at 11.25 m/s and 46 deg at 18 m/s, decay above
the limit 0.75 g sin a, slide back, 0.6 m steps (rampart stair walkable), buffered Jump cleared on a
ledge grab; approach ramps added at 5 gates. Havok does not clamp 18 m/s. Needs: independent review,
then merge; then set the run cadence in the gait clock's FOOTFALL (walk 2.4 steps/s, run 5, Quick Run 6
with a flight phase, +-39 / 42 / 50 deg swing) once the sounds branch is merged.

**Later results:** #7 Shift run / 1-4 magic built (branch af74a6b01dd57e7d4: 4a82bfc + 4adef98; 674
tests, input-check 19/19; needs review). #21 lock-on review PASS WITH NOTES; follow-ups sent to its
builder: no auto-lock while hanging / shimmying / climbing (it dropped the hero off ledges), auto-pick
cone narrowed to about +-60 deg, wheel while armed picks a target, a chirp when G arms, HUD weight / ink
rim nits. #10 shadow box tuning sent to its builder (half 45, falloff 0.2, back 120, depth 230, bias
0.00057). #14 gun re-review resumed. If any of these stopped mid-way, their work is in the worktree.

**#14 final re-review:** PASS WITH NOTES (659 tests; 334 of 451 seeded rows identical to the old code,
damage equal except point-blank 1.5 m spread / shotgun rows; rockets one frame early). Last three cheap
fixes sent (flip snap when guns go away mid-somersault, rocket frame, flash on gun swap), then merge.
**#2 review: FAIL.** Random multi-weapon mashing reached SSS in 15-23 s (each weapon has ~10 branch ids,
so random input rarely repeats); the HUD held a rank with an empty gauge and flickered letters 23-29
times a minute. Sent back: openers / first branches share one memory entry (tested: random mash tops out
at S, intended bots unchanged), a points band instead of the time hold, splash kill bonus, blocked hits
cost nothing, Aero ticks out of the memory. Open for the user: does cycling light strings across
weapons (L, Q every 4th press: SSS in 23.5 s) count as varied play?

**#22 perf, sim side** (branch adadf5db3a8df1bd6; behaviour identical: state hash equal at 0-150 enemies, crowd-check unchanged): sim p50 at 100 / 150 enemies 0.60 -> 0.37 / 0.98 -> 0.56 ms (arena), now roughly linear; fixes: `separate()` flat arrays (-24%), no pose sync on enemy colliders (-13%), static colliders ignore enemy capsules (field -26%, the hero on a new HERO_LAYER). MAX_ENEMIES 60 -> 150. Still render-bound: at 100 enemies CPU p95 27 ms vs the 16.7 ms budget (render ~77% of the frame: active-mesh evaluation 30%, instance-buffer refills 13%, glow 10%, shadows 7%). Render-side next: thin instances / merged rigid parts per enemy kind + a far LOD (expected -25..35% frame CPU), shadow casters and outlines only for near enemies, a fixed arena shadow box, re-measure glow. Open: a 100-150 enemy first wave freezes ~250 ms (rig prewarm sized for ~14; being fixed).

**Found while merging the faster run:** a double jump at 11.25 m/s could land on a 0.15 m shelf atop a
sealed courtyard gate and climb out over the lintel (fixed: an air landing needs a box edge within 0.2 m
of the hero's centre); random mashers rank higher at the faster run (style retuned for 11.25 m/s); the
moonward doorway shows a thin lintel sliver for one frame when running out (camera climb follow-up).

**#22 perf, render side** (branch a97c687e94faa721a, before review): enemy skin parts drawn as thin instances per kind part (PERF-015) and idle glow parts from one shared copy per kind (PERF-020). CPU p95 at 100 enemies 29.0 -> 13.6 ms (budget 16.7 ms: met), at 150 31.4 -> 14.3 ms, field courtyard 150 40.7 -> 19.2 ms (over); draws at 150 948 -> 581. Captures pixel-identical to capture noise. Measured and not worth it after these (< 10%): far LOD, near-only shadows / outlines, arena shadow box, glow include list, single-mesh blob shadows. Next costs: the per-frame matrix flush and the rigs' pose updates.

**Open for the user (found by the walls work):** the heavy launcher's 17 m/s rise plus one wall kick
gets out of every courtyard (pre-existing; under the rule "climbing out resets the wave" it is allowed,
the wave resets). Options: keep it / lower the launcher's rise / raise the courtyard walls.

**#25 round 2 review:** PASS on flat ground (run: bob the right way round ~8 cm, sword arm swinging, blade tip-up over the hips, no splits; Quick Run: no splits / punched arm, slip < 4 cm; walk: always a boot down, heel-to-toe, upright; side-view roll: one clean turn, sword in hand, no exit pop; locked roll and wall-roll soles fixed). Parked for a fresh session (round 3): stairs down reads as a crouched scramble (toe tips at the front edge, landings in the front third of a tread, one walk frame with no boot down); stairs up still bounds three treads a step and lands near the nosing; the chase-view roll's ball lasts only 3 frames then pops to an upright kneeling float with the blade at neck height; the wall roll still flips ~150-180 deg in one frame and stands up in one frame; the walk's planted boot drifts 10-20 px when the chase camera swings; nits: run head nod, far-arm "chicken wing", Quick Run push-off leg never extends, crouched walk, camera vertical judder on stairs, coat tails (rigid planks crossing the sword). No ankle joint (the reviewer advises against a contract change; the leftovers are foot placement). The gait clock now also shortens steps on slopes (call it a slope rule in the docs).

## End of session (2026-10-04)

Merged into main (all reviewed by an independent sub-agent, main green after every merge: 1025 tests,
lint, agents-sync, step-log, sfx-check, model-turntable --strict): #1, #2, #3, #5, #6, #7, #8 (+ 11a
camera near walls), #9, #10, #11, #12, #13 (+ 12a dodge), #14, #15, #16, #17, #18, #19, #21, #22, and
#25 rounds 1-2. The "Session state" table above is superseded by this section.

Next sessions, in a sensible order:
1. #25 round 3: stairs (down: toe tips at the front edge, scramble; up: three treads a step, landings at
   the nosing), the chase-view roll (ball too short, upright kneeling float), the wall roll (one-frame
   flip and stand-up), the walk's planted boot drifting when the chase camera swings, coat tails, run
   nits (head nod, far-arm chicken wing, Quick Run push-off leg), camera vertical judder on stairs.
2. #4 seamless scene switch (decided: fade + loading card, carry loadout / weapons / toggles, menu
   closes; plan in the #4 notes above).
3. #24 big procedural scenes: D1-D12 answered (design/round12/worlds.md section 10); next is M1 (recipe + 2D map).
4. #20 climbing imps and #23 the five new enemy types (decided; plug into the attack director).

Answered (2026-12-26, `decisions.md`): the sword stays in hand, trailing, while he runs; the heavy launcher + 1
wall kick courtyard escape stays, and climbing out no longer resets the wave.
Small follow-ups noticed: colonnade capitals sit 0.28 m above the pillar collider and plinths stick out
0.14 m; enemy bullets look like the hero's; arena lamp posts sweep close to the camera outside the ring
wall; the field courtyard at 150 enemies is over the frame budget (19 ms CPU p95).

## End of session (2026-12-26)

The user stopped the rounds here: merge what is finished, leave the rest on its branches.

**Merged into main:** a bug hunt's 12 fixes (reaction prompts and carried bodies through walls, gamepad chords, weather
after an Area switch, colonnade drawn inside its colliders, any press in a dodge roll comes out as it ends, climbing out
keeps the wave, a sealed courtyard's walls hold both ways), #4 the scene switch in the page, #25 round 3.

**Not merged, each on its own branch** (`.claude/worktrees/agent-<id>`, branch `worktree-agent-<id>`):

1. #20 climbing imps, `a232a0e15da07f9f1` (main's work already merged in). Works in the game, 224 related tests passed
   before that merge; nothing was run after it. The code review was stopped half-way. Its open questions: can an imp end up outside a
   sealed courtyard (then the wave can never be cleared), can hero and imp hit each other on the wall now that walls
   hold both ways, slots left held after a death / grab / freeze mid-climb, cost with 100-150 imps and the hero on a
   wall. Visual review, to fix: the leap onto a pillar slides off the front without attacking; hands inside the stone
   while climbing; no pose between edge and top; two climbers move in sync; grit at the head, not the hand; dark hands
   and feet vanish on the dark wall. Ask the user: a gunner or wisp in a sealed courtyard that loses its line to a hero
   on the wall walks back until it has one (builder's own rule).
2. #24 M1 big worlds, `a99777e0b5d87b21c`. The built and tested state is 873ff6c; the last commit is unverified work in
   progress on the code review's list: a road must exist to every courtyard / landmark / gate, grades sampled along
   the road, traps left in about 4% of new seeds (777777, 3041712678, 1697034193), hand-placed pieces must not vanish,
   NaN heights, duplicate ids, a step budget, refuse a newer `gen`. Then the map drawing: deep shadow and cliff look the
   same, saw-tooth ridges, missing labels (START on seeds 5 and 10), icons over each other, main road against path,
   water edge. Gallery: `qa/worlds/gallery.html` in that worktree (seeds 7, 8, 12 are the best). For the user to
   decide on the maps: more variety between worlds, quiet stretches between fights (now 11-14 s apart), gates in easy
   areas, landmarks on the empty ridges, 255-313 m of road per courtyard (the plan said 150-200 m).

**Leftovers of the merged work:** at the end of a roll up a stair he comes up slightly too high, then settles, and a
front boot can cut 0.23 m into a riser; running on stairs takes three treads in 2 of 12 stride phases; a roll at field
(-70, -49) puts sword and hand into a wall (cause unknown); the Quick Run push-off leg; the planted boot when the chase
camera swings (unchecked); melee has no wall check at the ruins outside sealed courtyards; a real gamepad was not tried.

Next: finish 1, then 2, then #23 (five new enemy types, 2D looks first). T-001 in `TODO.md` (the stamp, three mockups)
is also open.
