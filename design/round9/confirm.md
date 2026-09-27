# Round 9: choices to confirm

The builders had to pick these details themselves while building round 9. This list collects them from the seven notes in this folder, without duplicates and without choices a later Opus pass replaced. Each line gives what was picked, then the obvious alternative ("or"). Say "keep" or name the change; anything you do not mention stays as it is.

**Reviewed 2026-09-27:** every item was answered; the changes are in `design/decisions.md` "Round 11", everything else is kept as built. This file stays as the record of what was built in round 9.

## Worth your attention first (these change how the game feels)

1. ~~Heavy hits freeze the action for a moment.~~ **Decided: no freeze** (removed; heavies follow the hitstop setting). Game-logic choices are also listed in `design/decisions.md` "game-logic decisions made without the user".
2. **Burst escape (guard + heavy) costs 1 of the 10 Trigger Surge bars** and also breaks you out of a flinch or guard-break stagger (a combo breaker). You are invulnerable for frames 0-12 of the 30-frame move. Or: a cheaper cost, a cost in HP/MP, or no stagger break.
3. **Gamepad: heavy = RB, lock-on = R3 (right-stick click)**, guard stays on LB. Or: lock on RB and heavy on another button (for example RT, with the item deck moving).
4. **Grapple input map.** While holding an enemy: heavy = giant swing; away + heavy = sky toss; toward + heavy = bowling; side + heavy = ground slam; guard = human shield; air grab + heavy = piledriver. Attack = toss and away + attack = suplex, as before. Guard no longer drops a held enemy. Or: a different layout, for example shield on away + attack.
5. **Whip and scythe inputs follow the blade's layout.** Whip: lock + toward = reel yourself to the enemy, lock + side = pull it to you, lock + away = launcher; the 360 spin lash and the group snap are pause branches. Scythe: lock + side = orbiting throw; hook-and-drag = s1 s2 pause attack or lock + side + heavy; full-circle reap = s1 pause attack. Or: move the pulls or throws to other commands.
6. **Gravity costs 26 MP (was 20)**, and every enemy it catches is slammed down, including ones that were standing (like the brute). Or: keep 20 MP; or let ground enemies stay standing.
7. **Wall kicks weaken on the same wall.** A second kick off the same wall in one jump keeps 60% of the lift, so you cannot climb a single wall forever. Switching walls or landing resets it. Or: full lift every time, or no second kick on the same wall at all.
8. **Encounter zone barrier.** The barrier holds you and the wave's enemies inside the ring (it is not a physical wall). A zone only re-arms after you walk out, and there is no ambush when the enemy cap is already reached. Or: a solid wall; or let enemies be knocked out of the ring.

## Heavy strings and crowd control (blade, gauntlets)

- Move names: Dusk Hammer, Night Hammer, Sunset Maelstrom and so on (blade); Dawn Crusher, Solar Maelstrom and so on (gauntlets). Or: other names.
- L H, L L H and L L L H branch off the 1st, 2nd and 3rd light hit; H L only follows the first heavy. Or: branch from every step of the string.
- H1 and H2 only flinch (the enemy stays close for H3); only the 360 ender knocks back. The heavy launcher throws higher than the light one; the air heavy slams down. Or: knockback on every heavy.
- Magnetism slides you into range for the plain heavy string, but not for the lock-on heavies (those are a dash and an in-place launcher). Or: slide for all of them.
- Hold heavy through the heavy launcher to follow the enemy up. Or: only a jump cancel.
- Splash stagger (no damage) hits nearby enemies: radius 4.5 m on 360 enders, 3.5 m on heavy launchers and the old finishers, 4 m on charge moves. A brute's shield blocks it unless the move breaks guards. Or: splash deals damage too, or only on enders.
- Burst shockwave: a 5 m ring, 6 damage, knockback. Burst is not allowed while knocked down, rolling or holding a grab. Or: a bigger or damaging blast.
- When you switch weapons in the middle of a heavy string, it carries on (blade H1, then Q, continues at the gauntlets' H2). Or: a swap restarts the string.
- Heavy visuals: a deeper wind-up, 360 enders spin three turns with a ring on the floor, the gauntlets' ender is a two-fist lariat, and heavy trails are longer and brighter. When you launch, the camera rises about half as far as the hero. Or: tone any of them down.

## Magic (picker, Gravity, Magnet, Aero)

- Picker popup: opens next to the slot with no dimmed background. It lists None first, then the spare spells in menu order, with the cursor on None. Esc, B or a click outside closes it without picking, and re-picking needs no confirmation. Or: a centred popup with the cursor on the current spell.
- Pressing an empty slot does nothing, with no "denied" flash. Or: flash it as feedback.
- Gravity: catches enemies within 9 m. The ball forms 3 m up and 1.2 m in front of you, pulls for 0.5 s, holds for 0.4 s, then crushes (30% of current HP). Casting again crushes the running clump first. Or: different numbers.
- Gravity takes over a Magnet clump (Magnet then Gravity is a combo), and the wells pull enemies only (training dummies stay put). Or: they fight over victims, or dummies get pulled too.
- Magnet: 24 MP. Grabs enemies within 7 m around an orb over your target (or 5 m ahead), pulls them in 0.33 s and holds them 2.5 s with 4-damage ticks. On release they just fall. Or: end with a small crush that knocks everyone down, as in KH2.
- Aero: 16 MP, lasts 6 s, reaches 1.7 m, hits each enemy at most once every 14 frames. Airborne and light enemies (imps) are launched, others shoved. Or: shove everyone.
- Colours: Gravity violet `#9b6bff`, Magnet hot magenta `#e25bff`, Aero pale cyan `#c8fbff` with a `#6fe3ff` edge. Each spell has its own cast gesture. The popup rim uses the muted text colour so it stands out from the menu. Or: other colours.

## Guns (pistols, shotgun, rocket, spread burst)

- Time between shots: pistols 7 frames, shotgun 26, spread 14. The rocket has a 40-frame cooldown after each shot. Or: faster or slower.
- Shotgun: 7 pellets in a 35-degree cone out to 7 m, 3 damage and knockback each. Within 2.5 m and 110 degrees in front, an extra blast does 12 damage and staggers. Or: no separate blast, damage by distance instead.
- Rocket: 11 m range, 3 m splash, 22 damage, knockback. A full charge (55 frames) flies slower, splashes 5 m, does 40 damage and launches. The enemy it touches takes the direct hit instead of the splash. Or: direct hit plus splash.
- Spread burst: 5 shots in a 70-degree fan, 7.5 m, 4 damage each. The shots **flinch** instead of stagger, so you do not get 5 reaction prompts at once. Or: stagger, as the decision text suggested.
- The spread pattern is even (no randomness), and all guns fire from one shared muzzle point in the sim. Or: a random spread.
- Look: per-gun accent colours (pistols the look's cyan, shotgun amber `#ffb13d`, rocket the fire colour, spread lime `#a8ff4a`). Each gun has its own stance (torso turned 38 / 28 / 16 degrees for shotgun / rocket / spread) and its own recoil (the rocket kicks hardest). Or: one shared gun colour.
- HUD: the gun sits on a second hexagon next to the weapon one, and the R hint moved there. The rocket's charge glows on that hexagon. Or: one combined weapon chip.

## Grapple (gauntlets)

- Aimed throws: a throw goes at your lock target, otherwise at the nearest enemy within 35 degrees and 14 m. It homes in slightly (you can still miss), and training dummies count as targets. Or: straight throws only.
- While a grapple move has its victim, you keep facing the same way (the lock hopping to a bystander used to swing the body round). Or: keep tracking the lock.
- Sky toss: the enemy goes about 2.4 m above the release point. Follow it by holding heavy or with a jump cancel from frame 20. Or: an automatic follow.
- Human shield: blocks shots and blows from the front (75 degrees), and the held enemy takes the full damage (it can die). You walk at 45% speed, it costs no meter, and after 150 frames the enemy is shoved away. Or: a time limit by damage taken, or a meter cost.
- Piledriver: Sky Grapple can now be cancelled from frame 11 (was 30), so heavy can branch in. Side effect: dive kick or ground pound also cancel it and drop the enemy. Or: keep 30 and branch only on heavy.
- First-pass damage: giant swing 5 x 7 + 18, sky toss 14, bowling 12 (+14 per enemy bowled over), ground slam 9 + 9 + 10 + 24, piledriver 36 + 16 shockwave. Or: tune after a playtest.

## Whip

- Q order: blade, gauntlets, whip, scythe (the gamepad D-pad left goes back one). Or: another order.
- Brutes are too heavy to pull, so the lash reels you to them instead (like DMC4's Snatch). Or: pull everything.
- Reach: string 5-6.2 m, reel 8.5 m, pull 7.5 m, charge 7 m. The unlocked zip starts at 6 m, so a lash at 5 m still hits. Or: shorter reach with more damage.
- Heavy mixes: L H hooks and slams, L L H launches, L L L H is a big crack, H L a quick flick. Both charge levels break guards. Or: other mixes.
- Names: Dusk Lash, Orbit Lash, Comet Tether, Twilight Cyclone and so on. Or: other names.
- Look: a dark leather lash with a glowing core that heats up on hits, a bright tip bead and crack sparks. It unrolls and cracks when you draw it, twirls like a lasso while charging, and trails on the floor at rest. Or: a chain or energy whip.

## Scythe

- Throw (Round Trip style): the scythe orbits you for about 2.5 s, and meanwhile you can only swap weapons, shoot or cast. Or: recall it early with another press, or have it orbit the lock target.
- Hook: 3.7 m reach, 200 degrees, drags the group to 1.6 m in 12 frames. A brute shielding toward you blocks it. Or: longer reach, or the hook ignores shields.
- Slow and wide: 8-frame startup (the blade has 6), about 40% more reach and 30% wider arcs, a bit more damage. Or: faster and narrower.
- Carry: held upright at your side when standing, trailing low behind when moving. It vanishes while a gun is out or it is thrown, and the sword on your back is hidden while the scythe is equipped. Or: always on the back.
- Arcs sweep across (the far side is hit when the blade gets there), for the scythe only. Or: the blade and gauntlets sweep too.
- Names: Dusk Reap, Eclipse Reap, Harvest Hook, Orbit Reaper and so on. Or: other names.

## Free-roam field

- The field is 200 x 200 m, bounded by an invisible ring of radius 90 m. The terrain is built from waves (hills, one steep rise, a dry riverbed), not sculpted by hand. Or: a hand-made map with landmarks.
- Ruins are placed by hand: 12 walls (two wall-kick corridors), a colonnade, a broken stair to a wall walk, and the tower. Or: more or different ruins.
- Tower route: ground, then the east shelf (3.6 m), then a double jump to the south landing (6 m), then two kicks up a chimney to the shell top (17 m), then the roof (18.2 m) with a brazier. Or: a different climb.
- Encounter zones: 5 zones, 7-7.5 m radius. A wave is 2-3 imps + 1 wisp + 1 brute, with a 60% chance of a gunner, from the seeded random generator. Or: fixed waves, or more zones.
- No training dummies in the field (the spawn menu still works there). Or: keep the 3 dummies near spawn.
- Wall kick: jumping near a wall kicks you off it (6 m/s out, 9.5 m/s up) with no extra air jump, off the wall you move, push or face toward. Or: a separate wall-jump button.
- Ledge grab is automatic, with no button: Jump climbs, guard or pushing away drops, then 20 frames before you can grab again. Shimmy is not built. Or: grab on a button, or build shimmy.
- The camera pulls in when a wall is in the way, in the field only (not the arena). Or: in both.
- Art: hills at the rim with mountain ridges, masonry walls, 26 low-poly trees, grass, paths, lighting per look (lamp posts in neon, braziers in eclipse), a KH ambush circle and a wall of light for the barrier. Or: redo once an art direction is chosen.
