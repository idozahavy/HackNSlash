import { Color3, Color4, Matrix, MeshBuilder, Quaternion, Vector3, type TransformNode } from "@babylonjs/core";
import { ENEMY_ATTACKS, dangerFrame } from "../../../combat/moves/enemies";
import { Beam } from "../../fx/beam";
import { hex, type Stage } from "../../stage";
import { aimQuatToRef, type V3 } from "../poses";
import { EnemyRig, type RigEnv } from "./base";
import { K, at, node, paint, part, reach } from "./kit";
import { buildEnemyModel } from "./modelParts";
import { anchorAt } from "../../models/modelMeshes";

const L1 = 0.3, L2 = 0.3;
const LASER = 22; // m
/** How far its feet sit from the pivot of a turn on the spot (m). */
const PIVOT_R = 0.2;
const GUN_BODY = "#8a8698";
const GUN_DARK = "#3a3746";
/** The muzzle flash point in the right forearm's frame (the gun continues it down -y). contract.json's gunMuzzle, x mirrored. */
export const GUNNER_MUZZLE = [0, -L2 - 0.71, 0.08] as const;

/**
 * Gunner: lean, hooded, a long hand cannon in the right hand (a light-grey body with a glowing rail
 * and muzzle ring, so the gun reads against the dark coat). Idles with the gun lowered; for a shot it
 * raises the arm straight along its `aim` (the sim's aim vector, so the gun points where the bullet
 * will go), steadies it with the left hand and shows a laser sight during the telegraph. The laser
 * wavers while it tracks, then turns solid and bright once the aim locks (the frames a sidestep
 * dodges), and flickers just before the shot. It is drawn in the enemy colour from a glowing dot at
 * the muzzle (a white line read as the hero's own lock-on). Recoil kicks the arm up on release.
 */
export class GunnerRig extends EnemyRig {
  private readonly hips: TransformNode;
  private readonly torso: TransformNode;
  private readonly head: TransformNode;
  private readonly shR: TransformNode;
  private readonly elR: TransformNode;
  private readonly shL: TransformNode;
  private readonly elL: TransformNode;
  private readonly hipR: TransformNode;
  private readonly hipL: TransformNode;
  private readonly knR: TransformNode;
  private readonly knL: TransformNode;
  private readonly muzzleN: TransformNode;
  private readonly laser: Beam;
  private readonly chain: TransformNode[];
  private aimK = 0;
  private recoil = 0;
  private stride = 0;
  private readonly idleQ = new Quaternion();
  private readonly aimQ = new Quaternion();
  private readonly inv = new Matrix();
  private readonly aimL = new Vector3();
  private readonly a = new Vector3();
  private readonly b = new Vector3();
  private readonly dot: Color4;

  constructor(stage: Stage, env: RigEnv) {
    super(stage, env, "gunner", 0.95, 0.3);
    const { scene } = stage;
    const e = this.look.enemy;
    const S = MeshBuilder;
    this.hips = node(stage, "gunHips", this.facing, [0, 0.95, 0]);
    this.torso = node(stage, "gunTorso", this.hips, [0, 0.04, 0]);
    this.head = node(stage, "gunHead", this.torso, [0, 0.74, 0]);
    // arms are solved every frame (quaternions); R = +x (the gunner faces +z), the right forearm is the gun
    const joint = (name: string, parent: TransformNode, pos: V3) => {
      const n = node(stage, name, parent, pos);
      n.rotationQuaternion = Quaternion.Identity();
      return n;
    };
    this.shR = joint("gunShR", this.torso, [0.22, 0.56, 0]);
    this.elR = joint("gunElR", this.shR, [0, -L1, 0]);
    this.shL = joint("gunShL", this.torso, [-0.22, 0.56, 0]);
    this.elL = joint("gunElL", this.shL, [0, -L1, 0]);
    this.muzzleN = node(stage, "gunMuzzle", this.elR, [...GUNNER_MUZZLE]);
    this.hipR = node(stage, "gunHipR", this.hips, [0.1, -0.02, 0]);
    this.knR = node(stage, "gunKneeR", this.hipR, [0, -0.45, 0]);
    this.hipL = node(stage, "gunHipL", this.hips, [-0.1, -0.02, 0]);
    this.knL = node(stage, "gunKneeL", this.hipL, [0, -0.45, 0]);
    const gm = stage.models.get("gunner");
    if (gm) {
      buildEnemyModel(stage, gm, {
        nodes: {
          gunner: this.facing, gunHips: this.hips, gunTorso: this.torso, gunHead: this.head, gunShR: this.shR, gunElR: this.elR, gunShL: this.shL, gunElL: this.elL,
          gunHipR: this.hipR, gunKneeR: this.knR, gunHipL: this.hipL, gunKneeL: this.knL,
        },
        glow: () => this.glow,
      });
      this.muzzleN.position.set(...anchorAt(gm, "gunMuzzle", GUNNER_MUZZLE));
    } else {
      part(stage, "gunCoat", this.hips, [
        paint(at(S.CreateCylinder("skirt", { diameterTop: 0.36, diameterBottom: 0.56, height: 0.62, tessellation: 10 }, scene), [0, -0.2, -0.03], [0, 0, 0], [1, 1, 0.8]), e.dark),
      ], this.skin);
      part(stage, "gunChest", this.torso, [
        paint(at(S.CreateCapsule("chest", { height: 0.64, radius: 0.16, tessellation: 10 }, scene), [0, 0.3, 0], [0, 0, 0], [1.15, 1, 0.75]), e.body),
        paint(at(S.CreateCylinder("scarf", { diameterTop: 0.2, diameterBottom: 0.3, height: 0.14, tessellation: 10 }, scene), [0, 0.6, 0]), e.horn),
        paint(at(S.CreateBox("strap", { width: 0.05, height: 0.62, depth: 0.26 }, scene), [0, 0.3, 0], [0, 0, 0.6]), e.dark),
      ], this.skin);
      part(stage, "gunSkull", this.head, [
        paint(at(S.CreateSphere("skull", { diameter: 0.27, segments: 10 }, scene), [0, 0, 0]), e.dark),
        paint(at(S.CreateCylinder("hood", { diameterTop: 0.05, diameterBottom: 0.36, height: 0.34, tessellation: 8 }, scene), [0, 0.07, -0.04], [-0.3, 0, 0]), e.body),
      ], this.skin);
      part(stage, "gunVisor", this.head, [at(S.CreateBox("visor", { width: 0.2, height: 0.045, depth: 0.05 }, scene), [0, 0.01, 0.12])], this.glow, { outline: false, shadow: false });
      for (const [sh, el, gun] of [[this.shR, this.elR, true], [this.shL, this.elL, false]] as const) {
        part(stage, "gunUpper", sh, [paint(at(S.CreateCapsule("u", { height: 0.32, radius: 0.055, tessellation: 8 }, scene), [0, -0.15, 0]), e.body)], this.skin);
        const fore = [
          paint(at(S.CreateCapsule("f", { height: 0.3, radius: 0.05, tessellation: 8 }, scene), [0, -0.14, 0]), e.body),
          paint(at(S.CreateSphere("hand", { diameter: 0.1, segments: 6 }, scene), [0, -L2, 0]), e.dark),
        ];
        if (gun) {
          // the gun continues the forearm line (local -y), grip in the hand, sight on top (+z)
          fore.push(paint(at(S.CreateBox("slide", { width: 0.13, height: 0.5, depth: 0.19 }, scene), [0, -L2 - 0.2, 0.07]), GUN_BODY));
          fore.push(paint(at(S.CreateCylinder("barrel", { diameter: 0.1, height: 0.26, tessellation: 10 }, scene), [0, -L2 - 0.56, 0.08]), GUN_DARK));
          fore.push(paint(at(S.CreateBox("drum", { width: 0.18, height: 0.16, depth: 0.15 }, scene), [0, -L2 - 0.06, 0.06]), GUN_DARK));
          fore.push(paint(at(S.CreateBox("grip", { width: 0.07, height: 0.07, depth: 0.16 }, scene), [0, -L2 + 0.02, -0.03]), GUN_DARK));
        }
        part(stage, "gunFore", el, fore, this.skin);
      }
      part(stage, "gunStrip", this.elR, [
        at(S.CreateBox("rail", { width: 0.035, height: 0.46, depth: 0.035 }, scene), [0, -L2 - 0.2, 0.175]),
        at(S.CreateBox("railSide", { width: 0.02, height: 0.36, depth: 0.03 }, scene), [0.07, -L2 - 0.22, 0.07]),
        at(S.CreateTorus("muzzleRing", { diameter: 0.12, thickness: 0.03, tessellation: 12 }, scene), [0, -L2 - 0.69, 0.08]),
      ], this.glow, { outline: false, shadow: false });
      for (const [hip, kn] of [[this.hipR, this.knR], [this.hipL, this.knL]] as const) {
        part(stage, "gunThigh", hip, [paint(at(S.CreateCapsule("t", { height: 0.48, radius: 0.07, tessellation: 8 }, scene), [0, -0.22, 0]), e.dark)], this.skin);
        part(stage, "gunShin", kn, [
          paint(at(S.CreateCapsule("s", { height: 0.46, radius: 0.06, tessellation: 8 }, scene), [0, -0.22, 0]), e.dark),
          paint(at(S.CreateBox("boot", { width: 0.12, height: 0.1, depth: 0.24 }, scene), [0, -0.46, 0.05]), e.body),
        ], this.skin);
      }
    }
    // enemy colour, a lighter core: never the white the hero's lock-on uses
    const eye = hex(e.eye);
    this.laser = new Beam(stage, "gunLaser", Color3.Lerp(eye, Color3.White(), 0.3), eye);
    this.dot = Color4.FromColor3(eye, 1);
    this.chain = [this.root, this.tilt, this.squash, this.facing, this.hips, this.torso];
    aimQuatToRef([0.25, -0.9, 0.3], 0, [1, 0, 0], this.idleQ);
  }

  protected reset(): void {
    this.aimK = this.recoil = 0;
    this.laser.hide();
  }

  protected eyes(out: Vector3): Vector3 {
    return out.copyFrom(this.head.getAbsolutePosition()).addInPlaceFromFloats(0, 0.01, 0);
  }

  override onTell(move: Parameters<EnemyRig["onTell"]>[0]): void {
    super.onTell(move);
    this.env.vfx.flare(this.muzzleN.getAbsolutePosition(), this.tmpC.set(1, 1, 1, 1), 0.9, 0.14);
  }

  /** The shot left the barrel (the view calls this on the gunner's `shot` event). */
  fired(): void {
    this.recoil = 1;
  }

  /** Muzzle in world space (the shot's flash sits on the drawn gun, not the sim's shot origin). */
  muzzle(out: Vector3): Vector3 {
    for (const n of [...this.chain, this.shR, this.elR, this.muzzleN]) n.computeWorldMatrix(true);
    return out.copyFrom(this.muzzleN.absolutePosition);
  }

  protected pose(dt: number, t: number): void {
    const a = this.act, v = a.view, m = v.move, p = a.p;
    const shooting = m?.id === "gunner.shot" && p >= 0;
    const aiming = shooting ? K(p, [[0, 0], [0.25, 1], [2.3, 1], [2.9, 0]]) : 0;
    this.aimK = this.ap(this.aimK, aiming, 14, dt);
    this.recoil = Math.max(0, this.recoil - dt * 4);
    // walk: legs swing with ground speed, or with how fast its feet travel round a turn on the spot
    const gait = Math.max(a.speed, shooting ? 0 : Math.abs(a.turn) * PIVOT_R);
    let swing = 0, bob = 0;
    if (gait > 0.4 && !shooting) {
      this.stride += dt * (4 + gait * 1.6);
      swing = Math.sin(this.stride) * Math.min(1, gait / 4);
      bob = Math.abs(Math.cos(this.stride)) * 0.04;
    }
    this.hipR.rotation.x = -swing * 0.6;
    this.hipL.rotation.x = swing * 0.6;
    this.knR.rotation.x = Math.max(0, swing) * 0.8;
    this.knL.rotation.x = Math.max(0, -swing) * 0.8;
    this.hips.position.y = 0.95 - this.aimK * 0.05 + bob + Math.sin(t * 2) * 0.01;
    // side-on shooting stance: body turns a little, leans back on recoil
    this.torso.rotation.set(0.05 - this.recoil * 0.15, this.aimK * -0.25, 0);
    this.head.rotation.set(0, this.aimK * 0.2, 0);

    // right arm: straight down the aim line (in torso space), blended from the lowered idle pose
    for (const n of this.chain) n.computeWorldMatrix(true);
    this.torso.getWorldMatrix().invertToRef(this.inv);
    Vector3.TransformNormalFromFloatsToRef(v.aim.x, v.aim.y + this.recoil * 0.45, v.aim.z, this.inv, this.aimL);
    this.aimL.normalize();
    aimQuatToRef([this.aimL.x, this.aimL.y, this.aimL.z], 0, [0, 0, 1], this.aimQ);
    Quaternion.SlerpToRef(this.idleQ, this.aimQ, this.aimK, this.shR.rotationQuaternion!);
    Quaternion.RotationAxisToRef(Vector3.RightReadOnly, -0.5 * (1 - this.aimK), this.elR.rotationQuaternion!);
    // left hand steadies the gun while aiming, hangs otherwise
    this.a.copyFrom(this.aimL).scaleInPlace(L1 + L2 * 0.8).addInPlace(this.shR.position);
    this.b.set(-0.28, 0.2, 0.18);
    Vector3.LerpToRef(this.b, this.a, this.aimK, this.a);
    reach(this.shL, this.elL, L1, L2, this.a, [-1, -0.5, -0.3]);

    this.updateLaser(shooting ? m : null, a.f, a.tell, t);
  }

  private updateLaser(m: Parameters<typeof dangerFrame>[0] | null, f: number, tell: number, t: number): void {
    if (!m || tell < 0 || this.act.dead >= 0) {
      this.laser.hide();
      return;
    }
    const danger = dangerFrame(m);
    const lock = ENEMY_ATTACKS.get(m.id)?.aimLock ?? 0;
    const locked = f >= danger - lock;
    for (const n of [this.shR, this.elR, this.muzzleN]) n.computeWorldMatrix(true);
    this.a.copyFrom(this.muzzleN.absolutePosition);
    const aim = this.act.view.aim;
    this.b.set(this.a.x + aim.x * LASER, this.a.y + aim.y * LASER, this.a.z + aim.z * LASER);
    const last = danger - f < 4;
    const width = locked ? (last ? 0.07 : 0.05) : 0.025;
    const fade = locked ? (last ? 1.2 + Math.sin(t * 90) * 0.5 : 1) : 0.35 + tell * 0.35 + Math.sin(t * 40) * 0.12;
    this.laser.mat.setFloat("falloff", locked ? 0.35 : 0.9);
    this.laser.set(this.a, this.b, width, fade, this.env.vfx.cam);
    // the line visibly starts at the gun: a glowing dot on the muzzle
    this.env.vfx.flare(this.a, this.dot, locked ? 0.32 : 0.2, 0.04);
  }
}
