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
6. `npm run model-turntable -- --id <id> --look all` and go through its sheets in `qa/turntable/` with the "Turntable review checklist" below: the model from 16 directions around it, from above and from below, flat-lit with back faces in magenta (`<id>-neutral.png`) and as the game draws it in every look (`<id>-plaza.png` ...); the hero also as a head close-up (`hero-head-<look>.png`), the blade and the gauntlets per part. `qa/turntable/report.json` lists what it measured (back faces per view, open shells, parts the ink outline hides); `--strict` fails on any of them.

See "What the game does with the file" for how the file is used.

### Turntable review checklist

Every sheet labels each view `az / el`: az 0 = the model's front, 90 its right side, 180 its back, 270 its left; el +45 from above, -14 (the lowest the game camera goes) and -30 from below.

1. **The worst angle first**, not the front: find the view where the model looks least like the concept and judge that one.
2. **Hair and silhouette** (side, back and top views): bald patches where the skull shows through, hard straight hairlines, a dome or helmet instead of locks, spikes stuck on a ball, flat cards that vanish edge-on, strands floating off the head.
3. **Joints and layers:** gaps at the joints, parts poking through each other (sleeves through the coat, the scabbard through the back, the collar into the jaw).
4. **Magenta** on a neutral sheet = back faces in view: inside-out faces, holes, open cards or shells (`report.json` gives the pixels per view, and the open shells per draw).
5. **Ink:** on a look sheet the dark outline only traces silhouettes. Ink patches over a surface, missing eyes or eye whites, a missing coat lining, glow seams or soles mean a layering problem (`report.json` "hidden" per part).
6. **Top and bottom rows:** the crown and the shoulders from above; soles, under the chin, under the coat and the hem from below.
7. **Left / right** features against the contract's design lines and the concept (the hero's bracer and its glow seams on his RIGHT forearm, i.e. on the az 90 side of the sheet; the gunner's gun arm, the brute's shield arm). The fixtures carry left / right markers on purpose (see "Test fixtures"): a mirrored file shows them on the wrong side.
8. **Faceting:** visible flat facets or ridges where the surface should read smooth (too few triangles there, or split normals: they also tear the outline). The other route (round 10): generate the model in an image-to-3D tool and convert it, see "From an image-to-3D tool" below.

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
- **Materials by name** with the game's own shading: toon light, rim fresnel, ink outline, hurt / surge flash, shadows. The finish (from the file's metallic / roughness) sets the specular. The ink outline is an inverted hull (`src/view/inkOutline.ts`): each outlined draw inflated by the look's outline width (14 mm) along its normals, drawn with its back faces only, so it shows past silhouettes and never covers the model's own layers (hair on the skull, eyes on the face, the coat lining, glow seams, soles). It needs rule 9's closed shells with outward normals: an open single-sided shell shows ink through its opening. The hero keeps his file colours in every arena look; his face decals (`heroEyeWhite`, `heroIris`, `heroInk`) get no ink outline. Enemy `body` / `dark` / `horn` are repainted to each arena look's enemy palette; other enemy materials (the wisp's `mask`) keep their colour. The dummy's `sash` takes the arena accent.
- **Glow.** `glow` materials (and `heroGlow`, `halo`, `target`) become emissive parts whose colour and intensity the game drives: the hero's bracer seams burn with the blade's edge (charge, swings, surge), the sword and scythe edges are the driven edge material (the thrown copies' too), the gauntlets' knuckle bar and each gun's strip are their accent materials, the whip's collar ring follows the lash; enemy eyes / visor / rail are each rig's telegraph glow, the wisp's halo its halo material, the brute's shield glow its emblem (flares on tells and blocks).
- **Weapons.** Each weapon file replaces its gear meshes and keeps the game's nodes: blade (the sword in the hand, the thrown copy, the scabbard on the back), gauntlets (R / L), whip (the handle; the lash stays the game's tube), scythe (in the hand and the thrown copy), pistol (the right hand's gun, mirrored for the left), shotgun, rocket, spread. Anchor nodes (`bladeBase` / `bladeTip`, `gripL`, `muzzle`, `support`, `breech`, `trailBase` / `trailTip`, `lashStart`, the gunner's `gunMuzzle`) take the file's positions (within 1 cm of the code's by the contract).
- **Enemies** are drawn as instances per kind: all skin parts under one joint are merged into one vertex-coloured mesh, instanced across every enemy of the kind (one draw per part per kind), so enemy triangle budgets are per model and scale with crowd size. Glow parts stay per rig (telegraphs).
- **Lighting (round 10 decision: per-look character light, `src/view/charLight.ts`).** Characters (hero, weapons, enemies, dummies) are lit only by their own lights per arena look (an ambient hemi, a sun along the world sun's direction, a key that follows the camera), never by the world's hemi / sun or the arena's lamps, which had blown the hero out to white from the front (the plaza lamp alone added ~10x light) and left enemies near black. Their lit colour is scaled per group (hero / enemy / prop exposure), pulled back in saturation against the looks' ACES + contrast, dark tones lifted a little, and held under the look's bloom threshold, so the file colours read as designed in every look, front and back, with no bloom halo; bright colours (silver hair, pale skin, steel) top out just under the threshold (light silver, not white). Numbers: `Look.character` in `src/view/looks.ts`; measured per material with `npm run charlight-check` against the colours in `contract.json`; screens `cl-*` in `tools/screens/charlight.json`.

### Test fixtures

`npm run model-fixtures` writes `design/models/fixtures/<id>.glb`: a crude but complete model per contract entry (rounded boxes per part in every listed material, with left / right markers: the hero's emblem on his LEFT chest, bracer and glow seams on his RIGHT forearm, the red-tipped lock on his RIGHT; the scythe blade toward his right; the pistol's sight nub on its right), each passing `model-check`. `?models=fixtures` (dev server only: `npm run dev`, then `http://localhost:5190/?models=fixtures`) loads them instead of `public/models/`; the `md-*` capture screens (`tools/screens/models.json`, e.g. `npm run capture -- --screen md-hero-front,md-crowd`) and `tests/models-load.test.ts` use them.

## If ChatGPT's result is not good enough

- Iterate in the same chat: point at the preview ("the hair reads as a helmet, make separate spiky locks"), ask for another render round.
- The same prompt and reference work for a human modeller. In Blender: import the reference `.glb`, keep its empties (not bones), model each part as a child of the right empty with its transforms applied (Ctrl+A, All Transforms), then export glTF Binary with +Y Up, Apply Modifiers, Normals on, no vertex colours, no animation, no skinning, no compression. Name the materials exactly as listed.

## From an image-to-3D tool

Round 10 decision: each model is generated in an image-to-3D tool (Meshy, Tripo, Rodin, Hunyuan3D or similar; your own account) from its approved concept, and `npm run model-convert` turns the tool's one-piece mesh into a contract file. Needs Blender 4.2 or newer (tested with 5.2; found on PATH, in the default install folder, or set `BLENDER` to `blender.exe`).

### 1. Generate

- **Image:** the approved concept, `production/concepts/<id>.png` (on disk, not in git). The character sheets show several views: crop the **front view** (one figure, head to feet, nothing else in the frame; for the hero the second figure). If the tool takes several views (multi-image / multiview modes), give it the front, side and back crops too.
- **Settings:** GLB output (OBJ with its texture, or FBX, also work); **one object** (no part split); **textures on** (the base colour is all the converter reads; it keeps no texture: every triangle gets one contract material); the highest mesh detail on offer (the converter reduces it to the budget); symmetry on if offered. Characters with arms: a **T-pose or A-pose** option if the tool has one, else the concept's arms-down pose. No rig needed (a rigged file also works: its rest shape is used). Weapons: the weapon alone; the blade's sword and scabbard as two separate generations, the gauntlets one at a time.

### 2. Convert and look

```
npm run model-convert -- --id hero --in C:\Downloads\hero.glb --preview
```

About a minute. It prints PASS / FAIL (the same check as `npm run model-check` and the game), the triangles, how it found the front and the scale, how far each limb was straightened, the share of every material and any warnings. Only a PASS file is written to `public/models/<id>.glb` (replacing the current one; the v1 files stay in `production/glb/`); a FAIL leaves the candidate in the work folder it names. `--preview` renders `public/models/<id>.preview-front.png`, `-side`, `-threequarter` and `-parts` (one colour per joint node: where the cuts went). The previews are not in git; delete them before a build if you do not want them in `dist/`. Then `npm run dev`: the game uses the file. To see it in the game without playing: `npm run capture -- --screen md-live-hero,md-live-imp,md-live-scythe` (screens with `"models": "on"`: whatever is in `public/models/`; `report.json` lists each model as loaded or refused).

### What it does

1. **Import** in Blender (`.glb .gltf .obj .fbx .ply .stl`; every mesh joined, armatures applied, vertices welded). Each triangle's colour: the base-colour texture at four points (else vertex colours, else the material colour), matched to the nearest contract colour in OKLab (a perceptual colour space).
2. **Orient, scale, ground.** +Y is up (the glTF convention, or `--up`). The yaw comes from the line through the two feet (standing figures: a gun arm or a shield cannot mislead it) refined by the mirror-symmetry plane; front vs back from where the contract's front colour sits (the eyes; the dummy's target), else from the toes. Soles on the contract's sole height, scale from the eye height (else the top), clamped to the size box, feet centred. Weapons instead are registered onto the approved v1 file (24 axis orientations tried, then ICP with scale), which brings the grip origin and the axes.
3. **Straighten the limbs.** Each limb link (upper arm, forearm + hand, thigh, shin + foot, the imp's one-piece arms and legs) is measured against a rest-pose template (how completely the surface surrounds it, and how centred) over outward and forward raises, then refined on its own faces; it is rotated rigidly about the contract's shoulder / elbow / hip / knee back into the rest pose (T, A, raised, bent elbows).
4. **Cut into the contract's rigid parts.** Every triangle is scored against per-joint regions written from the contract text (`tools/model-convert/rules.mjs`: capsules, ellipsoids, boxes, the halo ring), with colour rules (the tails are coat cloth, eyes and the halo by colour, colours that repeat told apart by part); a smoothing pass puts the borders on colour seams and creases; small separate pieces stay whole; planar cuts at the joints (neck, waist, sleeve edges, cuffs, knees, the brief line at the hip). Every opening is closed with a dome that bulges into the neighbouring part, so a turned joint shows no gap (vinyl-toy joints; the imp's legs get flat caps: the game squashes them).
5. **Budget, materials, file.** Quadric decimation to about 90% of the maximum (never under the minimum; a lighter source is split up to it, with a warning), collapsing colour borders last so thin bands and straps keep their edges; then the texture is read again under every final triangle, which takes the nearest material allowed on its part (eye colours only on the head, the glow seams only on the right forearm...) and the `--colors` rules; a model poking out of the size box by at most 1% is scaled into it; smooth welded normals; the contract's nodes with translations only; the contract check.

### Typical fixes

- **Faces backwards or sideways** in the front preview: `--facing -z` (the axis the model's face looks along in the file: `+z -z +x -x`). **Lying down:** `--up +z` (the file's up axis).
- **Arms not straightened, or bent the wrong way:** `--pose t`, `a` or `i` narrows the search.
- **A colour on the wrong material** (the printed shares or the preview show it): a `--colors` map, for example `--colors hero-colors.json`:

```json
{
  "palette": { "heroCoat": ["#28386e"], "heroGlow": "#ff5fb0" },
  "remap": [
    { "to": "heroEyeWhite", "from": "heroHair", "box": { "min": [-0.1, 1.77, 0.08], "max": [0.1, 1.84, 0.2] } },
    { "to": "heroGlow", "near": "#e040a0", "within": 0.1, "nodes": ["elR"] }
  ],
  "allow": { "heroTrim": ["torso", "hips", "knR", "knL"] }
}
```

  `palette`: extra colours that mean a material (the tool's own shade of it). `remap`: applied in order after the cut; faces matching every condition given (`from` material, `nodes`, source colour `near` within an OKLab distance, a `box` in contract space, rest pose) take `to`. `allow`: the only nodes a material may appear on (replaces the rule's list). Unknown keys, materials or nodes are refused with the reason.
- **Blade and gauntlets** have two root parts: convert each from its own file with `--node sword` / `--node scabbard` (`gauntletR` / `gauntletL`); the other part is kept from the current file.

### Limits (not handled yet)

- **Proportions are not retargeted:** the model is scaled as a whole. A limb much longer or shorter than the contract's stays so; its joints still sit where the contract says (the check passes) but a fist may not be centred on the wrist node. Pick tool results close to the concept.
- **Only rigid limb rotations:** open hands stay open (no fists), no wrist twist (palms stay as generated), fingers, hair and cloth are not re-posed; a coat flap fused to a raised arm moves with the arm. Straightening is accurate to about 2 degrees (limb shapes are not perfectly straight).
- **Pose search** covers the hero's arms and legs, the gunner's arms and the imp's arms and legs; the gunner's legs (hidden in its coat skirt), the brute (arms, shield) and the wisp must come in their rest pose. Up must be the file's +Y or given with `--up`.
- **The brute's shield** is held in the left hand and overlaps it in space: the cut between the shield's grip and the hand (and the leg behind the shield) is the weakest of all models (87% of its triangles on their part in the selftest, every other model 95% or more). Check its parts preview.
- **Colours:** a texture with strong baked light and shadow may need `palette` entries; features the tool painted in a colour of another material (dark eyes = the suit's colour) need `remap`.
- **Weapons** register onto their v1 file (`production/glb/`): a design far from it registers badly (a warning); give `--up` / `--facing`.
- The caps sit inside the neighbouring part; extreme joint angles can still show a seam.

### Selftest

`npm run model-convert -- --selftest` (about 5 min) checks the whole path without a real tool file. From the v1 hero, imp and scythe it makes image-to-3D-like inputs (`tools/model-convert/selftest/make_input.py`): all parts joined into one mesh and split 16-64x (too many triangles), the arms posed into a T- and an A-pose (the A-pose hero also with spread legs), colours baked per texel into one texture (the second imp: vertex colours, OBJ), rotated, scaled and moved. It converts them with the real command and scores them (`selftest/evaluate.py`): contract check PASS, triangles within the budget, at least 95% of the triangles on their original joint and on their original material (each output triangle followed back to the input surface it came from, whose v1 part and material are known), arms back within 5 degrees of the rest pose. `--selftest all` adds the other 11 models (rest pose or an A-posed gunner, one part of the blade and the gauntlets) and a "fused" hero (voxel-remeshed into one connected surface: the hard case). Files in `qa/model-convert/<case>/` (input, output, report, score; previews with `--preview`). The pure-JS parts (command line, colours, rules and plan) are covered by `tests/model-convert.test.ts`.

Last run (2026-09-27, Blender 5.2, `--selftest all`, about 9 min of conversions). joints / colours: the share of output triangles (caps left out) on their original part / material; arms: the worse arm's angle from its v1 rest direction after straightening. Only the brute misses a bar (see Limits).

| case | input | check | triangles | joints | colours | arms |
|---|---|---|---|---|---|---|
| hero-t | arms 90 deg, texture 2048, GLB, turned [0,127,0], x0.53 | PASS | 71,988 | 96.5% | 96.6% | 1.3 deg |
| hero-a | arms 45 deg, legs 8 deg, texture 2048, GLB, turned [0,-90,0], x1.7 | PASS | 71,998 | 97.3% | 96.9% | 1.3 deg |
| imp-t | arms 90 deg, texture 1024, GLB, turned [0,180,0], x2.4 | PASS | 8,094 | 99.5% | 98.8% | 1.9 deg |
| imp-a | arms 45 deg, vertex colours, OBJ, turned [0,63,0], x0.8 | PASS | 8,096 | 99.4% | 98.5% | 1.4 deg |
| scythe | rest, texture 1024, GLB, turned [35,60,110], x0.4 | PASS | 9,000 | 100.0% | 96.1% | - |
| hero-t-fused | arms 90 deg, texture 2048, GLB, voxel-fused, turned [0,127,0], x0.53 | PASS | 71,986 | 95.7% | 96.3% | 3.1 deg |
| gunner-a | arms 35 deg, texture 1024, GLB, turned [0,30,0], x1.1 | PASS | 12,596 | 96.6% | 98.5% | 0.9 deg |
| brute-i | rest, texture 2048, GLB, turned [0,-120,0], x0.7 | PASS | 21,592 | 86.8% | 98.5% | - |
| wisp-i | rest, texture 1024, GLB, turned [0,45,0], x1.3 | PASS | 8,994 | 97.1% | 97.4% | - |
| dummy-i | rest, texture 1024, GLB, turned [0,90,0], x0.5 | PASS | 9,000 | 100.0% | 98.1% | - |
| blade-sword | rest, texture 1024, GLB, sword only, turned [0,0,90], x1.2 | PASS | 9,000 | 100.0% | 98.0% | - |
| gauntlets-r | rest, texture 1024, GLB, gauntletR only, turned [30,0,0], x2 | PASS | 8,100 | 100.0% | 99.2% | - |
| whip | rest, texture 1024, GLB, turned [80,10,0], x3 | PASS | 4,500 | 100.0% | 98.2% | - |
| pistol | rest, texture 1024, GLB, turned [0,90,90], x2 | PASS | 4,500 | 100.0% | 98.8% | - |
| shotgun | rest, texture 1024, GLB, turned [90,0,30], x0.9 | PASS | 7,200 | 100.0% | 98.7% | - |
| rocket | rest, texture 1024, GLB, turned [0,0,90], x1.5 | PASS | 7,200 | 100.0% | 98.2% | - |
| spread | rest, texture 1024, GLB, turned [45,45,0], x0.6 | PASS | 5,400 | 100.0% | 99.5% | - |

## Changing the contract

The numbers mirror the procedural rigs (`src/view/rig/heroRig.ts`, `heroGear.ts`, `scytheMesh.ts`, `whipRig.ts`, `enemy/*.ts`, `dummyRig.ts`, leg IK in `moveAnims.ts`). To change a proportion, change the rig and `contract.json` together, then `npm run model-prompts` (regenerates `prompts/` and `reference/`), `npm run model-fixtures` and `npm test` (`tests/model-contract.test.ts` checks the checker; `tests/models-contract-sync.test.ts` builds the real primitive rigs and fails when a contract translation, x mirrored, differs from the rig node's rest position).
