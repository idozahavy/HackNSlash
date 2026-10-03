import { Color3, Color4, Mesh, MeshBuilder, Quaternion, TransformNode, Vector3, Vector4, VertexBuffer, type AbstractMesh, type InstancedMesh, type StandardMaterial } from "@babylonjs/core";
import { activeEnd, dangerFrame } from "../../../combat/moves/enemies";
import type { MoveDef } from "../../../combat/types";
import { hex, type Stage } from "../../stage";
import { aimQuatToRef, type V3 } from "../poses";
import { FLASH_BUFFER, InstanceFlashPlugin } from "./instanceFlash";
import { ThinCrowd, ThinSource, type ThinRig } from "./thinParts";

/**
 * Building blocks for the primitive enemy rigs.
 *
 * Draw calls: every part of one rig node shares one mesh. Pieces are baked with a vertex colour and
 * merged, so a limb with claws or a torso with pauldrons is a single mesh instead of one per primitive.
 * Skin parts are shared across rigs: per look, the first rig of a kind builds its merged part meshes as the
 * kind's part sources, every rig draws them with the kind's ONE shared skin material, so 18 imps are one draw
 * per part instead of 18. In the game (EnemyRig) every rig's part is a thin instance of its source
 * (thinParts.ts, PERF-015: one scene mesh per kind part, whatever the crowd); tools that build a rig's parts
 * without a rig (the model turntable) get InstancedMeshes (PERF-007). Each instance carries its rig's hit flash /
 * tint (InstanceFlashPlugin). Eyes and other glowing parts keep a per-rig material (telegraphs).
 */

/** Paints every vertex of `m` (a fresh MeshBuilder mesh, not parented) with one colour. */
export function paint<T extends Mesh>(m: T, color: string): T {
  const c = hex(color);
  const n = m.getTotalVertices();
  const data = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) data.set([c.r, c.g, c.b, 1], i * 4);
  m.setVerticesData(VertexBuffer.ColorKind, data);
  return m;
}

export interface PartOpts {
  outline?: boolean;
  shadow?: boolean;
  /**
   * A glow part (a rig's own emissive material) that the rig shows or hides itself (the wisp's orb): false keeps it out
   * of the shared idle glow mesh (thinParts.ts GlowSlot), which disables the rig's mesh while it is shared.
   */
  share?: boolean;
}

/** A rig's skin parts: thin instances (the game's rigs) or InstancedMeshes (tools), and their hit flash. */
export class RigSkin {
  /** The InstancedMesh parts of a build without a ThinRig (tools). */
  readonly parts: InstancedMesh[] = [];
  constructor(readonly thin: ThinRig | null) {}

  /** Writes the rig's hit flash (k) and tint into each of its skin parts. */
  setFlash(k: number, r: number, g: number, b: number): void {
    const t = this.thin;
    if (t) {
      t.flash[0] = k;
      t.flash[1] = r;
      t.flash[2] = g;
      t.flash[3] = b;
    }
    for (const p of this.parts) (p.instancedBuffers[FLASH_BUFFER] as Vector4).set(k, r, g, b);
  }
}

/** The rig being built (EnemyRig's constructor opens it; its subclass then calls part()). */
interface RigBuild {
  stage: Stage;
  kind: string;
  skin: StandardMaterial;
  /** Skin parts built so far: the n-th part() call of a kind is always the same geometry. */
  index: number;
  /** Glow parts built so far (the same order for every rig of a kind). */
  glowIndex: number;
  out: RigSkin;
}
let building: RigBuild | null = null;
/**
 * Per look (stage.root): the kind's shared skin, its InstancedMesh part sources (key "kind:n", under a disabled holder)
 * and its thin-instance crowd (sources drawn with their instances, under an enabled holder).
 */
interface LookParts {
  skins: Map<string, StandardMaterial>;
  sources: Map<string, Mesh>;
  proto: TransformNode;
  thin: ThinCrowd | null;
  thinHolder: TransformNode | null;
}
const perLook = new WeakMap<TransformNode, LookParts>();

function lookData(stage: Stage): LookParts {
  let d = perLook.get(stage.root);
  if (!d) {
    const proto = new TransformNode("enemyPartSources", stage.scene);
    proto.parent = stage.root;
    proto.setEnabled(false); // sources never draw themselves; their instances do
    perLook.set(stage.root, (d = { skins: new Map(), sources: new Map(), proto, thin: null, thinHolder: null }));
  }
  return d;
}

function thinCrowd(stage: Stage): { crowd: ThinCrowd; holder: TransformNode } {
  const d = lookData(stage);
  if (!d.thin || !d.thinHolder) {
    const holder = (d.thinHolder = new TransformNode("enemyThinParts", stage.scene));
    holder.parent = stage.root;
    d.thin = new ThinCrowd(stage.scene, holder);
  }
  return { crowd: d.thin, holder: d.thinHolder };
}

/**
 * The kind's lit vertex-colour skin for the current look, shared by all its rigs: white emissive through a
 * rim fresnel (edge = `rim`, centre black), no glow halo. Per-rig flash / tint arrive per instance.
 */
export function sharedSkin(stage: Stage, kind: string, rim: Color3): StandardMaterial {
  const d = lookData(stage);
  let m = d.skins.get(kind);
  if (!m) {
    m = stage.mat(kind + "Skin", "#ffffff", { spec: 0.15 });
    m.metadata = { noGlow: true };
    const f = m.emissiveFresnelParameters!;
    f.leftColor.copyFrom(rim);
    f.rightColor.set(0, 0, 0);
    f.power = 0.7;
    f.bias = 0;
    m.emissiveColor.set(1, 1, 1);
    new InstanceFlashPlugin(m);
    stage.chars.shade(m, "enemy"); // the look's enemy exposure lifts the dark palette past its own colour
    d.skins.set(kind, m);
  }
  return m;
}

/**
 * Opens a rig's build: its skin parts are collected into the returned RigSkin (to drive their flash). With `root`
 * (the game's rigs) the parts are thin instances drawn while `root` is enabled; without, InstancedMeshes (tools).
 */
export function beginRig(stage: Stage, kind: string, skin: StandardMaterial, root: TransformNode | null = null): RigSkin {
  const out = new RigSkin(root ? thinCrowd(stage).crowd.rig(root) : null);
  building = { stage, kind, skin, index: 0, glowIndex: 0, out };
  return out;
}

/**
 * Merges pieces (positioned in `parent`'s local space, unparented) into one mesh under `parent`.
 * Pieces must all have vertex colours (`paint`) or none. Parts in the building rig's shared skin become
 * instances of that part's source (see the note at the top): the returned mesh is then the shared source (thin
 * instances) or the rig's InstancedMesh.
 */
export function part(stage: Stage, name: string, parent: TransformNode, pieces: Mesh[], mat: StandardMaterial, o: PartOpts = {}): AbstractMesh {
  const b = building;
  if (b && b.stage === stage && mat === b.skin) return skinPart(b, name, parent, pieces, o);
  const m = pieces.length === 1 ? pieces[0]! : Mesh.MergeMeshes(pieces, true, true, undefined, false, false)!;
  m.name = name;
  m.parent = parent;
  m.material = mat;
  m.isPickable = false;
  if (o.shadow !== false) stage.caster(m);
  if (o.outline !== false) stage.outline(m);
  // rim-lit skins keep a white emissive for the fresnel; the glow layer would bloom it all white
  if ((mat.metadata as { noGlow?: boolean } | null)?.noGlow) stage.noGlow(m);
  if (b && b.stage === stage && o.share !== false) rigGlow(stage, m, mat, o.shadow !== false);
  return m;
}

/**
 * A glow mesh of the rig being built (its own unlit emissive material: eyes, visor, halo, emblem): while that material
 * shows its build colour, the rig draws it through the kind's shared thin-instance copy (thinParts.ts GlowSlot,
 * PERF-020). Lit materials and builds without a ThinRig (tools) are left alone. `shadow`: the part casts a shadow (the rig's
 * mesh is a caster): the shared copy casts it while the rig is drawn through it.
 */
export function rigGlow(stage: Stage, m: Mesh, mat: StandardMaterial, shadow = false): void {
  const b = building;
  const thin = b?.out.thin;
  if (!b || b.stage !== stage || !thin || !mat.disableLighting) return;
  const key = `${b.kind}:glow${b.glowIndex++}`;
  const { crowd, holder } = thinCrowd(stage);
  let src = crowd.sources.get(key);
  if (!src) {
    const s = m.clone(m.name + "Shared", holder, true);
    s.makeGeometryUnique(); // its thin-instance buffers live in its geometry: not in the rig mesh's
    s.material = mat.clone(mat.name + "Shared");
    s.position.setAll(0);
    s.rotationQuaternion = null;
    s.rotation.setAll(0);
    s.scaling.setAll(1);
    s.isPickable = false;
    stage.chars.mark(s); // a character, like the rig's mesh (unlit: the layer only keeps the world lights off it)
    if (shadow) stage.caster(s); // the n-th glow part of a kind casts in every rig or in none
    crowd.sources.set(key, (src = new ThinSource(s, false)));
  }
  thin.addGlow(src, m, mat);
}

/**
 * A skin part from an external model (enemy .glb, see ./modelParts.ts): like part() with the building rig's skin,
 * but `build` (one vertex-coloured mesh, already in the node's frame) only runs for the part's source, i.e. for
 * the first rig of the kind in a look; every rig draws an instance of it.
 */
export function modelSkinPart(stage: Stage, name: string, parent: TransformNode, build: () => Mesh, o: PartOpts = {}): AbstractMesh {
  const b = building;
  if (!b || b.stage !== stage) throw new Error(`modelSkinPart(${name}) outside a rig build`);
  return skinPart(b, name, parent, build, o);
}

/** The part's merged geometry in the kind's skin, for its source (built once per kind part and look). */
function sourceMesh(b: RigBuild, name: string, pieces: Mesh[] | (() => Mesh), o: PartOpts, holder: TransformNode): Mesh {
  const src = typeof pieces === "function" ? pieces() : pieces.length === 1 ? pieces[0]! : Mesh.MergeMeshes(pieces, true, true, undefined, false, false)!;
  src.name = name + "Src";
  src.parent = holder;
  src.material = b.skin;
  src.isPickable = false;
  if (o.outline !== false) b.stage.outline(src);
  b.stage.noGlow(src); // rim-lit skins keep a white emissive for the fresnel; the glow layer would bloom it all white
  b.stage.chars.mark(src); // instances take their lights from the source: the character light, not the arena's
  return src;
}

function skinPart(b: RigBuild, name: string, parent: TransformNode, pieces: Mesh[] | (() => Mesh), o: PartOpts): AbstractMesh {
  const key = `${b.kind}:${b.index++}`;
  const thin = b.out.thin;
  if (thin) {
    const { crowd, holder } = thinCrowd(b.stage);
    let src = crowd.sources.get(key);
    if (!src) {
      const m = sourceMesh(b, name, pieces, o, holder);
      if (o.shadow !== false) b.stage.caster(m); // the source casts every instance's shadow
      crowd.sources.set(key, (src = new ThinSource(m)));
    } else if (typeof pieces !== "function") {
      for (const p of pieces) p.dispose(); // same geometry as the source: the rig only needs its slot
    }
    thin.add(src, parent);
    return src.mesh;
  }
  const d = lookData(b.stage);
  let src = d.sources.get(key);
  if (!src) {
    src = sourceMesh(b, name, pieces, o, d.proto);
    src.registerInstancedBuffer(FLASH_BUFFER, 4);
    src.instancedBuffers[FLASH_BUFFER] = new Vector4(0, 0, 0, 0);
    d.sources.set(key, src);
  } else if (typeof pieces !== "function") {
    for (const p of pieces) p.dispose(); // same geometry as the source: the rig only needs the instance
  }
  const inst = src.createInstance(name);
  inst.parent = parent;
  inst.position.copyFrom(src.position);
  if (src.rotationQuaternion) inst.rotationQuaternion = src.rotationQuaternion.clone();
  else inst.rotation.copyFrom(src.rotation);
  inst.scaling.copyFrom(src.scaling);
  inst.isPickable = false;
  inst.instancedBuffers[FLASH_BUFFER] = new Vector4(0, 0, 0, 0); // its own vec4 (createInstance shares the source's)
  if (o.shadow !== false) b.stage.caster(inst);
  b.out.parts.push(inst);
  return inst;
}

const UPV = new Vector3(0, 1, 0);

/**
 * A capsule from `a` to `b` (radius `r`), for limbs baked with a bend (thigh + shin, upper arm +
 * forearm) that still merge into one mesh.
 */
export function bone(stage: Stage, a: V3, b: V3, r: number, color: string): Mesh {
  const d = new Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const len = d.length();
  const m = paint(MeshBuilder.CreateCapsule("bone", { height: len + r * 2, radius: r, tessellation: 8 }, stage.scene), color);
  m.position.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  m.rotationQuaternion = new Quaternion();
  Quaternion.FromUnitVectorsToRef(UPV, d.normalize(), m.rotationQuaternion);
  return m;
}

/** A cone from `a` pointing to `b` (claws, spikes, ears). */
export function spike(stage: Stage, a: V3, b: V3, r: number, color: string, flat = 1): Mesh {
  const d = new Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const len = d.length();
  const m = paint(MeshBuilder.CreateCylinder("spike", { diameterTop: 0, diameterBottom: r * 2, height: len, tessellation: 6 }, stage.scene), color);
  m.scaling.set(1, 1, flat);
  m.position.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  m.rotationQuaternion = new Quaternion();
  Quaternion.FromUnitVectorsToRef(UPV, d.normalize(), m.rotationQuaternion);
  return m;
}

/** Place a fresh primitive (local position / Euler rotation / scale) before merging. */
export function at<T extends Mesh>(m: T, pos: V3, rot: V3 = [0, 0, 0], scale: V3 = [1, 1, 1]): T {
  m.position.set(...pos);
  m.rotation.set(...rot);
  m.scaling.set(...scale);
  return m;
}

export function node(stage: Stage, name: string, parent: TransformNode, pos: V3 = [0, 0, 0]): TransformNode {
  const n = new TransformNode(name, stage.scene);
  n.parent = parent;
  n.position.set(...pos);
  return n;
}

const smoothstep = (t: number) => t * t * (3 - 2 * t);

/** Curve through [p, value] keys, smoothstep between them, held flat outside. */
export function K(p: number, keys: ReadonlyArray<readonly [number, number]>): number {
  const first = keys[0]!;
  if (p <= first[0]) return first[1];
  for (let i = 1; i < keys.length; i++) {
    const b = keys[i]!;
    if (p < b[0]) {
      const a = keys[i - 1]!;
      return a[1] + (b[1] - a[1]) * smoothstep((p - a[0]) / (b[0] - a[0]));
    }
  }
  return keys[keys.length - 1]![1];
}

/**
 * Position in a move from its frame data: 0..1 windup (to the first dangerous frame), 1..2 active
 * (fast-out, so the strike snaps in), 2..3 recovery. Retuning an enemy's frames keeps poses in sync.
 */
export function movePhase(m: MoveDef, f: number): number {
  const d = Math.max(1, dangerFrame(m));
  const e = Math.max(activeEnd(m), d + 1);
  if (f < d) return f / d;
  if (f < e) return 1 + (1 - Math.pow(1 - (f - d) / (e - d), 1.8));
  return 2 + Math.min(1, (f - e) / Math.max(1, m.frames - e));
}

/** Exponential approach, frame-rate independent. */
export const approach = (cur: number, want: number, rate: number, dt: number) => cur + (want - cur) * (1 - Math.exp(-rate * dt));

const tv = new Vector3(), tt = new Vector3(), tp = new Vector3(), tu = new Vector3(), tf = new Vector3(), tw = new Vector3(), te = new Vector3();
const tq = new Quaternion();

/**
 * Two-bone arm: aims `upper` (a node hanging straight down at rest, child of the space `target` and
 * `pole` are given in) so the hand of the chain reaches `target`, elbow pointing toward `pole`.
 * `elbow` bends about its local x (negative = the forearm folds toward the chest side, like the hero).
 */
export function reach(upper: TransformNode, elbow: TransformNode, l1: number, l2: number, target: Vector3, pole: V3): void {
  tv.copyFrom(target).subtractInPlace(upper.position);
  const d = Math.min(Math.max(tv.length(), Math.abs(l1 - l2) + 1e-3), l1 + l2 - 1e-3);
  tt.copyFrom(tv).normalize();
  const a = Math.acos(Math.min(1, Math.max(-1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d))));
  tp.set(...pole);
  tp.subtractInPlace(tt.scale(Vector3.Dot(tp, tt)));
  if (tp.lengthSquared() < 1e-6) tp.set(0, 0, -1);
  tp.normalize();
  tu.copyFrom(tt).scaleInPlace(Math.cos(a)).addInPlace(tp.scaleInPlace(Math.sin(a)));
  // forearm direction, and the side it bends toward, perpendicular to the upper arm
  tf.copyFrom(tt).scaleInPlace(d).subtractInPlace(tu.scale(l1)).normalize();
  tw.copyFrom(tf).subtractInPlace(tu.scale(Vector3.Dot(tf, tu)));
  if (tw.lengthSquared() < 1e-6) tw.set(0, 0, 1);
  tw.normalize();
  Vector3.CrossToRef(tw, tu, te); // local +x such that a negative x-bend folds toward tw
  upper.rotationQuaternion ??= new Quaternion();
  aimQuatToRef([tu.x, tu.y, tu.z], 0, [te.x, te.y, te.z], upper.rotationQuaternion);
  const inner = Math.acos(Math.min(1, Math.max(-1, (l1 * l1 + l2 * l2 - d * d) / (2 * l1 * l2))));
  elbow.rotationQuaternion ??= new Quaternion();
  Quaternion.RotationAxisToRef(Vector3.RightReadOnly, -(Math.PI - inner), tq);
  elbow.rotationQuaternion.copyFrom(tq);
}

export const WHITE4 = new Color4(1, 1, 1, 1);
