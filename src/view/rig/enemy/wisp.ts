import { Color4, MeshBuilder, Vector3, type AbstractMesh, type StandardMaterial, type TransformNode } from "@babylonjs/core";
import { hex, type Stage } from "../../stage";
import { EnemyRig, type RigEnv } from "./base";
import { K, at, node, paint, part } from "./kit";
import { buildEnemyModel } from "./modelParts";

const TAIL = [0.34, 0.25, 0.17];
/** Skin that casts no shadow (as the primitive wisp: only the shell and the first tail blob cast). */
const WISP_NO_SHADOW: ReadonlySet<string> = new Set(["wispTail1", "wispTail2", "wispHandR", "wispHandL"]);

/**
 * Wisp: a floating orb creature with a porcelain mask, a glowing halo, a trailing tail and two
 * floating hands. Cast (wisp.cast): the hands rise and gather a growing orb in front of the mask
 * while the halo spins up; at the release frame the orb leaves (the sim's projectile takes over)
 * and the hands fling forward along the aim.
 */
export class WispRig extends EnemyRig {
  private readonly float: TransformNode;
  private readonly core: TransformNode;
  /** The ring (the primitive mesh, or wisp.glb's wispHalo node): tilted and spun every frame. */
  private readonly halo: TransformNode;
  private readonly tail: TransformNode[] = [];
  private readonly handR: TransformNode;
  private readonly handL: TransformNode;
  private readonly orb: AbstractMesh;
  private readonly orbMat: StandardMaterial;
  private readonly eyeNode: TransformNode;
  private spin = 0;
  private pitch = 0;
  /** Tail swing (rad) trailing a turn. */
  private drag = 0;
  private readonly hr = new Vector3();
  private readonly hl = new Vector3();
  private readonly aura: Color4;
  private auraAcc = 0;

  constructor(stage: Stage, env: RigEnv) {
    super(stage, env, "wisp", 0.5, 0.3);
    const { scene } = stage;
    const e = this.look.enemy;
    const S = MeshBuilder;
    this.float = node(stage, "wispFloat", this.facing, [0, 0.5, 0]);
    this.core = node(stage, "wispCore", this.float);
    this.eyeNode = node(stage, "wispEyes", this.core, [0, 0.06, 0.44]);
    let parent: TransformNode = this.float;
    for (let i = 0; i < TAIL.length; i++) {
      const n = node(stage, "wispTail" + i, parent, i === 0 ? [0, -0.22, -0.3] : [0, -0.08, -0.2]);
      this.tail.push(n);
      parent = n;
    }
    // floating hands at its sides (R = +x: the wisp faces +z)
    this.handR = node(stage, "wispHandR", this.float, [0.55, -0.05, 0.15]);
    this.handL = node(stage, "wispHandL", this.float, [-0.55, -0.05, 0.15]);
    // the halo glows in the magic accent (the enemy "horn" colour), not the eye colour
    const haloMat = stage.emissive("wispHaloM", e.horn, 1.3);
    const wm = stage.models.get("wisp");
    if (wm) {
      // the halo is a node here (wisp.glb's ring lies flat under it); pose() tilts and spins it like the primitive ring
      this.halo = node(stage, "wispHalo", this.core, [0, 0.02, 0]);
      const [t0, t1, t2] = this.tail as [TransformNode, TransformNode, TransformNode];
      buildEnemyModel(stage, wm, {
        nodes: { wisp: this.facing, wispFloat: this.float, wispCore: this.core, wispEyes: this.eyeNode, wispHalo: this.halo, wispTail0: t0, wispTail1: t1, wispTail2: t2, wispHandR: this.handR, wispHandL: this.handL },
        glow: (_n, mat) => (mat === "halo" ? haloMat : this.glow),
        noShadow: WISP_NO_SHADOW,
      });
    } else {
      part(stage, "wispShell", this.core, [
        paint(at(S.CreateSphere("shell", { diameter: 0.72, segments: 14 }, scene), [0, 0, 0]), e.body),
        paint(at(S.CreateSphere("mask", { diameter: 0.52, segments: 12 }, scene), [0, 0.04, 0.2], [0, 0, 0], [1, 0.85, 0.5]), "#d8d0e8"),
        paint(at(S.CreateCylinder("hood", { diameterTop: 0, diameterBottom: 0.5, height: 0.42, tessellation: 8 }, scene), [0, 0.36, -0.1], [-0.55, 0, 0]), e.dark),
      ], this.skin);
      part(stage, "wispEyes", this.eyeNode, [
        at(S.CreateBox("eR", { width: 0.1, height: 0.035, depth: 0.03 }, scene), [0.1, 0, 0], [0, 0, -0.3]),
        at(S.CreateBox("eL", { width: 0.1, height: 0.035, depth: 0.03 }, scene), [-0.1, 0, 0], [0, 0, 0.3]),
      ], this.glow, { outline: false, shadow: false });
      this.halo = part(stage, "wispHalo", this.core, [at(S.CreateTorus("halo", { diameter: 0.98, thickness: 0.035, tessellation: 32 }, scene), [0, 0.02, 0], [0.35, 0, 0.15])], haloMat, { outline: false, shadow: false });
      this.tail.forEach((n, i) => {
        part(stage, "wispTail", n, [paint(at(S.CreateSphere("t", { diameter: TAIL[i]!, segments: 8 }, scene), [0, 0, 0]), i === TAIL.length - 1 ? e.horn : e.body)], this.skin, { shadow: i === 0 });
      });
      for (const n of [this.handR, this.handL]) {
        const pieces = [paint(at(S.CreateSphere("palm", { diameter: 0.17, segments: 8 }, scene), [0, 0, 0]), "#d8d0e8")];
        for (const dx of [-0.05, 0, 0.05]) pieces.push(paint(at(S.CreateCylinder("f", { diameterTop: 0, diameterBottom: 0.04, height: 0.16, tessellation: 5 }, scene), [dx, 0.02, 0.1], [Math.PI / 2 - 0.3, 0, 0]), e.dark));
        part(stage, "wispHand", n, pieces, this.skin, { shadow: false });
      }
    }
    this.orbMat = stage.emissive("wispOrbM", e.horn, 1.8);
    // the orb shows only while it casts (pose() toggles it): never in the shared idle glow mesh (kit.ts rigGlow)
    this.orb = part(stage, "wispOrb", this.float, [at(S.CreateSphere("orb", { diameter: 0.34, segments: 12 }, scene), [0, 0, 0])], this.orbMat, { outline: false, shadow: false, share: false });
    this.aura = Color4.FromColor3(hex(e.horn), 1);
    this.lieOnDeath = 0.6;
  }

  protected reset(): void {
    this.spin = this.pitch = this.drag = 0;
    this.orb.setEnabled(false);
  }

  protected eyes(out: Vector3): Vector3 {
    return out.copyFrom(this.eyeNode.getAbsolutePosition());
  }

  protected pose(dt: number, t: number): void {
    const a = this.act, v = a.view, m = v.move, p = a.p;
    const casting = m?.id === "wisp.cast" && p >= 0;
    // bob and drift
    const bob = Math.sin(t * 2.2 + (this.target?.id ?? 0)) * 0.08;
    this.float.position.y = 0.5 + bob;
    // tail trails with a travelling wave, whipping harder while moving; a turn on the spot swings it out behind
    // (it hovers: no legs to step round with)
    const whip = 0.25 + Math.min(1, a.speed / 3) * 0.35;
    this.drag = this.ap(this.drag, Math.max(-0.25, Math.min(0.25, -a.turn * 0.04)), 5, dt); // per tail joint: ~40 deg at the tip
    this.tail.forEach((n, i) => {
      n.rotation.set(0.25 + Math.sin(t * 3 - i * 0.9) * 0.15, Math.sin(t * 2.4 - i * 1.1) * whip + this.drag, 0);
    });
    // aim pitch: lean the whole body toward the hero below while casting
    const aimPitch = Math.asin(Math.max(-1, Math.min(1, -v.aim.y)));
    this.pitch = this.ap(this.pitch, casting ? aimPitch * 0.8 : 0.15, 6, dt);
    this.float.rotation.x = this.pitch;
    // hands: drifting at the sides, gathering in front while casting, flung forward on release
    const hr = this.hr.set(0.55, -0.05 + Math.sin(t * 2.7) * 0.06, 0.15);
    const hl = this.hl.set(-0.55, -0.05 + Math.sin(t * 2.7 + 1.5) * 0.06, 0.15);
    let orbS = 0, spinRate = 1.2;
    if (casting) {
      const g = K(p, [[0, 0], [0.5, 0.8], [1, 1], [2, 1], [2.25, 0], [3, 0]]);
      const fling = K(p, [[1.9, 0], [2.1, 1], [2.6, 0.6], [3, 0]]);
      hr.set(0.55 - g * 0.36, -0.05 + g * 0.15 - fling * 0.1, 0.15 + g * 0.4 + fling * 0.35);
      hl.set(-0.55 + g * 0.36, -0.05 + g * 0.15 - fling * 0.1, 0.15 + g * 0.4 + fling * 0.35);
      orbS = p < 2 ? K(p, [[0, 0], [0.9, 1], [1, 1.1]]) : 0;
      spinRate = 1.2 + K(p, [[0, 0], [1, 7], [2.2, 1]]);
      if (a.tell > 0.6) orbS *= 1 + Math.sin(t * 50) * 0.08;
    }
    this.handR.position.set(this.ap(this.handR.position.x, hr.x, 12, dt), this.ap(this.handR.position.y, hr.y, 12, dt), this.ap(this.handR.position.z, hr.z, 12, dt));
    this.handL.position.set(this.ap(this.handL.position.x, hl.x, 12, dt), this.ap(this.handL.position.y, hl.y, 12, dt), this.ap(this.handL.position.z, hl.z, 12, dt));
    this.handR.rotation.x = this.handL.rotation.x = casting ? -0.4 : 0.2;
    this.orb.setEnabled(orbS > 0.02 && a.dead < 0);
    this.orb.position.set(0, 0.12, 0.62);
    this.orb.scaling.setAll(Math.max(0.02, orbS));
    this.spin += dt * spinRate;
    this.halo.rotation.set(0.35, this.spin, 0.15);
    // aura: a few motes shed from the halo (more while casting)
    if (a.dead < 0) {
      this.auraAcc += dt * (casting ? 30 : 6);
      if (this.auraAcc >= 1) {
        const n = Math.floor(this.auraAcc);
        this.auraAcc -= n;
        this.env.vfx.embers(this.core.getAbsolutePosition(), this.aura, n, 0.45, 0.8);
      }
    }
  }
}
