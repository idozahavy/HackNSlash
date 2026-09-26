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

Mockup: `design/mockups/feel-lab.html`, published at https://claude.ai/artifact/9swCYYM2FL3JRtDLd6Pays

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

Bugs from the playtest (fixed without a decision): lock-on halo drawn over the hero; the arm relaxing during a pause-branch wait so the next move snaps out of a rest pose.

## Pending

- Later: bosses, progression, missions, Drive form, styles, cross-style combos (see `ideas.md` for parked items).
