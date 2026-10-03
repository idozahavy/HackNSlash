import type { AbstractMesh, Material, StandardMaterial, TransformNode } from "@babylonjs/core";
import { hex, type Stage } from "../../stage";
import { meshFromParts, partNodes } from "../../models/modelMeshes";
import type { ModelData, ModelPart, V3 } from "../../models/rebase";
import { modelSkinPart, rigGlow } from "./kit";

export interface EnemyModelOpts {
  /** Contract node -> the rig's node of that name (the contract's root is the rig's `facing` node). */
  nodes: Readonly<Record<string, TransformNode>>;
  /** The rig's own emissive material for a glow-finish part hanging from `node` (eyes, visor, halo, emblem). */
  glow(node: string, material: string): StandardMaterial;
  /** Nodes whose skin casts no shadow (the same as the primitive rig: thin limbs, tails). */
  noShadow?: ReadonlySet<string>;
}

/**
 * An enemy's parts from its .glb (design/models/README.md), built the way the primitive rigs are:
 * per node, every skin material (body / dark / horn / mask ...) merged into ONE vertex-coloured mesh drawn as an
 * instance of the kind's per-look source in the shared skin (kit.ts: the same node order for every rig, so the
 * n-th part is always the same geometry), and each glow material as its own mesh in the rig's emissive material.
 * body / dark / horn take the look's enemy palette; other materials (the wisp's mask) keep the file's colour.
 * Must run inside the rig's build (after EnemyRig's constructor opened it). Returns the meshes per node.
 */
export function buildEnemyModel(stage: Stage, model: ModelData, o: EnemyModelOpts): Map<string, AbstractMesh[]> {
  const e = stage.look.enemy;
  const palette: Record<string, string> = { body: e.body, dark: e.dark, horn: e.horn };
  const colors = new Map<string, V3>();
  const colorOf = (p: ModelPart): V3 => {
    let c = colors.get(p.material);
    if (!c) {
      const look = palette[p.material];
      const k = look ? hex(look) : null;
      c = k ? [k.r, k.g, k.b] : model.materials.get(p.material)!.color;
      colors.set(p.material, c);
    }
    return c;
  };
  const out = new Map<string, AbstractMesh[]>();
  for (const name of partNodes(model)) {
    const parent = o.nodes[name];
    if (!parent) continue;
    const parts = model.parts.filter((p) => p.node === name);
    const skin = parts.filter((p) => !model.materials.get(p.material)!.glow);
    const list: AbstractMesh[] = [];
    if (skin.length) {
      list.push(modelSkinPart(stage, name, parent, () => meshFromParts(stage.scene, name, skin, colorOf), { shadow: !o.noShadow?.has(name) }));
    }
    for (const p of parts) {
      if (!model.materials.get(p.material)!.glow) continue;
      const m = meshFromParts(stage.scene, `${name}_${p.material}`, [p]);
      m.parent = parent;
      const mat = o.glow(name, p.material);
      m.material = mat as Material;
      rigGlow(stage, m, mat); // idle: drawn through the kind's shared copy (kit.ts rigGlow); a model's glow part casts no shadow
      list.push(m);
    }
    out.set(name, list);
  }
  return out;
}
