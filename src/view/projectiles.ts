import { Color3, Color4, Mesh, MeshBuilder, TransformNode, Vector3, type Material, type ShaderMaterial } from "@babylonjs/core";
import type { ProjectileKind, ProjectileView } from "../combat/types";
import { Ribbon } from "./fx/ribbon";
import { arcMaterial, arcMesh } from "./fx/shaders";
import { c4, type Vfx } from "./fx/vfx";
import { hex, type Stage } from "./stage";

const SPIN = 0.62; // thrown blade spin, radians per frame (~6 turns a second)
const SWIRL_FRAMES = 4.5; // frames of spin the swirl trail covers
const SWIRL_STEP = 0.25;

interface Visual {
  kind: ProjectileKind;
  id: number;
  node: TransformNode;
  ribbon: Ribbon | null;
  mats: ShaderMaterial[];
  used: boolean;
}

/**
 * Draws `world.projectiles`: the thrown sword spins flat like a buzzsaw with a swirl trail; the
 * charged wave is a glowing crescent skimming the floor that kicks up dust and sparks.
 * Visuals are pooled per kind and matched to projectiles by id every frame.
 */
export class ProjectileViews {
  private readonly pool: Visual[] = [];
  private readonly byId = new Map<number, Visual>();
  private readonly p = new Vector3();
  private readonly d = new Vector3();
  private readonly base = new Vector3();
  private readonly tip = new Vector3();
  private readonly ember: Color4;
  private readonly waveSpark: Color4;

  constructor(private readonly stage: Stage, private readonly vfx: Vfx) {
    for (let i = 0; i < 2; i++) this.pool.push(this.buildBlade(i));
    for (let i = 0; i < 3; i++) this.pool.push(this.buildWave(i));
    this.ember = c4(stage.look.slash[1], 1);
    this.waveSpark = c4(stage.look.spark[1], 1);
  }

  private buildBlade(i: number): Visual {
    const { scene, look } = this.stage;
    const node = new TransformNode("thrownBlade" + i, scene);
    node.parent = this.stage.root;
    // the sword lies flat and spins about the middle of the blade
    const sword = new TransformNode("thrownSword", scene);
    sword.parent = node;
    sword.rotation.x = -Math.PI / 2; // blade along +z, lying flat
    sword.position.z = -0.62;
    const mk = (m: Mesh, mat: Material, pos: [number, number, number]) => {
      m.parent = sword;
      m.material = mat;
      m.position.set(...pos);
      m.isPickable = false;
      this.stage.outline(m);
      return m;
    };
    mk(MeshBuilder.CreateCylinder("tGrip", { diameter: 0.05, height: 0.24 }, scene), this.stage.mat("tGripM" + i, look.hero.body), [0, -0.02, 0]);
    mk(MeshBuilder.CreateBox("tGuard", { width: 0.34, height: 0.05, depth: 0.07 }, scene), this.stage.mat("tGuardM" + i, look.hero.trim, { spec: 0.6 }), [0, -0.13, 0]);
    mk(MeshBuilder.CreateBox("tBlade", { width: 0.1, height: 1.15, depth: 0.025 }, scene), this.stage.mat("tBladeM" + i, "#b9bfcc", { spec: 0.7, power: 160, rimScale: 0.4 }), [0, -0.72, 0]);
    mk(MeshBuilder.CreateBox("tEdge", { width: 0.02, height: 1.1, depth: 0.03 }, scene), this.stage.emissive("tEdgeM" + i, look.slash[1], 1.4), [0.055, -0.72, 0]);
    const ribbon = new Ribbon(this.stage, "thrownTrail" + i, Math.ceil(SWIRL_FRAMES / SWIRL_STEP) + 1, hex(look.slash[0]), hex(look.slash[1]), 2);
    node.setEnabled(false);
    return { kind: "bladeThrow", id: -1, node, ribbon, mats: [], used: false };
  }

  private buildWave(i: number): Visual {
    const { scene, look } = this.stage;
    const node = new TransformNode("wave" + i, scene);
    node.parent = this.stage.root;
    const core = Color3.White(), edge = hex(look.slash[1]);
    // flat crescent on the floor, opening forward
    const flat = arcMesh(scene, "waveFlat", 0.3, 1.7, -75, 75, 32, "xz");
    flat.parent = node;
    flat.position.y = 0.05;
    const fm = arcMaterial(scene, "waveFlatM" + i, core, edge);
    fm.setFloat("gain", 2.2);
    flat.material = fm;
    // standing crescent: a blade of light across the travel direction
    const stand = arcMesh(scene, "waveStand", 0.55, 1.45, -78, 78, 32, "xy");
    stand.parent = node;
    stand.position.z = 0.35;
    stand.scaling.set(1, 0.85, 1);
    const sm = arcMaterial(scene, "waveStandM" + i, core, edge);
    sm.setFloat("gain", 2.6);
    stand.material = sm;
    for (const m of [flat, stand]) {
      m.alwaysSelectAsActiveMesh = true;
      this.stage.noGlow(m);
    }
    node.setEnabled(false);
    return { kind: "wave", id: -1, node, ribbon: null, mats: [fm, sm], used: false };
  }

  /** Syncs visuals with the live projectile list (the sim's, or a preview list). */
  update(list: readonly ProjectileView[], alpha: number, t: number): void {
    for (const v of this.pool) v.used = false;
    for (const pr of list) {
      let v = this.byId.get(pr.id);
      if (!v || v.kind !== pr.kind) {
        v = this.pool.find((x) => x.kind === pr.kind && x.id < 0);
        if (!v) continue; // more live projectiles than visuals: skip the extra
        v.id = pr.id;
        this.byId.set(pr.id, v);
      }
      v.used = true;
      this.p.set(pr.prevPos.x + (pr.pos.x - pr.prevPos.x) * alpha, pr.prevPos.y + (pr.pos.y - pr.prevPos.y) * alpha, pr.prevPos.z + (pr.pos.z - pr.prevPos.z) * alpha);
      this.d.set(pr.pos.x - pr.prevPos.x, pr.pos.y - pr.prevPos.y, pr.pos.z - pr.prevPos.z); // per frame
      const age = pr.age + alpha;
      if (v.kind === "bladeThrow") this.drawBlade(v, age);
      else this.drawWave(v, pr, age, t);
      v.node.setEnabled(true);
    }
    for (const v of this.pool) {
      if (v.used || v.id < 0) continue;
      this.byId.delete(v.id);
      v.id = -1;
      v.node.setEnabled(false);
      v.ribbon?.end(0);
    }
  }

  private drawBlade(v: Visual, age: number): void {
    const a = age * SPIN;
    v.node.position.copyFrom(this.p);
    v.node.rotation.y = a;
    // swirl: the tip circles the spin centre while the centre travels; sample both backwards
    const r = v.ribbon!;
    r.begin();
    const n = Math.min(Math.floor(Math.min(age, SWIRL_FRAMES) / SWIRL_STEP) + 1, 64);
    for (let i = 0; i < n; i++) {
      const back = i * SWIRL_STEP, ang = a - back * SPIN;
      const cx = this.p.x - this.d.x * back, cy = this.p.y - this.d.y * back, cz = this.p.z - this.d.z * back;
      const s = Math.sin(ang), c = Math.cos(ang);
      this.base.set(cx + s * 0.25, cy, cz + c * 0.25);
      this.tip.set(cx + s * 0.78, cy, cz + c * 0.78);
      r.push(this.base, this.tip);
    }
    r.end(Math.min(1, age / 2));
    if (Math.floor(age) % 3 === 0) this.vfx.embers(this.p, this.ember, 1, 0.5, 0.6);
  }

  private drawWave(v: Visual, pr: ProjectileView, age: number, t: number): void {
    v.node.position.set(this.p.x, 0, this.p.z);
    v.node.rotation.y = pr.yaw;
    const grow = Math.min(1, age / 5);
    const pulse = 1 + Math.sin(t * 40) * 0.06;
    v.node.scaling.set(grow * pulse, grow, grow);
    const fade = Math.min(1, age / 3);
    for (const m of v.mats) m.setFloat("fade", fade);
    // wake: dust behind, sparks off the leading edge
    this.base.set(this.p.x, 0.05, this.p.z);
    this.vfx.dustBurst(this.base, 1, 0.6, 1.5);
    this.tip.set(this.p.x + Math.sin(pr.yaw) * 0.8, 0.3, this.p.z + Math.cos(pr.yaw) * 0.8);
    this.vfx.embers(this.tip, this.waveSpark, 2, 0.7, 2.5);
  }
}
