# Field rebuild (round 11 phase 19: hand-made map, physical edge, sealed ruin courtyards)

Built by the field builder, parallel to the combat-rules builder. Source: `design/decisions.md` "Round 11 /
Free-roam field" (map, map edge, encounter zones, zone count and waves, wall kick, ledges). Everything
below that the decision rows do not say is a detail picked here: listed under "Decisions made without the
user" for review.

## What was built

1. **Hand-made map** (`src/sim/terrain.ts`): the ground is authored shapes, not waves: ten plateau hills
   (`HILLS`: the Tower Rise east of spawn, the north ridge, the rampart and highcourt hills, the sword's
   mound, a few mounds), one dry river valley (`VALLEY`: a polyline with a flat sandy bed and eased banks),
   flattened pads under every courtyard and landmark (`PADS`), a gentle +-0.3 m authored roll so open
   ground is not dead flat, and the rim. It is evaluated once at module load into a 1 m height grid
   (`HEIGHT_GRID`, 201 x 201, ~5 ms); `heightAt` interpolates the grid over the same two triangles per cell
   the Havok terrain collider is built from, so the floor API and the hero's physics agree exactly
   (test: a Havok ray down at 400 random points matches `floorAt` within 2 cm). 1e6 `heightAt` calls take
   ~20 ms. The view draws the same grid (1 m vertices) and the authored shapes plus mountain ridges past it.
2. **Landmarks** (all data in `terrain.ts`, solids in `sim/ground.ts`, visuals in `view/field.ts`):
   - the **Tower** (same climbing route as round 9) moved onto the Tower Rise plateau, brazier beacon on top;
   - the **Giant Sword**: a 15 m blade driven into its mound north-east of spawn (blade faces take wall
     kicks, the crossguard is a ledge 11 m up, grip and pommel with an accent gem);
   - the **Moon Gate**: a 17.6 m stone ring on the north ridge with a glowing inner band; its collider is
     stepped rows, so the ring can be climbed like a stair of 1.2 m ledges up to the keystone (~14 m);
   - the **broken bridge** over the dry river on the avenue's line: two deck spans on piers with parapets,
     a 4.5 m gap to jump (the valley below is walkable), leading straight into the crossing courtyard's gate;
   - the **colonnade avenue**: two rows of columns from spawn south to the bridge, some broken short
     (platforms), architraves over a few pairs;
   - the **rampart** with its stair and wall walk, on its own hill, plus two return walls; broken walls and
     a broken arch dress the paths; the wall-kick corridors and the low ledge wall stay near spawn.
3. **Physical edge**: the rim is a closed ring of 36 cliff solids (`CLIFF`, 6 m thick, 200 m tall collider)
   along an authored, slightly irregular polygon (`RIM`, radius 88-92 m). They collide with the hero
   (Havok boxes), enemies and thrown bodies (`Ground.pushOut`, as fences), projectiles (`Ground.blocked`)
   and the camera. Visually: two ranks of tall faceted crags on the edge, a scree rise at the foot, the
   ground climbing into mountains behind. The invisible 90 m ring is gone; `World.bounds` (97 m) is only
   a last-resort circle past the cliffs.
4. **Encounter zones = ruin courtyards** (`ZONES`, `courtPieces`, `sim/zones.ts`): 8 walled courtyards
   (interior 15-20 m x 13-18 m, walls 1.2 m thick, 9.2-11 m tall with broken tops), each with 1-3 arched
   doorways (3.4 x 4.2 m under a lintel). Entering the interior (1.5 m past the inner wall faces) starts
   the wave and seals every doorway: a **portcullis** drops out of the arch (gate) or the **arch caves in**
   (rubble). The sim owns the seal colliders (a Havok box teleported into / out of the doorway, the same
   box in the floor API); the view animates the sim's `shut` value (0..1). A seal never closes on a body:
   it waits up to 30 frames for its doorway to clear, then pushes the hero into the courtyard and anything
   else out to its own side. Clearing the wave opens the seals (the gate winches up, the rubble blows
   out). The KH ring barrier (the position clamp), the ambush sigil, the menhirs and the wall of light are
   removed. Kept: a zone re-arms only after the hero leaves; no ambush at the enemy cap; a sandbox reset or
   clear inside a zone aborts the wave (back to idle, seals open). Courtyard walls and seals are fences for
   bodies (a knocked or tossed enemy never flies over them); a body that hits a wall, cliff or seal at 6 m/s
   or more is a **wall slam** (`wallSlam` event: grit, a thump, a small shake).
5. **Bigger waves**: 7-10 enemies in two seeded parts (`rollWave`): part 1 is about half the imps plus a
   wisp (tier 3: plus a brute); part 2 (the rest of the imps, the gunners, the other wisp / brute) comes in
   at the courtyard's inner corners and wall middles when at most a quarter of part 1 still stands
   (`reinforce` event). Mix per zone tier (`WAVE.mix`): tier 1 = 7-8 (imps, 1 wisp, 0-1 gunner), tier 2 =
   8-9 (+1 gunner, 1 brute), tier 3 = 9-10 (2 wisps, 1-2 gunners, 2 brutes). The cap is respected: part 1
   that cannot spawn = no ambush; part 2 that cannot spawn does not hold the seals shut.
6. **Wall kick**: full lift every time (the 60 % same-wall decay is gone).
7. **Ledge shimmy**: while hanging, the stick along the ledge moves the hang sideways at 1.7 m/s
   (`LEDGE.shimmySpeed`); it stops where the face ends or turns a corner, where the top changes height,
   where the face goes on up past the top, and at a wall standing across the ledge. Jump climbs, guard /
   push away drops as before. Pose: `shimmyR` / `shimmyL` (lead hand reaching along the edge) alternating
   with `hang` every 0.3 m (`src/view/rig/poses.ts`, `view.ts`).

Also fixed on the way: walking up a slope the hero lost "grounded" (the capsule's round bottom rests
~0.036 m over the ground under its axis on a 0.28 slope, over the 0.03 m snap): the floor snap now adds the
slope's r * (1 / cos - 1).

## Map

```
                 z+ (north)                    cliffs all round (RIM, r 88-92 m)
          ( Moon Gate on the north ridge )
    hollow[1 gate]          moonward[gate+rubble]          highcourt[2 gates+rubble, on a hill]
       rampart+stair                      Giant Sword
  riverside            wall-kick corridors  S(spawn)            Tower on the Tower Rise
  [gate+rubble]   wellspring    ||colonnade||        slope (20..28, 3)
                 [gate+rubble]  ||  avenue ||                        towerfoot[gate+rubble]
 ~~~~~~~~~~~~ dry river valley ~~~~[broken bridge]~~~~~~~~~~~~~~~~~~~~~~
        sunken[gate+rubble]      crossing[gate+2 rubble]
                                                                  x+ (east)
```

| Zone | Centre | Tier | Doorways |
|---|---|---|---|
| wellspring | (-28, -16) | 1 | east gate, south rubble |
| riverside | (-68, -6) | 2 | east gate, north rubble |
| hollow | (-48, 44) | 1 | south gate |
| moonward | (6, 58) | 2 | south gate, north rubble |
| highcourt | (50, 44) | 2 | west gate, south gate, east rubble |
| towerfoot | (62, -22) | 3 | north gate, west rubble |
| crossing | (0, -72) | 3 | north gate (the bridge), east + west rubble |
| sunken | (-30, -62) | 3 | north gate, east rubble |

## Decisions made without the user (please review)

- **Leaving a sealed courtyard over its walls**: decided by the user: it changes nothing, the wave runs on
  (playtest 2; it first reset the wave, see "Review round" below). The walls stay 9.2 m+ (above jump + air
  jump + one kick + ledge reach, ~8.4 m), so leaving takes a chain of kicks, or a heavy launcher plus one.
- **Seals**: gate = an iron portcullis dropping from the arch; rubble = the arch masonry falling into the
  doorway in four layers and blasting out both ways when the wave is cleared. Closing takes 16 frames
  (solid from the first), opening 42 frames (solid until 45 % open). Each courtyard's rune strips over its
  doorways glow with the zone state (idle dim, active pulsing, cleared grey-green).
- **Doorway safety**: a seal waits up to 30 frames for a body in its doorway, then pushes the hero into the
  courtyard (he started the wave) and anything else to its own side.
- **Wave split**: part 2 comes when at most a quarter of part 1 (rounded down) still stands; the heavy
  hitters (gunners, most brutes) arrive in part 2, at the courtyard's inner corners / wall middles.
- **Tiers**: wellspring and hollow tier 1, riverside / moonward / highcourt tier 2, towerfoot / crossing /
  sunken tier 3 (farther from spawn = harder).
- **Wall slam**: 6 m/s into a wall, cliff or seal (a knocked or thrown body only), view dust + a thump, no
  damage (a damage rule would be a combat decision).
- **Fences**: courtyard walls, lintels, seals and cliffs stop enemies and thrown bodies at any height (they
  never fly over); the hero and projectiles see the real heights.
- **Map size and edge**: the rim polygon at 88-92 m (the old ring was 90 m); cliff colliders 200 m tall.
- **Landmarks picked**: the Giant Sword, the Moon Gate ring (climbable), the broken bridge, the colonnade
  avenue; the tower moved onto the Tower Rise (60, 6); spawn at the head of the avenue facing south.
- **Terrain**: a gentle +-0.3 m authored roll everywhere; the Tower Rise keeps the round 9 slope near
  (20..28, 3) and the valley the dip near (36, -60) the floor tests stand on.
- **Shimmy**: 1.7 m/s, stick share 0.35 along the ledge to move; hand-over-hand pose every 0.3 m.
- **Paving, crags, paths**: courtyards get a paved slab floor and trampled ground round them; dirt paths
  run from hubs to every gate; the rim is dressed with faceted crags in two ranks.
- **Sounds**: reused recipes (gate shut = low guard break, rubble = low explosion, open = the barrier's
  shimmer, part 2 = a low enemy tell, wall slam = a low blunt hit).

## Visual review (builder's captures -> fixed)

1. A white "tree" stood on the avenue at the origin: prop clearance was capped below the tree's 4 m test, so no
   tree was placed and the empty thin-instance mesh drew its source once (distances now exact to 4.5 m through
   a padded solids hash; an empty scatter hides its mesh).
2. Courtyard floors were black: 9-11 m walls under the low twilight sun shaded the whole interior (court walls
   no longer cast shadows; floors paved in the look's sand tone).
3. The Moon Gate ring was stretched into an ellipse (scale on the wrong axis) and its glowing band showed
   through the terrain below the ground (the glow layer ignores the terrain): scale fixed, the band is now an
   arc above the ground on both faces.
4. The Giant Sword read as a white light column (steel toned down), and at night it vanished (neon /
   eclipse: glowing cutting edges).
5. The hero hung from ledges with the sword held up past his head (melee weapon stowed on the back while
   hanging / shimmying, like the glide).
6. The rim crags were lost in the neon / eclipse night (lifted like the walls).

Remaining: the plaza / neon / eclipse fields are dark overall (look lighting as in round 9); the seal slam is
small on screen at 1280x720; the Moon Gate's stepped collider is up to ~0.3 m inside the smooth ring.

## Perf (`npm run perf -- --scenario field,fieldcrowd`, RTX 5060 Ti, 1920x1080, clean runs)

| scenario | before cpu p50 / p95 | after cpu p50 / p95 | before gpu p95 | after gpu p95 | draws before / after |
|---|---|---|---|---|---|
| field (idle at spawn) | 3.08 / 4.31 | 3.45 / 4.16 | 4.51 | 4.50 | 364 / 420 |
| fieldcrowd (30 enemies; now inside the sealed towerfoot courtyard) | 7.11 / 8.58 | 7.67 / 10.13 (review round, one run at 11 % system load; 8.99 on the first build) | 7.62 | 8.60 | 705 / 674 |

All well inside the 16.7 ms frame budget; `perf/baseline.*` unchanged (the budgeted field numbers did not move).

## Review round (after the merge)

**Leaving a sealed courtyard** (user decision, playtest 2; replaces the round 11 rule that climbing out reset
the wave): once every doorway is shut with the hero inside (`ZoneRuntime.sealed`), leaving over the walls
changes nothing. The wave stays active, its enemies stay, part 2 comes by its normal rule, the doors stay shut
and open when the wave is cleared. No dead end: all 8 courtyards can be climbed back into from outside over
every wall, an enemy that got out can be killed outside, and other courtyards' waves run beside it. While a
sealed courtyard's walls stand between the hero and an enemy (`ZoneSystem.walledOff`), that enemy asks for no
attack slot (up on the wall top: only a ranged one with a clear line does), takes no spot in the imps' ring,
and lock-on, auto-aim and the reaction prompt pass it over; a lock on it lets go and stays armed. The wall holds
both ways: nothing the hero does from out there hurts or moves it (`World.sealedOff`: every move, burst escape,
splash, spell, shot and throw; a shot counts from where he fired it). Up on the wall top he reaches both sides. Only
sealed courtyards have this: ruin walls still let melee through. A knock-out resets nothing: he gets up in place.
Tests: `tests/court-leave.test.ts`, `tests/court-reach.test.ts`, `tests/field-zones.test.ts`.

Slipping out through a doorway before he is shut in (0.6 m past the outer wall faces, `ESCAPE_OUT`; the seal
waits up to 30 frames for a body in it) still resets: state idle, seals open (animated), a `zone` event with
state `reset`. The zone re-arms at once (he is outside), so walking back in starts a fresh wave.

Decisions made without the user:
- **A reset wave's living enemies despawn** (a `despawn` event: an ink puff and ground ring, a soft high blip, no
  death burst, no kill or style credit) rather than staying: leftovers that lost aggro would stack with the
  fresh wave on re-entry and read as a bug; an emptied courtyard reads as "reset".
- Out = 0.6 m past the outer wall face, checked every step, no delay.

**Look fixes** (independent review + my own pass on the recaptures):
1. Far too dark neon / eclipse fields, distant geometry as black cut-outs: the field now sets its own EXP2
   haze per look (density 0.0065-0.0095 instead of 0.011-0.032, a lit haze colour instead of near black) and
   a stronger sun / moon (neon x2.8 with a paler tint, eclipse x2.2); neon's saturated blue sky light is
   tinted toward grey-blue, its ground palette and wall lift raised. Arena looks and characters (charLight)
   are untouched.
2. The overviews were close views of one wall: `fd-overview-<look>` is now a vista from the valley's north
   bank, camera 50 m back and high: tower, Giant Sword, Moon Gate, colonnade and a courtyard in one frame.
3. The "doubled" wall: the wall-kick corridor's two panels had identical size and alignment; the east one is
   now shorter, taller and offset. The lamp blob: neon / eclipse lamps moved off the walls (7 m out of the
   gates, 3+ m from any wall) and dimmed (6-7 instead of 9-14).
4. The dark foreground block: the old overview camera sat behind the west corridor; the new vista has none.
5. Edge: crags lifted per look; boulders less flat, fewer and smaller big ones, darker in the lit looks and
   lighter in the dark ones, kept off courtyard approaches.
Own findings on the recaptures: the tower was the darkest wall tone (a black slab from afar; now the look's
lightest tone, lifted); a tree crown filled the `fd-court-idle` camera (trees kept 6 m off courtyard walls,
the screen re-framed); `fd-court-seal` had the hero standing in front of the gate (re-framed so the drop is
beside him); the eclipse overview was muddy (brighter haze and sun).
Remaining: `fd-court-idle` has a large boulder in its foreground; neon stays a night look (dark by design,
now readable); the seal slam effect is small at 1280x720.

## Second review round

Root cause of most "placeholder surface" notes: Babylon's `DynamicTexture` clamps UVs by default, so every
field surface past one texture tile (walls above 2.4 m, the terrain detail past 3 m, courtyard floors) showed
the texture's edge row as a flat colour: the "untextured" wall faces, the olive slab over a brick band, the
grey floor strip and the flat orange panel in a doorway (the courtyard floor seen through it). The field's
stone and ground-detail textures now repeat (`tiled` in `fieldArt.ts`). The arena's own canvas textures were
not touched (they may have the same clamp; not checked in this pass).

Fixed:
- fd-tower reframed from below (whole tower against the sky, bricks readable); the roof brazier's flame is
  under the bloom threshold (emissive 0.85, was 2.2: a white blob).
- fd-court-idle: rocks kept 12 m off every doorway approach (the foreground boulder); the floor is now a
  textured paving in the look's rock tone.
- Seals open faster (36 frames, was 42; solid until 45 % open) and fd-court-open is captured at interval 6 so
  the whole opening is in the burst. Rubble blasted out of an arch now flies on an arc that lands on the
  ground, then sinks away (it used to hang mid-air while shrinking).
- Overviews pitched lower (0.26) so the horizon, mountains and sky show; the rim crags' back rank is lower
  (9-17 m, was 14-26) so the mountains behind show over them. fd-edge / fd-edge-neon reframed on the rim.
- Hanging hands: the hero hangs 1.9 m under the ledge top (was 1.55, the hands floated half a metre over
  it; never under the floor there) with the arms reaching slightly forward onto the top (hang / shimmy poses).
- Wall slam: a ring at body height and accent chips on top of the dust; fd-slam / fd-court-seal /
  fd-court-rubble reframed away from the HUD.
- Eclipse field: thinner, darker haze, a stronger sun and a less red ground palette (plum / olive-brown).
- The broken bridge spans a gorge: the valley bed drops 1.8 m more within ~8-18 m of the bridge (`GORGE`).
- The Giant Sword is thicker (blade 3.4 x 0.8 m, guard 9 m, grip 1.1 m, pommel 1.9 m).
Not fixed (seen in the final captures): the shimmy wall's face toward the camera is still near black (it faces
away from the sun and sits in a tree's shadow); the low sun still draws long blurry hero shadows; in
fd-court-rubble the wave's imps come close to the weapon chips in some frames; fd-edge shows the cliffs and
the slope up to them but the mountains behind stay faint.

## Third review round (last focused pass)

Fixed:
- Rubble seals: a solid core fills the doorway behind the blocks (no see-through gap), the heap is wider at
  its foot and spills a few blocks out on both sides; when blasted clear each block arcs out and comes to
  rest on the ground, where it stays (the debris of the fight) until the doorway seals again.
- Dark faces: the field's stone materials take an ambient fill (`scene.ambientColor`, the look's sky colour
  x 0.45, set by the field only; characters keep charLight) so walls away from the sun read as masonry.
- Hands on the ledge: hang / shimmy arms reach forward onto the top (both hands at about the same height).
- A real gorge under the broken bridge: `GORGE` cuts the valley bed 4.2 m deeper within 7-16 m of the
  bridge (bed about -6.4 m; the whip-reel floor tests stand at x 36, outside it, and still pass).
- The Giant Sword's blade was drawn 45 degrees off its axis (the 4-gon was turned twice): now a broad
  4.2 m blade seen flat.
- Corbels under the tower's south landing (it read as a slab floating off the shaft).
- Reframed: fd-slam (behind the hero, the imp flying into the gate), fd-court-fight (high, no void),
  fd-edge (the east rim from the Tower Rise; the old view faced the sunset sun disc: the "orange blob"),
  fd-court-idle (highcourt's west gate with the sun behind the camera: no long shadow toward it),
  fd-bridge (along the gorge, both spans and the gap).
Left: fd-slam still has a wave imp near the bottom-left HUD in some frames; one dark boulder at the right
of fd-avenue.

## Fourth review round (real bugs only)

- Hands on the lip: the pose alone left the fists ~0.2 m over the ledge (measured). The hero rig now places
  both hands on the lip with the arm IK while hanging / shimmying (`HeroRig.ledgeHands`, fed by the sim's
  read-only `Player.ledge`: top and face normal); the shimmy's lead hand reaches along the edge. Guns are
  stowed while hanging, gliding or shimmying (they were drawn if a shot had just been fired).
  `tests/view-ledge-hands.test.ts` builds the real View headless and checks both hand joints are within 8 cm
  of the lip, over the wall, with no pistol shown (red without the IK: 0.17 m off).
- Wall slam: a short white impact flash and a burst of sparks on top of the ring, chips and dust;
  fd-slam is now shot from high over the courtyard.
- Wall kick pose: legs and arms braced closer to the body (they reached 0.9 m back into the wall).
- The tower's shelves, roof and corbels use a lighter course of the tower's own stone (they were the
  look's pale 4th wall tone).
- fd-court-idle reframed closer (a wall-foot rubble block sat at the bottom edge).
Seen in the recapture: the shell's inner face on the tower climb is still pale where the low sun hits it
square (lighting, not a material mismatch); wave imps still reach the bottom-left HUD in fd-slam.

## Leftovers (last visual pass)

- **Canvas textures repeat by default** (`canvasTexture` in `src/view/textures.ts`; `clamp` only for the particle
  dot and the sky gradient). Arena audit (UV range of every mesh using each texture): cobble floor (disc, UV 0..1:
  no loss), particle dot (billboards, 0..1, stays clamped), sky dome (`vScale` -1 put every v at <= 0: the clamp
  drew ONE flat horizon colour over the whole sky, in the arena and the field; now `vOffset` 1 keeps v in 0..1,
  so the zenith-to-horizon gradient shows), stars (`uScale` 3 + `vScale` -1: clamped to one smeared row and
  column, i.e. no stars; now repeating). `lock` / `neon` / `golden` / `eclipse` before / after: only the sky
  differs (plus the unseeded rain / ember particles). The field's `tiled()` helper is gone (the default does it).
- **HUD clearance** (`fd-court-seal`, `fd-court-rubble`, `fd-slam`): reframed so the wave stays in the middle
  band over a 12 x 3 frame burst (checked by projecting every enemy to the screen against the HUD corner boxes):
  the seal is seen from the courtyard's north-west corner (gate on the left, the south arch caving in behind
  the imps), the rubble arch from the north-east (arch top left, the fight centre), the slam from high in the
  south-west (imp flying into the gate on the right). The camera's wall pull-in was the trap: a camera behind a
  courtyard wall is pulled in to the hero's back.
- **Tower climb pale face**: not the sun. The roof brazier's point light (14, range 22, no shadows) shone
  through the tower onto the shell's inner face, the shelves and the ground at the foot; StandardMaterial clamps
  light x colour at 1 per channel, so the red stone went R = G (pale yellow-grey). The beacon now lights the roof
  round the bowl only (2.5, range 6). The tower also has its own red stone per look (`FIELD[look].tower`,
  `towerLift`): the lightest wall tone it used read khaki in golden, blue-violet in neon and magenta in eclipse.
- **fd-avenue's dark block** is a low ruin wall in the look's darkest tone (plaza `#4a2e5a`), in soft shade; it
  read as a flat black boulder. Field wall tones now have a brightness floor (0.9 x the look's mean). Checked
  the other "boulders": rubble took the raw look tone (x 1.2, not the wall lift: near-black in the lifted looks)
  and rocks and rubble had no ambient fill (black faces away from the sun); rubble now takes its wall's own
  material colour (tower rubble the tower stone, was the darkest tone), and both take the field ambient fill.
- Also seen and fixed: the stars never showed (above); the tower-foot rubble was purple next to a red tower.
- **Golden field stone** (user decision): golden's sunlit courtyard walls, copes and jambs clipped to khaki /
  lime (the pastel tones clamp R at 1 while G keeps rising under golden's strong sun + sky). Field only:
  `FIELD.golden.stone` = a warmer base (`tint` [1, 0.7, 0.55] on wall / cope / stair colour) and `sun` 0.3 on
  their diffuse (the sun and sky light they take); the ambient fill keeps the tinted colour so shaded faces stay
  lit, and golden copes are 1.1x the wall (not 1.25x). A milder 0.75 still left square-lit jambs lime: R clamps
  first, so G has to stay under ~0.6 of it. The arena's golden capture is identical (differences = the
  capture's own run-to-run noise, 0.7 % of one band).
- **Neon stars** (user decision): `Look.stars` = `"breaks"` in neon: the star texture then draws five ragged
  gaps in the cloud with larger (1.8-3.2 px) stars, a few cross glints, fading toward each gap's edge, at
  emissive level 1.4; the sky gradient is untouched, plaza / eclipse keep the clear-sky field. Screens
  `sky-plaza`, `sky-neon`, `sky-eclipse` in `tools/screens/view.json` (arena, camera pitched up).
- `fd-court-seal` reframed again (yaw 2.9, pitch 0.45, 7 m, hero at (-23.5, -15.5)): the part-1 wisp spawns
  about 3 m from the old camera and flew past it cut off at the top right; now it stays out of frame and the
  imps enter from the right edge at mid height.
- Left: the golden stone now reads red-orange and flatter (less sun / shade contrast) than the other looks.

## Playtest 2: what you see is solid (#6, #12, #17, the moonward exit, the ramp kerbs)

User decision: the courtyard dressing and the trees collide as they look; the wall tops stop flickering.

- **Merlons, jamb pilasters, keystones are solids** (`terrain.ts` `COURT_TRIM` + `courtTrim(zi)`, built into
  `FIELD_SOLIDS` as kinds `merlon` / `pilaster` / `keystone` with their `zone`; the view draws exactly those boxes).
  Merlons (decision "Solid wall dressing"): a crenellated parapet on the wall's OUTER edge, a row centred on every
  wall / lintel top, 1.95 m apart (+-6 cm), 0.8 m wide, 0.25 m thick, 3 cm in from the outer face, 0.5-1 m tall,
  40 % fallen, rolled per courtyard (`Rng(701 + zone)`, no longer the view's shared stream). The wall walk inside it
  stays clear (0.92 m: he walks it without a hop); a merlon top is a ledge from outside. A ledge climb never ends
  inside a solid: `Player.fitClimb` slides its end along the ledge (up to `LEDGE.fitSlide` 0.6 m) or shortens it to
  where `Ground.capsuleClear` holds, and the hang itself must be clear (`hangClear`), else there is no grab there.
- **No new perches** (same decision; the round 11 rule: leaving a sealed courtyard takes 2+ wall kicks): jamb
  pilasters, keystones and trunks are `noPerch` solids. `floorAt` / `supportAt` never stand anything on them, `pushOut`
  pushes a body off their tops (not only out of their sides), and they are never ledges (`Ground.noPerchAt`). The hero
  is pushed out the same way after every controller step (`Player.integrate`, fences at their real height): that also
  ends the dodge clipping, where a 21 m/s dash carried the capsule up to 0.42 m into a trunk or a column before the
  controller turned it (now at most 3.4 cm at a step's end, 0 for columns). `tests/helpers/escapeProbe.ts` climbs every
  courtyard during a wave (spots along every inner face and under every inner jamb; jumps, air presses, ledge climbs,
  launcher rises): no exit with fewer than 2 kicks. Kept (user decision): a heavy launcher (17 m/s follow-up) plus ONE
  wall kick gets out.
- **The colonnade** is drawn inside its column colliders: the capitals stood 0.28 m over their tops and the plinths
  0.14 m past their sides. The drawing moved, not the colliders, so every ledge and platform is where it was; only the
  column at (4.2, -24), under an architrave, reaches 6 cm higher, up to the beam it used to miss.
  `tests/colonnade-solid.test.ts`, screen `fd-column`.
- **Wall tops**: every wall (ruin walls, courtyard walls and lintels, the tower's shell) is drawn `COURT_TRIM.coping`
  (0.2 m) short and its coping runs from there to the collider's top: the visible top is where he stands and the two
  meshes share no face (their coplanar tops z-fought red / pink and inked navy).
- **Pilasters** stand 2 cm back from the doorway's opening (their sides lay on the wall's end-face plane: z-fight
  patches and ink lines), their backs 3 cm inside the wall face; the remaining ink line is the doorway's own corner.
- **Trees** (`sim/fieldProps.ts`): the placement moved into the sim with the paths and ramps the props keep clear of;
  the trees continue the scatter's stream at draw `TREE_DRAW` (where the rocks and grass left it), so the layout is
  the round 11 one bit for bit (rocks, grass, crags, rubble too) and no longer moves when grass changes. Each trunk is
  a `round` solid (an upright cylinder of the trunk's base radius, where the leaning trunk is 1 m up; Havok cylinder,
  circle pushes in `Ground`); a trunk's top is no perch (above). The camera keeps out of the crowns
  (ellipsoids) and 0.25 m off the bark (`cameraRig.ts` `sceneTrees`).
- **Moonward exit**: the camera's lintel spread fanned out of the orbit centre, so passing under a lintel it kept a
  few cm (the soffit crept into the frame top), then its ray met the lintel and the climb (over the wall beyond)
  pulled it in 22 % for a frame. The spread rays now run parallel to the camera ray, a lintel within 0.55 m over it
  (or a ray meeting an underside) ducks the camera at its distance first (`DUCK`, eased in fast), and it stays ducked
  through the doorway.
- **Ramp kerbs**: a neutral grey divided by the tint of the look's light on them, no rim light: saturation 12 / 10 /
  11 / 3 % (plaza / neon / golden / eclipse) from 42 / 44 / 10 / 36 %.

Tests: `tests/field-solid-dressing.test.ts`. Screens: `fd-walltop` (the climb of image 3), `fd-tree-run`,
`fd-door-exit` (burst). Cost (277 more static solids, two runs each, machine contended 20-43 %): draws unchanged
(332 / 532); `npm run perf -- --scenario field,fieldcrowd` cpu p95 9.3-10.3 -> 10.5-10.7 ms and 17.8-18.8 ->
16.2-17.3 ms (run-to-run noise), gpu p95 unchanged; `bench/sim-step.mjs --scene field` p95 within +0.1 ms at 0 / 16 /
30 enemies; the field World builds in ~277 ms instead of ~224 ms (headless median).

## Screens and calls

```
npm run capture -- --screen fd-overview,fd-overview-neon,fd-overview-golden,fd-overview-eclipse --size 1280x720
npm run capture -- --screen fd-avenue,fd-ruins,fd-sword,fd-moongate,fd-bridge,fd-rampart,fd-tower,fd-edge,fd-edge-neon --size 1280x720
npm run capture -- --screen fd-court-idle,fd-court-fight --size 1280x720
npm run capture -- --screen fd-court-seal,fd-court-rubble,fd-slam --burst 8 --interval 2 --size 1280x720
npm run capture -- --screen fd-court-open --burst 8 --interval 6 --size 1280x720
npm run capture -- --screen fd-shimmy --burst 8 --interval 8 --size 1280x720
npm run capture -- --screen fd-tower-climb --burst 12 --interval 20 --size 1280x720
npm run capture -- --screen fd-walltop,fd-tree-run --size 1280x720
npm run capture -- --screen fd-door-exit --burst 8 --interval 2 --size 1280x720
```

Console: `__game.zones()` (state, wave part, seal shut values per courtyard), `__game.knock(id, vx, vy, vz)`
(knocks an enemy, e.g. into a seal), `__game.placePlayer(x, z, yaw)` into a courtyard starts its wave.
Tests: `tests/field-map.test.ts` (terrain, floor vs Havok, edge, shimmy), `tests/field-zones.test.ts`
(seals, doorway safety, reset / clear, cap, two-part waves, determinism), `tests/field-world.test.ts`,
`tests/field-opus.test.ts` (full-lift kicks, tower climb on the new tower).
