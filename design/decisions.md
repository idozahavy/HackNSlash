# Design decisions

Every game feature is decided by the user before it is built. Newest round last.

## Round 1: foundations (2026-09-25)

| Topic | Decision |
|-------|----------|
| Framework | **Babylon.js 9 + Havok physics + TypeScript + Vite.** User wants the most robust, ready engine and the best feel; load size does not matter (30 s first load is fine). Combat rules (frame data, combos, damage, style meter) stay in plain TS modules so they can be tested headless. |
| Camera | 3D free third-person camera with lock-on; directed (cinematic) cameras in cutscenes. |
| Input | Keyboard + mouse first; gamepad also supported. |
| First milestone | Combat sandbox: one arena, full player moveset, dummies + 2 enemy types, style meter. |

## Round 2: combat core (2026-09-25)

| Topic | Decision |
|-------|----------|
| Combo input | Hybrid: mash attack for auto-strings (KH) plus lock-on + direction commands and pause-timing branches (DMC). |
| Switching | Weapons first, styles later. Each style owns one weapon and its moveset, so there are no weapon x style permutations. Later: cross-style combo chains picked from a KH-style skill list (see `ideas.md`). |
| Transformation | Both: a Devil-Trigger-like surge for everyday use and a Drive-style form as a super. |
| Ranged / magic | Magic (Fire, Ice, Thunder, Heal on a shortcut, MP) and guns (juggling, charge shots). |

## Round 3: look and feel, from the Feel Lab mockup (2026-09-25)

| Topic | Decision |
|-------|----------|
| Art direction | **Twilight Hybrid** (dusk plaza, cel/rim lighting, neon magic). Variations of it to be proposed next. |
| Hitstop | **0 ms per hit** by default. |
| Screen shake | **150%** by default, adjustable in the player settings menu. |
| Hit sparks | Density adjustable in the player settings menu. |
| Command input | **No KH-style up/down command list.** Suggest better alternatives. |
| Shortcut menu | **Keep** the KH shortcut menu (hold modifier + key to cast/use); it works well. |
| Health HUD | Current health section needs revising; propose more layout options. |

## Round 3b: Twilight variant, commands, health HUD (2026-09-25)

| Topic | Decision |
|-------|----------|
| Twilight variant | **Per-area mix**: one world, lighting preset per stage. Plaza for hub/early stages, Neon Dusk (night, rain, neon on wet stone) for city missions, Golden Hour for calm/tutorial areas, Eclipse (black sun, embers) for boss arenas. |
| Commands | **Every action on its own key + dual shortcut decks**: hold Shift for the MAGIC deck (1-4), hold Ctrl for the ITEMS deck (1-4). No command list. (Deck sets swapped by mouse wheel were not requested.) |
| Health HUD | **Stack** (skewed bars bottom-right with white damage trail) by default; **Cells** selectable in the settings menu. |
| Reaction commands | **Yes, on E**: KH2-style one-key prompt, shown only when a finisher / grab / counter / boss move is available. |

Mockup: `design/mockups/feel-lab.html`

## Round 4a: sandbox content (2026-09-25)

| Topic | Decision |
|-------|----------|
| Sandbox enemies | **All four + training dummies**: imp swarm (fast melee, surrounds you), wisp flyer (airborne caster, slow orbs), shield brute (blocks frontal hits; break with launcher / gauntlets / flanking), gunner (ranged pressure). |
| Defense | **Guard + perfect guard**: hold to block; blocking within the last ~150 ms before a hit staggers the attacker and opens a counter window. Dodge/teleport stay parked. |
| Art source | **Primitive rig first** (procedural animation like the mockup); skinned models later, behind a view layer so the swap is contained. |
| Packages | **Approved**: runtime @babylonjs/core, @babylonjs/havok, @babylonjs/loaders; dev vite, typescript, vitest, @babylonjs/inspector, playwright-core (drives installed Edge). Pin exact versions. |

## Round 4b: controls and sandbox tools (2026-09-25)

| Topic | Decision |
|-------|----------|
| Lock-on | **Toggle lock (click RMB) + soft target**: click to lock/unlock; when unlocked, attacks auto-aim the nearest enemy in front. Mouse orbits the camera; when locked the camera frames hero + target. |
| Sandbox tools | **Spawn menu** (types, counts, reset, AI on/off), **combo + damage readout** (hits, damage per hit/combo, DPS, style points per move), **hitbox / frame-data view** (hit/hurtboxes, startup/active/recovery, cancel windows). |
| Drive form | **After the sandbox.** Sandbox ships with the Trigger Surge only. |
| Audio | **Synthesized SFX** (WebAudio, generated in code). Recorded SFX and music later; beat-damage stays parked. |

## Round 4c: browser-safe bindings (2026-09-25)

| Topic | Decision |
|-------|----------|
| Items deck / guard keys | **Items deck = hold Tab** (or mouse forward button), **guard = C** (or mouse back button). Replaces hold-Ctrl / Alt from rounds 3b and 4a: Ctrl+W closes the tab, Ctrl+1-4 switches tabs and Alt+F opens the browser menu, and a page cannot block them outside fullscreen. |

## Round 5a: blade, style, air (2026-09-25)

| Topic | Decision |
|-------|----------|
| Blade moveset | **Big set (12+ moves)**: 4-hit ground string, two pause branches, lock + toward dash thrust, lock + away launcher (hold to jump with the enemy), charged overhead (hold attack) and a full-charge ground shockwave, boomerang sword throw, 3-hit air string, spinning multi-hit air move, air plunge slam, KH-style auto-lunge when mashing at a far enemy. No dodge / teleport / double jump (parked). |
| Style ranks | **Letters + twilight words**: D Dusk, C Crescent, B Blazing, A Aurora, S Starfall, SS Supernova, SSS Sunset Sky Shatter. |
| Rank effect | **Higher rank fills the Trigger Surge faster.** Also shown in the combo readout. |
| Air feel | **DMC-style hang**: air hits keep hero and enemy floating (low gravity while attacking); a per-jump float budget prevents infinite air combos. |

## Round 5b: defense, arsenal, surge (2026-09-25)

| Topic | Decision |
|-------|----------|
| Perfect guard reward | **Stagger by default** (attacker open for free hits), plus an optional **Counter** reaction command on E during the stagger. |
| Gauntlets | **Fast fists + grapple**: quick jabs, long strings, rush punches, plus grabs and throws (throw enemies into others). |
| Guns | **Twin pistols**: rapid, low damage, keep airborne enemies juggled; hold Shoot for a charged piercing shot. |
| Trigger Surge | **DT classic**: +40% damage, faster attacks, slow HP regen, light hits do not interrupt; glowing look; drains the meter. |

## Round 6: arsenal details (2026-09-25)

| Topic | Decision |
|-------|----------|
| Gauntlets moveset | **Big set (14+)**: 6-hit fast jab string, pause-branch "hundred fists" rush, lock + toward dashing straight punch, lock + away uppercut launcher, hold-attack charged haymaker (breaks guards), grab (lock + side, or attack a staggered enemy) and throw into others, 4-hit air punches + dive kick, plus suplex slam, spinning backfist, air grab and ground-pound shockwave. |
| Spells | **KH2-flavored**: Fire = homing fireball that bursts; Ice = cone of shards that briefly freezes (slows); Thunder = bolts strike up to 3 enemies around the hero from above (reaches wisps); Heal = +35% HP, big MP cost. MP refills slowly, faster on landed melee hits. |
| Items deck | **KH classic**: Potion, Ether, Elixir (full HP + MP), Mega-Potion (party heal later; in the solo sandbox a large self-heal). Counts refill on sandbox reset. |
| Reaction commands | **4 contextual** on E: Counter (after a perfect guard), Shield Crash (rip the shield off a staggered brute), Wisp Snare (yank a hovering wisp to the ground), Finisher (flashy kill on an enemy under 15% HP, big style). |

## Round 7: HUD follow-ups and sandbox rules (2026-09-26)

| Topic | Decision |
|-------|----------|
| Hero HP colour | **Fixed sunfire gradient in every area**; the area accent stays on panels, focus and the weapon hex. Red is reserved for danger / low HP. |
| Low-HP warning | **Under ~25% HP: the HP bar pulses, a thin red vignette breathes at the screen edges, a soft heartbeat sound**; reduced motion = static red edges. |
| Sandbox rules | **Keep both**: at 0 HP the hero is knocked down and gets up with full HP after ~2 s (no game over); at most 2 enemies attack in melee at once. |
| Improvised HUD / design choices | **Approved as built** (`design/open-questions.md` sections 2 and 4); raise any that cause problems in playtests. |

## Round 8: KH mobility and flow (2026-09-26)

| Topic | Decision |
|-------|----------|
| Explosion finisher | **Equippable ability** (KH2 Explosion: the string finisher becomes a spinning magic burst hitting everything around). |
| Abilities loadout | **KH ability list with AP cost**: pause-menu Abilities tab, each ability costs AP from a budget (progression hook for later). Explosion is the first ability. |
| Lock-on switching | **Mouse wheel / right-stick flick** while locked jumps to the next target right / left on screen; RMB still toggles; lock hops to the nearest enemy when the target dies. |
| Auto-closing | **KH magnetism**: every ground and air combo attack slides the hero into range of the target (locked or auto-aimed) from up to ~7 m; dash thrust stays for long gaps. |
| Double jump | **KH high jump + double**: higher first jump plus one air jump (parked idea #5, picked up). |
| Gravity magic | **5th spell + deck loadout**: crushing dome that deals damage as a % of current HP, pins ground enemies briefly, drags wisps to the floor; a pause-menu tab picks which 4 spells sit on Shift + 1-4. |
| Rush / glide | **Quick Run + Glide**: hold Rush (X, gamepad L3) while moving for a burst dash into a ~1.6x run; hold Jump in the air after the double jump to glide. No invulnerability (dodge / teleport stay parked). |
| Air guard | **Air guard + brief hang**: guard works in the air (perfect guard too); raising it pauses the fall briefly, then a slow drift down while guarding. |
| Weapon swap | **Swap anytime, next hit uses it**: Q/R at any moment of an attack; the current swing finishes and the next attack continues the combo with the new weapon from the same combo step. |
| Dodge | **Roll + perfect dodge** (parked idea #6, dodge half picked up; teleport stays parked): fast roll/dash in the stick direction (back without stick), ~0.25 s invulnerability, can cancel an attack's recovery after its hits; an enemy hit landing during the invulnerable frames is a perfect dodge: brief slow-mo flash + style bonus. |
| Dodge input | **Tap X = dodge, hold X while moving = Quick Run** (KH2 style; the roll flows into the run); gamepad on the same button as Rush. |
| Projectile parry | **Guard + slash reflect**: a perfect guard (ground or air) reflects an enemy projectile back homing at its shooter (double damage + stagger); a slash or punch hitting a projectile during its active frames bats it back at the shooter (normal damage); a normal guard just blocks. |

## Round 9: playtest 1 follow-ups (2026-09-26)

Source: `playtest-1.md` (the user's first hands-on session).

| Topic | Decision |
|-------|----------|
| Heavy attack | **RMB = heavy.** Lock-on toggle moves to **G** (wheel still switches targets). Shoot stays on MMB / V, guard on C / mouse back. |
| Heavy strings | **Every melee weapon** (blade, gauntlets, whip, scythe) gets a heavy string plus light/heavy mixes (L L H, L H H, heavy launcher, air heavy); each heavy string ends in a **360 sweep** that knocks everyone back. |
| Shoot | **Hold = auto-fire** for the pistols (steady stream). |
| Guns | **Q cycles melee weapons, R cycles guns** (DMC3). Guns: **pistols, shotgun** (close cone, knockback), **rocket launcher** (splash; **hold charges a bigger blast** instead of auto-fire; the pistols' charged pierce shot is gone), **spread burst** (wide fan that staggers several enemies). |
| Quick Run while locked | **Face the run direction** (KH2); the hero turns back to the target on the next attack. |
| Magic deck picker | **User specified:** a small popup beside the slot lists only the spells not in the deck, plus **None** (empty slot allowed); picking never moves the other slots. |
| Gravity | **User specified:** KH final-Gravity style: a ball appears above the hero and sucks every nearby enemy into it (then crushes), instead of the dome. |
| Crowd control | All four: **heavy 360 sweeps**, **burst escape** (guard + heavy when surrounded: shockwave pushes everyone away, costs meter), **Aero** (wind barrier knocking back whoever touches you) and **Magnet** (pulls a group into one spot) as new spells, **enemies stagger more** (finishers and heavies stagger nearby enemies too). |
| New weapons | **Whip and scythe, big sets (~14 moves each), crowd-control focus.** Whip: long-reach lashes, 360 spin lash, lash-pull an enemy to you, pull yourself to an enemy, snap a group into a pile, air lashes. Scythe: wide front arcs, full-circle reap, hook-and-drag a group toward you, spinning scythe throw orbiting the hero, air reap, plunge. User will revise after trying them. |
| Grapple | All four added, plus **throw aimed at other enemies**: **sky toss** (into a juggle), **giant swing** (circle hits, release in stick direction), **human shield / bowling**, **air piledriver + ground slam**. |
| Free-roam scene | **Open field + ruins first** (rolling terrain, ruined walls and pillars, long sightlines, room for crowds). Twilight town district and Gothic castle are todo (`ideas.md`). |
| Free-roam enemies | **Encounter zones + spawn menu**: entering a marked area starts a wave (KH ambush); the sandbox spawn menu works anywhere. |
| Wall jumps / hangs | **Built with the free-roam scene**: kick-jump off walls, grab a ledge, hang, climb up. |
| Model art | Mockups of better model art first (several directions); the user picks before any art work. **Update:** the 3D art-lab pass looked awful to the user; art directions start as **simple 2D SVG drawings**, and 3D follows only after a 2D direction is approved. |

| Art direction (after the 2D concept sheets) | **DMC meets vinyl toy, anime feel** (like Fullmetal Alchemist's 3D look), targeted at 16-17-year-olds. The four-direction sheets were "not polished enough": line quality, anatomy/poses, shading and faces all need to be much better. Next: one hero only, polished to a high bar, before the cast. |

| 3D models | **Made with ChatGPT** (the hand-drawn SVG hero sheet was "not good enough"). One prompt per model that yields a file the game uses with no conversion: `design/models/` (contract, prompts, reference skeletons, `npm run model-check`). The game loads `public/models/<id>.glb` when present and keeps its primitive model otherwise. |
| Heavy-hit freeze | **No freeze.** Heavy hits follow the hitstop setting like every other hit (default 0 ms); the builders' extra 3-6-frame impact stop (`HitDef.stop`) was removed. |

### Round 9: game-logic decisions made WITHOUT the user (reviewed 2026-09-27)

Every rule or behaviour change taken during the round 9 build without asking. Visual-only choices (colours, names, poses, art) are in `round9/confirm.md`. **Reviewed in round 11:** all kept as built, except the changes listed in "Round 11" below.

**Controls and input (lead)**
- Gamepad: heavy = RB, lock-on moved RB -> R3 (right-stick click), gun cycle = d-pad down, previous melee weapon = d-pad left.
- Keyboard: Q only cycles forward (blade -> gauntlets -> whip -> scythe -> blade); there is no keyboard key for "previous weapon".
- Auto-fire: a quick tap on Shoot still fires one shot (8-frame press buffer); holding fires every interval.
- Switching guns (R) drops a rocket charge in progress.
- Quick Run faces the run direction while locked, and keeps doing so in a jump taken out of a Quick Run.
- A heavy press never grabs a staggered enemy, never becomes the unlocked gap-closer lunge, and never starts the LMB-hold charge stance.
- Heavy resolution order: lock-on + stick heavy command > chain from the current / just-finished move (within the 10-frame chain grace) > neutral heavy. Heavies have no pause branches.
- Raising guard drops an attack press buffered before it (it used to fire when the guard came down, seconds later).
- An attack or heavy pressed during hit-freeze is kept and fires on the first free frame.

**Combat rules (builders)**
- Heavy strings continue across a weapon swap (blade H1, Q, gauntlets H2; a light step continues into the other weapon's L..H mix).
- The air heavy can also end an air string, not only start from neutral.
- Holding a button only affects the move that button started (a heavy started while LMB is held no longer drops into the charge stance).
- Splash stagger (heavy enders, launchers, finishers, charge moves) skips enemies that are juggled, knocked down, held, thrown, caught in a Gravity / Magnet well, armoured, or were hit directly by the same swing.
- Burst escape: costs 1 Trigger Surge bar (refused with a "denied" sound without one), invulnerable frames 0-12 of 30, breaks out of a flinch or guard-break stagger, works in the air, not while knocked down / rolling / holding a grab.
- The lock-on heavies (heavyToward / heavyAway) do not use magnetism; the plain heavy string does.
- The unlocked gap-closer distance now depends on the equipped weapon (whip: from 6 m so a 5 m lash still hits; blade / gauntlets unchanged).
- A swap between a move's start and its projectile frame keeps that move's own projectile (it used to be lost).

**Weapons (builders)**
- Whip: brutes cannot be pulled; the lash reels the hero to them instead. Whip pull and scythe hook on the same victim: the newer one wins.
- Scythe: while the thrown scythe orbits (~2.5 s) the hero can only swap, shoot or cast; its moves are refused until it returns. Wide scythe arcs hit progressively across the swing (far side last), scythe only.
- Gravity costs 26 MP (was 20) and slams every caught enemy down, standing ones included. Casting it again crushes the running clump first. It takes over a Magnet clump (Magnet then Gravity is a combo).
- Gravity and Magnet pull only free enemies: no training dummies, not a held or thrown enemy. Being pulled in cancels an enemy's attack and frees its attack slot.
- Empty magic slot: pressing it does nothing (no MP, no move, no feedback).
- Shotgun: an extra point-blank blast (12 damage + stagger) within 2.5 m and a 110-degree front arc.
- Rocket: the enemy it touches takes the direct hit instead of the splash; 40-frame cooldown between rockets.
- Spread burst shots flinch instead of stagger (avoids 5 reaction prompts at once).
- Grapple: guard while holding = human shield (it no longer drops the hold); the shield blocks frontal shots and blows within 75 degrees, the held enemy takes the damage and can die, the hero walks at 45 % speed, and after 150 frames the enemy is shoved away.
- Grapple: every throw homes slightly on the lock target, else the nearest enemy within 35 degrees and 14 m (dummies count).
- Grapple: Sky Grapple can be cancelled from frame 11 (was 30) so heavy can branch into the piledriver; side effect: dive kick / ground pound also cancel it and drop the enemy.

**Free-roam field (builders)**
- No training dummies in the field.
- Wall kick: Jump in the air next to a wall (the one you move toward, push or face) kicks off it without spending the air jump; a second kick off the same wall keeps 60 % of the lift; landing or switching walls resets it.
- Ledge grab is automatic (no button); Jump climbs, guard or pushing away drops, then 20 frames before the next grab; getting hit while hanging knocks the hero off.
- Encounter zones: the barrier is a position clamp that holds the hero and the wave inside (enemies cannot be knocked out); a zone re-arms only after the hero leaves; no ambush if the enemy cap is reached; a sandbox reset or clearing enemies inside a zone restores it instead of counting it cleared.
- The camera pulls in when a wall blocks it (field only).

Bugs from the playtest (fixed without a decision): lock-on halo drawn over the hero; the arm relaxing during a pause-branch wait so the next move snaps out of a rest pose.

## Pending

- Later: bosses, progression, missions, Drive form, styles, cross-style combos (see `ideas.md` for parked items).

## 2026-09-26 - Original model concept approval

The user approved all 14 newly generated model concept sheets and explicitly authorized creating the full 3D models from them. Build original meshes; do not reuse the low-quality reference GLBs. Keep the existing contract's rigid joints, anchors, palette, dimensions and budgets. The sheets and approval are recorded in `design/models/production/`. Deliver GLBs in `public/models/`; game-side loading remains separate work.

## Round 10: 3D models in the game (2026-09-26)

| Topic | Decision |
|-------|----------|
| ChatGPT's 14 models | **In the game now, as placeholders.** They pass the contract and attach cleanly (in-game captures), but the characters are code-built shapes (Opus review: placeholder quality). Better models drop into the same `public/models/<id>.glb` slots with no code change. |
| Lighting of the models | **Per-look character light**: exposure / fill light for characters tuned per arena look so the designed colours hold (the hero blew out to near-white in plaza; enemies read near-black). Model colours stay as designed. |
| Next model quality step | **Image-to-3D + a conversion script**: the user generates each character from the approved concept images in an image-to-3D tool (their account); a project script turns that output into a contract file (scale, rest pose, rigid parts cut at the joints, colours mapped to the named materials, triangle budget). |
| Model sources in git | **Sources only**: the 14 game files, Blender sources, build scripts, docs and one overview image are committed; the 82 MB of renders and the full-size concept PNGs stay on disk, ignored by git. |
| Model polygon count | **Higher-polygon models** (user). Budgets raised to about 4x the v1 delivery (measured free in crowd30 / crowd60, `perf/baseline.md`), plus a quality floor at 40% of the maximum that the prompts' self-check enforces; the prompts now require smooth subdivided surfaces with no visible facets. |

## Round 11: review of the round 9 choices (2026-09-27)

The user went through `round9/confirm.md` and the builders' game-logic list section by section. Everything not listed here is **kept as built**.

**Combat**

| Topic | Decision |
|-------|----------|
| Burst escape | Keeps its cost (1 Trigger Surge bar) and invulnerability (frames 0-12), but **no longer breaks a flinch or guard-break stagger**: it only works while the hero is free to act. |
| Gamepad | Kept: heavy = RB, lock-on = R3, guard = LB. |
| Grapple input map | Kept as built. |
| Whip / scythe commands | **Pulls, reel and hook move to lock + direction + heavy.** The light lock + direction commands become **blade-style strikes**: toward = gap-closing lunge strike, away = launcher, side = a wide sweep. Whip: lock + toward + heavy = reel to the enemy (zip), lock + side + heavy = pull it to you (snatch); the whip's heavy dash (heavyToward) is dropped. Scythe: the hook stays on lock + side + heavy; the orbiting throw moves to the pause branch s1 s2 (pause) attack, the hook's old pause slot. |
| Heavy strings | A heavy can branch off **every step** of any string (not only L H / L L H / L L L H / H L). **Magnetism also slides the hero into range for the lock-on heavies.** |
| Splash | Splash **deals small damage** as well as the stagger, and it now also hits **juggled and knocked-down** enemies (the other exclusions stay). |
| Grapple throws | **Stronger homing**: aimed throws almost always connect with their target. |
| Grapple facing | **Track the lock**: the hero turns with the lock target during grapple moves. |
| Sky toss | **Higher**: about 4 m above the release point (was 2.4 m). |

**Magic**

| Topic | Decision |
|-------|----------|
| Empty slot | Pressing an empty magic slot **flashes the slot with a short "empty" sound** (still no MP, no move). |
| Gravity | Kept: 26 MP, slams everything it catches. **Training dummies are pulled too** (Gravity and Magnet). |
| Magnet | The hold **ends in a small crush that knocks the whole clump down** (KH2). |
| Aero | **Casting sends a shove pulse** that pushes every nearby enemy away; the 6 s wind barrier then runs as built. |

**Guns**

| Topic | Decision |
|-------|----------|
| Fire rates | **About 25% faster** for every gun (shorter gaps between shots and a shorter rocket cooldown). |
| Shotgun | **Damage by distance**: no separate point-blank blast; pellets hit harder up close. |
| Rocket | The enemy it touches takes the **direct hit plus the splash**. |
| Spread burst | **Seeded random spread** instead of an even fan (shots still flinch). |

**Whip and scythe**

| Topic | Decision |
|-------|----------|
| Whip look | **Chain whip**: a segmented metal chain instead of the leather lash. |
| Scythe throw | The thrown scythe **orbits the lock target** (not the hero). |
| Scythe carry | **Always on the back** when not attacking. |
| Sweeping arcs | **All melee weapons** sweep progressively across the swing (far side hit last), not only the scythe. |

**Free-roam field**

| Topic | Decision |
|-------|----------|
| Map | **Hand-made map with landmarks** replaces the wave-built terrain. |
| Map edge | **Physical edge** (cliffs / walls) instead of the invisible 90 m ring. |
| Encounter zones | **Enclosed ruin arenas**: each zone is a ruined courtyard whose openings are sealed by physical gates or falling rubble when the wave starts. The seal collides with everything (hero, enemies, thrown bodies: enemies can be slammed into it) and opens when the wave is cleared. No KH-style ring barrier. |
| Zone count and waves | **About 8 zones, bigger waves** of 7-10 enemies arriving in two parts. |
| Wall kick | **Full lift every time** (the 60% same-wall rule is removed). |
| Ledges | **Build ledge shimmy** (move left / right while hanging). |
| Golden field stone | Under golden's strong low sun the field's sunlit stone clipped to pale khaki: **tone the golden field only** (less sun on stone, warmer stone base) so sunlit faces stay orange-red stone; the arena's golden look is unchanged (2026-09-27). |
| Neon sky | Neon's near-black rainy sky hid its stars: **show a few stars through gaps** between the rain (brighter stars in neon only) (2026-09-27). |
| Leaving a sealed courtyard | Full-lift wall kicks can climb the 9.2 m+ courtyard walls. **Climbing out resets the wave**: leaving a sealed courtyard aborts its wave and reopens the seals (asked after the field build, 2026-09-27). **Replaced on 2026-12-26**, see "Leaving a sealed courtyard, new rule" below. |

**Playtest 2 (2026-10-03, `design/playtest-2.md`)**

| Topic | Decision |
|-------|----------|
| Enemy facing after a hit | From the playtest note "he should turn slowly like a moving enemy": a hit no longer snaps an enemy round to face the hero. It turns back at **its own turn rate** (brute ~1.4 s per half turn) and steps round; only training dummies face each hit. Builder choices to confirm: the brute starts an attack only within 30 deg of facing the hero, a flanked brute turns on the spot (slower walk the further it faces away), Gravity / Magnet turn victims at 10 rad/s. Open: a counter to flanking (playtest 2 notes). |
| Running speed | **Normal run +50%: 7.5 -> 11.25 m/s**; Quick Run (x1.6) and glide (x1.3) scale with it to 18 and 14.6 m/s (playtest 2 #13, decision 1b). |
| Style scoring | **DMC drain** (option A, #2): the meter drains even while hitting, faster per rank (about 2 / 4 / 7 / 11 / 18 / 24 / 30 / 38 pts/s from no rank to SSS), with today's decay after 2 s idle; cap 600; a 12-use repetition memory pays x1 / .5 / .25 / .1 / 0; targets 2-4 of one swing add +35 / 25 / 15%, more add nothing; a kill adds +3 x the move's freshness (retuned from 5 for the 11.25 m/s run; S / SS drains 27.5 / 28); a hit drops two ranks, landing 30% into the new rank, memory kept. Goal: mashing sits around C, varied two-weapon play reaches SSS in ~20-25 s and holds it about half the time. Numbers are a starting point for a feel pass. |
| Crowd fights and difficulty | **Attack director + two separate difficulty settings** (option A + the user's addition, #11): an **Enemy AI** difficulty (Easy / Normal / Hard: attack slots, ranged enemies share the slots, a gap after a slot frees, no slot for enemies behind the camera on Easy and Normal, cooldown / windup scaling) and a separate **Damage** difficulty (Easy / Normal / Hard: damage the hero takes). Default Normal / Normal. Replaces the round 7 rule "at most 2 enemies attack in melee at once". |
| Brute flanking | **Below 40% HP the brute's stagger shrinks with every hit** (#9, decision 8), so a flanked brute recovers and turns back sooner late in the fight. |
| Hero hair | **Rewrite the hair in the model generator** (`design/models/production/characters.py`, option 5a): a hair mass covering the temples, ear tops and nape, 25-35 rounder locks in layers, checked from all 24 turntable views. |
| Scene switch | **In-page switch, no reload** (#4, 6aaa): a short fade, plus the loading card when the build takes longer; loadout, weapon / gun in hand and sandbox toggles carry over, HP / MP / Surge / style start fresh; picking a scene closes the menu and drops the player in. |
| Enemies reaching a hero on a wall | **Imps leap and climb** (#20, decision 9a): imps leap onto ledges up to ~3 m and claw-climb taller walls (courtyard walls) in ~2-3 s; exposed while climbing (one hit knocks them off); at most 2 climbing at once; brutes stay on the ground, gunners keep shooting. |
| New enemy types | **Charger, Blink assassin, Harrier, Bomber, Armored knight (elite)** (#23, decision 10 abdef; not the Warden). Gameplay first on primitive rigs, then 2D concept sheets for approval, then ChatGPT model prompts through the model contract. |
| Camera near walls | **The camera rises and looks down over the hero** instead of closing in on him when a wall is behind it (decision 11a). |
| Shift and magic | **Shift = Quick Run right away** (hold while moving, no dodge first; X keeps tap = dodge, hold = dodge into Quick Run). **Magic: tap 1-4 casts directly** (no hold key); items stay on hold Tab / mouse forward side button + 1-4 (#7, decision 2a). |
| Running and gliding sounds | From the playtest note "add running and gliding sounds" (#18), builder defaults to confirm: footsteps from a sim-side gait clock that also drives the legs (`src/sim/gait.ts`, numbers in `FOOTFALL`), three surfaces (stone: arena, courtyards, ruins, bridge; grass / dirt: field ground; metal: the Giant Sword), walk quieter, Quick Run heavier plus a light wind, glide = wind + coat flutter following glide speed, all at least 4 dB under the slash and dodge; no sound when the style rank drops (#19). |
| Twin pistols | **Alternate right / left per shot** (Ebony & Ivory; a gun swap or refill restarts on the right), every shot leaves its own barrel; damage and reach at a given distance from the hero unchanged (playtest 2 #14). While guns are out the upper body holds the gun stance, also running and in the air (kept after review: reads like Dante); firing cancels the air-jump somersault. Rocket and Fire splash no longer reach through walls. |
| Lock-on across fights | **G arms lock-on until pressed again** (#21): when the target dies and nothing is in range it stays armed ("Lock on searching", free camera); the next enemy within 12 m inside +-60 deg of the camera is locked automatically, never while hanging / shimmying / climbing; the wheel picks a target while armed; G with nothing in range arms (soft chirp). |
| Scythe on the back | Builder defaults to confirm (#3): the carried scythe is strapped to the torso along the back (the shaft beside the head, crescent above), **hidden during ground rolls and while knocked down / KO / getting up** (strapped, it would cut through the floor), shown again when clear. |
| Slopes and steps | From the playtest notes #5 / #15 (builder numbers to confirm): walkable up to 33 deg at any speed (uphill speed x(1 - 0.4 sin a)); running carries him onto steeper banks by speed: 38 deg at 11.25 m/s, 46 deg at 18 m/s, never 55+; above the limit speed decays at 0.75 g sin a and he slides back (cap 9 m/s); steps up 0.6 m (the rampart stair and bridge ends walkable, rails / walls / seals / cliffs not); approach ramps at the highcourt east / west, towerfoot north, moonward north and sunken north gates. |
| Dodge speed | **Dodge roll +50%** to match the faster run: 14 -> 21 m/s, ~5.7 m instead of 3.8 m, same frames and i-frames (decision 12a). |
| Arena size | **The training arena stays as it is** (decision 13); bigger spaces come from new scenes. |
| Big scenes (#24) | **More scenes, about 100x the field's area** (~10x wider, ~1.8 km across; 24a-a). **Hybrid generation** (24b-a): each scene is a small seeded recipe (seed, terrain style, placement rules, a list of hand-designed landmarks and fight courtyards); terrain and scatter grow from the seed, the same seed gives the same world, editing the recipe changes the world, almost nothing to download. **Changed over time both ways** (24c-c): an in-game editor (move / add / remove landmarks and zones, re-roll a region, save the recipe) and a world that evolves by itself over real time. **The current hand-made field stays as one scene** if the recipe schema can express it; if keeping it fights the schema, it is replaced (24d). Step one: a generator that draws each world as a top-down map image (2D first) before 3D. Needs the seamless scene switch (#4) and crowd performance (#22). |
| Big scenes, D1-D12 (2026-12-26, `round12/worlds.md` section 10) | **D1 Highlands** first (judged as 2D map galleries). **D2** about **40-60 courtyards** per world (one every 150-200 m of road). **D3 all three between them**: landmarks and ruins, small road ambushes (3-5 enemies, no seals) and packs that roam the roads. **D4 live changes**: the world changes in front of the player while he plays (a ruin collapses at the hour mark), not only on load. **D5** the look stays the player's choice. **D6 a separate 2D map editor page**, no in-game overlay. **D7** built-in worlds in the repo, edits in the browser, export / import as files. **D8 gates and a hub world map**: a world is first unlocked by walking through a gate that leads to it, then the hub map offers fast travel to it. **D9** discovered landmarks become warp points inside a world. **D10** today's field stays as `field-classic`. **D11** cleared courtyards reset on every visit. **D12** updates may change generated content; hand-placed and edited pieces stay where they are. |
| Style variety | **Weapon switching counts as variety, but the top ranks also need a mix of move types** (playtest 2 #2 follow-up): within the last 12 s (a held rank keeps its gate 3 s longer), SS needs moves from 3+ categories and SSS from 4+ categories and 2+ melee weapons (light strings, heavies, launchers / air, command moves, guns, magic, reactions / throws); until met, points stop just short of the next rank. Openers and input commands share memory across weapons so mashing cannot farm freshness. |
| Waiting enemies (#11 follow-up) | On Easy and Normal waiting enemies hold spots **inside the camera's front arc** and walk round into view before attacking; Normal's attack cone is 100 deg (every attack starts on screen); Hard keeps the all-round ring. Below 40% HP the brute also **turns faster (3.3 rad/s, from 2.2)**, from the note "so he can turn faster". |
| Hero head (#1) | Built in the generator (`design/models/production/hero_head.py`): a closed hair mass plus 33 round locks (crest, temples, fringe, crown / back, nape, sides, the long lock hanging behind the eye line with its last third red), build checks for roots, bends, eye clearance from every side and bare skin at the nape; eyes as flush decals with a deliberate thick ink upper lid merging into a dark brow, little white, a ringed iris with a round pupil and a catchlight (the half-lidded look the old outline bug made by accident). Iris colour unchanged (contract colour). |
| Solid wall dressing (#6, #17) | **What you see is solid**: battlements, doorway pilasters, keystones and tree trunks collide. Battlements sit on the wall's outer edge (a crenellated parapet) so the wall walk stays clear; pilaster, keystone and trunk tops are not perches (the hero slides off), keeping the earlier rule that leaving a sealed courtyard takes 2+ wall kicks. |
| Hero model in Blender (2026-10-31) | **Rebuild the hero in Blender for review first, not in the game yet** (user). The body under the clothes starts from Blender Studio's CC0 *Human Base Meshes* (user approved the download; the first body built from shapes "looked AI slop", unreal shoulders and waist), re-posed to the I-pose and fitted to the rig's joints; coat, sleeves, trousers, straps and plates are cut from that body; the head is the base head stylised to an anime face; hair, gloves, boots and hardware are sculpted. Builder choices to confirm when porting: **shoulder joints at x 0.225 instead of the contract's 0.29** (0.29 hangs the arms ~9 cm off a believable torso); after the user asked for review rounds against the concept, **the concept's proportions** (short torso, long legs: hips 1.14, knees 0.65, shoulders 1.66 instead of 0.98 / 0.50 / 1.58), a natural fist (grip along X) and review-only materials (19, the contract allows 16). Removed from the repo on 2026-11-07, see the next row. |
| Attacks during a dodge roll (2026-12-26) | **Remember any press**: an attack or heavy pressed at any point during the roll comes out when the roll ends (before, it was ignored up to the last frame). The roll's length, i-frames and cancel rules stay the same. |
| Leaving a sealed courtyard, new rule (2026-12-26) | **The heavy launcher + 1 wall kick escape stays, and climbing out no longer resets the wave** (user): the wave stays as it is, the doors stay shut until it is cleared, and he can climb back in. Replaces the round 11 rule. Builder choice to confirm: slipping out through a doorway before its seal has shut still resets the wave. |
| Sword while running (2026-12-26) | **In hand, trailing behind him**, as built (not on the back like the scythe). |
| Going public (2026-11-07) | **MIT license for everything, including the 3D models; the README states the project is AI-generated** (user). **Blender files removed** (user): the hero review model (`design/models/blender/`, `npm run hero-blender`, including a Hunyuan3D-generated shape removed over its license terms) and the `design/models/production/blend/` copies; the game uses the GLBs. Public text describes the genre without naming franchises; design notes may still name them as references. |
