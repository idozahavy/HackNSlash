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

## Pending

- Later: bosses, progression, missions, Drive form, styles, cross-style combos (see `ideas.md` for parked items).
