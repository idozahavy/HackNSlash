import { Color3, MeshBuilder, Quaternion, TransformNode, Vector3, type AbstractMesh, type StandardMaterial } from "@babylonjs/core";
import type { HitReaction, Vec3 } from "../../combat/types";
import type { Target } from "../../sim/actors";
import type { Stage } from "../stage";

const CENTER = 0.95; // pivot height for tumbling (mid-body)
const UP = new Vector3(0, 1, 0);

/** Recoil kick (rad/s) and tumble spin (rad/s) per reaction. */
const KICK: Record<HitReaction, { recoil: number; tumble: number }> = {
  flinch: { recoil: 3.2, tumble: 0 },
  knockback: { recoil: 5.5, tumble: 4 },
  launch: { recoil: 2.5, tumble: 9 },
  juggle: { recoil: 2, tumble: 5 },
  slam: { recoil: 3.5, tumble: -10 },
  stagger: { recoil: 4.5, tumble: 0 },
  grab: { recoil: 1.5, tumble: 0 },
};

/**
 * Straw training dummy on a post, with a painted target on the chest. Pure presentation of the
 * sim's Target: position interpolated between steps, facing from `yaw`, and hit reactions from
 * `hurt` (white flash on each new hit, recoil tilt away from the hit, tumbling while airborne,
 * lying when down, a wobble while staggered).
 */
export class DummyRig {
  readonly root: TransformNode;
  private readonly tilt: TransformNode;
  private readonly facing: TransformNode;
  /** This dummy's own lit materials; the hit flash drives their emissive colour. */
  private readonly mats: StandardMaterial[] = [];
  private seenHit: number;
  private flash = 0;
  private squash = 0;
  // recoil spring (angle about the lateral axis, top leans along hitDir)
  private recoil = 0;
  private recoilV = 0;
  // tumble while airborne, settle / lie down on the ground
  private tumble = 0;
  private tumbleV = 0;
  private lie = 0;
  private air = 0;
  private readonly hitDir = new Vector3(0, 0, 1);
  private readonly axis = new Vector3(1, 0, 0);
  private readonly q = new Quaternion();
  private readonly q2 = new Quaternion();
  private readonly v = new Vector3();
  private readonly v2 = new Vector3();

  constructor(stage: Stage, readonly target: Target) {
    const { scene, look } = stage;
    const root = (this.root = new TransformNode("dummy", scene));
    root.parent = stage.root;
    this.tilt = new TransformNode("dummyTilt", scene);
    this.tilt.parent = root;
    this.tilt.rotationQuaternion = Quaternion.Identity();
    this.facing = new TransformNode("dummyFacing", scene);
    this.facing.parent = this.tilt;
    this.facing.position.y = -CENTER;
    const wood = stage.mat("dummyWood", "#6b4a34"), straw = stage.mat("dummyStraw", "#c9a86a"), sash = stage.mat("dummySash", look.accent);
    for (const m of [wood, straw, sash]) {
      // the emissive fresnel multiplies the emissive colour; white on both sides keeps the flash even
      // (with the default black emissive this changes nothing outside a flash)
      const f = m.emissiveFresnelParameters;
      if (f) { f.leftColor = Color3.White(); f.rightColor = Color3.White(); }
      this.mats.push(m);
    }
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
    this.seenHit = target.hurt.lastHitFrame;
  }

  /** View-only hit (debug preview): same reaction as a sim hit, without touching the target. */
  kick(dir: Vec3, reaction: HitReaction, heavy: boolean): void {
    this.onHit(dir, reaction, heavy);
  }

  private onHit(dir: Vec3, reaction: HitReaction, heavy: boolean): void {
    this.flash = 1;
    this.squash = heavy ? 1 : 0.6;
    this.v.set(dir.x, 0, dir.z);
    if (this.v.lengthSquared() > 1e-6) this.hitDir.copyFrom(this.v.normalize());
    const k = KICK[reaction];
    this.recoilV += k.recoil * (heavy ? 1.25 : 1);
    this.tumbleV += k.tumble;
  }

  update(dt: number, t: number, alpha: number): void {
    const tg = this.target;
    this.root.setEnabled(tg.alive);
    if (!tg.alive) {
      // a respawned dummy starts upright and still
      this.recoil = this.recoilV = this.tumble = this.tumbleV = this.lie = this.air = this.flash = this.squash = 0;
      return;
    }
    const hurt = tg.hurt;
    if (hurt.lastHitFrame !== this.seenHit) {
      this.seenHit = hurt.lastHitFrame;
      if (hurt.lastHitFrame >= 0) this.onHit(hurt.dir, hurt.reaction ?? "flinch", hurt.reaction === "knockback" || hurt.reaction === "launch" || hurt.reaction === "slam");
    }
    Vector3.LerpToRef(tg.prevPos, tg.pos, alpha, this.root.position);
    this.facing.rotation.y = tg.yaw;

    // recoil: a stiff damped spring, so a hit snaps the top back and it wobbles home
    const acc = -170 * this.recoil - 13 * this.recoilV;
    this.recoilV += acc * dt;
    this.recoil = Math.max(-0.9, Math.min(0.9, this.recoil + this.recoilV * dt));
    // tumble while airborne; on the ground it settles to upright or to lying flat
    if (hurt.airborne) {
      this.tumble += this.tumbleV * dt;
      this.tumbleV *= Math.exp(-0.8 * dt);
    } else {
      const want = hurt.down ? Math.PI / 2 : 0;
      this.tumble = wrapAngle(this.tumble);
      this.tumble += (want - this.tumble) * (1 - Math.exp(-(hurt.down ? 16 : 10) * dt));
      this.tumbleV = 0;
    }
    this.lie += ((hurt.down && !hurt.airborne ? 1 : 0) - this.lie) * (1 - Math.exp(-14 * dt));
    const wobble = hurt.reaction === "stagger" && hurt.stun > 0 && !hurt.airborne ? Math.sin(t * 13) * 0.13 * Math.min(1, hurt.stun / 20) : 0;

    // lean axis: horizontal, perpendicular to the hit direction (positive angle tips the top along it)
    Vector3.CrossToRef(UP, this.hitDir, this.axis);
    Quaternion.RotationAxisToRef(this.axis, this.recoil + this.tumble, this.q);
    Quaternion.RotationAxisToRef(this.hitDir, wobble, this.q2);
    this.q2.multiplyToRef(this.q, this.tilt.rotationQuaternion!);
    // grounded: pivot at the base (a post rocking on its foot); airborne: spin about mid-body
    this.air += ((hurt.airborne ? 1 : 0) - this.air) * (1 - Math.exp(-12 * dt));
    const air = this.air;
    this.v2.set(0, CENTER, 0).rotateByQuaternionToRef(this.tilt.rotationQuaternion!, this.v);
    this.tilt.position.set(this.v.x * (1 - air), CENTER * air + this.v.y * (1 - air) + this.lie * 0.28, this.v.z * (1 - air));

    // hit flash and squash
    this.flash = Math.max(0, this.flash - dt / 0.14);
    this.squash = Math.max(0, this.squash - dt / 0.12);
    const s = this.squash * this.squash;
    this.facing.scaling.set(1 + s * 0.12, 1 - s * 0.1, 1 + s * 0.12);
    const on = this.flash > 0.01;
    // Flash through the materials' emissive, not mesh.renderOverlay: the overlay pass restores the
    // engine's blend state behind Babylon's cache and every additive effect drawn after it vanished.
    const k = on ? this.flash * this.flash * 0.9 : 0;
    for (const mat of this.mats) mat.emissiveColor.set(k, k * 0.95, k * 0.9);
  }
}

function wrapAngle(a: number): number {
  let d = a % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}
