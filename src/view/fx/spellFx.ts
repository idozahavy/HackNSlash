import { Color3, Color4, FresnelParameters, MeshBuilder, TransformNode, Vector3, type Mesh, type StandardMaterial } from "@babylonjs/core";
import { AERO, GRAVITY, MAGNET } from "../../combat/decks";
import type { Vec3 } from "../../combat/types";
import { hex, type Stage } from "../stage";
import { Beam } from "./beam";
import { c4, type Vfx } from "./vfx";

const RINGS = 3;
/** Gravity (round 9): a ball above the hero pulls the arena in, holds, then crushes — timed with World.stepGravityWell. */
const GRAVITY_PULL = GRAVITY.pullFrames / 60;
const GRAVITY_HOLD = GRAVITY.holdFrames / 60;
const GRAVITY_CRUSH = 0.3; // s: the burst + fade after the hold ends
const GRAVITY_TOTAL = GRAVITY_PULL + GRAVITY_HOLD + GRAVITY_CRUSH;

/**
 * Gravity (KH final-Gravity, round 9): a dark violet ball forms above the hero, pull-in streaks race
 * into it out of a shrinking shell while it grows (World.stepGravityWell's pull phase), it holds with a
 * slow pulse and orbiting rings, then crushes: a hard ring races out across the floor below it, dust
 * and dark motes fly, and it fades. Alpha-blended (it darkens what is inside; additive light could not
 * read as "heavy"). Nothing in it is white: the Explosion finisher owns the bright pillar. One ball at
 * a time (a re-cast restarts it).
 */
export class GravityFx {
  private readonly root: TransformNode;
  private readonly ball: Mesh;
  private readonly ballMat: StandardMaterial;
  private readonly rings: Mesh[] = [];
  private readonly ringMats: StandardMaterial[] = [];
  private t = -1;
  private crushed = false;
  private readonly at = new Vector3();
  private readonly v = new Vector3();
  private readonly base = new Vector3();
  private readonly tip = new Vector3();
  private readonly violet: Color4;
  private readonly ink: Color4;

  constructor(stage: Stage, private readonly vfx: Vfx, private readonly shake: (amount: number) => void) {
    const { scene } = stage;
    const col = hex(GRAVITY_COLOR);
    this.violet = Color4.FromColor3(col, 1);
    this.ink = new Color4(0.16, 0.08, 0.3, 1);
    this.root = new TransformNode("gravityFx", scene);
    this.root.parent = stage.root;
    this.ball = MeshBuilder.CreateSphere("gravityBall", { diameter: 1.1, segments: 20 }, scene);
    this.ball.parent = this.root;
    this.ball.isPickable = false;
    const m = (this.ballMat = stage.emissive("gravityBallM", "#1a0f3a", 1));
    m.alpha = 0.5;
    m.backFaceCulling = false;
    // the silhouette glows violet, the face stays dark
    m.emissiveFresnelParameters = new FresnelParameters();
    m.emissiveFresnelParameters.leftColor = col.scale(1.6);
    m.emissiveFresnelParameters.rightColor = new Color3(0.06, 0.02, 0.14);
    m.emissiveFresnelParameters.power = 2.2;
    m.emissiveFresnelParameters.bias = 0;
    this.ball.material = m;
    stage.noGlow(this.ball);
    for (let i = 0; i < RINGS; i++) {
      const r = MeshBuilder.CreateTorus("gravityRing" + i, { diameter: 1.6, thickness: 0.045, tessellation: 40 }, scene);
      r.parent = this.root;
      r.isPickable = false;
      const rm = stage.emissive("gravityRingM" + i, GRAVITY_DEEP, 0.9);
      rm.alpha = 0.75;
      r.material = rm;
      stage.noGlow(r); // bloomed, the rings turned into a white bar seen edge-on
      this.rings.push(r);
      this.ringMats.push(rm);
    }
    this.root.setEnabled(false);
  }

  /** Forms the ball at `at` (world point, already lifted above the hero). */
  start(at: Vec3): void {
    this.at.set(at.x, at.y, at.z);
    this.t = 0;
    this.crushed = false;
    this.root.position.copyFrom(this.at);
    this.root.setEnabled(true);
  }

  update(dt: number): void {
    if (this.t < 0) return;
    this.t += dt;
    const t = this.t;
    if (t >= GRAVITY_TOTAL) {
      this.t = -1;
      this.root.setEnabled(false);
      return;
    }
    if (t < GRAVITY_PULL) {
      // pull: the ball grows in, streaks race into it out of a shrinking shell
      const k = t / GRAVITY_PULL;
      const grow = 1 - (1 - k) * (1 - k);
      this.ball.scaling.setAll(grow);
      this.ballMat.alpha = 0.5 * grow;
      for (let i = 0; i < RINGS; i++) {
        const ring = this.rings[i]!;
        ring.setEnabled(true);
        ring.scaling.setAll(grow * (1.1 - i * 0.18));
        ring.rotation.set(1.1 + i * 0.5, this.t * (2 + i), 0);
        this.ringMats[i]!.alpha = 0.7 * grow;
      }
      if (Math.floor(t * 26) !== Math.floor((t - dt) * 26)) {
        const shell = 1.4 + (1 - k) * 2.2;
        const a = this.vfx.rand(0, Math.PI * 2), u = this.vfx.rand(-0.6, 0.9);
        const c = Math.sqrt(1 - u * u);
        this.base.set(this.at.x + Math.cos(a) * c * shell, this.at.y + u * shell, this.at.z + Math.sin(a) * c * shell);
        this.tip.set((this.at.x - this.base.x) * 3.2, (this.at.y - this.base.y) * 3.2, (this.at.z - this.base.z) * 3.2);
        this.vfx.streak(this.base, this.tip, 0.26, 0.05, 0.06, this.vfx.rand(0, 1) < 0.5 ? this.violet : this.ink);
      }
      return;
    }
    if (t < GRAVITY_PULL + GRAVITY_HOLD) {
      // hold: a slow pulse, rings orbiting
      const ht = t - GRAVITY_PULL;
      this.ball.scaling.setAll(1 + Math.sin(ht * 9) * 0.04);
      this.ballMat.alpha = 0.5;
      for (let i = 0; i < RINGS; i++) {
        const ring = this.rings[i]!;
        ring.scaling.setAll(1.1 - i * 0.18);
        ring.rotation.set(1.1 + i * 0.5, this.t * (2 + i), 0);
        this.ringMats[i]!.alpha = 0.7;
      }
      return;
    }
    // crush: a hard ring races out across the floor below the ball, dust, dark motes; the ball fades fast
    const ct = t - GRAVITY_PULL - GRAVITY_HOLD;
    const fade = Math.max(0, 1 - ct / GRAVITY_CRUSH);
    this.ball.scaling.setAll(1 - ct * 1.5);
    this.ballMat.alpha = 0.5 * fade;
    for (const rm of this.ringMats) rm.alpha = 0.7 * fade;
    if (!this.crushed) {
      this.crushed = true;
      // on the floor below the ball (the field's slope under it, not world y = 0)
      this.v.set(this.at.x, this.at.y, this.at.z);
      this.vfx.ring(this.v, { size: GRAVITY.clumpRadius * 3.4, life: 0.45, ground: true, floor: true, gain: 2, core: hex(GRAVITY_COLOR), edge: hex(GRAVITY_DEEP) });
      this.vfx.ring(this.v, { size: GRAVITY.clumpRadius * 1.7, life: 0.3, ground: true, floor: true, gain: 1.6, edge: hex(GRAVITY_COLOR) });
      this.v.y = this.vfx.floorY(this.at.x, this.at.z, this.at.y);
      this.vfx.dustBurst(this.v, 20, GRAVITY.clumpRadius * 2.6, 4);
      this.v.y = this.at.y - 0.6;
      this.vfx.embers(this.v, this.ink, 26, 1.6, -4);
      this.v.y = this.vfx.floorY(this.at.x, this.at.z, this.at.y) + 0.3;
      this.vfx.embers(this.v, this.violet, 18, 2, 1.5);
      this.shake(0.4);
    }
  }
}

/** Gravity's colour in every look (a dark, cold violet reads as "weight" against the warm dusk). */
export const GRAVITY_COLOR = "#9b6bff";
const GRAVITY_DEEP = "#5a2ee0";

/** Magnet's colour (KH2 blue-violet, distinct from Gravity's cooler violet). */
export const MAGNET_COLOR = "#c26bff";
const MAGNET_DEEP = "#7a2ee0";
const MAGNET_PULL = MAGNET.pullFrames / 60;

/**
 * Magnet (KH2, round 9): an orb forms over the target, pull-in streaks race into it (World.stepMagnetWell's
 * pull phase), then it holds with a slow spin and a soft pulse for the whole hold (World.stepMagnetWell
 * ticks small damage every MAGNET.tickEvery frames; `tick()` sparks the orb each time). No crush: it just
 * fades when the sim releases its victims.
 */
export class MagnetFx {
  private readonly root: TransformNode;
  private readonly orb: Mesh;
  private readonly orbMat: StandardMaterial;
  private readonly ring: Mesh;
  private readonly ringMat: StandardMaterial;
  private t = -1;
  private holding = false;
  private readonly at = new Vector3();
  private readonly v = new Vector3();
  private readonly base = new Vector3();
  private readonly tip = new Vector3();
  private readonly violet: Color4;

  constructor(stage: Stage, private readonly vfx: Vfx, private readonly shake: (amount: number) => void) {
    const { scene } = stage;
    this.violet = Color4.FromColor3(hex(MAGNET_COLOR), 1);
    this.root = new TransformNode("magnetFx", scene);
    this.root.parent = stage.root;
    this.orb = MeshBuilder.CreateSphere("magnetOrb", { diameter: 0.6, segments: 16 }, scene);
    this.orb.parent = this.root;
    this.orb.isPickable = false;
    this.orbMat = stage.emissive("magnetOrbM", MAGNET_COLOR, 1.4);
    this.orb.material = this.orbMat;
    this.ring = MeshBuilder.CreateTorus("magnetRing", { diameter: 1.1, thickness: 0.04, tessellation: 40 }, scene);
    this.ring.parent = this.root;
    this.ring.isPickable = false;
    this.ringMat = stage.emissive("magnetRingM", MAGNET_DEEP, 1);
    this.ringMat.alpha = 0.8;
    this.ring.material = this.ringMat;
    stage.noGlow(this.ring);
    this.root.setEnabled(false);
  }

  /** Forms the orb at `at` (world point over the target, or ahead of the hero). */
  start(at: Vec3): void {
    this.at.set(at.x, at.y, at.z);
    this.t = 0;
    this.holding = false;
    this.root.position.copyFrom(this.at);
    this.root.setEnabled(true);
  }

  /** A hold tick landed: a small spark on the orb (World.stepMagnetWell). */
  tick(): void {
    if (this.t < 0) return;
    this.v.copyFrom(this.at);
    this.vfx.flare(this.v, this.violet, 0.6, 0.1);
    this.vfx.embers(this.v, this.violet, 6, 0.35, 1.5);
  }

  update(dt: number): void {
    if (this.t < 0) return;
    this.t += dt;
    if (!this.holding && this.t >= MAGNET_PULL) this.holding = true;
    if (this.t < MAGNET_PULL) {
      const k = this.t / MAGNET_PULL;
      const grow = 1 - (1 - k) * (1 - k);
      this.orb.scaling.setAll(grow);
      this.ring.scaling.setAll(grow);
      this.ring.rotation.set(1.2, this.t * 3, 0);
      if (Math.floor(this.t * 26) !== Math.floor((this.t - dt) * 26)) {
        const shell = 1.2 + (1 - k) * 1.8;
        const a = this.vfx.rand(0, Math.PI * 2), u = this.vfx.rand(-0.6, 0.9);
        const c = Math.sqrt(1 - u * u);
        this.base.set(this.at.x + Math.cos(a) * c * shell, this.at.y + u * shell, this.at.z + Math.sin(a) * c * shell);
        this.tip.set((this.at.x - this.base.x) * 3, (this.at.y - this.base.y) * 3, (this.at.z - this.base.z) * 3);
        this.vfx.streak(this.base, this.tip, 0.24, 0.045, 0.05, this.violet);
      }
      return;
    }
    // hold: a slow spin and a soft pulse for as long as World keeps the well alive; the caller stops
    // calling start() again once it is over, so this just idles a readable loop
    this.orb.scaling.setAll(1 + Math.sin(this.t * 6) * 0.06);
    this.ring.scaling.setAll(1);
    this.ring.rotation.set(1.2, this.t * 1.6, 0);
  }

  /** Ends the loop (call when the sim's magnetWell is known to be gone). */
  stop(): void {
    if (this.t < 0) return;
    this.t = -1;
    this.root.setEnabled(false);
    void this.shake; // reserved: a future release burst
  }
}

/**
 * Aero (round 9): a translucent cyan-white wind shell forms round the hero for AERO.frames and follows
 * him; three thin bands drift round it. It never blocks the hero's own attacks (view only).
 */
export class AeroFx {
  private readonly root: TransformNode;
  private readonly shell: Mesh;
  private readonly shellMat: StandardMaterial;
  private left = 0;
  private readonly total = AERO.frames / 60;
  private readonly v = new Vector3();
  private readonly vel = new Vector3();

  constructor(private readonly stage: Stage, private readonly vfx: Vfx) {
    const { scene } = stage;
    this.root = new TransformNode("aeroFx", scene);
    this.root.parent = stage.root;
    this.shell = MeshBuilder.CreateSphere("aeroShell", { diameter: (0.4 + AERO.radius) * 2, segments: 18 }, scene);
    this.shell.parent = this.root;
    this.shell.isPickable = false;
    const m = (this.shellMat = stage.emissive("aeroShellM", "#bff6ff", 0.6));
    m.alpha = 0.14;
    m.backFaceCulling = false;
    m.emissiveFresnelParameters = new FresnelParameters();
    m.emissiveFresnelParameters.leftColor = hex("#e6ffff").scale(1.2);
    m.emissiveFresnelParameters.rightColor = new Color3(0.4, 0.7, 0.7);
    m.emissiveFresnelParameters.power = 2.6;
    this.shell.material = m;
    stage.noGlow(this.shell);
    this.root.setEnabled(false);
  }

  /** Starts (or restarts) the barrier for its full duration: a burst so the cast reads at once. */
  start(heroPos?: Vector3): void {
    this.left = this.total;
    this.root.setEnabled(true);
    if (heroPos) {
      this.v.set(heroPos.x, heroPos.y + 0.05, heroPos.z);
      this.vfx.ring(this.v, { size: AERO.radius * 1.3, life: 0.35, ground: true, gain: 1.6, edge: hex("#bff6ff") });
      this.v.y = heroPos.y + 1;
      this.vfx.flare(this.v, c4("#e6ffff", 1), 1.1, 0.14);
    }
  }

  get active(): boolean {
    return this.left > 0;
  }

  update(dt: number, heroPos: Vector3): void {
    if (this.left <= 0) return;
    this.left = Math.max(0, this.left - dt);
    this.v.set(heroPos.x, heroPos.y + 0.95, heroPos.z);
    this.root.position.copyFrom(this.v);
    const age = this.total - this.left;
    const spin = age * 1.6;
    this.shell.rotation.set(spin * 0.6, spin, spin * 0.3);
    const fadeIn = Math.min(1, age / 0.15);
    const fadeOut = Math.min(1, this.left / 0.25);
    this.shellMat.alpha = 0.3 * fadeIn * fadeOut;
    if (this.left <= 0) {
      this.root.setEnabled(false);
      return;
    }
    // a ground ring breathes out every half second so the barrier still reads at gameplay distance
    if (Math.floor(age * 2) !== Math.floor((age - dt) * 2)) {
      this.v.set(heroPos.x, heroPos.y + 0.04, heroPos.z);
      this.vfx.ring(this.v, { size: AERO.radius * 1.15, life: 0.4, ground: true, gain: 1.1, edge: hex("#d6faff") });
    }
    // a light wind-streak sheds off the shell now and then, tangential, so it reads as moving air
    if (Math.floor(age * 8) !== Math.floor((age - dt) * 8)) {
      const a = this.vfx.rand(0, Math.PI * 2);
      this.v.set(heroPos.x + Math.cos(a) * AERO.radius, heroPos.y + this.vfx.rand(0.2, 1.6), heroPos.z + Math.sin(a) * AERO.radius);
      this.vel.set(Math.cos(a + Math.PI / 2) * 3, 0.3, Math.sin(a + Math.PI / 2) * 3);
      this.vfx.streak(this.v, this.vel, 0.3, 0.055, 0.03, c4("#d6faff", 1));
    }
    void this.stage;
  }
}

const EXPLOSION_TIME = 0.45;

/**
 * Explosion (KH2 ability finisher): a light pillar shoots up through the spinning hero, a ring of
 * magic races out along the floor, streaks and balls of light fly outward. Bright but brief, and
 * no full-screen white: the pillar is narrow and the core flare small.
 */
export class ExplosionFx {
  private readonly pillar: Beam;
  private readonly core: Beam;
  private t = -1;
  private readonly at = new Vector3();
  private readonly a = new Vector3();
  private readonly b = new Vector3();
  private readonly slash: Color4;
  private readonly white = new Color4(1, 1, 1, 1);
  private readonly edge: Color3;

  constructor(stage: Stage, private readonly vfx: Vfx, private readonly shake: (amount: number) => void) {
    const look = stage.look;
    this.edge = hex(look.slash[1]);
    this.slash = Color4.FromColor3(hex(look.slash[1]), 1);
    this.pillar = new Beam(stage, "explosionPillar", Color3.White(), hex(look.slash[1]));
    this.pillar.mat.setFloat("falloff", 0.35);
    this.pillar.mat.setFloat("gain", 2.2);
    this.core = new Beam(stage, "explosionCore", Color3.White(), hex(look.accent));
    this.core.mat.setFloat("falloff", 0.2);
    this.core.mat.setFloat("gain", 2.6);
  }

  /** The burst goes off around `at` (the hero's feet). */
  start(at: Vec3): void {
    this.at.set(at.x, at.y, at.z);
    this.t = 0;
    const vfx = this.vfx;
    this.a.set(at.x, at.y + 0.05, at.z);
    vfx.ring(this.a, { size: 4.2, life: 0.5, ground: true, gain: 2.2, core: Color3.White(), edge: this.edge });
    vfx.ring(this.a, { size: 2.4, life: 0.3, ground: true, gain: 1.8 });
    this.a.y = at.y + 1.0;
    vfx.radial(this.a, 30, 14, this.slash, 8);
    vfx.flare(this.a, this.white, 1.2, 0.1);
    vfx.flare(this.a, this.slash, 2.2, 0.2);
    vfx.embers(this.a, this.slash, 24, 0.6, 5);
    this.shake(0.45);
  }

  update(dt: number, cam: Parameters<Beam["set"]>[4]): void {
    if (this.t < 0) return;
    this.t += dt;
    const k = this.t / EXPLOSION_TIME;
    if (k >= 1) {
      this.t = -1;
      this.pillar.hide();
      this.core.hide();
      return;
    }
    // the pillar shoots up fast, then thins and fades
    const up = Math.min(1, this.t / 0.08);
    this.a.set(this.at.x, this.at.y, this.at.z);
    this.b.set(this.at.x, this.at.y + 7.5 * up, this.at.z);
    this.pillar.set(this.a, this.b, 1.5 * (1 - k * 0.7), 1.3 * (1 - k) * (1 - k), cam);
    this.core.set(this.a, this.b, 0.35 * (1 - k * 0.5), 1.5 * (1 - k), cam);
  }
}
