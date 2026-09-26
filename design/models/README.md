# 3D models: the drop-in contract

External models (made with ChatGPT, or by a human in Blender) replace the game's primitive rigs. A model that passes `npm run model-check` fits the game with no conversion. Every rule below comes from how the game animates and draws its characters; the numbers live in [`contract.json`](contract.json), the single source of truth.

## Created model set (2026-09-26)

The original 14-model set, approved concept sheets, editable Blender files, actual mesh renders and validation reports are in [`production/`](production/README.md). These assets were built from scratch without using the reference GLB files. Start with the [rendered model overview](production/renders/all-models.png), [GLB files](production/glb/) or [approved concepts](production/concepts/).

## Workflow

1. Pick the model's prompt in [`prompts/`](prompts) (one per model, self-contained).
2. In ChatGPT (a model with Python and file output), **attach the matching `reference/<id>.reference.glb`** and paste the prompt from the line down.
3. Iterate in the chat on the look (it shows preview renders), until its self-check prints `ALL PASS`.
4. Save the file as `public/models/<id>.glb` (exact name, see the table).
5. `npm run model-check` (must say PASS), then `npm run dev` (or reload the page): the game uses the file automatically, no conversion step. A file that fails the check is refused with one console warning and the built-in primitive model stays; `__game.models()` in the console lists what loaded.

See "What the game does with the file" for how the file is used.

| id | file | what | triangles (min - max) | materials |
|---|---|---|---|---|
| hero | `hero.glb` | player character | 32,000 - 80,000 | 15 named |
| imp | `imp.glb` | small swarm demon (36 on screen) | 3,600 - 9,000 | body, dark, horn, glow |
| wisp | `wisp.glb` | floating caster | 4,000 - 10,000 | body, dark, horn, mask, halo, glow |
| brute | `brute.glb` | shield brute (shield is its own node) | 9,600 - 24,000 | body, dark, horn, glow |
| gunner | `gunner.glb` | ranged soldier, gun-arm | 5,600 - 14,000 | body, dark, horn, glow |
| dummy | `dummy.glb` | training dummy | 4,000 - 10,000 | wood, straw, sash, target |
| blade | `blade.glb` | Dusk Fang greatsword + scabbard | 4,000 - 10,000 | metal, darkMetal, leather, trim, glow |
| gauntlets | `gauntlets.glb` | pair | 3,600 - 9,000 | darkMetal, leather, trim, glow |
| whip | `whip.glb` | handle only (the lash is drawn by the game) | 2,000 - 5,000 | leather, darkMetal, trim, glow |
| scythe | `scythe.glb` | two-handed scythe | 4,000 - 10,000 | metal, darkMetal, wood, trim, glow |
| pistol | `pistol.glb` | one pistol, used in both hands | 2,000 - 5,000 | darkMetal, metal, leather, glow |
| shotgun | `shotgun.glb` | pump shotgun | 3,200 - 8,000 | darkMetal, wood, trim, glow |
| rocket | `rocket.glb` | shoulder launcher | 3,200 - 8,000 | darkMetal, metal, accent, trim, glow |
| spread | `spread.glb` | three-barrel spread gun | 2,400 - 6,000 | darkMetal, metal, leather, glow |

**Triangle budgets (round 10, user: higher-polygon models):** measured with `npm run model-densify` + `npm run perf -- --scenario crowd30,crowd60`: the v1 models at 4x their triangles cost nothing measurable, at 16x (about 3 M triangles with 60 enemies) within noise on the dev GPU. The maxima sit at the 4x level to leave headroom for weaker GPUs; the minimum (40% of the maximum) is a quality floor: the prompts' self-check fails under it, `npm run model-check` only warns, the game loads the file either way.

Environment art (arena, field ruins, trees) stays procedural for now.

## Art direction (agreed, round 9)

"Devil May Cry meets designer vinyl toy, with an anime feel like the Fullmetal Alchemist 3D look", for players aged 16-17. Chunky vinyl-toy volumes with soft rounded edges and glossy surfaces, anime proportions and faces, DMC attitude, clean readable silhouettes. Flat colour per material; the game adds toon shading, a warm rim light and ink outlines. Characters are rigid parts that meet at hidden joints, like a premium action figure. The hero's palette and costume come from the hero concept (`design/concepts/hero.html`); change them in `contract.json` if the design changes.

## The rules

1. **File:** glTF 2.0 binary (`.glb`), one file, one scene, everything embedded. No extensions (no Draco, meshopt or KTX2 compression), no textures, no vertex colours, no animations, no skins/bones, no morph targets, no cameras, no lights.
2. **Space:** metres, +Y up, the model faces +Z (the glTF convention). glTF is right-handed, so a character's **right side is at -X** in the file (right shoulder `shR` at x = -0.29). The loader mirrors X on import, which puts the right side at the game's +X.
3. **Skeleton = named nodes.** Exactly the nodes in the model's table (name, parent, translation within 1 cm). **Every node has a translation only**: no rotation, no scale, no matrix. The game rotates the joint nodes itself, so a joint's rest orientation must be identity.
4. **Rest pose:** the pose where every joint rotation is identity. For the hero that is an "I-pose": standing straight, arms hanging straight down, backs of the fists facing +Z, legs straight, looking +Z. Limb directions: arm and leg segments hang along -Y from their joint; the knee bends toward +Z; the grip channel of each fist runs along Y through the wrist node.
5. **Rigid parts:** a mesh sits on its joint node or a translation-only child named `<joint>_<part>`; it never spans two joints. There is no ankle: the hero's boot is rigid with the shin. Hide joints with sleeves, cuffs, collars, belts, boot tops.
6. **Anchors:** some nodes are empty markers the game reads (weapon trail ends `bladeBase`/`bladeTip`, `muzzle`, `support`, `gripL`, `gunMuzzle`...). They must exist, stay empty and sit exactly at their positions.
7. **Weapons:** origin = the centre of the hero's fist where it grips; the weapon hangs along -Y (continuing the forearm), top/sight toward +Z, the hero's right/outer side toward -X.
8. **Materials by name:** glTF metallic-roughness materials with exactly the listed names; `baseColorFactor` = the listed colour (linear), metallic/roughness from the finish (matte 0/0.85, satin 0/0.55, gloss 0/0.22, metal 1/0.35, glow 0/0.5 + emissive).
9. **Geometry:** closed shells, outward normals, smooth welded normals (the outline is pushed along normals; split normals tear it), rounded edges, nothing thinner than 1 cm except face details, no coplanar overlaps. POSITION with min/max, NORMAL and indices on every primitive; triangles only.
10. **Budget and size:** under the model's triangle and material limits, inside its size box (checked).

## What the game does with the file

Built in `src/view/models/` (loader, checker, re-basing, mesh helpers) and the rigs in `src/view/rig/`.

- **Loading.** At startup, before any rig is built, the game reads `/models/index.json` (the `.glb` files present in `public/models/`: served per request by the dev server and written into every build by `tools/lib/modelServe.mjs`, so an absent file is never requested) and fetches every contract file that is there. Each file is checked with exactly the rules of `npm run model-check` (`src/view/models/modelCheck.mjs`, shared with the tool). A file that fails, or cannot be read, logs ONE console warning (`[models] hero.glb does not fit the model contract, using the built-in hero: ...`) and that rig keeps its built-in primitive model; nothing crashes. `__game.models()` lists every model as loaded / failed (with the reason) / absent. `?models=off` forces the primitives.
- **Space.** The file's X mirror (right-handed glTF into the left-handed scene) is baked into the vertices once: each part is moved into the frame of its joint (the nearest contract node above it), x is negated on positions and normals (glTF's counter-clockwise front faces come out as Babylon's clockwise ones), and the parts are merged per joint and material. The game then builds its meshes under its OWN joint nodes, the same ones the primitive rig uses, so the procedural pose tracks, arm and leg IK, weapon trails, the dodge afterimage and the swinging coat tails drive them unchanged (no animation data needed). The model data lives outside the scene: every arena look rebuilds its rigs from it.
- **Materials by name** with the game's own shading: toon light, rim fresnel, ink outline, hurt / surge flash, shadows. The finish (from the file's metallic / roughness) sets the specular. The hero keeps his file colours in every arena look; his face decals (`heroEyeWhite`, `heroIris`, `heroInk`) get no ink outline. Enemy `body` / `dark` / `horn` are repainted to each arena look's enemy palette; other enemy materials (the wisp's `mask`) keep their colour. The dummy's `sash` takes the arena accent.
- **Glow.** `glow` materials (and `heroGlow`, `halo`, `target`) become emissive parts whose colour and intensity the game drives: the hero's bracer seams burn with the blade's edge (charge, swings, surge), the sword and scythe edges are the driven edge material (the thrown copies' too), the gauntlets' knuckle bar and each gun's strip are their accent materials, the whip's collar ring follows the lash; enemy eyes / visor / rail are each rig's telegraph glow, the wisp's halo its halo material, the brute's shield glow its emblem (flares on tells and blocks).
- **Weapons.** Each weapon file replaces its gear meshes and keeps the game's nodes: blade (the sword in the hand, the thrown copy, the scabbard on the back), gauntlets (R / L), whip (the handle; the lash stays the game's tube), scythe (in the hand and the thrown copy), pistol (the right hand's gun, mirrored for the left), shotgun, rocket, spread. Anchor nodes (`bladeBase` / `bladeTip`, `gripL`, `muzzle`, `support`, `breech`, `trailBase` / `trailTip`, `lashStart`, the gunner's `gunMuzzle`) take the file's positions (within 1 cm of the code's by the contract).
- **Enemies** are drawn as instances per kind: all skin parts under one joint are merged into one vertex-coloured mesh, instanced across every enemy of the kind (one draw per part per kind), so enemy triangle budgets are per model and scale with crowd size. Glow parts stay per rig (telegraphs).
- **Lighting (round 10 decision: per-look character light, `src/view/charLight.ts`).** Characters (hero, weapons, enemies, dummies) are lit only by their own lights per arena look (an ambient hemi, a sun along the world sun's direction, a key that follows the camera), never by the world's hemi / sun or the arena's lamps, which had blown the hero out to white from the front (the plaza lamp alone added ~10x light) and left enemies near black. Their lit colour is scaled per group (hero / enemy / prop exposure), pulled back in saturation against the looks' ACES + contrast, dark tones lifted a little, and held under the look's bloom threshold, so the file colours read as designed in every look, front and back, with no bloom halo; bright colours (silver hair, pale skin, steel) top out just under the threshold (light silver, not white). Numbers: `Look.character` in `src/view/looks.ts`; measured per material with `npm run charlight-check` against the colours in `contract.json`; screens `cl-*` in `tools/screens/charlight.json`.

### Test fixtures

`npm run model-fixtures` writes `design/models/fixtures/<id>.glb`: a crude but complete model per contract entry (rounded boxes per part in every listed material, with left / right markers: the hero's emblem on his LEFT chest, bracer and glow seams on his RIGHT forearm, the red-tipped lock on his RIGHT; the scythe blade toward his right; the pistol's sight nub on its right), each passing `model-check`. `?models=fixtures` (dev server only: `npm run dev`, then `http://localhost:5190/?models=fixtures`) loads them instead of `public/models/`; the `md-*` capture screens (`tools/screens/models.json`, e.g. `npm run capture -- --screen md-hero-front,md-crowd`) and `tests/models-load.test.ts` use them.

## If ChatGPT's result is not good enough

- Iterate in the same chat: point at the preview ("the hair reads as a helmet, make separate spiky locks"), ask for another render round.
- The same prompt and reference work for a human modeller. In Blender: import the reference `.glb`, keep its empties (not bones), model each part as a child of the right empty with its transforms applied (Ctrl+A, All Transforms), then export glTF Binary with +Y Up, Apply Modifiers, Normals on, no vertex colours, no animation, no skinning, no compression. Name the materials exactly as listed.

## Changing the contract

The numbers mirror the procedural rigs (`src/view/rig/heroRig.ts`, `heroGear.ts`, `scytheMesh.ts`, `whipRig.ts`, `enemy/*.ts`, `dummyRig.ts`, leg IK in `moveAnims.ts`). To change a proportion, change the rig and `contract.json` together, then `npm run model-prompts` (regenerates `prompts/` and `reference/`), `npm run model-fixtures` and `npm test` (`tests/model-contract.test.ts` checks the checker; `tests/models-contract-sync.test.ts` builds the real primitive rigs and fails when a contract translation, x mirrored, differs from the rig node's rest position).
