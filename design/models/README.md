# 3D models: the drop-in contract

External models (made with ChatGPT, or by a human in Blender) replace the game's primitive rigs. A model that passes `npm run model-check` fits the game with no conversion. Every rule below comes from how the game animates and draws its characters; the numbers live in [`contract.json`](contract.json), the single source of truth.

## Created model set (2026-09-26)

The original 14-model set, approved concept sheets, editable Blender files, actual mesh renders and validation reports are in [`production/`](production/README.md). These assets were built from scratch without using the reference GLB files. Start with the [rendered model overview](production/renders/all-models.png), [GLB files](production/glb/) or [approved concepts](production/concepts/).

## Workflow

1. Pick the model's prompt in [`prompts/`](prompts) (one per model, self-contained).
2. In ChatGPT (a model with Python and file output), **attach the matching `reference/<id>.reference.glb`** and paste the prompt from the line down.
3. Iterate in the chat on the look (it shows preview renders), until its self-check prints `ALL PASS`.
4. Save the file as `public/models/<id>.glb` (exact name, see the table).
5. `npm run model-check` (must say PASS), then `npm run dev`.

Game-side loading of `public/models/*.glb` (with the built-in primitive model as fallback) is built separately; see "What the game does with the file".

| id | file | what | triangle budget | materials |
|---|---|---|---|---|
| hero | `hero.glb` | player character | 24,000 | 15 named |
| imp | `imp.glb` | small swarm demon (36 on screen) | 2,500 | body, dark, horn, glow |
| wisp | `wisp.glb` | floating caster | 2,500 | body, dark, horn, mask, halo, glow |
| brute | `brute.glb` | shield brute (shield is its own node) | 7,000 | body, dark, horn, glow |
| gunner | `gunner.glb` | ranged soldier, gun-arm | 5,000 | body, dark, horn, glow |
| dummy | `dummy.glb` | training dummy | 2,500 | wood, straw, sash, target |
| blade | `blade.glb` | Dusk Fang greatsword + scabbard | 3,500 | metal, darkMetal, leather, trim, glow |
| gauntlets | `gauntlets.glb` | pair | 3,000 | darkMetal, leather, trim, glow |
| whip | `whip.glb` | handle only (the lash is drawn by the game) | 1,200 | leather, darkMetal, trim, glow |
| scythe | `scythe.glb` | two-handed scythe | 3,500 | metal, darkMetal, wood, trim, glow |
| pistol | `pistol.glb` | one pistol, used in both hands | 1,500 | darkMetal, metal, leather, glow |
| shotgun | `shotgun.glb` | pump shotgun | 2,500 | darkMetal, wood, trim, glow |
| rocket | `rocket.glb` | shoulder launcher | 2,500 | darkMetal, metal, accent, trim, glow |
| spread | `spread.glb` | three-barrel spread gun | 2,000 | darkMetal, metal, leather, glow |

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

- Mirrors X (right-handed glTF into the left-handed scene) and parents the joint nodes into its rig, then drives them with the existing procedural pose tracks (no animation data needed).
- Replaces each material by name with its own shading: toon light, rim fresnel, ink outline, hurt/surge flash, shadows.
- The hero keeps his own colours in every arena look. Enemy `body` / `dark` / `horn` are repainted to each arena look's enemy palette; other enemy materials (the wisp's `mask`) keep their colour.
- `glow` materials (and `heroGlow`, `halo`, `target`) become emissive parts whose colour and intensity the game drives (tells, charge, surge, hits).
- Enemies are drawn as instances per kind: all parts under one joint are merged into one mesh, so enemy triangle budgets are per model and scale with crowd size.

## If ChatGPT's result is not good enough

- Iterate in the same chat: point at the preview ("the hair reads as a helmet, make separate spiky locks"), ask for another render round.
- The same prompt and reference work for a human modeller. In Blender: import the reference `.glb`, keep its empties (not bones), model each part as a child of the right empty with its transforms applied (Ctrl+A, All Transforms), then export glTF Binary with +Y Up, Apply Modifiers, Normals on, no vertex colours, no animation, no skinning, no compression. Name the materials exactly as listed.

## Changing the contract

The numbers mirror the procedural rigs (`src/view/rig/heroRig.ts`, `heroGear.ts`, `scytheMesh.ts`, `whipRig.ts`, `enemy/*.ts`, `dummyRig.ts`, leg IK in `moveAnims.ts`). To change a proportion, change the rig and `contract.json` together, then `npm run model-prompts` (regenerates `prompts/` and `reference/`) and `npm test` (`tests/model-contract.test.ts` checks the checker).
