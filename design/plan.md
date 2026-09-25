# Build plan: combat sandbox (milestone 1)

Scope comes from `decisions.md` rounds 1-4b. Parked ideas in `ideas.md` are out of scope.

## Architecture

- **Babylon.js 9 + Havok + TypeScript + Vite.** HUD and menus are HTML/CSS over the canvas.
- **Fixed-step simulation at 60 Hz**, rendering interpolated. Hitstop, slow-mo and pause act on sim time. A seeded RNG keeps runs reproducible.
- **`src/combat/` is pure TypeScript** (no Babylon imports): move data (frames, hitboxes, damage, launch, cancel windows), combo graph (hybrid input: mash strings, pause branches, lock + direction commands, air variants), damage + guard/perfect guard, style meter, surge meter, spells/items. Unit-tested headless with Vitest.
- **`src/sim/`** owns entities and runs the combat rules each step; Havok character controllers handle movement against the arena. Juggle physics (launch, float, slam) is custom so it stays controllable.
- **`src/view/`** draws the sim: primitive hero/enemy rigs with procedural poses (from the Feel Lab), VFX, camera rig, lighting presets. The view never changes sim state, so the rig can later be swapped for skinned models.
- **`src/input/`** maps keyboard + mouse (first) and gamepad to actions; a script player feeds recorded actions for tests and captures.
- **`src/debug/`**: `window.__game` exposes state dumps, stepping N frames, seeds, spawns and scripted input for tooling.

## Phases

1. **Scaffold + tooling + first slice**: Vite/TS project, fixed-step loop, debug API, capture tool (`npm run capture`), Twilight Plaza arena, primitive hero running with a Havok character controller, orbit camera, toggle lock-on + soft target.
2. **Combat core**: blade moveset through the combo graph, hitbox/hurtbox overlap, damage, hit reactions, style meter, shake (150% default) and sparks settings, training dummy, combo/damage readout.
3. **Enemies + defense**: imp swarm, wisp flyer, shield brute, gunner with simple AI; guard + perfect guard with a counter window.
4. **Arsenal + HUD**: gauntlets and guns, weapon swap, dual shortcut decks (Shift magic, Tab items), Trigger Surge, reaction commands on E, Stack health HUD (Cells option in settings), lock reticle, synthesized SFX.
5. **Sandbox tools + polish**: spawn menu, hitbox/frame-data view, settings menu, per-area lighting presets, perf baseline (`perf/`), playtest.

## Default keyboard + mouse bindings (rebindable)

| Action | Key |
|--------|-----|
| Move | WASD |
| Camera | Mouse |
| Attack | LMB |
| Lock-on toggle | RMB |
| Jump | Space |
| Shoot | MMB (or V) |
| Guard | C (or mouse back button) |
| Swap weapon | Q / R |
| Trigger Surge | F |
| Reaction command | E |
| Magic deck | Hold Shift + 1-4 |
| Items deck | Hold Tab + 1-4 (or mouse forward button) |
| Pause / settings | Esc |

Changed from the decision round (confirmed in round 4c): the items deck was "hold Ctrl", but holding Ctrl while moving with W is Ctrl+W, which closes the browser tab, and Ctrl+1-4 switches tabs; pages cannot block these outside fullscreen. Alt is out for the same reason (Alt+F opens the browser menu).
