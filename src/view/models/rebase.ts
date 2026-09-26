import { readAccessor, type Glb, type GltfNode } from "./glb";
import type { Contract, ContractModel } from "./modelCheck.mjs";

/**
 * Re-basing a contract model (design/models/README.md) into the game's space. Pure (no Babylon).
 *
 * glTF is right-handed with the character's right at -X; the game is left-handed with the right at +X. The
 * glTF loader would hang the file under a "__root__" node that mirrors X, and every node below it would keep a
 * mirrored frame the game's pose code must not drive. Instead the mirror is baked into the vertices here: each
 * mesh is moved into the frame of its joint (the nearest contract node above it: every node is
 * translation-only, so that is a sum of translations), x is negated on positions and normals, and the parts are
 * merged per joint and material. The game then builds its own meshes from these arrays under its own joint
 * nodes (hero: the same nodes the pose system drives).
 *
 * Winding: glTF front faces turn counter-clockwise seen from outside; Babylon's (left-handed, default material)
 * turn clockwise. A mirror reverses the turn, so the mirrored triangles keep glTF's index order and come out
 * front-facing (tests/models-load.test.ts checks this against Babylon's own face normals).
 */

export type V3 = [number, number, number];

/** One joint's geometry in one material, in game space, relative to the joint node's origin. */
export interface ModelPart {
  /** Contract node the part hangs from (its joint): the game parents the mesh to its node of that name. */
  node: string;
  /** Material name (one of the contract's for this model). */
  material: string;
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
}

export interface ModelMaterial {
  name: string;
  /** Base colour, sRGB 0..1 (the file stores it linear), and as "#rrggbb". */
  color: V3;
  hex: string;
  /** Shading class: matte | satin | gloss | metal (from the file's metallic / roughness), or glow (driven emissive). */
  finish: string;
  /** A glow material (contract finish "glow"): the game drives its colour and intensity. */
  glow: boolean;
}

/** A model ready to build in any look: plain arrays, no scene objects. */
export interface ModelData {
  id: string;
  /** Merged per (joint, material), in contract node order, then contract material order. */
  parts: ModelPart[];
  materials: Map<string, ModelMaterial>;
  /** Every contract node's translation as the file has it, in game space (x mirrored), relative to its parent. */
  local: Map<string, V3>;
  triangles: number;
}

const linearToSrgb = (c: number) => {
  const v = Math.min(1, Math.max(0, c));
  return v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
};
const hex2 = (v: number) => Math.round(v * 255).toString(16).padStart(2, "0");

/** The finish a material's metallic / roughness is closest to (glow materials are named by the contract). */
function finishOf(contract: Contract, metallic: number, roughness: number): string {
  let best = "satin", d = Infinity;
  for (const [name, f] of Object.entries(contract.finishes)) {
    if (f.emissive) continue;
    const e = Math.abs(f.metallic - metallic) * 2 + Math.abs(f.roughness - roughness);
    if (e < d) { d = e; best = name; }
  }
  return best;
}

/**
 * Builds the game-space parts of a file that already PASSED the contract check (modelCheck.mjs): the check is
 * what guarantees translation-only nodes, the contract skeleton and the material names. Throws on data the
 * check does not cover (index out of range, non-finite vertices, missing arrays).
 */
export function rebase(g: Glb, model: ContractModel, contract: Contract): ModelData {
  const nodes: GltfNode[] = g.json.nodes ?? [];
  const parent = new Map<number, number>();
  nodes.forEach((n, i) => (n.children ?? []).forEach((c) => parent.set(c, i)));
  const contractNames = new Set(model.nodes.map((n) => n.name));
  const fileMats = g.json.materials ?? [];
  const byName = new Map(model.materials.map((m) => [m.name, m]));
  const materials = new Map<string, ModelMaterial>();
  for (const fm of fileMats) {
    const name = fm.name ?? "";
    const cm = byName.get(name);
    if (!cm) throw new Error(`material '${name}' is not in the contract`);
    const pbr = fm.pbrMetallicRoughness ?? {};
    const bc = pbr.baseColorFactor ?? [1, 1, 1, 1];
    const color: V3 = [linearToSrgb(bc[0] ?? 1), linearToSrgb(bc[1] ?? 1), linearToSrgb(bc[2] ?? 1)];
    const glow = contract.finishes[cm.finish]?.emissive === true;
    materials.set(name, {
      name,
      color,
      hex: "#" + color.map(hex2).join(""),
      finish: glow ? cm.finish : finishOf(contract, pbr.metallicFactor ?? 1, pbr.roughnessFactor ?? 1),
      glow,
    });
  }

  // geometry per joint and material, gathered in file order and merged below in contract order
  const gathered = new Map<string, { pos: Float32Array[]; nrm: Float32Array[]; idx: Uint32Array[] }>();
  let triangles = 0;
  // the check bounds the triangles, not the vertices: a triangle list never needs more than 3 per triangle, so
  // anything past that is refused before it is allocated (a small file must not make us allocate hundreds of MB)
  let vertsLeft = 3 * model.maxTriangles;
  nodes.forEach((n, i) => {
    if (n.mesh === undefined) return;
    // up to the joint: the offset of this mesh's frame inside the joint's frame (translation-only nodes)
    let j = i, depth = 0;
    const off: V3 = [0, 0, 0];
    while (!contractNames.has(nodes[j]!.name ?? "")) {
      const t = nodes[j]!.translation ?? [0, 0, 0];
      off[0] += t[0]!; off[1] += t[1]!; off[2] += t[2]!;
      const p = parent.get(j);
      if (p === undefined || ++depth > nodes.length) throw new Error(`mesh node ${n.name ?? i} is not under a contract node`);
      j = p;
    }
    const joint = nodes[j]!.name!;
    const mesh = g.json.meshes?.[n.mesh];
    if (!mesh) throw new Error(`mesh ${n.mesh} does not exist`);
    for (const prim of mesh.primitives ?? []) {
      const at = prim.attributes ?? {};
      if (at.POSITION === undefined || at.NORMAL === undefined) throw new Error(`${n.name ?? i}: a primitive without POSITION or NORMAL`);
      const P = readAccessor(g, at.POSITION, "VEC3", vertsLeft), N = readAccessor(g, at.NORMAL, "VEC3", vertsLeft);
      if (N.count !== P.count) throw new Error(`${n.name ?? i}: NORMAL and POSITION counts differ`);
      const count = P.count;
      vertsLeft -= count;
      let idx: Uint32Array;
      if (prim.indices !== undefined) idx = readAccessor(g, prim.indices, "SCALAR", 3 * model.maxTriangles).data as Uint32Array;
      else idx = Uint32Array.from({ length: count }, (_, k) => k);
      if (idx.length % 3 !== 0) throw new Error(`${n.name ?? i}: index count is not a multiple of 3`);
      for (let k = 0; k < idx.length; k++) if (idx[k]! >= count) throw new Error(`${n.name ?? i}: index ${idx[k]} past the ${count} vertices`);
      const pos = new Float32Array(count * 3), nrm = new Float32Array(count * 3);
      const ps = P.data, ns = N.data;
      for (let v = 0; v < count; v++) {
        const x = ps[v * 3]!, y = ps[v * 3 + 1]!, z = ps[v * 3 + 2]!;
        let nx = ns[v * 3]!, ny = ns[v * 3 + 1]!, nz = ns[v * 3 + 2]!;
        if (!Number.isFinite(x + y + z + nx + ny + nz)) throw new Error(`${n.name ?? i}: a vertex is not a finite number`);
        const l = Math.hypot(nx, ny, nz);
        if (l > 1e-8) { nx /= l; ny /= l; nz /= l; } else { nx = 0; ny = 1; nz = 0; }
        // the mirror: game x = -(file x)
        pos[v * 3] = -(x + off[0]);
        pos[v * 3 + 1] = y + off[1];
        pos[v * 3 + 2] = z + off[2];
        nrm[v * 3] = -nx;
        nrm[v * 3 + 1] = ny;
        nrm[v * 3 + 2] = nz;
      }
      const matName = fileMats[prim.material ?? -1]?.name;
      if (matName === undefined) throw new Error(`${n.name ?? i}: a primitive without a material`);
      const key = joint + "\u0000" + matName;
      let gr = gathered.get(key);
      if (!gr) gathered.set(key, (gr = { pos: [], nrm: [], idx: [] }));
      gr.pos.push(pos);
      gr.nrm.push(nrm);
      gr.idx.push(idx);
      triangles += idx.length / 3;
    }
  });

  const parts: ModelPart[] = [];
  for (const cn of model.nodes) {
    for (const cm of model.materials) {
      const gr = gathered.get(cn.name + "\u0000" + cm.name);
      if (gr) parts.push(merge(cn.name, cm.name, gr));
    }
  }
  const local = new Map<string, V3>();
  for (const cn of model.nodes) {
    const n = nodes.find((x) => x.name === cn.name);
    const t = n?.translation ?? [0, 0, 0];
    local.set(cn.name, [-(t[0] ?? 0), t[1] ?? 0, t[2] ?? 0]);
  }
  return { id: model.id, parts, materials, local, triangles };
}

function merge(node: string, material: string, g: { pos: Float32Array[]; nrm: Float32Array[]; idx: Uint32Array[] }): ModelPart {
  const nv = g.pos.reduce((s, p) => s + p.length, 0);
  const ni = g.idx.reduce((s, p) => s + p.length, 0);
  const positions = new Float32Array(nv), normals = new Float32Array(nv), indices = new Uint32Array(ni);
  let vo = 0, io = 0;
  g.pos.forEach((p, k) => {
    positions.set(p, vo);
    normals.set(g.nrm[k]!, vo);
    const idx = g.idx[k]!, base = vo / 3;
    for (let i = 0; i < idx.length; i++) indices[io + i] = idx[i]! + base;
    vo += p.length;
    io += idx.length;
  });
  return { node, material, positions, normals, indices };
}

/** The part mirrored across the joint's x (the left hand's pistol from the right hand's): winding kept front-facing. */
export function mirrorPart(p: ModelPart): ModelPart {
  const positions = p.positions.slice(), normals = p.normals.slice(), indices = p.indices.slice();
  for (let i = 0; i < positions.length; i += 3) {
    positions[i] = -positions[i]!;
    normals[i] = -normals[i]!;
  }
  // a mirror reverses every triangle's turn: swap two corners to keep the front face in front
  for (let i = 0; i < indices.length; i += 3) {
    const t = indices[i + 1]!;
    indices[i + 1] = indices[i + 2]!;
    indices[i + 2] = t;
  }
  return { ...p, positions, normals, indices };
}
