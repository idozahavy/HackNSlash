import { Color3, Matrix, Mesh, MeshBuilder, PointLight, Quaternion, StandardMaterial, TransformNode, Vector3, type AbstractMesh, type Material } from "@babylonjs/core";
import type { FighterView, MoveDef } from "../../combat/types";
import { Ribbon } from "../fx/ribbon";
import { hex, type Stage } from "../stage";
import { GUARD_Q, HURT_Q, anchorsOf, sampleCharge, sampleLanding, sampleMove, trackFor, trailWindows } from "./moveAnims";
import {
  JOINTS, POSE_QUATS, aimQuatToRef, blendPose, clonePose, copyPose, eulerQuatToRef, type Joint, type PoseName, type PoseQuats,
} from "./poses";

const easeOut3 = (t: number) => 1 - Math.pow(1 - t, 3);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const DEG = Math.PI / 180;

/** What the rig acts out this frame, from the fighter's combat state (or a view-only preview). */
export interface HeroAct {
  state: FighterView["state"];
  move: MoveDef | null;
  /** Fractional frames into `move` (render-interpolated). */
  f: number;
  /** Fractional frames since a plunge touched down, -1 while not landed. */
  landF: number;
  chargeLevel: 0 | 1 | 2;
  bladeOut: boolean;
  surge: boolean;
}

/** Where the rig root was `back` frames before now (render time), for world-space trails. */
export type RootHistory = (back: number, out: Vector3) => void;

/** Trail history per move, in frames: long for lunges (the trail stretches along the dash), short for stabs. */
const TRAIL_HIST: Record<string, number> = { "blade.flurry": 2, "blade.thrust": 7, "blade.lunge": 6, "blade.plunge": 7, "blade.airSpin": 3.5, "blade.sweep": 3 };
const TRAIL_STEP = 0.125; // frames between trail samples (fast spins turn ~8 degrees per sample)
const TRAIL_MAX = 60;
const TRAIL_FOLLOW = 2; // frames past a window's end that still extend the trail
const TRAIL_FADE = 6; // frames for the finished trail to fade

/**
 * The hero built from primitives: long coat, swept hair, sword in the right hand.
 * Drawn from sim state only (position, yaw, motion, combat); it never changes the sim.
 *
 * Pose sources: a locomotion pose (idle/run/jump...), a move's pose track sampled at the current
 * move frame, or a stance (charge level, guard, hurt). Switching source cross-fades from whatever
 * was on screen, so chains, cancels and blend-outs never pop. The run cycle is a layer on top,
 * weighted by speed and faded out while acting.
 */
export class HeroRig {
  readonly root: TransformNode;
  private readonly hips: TransformNode;
  private readonly tails = {} as Record<"R" | "L", TransformNode>;
  private legSwing = 0;
  private readonly j = {} as Record<Joint, TransformNode>;
  private sword!: TransformNode;
  private bladeBase!: TransformNode;
  private bladeTip!: TransformNode;
  private edgeMat!: StandardMaterial;
  private readonly trail: Ribbon;
  /** Right-arm chain root to blade, in parent order, for forced world-matrix updates. */
  private chain: TransformNode[] = [];
  private gripChain: TransformNode[] = [];
  // pose state
  private pose: PoseName = "idle";
  private locoDur = 0.15;
  private srcKey = "loco:idle";
  private lastF = 0;
  private readonly target: PoseQuats = clonePose(POSE_QUATS.idle);
  private readonly shown: PoseQuats = clonePose(POSE_QUATS.idle);
  private readonly from: PoseQuats = clonePose(POSE_QUATS.idle);
  private readonly tmpPose: PoseQuats = clonePose(POSE_QUATS.idle);
  private blending = false;
  private blendT = 0;
  private blendDur = 0.1;
  private snapNext = false;
  private run = 0;
  private airLegs = 0;
  private glow = 0.25;
  // scratch
  private readonly q = new Quaternion();
  private readonly q2 = new Quaternion();
  private readonly v = new Vector3();
  private readonly v2 = new Vector3();
  private readonly mInv = new Matrix();
  private readonly edgeBase: Color3;
  private readonly edgeHot: Color3;
  private readonly edgeSurge: Color3;
  /** Blade tip / base in world space after the last update (VFX anchor points). */
  readonly tipWorld = new Vector3();
  readonly baseWorld = new Vector3();

  constructor(private readonly stage: Stage) {
    const { scene, look } = stage;
    const h = look.hero;
    this.root = new TransformNode("hero", scene);
    this.root.parent = stage.root;
    const hips = (this.hips = new TransformNode("hips", scene));
    hips.parent = this.root;
    hips.position.y = 0.98;
    hips.rotationQuaternion = Quaternion.Identity();
    // soft key light that only lights the hero, so the player character always reads first
    // (lighting the floor too made a bright hot spot around the feet)
    const key = new PointLight("heroKey", new Vector3(0.6, 2.6, -1.8), scene);
    key.parent = this.root;
    key.diffuse = hex(look.heroLight.color);
    key.intensity = look.heroLight.intensity;
    key.range = 6;
    key.specular = hex("#000000");
    const heroMeshes: AbstractMesh[] = [];

    const body = stage.mat("heroBody", h.body), coat = stage.mat("heroCoat", h.coat), skin = stage.mat("heroSkin", h.skin);
    const hair = stage.mat("heroHair", h.hair), trim = stage.mat("heroTrim", h.trim, { spec: 0.6 });
    const part = <T extends AbstractMesh>(mesh: T, parent: TransformNode, mat: typeof body, pos?: [number, number, number]): T => {
      mesh.parent = parent;
      mesh.material = mat;
      mesh.isPickable = false;
      if (pos) mesh.position.set(...pos);
      stage.caster(mesh);
      stage.outline(mesh);
      heroMeshes.push(mesh);
      return mesh;
    };
    const node = (name: string, parent: TransformNode, pos: [number, number, number]) => {
      const n = new TransformNode(name, scene);
      n.parent = parent;
      n.position.set(...pos);
      n.rotationQuaternion = Quaternion.Identity();
      return n;
    };
    const J = this.j;
    J.torso = node("torso", hips, [0, 0.02, 0]);
    part(MeshBuilder.CreateCapsule("chest", { height: 0.66, radius: 0.19, tessellation: 12 }, scene), J.torso, body, [0, 0.3, 0]).scaling.set(1.12, 1, 0.8);
    part(MeshBuilder.CreateCylinder("coatTop", { diameterTop: 0.5, diameterBottom: 0.42, height: 0.5, tessellation: 14 }, scene), J.torso, coat, [0, 0.36, -0.01]).scaling.z = 0.78;
    part(MeshBuilder.CreateCylinder("collar", { diameterTop: 0.36, diameterBottom: 0.44, height: 0.16, tessellation: 14 }, scene), J.torso, coat, [0, 0.62, -0.02]);
    part(MeshBuilder.CreateTorus("belt", { diameter: 0.38, thickness: 0.05, tessellation: 18 }, scene), J.torso, trim, [0, 0.07, 0]).scaling.z = 0.8;
    J.head = node("head", J.torso, [0, 0.72, 0]);
    part(MeshBuilder.CreateSphere("skull", { diameter: 0.3, segments: 14 }, scene), J.head, skin, [0, 0.1, 0.01]).scaling.set(0.92, 1.05, 1);
    part(MeshBuilder.CreateSphere("hairCap", { diameter: 0.33, segments: 12, slice: 0.62 }, scene), J.head, hair, [0, 0.13, -0.02]);
    for (const [x, y, z, rx, rz] of [[0.06, 0.22, -0.1, -70, -12], [-0.06, 0.22, -0.1, -70, 12], [0, 0.26, -0.06, -60, 0], [0.12, 0.16, -0.1, -85, -35], [-0.12, 0.16, -0.1, -85, 35]] as const) {
      const s = part(MeshBuilder.CreateCylinder("spike", { diameterTop: 0, diameterBottom: 0.1, height: 0.3, tessellation: 6 }, scene), J.head, hair, [x, y, z]);
      s.rotation.set((rx * Math.PI) / 180, 0, (rz * Math.PI) / 180);
    }
    for (const side of ["R", "L"] as const) {
      const sx = side === "R" ? 1 : -1;
      const sh = (J[`sh${side}`] = node(`sh${side}`, J.torso, [sx * 0.29, 0.58, 0]));
      part(MeshBuilder.CreateSphere("pauldron", { diameter: 0.2, segments: 10 }, scene), sh, coat);
      part(MeshBuilder.CreateCapsule("upper", { height: 0.36, radius: 0.07, tessellation: 10 }, scene), sh, coat, [0, -0.17, 0]);
      const el = (J[`el${side}`] = node(`el${side}`, sh, [0, -0.33, 0]));
      part(MeshBuilder.CreateCapsule("fore", { height: 0.33, radius: 0.058, tessellation: 10 }, scene), el, body, [0, -0.15, 0]);
      const hand = node(`hand${side}`, el, [0, -0.33, 0]);
      part(MeshBuilder.CreateSphere("fist", { diameter: 0.12, segments: 8 }, scene), hand, skin);
      if (side === "R") {
        J.wrR = hand;
        this.buildSword(hand);
      }
      const hip = (J[`hip${side}`] = node(`hip${side}`, hips, [sx * 0.11, -0.02, 0]));
      part(MeshBuilder.CreateCapsule("thigh", { height: 0.5, radius: 0.085, tessellation: 10 }, scene), hip, body, [0, -0.23, 0]);
      const kn = (J[`kn${side}`] = node(`kn${side}`, hip, [0, -0.46, 0]));
      part(MeshBuilder.CreateCapsule("shin", { height: 0.5, radius: 0.07, tessellation: 10 }, scene), kn, body, [0, -0.23, 0]);
      part(MeshBuilder.CreateBox("boot", { width: 0.14, height: 0.12, depth: 0.26 }, scene), kn, coat, [0, -0.47, 0.05]);
    }
    // Coat: two back panels that overlap at the spine, each swinging with its own leg so the
    // run reads through the coat (one solid skirt hid the legs completely).
    const tailMat = stage.mat("heroCoatTail", h.coat, { rimScale: 0.25 }); // double-sided: a full rim would glow on the inside
    const ARC = 0.3; // fraction of a full cylinder per panel
    for (const side of ["R", "L"] as const) {
      const panelNode = new TransformNode(`tail${side}`, scene);
      panelNode.parent = hips;
      panelNode.position.set(0, 0.05, -0.02);
      const panel = part(MeshBuilder.CreateCylinder(`tail${side}`, { diameterTop: 0.44, diameterBottom: 0.44 + h.coatLength * 0.55, height: h.coatLength, tessellation: 12, arc: ARC, enclose: false, sideOrientation: Mesh.DOUBLESIDE }, scene), panelNode, tailMat, [0, -h.coatLength / 2, 0]);
      // Babylon's cylinder arc starts at +X and sweeps toward -Z; rotate so the panel's centre points back-left/right.
      const c = ARC * Math.PI;
      const want = Math.atan2(side === "R" ? 0.57 : -0.57, -0.82);
      panel.rotation.y = want - Math.atan2(Math.cos(c), -Math.sin(c));
      this.tails[side] = panelNode;
    }
    // Assign after building: Babylon treats an empty include list as "light everything" and
    // only resyncs the list's meshes on later pushes, which left the floor lit.
    key.includedOnlyMeshes = heroMeshes;
    this.chain = [this.root, hips, J.torso, J.shR, J.elR, J.wrR, this.sword, this.bladeBase, this.bladeTip];
    this.gripChain = [this.root, hips, J.torso, J.shR, J.elR, J.wrR, J.shL];

    this.edgeBase = hex(look.hero.glow).scale(0.25);
    this.edgeHot = hex(look.slash[1]);
    this.edgeSurge = hex(look.magic.surge);
    this.trail = new Ribbon(stage, "bladeTrail", TRAIL_MAX, hex(look.slash[0]), hex(look.slash[1]), 2.2);
  }

  private buildSword(hand: TransformNode): void {
    const { scene, look } = this.stage;
    const sword = (this.sword = new TransformNode("sword", scene));
    sword.parent = hand;
    const mk = (m: Mesh, mat: Material, pos: [number, number, number]) => {
      m.parent = sword;
      m.material = mat;
      m.position.set(...pos);
      m.isPickable = false;
      this.stage.caster(m);
      return m;
    };
    mk(MeshBuilder.CreateCylinder("grip", { diameter: 0.045, height: 0.24 }, scene), this.stage.mat("grip", look.hero.body), [0, -0.02, 0]);
    mk(MeshBuilder.CreateBox("guard", { width: 0.34, height: 0.05, depth: 0.07 }, scene), this.stage.mat("guardM", look.hero.trim, { spec: 0.6 }), [0, -0.13, 0]);
    mk(MeshBuilder.CreateBox("blade", { width: 0.1, height: 1.15, depth: 0.025 }, scene), this.stage.mat("bladeM", "#b9bfcc", { spec: 0.7, power: 160, rimScale: 0.4 }), [0, -0.72, 0]);
    this.edgeMat = this.stage.emissive("edgeM", look.hero.glow, 0.25);
    mk(MeshBuilder.CreateBox("edge", { width: 0.02, height: 1.1, depth: 0.03 }, scene), this.edgeMat, [0.055, -0.72, 0]);
    // trail anchors: a band over the outer two thirds of the blade reads as a crescent, not a fan
    this.bladeBase = new TransformNode("bladeBase", scene);
    this.bladeBase.parent = sword;
    this.bladeBase.position.y = -0.5;
    this.bladeTip = new TransformNode("bladeTip", scene);
    this.bladeTip.parent = sword;
    this.bladeTip.position.y = -1.34;
  }

  /** Locomotion pose; takes effect when no move or stance is playing. */
  setPose(name: PoseName, dur = 0.12): void {
    this.pose = name;
    this.locoDur = Math.max(dur, 0.001);
  }

  /** The next source change shows its pose at once (debug previews). */
  snap(): void {
    this.snapNext = true;
  }

  /**
   * @param speed horizontal speed (m/s) for the run cycle and coat flutter
   * @param airborne whether the hero is off the ground
   */
  update(dt: number, t: number, pos: Vector3, yaw: number, speed: number, airborne: boolean, act: HeroAct, rootAt: RootHistory): void {
    const m = act.move;
    const acting = m !== null || act.state === "charge" || act.state === "guard" || act.state === "hurt";

    // 1. pick the source and cross-fade when it changes
    const key = m ? (act.landF >= 0 ? "land:" : "move:") + m.id : acting ? act.state + act.chargeLevel : "loco:" + this.pose;
    const restarted = m !== null && key === this.srcKey && act.f + 0.5 < this.lastF;
    if (key !== this.srcKey || restarted) this.beginBlend(this.srcKey, key, m);
    this.srcKey = key;
    this.lastF = act.f;

    // 2. the target pose for this frame
    const T = this.target;
    if (m) {
      if (act.landF >= 0) sampleLanding(m, act.landF, T);
      else sampleMove(m, act.f, T);
    } else if (act.state === "charge") {
      sampleCharge(act.chargeLevel, T);
      // tremble grows with the charge: the body strains to hold it
      const k = 0.4 + act.chargeLevel * 0.8;
      T.torso.multiplyInPlace(eulerQuatToRef(Math.sin(t * 47) * 0.8 * k, Math.sin(t * 39 + 1) * 0.9 * k, 0, this.q));
    } else if (act.state === "guard") copyPose(GUARD_Q, T);
    else if (act.state === "hurt") copyPose(HURT_Q, T);
    else copyPose(POSE_QUATS[this.pose], T);
    // a ground move carried into the air (launcher follow jump) tucks its legs
    this.airLegs = lerp(this.airLegs, m && !m.air && airborne ? 1 : 0, 1 - Math.exp(-14 * dt));
    if (this.airLegs > 0.01) for (const jn of LEGS) Quaternion.SlerpToRef(T[jn], POSE_QUATS.jump[jn], this.airLegs, T[jn]);

    // 3. blend from the snapshot
    if (this.blending) {
      this.blendT += dt;
      const k = easeOut3(Math.min(1, this.blendT / this.blendDur));
      blendPose(this.from, T, k, this.shown, true);
      if (k >= 1) this.blending = false;
    } else copyPose(T, this.shown);

    // 4. trail first: it poses the arm chain at earlier frames, the real pose goes on after
    this.updateTrail(act, yaw, rootAt);

    // 5. apply
    this.applyPose(this.shown, t);
    this.runLayer(dt, t, speed, airborne, acting);
    this.root.position.copyFrom(pos);
    this.root.rotation.y = yaw;
    this.coat(t, speed, airborne, acting);
    this.sword.setEnabled(act.bladeOut);
    this.gripLayer(this.shown.grip, act.bladeOut);

    // 6. blade glow: charge levels, active swings, surge
    let want = 0.25;
    if (act.state === "charge") want = act.chargeLevel === 2 ? 2.4 + Math.sin(t * 26) * 0.5 : act.chargeLevel === 1 ? 1.3 : 0.5;
    else if (m && this.inWindow(m, act.f)) want = 1.1;
    if (act.surge) want = Math.max(want, 1.2);
    this.glow = lerp(this.glow, want, 1 - Math.exp(-18 * dt));
    const hot = Math.min(1, (this.glow - 0.25) / 1.2);
    Color3.LerpToRef(this.edgeBase, act.surge ? this.edgeSurge : this.edgeHot, Math.max(0, hot), this.edgeMat.emissiveColor);
    this.edgeMat.emissiveColor.scaleToRef(Math.max(1, this.glow), this.edgeMat.emissiveColor);

    for (const n of this.chain) n.computeWorldMatrix(true);
    this.tipWorld.copyFrom(this.bladeTip.absolutePosition);
    this.baseWorld.copyFrom(this.bladeBase.absolutePosition);
  }

  private beginBlend(prev: string, next: string, m: MoveDef | null): void {
    if (this.snapNext) {
      this.snapNext = false;
      this.blending = false;
      return;
    }
    copyPose(this.shown, this.from);
    this.blendT = 0;
    this.blending = true;
    if (next.startsWith("move:") && m) {
      // quick enough that short windups (4 frames) still reach their cocked pose
      this.blendDur = Math.min(0.05, ((anchorsOf(m)[1] ?? 6) * 0.5) / 60);
    } else if (next.startsWith("land:")) this.blendDur = 0.03;
    else if (next.startsWith("charge")) this.blendDur = prev.startsWith("charge") ? 0.15 : 0.12;
    else if (next.startsWith("loco:")) this.blendDur = prev.startsWith("loco:") ? this.locoDur : 0.12;
    else this.blendDur = 0.06;
  }

  private applyPose(p: PoseQuats, t: number): void {
    for (const jn of JOINTS) this.j[jn].rotationQuaternion!.copyFrom(p[jn]);
    const breathe = this.srcKey === "loco:idle" ? Math.sin(t * 2.2) * 0.012 : 0;
    this.applyScalars(p, breathe);
  }

  private applyScalars(p: PoseQuats, lift: number): void {
    this.hips.position.set(0, 0.98 - p.crouch * 0.42 + lift, p.fwd);
    Quaternion.RotationYawPitchRollToRef(p.spin * DEG, p.tip * DEG, 0, this.hips.rotationQuaternion!);
  }

  /** Run cycle blended over the pose by speed; fades out while a move or stance plays. */
  private runLayer(dt: number, t: number, speed: number, airborne: boolean, acting: boolean): void {
    this.run = lerp(this.run, !acting && !airborne && speed > 0.5 ? Math.min(1, speed / 7.5) : 0, 1 - Math.exp(-12 * dt));
    if (this.run <= 0.01) {
      this.legSwing = 0;
      return;
    }
    const J = this.j, s = this.run, q = this.q;
    const ph = t * 15;
    const swing = Math.sin(ph);
    this.legSwing = swing * s;
    const mix = (n: TransformNode) => Quaternion.SlerpToRef(n.rotationQuaternion!, q, s, n.rotationQuaternion!);
    aimQuatToRef([0.1, -1, swing * 0.9], 0, undefined, q); mix(J.hipR);
    aimQuatToRef([-0.1, -1, -swing * 0.9], 0, undefined, q); mix(J.hipL);
    eulerQuatToRef(Math.max(0, Math.cos(ph)) * 80, 0, 0, q); mix(J.knR);
    eulerQuatToRef(Math.max(0, -Math.cos(ph)) * 80, 0, 0, q); mix(J.knL);
    // the free (left) arm swings against the legs; the sword arm only bobs so the blade stays readable
    aimQuatToRef([-0.3, -1, swing * 0.8], 0, undefined, q); mix(J.shL);
    eulerQuatToRef(-40 - Math.max(0, swing) * 40, 0, 0, q); mix(J.elL);
    J.torso.rotationQuaternion!.multiplyInPlace(eulerQuatToRef(0, swing * 8 * s, 0, this.q2));
    this.hips.position.y += Math.abs(Math.sin(ph)) * 0.06 * s;
  }

  /** Coat flare. Capped well below horizontal: past ~60 degrees the open coat pointed at the
   * camera and its inside faces caught the full rim light as a white streak on the floor. */
  private coat(t: number, speed: number, airborne: boolean, acting: boolean): void {
    const flutter = Math.min(1, speed / 10) + (acting ? 0.25 : 0);
    const base = Math.min(1.0, 0.1 + flutter * 0.75 + (airborne ? 0.3 : 0)) + Math.sin(t * 9) * 0.05 * (0.3 + flutter);
    // each panel is pushed forward by its leg (positive swing = right leg forward)
    this.tails.R.rotation.x = base - this.legSwing * 0.45;
    this.tails.L.rotation.x = base + this.legSwing * 0.45;
  }

  /** Two-handed grip: the left arm reaches for the hilt just below the right fist. */
  private gripLayer(grip: number, bladeOut: boolean): void {
    if (grip < 0.01 || !bladeOut) return;
    const J = this.j;
    for (const n of this.gripChain) n.computeWorldMatrix(true);
    // pommel side of the grip = the hand's +y
    const hm = J.wrR.getWorldMatrix();
    Vector3.TransformNormalFromFloatsToRef(0, 1, 0, hm, this.v);
    this.v.scaleInPlace(0.13).addInPlace(J.wrR.absolutePosition);
    this.v.subtractInPlace(J.shL.absolutePosition);
    J.torso.getWorldMatrix().invertToRef(this.mInv);
    Vector3.TransformNormalToRef(this.v, this.mInv, this.v2);
    aimQuatToRef([this.v2.x, this.v2.y, this.v2.z], 0, undefined, this.q);
    Quaternion.SlerpToRef(J.shL.rotationQuaternion!, this.q, grip, J.shL.rotationQuaternion!);
    Quaternion.SlerpToRef(J.elL.rotationQuaternion!, this.q2.set(0, 0, 0, 1), grip, J.elL.rotationQuaternion!);
  }

  private inWindow(m: MoveDef, f: number): boolean {
    for (const h of m.hits) if (f >= h.from - 1 && f < h.to + 1) return true;
    return false;
  }

  /**
   * Blade trail. The track is re-sampled at earlier move frames (every quarter frame) and the arm
   * chain is posed for each sample, so the ribbon follows the exact arc the blade swept even at
   * low frame rates and in paused debug previews. Root motion comes from `rootAt`, so a dash
   * leaves its streak in world space.
   */
  private updateTrail(act: HeroAct, yaw: number, rootAt: RootHistory): void {
    const m = act.move;
    const tr = m && act.landF < 0 && act.bladeOut ? trackFor(m) : undefined;
    const wins = m && tr?.trail ? trailWindows(m) : [];
    let win: [number, number] | undefined;
    for (const w of wins) if (act.f >= w[0]) win = w;
    if (!m || !win) {
      this.trail.end(0);
      return;
    }
    const [a, b] = win;
    const end = b + TRAIL_FOLLOW;
    const head = Math.min(act.f, end);
    const fade = act.f <= end ? 1 : 1 - (act.f - end) / TRAIL_FADE;
    if (fade <= 0) {
      this.trail.end(0);
      return;
    }
    const hist = TRAIL_HIST[m.id] ?? 4.5;
    const tail = Math.max(a, head - hist);
    const n = Math.min(TRAIL_MAX, Math.floor((head - tail) / TRAIL_STEP) + 1);
    const P = this.tmpPose, J = this.j;
    this.trail.begin();
    for (let i = 0; i < n; i++) {
      const sf = head - i * TRAIL_STEP;
      sampleMove(m, sf, P);
      for (const jn of ARM_CHAIN) J[jn].rotationQuaternion!.copyFrom(P[jn]);
      this.applyScalars(P, 0);
      rootAt(act.f - sf, this.root.position);
      this.root.rotation.y = yaw;
      for (const node of this.chain) node.computeWorldMatrix(true);
      this.trail.push(this.bladeBase.absolutePosition, this.bladeTip.absolutePosition);
    }
    this.trail.end(fade);
  }
}

const ARM_CHAIN = ["torso", "shR", "elR", "wrR"] as const;
const LEGS = ["hipR", "knR", "hipL", "knL"] as const;
