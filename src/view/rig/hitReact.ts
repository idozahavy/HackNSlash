import { Color3, Quaternion, Vector3, type StandardMaterial, type TransformNode } from "@babylonjs/core";
import { VICTIM } from "../../combat/reaction";
import type { HitReaction, HurtView, Vec3 } from "../../combat/types";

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
 * Hit reactions shared by every target rig (training dummy, enemies), all from the sim's HurtView:
 * a white flash on each new hit, a recoil spring that tips the body away from the hit, tumbling
 * while airborne, lying flat while down and rising again over the get-up frames, a wobble while
 * staggered. Drives two nodes: `tilt` (rotation + pivot) and `squash` (scale).
 *
 * Node layout the rig must use: root (feet) -> tilt -> squash (position.y = -center) -> body parts.
 */
export class HitReact {
  seenHit = -1;
  flash = 0;
  /** This frame's flash level (update) and flat tint (tint), for rigs that apply them per instance. */
  flashK = 0;
  tintR = 0;
  tintG = 0;
  tintB = 0;
  private squashK = 0;
  /** Gravity: 0..1 weight pressing the body flat, easing off. */
  private pressK = 0;
  private recoil = 0;
  private recoilV = 0;
  private tumble = 0;
  private tumbleV = 0;
  private lie = 0;
  private air = 0;
  /** Extra lie amount forced by the rig (death collapse), 0..1. */
  forceLie = 0;
  private readonly hitDir = new Vector3(0, 0, 1);
  private readonly axis = new Vector3(1, 0, 0);
  private readonly q = new Quaternion();
  private readonly q2 = new Quaternion();
  private readonly v = new Vector3();
  private readonly v2 = new Vector3();

  /**
   * @param center pivot height for tumbling (mid-body)
   * @param lieLift how far the lying body's axis sits above the floor
   * @param mats lit materials the flash drives through their emissive colour
   * @param rim optional rim-light colour: the silhouette edge glows with it (dark enemies stay readable
   *   on the dark plaza floor); the flash then whitens both the body and the rim
   */
  constructor(private readonly tilt: TransformNode, private readonly squash: TransformNode, private readonly center: number, private readonly lieLift: number, private readonly mats: readonly StandardMaterial[], private readonly rim: Color3 | null = null) {
    tilt.rotationQuaternion ??= Quaternion.Identity();
    squash.position.y = -center;
    // Flash through the materials' emissive, not mesh.renderOverlay: the overlay pass restores the
    // engine's blend state behind Babylon's cache and additive effects drawn after it vanished.
    // Emission = emissiveColor x mix(left, right, F) with Babylon's F = (bias + |n.v|)^power, which
    // is ~1 facing the camera: leftColor is the EDGE colour, rightColor the CENTRE colour.
    // Without a rim: emissive carries the flash, fresnel white on both sides keeps it even.
    // With a rim: emissive stays white and the fresnel colours carry both rim and flash; a power
    // below 1 keeps the rim near the silhouette.
    for (const m of mats) {
      const f = m.emissiveFresnelParameters;
      if (f) {
        f.leftColor.copyFrom(rim ?? Color3.White());
        f.rightColor.set(rim ? 0 : 1, rim ? 0 : 1, rim ? 0 : 1);
        if (rim) { f.power = 0.7; f.bias = 0; }
      }
      if (rim) m.emissiveColor.set(1, 1, 1);
    }
  }

  /** Adds a flat tint to the body (Ice slow) on top of this frame's flash. */
  tint(r: number, g: number, b: number): void {
    this.tintR += r;
    this.tintG += g;
    this.tintB += b;
    for (const m of this.mats) {
      if (this.rim) m.emissiveFresnelParameters?.rightColor.addInPlaceFromFloats(r, g, b);
      else m.emissiveColor.addInPlaceFromFloats(r, g, b);
    }
  }

  /** Back to upright and still (spawn, respawn, pool reuse). */
  reset(lastHitFrame: number): void {
    this.seenHit = lastHitFrame;
    this.recoil = this.recoilV = this.tumble = this.tumbleV = this.lie = this.air = this.flash = this.squashK = this.forceLie = this.pressK = 0;
  }

  /** A hit landed (sim hit or a view-only preview). */
  kick(dir: Vec3, reaction: HitReaction, heavy: boolean): void {
    this.flash = 1;
    this.squashK = heavy ? 1 : 0.6;
    this.v.set(dir.x, 0, dir.z);
    if (this.v.lengthSquared() > 1e-6) this.hitDir.copyFrom(this.v.normalize());
    const k = KICK[reaction];
    this.recoilV += k.recoil * (heavy ? 1.25 : 1);
    this.tumbleV += k.tumble;
  }

  /** Gravity crushed it: the body is pressed flat for a moment. */
  press(): void {
    this.pressK = 1;
  }

  /** Extra tumble spin (rad/s): a thrown body cartwheels through the air. */
  spin(rate: number): void {
    this.tumbleV += rate;
  }

  /** Keeps an airborne body tumbling at least `rate` rad/s (held in a Gravity / Magnet well: helpless, turning over). */
  drift(rate: number): void {
    if (Math.abs(this.tumbleV) < rate) this.tumbleV = this.tumbleV < 0 ? -rate : rate;
  }

  /**
   * Round 9 grapple: after update(), turns the body toward `q` (world rotation about mid-body) by `k` 0..1: the
   * held victim swung out at arm's length, lifted overhead, driven head-first into the floor, held up as a shield.
   */
  holdPose(q: Quaternion, k: number): void {
    if (k <= 0) return;
    const r = this.tilt.rotationQuaternion!;
    Quaternion.SlerpToRef(r, q, Math.min(1, k), r);
    // held bodies are airborne: the tilt node sits at mid-body, so it turns about its centre
    this.v2.set(0, this.center, 0);
    this.tilt.position.copyFrom(this.v2);
  }

  /** Reads new hits from `hurt` and poses the tilt / squash nodes. */
  update(dt: number, t: number, hurt: HurtView, flashScale = 0.9): void {
    if (hurt.lastHitFrame !== this.seenHit) {
      this.seenHit = hurt.lastHitFrame;
      const r = hurt.reaction ?? "flinch";
      if (hurt.lastHitFrame >= 0) this.kick(hurt.dir, r, r === "knockback" || r === "launch" || r === "slam");
    }
    // recoil: a stiff damped spring, so a hit snaps the top back and it wobbles home
    const acc = -170 * this.recoil - 13 * this.recoilV;
    this.recoilV += acc * dt;
    this.recoil = Math.max(-0.9, Math.min(0.9, this.recoil + this.recoilV * dt));
    // tumble while airborne; on the ground it settles to upright or to lying flat
    const getUp = hurt.getUp ?? 0;
    const lieWant = Math.max(this.forceLie, hurt.down ? 1 : getUp > 0 ? smooth(getUp / VICTIM.getUpFrames) : 0);
    // held in a gauntlet grab (the sim flags it airborne while lifted): no tumbling, a lean back
    // away from the fist
    const held = hurt.reaction === "grab";
    if (held) {
      this.tumble += (0.3 - this.tumble) * (1 - Math.exp(-12 * dt));
      this.tumbleV = 0;
    } else if (hurt.airborne && this.forceLie === 0) {
      this.tumble += this.tumbleV * dt;
      this.tumbleV *= Math.exp(-0.8 * dt);
    } else {
      this.tumble = wrapAngle(this.tumble);
      this.tumble += (lieWant * Math.PI * 0.5 - this.tumble) * (1 - Math.exp(-(lieWant > this.lie ? 16 : 12) * dt));
      this.tumbleV = 0;
    }
    this.lie += (lieWant - this.lie) * (1 - Math.exp(-14 * dt));
    let wobble = hurt.reaction === "stagger" && hurt.stun > 0 && !hurt.airborne ? Math.sin(t * 13) * 0.13 * Math.min(1, hurt.stun / 20) : 0;
    if (held) wobble = Math.sin(t * 23) * 0.16 + Math.sin(t * 37) * 0.06; // squirming in the grip

    // lean axis: horizontal, perpendicular to the hit direction (positive angle tips the top along it)
    Vector3.CrossToRef(UP, this.hitDir, this.axis);
    Quaternion.RotationAxisToRef(this.axis, this.recoil + this.tumble, this.q);
    Quaternion.RotationAxisToRef(this.hitDir, wobble, this.q2);
    this.q2.multiplyToRef(this.q, this.tilt.rotationQuaternion!);
    // grounded: pivot at the base (a body rocking on its feet); airborne: spin about mid-body
    this.air += ((hurt.airborne ? 1 : 0) - this.air) * (1 - Math.exp(-12 * dt));
    const air = this.air, c = this.center;
    this.v2.set(0, c, 0).rotateByQuaternionToRef(this.tilt.rotationQuaternion!, this.v);
    this.tilt.position.set(this.v.x * (1 - air), c * air + this.v.y * (1 - air) + this.lie * this.lieLift, this.v.z * (1 - air));

    // hit flash and squash
    this.flash = Math.max(0, this.flash - dt / 0.14);
    this.squashK = Math.max(0, this.squashK - dt / 0.12);
    const s = this.squashK * this.squashK;
    this.pressK = Math.max(0, this.pressK - dt / 0.6);
    const pk = this.pressK > 0.5 ? 1 : this.pressK * 2; // held flat, then springs back
    this.squash.scaling.set(1 + s * 0.12 + pk * 0.16, (1 - s * 0.1) * (1 - pk * 0.32), 1 + s * 0.12 + pk * 0.16);
    const k = this.flash > 0.01 ? this.flash * this.flash * flashScale : 0;
    this.flashK = k;
    this.tintR = this.tintG = this.tintB = 0;
    const rim = this.rim;
    for (const mat of this.mats) {
      if (!rim) mat.emissiveColor.set(k, k * 0.95, k * 0.9);
      else {
        const f = mat.emissiveFresnelParameters;
        if (!f) continue;
        f.leftColor.set(rim.r + k, rim.g + k, rim.b + k);
        f.rightColor.set(k, k * 0.95, k * 0.9);
      }
    }
  }
}

const smooth = (x: number) => x * x * (3 - 2 * x);

function wrapAngle(a: number): number {
  let d = a % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}
