import { Color3, MeshBuilder, TransformNode, Vector3, type AbstractMesh, type Mesh, type Quaternion } from "@babylonjs/core";
import type { HitReaction, Vec3 } from "../../combat/types";
import type { Target } from "../../sim/actors";
import { makeBlob, placeBlob } from "../fx/blobShadow";
import { finishOpts, modelMaterials, nodeMeshes } from "../models/modelMeshes";
import type { Stage } from "../stage";
import { HitReact } from "./hitReact";

/** What the view needs from any target rig (dummy or enemy); rigs are pooled and re-bound by target id. */
export interface TargetRig {
  readonly root: TransformNode;
  /** Pool key: "dummy" or the enemy kind. */
  readonly kind: string;
  target: Target | null;
  /** Render stamp of the last frame the target was still in the world (stale rigs get released). */
  stamp: number;
  bind(target: Target): void;
  /** Released to the pool: hide anything that lives outside the rig root (beams parented to the stage). */
  unbind?(): void;
  update(dt: number, t: number, alpha: number): void;
  /** View-only hit (debug preview): same reaction as a sim hit, without touching the target. */
  kick(dir: Vec3, reaction: HitReaction, heavy: boolean): void;
  /** Gravity: pressed flat for a moment. */
  press(): void;
  /** Round 9 grapple: the held body is turned toward world rotation `q` by `k` (after update). */
  holdPose?(q: Quaternion, k: number): void;
  /** Mid-body point in world space (sparks, telegraph glints). */
  center(out: Vector3): Vector3;
  /** Held in a Gravity / Magnet well this frame (round 9): tinted `color` by `k` (0..1), tumbling. */
  caught?(k: number, color: Color3): void;
}

const CENTER = 0.95; // pivot height for tumbling (mid-body)

/** Straw training dummy on a post, with a painted target on the chest. Pure presentation of the sim's Target. */
export class DummyRig implements TargetRig {
  readonly kind = "dummy";
  readonly root: TransformNode;
  private readonly tilt: TransformNode;
  private readonly facing: TransformNode;
  private readonly react: HitReact;
  /** Altitude cue: a soft dark disc on the floor (a launched dummy leaves it behind, shrinking). */
  private readonly blob: Mesh;
  target: Target | null = null;
  stamp = 0;
  /** Round 11: held in a Gravity / Magnet well this frame (wells pull dummies now): tint strength and colour. */
  private caughtK = 0;
  private readonly caughtC = new Color3();

  constructor(stage: Stage) {
    const { scene, look } = stage;
    const root = (this.root = new TransformNode("dummy", scene));
    root.parent = stage.root;
    this.blob = makeBlob(stage, "dummyBlob");
    this.blob.setEnabled(false);
    this.tilt = new TransformNode("dummyTilt", scene);
    this.tilt.parent = root;
    this.facing = new TransformNode("dummyFacing", scene);
    this.facing.parent = this.tilt;
    const dm = stage.models.get("dummy");
    if (dm) {
      // dummy.glb: its parts under the facing node (it is one rigid prop); the sash takes the arena accent, the
      // target disc is the driven emissive, wood and straw keep the file's colours
      const target = stage.emissive("dummyBull", look.accent, 0.8);
      const mats = modelMaterials(stage, "dummy", dm, () => target);
      const sash = dm.materials.get("sash");
      if (sash && mats.has("sash")) mats.set("sash", stage.mat("dummy_sash", look.accent, finishOpts(sash.finish)));
      nodeMeshes(stage, dm, "dummy", this.facing, "dummy", mats);
      this.react = new HitReact(this.tilt, this.facing, CENTER, 0.28, [...mats.values()].filter((m) => m !== target));
      return;
    }
    const wood = stage.mat("dummyWood", "#6b4a34"), straw = stage.mat("dummyStraw", "#c9a86a"), sash = stage.mat("dummySash", look.accent);
    const add = <T extends AbstractMesh>(m: T, mat: typeof wood, pos: [number, number, number]): T => {
      m.parent = this.facing;
      m.material = mat;
      m.position.set(...pos);
      m.isPickable = false;
      stage.caster(m);
      stage.outline(m);
      return m;
    };
    add(MeshBuilder.CreateCylinder("post", { diameter: 0.14, height: 1.9, tessellation: 10 }, scene), wood, [0, 0.95, 0]);
    add(MeshBuilder.CreateCylinder("base", { diameterTop: 0.5, diameterBottom: 0.7, height: 0.14, tessellation: 16 }, scene), wood, [0, 0.07, 0]);
    add(MeshBuilder.CreateCapsule("body", { height: 0.9, radius: 0.3, tessellation: 12 }, scene), straw, [0, 1.15, 0]).scaling.z = 0.75;
    add(MeshBuilder.CreateCylinder("arms", { diameter: 0.12, height: 1.2, tessellation: 8 }, scene), wood, [0, 1.38, 0]).rotation.z = Math.PI / 2;
    add(MeshBuilder.CreateSphere("head", { diameter: 0.34, segments: 10 }, scene), straw, [0, 1.78, 0]);
    add(MeshBuilder.CreateTorus("sash", { diameter: 0.5, thickness: 0.06, tessellation: 18 }, scene), sash, [0, 0.95, 0]).scaling.z = 0.75;
    // painted target on the front (+z, the facing direction); a disc faces -z, so turn it around
    const bull = add(MeshBuilder.CreateDisc("target", { radius: 0.13, tessellation: 20 }, scene), stage.emissive("dummyBull", look.accent, 0.8), [0, 1.2, 0.23]);
    bull.rotation.y = Math.PI;
    this.react = new HitReact(this.tilt, this.facing, CENTER, 0.28, [wood, straw, sash]);
  }

  bind(target: Target): void {
    this.target = target;
    this.react.reset(target.hurt.lastHitFrame);
    this.root.setEnabled(true);
  }

  unbind(): void {
    this.blob.setEnabled(false);
  }

  kick(dir: Vec3, reaction: HitReaction, heavy: boolean): void {
    this.react.kick(dir, reaction, heavy);
  }

  press(): void {
    this.react.press();
  }

  /** Round 11: caught in a well: tinted and drifting like an enemy (an upright post in the clump read as untouched). */
  caught(k: number, color: Color3): void {
    this.caughtK = k;
    this.caughtC.copyFrom(color);
  }

  holdPose(q: Quaternion, k: number): void {
    this.react.holdPose(q, k);
  }

  center(out: Vector3): Vector3 {
    const t = this.target;
    return t ? out.set(t.pos.x, t.pos.y + t.height * 0.55, t.pos.z) : out.copyFrom(this.root.position);
  }

  update(dt: number, t: number, alpha: number): void {
    const tg = this.target;
    if (!tg) return;
    this.root.setEnabled(tg.alive);
    this.blob.setEnabled(tg.alive);
    if (!tg.alive) {
      this.react.reset(tg.hurt.lastHitFrame); // a respawned dummy starts upright and still
      return;
    }
    Vector3.LerpToRef(tg.prevPos, tg.pos, alpha, this.root.position);
    this.facing.rotation.y = tg.yaw;
    this.react.update(dt, t, tg.hurt);
    if (this.caughtK > 0) {
      const c = this.caughtC, k = this.caughtK * 0.45;
      this.react.tint(c.r * k, c.g * k, c.b * k);
      this.react.drift(2.2);
      this.caughtK = 0;
    }
    const r = this.root.position;
    placeBlob(this.blob, r.x, r.z, r.y, 0.5);
  }
}
