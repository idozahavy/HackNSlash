import { MeshBuilder, Vector3, type Mesh, type TransformNode } from "@babylonjs/core";
import type { Stage } from "../../stage";
import type { V3 } from "../poses";
import { EnemyRig, type RigEnv } from "./base";
import { K, at, bone, node, paint, part, spike } from "./kit";
import { buildEnemyModel } from "./modelParts";

const PELVIS = 0.45; // m: hip height standing (the baked legs are this long)
/** How far its feet sit from the pivot of a turn on the spot (m): at its 14 rad/s a quick hop round. */
const PIVOT_R = 0.22;
/** Skin that casts no shadow (thin limbs read fine without; fewer caster draws in a swarm). */
const IMP_NO_SHADOW: ReadonlySet<string> = new Set(["impLegR", "impLegL", "impTail"]);

/**
 * Imp: a small, hunched, spindly biped. Bent-knee legs with clawed feet, long arms that hang to the
 * knees and end in three hooked claws, a big head with swept-back ears and slanted glowing eyes, a
 * whip tail with a spade tip, spines down the back. Thin limbs and a spiky outline keep it apart
 * from the brute (one heavy mass) and from the hero's fists at gameplay distance.
 * Swipe (imp.claw): the right claw rears up and back, then rakes down across the body. Pounce
 * (imp.lunge): coils low with both claws back, flies flat out claws-first, lands in a crouch.
 * Walks with a quick hop. Limbs are baked with their bend (one mesh each) and swing from the joint.
 */
export class ImpRig extends EnemyRig {
  private readonly hop: TransformNode;
  private readonly pelvis: TransformNode;
  private readonly body: TransformNode;
  private readonly armR: TransformNode;
  private readonly armL: TransformNode;
  private readonly legR: TransformNode;
  private readonly legL: TransformNode;
  private readonly tail: TransformNode;
  private readonly eyeNode: TransformNode;
  private stride = 0;
  private lean = 0.35;
  private bodyY = 0;
  private twist = 0;
  private hopY = 0;
  private legSwR = 0;
  private legSwL = 0;
  private readonly aR = new Vector3();
  private readonly aL = new Vector3();

  constructor(stage: Stage, env: RigEnv) {
    super(stage, env, "imp", 0.5, 0.3);
    const { scene } = stage;
    const e = this.look.enemy;
    const S = MeshBuilder;
    this.hop = node(stage, "impHop", this.facing);
    this.pelvis = node(stage, "impPelvis", this.hop, [0, PELVIS, 0]);
    this.body = node(stage, "impBody", this.pelvis, [0, 0.02, 0]);
    this.eyeNode = node(stage, "impEyes", this.body, [0, 0.54, 0.24]);
    // arms hang from the shoulders, legs from the hips (R = +x: the imp faces +z)
    this.armR = node(stage, "impArmR", this.body, [0.2, 0.3, 0.04]);
    this.armL = node(stage, "impArmL", this.body, [-0.2, 0.3, 0.04]);
    this.legR = node(stage, "impLegR", this.pelvis, [0.12, 0, 0]);
    this.legL = node(stage, "impLegL", this.pelvis, [-0.12, 0, 0]);
    this.tail = node(stage, "impTail", this.pelvis, [0, 0.04, -0.12]);
    const im = stage.models.get("imp");
    if (im) {
      buildEnemyModel(stage, im, {
        nodes: { imp: this.facing, impHop: this.hop, impPelvis: this.pelvis, impBody: this.body, impEyes: this.eyeNode, impArmR: this.armR, impArmL: this.armL, impLegR: this.legR, impLegL: this.legL, impTail: this.tail },
        glow: () => this.glow,
        noShadow: IMP_NO_SHADOW,
      });
      return;
    }
    // torso + head + ears + back spines: one mesh (the head turns with the body)
    const spines: Mesh[] = [];
    // two small spines only: a full row made the imp read as a spiked ball from a high camera
    for (const [y, z, l] of [[0.3, -0.21, 0.08], [0.16, -0.22, 0.07]] as const) spines.push(spike(stage, [0, y, z + 0.04], [0, y + 0.04, z - l], 0.04, e.horn));
    part(stage, "impTorso", this.body, [
      paint(at(S.CreateSphere("chest", { diameter: 0.42, segments: 10 }, scene), [0, 0.2, 0], [0, 0, 0], [1, 1.2, 0.9]), e.body),
      paint(at(S.CreateSphere("belly", { diameter: 0.3, segments: 8 }, scene), [0, 0.12, 0.09], [0, 0, 0], [1, 1.1, 0.6]), e.dark),
      paint(at(S.CreateSphere("head", { diameter: 0.36, segments: 10 }, scene), [0, 0.5, 0.1], [0, 0, 0], [1.12, 0.92, 1]), e.body),
      paint(at(S.CreateSphere("snout", { diameter: 0.18, segments: 8 }, scene), [0, 0.45, 0.25], [0, 0, 0], [1.3, 0.7, 0.9]), e.body),
      paint(at(S.CreateBox("grin", { width: 0.2, height: 0.03, depth: 0.05 }, scene), [0, 0.42, 0.3], [0.2, 0, 0]), e.dark),
      spike(stage, [0.13, 0.56, 0.06], [0.48, 0.74, -0.16], 0.08, e.body, 0.45),
      spike(stage, [-0.13, 0.56, 0.06], [-0.48, 0.74, -0.16], 0.08, e.body, 0.45),
      spike(stage, [0.07, 0.62, 0.06], [0.14, 0.78, -0.06], 0.035, e.horn),
      spike(stage, [-0.07, 0.62, 0.06], [-0.14, 0.78, -0.06], 0.035, e.horn),
      ...spines,
    ], this.skin);
    part(stage, "impEyes", this.eyeNode, [
      at(S.CreateSphere("eR", { diameter: 0.1, segments: 8 }, scene), [0.08, 0, 0], [0, 0, -0.5], [1.5, 0.8, 0.5]),
      at(S.CreateSphere("eL", { diameter: 0.1, segments: 8 }, scene), [-0.08, 0, 0], [0, 0, 0.5], [1.5, 0.8, 0.5]),
    ], this.glow, { outline: false, shadow: false });
    // arm: shoulder at the origin, hanging, elbow bent a little forward, three hooked claws
    const arm = (n: TransformNode, side: 1 | -1) => {
      const el: V3 = [side * 0.03, -0.25, -0.02], wr: V3 = [side * 0.02, -0.5, 0.1];
      const pieces = [bone(stage, [0, 0, 0], el, 0.05, e.body), bone(stage, el, wr, 0.045, e.body)];
      pieces.push(paint(at(S.CreateSphere("hand", { diameter: 0.11, segments: 6 }, scene), wr), e.dark));
      for (const dx of [-0.045, 0, 0.045]) pieces.push(spike(stage, [wr[0] + dx, wr[1] - 0.02, wr[2] + 0.02], [wr[0] + dx * 1.6, wr[1] - 0.19, wr[2] + 0.12], 0.028, e.horn));
      part(stage, "impArm", n, pieces, this.skin);
    };
    arm(this.armR, 1);
    arm(this.armL, -1);
    // leg: hip at the origin, knee forward, shin back to the ankle, a splayed clawed foot on the floor
    const leg = (n: TransformNode, side: 1 | -1) => {
      const kn: V3 = [side * 0.03, -0.21, 0.1], an: V3 = [side * 0.02, -0.4, -0.04];
      part(stage, "impLeg", n, [
        bone(stage, [0, 0, 0], kn, 0.06, e.body),
        bone(stage, kn, an, 0.045, e.dark),
        paint(at(S.CreateSphere("foot", { diameter: 0.14, segments: 6 }, scene), [an[0], -0.415, 0.03], [0, 0, 0], [0.9, 0.45, 1.6]), e.dark),
        spike(stage, [an[0] + 0.03, -0.42, 0.1], [an[0] + 0.06, -0.43, 0.2], 0.022, e.horn),
        spike(stage, [an[0] - 0.03, -0.42, 0.1], [an[0] - 0.06, -0.43, 0.2], 0.022, e.horn),
      ], this.skin, { shadow: false });
    };
    leg(this.legR, 1);
    leg(this.legL, -1);
    // whip tail from the base of the spine, curling up to a spade
    const tp: V3[] = [[0, 0, 0], [0, -0.1, -0.2], [0, -0.06, -0.4], [0, 0.08, -0.55]];
    const tailPieces = [bone(stage, tp[0]!, tp[1]!, 0.04, e.body), bone(stage, tp[1]!, tp[2]!, 0.032, e.body), bone(stage, tp[2]!, tp[3]!, 0.025, e.body)];
    tailPieces.push(spike(stage, [0, 0.06, -0.54], [0, 0.22, -0.62], 0.08, e.horn, 0.3));
    part(stage, "impTail", this.tail, tailPieces, this.skin, { shadow: false });
  }

  protected reset(): void {
    this.stride = 0;
    this.lean = 0.35;
    this.bodyY = this.twist = this.hopY = this.legSwR = this.legSwL = 0;
    this.aR.set(-0.3, 0, 0.3);
    this.aL.set(-0.3, 0, -0.3);
  }

  protected eyes(out: Vector3): Vector3 {
    return out.copyFrom(this.eyeNode.getAbsolutePosition());
  }

  protected pose(dt: number, t: number): void {
    const a = this.act, v = a.view, m = v.move, p = a.p;
    // rest: hunched, arms hanging a little out, breathing
    let lean = 0.35, bodyY = Math.sin(t * 4.2) * 0.02, twist = 0, hop = 0;
    const sway = Math.sin(t * 3.1) * 0.12;
    const aR = this.aR.set(-0.3 + sway, 0, 0.3), aL = this.aL.set(-0.3 - sway, 0, -0.3);
    // leg swing (rad, + = forward) from the hip
    let fR = 0, fL = 0, rate = 18;
    // hop-walk: stride follows ground speed, or how fast its feet travel round a turn on the spot
    const gait = Math.max(a.speed, p < 0 ? Math.abs(a.turn) * PIVOT_R : 0);
    if (gait > 0.4 && p < 0) {
      this.stride += dt * (6 + gait * 1.8);
      const s = Math.sin(this.stride), k = Math.min(1, gait / 6);
      lean = 0.5 + 0.1 * k;
      hop = Math.abs(s) * 0.09 * k;
      fR = s * 0.6 * k;
      fL = -s * 0.6 * k;
      aR.x = 0.5 * k - s * 0.3;
      aL.x = 0.5 * k + s * 0.3;
    }
    if (m && p >= 0) {
      rate = p >= 1 && p < 2 ? 60 : 24;
      if (m.id === "imp.claw") {
        lean = K(p, [[0, 0.35], [0.8, -0.1], [1, -0.12], [1.5, 0.7], [2, 0.75], [3, 0.35]]);
        bodyY = K(p, [[0, 0], [1, -0.08], [1.5, -0.04], [3, 0]]);
        twist = K(p, [[0, 0], [1, 0.45], [1.6, -0.5], [2.3, -0.4], [3, 0]]);
        aR.set(K(p, [[0, -0.3], [0.7, 2.85], [1, 2.95], [1.5, -0.6], [2, -0.9], [3, -0.3]]), 0, K(p, [[0, 0.3], [1, 0.55], [1.5, -0.5], [2, -0.75], [3, 0.3]]));
        aL.set(K(p, [[0, -0.3], [1, -0.9], [2, 0.3], [3, -0.3]]), 0, -0.4);
        fR = K(p, [[0, 0], [1, -0.3], [1.5, 0.35], [3, 0]]);
        fL = K(p, [[0, 0], [1, 0.25], [1.5, -0.3], [3, 0]]);
      } else if (m.id === "imp.lunge") {
        lean = K(p, [[0, 0.35], [0.8, 0.95], [1, 1.0], [1.15, 1.45], [2, 1.35], [2.3, 0.8], [3, 0.35]]);
        bodyY = K(p, [[0, 0], [0.9, -0.17], [1, -0.18], [1.1, 0.05], [1.5, 0.3], [2, 0.1], [2.2, -0.12], [3, 0]]);
        const back = K(p, [[0, -0.3], [0.9, 1.5], [1, 1.55], [1.12, -1.6], [2, -1.5], [2.3, -0.6], [3, -0.3]]);
        aR.set(back, 0, K(p, [[0, 0.3], [1, 0.55], [1.2, 0.25], [3, 0.3]]));
        aL.set(back, 0, -K(p, [[0, 0.3], [1, 0.55], [1.2, 0.25], [3, 0.3]]));
        // coiled: legs under the body; in flight they trail straight back
        fR = K(p, [[0, 0], [1, 0.35], [1.2, -1.1], [2, -1.0], [2.3, 0.3], [3, 0]]);
        fL = K(p, [[0, 0], [1, 0.25], [1.2, -1.2], [2, -1.1], [2.3, 0.2], [3, 0]]);
        // coiled spring: a tremble before it leaps
        if (a.tell > 0) bodyY += Math.sin(t * 70) * 0.012 * a.tell;
      }
    }
    if (a.dead >= 0) { aR.set(0.4, 0, 0.9); aL.set(0.4, 0, -0.9); }
    this.lean = this.ap(this.lean, lean, rate, dt);
    this.bodyY = this.ap(this.bodyY, bodyY, rate, dt);
    this.twist = this.ap(this.twist, twist, rate, dt);
    this.hopY = this.ap(this.hopY, hop, 30, dt);
    this.legSwR = this.ap(this.legSwR, fR, 30, dt);
    this.legSwL = this.ap(this.legSwL, fL, 30, dt);
    this.body.rotation.set(this.lean, this.twist, 0);
    this.pelvis.position.y = PELVIS + this.bodyY;
    this.hop.position.y = this.hopY;
    // the legs are one baked piece: a crouch squashes them (cartoon spring), a leap lets them dangle
    const legK = Math.min(1, (PELVIS + this.bodyY) / PELVIS);
    this.legR.scaling.y = this.legL.scaling.y = Math.max(0.55, legK);
    this.legR.rotation.x = -this.legSwR;
    this.legL.rotation.x = -this.legSwL;
    const r = this.armR.rotation, l = this.armL.rotation;
    r.set(this.ap(r.x, aR.x, rate, dt), 0, this.ap(r.z, aR.z, rate, dt));
    l.set(this.ap(l.x, aL.x, rate, dt), 0, this.ap(l.z, aL.z, rate, dt));
    // the tail lashes; it lifts as the body leans into an attack
    this.tail.rotation.set(-0.2 + this.lean * 0.5, Math.sin(t * 3.3) * 0.35 + this.twist * -0.6, 0);
  }
}
