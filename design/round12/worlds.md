# Round 12: big generated worlds (plan)

Source: `design/decisions.md`, Playtest 2 row "Big scenes (#24)" (24a-a: about 100x the field's area, ~1.8 km
across; 24b-a: hybrid generation from a small seeded recipe; 24c-c: changed over time by an in-game editor AND by
the world itself over real time; 24d: keep the hand-made field as one scene if the recipe can express it; step one
is a 2D top-down map generator). Context read: "Free-roam field" rows, `design/round11/field.md`,
`src/sim/terrain.ts`, `ground.ts`, `fieldColliders.ts`, `zones.ts`, `src/view/field.ts`, `fieldArt.ts`,
`shadowBox.ts`, `perf/baseline.md`, `design/playtest-2.md` (#4 seamless scene switch).

Status: a plan; the user answered its open decisions D1-D12 on 2026-12-26 (section 10: where an answer differs from
the recommendation assumed in sections 2-8, section 10 wins). The numbers below come from throwaway spikes (kept
outside the repo).

## Summary

- A **world** is one small JSON **recipe** (1-15 KB): a seed, a terrain style, a list of hand-made pieces and
  placement rules. A pure TypeScript **generator** (no Babylon, like `src/combat/`) turns recipe + seed + date into
  **WorldData**: a 1 m height grid for the whole 2 km square, placed pieces, roads, zones, solids. The same input
  always gives the same world.
- Generation runs once when the scene loads, in a Web Worker: about **0.5 s** for a 2 km world at 1 m (measured).
  The sim keeps the whole height grid (16 MB), so the floor API works everywhere. Havok gets terrain only in
  64 m tiles round the hero; the view draws the terrain as nested LOD rings of 64 m tiles.
- Today's landmarks and courtyards become **pieces**: one module each, with parameters, a footprint, placement
  limits, local solids and a view builder. A recipe places them by hand or by rules.
- **The current field fits the schema** and stays, as the built-in recipe `field-classic` (section 3).
- The **editor** changes the recipe (never the sim), with undo, validation and save / export. **Evolution** is a
  pure function of the recipe and the real date, applied on top of it when the scene loads.
- Everything is proven by one-command tools: the 2D map image, a fairness / reachability check over many seeds,
  golden-hash determinism tests, and streaming perf scenarios.

## 1. Spike results (what decided the plan)

Measured on the project machine (Ryzen 5 5600X, Node 24.18 = V8, the same engine as Edge), one thread.

| Spike | Result | What it decides |
|---|---|---|
| Today's terrain (`designHeight`, point function: every sample loops over all hills, pads, the valley and the 36 rim edges) | ~7.4 us per sample warm; `terrain.ts` takes **362 ms** to load (it builds the 201 x 201 grid at module load; `field.md` still says ~5 ms). 341 x 341 view samples: 1.4 s, `rimDistance` alone 0.5 s | At 2049 x 2049 samples this pattern would take ~30 s. The generator must work in **raster passes** (whole grids, each feature touching only its own box), not "ask every feature at every point". |
| Raster pipeline for a 2048 m square at 1 m (4.2 M samples): macro noise on a 4 m grid, smooth upsample, slope classes, 48 courtyard sites, pads, MST roads by A* on a 4 m grid, road carving, reachability + trap flood fill | macro 98-111 ms, upsample 53-60, slopes 26-30, sites 4, pads 11-15, roads 122-233, carve 21-25, reach + traps 174-232: **~0.5-0.6 s total**. Same seed twice = same 1 mm-quantised hash. Seed 7: 3 of 47 roads found no path under a 15 deg grade limit | Generation at scene load is cheap; no download or bake needed. Road rules need a fallback (steeper ramp, switchback, or move the site). |
| Top-down map image, 1024 px (2 m per pixel): hillshade, slope classes 33 / 38 / 46 deg, rim, roads, courtyards, spawn, trap cells | 167-187 ms to draw + encode (1.6 MB PNG, Node zlib, no dependency) | The M1 map preview is a Node tool, no browser needed. |
| Havok collider for one 64 m tile at 1 m (65 x 65 samples) | MESH shape (today's field) **12.6 ms** build (p50, max 14.5); HEIGHTFIELD shape **0.17 ms** (max 0.36); dispose 0.1 / 0.02 ms | Stream colliders as heightfields: a mesh tile would be a visible hitch. |
| Havok heightfield vs the sim's `heightAt` (two triangles per cell, a-b-c and b-d-c) | **Exact match (0.0000 m over 680 rays)** when the rows are fed **z-reversed** (the heightfield spans its body's centred square, row 0 at +z); every other layout was off by 2-3 m | Heightfields keep today's guarantee (floor API = what the hero stands on); a test locks the layout. |
| View tile: fill 65 x 65 vertices (position, normal, colour, uv) from ready grids | fill 0.15 ms, new mesh create + dispose 0.25 ms, pooled update 0.14 ms (JS side, NullEngine) | Streaming the view costs well under 1 ms per tile; pool the tile meshes. |
| Today's field tables as JSON (hills, valley, gorge, rim, pads, zones, ruin walls, pillars, beams, tower, sword, Moon Gate, bridge) | **5.4 KB, 1.6 KB gzipped** | The whole hand-made field is a tiny recipe. |

## 2. Architecture

### 2.1 The parts

```
recipe (JSON, 1-15 KB) --validate/migrate--> recipe --evolve(date)--> effective recipe
   --generate (Web Worker; same code in Node tests and tools)--> WorldData
        sim:  WorldGround (heightAt over the 1 m grid, solids hash, seals)  -> enemies, projectiles, spawns, zones
              Havok tile ring (heightfields + boxes, 3 x 3 tiles round the hero) -> the hero's controller
        view: LOD terrain rings, scatter blocks, piece meshes, far landmark silhouettes
        tools: 2D map image, fairness check, editor overlay
```

Rules kept from the project: the sim never reads the view, the view never changes the sim, randomness goes
through seeds, generation is plain TypeScript with no Babylon imports (it runs headless in Vitest, in a Worker and
in the Node tools).

### 2.2 The recipe (schema v1)

Versioned, validated JSON. **Authored** = stored in the recipe. **Generated** = rebuilt from it every load, never
stored.

| Field | What it holds | Bounds (validator) |
|---|---|---|
| `format`, `version` | `"hns-world"`, schema version (old files are migrated up, never guessed) | required |
| `gen` | generator algorithm version the world was made with | integer >= 1 |
| `id`, `name` | `[a-z0-9-]{1,32}`, display name | name <= 40 chars |
| `seed` | uint32; every random choice derives from it through named sub-seeds | 0..2^32-1 |
| `size` | world square in m | 256-2048, multiple of 64 |
| `rim` | the physical edge: a noise ring (mean radius, wobble) or a polygon of radii; cliff height | radius <= size / 2 - 64 |
| `terrain` | style id + its parameters (relief, hill scale, ridges, valleys, roughness), or `none` (stamps only) | style from a fixed list |
| `stamps` | authored terrain operations in order: hill (plateau ellipse), valley (polyline: bed, banks), gorge, raise / lower / flatten (shape + amount) | <= 256 |
| `regions` | re-rolled or re-styled areas: circle or rectangle, own sub-seed, optional style, blend width | <= 64 |
| `pieces` | placed pieces: type, id, x, z, yaw, type parameters, flags (`pinned`, `ageless`) | <= 400 |
| `rules` | placement rules: piece type, count or density, spacing, slope / roughness limits, distance bands (spawn, roads, rim, other pieces), parameter ranges, tier curve | <= 32 |
| `suppress` | ids of rule-placed pieces the editor removed | <= 400 |
| `roads` | how to connect pieces: spanning tree + share of extra loops, width, grade limit, which pieces, bridges allowed | |
| `scatter` | density per kind (trees, rocks, grass, ruin bits) and their masks (slope, height, near roads / pieces) | densities capped |
| `zones` | wave rules: tier by distance from spawn or explicit per courtyard, mix per tier (default = round 11 `WAVE.mix`) | |
| `look` | default look, haze distance, palette tweaks for the biome | |
| `spawn` | point + yaw, or `auto` (a road hub near the centre) | inside the rim |
| `evolution` | epoch date, on / off, cadence per layer (weather, decay, openings, season) | |
| `meta` | author, notes, edit time: never read by the generator | strings capped |

Generated, never stored: the height grid, the colour / material grid, pads, road paths and their carving,
rule-placed pieces (with stable ids), tiers, scatter, solids and seals, rim cliffs, the tile index, the map image.

Sizes: a rules-only world ~1-2 KB; `field-classic` 5.4 KB (1.6 KB gzipped, measured from today's tables); a heavily
edited world with ~150 pinned pieces ~15 KB (~4 KB gzipped). Hard cap 256 KB.

**Validation and threat pass** (recipes come from the repo, localStorage, imported files and URL parameters, so they
are external input): who can send one = anyone who hands the player a file, or a page that writes localStorage on
our origin (none today). The validator (hand-written like `params.ts` / `settings.ts`, no new dependency) checks
every field's type, range and length, rejects unknown piece types, styles and fields, non-finite numbers, ids
outside the pattern, files over 256 KB and counts over the caps above, so a hostile recipe can neither crash the
generator nor make it run for minutes (the caps bound the work; the generator also has a step budget and fails
cleanly). Failure = one console warning and the scene falls back to the last good recipe (like a refused model).
Tests feed malformed, oversized, duplicated-id, out-of-order-version and hostile recipes.

### 2.3 The generation pipeline

Raster passes over grids, in a fixed order, each stage with its own sub-seed (`hash(seed, "roads")`,
`hash(seed, regionX, regionZ)`), so adding a stage or re-rolling one region never reshuffles the rest.

| # | Stage | Output | Time (spike, 2 km at 1 m) |
|---|---|---|---|
| 1 | Validate, migrate, apply evolution for the date | effective recipe | ~0 |
| 2 | Macro terrain on a 4 m grid: style noise (fBm, ridged, domain warp), the rim ring with mountains outside, region overrides blended in | 513 x 513 grid | 98-111 ms |
| 3 | Authored stamps, each only inside its own box | same grid | small (box-limited) |
| 4 | Smooth upsample to 1 m + a fine detail octave | 2049 x 2049 Float32 (16 MB) | 53-60 ms |
| 5 | Placement: authored pieces first, then rules region by region (256 m regions, Poisson sites with the piece's limits: slope, roughness under the footprint, spacing, rim margin, distance bands) | pieces with stable ids | 4 ms (48 courtyards) |
| 6 | Pads: flatten under every piece with its blend | heights | 11-15 ms |
| 7 | Roads: spanning tree + loops over pieces and landmarks, A* on a 4 m cost grid (grade limit, rim forbidden), a bridge piece where a road crosses a valley, carve a graded road bed | road polylines, heights | 140-255 ms |
| 8 | Slope classes, reachability and trap check (tools and editor; skipped at play time) | report | 200-260 ms |
| 9 | Solids from every piece (local boxes -> world), seals, rim cliffs, a compact solids hash, the tile index | WorldData | estimate < 20 ms |
| 10 | Colour / material grid at 2 m (grass / dirt / scree / road / bed) | RGBA8 grid (4 MB) | estimate 30-60 ms |
| - | Scatter: per tile, from the tile's own seed, when the view needs it | instances | estimate < 0.5 ms per tile |

Play-time total ~0.35-0.5 s in a Worker (the 16 MB grid is handed over without a copy). The ~30 s first-load
allowance is not touched; a cache is not needed.

**Determinism rules**

- Generator math uses only + - * / sqrt floor and integer hashes (`Math.imul`). No `Math.sin / cos / exp / pow /
  atan2 / hypot` in generation: engines may differ in their last bit, and one flipped threshold moves a courtyard.
  Yaws are quantised to 1/256 turn and read from a literal cos / sin table. (V8 is the only engine we can test;
  this keeps Firefox and Safari players on the same world by construction.) `field-classic` is the one exception:
  its legacy stamps keep today's formulas so it matches today's field exactly in V8.
- Per-tile data (scatter) comes from per-tile seeds, so the order tiles stream in never changes anything.
- Time enters only as an explicit `worldDate` input (section 5). The sim seed (`?seed=`) stays separate from the
  world seed.
- Golden hashes per (recipe, seed, date) in the tests: a code change that moves any world fails a test, and the
  author then bumps `gen` on purpose (open decision D12 on what old recipes do).

### 2.4 Size, tiles and streaming

| Item | Choice | Why |
|---|---|---|
| World square | 2048 m, centred on the origin | 32 x 32 tiles of 64 m |
| Play area | rim mean radius ~900 m (+-40 m wobble) = ~2.5 km^2 | the field inside its rim (r 88-92 m) is ~25,400 m^2: 100x |
| Height grid (sim) | 1 m for the whole square, resident: 2049 x 2049 Float32 = 16 MB | `heightAt` stays O(1) everywhere: enemies, thrown bodies, projectiles and spawns are not on Havok |
| Float precision | float32 at 1024 m = 0.12 mm steps | no floating origin needed |
| Havok terrain | 64 m heightfield tiles, the 3 x 3 round the hero's tile, dropped 2 tiles away (hysteresis) | only the hero's controller uses Havok; he is always >= 64 m from an unloaded tile (3.5 s at Quick Run 18 m/s) |
| Havok solids | each piece's boxes and seals load with the tiles its footprint touches | courtyards straddling a tile border load whole |
| Solids hash (sim) | one flat cell-start + index array (8 m cells, 256 x 256) instead of today's array of arrays | 65k cells; no per-cell arrays |
| View terrain | nested LOD rings, every tile 65 x 65 vertices: 64 m tiles at 1 m (4 x 4 round the hero), 128 m at 2 m, 256 m at 4 m, 512 m at 8 m out to the whole world; skirts hide the cracks; a fixed pool of tile meshes per ring, refilled in place | ~50 terrain draws, ~220k vertices (today: one 116k-vertex draw); a refill is 0.15 ms |
| Scatter | grass only on the 1 m ring tiles; trees, rocks, ruin bits as thin instances grouped per 256 m block (frustum culling works per block) | ~3,400 trees at today's density (34 in the field) |
| Pieces | full meshes within ~350 m (built when entering, disposed past ~450 m), merged per piece and material; landmarks get a fog-exempt silhouette beyond (the tower, the Giant Sword, the Moon Gate are navigation marks) | per-mesh CPU is this machine's cost (perf/baseline.md), so fewer, bigger meshes |
| Shadows | unchanged: `FIELD_SHADOW_BOX` already follows the hero | re-check its depth (230 m) against taller generated mountains |
| Camera far plane | keep 700 m (`stage.ts`), haze + far silhouettes beyond | a 1.8 km far plane at near 0.1 risks z-fighting; reverse depth is the fallback |

Budgets (go into `perf/baseline.md` when built): generation <= 1.5 s in the browser Worker; streaming <= 2 ms
of main-thread work per frame (a queue: at most a few tiles and one collider set per frame); no frame over 25 ms
while running across the world; frame CPU / GPU p95 <= 16.7 ms in the new `world`, `worldrun` and `worldcrowd`
scenarios; JS heap at most +60 MB over today's field; idle draws <= 700 (field today: 420).

### 2.5 Pieces

Today every landmark is module constants plus hand-written code in three places (data in `terrain.ts`, solids in
`ground.ts`, meshes in `view/field.ts`). Each becomes one **piece type**:

- `src/worlds/pieces/<type>.ts` (pure): parameter schema and defaults, footprint (rectangle, pad blend, clearance),
  placement limits, solids in local coordinates (boxes, seals, fences, ledges, steps), sockets (doorways with their
  outward direction for roads, wave spawn points, the climb start), decay stages for evolution.
- `src/view/pieces/<type>.ts`: today's builder code (`buildCourtyard`, `buildSword`, `buildMoonGate`, the
  bridge, colonnade, rampart and tower parts of `field.ts`), driven by the piece instance instead of constants.
- The world's solids = every piece's local boxes moved into place. For `field-classic` that must give exactly
  today's `FIELD_SOLIDS` (a parity test).

| Piece | From today | Parameters | Placement limits (rules) |
|---|---|---|---|
| courtyard | `ZONES`, `courtPieces`, seals | interior hx / hz, openings (side, offset, gate / rubble), tier, wall height | pad 3 m wider than the walls, roughness under it <= ~6 m, >= 60 m inside the rim, a road reaches one doorway, doorway approach <= 15 deg for 8 m (playtest 2 #5) |
| tower | `TOWER` with its climbing route | height, route variant | high ground, clear 10 m round the climb start |
| giant-sword | `SWORD` | yaw, scale | high point, open sightlines |
| moon-gate | `MOON_GATE` | ring radius, lift | ridge or high ground |
| bridge | `BRIDGE` (two spans, a jump gap) + `GORGE` | span lengths, gap | made by the road stage where a road crosses a valley |
| colonnade | `PILLARS`, `COLONNADE_BEAMS` | count, spacing, broken pattern | along a straight road stretch |
| rampart | `RUIN_WALLS` 5-7, `STAIRS`, `WALL_WALK` | length, height | a hill flank |
| ruin bits | kick corridors, ledge wall, broken arch, broken walls (`RUIN_WALLS` 0-4, 8-12) | length, height, kind | near roads, off doorway approaches |
| rim | `RIM`, `CLIFF`, crags | from `rim` | always (generated, not placed) |

### 2.6 Zones, waves and seals in a big world

- A zone is a courtyard piece. The zone list, its seals and their Havok boxes come from WorldData, not module
  constants. A tile index says which zones touch which tiles; `ZoneSystem` only steps zones on the 3 x 3 tiles
  round the hero (others are idle by definition; a running wave is always next to him, and climbing out already
  resets it).
- Wave contents come from `hash(worldSeed, zoneId, attempt)` instead of the shared sim Rng, so a courtyard's waves do
  not depend on which courtyards were fought before (each one is testable alone). Tier: by road distance from
  spawn (a difficulty gradient) unless the recipe sets it.
- Round 11 rules stay as they are: the seal waits for a clear doorway, two-part waves, the enemy cap, climbing out
  resets, fences for thrown bodies.
- How many: at today's density (8 per ~25,400 m^2) a 100x world would hold ~800 courtyards. The spike placed 48 at
  170 m spacing (a fight every ~15-20 s of running at 11.25 m/s). The count is open decision D2.

### 2.7 Code changes

- New: `src/worlds/` (recipe types, validator, migrations, `gen/` stages, `evolve.ts`, `pieces/`, built-in
  recipes `recipes/*.json`, `worker.ts`), `src/sim/worldData.ts` (heightAt over any grid, the solids hash),
  `src/sim/havokTiles.ts`, `src/view/worldTerrain.ts`, `worldScatter.ts`, `src/view/pieces/`, `src/editor/`,
  `tools/world-map.mjs`, `tools/world-check.mjs` (the tools load the TypeScript generator through Vite's module
  loader, already a dependency).
- The refactor: `heightAt`, `ZONES`, `FIELD_SOLIDS`, `FIELD_SEALS`, `TOWER`, `RIM` and friends are module globals
  used by 6 source files (`world.ts`, `ground.ts`, `fieldColliders.ts`, `zones.ts`, `gait.ts`, `view/field.ts`)
  and 11 test files. They become fields of the WorldData the World is built with; `FieldGround` becomes
  `WorldGround(data)`; the arena keeps `FLAT_GROUND`. Done first with `field-classic` and no visible change (M2a).
- URL: `?scene=world&world=<id>` (+ `worldSeed=`, `worldDate=`, all validated in `params.ts`); `?scene=field` keeps
  working as an alias of `world=field-classic`.

## 3. The current field as a recipe

**Verdict: yes, keep it.** The field is already built the way the recipe works: a few authored shapes evaluated
into a 1 m grid, plus landmark and courtyard tables. As a recipe it is: `size` 256 (4 x 4 tiles), terrain style
`none`; stamps = the 10 hills, the valley polyline, the gorge, the gentle roll (a legacy "roll" stamp with today's
formula), the scree rise; the rim as a polygon of its 36 radii; pieces = the 8 courtyards, tower, Giant Sword, Moon
Gate, bridge, colonnade, rampart and the ruin walls at their exact positions; pads come from the pieces as they do
today; no rules, no roads (its dirt paths are a stamp list too); evolution off. 5.4 KB of JSON.

| | Keep as `field-classic` (recommended) | Replace with a generated world |
|---|---|---|
| Extra work | ~1 session inside M2a: legacy stamp types with today's formulas in today's order, raster evaluation, parity tests | ~0.5 session less |
| Proof | its 201 x 201 grid equals today's `HEIGHT_GRID` bit for bit; its solids equal `FIELD_SOLIDS`; all field tests (`field-map`, `field-zones`, `field-world`, `field-opus`, footsteps, camera, shadows, ledge hands) pass unchanged; `fd-*` captures identical | 11 test files and 36 `fd-*` screens stand on its coordinates and would be rewritten; the reviewed map (4 review rounds) is lost |
| Bonus | load gets faster: the raster version only touches each shape's box (today: 362 ms module load + the 2.6 s view heightfield, 61% of it `rimDistance`) | |

## 4. The editor

An in-game overlay over the running world (access is open decision D6; the plan assumes the dev server first:
`?editor=1`, a "World" tab in the pause menu, `__game.editor(true)`). Built on the design system (tokens and
components, `.claude/skills/design-system/SKILL.md`). No Ctrl / Alt chords (project rule): buttons plus single
keys inside the editor.

| Tool | What it does to the recipe |
|---|---|
| Map view / fly view | top-down orthographic camera with the same 2D layers as the map tool (slopes, roads, zones, problems), or a free camera |
| Select, move, rotate | changes a piece's x, z, yaw (snap 1 m / 15 deg); a rule-placed piece becomes `pinned` (authored) the first time it is touched |
| Add / remove | adds a piece from the palette; removing a rule-placed piece adds its id to `suppress` |
| Parameters | the piece type's own fields (courtyard size, openings and seal kinds, tier; tower height; ...) |
| Terrain stamps | hill, valley, flatten, raise / lower as stamp entries (shapes, not per-vertex sculpting: the recipe stays small) |
| Re-roll region | drag a circle or rectangle: a `regions` entry with a fresh sub-seed; terrain and rule placements inside it change, pinned pieces stay; the border blends |
| Rules | counts, spacing, densities, tier curve |
| Date | preview the world on any date (evolution, section 5) |
| Validate | live markers: overlaps, pad slope, unreachable courtyards, trap cells, roads over the grade limit, pieces outside the rim; errors block saving, warnings do not |
| Save / load | localStorage per world id (validated on load), Export / Import a `.world.json` file; built-in worlds change by exporting and committing the file into `src/worlds/recipes/` |
| Undo / redo | a stack of recipe snapshots (a recipe is <= 15 KB, so 200 steps <= 3 MB; exact by construction) |

How an edit lands: the tool emits one operation, the operation is applied to a copy of the recipe, the copy is
validated, the Worker regenerates the world (~0.5 s, debounced while dragging: the piece moves as a ghost and the
terrain and pads update on release), and only the tiles whose content hash changed are rebuilt in the sim, Havok
and the view (through the in-page scene switch of #4). Rule placement works per 256 m region with sites kept half a
spacing from region borders, so moving or re-rolling one area does not ripple across the world; roads are
re-routed globally (cheap, deterministic).

## 5. Evolution over time

Evolution is a pure function `evolve(recipe, worldDate) -> recipe` layered on top of the (edited) recipe before
generation. The date is read **once**, when the scene loads (UTC), or from `?worldDate=` / `__game.setWorldDate()`;
it goes into the snapshot, never into a sim step. Captures and tests set it, so they stay deterministic.

| Layer | Driven by | What changes | How often (proposal) |
|---|---|---|---|
| Weather | hour | the look's weather and its strength from the world's climate table | hourly |
| Season | month | palette shift (green -> autumn -> bare), grass density | monthly |
| Ruin decay | day + a per-piece phase from its id | walls lose height, an arch caves in, a wall breaches (a new doorway with its own seal), finally a courtyard retires to rubble | each ruin about every 2-4 weeks, staggered, so something somewhere changes most days |
| New courtyards | day | the rules also make a pool of dormant sites; one opens per week, the oldest retired one makes room | weekly |
| (optional) landmark events | day | e.g. the Moon Gate glows on full-moon dates | rare |

Safety rules: evolution never touches `ageless` pieces (editor flag) or roads and landmarks the paths depend on; a
mutation that would break the fairness check on that date is skipped (deterministically); nothing un-collapses
unless a recipe layer says ruins get rebuilt.

What players see (open decision D4): recommended, changes appear on scene load with a short "since your last visit"
card and map markers (the last visit date is a per-viewer convenience in localStorage); the world itself shows the
rubble, the breached walls and the new courtyard banners.

Tests: fixed dates give fixed golden hashes; a year at weekly steps (52 worlds x ~0.6 s, ~30 s) runs in
`world-check` with the full fairness check on every date; the same date twice is identical; decay never runs
backwards.

## 6. Network and size

| Item | Size |
|---|---|
| A world recipe | 1-15 KB (field-classic 5.4 KB, 1.6 KB gzipped) |
| The same world baked instead (1 m heights as 16-bit + a colour map) | ~8.4 MB raw heights + ~2-4 MB colours per world, ~3-6 MB compressed: ~1,000x the recipe |
| Generator code added to the bundle | estimate +60-100 KB minified (+20-30 KB gzipped) |
| Already downloaded today, unchanged | JS bundle 7.4 MB (1.7 MB gzipped), Havok wasm 2.1 MB, `public/models` 1.3 MB (14 glb), fonts via npm |
| Textures | none: stone and ground textures are drawn on canvases at load (`fieldArt.ts`) |

What still has to be downloaded: only code and models. Terrain, roads, scatter, ruins and landmarks are all
procedural meshes. A new style that wants hand-made models (a Twilight town's buildings, a castle kit; both parked
in `ideas.md`) would add model files through the existing model contract, ~50-200 KB each like today's glbs, shared
by every world of that style.

## 7. Verification tools (one command each)

| Command | What it does | Output |
|---|---|---|
| `npm run world-map -- --world highlands --seed 7 [--date 2026-12-01]` | generates in Node and draws the top-down map: hillshade, slope classes (<= 33 walk, 33-38 run, 38-46 Quick Run, steeper), rim, roads, pieces, courtyards (tier colour, doorways), spawn, unreachable and trap cells, unplaced rule sites, the tile grid (`--layers` picks) | `qa/worlds/<id>-<seed>[-date].png` + `.json` (timings per stage, counts, slope histogram, problems) |
| `npm run world-map -- --gallery --world highlands,canyon --seeds 1-12` | many maps side by side for the user to judge a style | `qa/worlds/gallery.html` |
| `npm run world-check -- --world all --seeds 1-20 [--dates 2026-10-01..2027-10-01 --step 7d]` | the fairness check (below) for every world, seed and date; exits 1 on a violation | JSON |
| `npm test` | golden-hash determinism, `field-classic` parity (grid and solids), floor vs Havok heightfield rays on a generated world (<= 2 cm at 2,000 points, like today's 400-point field test), tile order independence (load the tiles in two orders -> identical), validator fuzz, editor operations (random edits then undo all = the original bytes), evolution dates | Vitest |
| `npm run world-bench` | generation time per stage (Node) for each built-in world | `prof/world/last.json`, metrics for `perf/baseline.json` |
| `npm run perf -- --scenario world,worldrun,worldcrowd` | `world` idle; `worldrun` = a scripted Quick Run along a ~1.5 km route through every LOD switch; `worldcrowd` = 30 enemies (100 after #22) in a generated courtyard | CPU / GPU p50 / p95 / p99, hitches (frames > 25 ms), tiles loaded per s, draws, heap max |
| `npm run capture -- --screen wd-overview,wd-road,wd-court-fight` | `tools/screens/world.json` screens with `"scene": "world"`, a world id, seed and date | the usual `qa/captures` |

The fairness check (on the 1 m grid; a neighbour step is a climb when it rises):

- **Walk graph**: climbs up to 33 deg, any drop. Every courtyard doorway, landmark base, road and the spawn must be
  reachable from the spawn on it, so required content never needs a run-up.
- **Run graphs**: 38 deg (normal run, 11.25 m/s) and 46 deg (Quick Run, 18 m/s), never 55+; banks only climbable
  this way are reported as optional shortcuts, never as the only way in.
- **No traps**: every cell reachable on the walk graph can get back to the spawn on the 38 deg graph (marked in
  magenta on the map otherwise). The spike found 0 trap cells on its two seeds.
- **Placement**: spacing, rim margin (>= 60 m for courtyards), doorway approaches <= 15 deg for 8 m, roads within
  their grade limit, no piece overlaps, no piece outside the rim, every courtyard has a road to a doorway.
- **A real walker** (M3): a headless World with Havok walks the road graph between sampled courtyard pairs with
  the real controller and fails when stuck for 3 s (catches step and slope bugs the grid misses).

## 8. Milestones

A session = one builder session (about 4-6 h of agent work) including its review round.

| # | Milestone | Size | Depends on | Proven by |
|---|---|---|---|---|
| M1 | Recipe schema v1 + validator, the 2D generator (stages 1-8) for one style, `world-map` (+ gallery), `world-check`, determinism and validator tests | 2 | nothing | maps for 12 seeds the user judges (the decided "2D first" step: the style is approved here, before any 3D); `world-check` green for 20 seeds; generation <= 1 s in Node |
| M2a | WorldData refactor; the current field as recipe `field-classic`; heightfield colliders | 1.5 | M1; best after the playtest 2 field fixes (#5, #6 / #12, #17) are merged, since they touch the same files | bit-identical grid and solids; every existing test and `fd-*` capture unchanged; field load time before / after |
| M2b | 3D for one generated world, playable: Worker generation, Havok tile ring, LOD terrain rings, rim cliffs, roads, scatter (no pieces yet) | 2.5 | M2a; #4 scene switch (soft: `?scene=world` reloads until #4 lands) | floor vs Havok parity test; `worldrun` with 0 hitches over 25 ms and p95 within budget; heap flat over 3 laps; `wd-*` captures reviewed |
| M3 | Pieces + rules + zones / waves / seals per tile, bridges by the road stage, tree colliders (#17) in the big world, far landmark silhouettes | 3 | M2b; #22 crowd perf (headroom for fights in a big scene) | `world-check` with pieces for 20 seeds; the real walker; `worldcrowd` within budget; courtyard fight captures |
| M4 | The editor (tools in section 4), save / load / export / import, undo | 2.5 | M3 | editor operation tests; hostile import rejected; editor screens; an edit -> regenerate -> play round trip on the dev server |
| M5 | Evolution layers, `worldDate`, "since your last visit" card | 2 | M3 (M4 for the date preview) | a year of weekly dates passes `world-check`; date captures of a ruin's stages |
| M6 | More styles, scene connections, fast travel (as decided: D1, D8, D9) | 1-2 per style | the decisions | per style: a gallery the user approves, then M2b-M3 proofs |

Total for M1-M5: ~13.5 sessions. M1 can start now (pure TypeScript, touches no game file).

## 9. Risks

| Risk | Mitigation |
|---|---|
| Draw calls and per-mesh CPU in a scene you can see much more of | merged piece meshes, LOD rings, block-grouped scatter, silhouettes; measure `world` idle in M2b before adding pieces |
| Streaming hitches: new meshes, first use of a material compiling a shader mid-run | pooled tile meshes refilled in place; prewarm every piece material at load (like PERF-001); a per-frame streaming budget; `worldrun` counts hitches |
| A 100x world feels empty or samey | landmarks as navigation marks, fight density and what fills the gaps are user decisions (D2, D3); M1 galleries show it before any 3D |
| Determinism drift (engines, or a code change silently moving every world and the edits placed on it) | exact-operation math; golden hashes; `gen` version in recipes (D12) |
| The module-global refactor breaks the field | M2a does it alone, behind bit-identical parity and the unchanged test suite |
| Havok heightfield layout | the spike found the one exact layout (z-reversed rows); a parity test locks it; MESH tiles remain as a slow fallback |
| Looks tuned for a 90 m field (haze 0.0065-0.0095, far plane 700 m, shadow box depth 230 m) | per-world haze and silhouettes; re-check the shadow box against tall mountains; reverse depth only if needed |
| The editor grows into a product | dev-only first (D6), recipe snapshots for undo, no per-vertex sculpting |
| Evolution removes a place the player liked, or breaks a path | `ageless` flag, fairness check per date, skipped mutations, the change card |
| Memory on weak devices | 16 MB grid + ~4 MB colours + pooled tiles: well inside the +60 MB budget |

## 10. Decisions D1-D12 (answered by the user, 2026-12-26)

| # | Answer | What it changes in this plan |
|---|---|---|
| D1 | a) Highlands | - |
| D2 | a) ~40-60 courtyards per world | - |
| D3 | a + b + c: landmarks and ruins, road ambushes AND roaming packs | M3 grows: ambush sites come from the tile seed (3-5 enemies, no seals), packs walk the road graph. Both need rules for enemies far from the hero (sleep, despawn) and share the attack director. M1 already marks ambush sites and pack routes on the map |
| D4 | b) live, in front of the player | Section 5's "the date is read once, when the scene loads" no longer holds: a change that falls due during play has to reach the running sim as an explicit, recorded input (never a clock read inside a step), with a telegraph, and never on top of the hero, a running fight or his only way out. Changes that fell due while he was away still apply on load. Design it at the start of M5 |
| D5 | a) the look stays the player's choice | the weather layer may follow the hour, the look never does |
| D6 | c) a separate 2D map editor page, no in-game overlay | M4 is a page over the 2D map instead of section 4's overlay: the same operations, validation, undo and save. No fly view. Still open: whether players get the page or only the dev server serves it |
| D7 | a) repo + localStorage + export / import files | - |
| D8 | b + c: gates at the rim, then a hub world map. A world is unlocked by going through a gate to it first; after that the hub map offers fast travel to it | M6 is part of the plan, not optional. Needs saved unlock state (validated like the settings), a gate piece on the rim and the hub map screen. The pause menu's Scene row stays a sandbox tool |
| D9 | a) discovered landmarks become warp points on the map | saved per world, next to the unlock state |
| D10 | a) keep the field as `field-classic` | - |
| D11 | a) per visit only | - |
| D12 | a) updates may change unpinned generated content, pinned and authored pieces stay | - |

The options as they were offered, recommended first:

| # | Question | Options |
|---|---|---|
| D1 | First terrain style (judged as M1 map galleries) | a) **Highlands**: rolling hills, ridges, a river valley with gorges, closest to today's field; b) **Canyon mesas**: plateaus with steep walls, wall-kick and ledge climbing; c) Ruined castle grounds (walls, keeps, moats); d) Twilight town district (streets, rooftops; needs a building kit, parked in `ideas.md`) |
| D2 | How many fight courtyards in a world | a) **one every ~150-200 m of road (~40-60 per world)**; b) 15-20 big ones with longer waves; c) today's density (~800: too many to matter) |
| D3 | What fills the space between courtyards | a) **landmarks, ruins and scatter only (traversal, climbing, sightlines)**; b) plus small road ambushes (3-5 enemies, no seals, from the tile seed); c) roaming packs that wander the roads |
| D4 | How evolution shows itself | a) **on scene load, with a "since your last visit" card and map markers; weather follows the real hour**; b) live: a ruin collapses in front of you at the hour mark; c) only when the player advances time by hand (no real clock) |
| D5 | Does the real time of day pick the look | a) **no, the look stays the player's choice**; b) yes: plaza by day, golden at dusk, eclipse / neon at night |
| D6 | Who can use the editor | a) **dev server only first (`?editor=1`), players later**; b) players from the start (save slots, share codes, polish); c) a separate 2D map editor page, no in-game overlay |
| D7 | Where edited worlds live and how they are shared | a) **built-ins in the repo + localStorage + export / import files**; b) a) plus short share codes (seed + style; gzip + base64 for edited ones, ~2-5 KB); c) a server (none exists; deploy is undecided) |
| D8 | How scenes are chosen and connected | a) **pause menu Scene list (arena, field-classic, generated worlds, "new world from a seed"), in-page via #4**; b) gates at the world's rim that lead to the next world; c) a hub world map |
| D9 | Fast travel inside a 1.8 km world (160 s to cross at a run, 100 s at Quick Run) | a) **discovered landmarks become warp points on the map**; b) none: run and glide; c) a mount or sprint ability (a new feature) |
| D10 | The current field | a) **keep it as `field-classic` (section 3)**; b) replace it with a generated world |
| D11 | Do cleared courtyards stay cleared | a) **per visit only, like today (the sandbox resets on load)**; b) saved per world, and evolution reopens them over time |
| D12 | When a game update changes the generator | a) **updates may change unpinned generated content; pinned and authored pieces stay where they are and their pads re-flatten under them**; b) worlds pin a generator version and old versions are kept in the code forever |
