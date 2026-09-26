# ChatGPT prompt: Hero (player character) -> `hero.glb`

How to use: open ChatGPT with a model that can use Python and give you files, **attach `design/models/reference/hero.reference.glb`**, paste everything below the line, and download the `.glb` it returns. Save it as `public/models/hero.glb`, then run `npm run model-check` in the game folder. Generated from `design/models/contract.json` by `node design/models/build-prompts.mjs`; edit the contract, not this file.

---

You are a senior 3D character artist and a technical artist. Build a game-ready 3D model for my web action game and give me the result as **one downloadable glTF 2.0 binary file named `hero.glb`**. The game loads the file as-is, with no conversion, so the technical rules below are hard requirements. The art is where I want you to be ambitious: make it look like a finished, appealing game asset, not a blockout.

## The game and the art direction
- Game: a 3D hack-and-slash that runs in the browser (Babylon.js), inspired by Devil May Cry and Kingdom Hearts, aimed at players aged 16-17.
- Art direction (agreed): **"Devil May Cry meets designer vinyl toy, with an anime feel like the Fullmetal Alchemist 3D look."** Stylised, appealing and confident: chunky vinyl-toy volumes with soft rounded edges and glossy surfaces, anime proportions and faces, DMC attitude. Clean readable silhouettes; no noisy micro-detail.
- Colour comes from flat per-material colours (no painted textures). The game adds its own toon shading, a warm dusk rim light and dark ink outlines, so shape and silhouette carry the look.
- Everything is built from RIGID parts that meet at joints like a premium action figure (the joints are hidden by sleeves, cuffs, collars, belts, boot tops or armour). There is no skinning: the game animates by rotating the named joint nodes.

## What to build: Hero (player character)
- A 17-year-old swordsman: DMC swagger + designer vinyl-toy finish + anime (Fullmetal Alchemist 3D) face. Confident, cool, readable at a distance.
- Silhouette: spiky swept silver hair with ONE long lock whose tip is ember red; tall stiff coat collar; a fitted cobalt tailcoat that ends at the waist in front and splits into two long tails at the back; a brass harness strap across the chest with a small brass emblem plate (a crescent with a fang notch) over the heart.
- Under the coat: a dark soot under-suit and fitted trousers tucked into glossy black-cherry boots with thick bone-white soles (toy-like, chunky soles). Dark soot gloves.
- Right forearm: a sleek gunmetal bracer with thin glowing magenta seams (heroGlow). Shoulders: small rounded gunmetal shoulder caps.
- Face: older-teen anime proportions (not a child, not an adult): large but not chibi eyes with amber irises, a thick dark upper lash line, a small white highlight in each eye, silver brows, a small nose, a confident half-smirk. The face looks straight ahead (+Z).
- Vinyl-toy construction: every joint is a clean segment break hidden by a sleeve, cuff, collar, belt or boot top, like a premium action figure; soft rounded edges; no stringy details.

**Rest pose:** Standing straight, looking ahead (+Z). Arms hang STRAIGHT DOWN beside the body (an 'I-pose', not a T-pose or A-pose), both hands closed into empty fists with the BACKS of the hands facing forward (+Z) (so a punch lands palm-down). Legs straight, feet under the hip joints, toes pointing +Z. Coat tails hang straight down behind.

## Hard requirements (the file must pass every one)
1. **Format:** glTF 2.0 binary (`.glb`), one file, one scene, everything embedded. No extensions of any kind (no Draco or meshopt compression, no KHR_* extensions), no textures or images, no vertex colours, no animations, no skins or bones, no morph targets, no cameras, no lights.
2. **Units and axes:** metres; +Y is up; the model faces +Z. The character faces +Z, so its RIGHT arm, leg, shoulder and so on are on the -X side (for example the right shoulder joint has a NEGATIVE X). Names ending in R are the character's right side, L its left side. Keep the reference file's origin and node positions exactly.
3. **Nodes:** exactly these named nodes (case-sensitive, unique names) with these parents and translations (tolerance 1 cm). **Every node in the file has a translation only: no rotation, no scale, no matrix.** Bake any rotation or scale of a part into its vertices. The root node(s) are `hero`; nothing else may sit at the root.

| node | parent | translation (x, y, z) | rest position in the model | what it holds |
|---|---|---|---|---|
| `hero` | (root) | (0, 0, 0) | (0, 0, 0) | Nothing (root). Origin on the ground between the feet. |
| `hips` | `hero` | (0, 0.98, 0) | (0, 0.98, 0) | Pelvis, belt with buckle, the waist of the coat. |
| `torso` | `hips` | (0, 0.02, 0) | (0, 1, 0) | Chest and back (y 1.00 to 1.66, chest about 0.42 wide x 0.30 deep), coat body, tall collar (top near y 1.66), harness strap, emblem plate, base of the neck. |
| `head` | `torso` | (0, 0.72, 0) | (0, 1.72, 0) | Neck (from y 1.62, its bottom hidden inside the collar), skull (about 0.28 wide, 0.31 tall, centre about 0.10 above this joint), face toward +Z, hair (top at y 1.98 to 2.05), ears, face details. |
| `shR` | `torso` | (-0.29, 0.58, 0) | (-0.29, 1.58, 0) | RIGHT shoulder cap and upper arm/sleeve, hanging straight down 0.33 to the elbow (arm radius about 0.07). |
| `elR` | `shR` | (0, -0.33, 0) | (-0.29, 1.25, 0) | RIGHT forearm, sleeve cuff and the gunmetal bracer with magenta seams, down to the wrist (radius about 0.06). |
| `wrR` | `elR` | (0, -0.33, 0) | (-0.29, 0.92, 0) | RIGHT hand: a closed gloved fist CENTRED on this node. The grip hole runs along Y through the node origin (weapon handles pass through it along Y), knuckles face +Z, thumb/index side toward -Y. Keep the fist inside a 0.18 (X) x 0.19 (Y) x 0.20 (Z) box around the node so gauntlets can cover it. |
| `shL` | `torso` | (0.29, 0.58, 0) | (0.29, 1.58, 0) | LEFT shoulder cap and upper arm/sleeve (mirror of shR). |
| `elL` | `shL` | (0, -0.33, 0) | (0.29, 1.25, 0) | LEFT forearm and sleeve cuff (no bracer). |
| `wrL` | `elL` | (0, -0.33, 0) | (0.29, 0.92, 0) | LEFT hand: closed fist centred on this node, same rules as wrR (mirrored). |
| `hipR` | `hips` | (-0.11, -0.02, 0) | (-0.11, 0.96, 0) | RIGHT thigh (trouser), straight down 0.46 to the knee (radius about 0.085). |
| `knR` | `hipR` | (0, -0.46, 0) | (-0.11, 0.5, 0) | RIGHT shin AND boot as ONE rigid piece (there is no ankle joint). Boot sole flat at local y -0.53 (world y -0.03), toe tip at local z +0.18, heel at z -0.08, boot about 0.14 wide. |
| `hipL` | `hips` | (0.11, -0.02, 0) | (0.11, 0.96, 0) | LEFT thigh (mirror of hipR). |
| `knL` | `hipL` | (0, -0.46, 0) | (0.11, 0.5, 0) | LEFT shin and boot, one rigid piece (mirror of knR). |
| `tailR` | `hips` | (0, 0.05, -0.02) | (0, 1.03, -0.02) | RIGHT coat tail: a curved cloth panel hanging from the waist at the back-right (centred about 35 degrees right of straight back, i.e. toward -X), 0.70 long (bottom near world y 0.33), about 0.25 wide at the top flaring to 0.45 at the bottom, 0.012 to 0.02 thick: cobalt outside, ember-red lining inside. The game swings this node about its X axis. |
| `tailL` | `hips` | (0, 0.05, -0.02) | (0, 1.03, -0.02) | LEFT coat tail (mirror of tailR, toward +X). |


4. **Where meshes go:** each part's mesh sits on its joint node or on a translation-only child node of it, named `<joint>_<part>` (for example `head_hair`, `torso_collar`). A part moves with the node it is under, so put every piece under the node of the body part it belongs to, modelled in its rest position. A mesh must never span two joints (no single mesh for a whole arm).
5. **Materials:** use exactly these glTF metallic-roughness materials (the game reads the names). Set baseColorFactor to the colour (convert the sRGB hex to linear floats), metallicFactor and roughnessFactor from the finish; glow materials also get emissiveFactor = the colour. Every primitive uses one of these; no other materials.

| material name | baseColorFactor (sRGB hex) | finish | use it for |
|---|---|---|---|
| `heroSkin` | `#fbe0cc` | matte (metallic 0, roughness 0.85) | face, neck, ears |
| `heroHair` | `#eeebf6` | gloss (metallic 0, roughness 0.22) | hair and brows |
| `heroHairTip` | `#d92a40` | gloss (metallic 0, roughness 0.22) | the tip of the one long lock |
| `heroEyeWhite` | `#fbf8ff` | gloss (metallic 0, roughness 0.22) | eye whites and the small eye highlights |
| `heroIris` | `#d8741c` | gloss (metallic 0, roughness 0.22) | irises |
| `heroInk` | `#2d2b3b` | matte (metallic 0, roughness 0.85) | pupils, upper lash lines, mouth line (thin decal shapes 1 to 2 mm in front of the face) |
| `heroCoat` | `#3b5192` | satin (metallic 0, roughness 0.55) | coat body, sleeves, outside of the tails |
| `heroCoatLining` | `#d92a40` | satin (metallic 0, roughness 0.55) | inside of the tails and the collar |
| `heroSuit` | `#2d2b3b` | matte (metallic 0, roughness 0.85) | under-suit, trousers, gloves |
| `heroStrap` | `#3f465f` | satin (metallic 0, roughness 0.55) | belt and harness straps |
| `heroTrim` | `#f0bf5c` | metal (metallic 1, roughness 0.35) | buckles, rings, emblem plate |
| `heroMetal` | `#59607c` | metal (metallic 1, roughness 0.35) | bracer and shoulder caps |
| `heroBoots` | `#5c1f2e` | gloss (metallic 0, roughness 0.22) | boots |
| `heroSoles` | `#ece5de` | matte (metallic 0, roughness 0.85) | boot soles and toe caps |
| `heroGlow` | `#ff3d9a` | glow (metallic 0, roughness 0.5, emissiveFactor = the colour) | thin seams on the bracer only (the game drives the glow) |

6. **Geometry quality:** HIGH-POLYGON and SMOOTH. No visible facets anywhere, even full-screen at 1080p: subdivide organic forms (heads, faces, hair locks, hands, torsos, creature bodies, cloth) with 2 to 3 levels of Catmull-Clark (or an equivalent smooth subdivision) over a clean base mesh, and give hard-surface parts (armour, buckles, weapons) rounded bevels with 2 to 4 segments. Closed (watertight) shells with outward-facing normals and smooth shading (shared vertices, welded normals): the game draws its ink outline by pushing vertices out along the normals, so split normals tear the outline. Round or bevel every edge (vinyl-toy look) instead of hard edges. No part thinner than 1 cm, except face details (eyes, highlights, lash lines, brows, mouth), which are thin closed slabs 1 to 2 mm thick lying on the face surface. No duplicate faces, no z-fighting coplanar overlaps. Parts may overlap at the joints (that is how joints are hidden). Every primitive has POSITION (with accessor min/max), NORMAL and indices, and mode TRIANGLES.
7. **Triangle budget:** between **32,000 and 80,000 triangles** in total; aim for 70 to 100% of the maximum (this game wants dense, smooth, high-polygon models; under the minimum fails). At most **16 materials**. Spend the triangles on the silhouette, the face, hands and hair; do not pad the count with hidden geometry.
8. **Size check:** the lowest point is between y -0.06 and 0, the highest between y 1.95 and 2.12, everything within x ±0.62 and z ±0.45.

## How to build it
- Use your Python tool. First parse the attached reference `.glb` (read its JSON chunk: node names, parents, translations). It already has every required node in the right place, each with a small grey box child named `*__placeholder`. Keep the nodes, delete the placeholders and the `placeholder` material, and build the real meshes under the right nodes.
- Model with shapes you can make look good: lathed and swept profiles, lofts between cross-sections, subdivided and smoothed primitives, and metaball / marching-cubes blobs for organic forms. Avoid raw boxes and plain cylinders except where the design really is a box or a tube.
- Work like a subdivision modeller: build a clean, fairly low-poly base mesh per part (good edge flow, quads where you can), then subdivide and smooth it up into the triangle budget (Catmull-Clark or loop subdivision, plus Taubin / Laplacian smoothing that keeps the volume), and recompute smooth vertex normals. If Blender is available to you, use its Subdivision Surface and Bevel modifiers and apply them before export.
- Export with trimesh or pygltflib if you have them; otherwise write the GLB bytes yourself (12-byte header, JSON chunk, BIN chunk, 4-byte alignment).
- Render previews (front, side, three-quarter; same scale; e.g. with matplotlib) and critique them like an art director before delivering: fix anything lumpy, blocky, off-model, intersecting wrongly or unreadable. Do at least two improve-and-render rounds.

## Self-check: run this on your final file and show me the output. Fix everything until it prints ALL PASS.
```python
import json, struct
PATH = "hero.glb"
EXP = json.loads(r'''{"file":"hero.glb","roots":["hero"],"nodes":{"hero":[null,[0,0,0]],"hips":["hero",[0,0.98,0]],"torso":["hips",[0,0.02,0]],"head":["torso",[0,0.72,0]],"shR":["torso",[-0.29,0.58,0]],"elR":["shR",[0,-0.33,0]],"wrR":["elR",[0,-0.33,0]],"shL":["torso",[0.29,0.58,0]],"elL":["shL",[0,-0.33,0]],"wrL":["elL",[0,-0.33,0]],"hipR":["hips",[-0.11,-0.02,0]],"knR":["hipR",[0,-0.46,0]],"hipL":["hips",[0.11,-0.02,0]],"knL":["hipL",[0,-0.46,0]],"tailR":["hips",[0,0.05,-0.02]],"tailL":["hips",[0,0.05,-0.02]]},"noMesh":["hero"],"anchors":[],"materials":["heroSkin","heroHair","heroHairTip","heroEyeWhite","heroIris","heroInk","heroCoat","heroCoatLining","heroSuit","heroStrap","heroTrim","heroMetal","heroBoots","heroSoles","heroGlow"],"minTriangles":32000,"maxTriangles":80000,"maxMaterials":16,"bounds":{"minY":[-0.06,0],"maxY":[1.95,2.12],"halfWidthX":0.62,"halfDepthZ":0.45},"front":"heroIris"}''')
d = open(PATH, "rb").read()
bad = []
def need(ok, msg):
    if not ok: bad.append(msg)
magic, ver, _ = struct.unpack_from("<4sII", d, 0)
need(magic == b"glTF" and ver == 2, "not a glTF 2.0 binary (.glb)")
jlen, jtype = struct.unpack_from("<I4s", d, 12)
g = json.loads(d[20:20 + jlen])
need(not g.get("extensionsUsed") and not g.get("extensionsRequired"), "uses glTF extensions (none allowed)")
for k in ("animations", "skins", "cameras", "textures", "images", "samplers"):
    need(not g.get(k), "file has " + k + " (not allowed)")
need(len(g.get("scenes", [])) == 1, "exactly one scene")
nodes = g.get("nodes", [])
name = lambda i: nodes[i].get("name", "#" + str(i))
par = {c: i for i, n in enumerate(nodes) for c in n.get("children", [])}
roots = sorted(name(i) for i in range(len(nodes)) if i not in par)
need(roots == sorted(EXP["roots"]), "root nodes are %s, expected %s" % (roots, EXP["roots"]))
world = {}
def wpos(i):
    if i not in world:
        t = nodes[i].get("translation", [0, 0, 0])
        p = wpos(par[i]) if i in par else [0, 0, 0]
        world[i] = [p[k] + t[k] for k in range(3)]
    return world[i]
for i, n in enumerate(nodes):
    need("matrix" not in n, name(i) + ": uses a matrix (translation only)")
    need(all(abs(a - b) < 1e-4 for a, b in zip(n.get("rotation", [0, 0, 0, 1]), [0, 0, 0, 1])), name(i) + ": has a rotation (bake it into the vertices)")
    need(all(abs(a - 1) < 1e-4 for a in n.get("scale", [1, 1, 1])), name(i) + ": has a scale (bake it into the vertices)")
    need(not name(i).endswith("__placeholder"), name(i) + ": placeholder left in")
idx = {name(i): i for i in range(len(nodes))}
need(len(idx) == len(nodes), "node names must be unique")
for nm, (pn, t) in EXP["nodes"].items():
    if nm not in idx:
        bad.append("missing node " + nm); continue
    i = idx[nm]
    gp = name(par[i]) if i in par else None
    need(gp == pn, "%s: parent is %s, expected %s" % (nm, gp, pn))
    tt = nodes[i].get("translation", [0, 0, 0])
    need(all(abs(a - b) <= 0.01 for a, b in zip(tt, t)), "%s: translation %s, expected %s" % (nm, [round(x, 3) for x in tt], t))
for nm in EXP["noMesh"]:
    if nm in idx: need("mesh" not in nodes[idx[nm]], nm + " must not hold a mesh")
for nm in EXP["anchors"]:
    if nm in idx: need(not nodes[idx[nm]].get("children"), nm + " is an anchor: no children")
mats = [m.get("name") for m in g.get("materials", [])]
need(len(mats) <= EXP["maxMaterials"], "%d materials, limit %d" % (len(mats), EXP["maxMaterials"]))
for m in mats: need(m in EXP["materials"], "material '%s' is not one of %s" % (m, EXP["materials"]))
acc = g.get("accessors", [])
tris = 0; lo = [1e9] * 3; hi = [-1e9] * 3; front = []
for i, n in enumerate(nodes):
    if "mesh" not in n: continue
    for p in g["meshes"][n["mesh"]]["primitives"]:
        a = p.get("attributes", {})
        need(p.get("mode", 4) == 4, name(i) + ": primitive is not TRIANGLES")
        need("material" in p, name(i) + ": primitive has no material")
        need("NORMAL" in a, name(i) + ": primitive has no NORMAL")
        need("COLOR_0" not in a, name(i) + ": vertex colours (use the named materials instead)")
        pa = acc[a["POSITION"]]
        need("min" in pa and "max" in pa, name(i) + ": POSITION accessor needs min/max")
        tris += (acc[p["indices"]]["count"] if "indices" in p else pa["count"]) // 3
        w = wpos(i)
        for k in range(3):
            lo[k] = min(lo[k], pa["min"][k] + w[k]); hi[k] = max(hi[k], pa["max"][k] + w[k])
        if EXP["front"] and "material" in p and mats[p["material"]] == EXP["front"]:
            front.append((pa["min"][2] + pa["max"][2]) / 2 + w[2])
need(tris <= EXP["maxTriangles"], "%d triangles, limit %d" % (tris, EXP["maxTriangles"]))
need(tris >= EXP["minTriangles"], "%d triangles, below the minimum %d: the model is too low-poly (subdivide and smooth it)" % (tris, EXP["minTriangles"]))
b = EXP["bounds"]
need(b["minY"][0] <= lo[1] <= b["minY"][1], "lowest point y = %.3f, expected between %s" % (lo[1], b["minY"]))
need(b["maxY"][0] <= hi[1] <= b["maxY"][1], "highest point y = %.3f, expected between %s" % (hi[1], b["maxY"]))
need(max(-lo[0], hi[0]) <= b["halfWidthX"], "x spans %.2f..%.2f, limit +-%s" % (lo[0], hi[0], b["halfWidthX"]))
need(max(-lo[2], hi[2]) <= b["halfDepthZ"], "z spans %.2f..%.2f, limit +-%s" % (lo[2], hi[2], b["halfDepthZ"]))
if EXP["front"]:
    need(front and min(front) > 0, "the '%s' parts must be on the FRONT (+Z) of the model; is it facing -Z?" % EXP["front"])
print("%d triangles, %d materials, x %.2f..%.2f, y %.2f..%.2f, z %.2f..%.2f" % (tris, len(mats), lo[0], hi[0], lo[1], hi[1], lo[2], hi[2]))
print("ALL PASS" if not bad else "FAILED:\n- " + "\n- ".join(bad))
```

## Deliver
1. `hero.glb` as a download link.
2. The preview renders from your last round.
3. The self-check output (ALL PASS).
