import { Color3, Mesh, StandardMaterial, VertexData, type TransformNode } from "@babylonjs/core";
import { layOnGround } from "../groundFx";
import type { Stage } from "../stage";

/**
 * The shared blob material, per look root: a look switch disposes the root with its materials
 * (Stage.applyLook), so a material cached per stage outlived its look and every blob built afterwards
 * got a disposed material (no contact shadows after switching the arena look).
 */
const mats = new WeakMap<TransformNode, StandardMaterial>();
const SEG = 20;

/**
 * Blob shadow: a soft dark disc on the floor under a body, smaller and fainter the higher the body
 * is (the classic action-game altitude cue: airborne states would otherwise read as standing).
 * The softness is vertex alpha (dark centre, a mid ring, a clear rim), so no texture is needed.
 * One mesh per body, one shared material per look.
 */
export function makeBlob(stage: Stage, name: string): Mesh {
  let mat = mats.get(stage.root);
  if (!mat) {
    mat = new StandardMaterial("blobM", stage.scene);
    mat.diffuseColor = Color3.Black();
    mat.specularColor = Color3.Black();
    mat.emissiveColor = Color3.Black();
    mat.disableLighting = true;
    mat.alpha = 0.85;
    mat.backFaceCulling = false;
    mats.set(stage.root, mat);
  }
  const pos: number[] = [0, 0, 0], col: number[] = [0, 0, 0, 1], idx: number[] = [];
  for (const [r, a] of [[0.6, 0.85], [1, 0]] as const) {
    for (let i = 0; i < SEG; i++) {
      const t = (i / SEG) * Math.PI * 2;
      pos.push(Math.cos(t) * r, 0, Math.sin(t) * r);
      col.push(0, 0, 0, a);
    }
  }
  for (let i = 0; i < SEG; i++) {
    const a = 1 + i, b = 1 + ((i + 1) % SEG), c = 1 + SEG + i, d = 1 + SEG + ((i + 1) % SEG);
    idx.push(0, b, a, a, b, d, a, d, c);
  }
  const vd = new VertexData();
  vd.positions = pos;
  vd.colors = col;
  vd.normals = pos.map((_, i) => (i % 3 === 1 ? 1 : 0)); // straight up (the material expects normals)
  vd.indices = idx;
  const m = new Mesh(name, stage.scene);
  vd.applyToMesh(m, false);
  m.hasVertexAlpha = true;
  m.material = mat;
  m.parent = stage.root;
  m.isPickable = false;
  stage.noGlow(m);
  grounds.set(m, stage);
  return m;
}

/** The stage each blob belongs to (its floor API: the arena's flat floor or the field's terrain). */
const grounds = new WeakMap<Mesh, Stage>();

/**
 * Puts a blob on the floor under a body whose feet are at (x, y, z), `radius` m wide on the ground,
 * smaller and fainter the higher the body is above that floor; tilted to a slope (Opus pass: it sat at
 * world y = 0, buried in the field's hills).
 * @param fade extra 0..1 visibility (dying bodies fade their shadow with them)
 */
export function placeBlob(m: Mesh, x: number, z: number, y: number, radius: number, fade = 1): void {
  const stage = grounds.get(m);
  const floor = stage ? layOnGround(m, stage.ground, x, y, z, 0.03) : 0;
  if (!stage) m.position.set(x, 0.03, z);
  const height = y - floor;
  const k = Math.max(0, 1 - Math.max(0, height) / 8);
  m.scaling.setAll(radius * (0.6 + 0.4 * k));
  m.visibility = (0.5 + 0.5 * k) * fade;
  m.setEnabled(fade > 0.01);
}
