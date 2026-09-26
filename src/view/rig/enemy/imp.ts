import { MeshBuilder, Vector3, type TransformNode } from "@babylonjs/core";
import type { Stage } from "../../stage";
import { EnemyRig, type RigEnv } from "./base";
import { K, at, node, paint, part } from "./kit";

/**
 * Imp: small, fast, hunched ink creature with claws. Swipe (imp.claw): the right claw rears up and
 * back, then rakes down across the body. Pounce (imp.lunge): coils low with both claws back, flies
 * flat out claws-first, lands in a crouch. Walks with a quick hop.
 */
export class ImpRig extends EnemyRig {
  private readonly body: TransformNode;
  private readonly hop: TransformNode;
  private readonly armR: TransformNode;
  private readonly armL: TransformNode;
  private readonly footR: TransformNode;
  private readonly footL: TransformNode;
  private readonly eyeNode: TransformNode;
  private stride = 0;
  private lean = 0.35;
  private bodyY = 0;
  private twist = 0;
  private hopY = 0;
  private readonly aR = new Vector3();
  private readonly aL = new Vector3();

  constructor(stage: Stage, env: RigEnv) {
    super(stage, env, "imp", 0.5, 0.3);
    const { scene } = stage;
    const e = this.look.enemy;
    this.hop = node(stage, "impHop", this.facing);
    this.body = node(stage, "impBody", this.hop, [0, 0.5, 0]);
    const S = MeshBuilder;
    part(stage, "impTorso", this.body, [
      paint(at(S.CreateSphere("b", { diameter: 0.78, segments: 12 }, scene), [0, 0.12, 0], [0, 0, 0], [1, 1.1, 0.95]), e.body),
      paint(at(S.CreateSphere("belly", { diameter: 0.5, segments: 10 }, scene), [0, 0.0, 0.2], [0, 0, 0], [1, 0.9, 0.55]), e.dark),
      paint(at(S.CreateCylinder("hornR", { diameterTop: 0, diameterBottom: 0.1, height: 0.34, tessellation: 6 }, scene), [0.17, 0.52, -0.02], [-0.45, 0, -0.55]), e.horn),
      paint(at(S.CreateCylinder("hornL", { diameterTop: 0, diameterBottom: 0.1, height: 0.34, tessellation: 6 }, scene), [-0.17, 0.52, -0.02], [-0.45, 0, 0.55]), e.horn),
      paint(at(S.CreateCylinder("tail", { diameterTop: 0, diameterBottom: 0.12, height: 0.45, tessellation: 6 }, scene), [0, -0.12, -0.42], [-2.1, 0, 0]), e.dark),
      paint(at(S.CreateBox("mouth", { width: 0.22, height: 0.035, depth: 0.05 }, scene), [0, 0.08, 0.36], [0.1, 0, 0]), e.dark),
    ], this.skin);
    this.eyeNode = node(stage, "impEyes", this.body, [0, 0.27, 0.34]);
    part(stage, "impEyes", this.eyeNode, [
      at(S.CreateSphere("eR", { diameter: 0.15, segments: 8 }, scene), [0.14, 0, 0], [0, 0, -0.35], [1, 1.35, 0.5]),
      at(S.CreateSphere("eL", { diameter: 0.15, segments: 8 }, scene), [-0.14, 0, 0], [0, 0, 0.35], [1, 1.35, 0.5]),
    ], this.glow, { outline: false, shadow: false });
    const arm = (side: 1 | -1) => {
      const n = node(stage, side > 0 ? "impArmR" : "impArmL", this.body, [side * 0.36, 0.06, 0.1]);
      const pieces = [paint(at(S.CreateCapsule("limb", { height: 0.46, radius: 0.065, tessellation: 8 }, scene), [0, -0.2, 0]), e.body)];
      for (const dx of [-0.045, 0, 0.045]) pieces.push(paint(at(S.CreateCylinder("claw", { diameterTop: 0, diameterBottom: 0.055, height: 0.2, tessellation: 5 }, scene), [dx, -0.5, 0.04], [Math.PI - 0.35, 0, dx * 3]), e.horn));
      part(stage, "impArm", n, pieces, this.skin);
      return n;
    };
    this.armR = arm(1);
    this.armL = arm(-1);
    const foot = (side: 1 | -1) => {
      const n = node(stage, "impFoot", this.hop, [side * 0.18, 0.08, 0.04]);
      part(stage, "impFoot", n, [paint(at(S.CreateSphere("f", { diameter: 0.26, segments: 8 }, scene), [0, 0, 0.03], [0, 0, 0], [1, 0.6, 1.5]), e.dark)], this.skin, { shadow: false });
      return n;
    };
    this.footR = foot(1);
    this.footL = foot(-1);
  }

  protected reset(): void {
    this.stride = 0;
    this.lean = 0.35;
    this.bodyY = this.twist = this.hopY = 0;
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
    let fR = 0, fL = 0, rate = 18;
    // hop-walk: stride follows ground speed
    if (a.speed > 0.4 && p < 0) {
      this.stride += dt * (6 + a.speed * 1.8);
      const s = Math.sin(this.stride), k = Math.min(1, a.speed / 6);
      lean = 0.5 + 0.1 * k;
      hop = Math.abs(s) * 0.09 * k;
      fR = s * 0.2 * k;
      fL = -s * 0.2 * k;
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
      } else if (m.id === "imp.lunge") {
        lean = K(p, [[0, 0.35], [0.8, 0.95], [1, 1.0], [1.15, 1.45], [2, 1.35], [2.3, 0.8], [3, 0.35]]);
        bodyY = K(p, [[0, 0], [0.9, -0.17], [1, -0.18], [1.1, 0.05], [1.5, 0.3], [2, 0.1], [2.2, -0.12], [3, 0]]);
        const back = K(p, [[0, -0.3], [0.9, 1.5], [1, 1.55], [1.12, -1.6], [2, -1.5], [2.3, -0.6], [3, -0.3]]);
        aR.set(back, 0, K(p, [[0, 0.3], [1, 0.55], [1.2, 0.25], [3, 0.3]]));
        aL.set(back, 0, -K(p, [[0, 0.3], [1, 0.55], [1.2, 0.25], [3, 0.3]]));
        fR = K(p, [[0, 0], [1, 0.1], [1.2, -0.35], [2, -0.3], [2.3, 0.15], [3, 0]]);
        fL = K(p, [[0, 0], [1, -0.15], [1.2, -0.3], [2, -0.35], [2.3, 0.05], [3, 0]]);
        // coiled spring: a tremble before it leaps
        if (a.tell > 0) bodyY += Math.sin(t * 70) * 0.012 * a.tell;
      }
    }
    if (a.dead >= 0) { aR.set(0.4, 0, 0.9); aL.set(0.4, 0, -0.9); }
    this.lean = this.ap(this.lean, lean, rate, dt);
    this.bodyY = this.ap(this.bodyY, bodyY, rate, dt);
    this.twist = this.ap(this.twist, twist, rate, dt);
    this.hopY = this.ap(this.hopY, hop, 30, dt);
    this.body.rotation.set(this.lean, this.twist, 0);
    this.body.position.y = 0.5 + this.bodyY;
    this.hop.position.y = this.hopY;
    const r = this.armR.rotation, l = this.armL.rotation;
    r.set(this.ap(r.x, aR.x, rate, dt), 0, this.ap(r.z, aR.z, rate, dt));
    l.set(this.ap(l.x, aL.x, rate, dt), 0, this.ap(l.z, aL.z, rate, dt));
    this.footR.position.z = 0.04 + this.ap(this.footR.position.z - 0.04, fR, 30, dt);
    this.footL.position.z = 0.04 + this.ap(this.footL.position.z - 0.04, fL, 30, dt);
  }
}
