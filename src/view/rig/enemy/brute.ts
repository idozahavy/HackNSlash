import { Color4, MeshBuilder, Quaternion, Vector3, type Mesh, type ShaderMaterial, type StandardMaterial, type TransformNode } from "@babylonjs/core";
import type { MoveDef, Vec3 } from "../../../combat/types";
import { arcMaterial, arcMesh } from "../../fx/shaders";
import { tiltToGround } from "../../groundFx";
import { hex, type Stage } from "../../stage";
import { EnemyRig, type RigEnv } from "./base";
import { K, at, bone, node, paint, part, reach, spike } from "./kit";
import { buildEnemyModel } from "./modelParts";

const L1 = 0.62, L2 = 0.66;
/** How far its feet sit from the pivot (m): turning at its 2.2 rad/s they travel ~1 m/s, a slow stomp round. */
const PIVOT_R = 0.45;

interface BrutePose {
  crouch: number; lean: number; twist: number;
  shield: [number, number, number, number, number, number]; // x y z rx ry rz (torso space)
  fist: [number, number, number];
}

// Guard: the shield rides the left forearm, its back against the chest and turned a little outward so it
// wraps the body's left edge (no gap between shield and body; the right shoulder and fist stay visible).
const GUARD: BrutePose = { crouch: 0.12, lean: 0.12, twist: 0, shield: [-0.3, 0.8, 0.64, 0, -0.35, 0], fist: [0.66, 0.35, 0.5] };
const OPEN: BrutePose = { crouch: 0.05, lean: 0.05, twist: 0, shield: [-0.82, 0.2, 0.3, 0.15, -0.55, 0.1], fist: [0.72, 0.1, 0.25] };
/** The shield node's rest position in torso space (OPEN): design/models/contract.json's bruteShield translation, x mirrored. */
export const BRUTE_SHIELD_REST = [OPEN.shield[0], OPEN.shield[1], OPEN.shield[2]] as const;

/**
 * Shield brute: a hulking humanoid (broad shoulders over a narrower waist, a hump the low head sits
 * in front of, thick arms and legs), a heater shield strapped to the left forearm and a stone fist.
 * The shield covers the body
 * whenever `guarding`; hits on it spark and the emblem flares. Bash: coils the shield back, rams it
 * forward. Overhead Slam: rears up with shield and fist high (long, readable windup), then drives both
 * into the floor. Arms are solved with two-bone IK toward the shield grip and the fist target.
 * Both attacks paint their hit arc on the floor during the telegraph.
 */
export class BruteRig extends EnemyRig {
  private readonly hips: TransformNode;
  private readonly torso: TransformNode;
  private readonly head: TransformNode;
  private readonly shR: TransformNode;
  private readonly elR: TransformNode;
  private readonly shL: TransformNode;
  private readonly elL: TransformNode;
  private readonly shieldN: TransformNode;
  private readonly legR: TransformNode;
  private readonly legL: TransformNode;
  private readonly emblem: StandardMaterial;
  private readonly emblemBase: Color4;
  /** Floor telegraph: one decal per attack, shaped from its hit arc, filled in as the strike approaches (built on first use, kept with the pooled rig). */
  private readonly decals = new Map<string, Mesh>();
  /** Their material: made with the first decal, so it always hangs on a mesh and goes with the look's (a rig that never attacked left it behind). */
  private decalMat: ShaderMaterial | null = null;
  private decalOn: Mesh | null = null;
  private stride = 0;
  /** -1..1: how hard the head and chest lead a turn on the spot. */
  private lead = 0;
  /** Leg swing (rad) as drawn. */
  private legSw = 0;
  private cur: BrutePose = structuredClone(GUARD);
  private readonly want: BrutePose = structuredClone(GUARD);
  private shieldFlash = 0;
  private slammed = false;
  private readonly v = new Vector3();
  private readonly v2 = new Vector3();
  private readonly q = new Quaternion();

  constructor(stage: Stage, env: RigEnv) {
    super(stage, env, "brute", 1.2, 0.55);
    const { scene } = stage;
    const e = this.look.enemy;
    const S = MeshBuilder;
    this.hips = node(stage, "bruteHips", this.facing, [0, 1.05, 0]);
    this.torso = node(stage, "bruteTorso", this.hips, [0, 0.08, 0]);
    this.head = node(stage, "bruteHead", this.torso, [0, 1.1, 0.36]);
    // arms hang from the shoulders (R = +x: the brute faces +z); the left forearm holds the shield grip
    this.shR = node(stage, "bruteShR", this.torso, [0.8, 0.92, 0]);
    this.elR = node(stage, "bruteElR", this.shR, [0, -L1, 0]);
    this.shL = node(stage, "bruteShL", this.torso, [-0.8, 0.92, 0]);
    this.elL = node(stage, "bruteElL", this.shL, [0, -L1, 0]);
    // the shield rides its own node: pose() moves and turns it (its rest is OPEN.shield), a Shield Crash hides it
    this.shieldN = node(stage, "bruteShield", this.torso);
    this.legR = node(stage, "bruteLegR", this.hips, [0.36, 0, 0]);
    this.legL = node(stage, "bruteLegL", this.hips, [-0.36, 0, 0]);
    this.emblem = stage.emissive("bruteEmblemM", e.eye, 0.9);
    this.emblemBase = Color4.FromColor3(hex(e.eye).scale(0.9), 1);
    const bm = stage.models.get("brute");
    if (bm) {
      buildEnemyModel(stage, bm, {
        nodes: {
          brute: this.facing, bruteHips: this.hips, bruteTorso: this.torso, bruteHead: this.head, bruteShR: this.shR, bruteElR: this.elR,
          bruteShL: this.shL, bruteElL: this.elL, bruteShield: this.shieldN, bruteLegR: this.legR, bruteLegL: this.legL,
        },
        // the shield's glow is its emblem (flares on tells and blocks); the rest is the eyes
        glow: (n) => (n === "bruteShield" ? this.emblem : this.glow),
      });
    } else {
      part(stage, "bruteChest", this.torso, [
        // V-shaped trunk: a wide chest block over a tapering waist
        paint(at(S.CreateSphere("chest", { diameter: 1.25, segments: 12 }, scene), [0, 0.8, 0.02], [0, 0, 0], [1.5, 0.82, 0.84]), e.body),
        paint(at(S.CreateCylinder("waist", { diameterTop: 1.0, diameterBottom: 0.74, height: 0.62, tessellation: 12 }, scene), [0, 0.3, 0], [0, 0, 0], [1, 1, 0.82]), e.body),
        paint(at(S.CreateSphere("hump", { diameter: 0.78, segments: 10 }, scene), [0, 1.08, -0.2], [0, 0, 0], [1.2, 0.8, 1]), e.body),
        paint(at(S.CreateSphere("pecs", { diameter: 0.7, segments: 10 }, scene), [0, 0.86, 0.26], [0, 0, 0], [1.5, 0.6, 0.6]), e.dark),
        paint(at(S.CreateCylinder("belt", { diameter: 0.86, height: 0.2, tessellation: 12 }, scene), [0, 0.02, 0], [0, 0, 0], [1, 1, 0.85]), e.dark),
        paint(at(S.CreateSphere("padR", { diameter: 0.66, segments: 10 }, scene), [0.82, 1.02, -0.04], [0, 0, 0], [1, 0.8, 1]), e.dark),
        paint(at(S.CreateSphere("padL", { diameter: 0.66, segments: 10 }, scene), [-0.82, 1.02, -0.04], [0, 0, 0], [1, 0.8, 1]), e.dark),
        spike(stage, [0.86, 1.18, -0.04], [1.06, 1.46, -0.1], 0.08, e.horn),
        spike(stage, [-0.86, 1.18, -0.04], [-1.06, 1.46, -0.1], 0.08, e.horn),
      ], this.skin);
      part(stage, "bruteSkull", this.head, [
        paint(at(S.CreateSphere("skull", { diameter: 0.46, segments: 10 }, scene), [0, 0.05, 0], [0, 0, 0], [1, 0.95, 1.05]), e.body),
        paint(at(S.CreateBox("jaw", { width: 0.38, height: 0.14, depth: 0.3 }, scene), [0, -0.12, 0.1]), e.dark),
        paint(at(S.CreateCylinder("hornR", { diameterTop: 0, diameterBottom: 0.14, height: 0.5, tessellation: 6 }, scene), [0.22, 0.25, -0.02], [-0.3, 0, -0.9]), e.horn),
        paint(at(S.CreateCylinder("hornL", { diameterTop: 0, diameterBottom: 0.14, height: 0.5, tessellation: 6 }, scene), [-0.22, 0.25, -0.02], [-0.3, 0, 0.9]), e.horn),
      ], this.skin);
      part(stage, "bruteEyes", this.head, [
        at(S.CreateBox("eR", { width: 0.11, height: 0.04, depth: 0.04 }, scene), [0.1, 0.07, 0.22], [0, 0, -0.25]),
        at(S.CreateBox("eL", { width: 0.11, height: 0.04, depth: 0.04 }, scene), [-0.1, 0.07, 0.22], [0, 0, 0.25]),
      ], this.glow, { outline: false, shadow: false });
      for (const [sh, el, side] of [[this.shR, this.elR, 1], [this.shL, this.elL, -1]] as const) {
        part(stage, "bruteUpper", sh, [paint(at(S.CreateCapsule("u", { height: 0.76, radius: 0.22, tessellation: 10 }, scene), [0, -0.3, 0]), e.body)], this.skin);
        const fore = [paint(at(S.CreateCapsule("f", { height: 0.7, radius: 0.24, tessellation: 10 }, scene), [0, -0.28, 0]), e.body)];
        if (side > 0) fore.push(paint(at(S.CreateSphere("fist", { diameter: 0.52, segments: 10 }, scene), [0, -L2, 0.02], [0, 0, 0], [1, 1.1, 1]), e.horn));
        else {
          // shield arm: a heavy bracer the shield straps are buckled over
          fore.push(paint(at(S.CreateCylinder("bracer", { diameterTop: 0.52, diameterBottom: 0.56, height: 0.42, tessellation: 10 }, scene), [0, -0.36, 0]), e.dark));
          fore.push(paint(at(S.CreateSphere("hand", { diameter: 0.34, segments: 8 }, scene), [0, -L2, 0.02]), e.body));
        }
        part(stage, "bruteFore", el, fore, this.skin);
      }
      // heater shield: rounded top, pointed foot, a thick rim; front faces +z of its node, the straps
      // and grip sit behind it (on the forearm). No round boss or ring emblem: seen head-on those read
      // as a one-eyed box.
      const rim = e.horn;
      part(stage, "bruteShieldBody", this.shieldN, [
        paint(at(S.CreateBox("slab", { width: 1.04, height: 1.0, depth: 0.2 }, scene), [0, 0.12, 0]), e.body),
        paint(at(S.CreateCylinder("top", { diameter: 1.04, height: 0.2, tessellation: 20 }, scene), [0, 0.62, 0], [Math.PI / 2, 0, 0], [1, 1, 0.55]), e.body),
        paint(at(S.CreateBox("foot", { width: 0.74, height: 0.74, depth: 0.2 }, scene), [0, -0.38, 0], [0, 0, Math.PI / 4]), e.body),
        paint(at(S.CreateBox("rimR", { width: 0.09, height: 1.08, depth: 0.26 }, scene), [0.52, 0.2, 0]), rim),
        paint(at(S.CreateBox("rimL", { width: 0.09, height: 1.08, depth: 0.26 }, scene), [-0.52, 0.2, 0]), rim),
        paint(at(S.CreateBox("rimFR", { width: 0.09, height: 0.72, depth: 0.26 }, scene), [0.26, -0.64, 0], [0, 0, -Math.PI / 4]), rim),
        paint(at(S.CreateBox("rimFL", { width: 0.09, height: 0.72, depth: 0.26 }, scene), [-0.26, -0.64, 0], [0, 0, Math.PI / 4]), rim),
        paint(at(S.CreateTorus("rimTop", { diameter: 1.02, thickness: 0.09, tessellation: 24 }, scene), [0, 0.62, 0], [Math.PI / 2, 0, 0], [1, 1, 0.55]), rim),
        paint(at(S.CreateBox("strapA", { width: 0.9, height: 0.12, depth: 0.08 }, scene), [0, 0.3, -0.14]), e.dark),
        paint(at(S.CreateBox("strapB", { width: 0.9, height: 0.12, depth: 0.08 }, scene), [0, -0.12, -0.14]), e.dark),
      ], this.skin);
      // emblem: a downward chevron (a fang), not a ring
      part(stage, "bruteEmblem", this.shieldN, [
        at(S.CreateBox("chevR", { width: 0.07, height: 0.5, depth: 0.04 }, scene), [0.13, 0.1, 0.11], [0, 0, -0.5]),
        at(S.CreateBox("chevL", { width: 0.07, height: 0.5, depth: 0.04 }, scene), [-0.13, 0.1, 0.11], [0, 0, 0.5]),
      ], this.emblem, { outline: false, shadow: false });
      // legs: thick thigh, knee plate, shin into a broad foot (baked with a slight bend)
      for (const [n, side] of [[this.legR, 1], [this.legL, -1]] as const) {
        part(stage, "bruteLeg", n, [
          bone(stage, [0, 0, 0], [side * 0.04, -0.46, 0.08], 0.27, e.body),
          bone(stage, [side * 0.04, -0.46, 0.08], [side * 0.02, -0.86, 0], 0.22, e.body),
          paint(at(S.CreateSphere("knee", { diameter: 0.32, segments: 8 }, scene), [side * 0.04, -0.46, 0.2], [0, 0, 0], [1, 1, 0.6]), e.dark),
          paint(at(S.CreateBox("foot", { width: 0.38, height: 0.2, depth: 0.58 }, scene), [side * 0.02, -0.95, 0.1]), e.dark),
        ], this.skin);
      }
    }
  }

  protected reset(): void {
    this.cur = structuredClone(GUARD);
    this.lead = this.legSw = 0;
    this.shieldFlash = 0;
    this.slammed = false;
    this.decalOn?.setEnabled(false);
    this.decalOn = null;
  }

  protected eyes(out: Vector3): Vector3 {
    return out.copyFrom(this.head.getAbsolutePosition()).addInPlaceFromFloats(0, 0.08, 0);
  }

  override onTell(move: MoveDef): void {
    super.onTell(move);
    // the emblem flares too: the shield is the weapon
    this.shieldFlash = Math.max(this.shieldFlash, move.id === "brute.slam" ? 1 : 0.6);
    if (move.id === "brute.slam") {
      this.center(this.tmp);
      this.tmp.y += 1.2;
      this.env.vfx.ring(this.tmp, { size: 2.6, life: 0.4, gain: 2.2, edge: hex(this.look.accent) });
    }
  }

  override onBlocked(at: Vec3, broken: boolean): void {
    this.shieldFlash = broken ? 1.4 : 0.8;
    this.v.set(at.x, at.y, at.z);
    if (broken) {
      // the shield cracks: dark shards and a hard ring
      this.env.vfx.embers(this.v, this.tmpC.set(0.15, 0.08, 0.2, 1), 26, 0.35, 5);
      this.env.vfx.ring(this.v, { size: 2.4, life: 0.35, gain: 2.4, edge: hex(this.look.enemy.eye) });
    }
  }

  protected pose(dt: number, t: number): void {
    const a = this.act, v = a.view, m = v.move, p = a.p;
    const w = this.want;
    copy(v.guarding || v.state === "guard" ? GUARD : OPEN, w);
    let rate = 10;
    if (m && p >= 0) {
      rate = p >= 1 && p < 2 ? 40 : 14;
      if (m.id === "brute.bash") {
        w.crouch = K(p, [[0, 0.12], [1, 0.22], [1.5, 0.18], [3, 0.12]]);
        w.lean = K(p, [[0, 0.12], [1, -0.08], [1.4, 0.4], [2.2, 0.35], [3, 0.12]]);
        w.twist = K(p, [[0, 0], [1, -0.55], [1.4, 0.25], [2.3, 0.15], [3, 0]]);
        w.shield = [K(p, [[0, -0.3], [1, -0.45], [1.4, -0.08], [3, -0.3]]), 0.8, K(p, [[0, 0.64], [1, 0.25], [1.35, 1.4], [2.2, 1.25], [3, 0.64]]), 0, K(p, [[0, -0.35], [1, 0.35], [1.4, -0.05], [3, -0.35]]), 0];
        w.fist = [0.62, K(p, [[0, 0.35], [1, 0.6], [2, 0.4], [3, 0.35]]), K(p, [[0, 0.5], [1, -0.1], [1.5, 0.3], [3, 0.5]])];
      } else if (m.id === "brute.slam") {
        w.crouch = K(p, [[0, 0.1], [0.3, 0.2], [1, -0.05], [1.35, 0.55], [2, 0.55], [3, 0.1]]);
        w.lean = K(p, [[0, 0.1], [0.25, 0.2], [0.6, -0.4], [1, -0.45], [1.3, 0.7], [2.2, 0.65], [3, 0.1]]);
        w.twist = 0;
        w.shield = [K(p, [[0, -0.3], [1, -0.15], [1.35, 0], [3, -0.3]]), K(p, [[0, 0.8], [0.3, 1.7], [0.55, 2.3], [1, 2.4], [1.35, -0.35], [2.2, -0.3], [3, 0.8]]),
          K(p, [[0, 0.64], [1, 0.1], [1.35, 1.45], [2.2, 1.4], [3, 0.64]]), K(p, [[0, 0], [1, -1.3], [1.35, 1.25], [2.2, 1.2], [3, 0]]), K(p, [[0, -0.35], [0.4, 0], [2.4, 0], [3, -0.35]]), 0];
        w.fist = [K(p, [[0, 0.62], [1, 0.3], [1.35, 0.4], [3, 0.62]]), K(p, [[0, 0.35], [0.3, 1.8], [0.55, 2.4], [1, 2.45], [1.35, -0.25], [2.2, -0.2], [3, 0.35]]), K(p, [[0, 0.5], [1, 0.05], [1.35, 1.25], [3, 0.5]])];
        // straining at the top of the windup
        if (a.tell > 0.4) w.lean += Math.sin(t * 55) * 0.015 * a.tell;
        // impact: dust, shockwave ring and a hard shake, once per swing
        if (p >= 1.35 && !this.slammed && a.dead < 0) this.slamImpact();
      }
    }
    if (!m || m.id !== "brute.slam" || p < 1) this.slammed = false;
    const c = this.cur;
    c.crouch = this.ap(c.crouch, w.crouch, rate, dt);
    c.lean = this.ap(c.lean, w.lean, rate, dt);
    c.twist = this.ap(c.twist, w.twist, rate, dt);
    for (let i = 0; i < 6; i++) c.shield[i] = this.ap(c.shield[i]!, w.shield[i]!, rate, dt);
    for (let i = 0; i < 3; i++) c.fist[i] = this.ap(c.fist[i]!, w.fist[i]!, rate, dt);

    // heavy stomp: legs swing with ground speed, the body rolls side to side. Turning on the spot (playtest 2 #9)
    // it stomps round: the same cycle, quicker and shorter, driven by how fast its feet travel round the pivot,
    // and the head and chest lead into the turn
    const pivot = p < 0 ? Math.abs(a.turn) * PIVOT_R : 0;
    let legSwing = 0, roll = 0, bob = 0;
    if (Math.max(a.speed, pivot) > 0.3 && p < 0) {
      const turning = pivot > a.speed;
      this.stride += dt * (turning ? 2.5 + pivot * 3 : 2.5 + a.speed * 1.2);
      const s = Math.sin(this.stride);
      legSwing = s * (turning ? 0.3 : 0.4);
      roll = s * 0.06;
      bob = Math.abs(Math.cos(this.stride)) * 0.06;
    }
    this.lead = this.ap(this.lead, p < 0 ? Math.max(-1, Math.min(1, a.turn / 2)) : 0, 6, dt);
    // the feet settle when it stops instead of popping back under it
    this.legSw = this.ap(this.legSw, legSwing, 16, dt);
    this.legR.rotation.x = -this.legSw;
    this.legL.rotation.x = this.legSw;
    const breathe = Math.sin(t * 1.6) * 0.015;
    this.hips.position.y = 1.05 - c.crouch * 0.45 + bob + breathe;
    this.hips.rotation.z = roll;
    this.torso.rotation.set(c.lean, c.twist + this.lead * 0.22, 0);
    this.head.rotation.set(-c.lean * 0.6, this.lead * 0.3, 0);
    // a Shield Crash rips the shield off until it regrows: the left arm then swings like the right
    const hasShield = v.shield !== false;
    this.shieldN.setEnabled(hasShield);
    if (!hasShield) { c.shield[0] = -0.7; c.shield[1] = 0.2; c.shield[2] = 0.35; }
    const [sx, sy, sz, rx, ry, rz] = c.shield;
    this.shieldN.position.set(sx, sy, sz);
    this.shieldN.rotation.set(rx, ry, rz);
    // left hand grips the back of the shield; the right fist goes where the pose says
    this.v2.set(0.05, 0.05, -0.2);
    Quaternion.RotationYawPitchRollToRef(ry, rx, rz, this.q);
    this.v.copyFrom(this.shieldN.position).addInPlace(this.v2.applyRotationQuaternion(this.q));
    reach(this.shL, this.elL, L1, L2, this.v, [-1, -0.3, -0.6]);
    this.v.set(...c.fist);
    reach(this.shR, this.elR, L1, L2, this.v, [1, -0.3, -0.6]);

    // shield emblem: telegraph flare and block flashes
    this.shieldFlash = Math.max(0, this.shieldFlash - dt * 2.5);
    const tellK = a.tell >= 0 ? 1 + a.tell * 2.5 : 1;
    const k = Math.max(tellK, 1 + this.shieldFlash * 3) * (a.dead >= 0 ? Math.max(0, 1 - a.dead / 0.4) : 1);
    this.emblem.emissiveColor.set(this.emblemBase.r * k, this.emblemBase.g * k, this.emblemBase.b * k);
    this.updateDecal(m, a.f, a.tell, v.state);
  }

  private slamImpact(): void {
    this.slammed = true;
    const vfx = this.env.vfx;
    const r = this.root.position, yaw = this.target?.yaw ?? 0;
    this.v.set(r.x + Math.sin(yaw) * 1.4, r.y + 0.06, r.z + Math.cos(yaw) * 1.4);
    vfx.ring(this.v, { size: 3.2, life: 0.4, ground: true, gain: 2.2, edge: hex(this.look.accent) });
    vfx.dustBurst(this.v, 22, 1.1, 5);
    vfx.embers(this.v, this.tmpC.set(1, 0.8, 0.5, 1), 14, 0.5, 4);
    this.env.shake(0.45);
  }

  /** Arc on the floor matching the attack's hit shape: fills during the tell, flashes on the strike. */
  private updateDecal(m: MoveDef | null, f: number, tell: number, state: string): void {
    const hit = m?.hits[0];
    const show = !!m && !!hit && hit.shape.kind === "arc" && (tell >= 0 || state === "attack" || (state === "recover" && f < hit.to + 8));
    const d = show && m ? this.decalFor(m) : null;
    if (this.decalOn && this.decalOn !== d) this.decalOn.setEnabled(false);
    this.decalOn = d;
    if (!d || !hit) return;
    const r = this.root.position;
    tiltToGround(d, this.stage.ground, r.x, r.y, r.z, this.target?.yaw ?? 0); // follows a slope (Opus pass)
    const heavy = m!.id === "brute.slam";
    // warm and readable, never blinding: the floor wedge must not hide the fighters standing in it
    let head = 1, fade = 1, gain = heavy ? 0.95 : 0.7;
    if (tell >= 0) { head = 0.15 + 0.86 * tell; fade = 0.35 + 0.45 * tell; }
    else if (state === "attack") gain *= 1.5;
    else fade = Math.max(0, 1 - (f - hit.to) / 8);
    const mat = d.material as ShaderMaterial;
    mat.setFloat("head", head);
    mat.setFloat("tail", 10);
    mat.setFloat("fade", fade);
    mat.setFloat("gain", gain);
    d.setEnabled(true);
  }

  private decalFor(m: MoveDef): Mesh | null {
    let d = this.decals.get(m.id);
    const shape = m.hits[0]?.shape;
    if (!d && shape?.kind === "arc") {
      d = arcMesh(this.stage.scene, "bruteDecal", 0.45, shape.rMax, shape.a0, shape.a1, 32, "xz");
      d.parent = this.root;
      d.position.y = 0.04;
      d.material = this.decalMat ??= arcMaterial(this.stage.scene, "bruteDecalM", hex("#ffffff"), hex(this.look.accent));
      d.alwaysSelectAsActiveMesh = true;
      this.stage.noGlow(d);
      this.decals.set(m.id, d);
    }
    return d ?? null;
  }
}

function copy(src: BrutePose, dst: BrutePose): void {
  dst.crouch = src.crouch;
  dst.lean = src.lean;
  dst.twist = src.twist;
  for (let i = 0; i < 6; i++) dst.shield[i] = src.shield[i]!;
  for (let i = 0; i < 3; i++) dst.fist[i] = src.fist[i]!;
}
