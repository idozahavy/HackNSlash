# ChatGPT prompt: Shield Brute (heavy tank) -> `brute.glb`

How to use: open ChatGPT with a model that can use Python and give you files, **attach `design/models/reference/brute.reference.glb`**, paste everything below the line, and download the `.glb` it returns. Save it as `public/models/brute.glb`, then run `npm run model-check` in the game folder. Generated from `design/models/contract.json` by `node design/models/build-prompts.mjs`; edit the contract, not this file.

---

You are a senior 3D character artist and a technical artist. Build a game-ready 3D model for my web action game and give me the result as **one downloadable glTF 2.0 binary file named `brute.glb`**. The game loads the file as-is, with no conversion, so the technical rules below are hard requirements. The art is where I want you to be ambitious: make it look like a finished, appealing game asset, not a blockout.

## The game and the art direction
- Game: a 3D hack-and-slash that runs in the browser (Babylon.js), inspired by Devil May Cry and Kingdom Hearts, aimed at players aged 16-17.
- Art direction (agreed): **"Devil May Cry meets designer vinyl toy, with an anime feel like the Fullmetal Alchemist 3D look."** Stylised, appealing and confident: chunky vinyl-toy volumes with soft rounded edges and glossy surfaces, anime proportions and faces, DMC attitude. Clean readable silhouettes; no noisy micro-detail.
- Colour comes from flat per-material colours (no painted textures). The game adds its own toon shading, a warm dusk rim light and dark ink outlines, so shape and silhouette carry the look.
- Everything is built from RIGID parts that meet at joints like a premium action figure (the joints are hidden by sleeves, cuffs, collars, belts, boot tops or armour). There is no skinning: the game animates by rotating the named joint nodes.

## What to build: Shield Brute (heavy tank)
- A huge armoured tank demon, about 2.5 m tall: a massive hunched chest and hump, a small head set low and forward in the hump with glowing eyes and two tusks, a gigantic right fist, and a left arm that grips a tall tower shield.
- The shield is a character piece: about 1.13 wide x 1.8 tall, heavy riveted plates, a big glowing eye emblem in the middle. The player can rip it off (Shield Crash), so it is its own node.
- Vinyl-toy brute: chunky, rounded, heavy; big simple shapes; armour plates in the dark zone, skin in the body zone, tusks/horns/fist knuckles in the horn zone.

**Rest pose:** Standing, head and chest facing +Z, both arms hanging straight down from the shoulders, the shield hanging at its left side facing +Z.

## Hard requirements (the file must pass every one)
1. **Format:** glTF 2.0 binary (`.glb`), one file, one scene, everything embedded. No extensions of any kind (no Draco or meshopt compression, no KHR_* extensions), no textures or images, no vertex colours, no animations, no skins or bones, no morph targets, no cameras, no lights.
2. **Units and axes:** metres; +Y is up; the model faces +Z. The character faces +Z, so its RIGHT arm, leg, shoulder and so on are on the -X side (for example the right shoulder joint has a NEGATIVE X). Names ending in R are the character's right side, L its left side. Keep the reference file's origin and node positions exactly.
3. **Nodes:** exactly these named nodes (case-sensitive, unique names) with these parents and translations (tolerance 1 cm). **Every node in the file has a translation only: no rotation, no scale, no matrix.** Bake any rotation or scale of a part into its vertices. The root node(s) are `brute`; nothing else may sit at the root.

| node | parent | translation (x, y, z) | rest position in the model | what it holds |
|---|---|---|---|---|
| `brute` | (root) | (0, 0, 0) | (0, 0, 0) | Nothing (root). Origin on the ground under the hips. |
| `bruteHips` | `brute` | (0, 1.05, 0) | (0, 1.05, 0) | Hips, loincloth / belt armour. |
| `bruteTorso` | `bruteHips` | (0, 0.08, 0) | (0, 1.13, 0) | The massive chest and hump (about 1.9 wide, 1.0 deep, up to world y 2.2). No arms, head or shield here. |
| `bruteHead` | `bruteTorso` | (0, 1.1, 0.36) | (0, 2.23, 0.36) | Small head (about 0.5 across) with glowing eyes (glow) and two tusks (horn), set low in the hump. |
| `bruteShR` | `bruteTorso` | (-0.8, 0.92, 0) | (-0.8, 2.05, 0) | RIGHT shoulder armour and upper arm, straight down 0.62. |
| `bruteElR` | `bruteShR` | (0, -0.62, 0) | (-0.8, 1.43, 0) | RIGHT forearm and the HUGE fist (about 0.52 across) centred at local (0, -0.66, 0.02). |
| `bruteShL` | `bruteTorso` | (0.8, 0.92, 0) | (0.8, 2.05, 0) | LEFT shoulder armour and upper arm, straight down 0.62. |
| `bruteElL` | `bruteShL` | (0, -0.62, 0) | (0.8, 1.43, 0) | LEFT forearm with a bracer and an open gripping hand at local (0, -0.66, 0) (it holds the shield handle; the shield itself is NOT here). |
| `bruteShield` | `bruteTorso` | (0.82, 0.2, 0.3) | (0.82, 1.33, 0.3) | ONLY the tower shield (about 1.13 wide x 1.8 tall x 0.2 thick, from local y -0.9 to +0.9), centred on this node, front face toward +Z, grip straps on the back (-Z). A glowing emblem (glow) on the front: a downward fang chevron, not a ring. Rest: held at the brute's left side; the game moves, turns and hides this node. |
| `bruteLegR` | `bruteHips` | (-0.36, 0, 0) | (-0.36, 1.05, 0) | RIGHT leg as one rigid piece: knee at local (-0.04, -0.46, 0.08), ankle at (-0.02, -0.86, 0), big foot with its sole flat at local y -1.05 (on the ground). |
| `bruteLegL` | `bruteHips` | (0.36, 0, 0) | (0.36, 1.05, 0) | LEFT leg (mirror): knee (0.04, -0.46, 0.08), ankle (0.02, -0.86, 0), sole at local y -1.05. |


4. **Where meshes go:** each part's mesh sits on its joint node or on a translation-only child node of it, named `<joint>_<part>` (for example `head_hair`, `torso_collar`). A part moves with the node it is under, so put every piece under the node of the body part it belongs to, modelled in its rest position. A mesh must never span two joints (no single mesh for a whole arm).
5. **Materials:** use exactly these glTF metallic-roughness materials (the game reads the names). Set baseColorFactor to the colour (convert the sRGB hex to linear floats), metallicFactor and roughnessFactor from the finish; glow materials also get emissiveFactor = the colour. Every primitive uses one of these; no other materials.

| material name | baseColorFactor (sRGB hex) | finish | use it for |
|---|---|---|---|
| `body` | `#3a2250` | gloss (metallic 0, roughness 0.22) | skin (repainted per look) |
| `dark` | `#1a0c26` | satin (metallic 0, roughness 0.55) | armour plates, shield body (repainted per look) |
| `horn` | `#4de8ff` | gloss (metallic 0, roughness 0.22) | tusks, horns, knuckle spikes, shield rim (repainted per look) |
| `glow` | `#ff3d9a` | glow (metallic 0, roughness 0.5, emissiveFactor = the colour) | eyes and the shield emblem only (driven) |

6. **Geometry quality:** HIGH-POLYGON and SMOOTH. No visible facets anywhere, even full-screen at 1080p: subdivide organic forms (heads, faces, hair locks, hands, torsos, creature bodies, cloth) with 2 to 3 levels of Catmull-Clark (or an equivalent smooth subdivision) over a clean base mesh, and give hard-surface parts (armour, buckles, weapons) rounded bevels with 2 to 4 segments. Closed (watertight) shells with outward-facing normals and smooth shading (shared vertices, welded normals): the game draws its ink outline by pushing vertices out along the normals, so split normals tear the outline. Round or bevel every edge (vinyl-toy look) instead of hard edges. No part thinner than 1 cm, except face details (eyes, highlights, lash lines, brows, mouth), which are thin closed slabs 1 to 2 mm thick lying on the face surface. No duplicate faces, no z-fighting coplanar overlaps. Parts may overlap at the joints (that is how joints are hidden). Every primitive has POSITION (with accessor min/max), NORMAL and indices, and mode TRIANGLES.
7. **Triangle budget:** between **9,600 and 24,000 triangles** in total; aim for 70 to 100% of the maximum (this game wants dense, smooth, high-polygon models; under the minimum fails). At most **4 materials**. Spend the triangles on the silhouette, the face, hands and hair; do not pad the count with hidden geometry.
8. **Size check:** the lowest point is between y 0 and 0.05, the highest between y 2.35 and 2.62, everything within x ±1.5 and z ±0.95.

## How to build it
- Use your Python tool. First parse the attached reference `.glb` (read its JSON chunk: node names, parents, translations). It already has every required node in the right place, each with a small grey box child named `*__placeholder`. Keep the nodes, delete the placeholders and the `placeholder` material, and build the real meshes under the right nodes.
- Model with shapes you can make look good: lathed and swept profiles, lofts between cross-sections, subdivided and smoothed primitives, and metaball / marching-cubes blobs for organic forms. Avoid raw boxes and plain cylinders except where the design really is a box or a tube.
- Work like a subdivision modeller: build a clean, fairly low-poly base mesh per part (good edge flow, quads where you can), then subdivide and smooth it up into the triangle budget (Catmull-Clark or loop subdivision, plus Taubin / Laplacian smoothing that keeps the volume), and recompute smooth vertex normals. If Blender is available to you, use its Subdivision Surface and Bevel modifiers and apply them before export.
- Export with trimesh or pygltflib if you have them; otherwise write the GLB bytes yourself (12-byte header, JSON chunk, BIN chunk, 4-byte alignment).
- Render previews (front, side, three-quarter; same scale; e.g. with matplotlib) and critique them like an art director before delivering: fix anything lumpy, blocky, off-model, intersecting wrongly or unreadable. Do at least two improve-and-render rounds.

## Self-check: run this on your final file and show me the output. Fix everything until it prints ALL PASS.
```python
import json, struct
PATH = "brute.glb"
EXP = json.loads(r'''{"file":"brute.glb","roots":["brute"],"nodes":{"brute":[null,[0,0,0]],"bruteHips":["brute",[0,1.05,0]],"bruteTorso":["bruteHips",[0,0.08,0]],"bruteHead":["bruteTorso",[0,1.1,0.36]],"bruteShR":["bruteTorso",[-0.8,0.92,0]],"bruteElR":["bruteShR",[0,-0.62,0]],"bruteShL":["bruteTorso",[0.8,0.92,0]],"bruteElL":["bruteShL",[0,-0.62,0]],"bruteShield":["bruteTorso",[0.82,0.2,0.3]],"bruteLegR":["bruteHips",[-0.36,0,0]],"bruteLegL":["bruteHips",[0.36,0,0]]},"noMesh":["brute"],"anchors":[],"materials":["body","dark","horn","glow"],"minTriangles":9600,"maxTriangles":24000,"maxMaterials":4,"bounds":{"minY":[0,0.05],"maxY":[2.35,2.62],"halfWidthX":1.5,"halfDepthZ":0.95},"front":"glow"}''')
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
1. `brute.glb` as a download link.
2. The preview renders from your last round.
3. The self-check output (ALL PASS).
