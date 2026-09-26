# Idea backlog

Ideas the user asked to keep for later. **Do not implement any of these until the user explicitly says so.**
When one is picked up, it first goes through a decision round (options + recommendation), like every other feature.

| # | Idea | Status | Notes before implementing |
|---|------|--------|---------------------------|
| 1 | **Horde stage** (Dynasty Warriors style): one player vs hundreds of enemies | Parked | Needs instanced/LOD enemies, cheap crowd AI, wide sweeping attacks, KO counter. Perf budget must be measured first (`/perf-fix`). |
| 2 | **NieR: Automata style mechanics** | Parked, needs explanation first | User has watched but not played it. Before any work: write a plain explanation of its systems (pod/ranged companion, light/heavy weapon sets, dodge-offset, chip-based build system, bullet-hell projectiles, camera/genre shifts to top-down and side-scroll, hacking minigame) and let the user choose which, if any, to adopt. |
| 3 | **Colossus bosses** (Shadow of the Colossus style) | Parked | Giant bosses you climb, weak points to find, grip/stamina, each boss a unique puzzle with smart behaviour. |
| 4 | **Beat-synced damage bonus** | Parked | Attacks landed on the music's beat deal more damage / build style faster. Needs a beat clock tied to the soundtrack, timing window tuning, visual/audio feedback for on-beat hits. |
| 5 | **Double jump** | **Picked up (round 8)**: KH high jump + one air jump, plus Glide | Air mobility; interacts with air combos, enemy-step and jump-cancel. |
| 6 | **Teleport + dodge** | Dodge **picked up (round 8)**; teleport still parked | Dodge for everyone; teleport only on specific styles. Used both in fights and for traversal/running. |
| 8 | **Kingdom Hearts style summons** | Parked | KH1/KH2 summons: call an ally character that fights beside you (or takes over briefly with its own moveset / limit), costs MP or a summon gauge, lasts a limited time. Needs: which summons, how they are called (deck slot? drive gauge?), ally AI, their own attacks and visuals. Decision round before building. |
| 9 | **Twilight town district** (free-roam scene 2) | Todo (round 9) | KH Twilight Town: streets, plaza, stairs, alleys, reachable rooftops, walls/ledges for wall jumps, a tower to climb. |
| 10 | **Gothic castle** (free-roam scene 3) | Todo (round 9) | DMC-style courtyard, halls, bridges, towers; tight spaces with verticality. |
| 7 | **Trigger Surge per style** | Parked (user said "maybe") | Each style gets its own surge (effects, look, maybe moves). Prepared for: surge effects are a data definition (`SurgeDef`), the sandbox ships one (DT classic). Needs styles first. |

## Already decided as "later" in the design rounds

| Idea | Source |
|------|--------|
| Styles (after weapons), each style owns its weapon and moveset | Round 2 answer |
| Cross-style combo chains (e.g. fist, sword, sword, fist, fist, sword finisher) chosen from a Kingdom Hearts style skill list | Round 2 answer |
