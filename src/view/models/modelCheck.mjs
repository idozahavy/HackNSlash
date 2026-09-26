/**
 * The drop-in model contract's checker (design/models/contract.json): the one set of rules for
 * `npm run model-check` (tools/model-check.mjs through tools/lib/modelContract.mjs) and for the game's
 * model loader (src/view/models/modelSet.ts), which refuses a file that fails it and keeps the built-in
 * primitive model. The Python self-check printed in every ChatGPT prompt (design/models/build-prompts.mjs)
 * mirrors these rules: keep the two in step.
 *
 * Pure and browser-safe: takes bytes (Uint8Array), returns failures + stats. No dependencies, no Node APIs.
 */

/** Material whose parts must sit on the front (+Z) of a character (catches a model built facing -Z). */
export const FRONT = { hero: "heroIris", imp: "glow", wisp: "glow", brute: "glow", gunner: "glow", dummy: "target" };

const isNothing = (n) => /^Nothing\b/.test(n.holds);
const isAnchor = (m, n) => isNothing(n) && !m.nodes.some((c) => c.parent === n.name);

const ascii = (bytes, from, to) => String.fromCharCode(...bytes.subarray(from, to));

/** Parses the JSON chunk of a GLB; throws on anything that is not a glTF 2.0 binary. */
export function readGlbJson(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b.length < 20 || ascii(b, 0, 4) !== "glTF") throw new Error("not a .glb (bad magic)");
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (dv.getUint32(4, true) !== 2) throw new Error("not glTF 2.0");
  const jlen = dv.getUint32(12, true);
  if (ascii(b, 16, 20) !== "JSON") throw new Error("first chunk is not JSON");
  if (20 + jlen > b.length) throw new Error("JSON chunk runs past the end of the file");
  const json = JSON.parse(new TextDecoder().decode(b.subarray(20, 20 + jlen)));
  if (json === null || typeof json !== "object" || Array.isArray(json)) throw new Error("JSON chunk is not an object");
  return json;
}

/**
 * @param {Uint8Array} buf the .glb bytes
 * @param {object} model the contract entry
 * @returns {{ failures: string[], stats: { triangles: number, materials: number, min: number[], max: number[] } }}
 */
export function checkModel(buf, model, tol = 0.01) {
  const bad = [];
  const need = (ok, msg) => { if (!ok) bad.push(msg); };
  let g;
  try {
    g = readGlbJson(buf);
  } catch (e) {
    return { failures: [String(e?.message ?? e)], stats: { triangles: 0, materials: 0, min: [0, 0, 0], max: [0, 0, 0] } };
  }
  try {
    return { failures: bad, stats: checkJson(g, model, tol, need, bad) };
  } catch (e) {
    // a structurally broken file (a node index out of range, a missing mesh) must fail, not throw
    bad.push(`malformed glTF: ${String(e?.message ?? e)}`);
    return { failures: bad, stats: { triangles: 0, materials: 0, min: [0, 0, 0], max: [0, 0, 0] } };
  }
}

function checkJson(g, model, tol, need, bad) {
  need(!(g.extensionsUsed?.length) && !(g.extensionsRequired?.length), "uses glTF extensions (none allowed)");
  for (const k of ["animations", "skins", "cameras", "textures", "images", "samplers"]) need(!(g[k]?.length), `file has ${k} (not allowed)`);
  need((g.scenes ?? []).length === 1, "exactly one scene");
  const nodes = Array.isArray(g.nodes) ? g.nodes : [];
  const name = (i) => nodes[i]?.name ?? `#${i}`;
  const par = new Map();
  nodes.forEach((n, i) => (n.children ?? []).forEach((c) => {
    if (!Number.isInteger(c) || c < 0 || c >= nodes.length) throw new Error(`${name(i)}: child ${c} out of range`);
    if (par.has(c)) throw new Error(`${name(c)} has two parents`);
    par.set(c, i);
  }));
  const roots = nodes.map((_, i) => i).filter((i) => !par.has(i)).map(name).sort();
  const wantRoots = model.nodes.filter((n) => n.parent === null).map((n) => n.name).sort();
  need(JSON.stringify(roots) === JSON.stringify(wantRoots), `root nodes are ${JSON.stringify(roots)}, expected ${JSON.stringify(wantRoots)}`);
  const world = new Map();
  const wpos = (i, depth = 0) => {
    if (world.has(i)) return world.get(i);
    if (depth > nodes.length) throw new Error("node cycle");
    const t = nodes[i].translation ?? [0, 0, 0];
    const p = par.has(i) ? wpos(par.get(i), depth + 1) : [0, 0, 0];
    const w = [p[0] + t[0], p[1] + t[1], p[2] + t[2]];
    world.set(i, w);
    return w;
  };
  nodes.forEach((n, i) => {
    need(!n.matrix, `${name(i)}: uses a matrix (translation only)`);
    const r = n.rotation ?? [0, 0, 0, 1];
    need(r.every((a, k) => Math.abs(a - [0, 0, 0, 1][k]) < 1e-4), `${name(i)}: has a rotation (bake it into the vertices)`);
    need((n.scale ?? [1, 1, 1]).every((a) => Math.abs(a - 1) < 1e-4), `${name(i)}: has a scale (bake it into the vertices)`);
    need(!String(name(i)).endsWith("__placeholder"), `${name(i)}: placeholder left in`);
    const t = n.translation ?? [0, 0, 0];
    need(Array.isArray(t) && t.length === 3 && t.every(Number.isFinite), `${name(i)}: translation must be 3 finite numbers`);
  });
  const idx = new Map(nodes.map((_, i) => [name(i), i]));
  need(idx.size === nodes.length, "node names must be unique");
  for (const n of model.nodes) {
    const i = idx.get(n.name);
    if (i === undefined) { bad.push(`missing node ${n.name}`); continue; }
    const gp = par.has(i) ? name(par.get(i)) : null;
    need(gp === n.parent, `${n.name}: parent is ${gp}, expected ${n.parent}`);
    const t = nodes[i].translation ?? [0, 0, 0];
    need(t.every((a, k) => Math.abs(a - n.t[k]) <= tol), `${n.name}: translation ${JSON.stringify(t.map((x) => +x.toFixed(3)))}, expected ${JSON.stringify(n.t)}`);
    if (isNothing(n)) need(nodes[i].mesh === undefined, `${n.name} must not hold a mesh`);
    if (isAnchor(model, n)) need(!(nodes[i].children?.length), `${n.name} is an anchor: no children`);
  }
  const mats = (g.materials ?? []).map((m) => m.name);
  const allowed = model.materials.map((m) => m.name);
  need(mats.length <= model.maxMaterials, `${mats.length} materials, limit ${model.maxMaterials}`);
  for (const m of mats) need(allowed.includes(m), `material '${m}' is not one of ${JSON.stringify(allowed)}`);
  const acc = g.accessors ?? [];
  let tris = 0;
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  const front = [];
  nodes.forEach((n, i) => {
    if (n.mesh === undefined) return;
    const mesh = g.meshes?.[n.mesh];
    if (!mesh) throw new Error(`${name(i)}: mesh ${n.mesh} does not exist`);
    for (const p of mesh.primitives ?? []) {
      const a = p.attributes ?? {};
      need((p.mode ?? 4) === 4, `${name(i)}: primitive is not TRIANGLES`);
      need(p.material !== undefined, `${name(i)}: primitive has no material`);
      need(a.NORMAL !== undefined, `${name(i)}: primitive has no NORMAL`);
      need(a.COLOR_0 === undefined, `${name(i)}: vertex colours (use the named materials instead)`);
      const pa = acc[a.POSITION];
      if (!pa?.min || !pa?.max) { bad.push(`${name(i)}: POSITION accessor needs min/max`); continue; }
      tris += Math.floor((p.indices !== undefined ? (acc[p.indices]?.count ?? 0) : pa.count) / 3);
      const w = wpos(i);
      for (let k = 0; k < 3; k++) {
        lo[k] = Math.min(lo[k], pa.min[k] + w[k]);
        hi[k] = Math.max(hi[k], pa.max[k] + w[k]);
      }
      if (FRONT[model.id] && p.material !== undefined && mats[p.material] === FRONT[model.id]) front.push((pa.min[2] + pa.max[2]) / 2 + w[2]);
    }
  });
  need(tris <= model.maxTriangles, `${tris} triangles, limit ${model.maxTriangles}`);
  const b = model.bounds;
  if (Number.isFinite(lo[1])) {
    need(b.minY[0] <= lo[1] && lo[1] <= b.minY[1], `lowest point y = ${lo[1].toFixed(3)}, expected between ${JSON.stringify(b.minY)}`);
    need(b.maxY[0] <= hi[1] && hi[1] <= b.maxY[1], `highest point y = ${hi[1].toFixed(3)}, expected between ${JSON.stringify(b.maxY)}`);
    need(Math.max(-lo[0], hi[0]) <= b.halfWidthX, `x spans ${lo[0].toFixed(2)}..${hi[0].toFixed(2)}, limit +-${b.halfWidthX}`);
    need(Math.max(-lo[2], hi[2]) <= b.halfDepthZ, `z spans ${lo[2].toFixed(2)}..${hi[2].toFixed(2)}, limit +-${b.halfDepthZ}`);
  } else {
    bad.push("no meshes");
  }
  if (FRONT[model.id]) need(front.length > 0 && Math.min(...front) > 0, `the '${FRONT[model.id]}' parts must be on the FRONT (+Z) of the model; is it facing -Z?`);
  return { triangles: tris, materials: mats.length, min: lo, max: hi };
}
