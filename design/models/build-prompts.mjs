/**
 * Builds the model pipeline files from design/models/contract.json (the single source of truth):
 *   design/models/prompts/<id>.md                 one self-contained ChatGPT prompt per model
 *   design/models/reference/<id>.reference.glb    the exact node skeleton with small placeholder boxes
 *
 *   node design/models/build-prompts.mjs
 *
 * No dependencies: the GLB writer below is plain glTF 2.0 (JSON chunk + BIN chunk).
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const contract = JSON.parse(readFileSync(path.join(here, "contract.json"), "utf8"));
const FIN = contract.finishes;
mkdirSync(path.join(here, "prompts"), { recursive: true });
mkdirSync(path.join(here, "reference"), { recursive: true });

const f2 = (n) => (Math.round(n * 1000) / 1000).toString();
const v3 = (v) => `(${v.map(f2).join(", ")})`;

/** World (model-space) rest position of every node: the sum of translations up the parent chain. */
function worldOf(model) {
  const byName = new Map(model.nodes.map((n) => [n.name, n]));
  const out = new Map();
  const w = (n) => {
    if (out.has(n.name)) return out.get(n.name);
    const p = n.parent ? w(byName.get(n.parent)) : [0, 0, 0];
    const r = [p[0] + n.t[0], p[1] + n.t[1], p[2] + n.t[2]];
    out.set(n.name, r);
    return r;
  };
  for (const n of model.nodes) w(n);
  return out;
}

/** "Nothing" nodes never hold a mesh; the ones without child nodes are anchors the game reads (they stay empty). */
const isNothing = (n) => /^Nothing\b/.test(n.holds);
const isAnchor = (m, n) => isNothing(n) && !m.nodes.some((c) => c.parent === n.name);
const roots = (m) => m.nodes.filter((n) => n.parent === null).map((n) => n.name);
/** The material whose parts must sit on the front (+Z) of a character: catches a model built facing -Z. */
const FRONT = { hero: "heroIris", imp: "glow", wisp: "glow", brute: "glow", gunner: "glow", dummy: "target" };

function finishText(name) {
  const f = FIN[name];
  return `metallic ${f.metallic}, roughness ${f.roughness}${f.emissive ? ", emissiveFactor = the colour" : ""}`;
}

function expected(model) {
  return {
    file: model.file,
    roots: roots(model),
    nodes: Object.fromEntries(model.nodes.map((n) => [n.name, [n.parent, n.t]])),
    noMesh: model.nodes.filter(isNothing).map((n) => n.name),
    anchors: model.nodes.filter((n) => isAnchor(model, n)).map((n) => n.name),
    materials: model.materials.map((m) => m.name),
    minTriangles: model.minTriangles ?? 0,
    maxTriangles: model.maxTriangles,
    maxMaterials: model.maxMaterials,
    bounds: model.bounds,
    front: FRONT[model.id] ?? null,
  };
}

function selfCheck(model) {
  return `import json, struct
PATH = "${model.file}"
EXP = json.loads(r'''${JSON.stringify(expected(model))}''')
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
print("ALL PASS" if not bad else "FAILED:\\n- " + "\\n- ".join(bad))`;
}

const ART = [
  "- Game: a 3D hack-and-slash that runs in the browser (Babylon.js), inspired by Devil May Cry and Kingdom Hearts, aimed at players aged 16-17.",
  '- Art direction (agreed): **"Devil May Cry meets designer vinyl toy, with an anime feel like the Fullmetal Alchemist 3D look."** Stylised, appealing and confident: chunky vinyl-toy volumes with soft rounded edges and glossy surfaces, anime proportions and faces, DMC attitude. Clean readable silhouettes; no noisy micro-detail.',
  "- Colour comes from flat per-material colours (no painted textures). The game adds its own toon shading, a warm dusk rim light and dark ink outlines, so shape and silhouette carry the look.",
  "- Everything is built from RIGID parts that meet at joints like a premium action figure (the joints are hidden by sleeves, cuffs, collars, belts, boot tops or armour). There is no skinning: the game animates by rotating the named joint nodes.",
];

function nodeTable(model) {
  const w = worldOf(model);
  const rows = model.nodes.map((n) => `| \`${n.name}\` | ${n.parent ? "`" + n.parent + "`" : "(root)"} | ${v3(n.t)} | ${v3(w.get(n.name))} | ${n.holds} |`);
  return ["| node | parent | translation (x, y, z) | rest position in the model | what it holds |", "|---|---|---|---|---|", ...rows].join("\n");
}

function materialTable(model) {
  const rows = model.materials.map((m) => `| \`${m.name}\` | \`${m.color}\` | ${m.finish} (${finishText(m.finish)}) | ${m.use} |`);
  return ["| material name | baseColorFactor (sRGB hex) | finish | use it for |", "|---|---|---|---|", ...rows].join("\n");
}

function sideNote(model) {
  if (model.kind === "weapon") {
    return "Weapons are built around their attach point: the origin is where the hero's fist grips it, and the weapon hangs from the fist along -Y (the same direction as the forearm) with its top/sight side toward +Z. The hero's RIGHT side is -X.";
  }
  return "The character faces +Z, so its RIGHT arm, leg, shoulder and so on are on the -X side (for example the right shoulder joint has a NEGATIVE X). Names ending in R are the character's right side, L its left side.";
}

function prompt(model) {
  const b = model.bounds;
  const empties = model.nodes.filter((n) => isAnchor(model, n)).map((n) => "`" + n.name + "`");
  return `# ChatGPT prompt: ${model.title} -> \`${model.file}\`

How to use: open ChatGPT with a model that can use Python and give you files, **attach \`design/models/reference/${model.id}.reference.glb\`**, paste everything below the line, and download the \`.glb\` it returns. Save it as \`public/models/${model.file}\`, then run \`npm run model-check\` in the game folder. Generated from \`design/models/contract.json\` by \`node design/models/build-prompts.mjs\`; edit the contract, not this file.

---

You are a senior 3D character artist and a technical artist. Build a game-ready 3D model for my web action game and give me the result as **one downloadable glTF 2.0 binary file named \`${model.file}\`**. The game loads the file as-is, with no conversion, so the technical rules below are hard requirements. The art is where I want you to be ambitious: make it look like a finished, appealing game asset, not a blockout.

## The game and the art direction
${ART.join("\n")}

## What to build: ${model.title}
${model.design.map((l) => "- " + l).join("\n")}

**Rest pose:** ${model.restPose}

## Hard requirements (the file must pass every one)
1. **Format:** glTF 2.0 binary (\`.glb\`), one file, one scene, everything embedded. No extensions of any kind (no Draco or meshopt compression, no KHR_* extensions), no textures or images, no vertex colours, no animations, no skins or bones, no morph targets, no cameras, no lights.
2. **Units and axes:** metres; +Y is up; the model faces +Z. ${sideNote(model)} Keep the reference file's origin and node positions exactly.
3. **Nodes:** exactly these named nodes (case-sensitive, unique names) with these parents and translations (tolerance 1 cm). **Every node in the file has a translation only: no rotation, no scale, no matrix.** Bake any rotation or scale of a part into its vertices. The root node(s) are ${roots(model).map((r) => "`" + r + "`").join(" and ")}; nothing else may sit at the root.

${nodeTable(model)}

${empties.length ? `   Anchor nodes (${empties.join(", ")}) stay EMPTY: no mesh, no children. The game reads their positions.\n` : ""}
4. **Where meshes go:** each part's mesh sits on its joint node or on a translation-only child node of it, named \`<joint>_<part>\` (for example \`head_hair\`, \`torso_collar\`). A part moves with the node it is under, so put every piece under the node of the body part it belongs to, modelled in its rest position. A mesh must never span two joints (no single mesh for a whole arm).
5. **Materials:** use exactly these glTF metallic-roughness materials (the game reads the names). Set baseColorFactor to the colour (convert the sRGB hex to linear floats), metallicFactor and roughnessFactor from the finish; glow materials also get emissiveFactor = the colour. Every primitive uses one of these; no other materials.

${materialTable(model)}

6. **Geometry quality:** HIGH-POLYGON and SMOOTH. No visible facets anywhere, even full-screen at 1080p: subdivide organic forms (heads, faces, hair locks, hands, torsos, creature bodies, cloth) with 2 to 3 levels of Catmull-Clark (or an equivalent smooth subdivision) over a clean base mesh, and give hard-surface parts (armour, buckles, weapons) rounded bevels with 2 to 4 segments. Closed (watertight) shells with outward-facing normals and smooth shading (shared vertices, welded normals): the game draws its ink outline by pushing vertices out along the normals, so split normals tear the outline. Round or bevel every edge (vinyl-toy look) instead of hard edges. No part thinner than 1 cm, except face details (eyes, highlights, lash lines, brows, mouth), which are thin closed slabs 1 to 2 mm thick lying on the face surface. No duplicate faces, no z-fighting coplanar overlaps. Parts may overlap at the joints (that is how joints are hidden). Every primitive has POSITION (with accessor min/max), NORMAL and indices, and mode TRIANGLES.
7. **Triangle budget:** between **${(model.minTriangles ?? 0).toLocaleString("en-US")} and ${model.maxTriangles.toLocaleString("en-US")} triangles** in total; aim for 70 to 100% of the maximum (this game wants dense, smooth, high-polygon models; under the minimum fails). At most **${model.maxMaterials} materials**. Spend the triangles on the silhouette, the face, hands and hair; do not pad the count with hidden geometry.
8. **Size check:** the lowest point is between y ${b.minY[0]} and ${b.minY[1]}, the highest between y ${b.maxY[0]} and ${b.maxY[1]}, everything within x ±${b.halfWidthX} and z ±${b.halfDepthZ}.

## How to build it
- Use your Python tool. First parse the attached reference \`.glb\` (read its JSON chunk: node names, parents, translations). It already has every required node in the right place, each with a small grey box child named \`*__placeholder\`. Keep the nodes, delete the placeholders and the \`placeholder\` material, and build the real meshes under the right nodes.
- Model with shapes you can make look good: lathed and swept profiles, lofts between cross-sections, subdivided and smoothed primitives, and metaball / marching-cubes blobs for organic forms. Avoid raw boxes and plain cylinders except where the design really is a box or a tube.
- Work like a subdivision modeller: build a clean, fairly low-poly base mesh per part (good edge flow, quads where you can), then subdivide and smooth it up into the triangle budget (Catmull-Clark or loop subdivision, plus Taubin / Laplacian smoothing that keeps the volume), and recompute smooth vertex normals. If Blender is available to you, use its Subdivision Surface and Bevel modifiers and apply them before export.
- Export with trimesh or pygltflib if you have them; otherwise write the GLB bytes yourself (12-byte header, JSON chunk, BIN chunk, 4-byte alignment).
- Render previews (front, side, three-quarter; same scale; e.g. with matplotlib) and critique them like an art director before delivering: fix anything lumpy, blocky, off-model, intersecting wrongly or unreadable. Do at least two improve-and-render rounds.

## Self-check: run this on your final file and show me the output. Fix everything until it prints ALL PASS.
\`\`\`python
${selfCheck(model)}
\`\`\`

## Deliver
1. \`${model.file}\` as a download link.
2. The preview renders from your last round.
3. The self-check output (ALL PASS).
`;
}

// ---------------------------------------------------------------------------------------------
// Reference skeleton GLB: every contract node, plus a small grey box under each named "<node>__placeholder".

function hexToLinear(hex) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  return c.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
}

function boxGeometry(h) {
  const P = [], N = [], I = [];
  const faces = [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1], [2, -1]];
  for (const [ax, s] of faces) {
    const u = (ax + 1) % 3, v = (ax + 2) % 3, base = P.length / 3;
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const p = [0, 0, 0];
      p[ax] = s * h; p[u] = a * h; p[v] = b * h;
      P.push(...p);
      const n = [0, 0, 0]; n[ax] = s;
      N.push(...n);
    }
    // counter-clockwise seen from outside
    if (s > 0) I.push(base, base + 1, base + 2, base, base + 2, base + 3);
    else I.push(base, base + 2, base + 1, base, base + 3, base + 2);
  }
  return { P, N, I, h };
}

function glb(model) {
  const joint = boxGeometry(0.03), anchor = boxGeometry(0.012);
  const bin = [];
  let offset = 0;
  const bufferViews = [], accessors = [];
  const push = (arr, type, target, comps, isIndex, minmax) => {
    const bytes = isIndex ? Buffer.from(new Uint16Array(arr).buffer) : Buffer.from(new Float32Array(arr).buffer);
    const pad = (4 - (bytes.length % 4)) % 4;
    bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: bytes.length, target });
    bin.push(bytes, Buffer.alloc(pad));
    offset += bytes.length + pad;
    const acc = { bufferView: bufferViews.length - 1, componentType: isIndex ? 5123 : 5126, count: arr.length / comps, type };
    if (minmax) Object.assign(acc, minmax);
    accessors.push(acc);
    return accessors.length - 1;
  };
  const meshOf = (g) => {
    const pos = push(g.P, "VEC3", 34962, 3, false, { min: [-g.h, -g.h, -g.h], max: [g.h, g.h, g.h] });
    const nor = push(g.N, "VEC3", 34962, 3, false);
    const ind = push(g.I, "SCALAR", 34963, 1, true);
    return { primitives: [{ attributes: { POSITION: pos, NORMAL: nor }, indices: ind, material: 0, mode: 4 }] };
  };
  const meshes = [meshOf(joint), meshOf(anchor)];
  const nodes = [];
  const index = new Map();
  for (const n of model.nodes) {
    index.set(n.name, nodes.length);
    nodes.push({ name: n.name, translation: n.t, children: [] });
  }
  for (const n of model.nodes) {
    const ph = { name: n.name + "__placeholder", mesh: isAnchor(model, n) ? 1 : 0 };
    nodes.push(ph);
    nodes[index.get(n.name)].children.push(nodes.length - 1);
    if (n.parent) nodes[index.get(n.parent)].children.push(index.get(n.name));
  }
  for (const n of nodes) if (n.children && n.children.length === 0) delete n.children;
  const json = {
    asset: { version: "2.0", generator: "HackNSlash design/models/build-prompts.mjs (reference skeleton)" },
    scene: 0,
    scenes: [{ name: model.id + "-reference", nodes: roots(model).map((r) => index.get(r)) }],
    nodes,
    meshes,
    materials: [{ name: "placeholder", pbrMetallicRoughness: { baseColorFactor: [...hexToLinear("#8c8c96"), 1], metallicFactor: 0, roughnessFactor: 0.8 } }],
    accessors,
    bufferViews,
    buffers: [{ byteLength: offset }],
  };
  let jb = Buffer.from(JSON.stringify(json), "utf8");
  jb = Buffer.concat([jb, Buffer.alloc((4 - (jb.length % 4)) % 4, 0x20)]);
  const bb = Buffer.concat(bin);
  const header = Buffer.alloc(12);
  header.write("glTF", 0, "ascii");
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + jb.length + 8 + bb.length, 8);
  const chunk = (len, type) => {
    const c = Buffer.alloc(8);
    c.writeUInt32LE(len, 0);
    c.write(type, 4, "ascii");
    return c;
  };
  return Buffer.concat([header, chunk(jb.length, "JSON"), jb, chunk(bb.length, "BIN\0"), bb]);
}

for (const m of contract.models) {
  writeFileSync(path.join(here, "prompts", m.id + ".md"), prompt(m));
  writeFileSync(path.join(here, "reference", m.id + ".reference.glb"), glb(m));
}
console.log(`wrote ${contract.models.length} prompts and reference skeletons: ${contract.models.map((m) => m.id).join(", ")}`);
