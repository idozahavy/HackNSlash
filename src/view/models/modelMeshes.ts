import { Mesh, VertexData, type AbstractMesh, type Material, type Scene, type StandardMaterial, type TransformNode } from "@babylonjs/core";
import type { Stage } from "../stage";
import { mirrorPart, type ModelData, type ModelMaterial, type ModelPart, type V3 } from "./rebase";

/**
 * Babylon meshes and materials from a loaded model (src/view/models/rebase.ts): the rigs call these instead of
 * MeshBuilder when their model file is present. Everything is built per look under the rig's own nodes (the
 * look root owns it), from the ModelData arrays that live outside any scene.
 */

/** Which file material each vertex range of a merged vertex-coloured mesh came from (tools: tools/charlight-check.mjs). */
export interface PartRanges {
  parts: { material: string; v0: number; v1: number }[];
}

/** One mesh from parts already in game space: one draw. `color` paints a vertex colour per part (enemy skins). */
export function meshFromParts(scene: Scene, name: string, parts: readonly ModelPart[], color?: (p: ModelPart) => V3): Mesh {
  let nv = 0, ni = 0;
  for (const p of parts) { nv += p.positions.length; ni += p.indices.length; }
  const positions = new Float32Array(nv), normals = new Float32Array(nv), indices = new Uint32Array(ni);
  const colors = color ? new Float32Array((nv / 3) * 4) : null;
  const ranges: PartRanges = { parts: [] };
  let vo = 0, io = 0;
  for (const p of parts) {
    positions.set(p.positions, vo);
    normals.set(p.normals, vo);
    const base = vo / 3;
    for (let i = 0; i < p.indices.length; i++) indices[io + i] = p.indices[i]! + base;
    if (colors && color) {
      const c = color(p);
      for (let v = base; v < base + p.positions.length / 3; v++) colors.set([c[0], c[1], c[2], 1], v * 4);
      ranges.parts.push({ material: p.material, v0: base, v1: base + p.positions.length / 3 });
    }
    vo += p.positions.length;
    io += p.indices.length;
  }
  const vd = new VertexData();
  vd.positions = positions;
  vd.normals = normals;
  vd.indices = indices;
  if (colors) vd.colors = colors;
  const m = new Mesh(name, scene);
  vd.applyToMesh(m, false);
  m.isPickable = false;
  if (colors) m.metadata = ranges;
  return m;
}

/** Game shading per finish (Stage.mat options): the file's metallic / roughness picked the finish. */
export function finishOpts(finish: string): { spec: number; power: number; rimScale?: number } {
  switch (finish) {
    case "metal": return { spec: 0.85, power: 100, rimScale: 0.45 };
    case "gloss": return { spec: 0.45, power: 80 };
    case "satin": return { spec: 0.18, power: 40 };
    default: return { spec: 0, power: 48 };
  }
}

/**
 * Game materials for a model's named materials: lit ones in the file's colour with the look's rim (Stage.mat),
 * glow ones from `glow` (the rig's driven emissive material). Only the materials the parts use (on `nodes`,
 * when given) are made.
 */
export function modelMaterials(stage: Stage, prefix: string, model: ModelData, glow: (m: ModelMaterial) => StandardMaterial, nodes?: readonly string[]): Map<string, StandardMaterial> {
  const out = new Map<string, StandardMaterial>();
  for (const p of model.parts) {
    if (out.has(p.material) || (nodes && !nodes.includes(p.node))) continue;
    const m = model.materials.get(p.material)!;
    out.set(m.name, m.glow ? glow(m) : stage.mat(`${prefix}_${m.name}`, m.hex, finishOpts(m.finish)));
  }
  return out;
}

export interface ModelMeshOpts {
  /** Ink outline (default: lit parts yes, glow parts no). */
  outline?: (m: ModelMaterial) => boolean;
  /** Shadow caster (default: lit parts yes, glow parts no). */
  shadow?: (m: ModelMaterial) => boolean;
  /** Mirror across the node's x (the left hand's copy of a right-hand weapon). */
  mirror?: boolean;
}

/**
 * The meshes of the model's parts that hang from `node` (a contract node), one per material, parented to the
 * game node `parent`. Returns them in build order.
 */
export function nodeMeshes(stage: Stage, model: ModelData, node: string, parent: TransformNode, name: string, mats: ReadonlyMap<string, Material>, o: ModelMeshOpts = {}): AbstractMesh[] {
  const out: AbstractMesh[] = [];
  for (const p of model.parts) {
    if (p.node !== node) continue;
    const info = model.materials.get(p.material)!;
    const m = meshFromParts(stage.scene, `${name}_${p.material}`, [o.mirror ? mirrorPart(p) : p]);
    m.parent = parent;
    m.material = mats.get(p.material) ?? null;
    if (o.outline ? o.outline(info) : !info.glow) stage.outline(m);
    if (o.shadow ? o.shadow(info) : !info.glow) stage.caster(m);
    out.push(m);
  }
  return out;
}

/** The contract nodes that hold parts, in the model's part order (contract order). */
export function partNodes(model: ModelData): string[] {
  const out: string[] = [];
  for (const p of model.parts) if (out[out.length - 1] !== p.node && !out.includes(p.node)) out.push(p.node);
  return out;
}

/**
 * A contract anchor as the file has it (game space, relative to its parent node), if it lies within the
 * contract tolerance of where the code puts it; else the code's value. Validated files always pass (the
 * contract equals the code: tests/models-contract-sync.test.ts), so a failure here means the code moved.
 */
export function anchorAt(model: ModelData, name: string, code: Readonly<V3>, tol = 0.01): Readonly<V3> {
  const f = model.local.get(name);
  if (!f) return code;
  return Math.abs(f[0] - code[0]) <= tol && Math.abs(f[1] - code[1]) <= tol && Math.abs(f[2] - code[2]) <= tol ? f : code;
}
