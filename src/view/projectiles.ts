import { Color3, Color4, Mesh, MeshBuilder, TransformNode, Vector3, type Material, type ShaderMaterial, type StandardMaterial } from "@babylonjs/core";
import type { ProjectileKind, ProjectileView } from "../combat/types";
import { Beam } from "./fx/beam";
import { Ribbon } from "./fx/ribbon";
import { arcMaterial, arcMesh } from "./fx/shaders";
import { c4, type Vfx } from "./fx/vfx";
import { modelMaterials, nodeMeshes } from "./models/modelMeshes";
import { gunColor } from "./rig/heroGear";
import { hex, type Stage } from "./stage";
import { buildScythe, SCYTHE } from "./rig/scytheMesh";

const SPIN = 0.34; // thrown blade spin, radians per frame (~3 turns a second: slow enough to see a sword)
const TILT = 0.45; // the spin plane tips toward the camera so the blade shows its flat, not its edge
const SWIRL_FRAMES = 2.6; // frames of spin the tip trail covers
const SWIRL_STEP = 0.2;
const SCYTHE_SPIN = 0.42; // thrown scythe, radians per frame (~4 turns a second: a saw, still readable as a scythe)
const SCYTHE_TILT = 0.4;
const SCYTHE_SPIN_CENTER = 0.95; // m from the fist along the shaft: the spin hub
const SCYTHE_SWIRL = 3.2;
const TRACER = 1.8; // m of streak behind a bullet
/** Tracer look per hitscan-ish gun kind (round 9: shotgun pellets, spread burst). */
const TRACER_CFG: Record<"bullet" | "pellet" | "spreadShot", { len: number; width: number; gain: number; falloff: number }> = {
  bullet: { len: TRACER, width: 0.09, gain: 1, falloff: 1.5 },
  pellet: { len: 1.1, width: 0.065, gain: 1.15, falloff: 1.9 },
  spreadShot: { len: 1.35, width: 0.075, gain: 1.1, falloff: 1.7 },
};
/** Rocket smoke: one puff every this many metres of flight, so the trail is an unbroken column at any speed. */
const ROCKET_SMOKE_STEP = 0.2;
const BOLT_SEGS = 5;
const FIRE_TRAIL = 12; // rendered positions kept behind a fireball for its flame tongue
const FIRE_SEGS = 3;
const BOLT_DROP = 9; // m of bolt drawn above the falling head
const BOLT_LINGER = 0.12; // s the full bolt stays lit after it strikes

/** Deterministic -1..1 jitter for bolt zig-zags (bolt id, segment, flicker step). */
function jitter(id: number, k: number, step: number): number {
  const n = Math.sin(id * 12.9898 + k * 78.233 + step * 37.719) * 43758.5453;
  return (n - Math.floor(n)) * 2 - 1;
}

interface Visual {
  kind: ProjectileKind;
  id: number;
  node: TransformNode;
  ribbon: Ribbon | null;
  beam: Beam | null;
  mats: ShaderMaterial[];
  used: boolean;
  /** Thunder: seconds the struck bolt stays lit after its projectile ended. */
  linger?: number;
  /** Parried back by the hero: drawn in the hero's colours (orb, bullet). */
  refl?: boolean;
  /** Fire: recent positions, newest first (the homing path the flame trail follows). */
  hist?: Vector3[];
  histN?: number;
  /** Rocket: where the smoke trail last puffed (the next puff goes ROCKET_SMOKE_STEP further along); unset = not yet. */
  smokeFrom?: Vector3;
  smokeStarted?: boolean;
}

/**
 * Draws `world.projectiles`, pooled per kind and matched by id every frame.
 * bladeThrow: the hero's sword spinning on a tilted plane with a short tip trail (it must read as the
 * sword). wave: a glowing crescent skimming the floor. orb (wisp): a slow glowing ball with a spinning
 * rune ring and a mote trail. bullet (gunner): a bright tracer streak.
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
  private readonly orbGlow: Color4;
  private readonly orbCore = new Color4(1, 1, 1, 1);
  private readonly boltBeams = new Map<TransformNode, Beam[]>();
  private readonly fireTongues = new Map<TransformNode, Beam[]>();
  private readonly fireGlow: Color4;
  private readonly fireCore = new Color4(1, 0.9, 0.6, 1);
  private readonly frost = new Color4(0.75, 0.95, 1, 1);
  private readonly boltGlow: Color4;
  /** Rocket smoke: a warm dark grey going pale as it thins (alpha-blended puffs in the dust field). */
  private readonly smoke0 = new Color4(0.2, 0.18, 0.19, 0.8);
  private readonly smoke1 = new Color4(0.42, 0.39, 0.4, 0);
  private readonly smokeV = new Vector3();
  private readonly fireHalo: Color4;
  private lastT = -1;
  /** Metres from the projectile being drawn back to where its flight started (update): the longest its tail may be. */
  private flown = 0;

  constructor(private readonly stage: Stage, private readonly vfx: Vfx) {
    for (let i = 0; i < 2; i++) this.pool.push(this.buildBlade(i));
    for (let i = 0; i < 3; i++) this.pool.push(this.buildWave(i));
    for (let i = 0; i < 6; i++) this.pool.push(this.buildOrb(i));
    for (let i = 0; i < 10; i++) this.pool.push(this.buildBullet(i, "bullet"));
    for (let i = 0; i < 10; i++) this.pool.push(this.buildBullet(i, "pellet"));
    for (let i = 0; i < 8; i++) this.pool.push(this.buildBullet(i, "spreadShot"));
    for (let i = 0; i < 2; i++) this.pool.push(this.buildRocket(i, "rocket"));
    for (let i = 0; i < 2; i++) this.pool.push(this.buildRocket(i, "rocketCharged"));
    for (let i = 0; i < 3; i++) this.pool.push(this.buildFire(i));
    for (let i = 0; i < 10; i++) this.pool.push(this.buildIce(i));
    for (let i = 0; i < 4; i++) this.pool.push(this.buildBolt(i));
    for (let i = 0; i < 2; i++) this.pool.push(this.buildScytheOrbit(i));
    const look = stage.look;
    this.ember = c4(look.slash[1], 1);
    this.waveSpark = c4(look.spark[1], 1);
    this.orbGlow = c4(look.enemy.horn, 1);
    this.fireGlow = c4(look.magic.fire, 1);
    // the per-frame halo overlaps ~3 of itself (life 3 frames): dimmed so the ball stays orange, not white
    this.fireHalo = c4(look.magic.fire, 1).scaleInPlace(0.4);
    this.fireHalo.a = 1;
    this.boltGlow = c4(look.magic.thunder, 1);
  }

  private buildBlade(i: number): Visual {
    const { scene, look } = this.stage;
    const node = new TransformNode("thrownBlade" + i, scene);
    node.parent = this.stage.root;
    // node: travel yaw + tilt; spin: turns about its y; sword: lies in the spin plane, blade toward +z,
    // offset so the spin centre is the middle of the sword
    const spin = new TransformNode("thrownSpin", scene);
    spin.parent = node;
    const sword = new TransformNode("thrownSword", scene);
    sword.parent = spin;
    sword.rotation.x = -Math.PI / 2;
    sword.position.z = -0.55;
    const edge = this.stage.emissive("tEdgeM" + i, look.slash[1], 1.6);
    const bm = this.stage.models.get("blade");
    if (bm) {
      // blade.glb's sword, the hot slash colour on its glow edges; no shadows (like the primitive copy)
      nodeMeshes(this.stage, bm, "sword", sword, "tSword" + i, modelMaterials(this.stage, "tSword" + i, bm, () => edge, ["sword"]), { shadow: () => false });
    } else {
      const mk = (m: Mesh, mat: Material, pos: [number, number, number], outline = true) => {
        m.parent = sword;
        m.material = mat;
        m.position.set(...pos);
        m.isPickable = false;
        if (outline) this.stage.outline(m);
        return m;
      };
      const steel = this.stage.mat("tBladeM" + i, "#dfe4ef", { spec: 0.9, power: 120 });
      mk(MeshBuilder.CreateCylinder("tGrip", { diameter: 0.05, height: 0.26 }, scene), this.stage.mat("tGripM" + i, look.hero.body), [0, -0.02, 0]);
      mk(MeshBuilder.CreateBox("tGuard", { width: 0.38, height: 0.06, depth: 0.09 }, scene), this.stage.mat("tGuardM" + i, look.hero.trim, { spec: 0.6 }), [0, -0.14, 0]);
      mk(MeshBuilder.CreateBox("tBlade", { width: 0.15, height: 1.05, depth: 0.045 }, scene), steel, [0, -0.68, 0]);
      const point = mk(MeshBuilder.CreateCylinder("tPoint", { diameterTop: 0, diameterBottom: 0.15, height: 0.2, tessellation: 4 }, scene), steel, [0, -1.3, 0]);
      point.rotation.x = Math.PI;
      point.scaling.z = 0.3;
      mk(MeshBuilder.CreateBox("tEdge", { width: 0.03, height: 1.02, depth: 0.05 }, scene), edge, [0.078, -0.68, 0], false);
      mk(MeshBuilder.CreateBox("tEdgeB", { width: 0.022, height: 1.0, depth: 0.05 }, scene), edge, [-0.078, -0.68, 0], false);
    }
    const ribbon = new Ribbon(this.stage, "thrownTrail" + i, Math.ceil(SWIRL_FRAMES / SWIRL_STEP) + 1, hex(look.slash[0]), hex(look.slash[1]), 1.6);
    this.stage.chars.tag(node, "hero"); // the hero's sword in flight: lit like the one in his hand
    node.setEnabled(false);
    return { kind: "bladeThrow", id: -1, node, ribbon, beam: null, mats: [], used: false };
  }

  /**
   * Thrown scythe (round 9): the hero's scythe spinning flat like a saw blade around the middle of its shaft,
   * tipped toward the camera so the crescent reads, with a glowing edge and a tip trail.
   */
  private buildScytheOrbit(i: number): Visual {
    const { scene, look } = this.stage;
    const node = new TransformNode("thrownScythe" + i, scene);
    node.parent = this.stage.root;
    const spin = new TransformNode("thrownScytheSpin", scene);
    spin.parent = node;
    const sc = buildScythe(this.stage, "thrownScythe" + i, { shadow: false, edgeGlow: 1.6 });
    sc.root.parent = spin;
    // lay the shaft (-y) along +z in the spin plane, centred on the point between the fist and the head
    sc.root.rotation.x = -Math.PI / 2;
    sc.root.position.z = -SCYTHE_SPIN_CENTER;
    const ribbon = new Ribbon(this.stage, "thrownScytheTrail" + i, Math.ceil(SCYTHE_SWIRL / SWIRL_STEP) + 1, hex(look.slash[0]), hex(look.slash[1]), 2);
    this.stage.chars.tag(node, "hero");
    node.setEnabled(false);
    return { kind: "scytheOrbit", id: -1, node, ribbon, beam: null, mats: [], used: false };
  }

  private drawScythe(v: Visual, pr: ProjectileView, age: number): void {
    const a = age * SCYTHE_SPIN;
    v.node.position.copyFrom(this.p);
    v.node.rotation.set(SCYTHE_TILT, pr.yaw, 0);
    (v.node.getChildren()[0] as TransformNode).rotation.y = a;
    // the head circling the moving centre, sampled backwards on the tilted plane (same math as the blade)
    const r = v.ribbon!;
    r.begin();
    const n = Math.min(Math.floor(Math.min(age, SCYTHE_SWIRL) / SWIRL_STEP) + 1, 64);
    const ct = Math.cos(SCYTHE_TILT), st = Math.sin(SCYTHE_TILT), cy = Math.cos(pr.yaw), sy = Math.sin(pr.yaw);
    const reach = SCYTHE.head - SCYTHE_SPIN_CENTER;
    for (let i = 0; i < n; i++) {
      const back = i * SWIRL_STEP, ang = a - back * SCYTHE_SPIN;
      const cx = this.p.x - this.d.x * back, cyy = this.p.y - this.d.y * back, cz = this.p.z - this.d.z * back;
      const lx = Math.sin(ang), lz = Math.cos(ang);
      const ty = -lz * st, tz = lz * ct;
      const wx = lx * cy + tz * sy, wz = -lx * sy + tz * cy;
      this.base.set(cx + wx * reach * 0.55, cyy + ty * reach * 0.55, cz + wz * reach * 0.55);
      this.tip.set(cx + wx * (reach + 0.35), cyy + ty * (reach + 0.35), cz + wz * (reach + 0.35));
      r.push(this.base, this.tip);
    }
    r.end(Math.min(1, age / 2) * 0.85);
    if (Math.floor(age) % 2 === 0) this.vfx.embers(this.p, this.ember, 1, 0.9, 0.5);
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
    return { kind: "wave", id: -1, node, ribbon: null, beam: null, mats: [fm, sm], used: false };
  }

  private buildOrb(i: number): Visual {
    const { scene, look } = this.stage;
    const node = new TransformNode("orb" + i, scene);
    node.parent = this.stage.root;
    const core = MeshBuilder.CreateSphere("orbCore", { diameter: 0.5, segments: 12 }, scene);
    core.parent = node;
    core.isPickable = false;
    core.material = this.stage.emissive("orbCoreM" + i, look.enemy.horn, 1.6);
    const shell = MeshBuilder.CreateSphere("orbShell", { diameter: 0.72, segments: 12 }, scene);
    shell.parent = node;
    shell.isPickable = false;
    const sm = this.stage.emissive("orbShellM" + i, look.enemy.eye, 0.6) as StandardMaterial;
    sm.alpha = 0.22;
    shell.material = sm;
    const rune = MeshBuilder.CreateTorus("orbRune", { diameter: 0.9, thickness: 0.03, tessellation: 24 }, scene);
    rune.parent = node;
    rune.isPickable = false;
    rune.material = this.stage.emissive("orbRuneM" + i, look.enemy.eye, 1.4);
    node.setEnabled(false);
    return { kind: "orb", id: -1, node, ribbon: null, beam: null, mats: [], used: false };
  }

  private buildBullet(i: number, kind: "bullet" | "pellet" | "spreadShot"): Visual {
    const { scene, look } = this.stage;
    const node = new TransformNode(kind + i, scene);
    node.parent = this.stage.root;
    const cfg = TRACER_CFG[kind];
    const beam = new Beam(this.stage, kind + "Tracer" + i, Color3.White(), hex(gunColor(look, kind === "bullet" ? "pistols" : kind === "pellet" ? "shotgun" : "spread")));
    beam.mat.setFloat("falloff", cfg.falloff);
    beam.mat.setFloat("gain", cfg.gain * 3);
    node.setEnabled(false);
    return { kind, id: -1, node, ribbon: null, beam, mats: [], used: false };
  }

  /** Rocket: a warm elongated tracer (its own mesh would barely read at gameplay speed) with a puffed smoke trail. */
  private buildRocket(i: number, kind: "rocket" | "rocketCharged"): Visual {
    const { scene, look } = this.stage;
    const node = new TransformNode(kind + i, scene);
    node.parent = this.stage.root;
    const big = kind === "rocketCharged";
    const beam = new Beam(this.stage, kind + "Tracer" + i, Color3.White(), hex(look.magic.fire));
    beam.mat.setFloat("falloff", 0.9);
    beam.mat.setFloat("gain", big ? 3.6 : 3);
    node.setEnabled(false);
    return { kind, id: -1, node, ribbon: null, beam, mats: [], used: false };
  }

  /** Fireball: a hot core in a flickering shell, shedding flame motes. */
  private buildFire(i: number): Visual {
    const { scene } = this.stage;
    const node = new TransformNode("fireball" + i, scene);
    node.parent = this.stage.root;
    const core = MeshBuilder.CreateSphere("fireCore", { diameter: 0.34, segments: 12 }, scene);
    core.parent = node;
    core.isPickable = false;
    core.material = this.stage.emissive("fireCoreM" + i, "#ffc060", 1.25);
    const shell = MeshBuilder.CreateSphere("fireShell", { diameter: 0.72, segments: 12 }, scene);
    shell.parent = node;
    shell.isPickable = false;
    const sm = this.stage.emissive("fireShellM" + i, this.stage.look.magic.fire, 0.9) as StandardMaterial;
    sm.alpha = 0.55;
    shell.material = sm;
    node.setEnabled(false);
    // flame tongue: a few camera-facing beams chained along the recent path, thinning and dimming
    const tongue: Beam[] = [];
    for (let k = 0; k < FIRE_SEGS; k++) {
      const b = new Beam(this.stage, "fireTongue" + i + "_" + k, hex("#ffd9a0"), hex(this.stage.look.magic.fire));
      b.mat.setFloat("falloff", 0.7);
      b.mat.setFloat("gain", 2.4);
      tongue.push(b);
    }
    this.fireTongues.set(node, tongue);
    const hist = Array.from({ length: FIRE_TRAIL }, () => new Vector3());
    return { kind: "fire", id: -1, node, ribbon: null, beam: null, mats: [], used: false, hist, histN: 0 };
  }

  /** Ice shard: a long crystal pointing along its flight, frost motes behind. */
  private buildIce(i: number): Visual {
    const { scene } = this.stage;
    const node = new TransformNode("iceShard" + i, scene);
    node.parent = this.stage.root;
    const shard = MeshBuilder.CreateCylinder("shard", { diameterTop: 0, diameterBottom: 0.2, height: 0.9, tessellation: 4 }, scene);
    shard.parent = node;
    shard.rotation.x = Math.PI / 2; // tip along +z (travel)
    shard.isPickable = false;
    shard.material = this.stage.emissive("shardM" + i, "#8fe6ff", 1.0); // icy blue: at 1.3 near-white it read as a spark streak
    this.stage.outline(shard);
    node.setEnabled(false);
    return { kind: "ice", id: -1, node, ribbon: null, beam: null, mats: [], used: false };
  }

  /** Thunder: a jagged bolt from the sky down to the falling strike point (a few beam segments). */
  private buildBolt(i: number): Visual {
    const { scene, look } = this.stage;
    const node = new TransformNode("bolt" + i, scene);
    node.parent = this.stage.root;
    const beams: Beam[] = [];
    for (let k = 0; k < BOLT_SEGS; k++) {
      const b = new Beam(this.stage, "bolt" + i + "_" + k, Color3.White(), hex(look.magic.thunder));
      b.mat.setFloat("falloff", 0.1);
      b.mat.setFloat("gain", 3.2);
      beams.push(b);
    }
    this.boltBeams.set(node, beams);
    // strike mark on the floor under the falling head: the bolt's top is far above the camera's view,
    // so the mark tells where it will land
    const mark = MeshBuilder.CreateDisc("boltMark", { radius: 0.75, tessellation: 24 }, scene);
    mark.parent = node;
    mark.rotation.x = Math.PI / 2;
    mark.isPickable = false;
    const mm = this.stage.emissive("boltMarkM" + i, look.magic.thunder, 1.3);
    mm.alpha = 0.3;
    mark.material = mm;
    this.stage.noGlow(mark);
    node.setEnabled(false);
    return { kind: "thunder", id: -1, node, ribbon: null, beam: null, mats: [], used: false };
  }

  /** Syncs visuals with the live projectile list (the sim's, or a preview list). */
  update(list: readonly ProjectileView[], alpha: number, t: number): void {
    const dt = this.lastT < 0 ? 0 : Math.min(0.1, Math.max(0, t - this.lastT));
    this.lastT = t;
    for (const v of this.pool) v.used = false;
    for (const pr of list) {
      let v = this.byId.get(pr.id);
      if (!v || v.kind !== pr.kind) {
        v = this.pool.find((x) => x.kind === pr.kind && x.id < 0);
        if (!v) continue; // more live projectiles than visuals, or a kind without one: skip
        v.id = pr.id;
        v.linger = 0;
        v.histN = 0;
        v.smokeStarted = false;
        this.byId.set(pr.id, v);
      }
      v.used = true;
      // a parried shot turns to the hero's palette ("now mine"); reused visuals turn back
      const refl = pr.reflected === true;
      if (refl !== (v.refl ?? false)) this.recolor(v, refl);
      this.p.set(pr.prevPos.x + (pr.pos.x - pr.prevPos.x) * alpha, pr.prevPos.y + (pr.pos.y - pr.prevPos.y) * alpha, pr.prevPos.z + (pr.pos.z - pr.prevPos.z) * alpha);
      this.d.set(pr.pos.x - pr.prevPos.x, pr.pos.y - pr.prevPos.y, pr.pos.z - pr.prevPos.z); // per frame
      const age = pr.age + alpha;
      // how far the drawn head is from where this flight started: a tracer tail never reaches behind that point (it
      // would stick out of the shooter's arm on the first frames); previews have no start: the old ramp by age
      this.flown = pr.from ? Math.hypot(this.p.x - pr.from.x, this.p.y - pr.from.y, this.p.z - pr.from.z) : (age + 0.5) * this.d.length();
      if (v.kind === "bladeThrow") this.drawBlade(v, pr, age);
      else if (v.kind === "scytheOrbit") this.drawScythe(v, pr, age);
      else if (v.kind === "wave") this.drawWave(v, pr, age, t);
      else if (v.kind === "orb") this.drawOrb(v, age, t, refl);
      else if (v.kind === "fire") this.drawFire(v, age, t);
      else if (v.kind === "ice") this.drawIce(v, pr, age);
      else if (v.kind === "thunder") this.drawBolt(v, pr.id, t, 1);
      else if (v.kind === "rocket" || v.kind === "rocketCharged") this.drawRocket(v);
      else this.drawBullet(v, refl);
      v.node.setEnabled(true);
    }
    for (const v of this.pool) {
      if (v.used || v.id < 0) continue;
      this.byId.delete(v.id);
      v.id = -1;
      v.node.setEnabled(false);
      v.ribbon?.end(0);
      v.beam?.hide();
      for (const b of this.fireTongues.get(v.node) ?? []) b.hide();
      if (v.kind === "thunder") v.linger = BOLT_LINGER;
    }
    // struck bolts stay lit for a moment, fading (the strike reads as a full sky-to-target bolt)
    for (const v of this.pool) {
      if (v.kind !== "thunder" || v.id >= 0) continue;
      const l = v.linger ?? 0;
      if (l <= 0) { for (const b of this.boltBeams.get(v.node)!) b.hide(); continue; }
      v.linger = l - dt;
      this.p.copyFrom(v.node.position);
      this.drawBolt(v, v.node.uniqueId, t, Math.max(0, v.linger / BOLT_LINGER));
    }
  }

  private drawBlade(v: Visual, pr: ProjectileView, age: number): void {
    const a = age * SPIN;
    v.node.position.copyFrom(this.p);
    // tilted spin plane (a thrown boomerang): tipped toward the travel direction's side
    v.node.rotation.set(TILT, pr.yaw, 0);
    (v.node.getChildren()[0] as TransformNode).rotation.y = a;
    // tip trail: the sword tip circling the moving centre, sampled backwards on the tilted plane
    const r = v.ribbon!;
    r.begin();
    const n = Math.min(Math.floor(Math.min(age, SWIRL_FRAMES) / SWIRL_STEP) + 1, 64);
    const ct = Math.cos(TILT), st = Math.sin(TILT), cy = Math.cos(pr.yaw), sy = Math.sin(pr.yaw);
    for (let i = 0; i < n; i++) {
      const back = i * SWIRL_STEP, ang = a - back * SPIN;
      const cx = this.p.x - this.d.x * back, cyy = this.p.y - this.d.y * back, cz = this.p.z - this.d.z * back;
      // blade direction: +z spun by ang about y, then the node's tilt (about x) and travel yaw (about y)
      const lx = Math.sin(ang), lz = Math.cos(ang);
      const ty = -lz * st, tz = lz * ct;
      const wx = lx * cy + tz * sy, wz = -lx * sy + tz * cy;
      this.base.set(cx + wx * 0.45, cyy + ty * 0.45, cz + wz * 0.45);
      this.tip.set(cx + wx * 0.8, cyy + ty * 0.8, cz + wz * 0.8);
      r.push(this.base, this.tip);
    }
    r.end(Math.min(1, age / 2) * 0.8);
    if (Math.floor(age) % 3 === 0) this.vfx.embers(this.p, this.ember, 1, 0.4, 0.6);
  }

  private drawWave(v: Visual, pr: ProjectileView, age: number, t: number): void {
    v.node.position.set(this.p.x, this.p.y, this.p.z); // the wave rides the floor (sim: Projectile ground waves)
    v.node.rotation.y = pr.yaw;
    const grow = Math.min(1, age / 5);
    const pulse = 1 + Math.sin(t * 40) * 0.06;
    v.node.scaling.set(grow * pulse, grow, grow);
    const fade = Math.min(1, age / 3);
    for (const m of v.mats) m.setFloat("fade", fade);
    // wake: dust behind, sparks off the leading edge
    this.base.set(this.p.x, this.p.y + 0.05, this.p.z);
    this.vfx.dustBurst(this.base, 1, 0.6, 1.5);
    this.tip.set(this.p.x + Math.sin(pr.yaw) * 0.8, this.p.y + 0.3, this.p.z + Math.cos(pr.yaw) * 0.8);
    this.vfx.embers(this.tip, this.waveSpark, 2, 0.7, 2.5);
  }

  /** Swaps a visual between the enemy palette and the hero's (parried projectiles). */
  private recolor(v: Visual, refl: boolean): void {
    v.refl = refl;
    const look = this.stage.look;
    if (v.kind === "orb") {
      const [core, shell, rune] = v.node.getChildren() as Mesh[];
      (core!.material as StandardMaterial).emissiveColor = hex(refl ? look.slash[0] : look.enemy.horn).scale(1.6);
      (shell!.material as StandardMaterial).emissiveColor = hex(refl ? look.slash[1] : look.enemy.eye).scale(refl ? 0.9 : 0.6);
      (rune!.material as StandardMaterial).emissiveColor = hex(refl ? look.accent : look.enemy.eye).scale(1.4);
    } else if (v.beam) {
      v.beam.mat.setColor3("edge", hex(refl ? look.slash[1] : look.magic.gun));
    }
  }

  private drawOrb(v: Visual, age: number, t: number, refl = false): void {
    v.node.position.copyFrom(this.p);
    const grow = Math.min(1, age / 6);
    const pulse = 1 + Math.sin(t * 14) * 0.08;
    v.node.scaling.setAll(grow * pulse);
    const kids = v.node.getChildren();
    (kids[2] as Mesh).rotation.set(t * 3.1, t * 2.3, 0);
    // halo flare renewed each frame + a trail of motes
    this.vfx.flare(this.p, refl ? this.ember : this.orbGlow, 0.85 * grow, 0.05);
    if (Math.floor(age * 2) % 2 === 0) this.vfx.embers(this.p, refl ? this.ember : this.orbGlow, 1, 0.15, 0.4);
    // parried: a bright streak trail behind it
    if (refl) this.reflectTrail();
    this.vfx.flare(this.p, this.orbCore, 0.16 * grow, 0.04);
  }

  /**
   * Fireball: a bright core in a flickering shell, a flame tongue along its (homing, curving) path and
   * embers shed behind it.
   */
  private drawFire(v: Visual, age: number, t: number): void {
    v.node.position.copyFrom(this.p);
    const grow = Math.min(1, age / 4);
    v.node.scaling.setAll(grow * (1 + Math.sin(t * 30) * 0.08));
    this.vfx.flare(this.p, this.fireHalo, 1.5 * grow, 0.05);
    this.vfx.embers(this.p, this.fireGlow, 3, 0.2, 1.4);
    if (Math.floor(age) % 2 === 0) this.vfx.embers(this.p, this.fireCore, 1, 0.1, 0.6);
    // path history: a new sample once the ball moved a little
    const h = v.hist!;
    let n = v.histN ?? 0;
    if (n === 0 || Vector3.DistanceSquared(h[0]!, this.p) > 0.0225) {
      for (let i = Math.min(n, FIRE_TRAIL - 1); i > 0; i--) h[i]!.copyFrom(h[i - 1]!);
      h[0]!.copyFrom(this.p);
      n = v.histN = Math.min(FIRE_TRAIL, n + 1);
    } else h[0]!.copyFrom(this.p);
    // the tongue: segment k runs from sample k*step to (k+1)*step, each thinner and dimmer
    const tongue = this.fireTongues.get(v.node)!;
    const step = Math.floor(FIRE_TRAIL / FIRE_SEGS);
    for (let k = 0; k < FIRE_SEGS; k++) {
      const i0 = k * step, i1 = Math.min(n - 1, (k + 1) * step);
      if (i1 <= i0) { tongue[k]!.hide(); continue; }
      const f = 1 - k / FIRE_SEGS;
      tongue[k]!.set(h[i0]!, h[i1]!, (0.5 * f + 0.08) * grow, 1.1 * f, this.vfx.cam);
    }
  }

  private drawIce(v: Visual, pr: ProjectileView, age: number): void {
    v.node.position.copyFrom(this.p);
    v.node.rotation.set(0, pr.yaw, 0);
    v.node.scaling.setAll(Math.min(1, age / 2));
    if (Math.floor(age * 2) % 2 === 0) this.vfx.embers(this.p, this.frost, 1, 0.12, 0.3);
  }

  /** @param k brightness 0..1 (1 while falling, fading after the strike) */
  private drawBolt(v: Visual, id: number, t: number, k: number): void {
    v.node.position.copyFrom(this.p);
    const beams = this.boltBeams.get(v.node)!;
    // floor mark: grows and brightens as the head comes down, gone once it struck
    const mark = v.node.getChildren()[0] as Mesh;
    const floor = this.vfx.floorY(this.p.x, this.p.z, this.p.y);
    const near = 1 - Math.min(1, Math.max(0, (this.p.y - floor) / BOLT_DROP));
    mark.setEnabled(k >= 1);
    mark.position.y = floor + 0.04 - this.p.y; // on the floor under the bolt, not at world y = 0
    mark.scaling.setAll(0.45 + near * 0.55 + Math.sin(t * 40) * 0.04);
    (mark.material as StandardMaterial).alpha = 0.15 + near * 0.35;
    // from high above the strike point down to the falling head, zig-zagging; the pattern is
    // seeded by the bolt id and re-rolled a few times a second so it crackles
    const top = this.p.y + BOLT_DROP;
    const flick = Math.floor(t * 18);
    let x = this.p.x, y = top, z = this.p.z;
    for (let s = 0; s < BOLT_SEGS; s++) {
      const f = (s + 1) / BOLT_SEGS;
      const last = s === BOLT_SEGS - 1;
      const j = last ? 0 : 0.55 * (1 - f * 0.5);
      const nx = this.p.x + jitter(id, s, flick) * j;
      const nz = this.p.z + jitter(id, s + 7, flick) * j;
      const ny = top + (this.p.y - top) * f;
      this.base.set(x, y, z);
      this.tip.set(nx, ny, nz);
      beams[s]!.set(this.base, this.tip, k < 1 ? 0.22 : 0.16, k * (1.4 + Math.sin(t * 60 + s) * 0.3), this.vfx.cam);
      x = nx; y = ny; z = nz;
    }
    if (k >= 1) this.vfx.flare(this.p, this.boltGlow, 0.9, 0.05);
  }

  /** Streaks shed backward along the flight of a parried projectile. */
  private reflectTrail(): void {
    this.tip.set(-this.d.x * 20, -this.d.y * 20, -this.d.z * 20);
    this.vfx.streak(this.p, this.tip, 0.16, 0.06, 0.03, this.ember);
    this.vfx.streak(this.p, this.tip, 0.1, 0.035, 0.03, this.orbCore);
  }

  private drawBullet(v: Visual, refl = false): void {
    // tracer: from the round back along its flight, never past the muzzle it left (shorter on its first frames)
    const cfg = TRACER_CFG[v.kind as "bullet" | "pellet" | "spreadShot"];
    const len = Math.min(cfg.len, this.flown);
    const l = Math.hypot(this.d.x, this.d.y, this.d.z) || 1;
    this.base.set(this.p.x - (this.d.x / l) * len, this.p.y - (this.d.y / l) * len, this.p.z - (this.d.z / l) * len);
    v.beam!.set(this.p, this.base, refl ? cfg.width * 1.6 : cfg.width, refl ? 1.4 : 1, this.vfx.cam);
    if (refl) this.reflectTrail();
    this.vfx.flare(this.p, this.orbCore, 0.3, 0.03);
  }

  /**
   * Rocket: a hot exhaust tracer and flame at its tail, and a column of smoke behind it: one puff every
   * ROCKET_SMOKE_STEP m of flight (filled in between frames, so it never breaks up into dots), each
   * drifting up and swelling as it fades. The charged rocket burns bigger and smokes thicker. The tail (and its flame
   * and smoke) never reaches back past the tube's mouth.
   */
  private drawRocket(v: Visual): void {
    const big = v.kind === "rocketCharged";
    const step = Math.hypot(this.d.x, this.d.y, this.d.z);
    const len = Math.min(big ? 1.3 : 0.95, this.flown);
    const l = step || 1;
    const ux = this.d.x / l, uy = this.d.y / l, uz = this.d.z / l;
    this.base.set(this.p.x - ux * len, this.p.y - uy * len, this.p.z - uz * len);
    v.beam!.set(this.p, this.base, big ? 0.26 : 0.18, 1, this.vfx.cam);
    this.vfx.flare(this.p, this.orbCore, big ? 0.7 : 0.45, 0.04);
    this.vfx.flare(this.base, this.fireGlow, big ? 0.9 : 0.6, 0.05);
    this.vfx.embers(this.base, this.fireCore, big ? 2 : 1, 0.06, 0.3);
    // smoke from the tail, filled in from where the last puff went
    const from = (v.smokeFrom ??= new Vector3());
    if (!v.smokeStarted) {
      from.copyFrom(this.base);
      v.smokeStarted = true;
    }
    const dx = this.base.x - from.x, dy = this.base.y - from.y, dz = this.base.z - from.z;
    const gap = Math.hypot(dx, dy, dz);
    const n = Math.min(8, Math.floor(gap / ROCKET_SMOKE_STEP));
    for (let i = 1; i <= n; i++) {
      const k = (i * ROCKET_SMOKE_STEP) / gap;
      this.tip.set(from.x + dx * k, from.y + dy * k, from.z + dz * k);
      this.smokeV.set(this.vfx.rand(-0.35, 0.35) - ux * 1.5, this.vfx.rand(0.25, 0.7), this.vfx.rand(-0.35, 0.35) - uz * 1.5);
      this.vfx.puff(this.tip, this.smokeV, this.vfx.rand(0.7, 1.1) * (big ? 1.3 : 1), (big ? 0.36 : 0.27) * this.vfx.rand(0.8, 1.2), big ? 3.6 : 3, this.smoke0, this.smoke1);
    }
    if (n > 0) from.copyFrom(this.tip);
  }
}
