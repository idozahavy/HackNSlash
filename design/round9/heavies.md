# Round 9: heavy strings and crowd control (blade + gauntlets)

Scope: decision round 9 rows "Heavy strings" and "Crowd control" (`design/decisions.md`), minus the
magic side of crowd control (Aero, Magnet - another builder's lane) and minus whip/scythe (round 9
build phase 9, not yet started). Built on the lead's committed contracts (`heavy` action, `Command`
union, `combo.ts` heavy resolution, `Fighter.heavyPressed`).

## (a) Design choices improvised in this session - please confirm or correct

1. **Move names.** Blade stays in the Dusk / Night / Star(fall) / Sunset / Twilight / Lunar family; gauntlets
   stay in the Dawn / Dusk / Solar / Comet / Horizon / Sky family (matching the existing sets).
   - Blade: `Dusk Hammer` (H1), `Night Hammer` (H2), `Sunset Maelstrom` (H3, 360 ender), `Night Follow`
     (H L), `Dusk Reversal` (L H), `Rising Star Cleave` (L L H), `Starfall Requiem` (L L L H),
     `Lunar Ascension` (heavy launcher), `Dusk Charge` (heavyToward), `Twilight Meteor` (air heavy).
   - Gauntlets: `Dawn Crusher` (H1), `Dusk Crusher` (H2), `Solar Maelstrom` (H3, 360 ender), `Dawn Follow`
     (H L), `Dusk Cross` (L H), `Rising Haymaker` (L L H), `Horizon Crusher` (L L L H), `Solar Ascension`
     (heavy launcher), `Comet Crusher` (heavyToward), `Sky Crusher` (air heavy).
2. **Which light move each mix branches from.** "L H", "L L H", "L L L H" branch from the ground
   string's 1st/2nd/3rd hit (`blade.s1`/`s2`/`s3`, `gauntlets.j1`/`j2`/`j3`) rather than from every
   step - reads as "the string interrupted by a heavy at that point", matches the decision text's
   literal L-count. "H L" branches only from the neutral heavy (H1); a plain attack after H2/H3 falls
   through to the neutral light string instead (no edge = starts `s1`/`j1` fresh), since the decision
   only asked for these four combinations, not every H-then-L variant.
3. **Frame data / damage / reactions (first pass, tune by feel like every other move file).** H1/H2 are
   `flinch` reaction (keeps the target close so H3 can land), only the 360 ender knocks back. The heavy
   launcher is bigger than the light one (`up: 17` vs `13.5`, `stun: 50` vs `45`). `heavyToward` hits
   harder and travels further than the light lock-on thrust/straight. Air heavy trades reach for a
   `slam` instead of the light air-string's `knockback`/`juggle`.
4. **KH magnetism on heavy presses.** Extended `Moveset`'s magnet set (`combo.ts`) to cover the heavy
   commands too (previously only `attack`/`pause`), so heavy strings also slide the hero into range
   before swinging, like every other combo attack (decision round 8). Additive, no behaviour change for
   existing moves.
5. **Heavy launcher follow-up needed an engine fix.** The light launcher's "hold attack to jump with the
   enemy" only ever checked `attackHeld`/`holdFromStart`, which a heavy press never sets. Added the
   mirror-image `heavyHeld`/`holdHeavyFromStart` tracking to `Fighter` (same pattern as the light one) so
   holding **heavy** through the heavy launcher also makes the hero follow; released a `heavyHeld` field
   through `FighterInput` (wired from the already-existing `input.held.heavy`, no input-layer changes
   needed). Covered by a headless-world test.
6. **Splash (`HitDef.splash`).** New optional field `{ radius, stun, push }`: on a landed hit, every
   *other* live enemy within `radius` of the primary victim gets `stagger` (no damage, no style),
   pushed away from the victim, and its current attack is cancelled (the existing "stunned enemies drop
   their attack next tick" rule in `EnemyMind.step` handles the cancel automatically - no extra code
   needed there). Put on: both weapons' 360 enders (bigger splash, `radius 4.5`), the heavy launchers
   (small splash, `radius 3.5`), the existing ground-string finishers (`blade.s4`, `gauntlets.j6`,
   `radius 3.5`) and the guard-breaking charge moves (`blade.charge`/`wave`, `gauntlets.haymaker`/`haymaker2`,
   `radius 4`) - i.e. exactly "the heavy enders, the heavy launcher, and the existing finishers" from
   the decision, plus the charge moves, which the decision separately calls "crowd control: ... enemies
   stagger more (finishers **and heavies**...)" and which already break guards so a shielded brute never
   blocks their splash either.
   - Shield rule: a guarding brute whose front faces the splash's origin (the primary victim's position)
     blocks it, unless the HitDef also `breaksGuard` - mirrors `resolveGuard`'s own frontal check
     (`combat/guard.ts`'s `isFrontal`), reused directly rather than re-implemented.
7. **Burst escape cost and timing.** "Costs meter" -> **1 of the 10 Trigger Surge bars** (`SurgeMeter`'s
   existing bar unit, `SURGE_MAX / 10`), spent as a flat deduction (new `SurgeMeter.spend(amount)`,
   independent of the DT-classic "activate/drain" flow - you do not need Surge *active* to burst, just
   3+ meter... 1 bar, i.e. `>= 10` of 100). "~30 frames, invulnerable frame 0 to ~12" -> the move itself
   is 30 frames, but only `Player.invuln` (the same counter that already exists for post-wake-up
   invulnerability) is set for 12 frames, not a full-move `MoveDef.invuln` flag (that would make the
   whole 30 frames invulnerable, which the decision does not ask for). The shockwave is a plain 360 arc
   hit (`rMax: 5`, `damage: 6`, `knockback`) active frames 3-8, not the `splash` field (it hits *every*
   nearby enemy directly, not "every other one near a victim").
   - Trigger: `Player.tryBurst` checks `guard.up && input.pressed.heavy` directly (guard already
     intercepts the fighter before the combo resolver runs, so this could not go through `combo.ts`);
     placed next to `useSlot` in `Player.step` so it reuses the same "goes through `forceMove`, which
     already drops the guard" plumbing as spells/items.
   - Denied event: reused `castFail` (already the deck-cast-denied event) with a new `"meter"` reason
     rather than inventing a parallel event, so the existing "deny" sound and HUD deck-flash code paths
     needed only additive extensions (`hudState.ts`/`hud.ts` reason unions, one new ternary branch for
     the on-screen text). A dedicated `burst` event (actor + pos) was still added for the *visual*
     (shockwave ring/flash) and a distinct "boom" SFX (`recipes.ts`/`eventSounds.ts`), since a denial and
     a successful burst need very different feedback, not the same "swing" plumbing.
8. **Frame-data / readout table.** Added a `"burst"` entry to `frameTables()` (`framedata.ts`) between
   `"abilities"` and `"enemies"` (same pattern as the existing `EXPLOSION_MOVE` "abilities" table for a
   forced, outside-the-combo-graph move) so `__game.frameData()` and the frame-data panel show it by name.
9. **Not built this session (explicitly out of scope):** Aero, Magnet (magic - another builder), whip,
   scythe (round 9 phase 9, not started). Guard + heavy is reserved for burst escape everywhere; no
   other move currently listens for a guard+heavy chord.

## (b) New screens / verify additions

- `tools/screens/heavies.json`: `hv-blade-hhh` (H H H ender), `hv-blade-llh` (L L H rising cleave),
  `hv-gauntlets-hhh` (gauntlets H H H ender, swaps to gauntlets with Q first), `hv-launch` (heavy
  launcher + hero follow-up), `hv-air` (air heavy after a light launcher pop-up), `hv-burst` (guard +
  heavy shockwave against a spawned crowd), `hv-splash` (H H H ender into a crowd, showing the ender's
  own splash staggering imps it did not directly hit).
  ```
  npm run capture -- --screen hv-blade-hhh,hv-blade-llh,hv-gauntlets-hhh,hv-launch,hv-air,hv-burst,hv-splash --burst 8 --interval 3 --size 1280x720
  ```
- `npm run input-check` gained one more check: "RMB click starts a heavy move" (reads
  `snapshot().player.move === "blade.h1"` right after the existing "RMB does not lock on" check).
- Console (debug API), nothing new was added - the existing `__game.spawn`, `__game.giveMeter`,
  `__game.frameData("blade.h3")` / `__game.frameData("burst.escape")`, `__game.setAi(false)` all already
  cover the new content.

## (c) Visual review (looker) and fixes made this session

Captured all 7 screens with `--burst 8 --interval 3 --size 1280x720` and reviewed them with `looker`.
Fixed three real issues found on the first pass:

1. **`hv-splash` was broken**: the whole 8-frame burst was byte-identical, hero frozen idle with a
   "FINISHER [E]" prompt up, the H H H string's finisher never played. Cause: the screen spawned 8 imps
   with AI **on**, and they interrupted the hero mid-string before the final heavy tap landed (an enemy
   hit during `hurtActive` drops any buffered press - `Player.step` returns before it ever reaches
   `notePress`). Fix: `setAi(false)` in the screen's setup, matching how the new headless-world tests
   keep a crowd still for the same reason. Re-captured and re-reviewed: fixed - the spin now visibly
   progresses across frames and multiple imps around the hero get knocked back (hit count climbs
   12 -> 15, more than the imp directly in the swing arc).
2. **`hv-air`'s impact pose read as a backward ragdoll fall** instead of a driven-down overhead smash.
   The track (`bAirHeavy` in `heavyAnims.ts`) was scaled up from the existing `blade.a3` (Meteor Fall)
   pose by a bit more than warranted; dialed the exaggerated keys (`p: 1.7` through `p: 2.4`) back down
   closer to `a3`'s own numbers. Re-reviewed: fixed - the hit-flash frame now reads as the hero diving
   forward-and-down over the blade.
3. **`hv-launch`'s follow-up was slow to read.** `blade.heavyLauncher` / `gauntlets.heavyLauncher` had
   `follow.at: 14` (mirroring the light launchers' `follow.at: 12`); moved to `at: 10` (closer to the
   hit's own `from: 9`) so the hero leaves the ground right as the hit connects rather than several
   frames of recovery later. Confirmed via a direct sim probe (not just the screenshot) that the hero's
   Y position now starts climbing at world-frame 12 and reaches ~4 m by frame 30 (where the capture's
   first burst frame lands) - the mechanic itself is correct and was already covered by a passing
   headless-world test (`tests/combat-heavies.test.ts`, "the heavy launcher... holding heavy makes the
   hero follow").
   - **Known / not chased further**: even with the timing fix and a steeper camera pitch, the screenshot
     itself still reads as fairly subtle - the hero's height gain shows mainly as a small gap between
     its boots and the floor tiles rather than a dramatic rise, the same way the *existing, shipped*
     `cb-launch` screen (the light launcher, same camera pattern, same "the camera frames hero + target"
     approach) reads when captured the same way (confirmed by comparison - both show a boot-floor gap
     across their bursts, neither shows the training dummy or hero move far up the frame). This looks
     like a property of the camera-follow / capture framing shared by every launcher screen, not
     something new here; chasing it further would mean touching `view/cameraRig.ts` (shared, and outside
     this session's lane), so it is left as a follow-up rather than "fixed" here. The gameplay mechanic
     itself (hero Y position, `jump` event, apex height) is correct and tested.

Remaining minor, not fixed (cosmetic, first-pass-quality, not incorrect behaviour): the gauntlets'
heavy-spin blade/fist trail (`hv-gauntlets-hhh`) reads noticeably fainter mid-swing than the blade's
equivalent trail at the same point in its spin - still visible, just less punchy; a trail-intensity
tweak for fist trails specifically (`src/view/fx`) would be a nice follow-up but is outside this
session's combat/sim lane.

## Opus pass (audit + feel, 2026-09-26)

### Bugs fixed (each has a regression test: `tests/combat/heavies-audit.test.ts`, `tests/heavies-audit-world.test.ts`)

1. **Hold ownership.** A heavy started while attack was still held from an earlier light press inherited that
   hold: it ended in the charge stance, and a tapped heavy launcher followed the victim up on the attack hold.
   `Fighter.start` now credits the hold only to the button whose press started the move.
2. **Swap continuation for heavies** (round 8 "swap anytime"): blade H then Q then H restarted at gauntlets H1.
   `ComboStrings.heavy` + `continuation(..., heavy)`: H1 -> the other weapon's H2, a light step -> the other
   weapon's L..H mix from that step, H1 then L -> the other weapon's H L.
3. **Air heavy was only reachable from neutral**, so it could not end an air string (a1 / a2 / a3 had no heavy
   edge). Now a `"*"` air edge (any air move of the weapon past its cancel frame), resolved by `combo.ts`.
4. **Splash overwrote direct hits.** A 360 ender hitting two enemies splashed the first one with the second one's
   stagger, replacing its knockback. Splash now skips everything the same move use already hit or splashed, and
   leaves juggled, downed, held, thrown and well-pinned enemies alone (a splash stagger gave a juggled imp a free
   hang and a grab window), and respects an armored brute attack (as light as a flinch). No per-hit allocation.
5. **Burst escape** was lost in hitstop (the press became a heavy attack: guard + heavy there did an L H mix) and
   unusable while reeling. Guard + heavy is now never a heavy attack; the press is kept 8 frames (hitstop), it
   breaks out of a flinch / guard-break stagger (the combo breaker a "burst" is for), cuts through the hero's own
   moves, and hangs in the air for its shockwave. Not while knocked down / getting up / KO (already
   untouchable), rolling, holding a grab or in an invulnerable move. **Please confirm** the hitstun break.
6. **Stale buffered press.** A press buffered in a move's recovery survived the guard rising (the fighter's clock
   stops while guarding) and fired when the guard dropped, seconds later. Raising the guard now drops it.
7. **Magnetism on lock-on heavies.** heavyToward (already a dash) and heavyAway (a launcher in place) slid first,
   unlike their light versions; now only the plain heavy string slides in.
8. `HitTracker` built a string key per hit check per target per frame; numeric keys now.

### Feel / visuals (captured and reviewed: `hv-blade-h1`, `hv-gauntlets-h1` (new), `hv-blade-hhh`,
`hv-gauntlets-hhh`, `hv-launch`, `hv-burst`, `hv-air`, plus `cb-launch`, `cb-air`, `cb-plunge`, `mo-*` for the camera)

1. **Impact stop** (new `HitDef.stop`, improvised: please confirm): heavy hits freeze hero and victim for 3-6
   frames on top of the hitstop setting (the setting's 0 ms default is unchanged, light strings keep flowing).
2. **Contact pose on the stop.** The first capture showed the stop freezing the blade / fist still cocked behind
   the head (the pose reached contact after the first active frame, and the view draws one frame behind). Every
   heavy track is re-timed: cocked hold to p 0.65, contact at p 0.85, so the frozen frame shows the strike landing.
3. **Heavier openers:** deeper coil (torso wound and leaning back, weight on the back foot, `fwd` -0.08), a drive
   into a low lunge (crouch 0.5+, `fwd` 0.2) and a held impact pose; longer, brighter trails for heavies
   (`TRAIL_HIST`, 1.35x trail gain).
4. **360 enders spin for real:** three turns in one motion (still turning through the gap, overspinning into a low
   planted finish), and a floor shockwave ring the size of the sweep on each heavy 360 hit, so the spin reads in
   any single frame. Gauntlets' Solar Maelstrom is a two-fisted lariat (both arms wide, leaning into the turn).
5. **Gauntlets heavy trail too faint:** new `trailFrom: "armR"` - a band from mid-forearm to past the knuckles,
   as bright as the blade's (the fist streak was a 0.2 m thread across the knuckles).
6. **Burst shockwave:** `view/fx/shockwave.ts` - a floor ring with a standing wall of light racing out to the
   burst's 5 m reach, radial streaks, dust; the pose crunches in, then explodes open onto the toes.
7. **Launch camera** (`cameraRig.ts`): the orbit centre now rises only 55% of the hero's height, the aim leans
   up toward him and the camera eases back a little with height, so launchers climb up the frame with the
   floor (and the other dummies) in view as the height reference; jumps / glide / air guard keep the hero framed.

Remaining weaknesses: the arm-band trail kinks where the lariat pulls its arms in between the two spins; the
burst's recovery holds a stiff arms-wide pose for ~20 frames; the sword worn on the back juts out during
gauntlet spins (gear placement, not these tracks).
