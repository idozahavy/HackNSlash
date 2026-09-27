import { Color3, Color4, FresnelParameters, MeshBuilder, Quaternion, TransformNode, Vector3, type Mesh, type ShaderMaterial, type StandardMaterial } from "@babylonjs/core";
import { AERO, GRAVITY, MAGNET } from "../../combat/decks";
import type { Vec3, WellView } from "../../combat/types";
import { layOnGround } from "../groundFx";
import { hex, type Stage } from "../stage";
import { Beam } from "./beam";
import { arcMaterial, arcMesh } from "./shaders";
import { c4, type Vfx } from "./vfx";

/**
 * Round-9 spell fields: Gravity's ball, Magnet's orb and Aero's wind barrier. Each follows the sim's
 * own state (World.fields: phase, frame, centre, shell radius, victims) every frame, so a re-cast, a
 * reset or an early release can never strand an effect; one-shot bursts (Gravity's crush, Magnet's
 * ticks) come from the sim's events. `start()` plays a view-only preview (previewFx) on the same path.
 */

/** Where a victim's body centre is drawn this frame (false = not drawn). */
export type CenterOf = (id: number, out: Vector3) => boolean;

/** Gravity's colour in every look (a dark, cold violet reads as "weight" against the warm dusk). */
export const GRAVITY_COLOR = "#9b6bff";
const GRAVITY_DEEP = "#5a2ee0";
/** Magnet's colour (KH2 magenta, apart from Gravity's cooler violet). */
export const MAGNET_COLOR = "#e25bff";
const MAGNET_DEEP = "#8a2ee0";
/** Aero's wind (a pale cyan-white that reads on the warm dusk and the neon looks alike). */
export const AERO_COLOR = "#c8fbff";
const AERO_EDGE = "#6fe3ff";

const smoothOut = (k: number) => 1 - (1 - k) * (1 - k);
/** A disc mesh is built in the xy plane: this lays it flat (normal up) before layOnGround tilts it to a slope. */
const FLAT = Quaternion.RotationAxis(new Vector3(1, 0, 0), Math.PI / 2);

/** A view-only stand-in for a sim well (previewFx), advanced by render time. */
class PreviewWell {
  readonly view: WellView = { active: false, phase: "pull", t: 0, center: { x: 0, y: 0, z: 0 }, shell: 1.2, ids: [] };
  private f = 0;

  constructor(private readonly pull: number, private readonly hold: number) {}

  start(at: Vec3, shell: number): void {
    const v = this.view;
    v.active = true;
    v.phase = "pull";
    v.t = 0;
    v.center.x = at.x;
    v.center.y = at.y;
    v.center.z = at.z;
    v.shell = shell;
    this.f = 0;
  }

  /** Advances; returns true on the step the hold ends. */
  advance(dt: number): boolean {
    const v = this.view;
    if (!v.active) return false;
    this.f += dt * 60;
    if (this.f < this.pull) {
      v.phase = "pull";
      v.t = this.f;
      return false;
    }
    v.phase = "hold";
    v.t = this.f - this.pull;
    if (v.t < this.hold) return false;
    v.active = false;
    return true;
  }
}

/**
 * Gravity (KH final-Gravity): a dark singularity with a violet event-horizon rim forms over the hero,
 * an accretion disc and two rings spinning round it and a dark pool on the floor under it. While it
 * pulls, violet streaks run from every victim into the ball; while it holds the pool deepens and the
 * ball throbs. The crush implodes the ball to a point, then a flash, a ring racing across the floor,
 * dust and dark motes. Alpha-blended (it darkens: additive light could not read as "heavy").
 */
export class GravityFx {
  private readonly root: TransformNode;
  private readonly ball: Mesh;
  private readonly ballMat: StandardMaterial;
  private readonly rings: Mesh[] = [];
  private readonly ringMats: StandardMaterial[] = [];
  private readonly disc: Mesh;
  private readonly discMat: StandardMaterial;
  private readonly pool: Mesh;
  private readonly poolMat: StandardMaterial;
  private mode: "off" | "live" | "crush" | "fade" = "off";
  /** Seconds into the crush / fade tail. */
  private tail = 0;
  private time = 0;
  private grow = 0;
  private readonly preview = new PreviewWell(GRAVITY.pullFrames, GRAVITY.holdFrames);
  private readonly at = new Vector3();
  private readonly v = new Vector3();
  private readonly c = new Vector3();
  private readonly vel = new Vector3();
  private readonly violet: Color4;
  private readonly ink = new Color4(0.16, 0.08, 0.3, 1);
  private readonly white = new Color4(0.9, 0.85, 1, 1);
  private readonly col: Color3;
  private readonly deep: Color3;
  /** The singularity's light, bleeding out between the bodies packed round it. */
  private readonly coreDim = new Color4(0.3, 0.2, 0.45, 1);
  private streakAcc = 0;

  constructor(private readonly stage: Stage, private readonly vfx: Vfx, private readonly shake: (amount: number) => void) {
    const { scene } = stage;
    this.col = hex(GRAVITY_COLOR);
    this.deep = hex(GRAVITY_DEEP);
    this.violet = Color4.FromColor3(this.col, 1);
    this.root = new TransformNode("gravityFx", scene);
    this.root.parent = stage.root;
    this.ball = MeshBuilder.CreateSphere("gravityBall", { diameter: 1.1, segments: 20 }, scene);
    this.ball.parent = this.root;
    this.ball.isPickable = false;
    const m = (this.ballMat = stage.emissive("gravityBallM", "#0b0620", 1));
    m.alpha = 0.92;
    // the silhouette glows violet (an event horizon), the face stays near black
    m.emissiveFresnelParameters = new FresnelParameters();
    m.emissiveFresnelParameters.leftColor = this.col.scale(2.4);
    m.emissiveFresnelParameters.rightColor = new Color3(0.03, 0.01, 0.07);
    m.emissiveFresnelParameters.power = 2.6;
    m.emissiveFresnelParameters.bias = 0;
    this.ball.material = m;
    stage.noGlow(this.ball);
    for (let i = 0; i < 2; i++) {
      const r = MeshBuilder.CreateTorus("gravityRing" + i, { diameter: 1.7 + i * 0.35, thickness: 0.04, tessellation: 40 }, scene);
      r.parent = this.root;
      r.isPickable = false;
      const rm = stage.emissive("gravityRingM" + i, i === 0 ? GRAVITY_COLOR : GRAVITY_DEEP, 1);
      rm.alpha = 0.8;
      r.material = rm;
      stage.noGlow(r); // bloomed, the rings turned into a white bar seen edge-on
      this.rings.push(r);
      this.ringMats.push(rm);
    }
    // accretion disc: a wide flat band that spins fast round the ball
    this.disc = MeshBuilder.CreateTorus("gravityDisc", { diameter: 2.2, thickness: 0.5, tessellation: 40 }, scene);
    this.disc.parent = this.root;
    this.disc.isPickable = false;
    this.disc.scaling.y = 0.06;
    this.discMat = stage.emissive("gravityDiscM", GRAVITY_DEEP, 0.7);
    this.discMat.alpha = 0.35;
    this.disc.material = this.discMat;
    stage.noGlow(this.disc);
    // the dark pool on the floor under the ball: weight pressing down
    this.pool = MeshBuilder.CreateDisc("gravityPool", { radius: 1, tessellation: 40 }, scene);
    this.pool.parent = stage.root;
    this.pool.isPickable = false;
    this.pool.rotationQuaternion = FLAT.clone();
    this.poolMat = stage.emissive("gravityPoolM", "#07030f", 1);
    this.poolMat.alpha = 0;
    this.poolMat.disableDepthWrite = true;
    this.pool.material = this.poolMat;
    stage.noGlow(this.pool);
    this.root.setEnabled(false);
    this.pool.setEnabled(false);
  }

  /** View-only preview (previewFx): a ball at `at` runs its pull, hold and crush on its own clock. */
  start(at: Vec3): void {
    this.preview.start(at, 1.3);
  }

  /** The sim's crush (gravityWell "crush" event): the ball implodes, then the shock goes out. */
  crush(at: Vec3): void {
    this.at.set(at.x, at.y, at.z);
    this.mode = "crush";
    this.tail = 0;
    const vfx = this.vfx;
    vfx.flare(this.at, this.white, 1.4, 0.08);
    vfx.flare(this.at, this.violet, 3.2, 0.22);
    vfx.embers(this.at, this.ink, 30, 0.9, -5);
    // the shock goes out across the floor under the ball (the field's slope / a ruin top, not world y = 0)
    this.v.set(at.x, at.y, at.z);
    vfx.ring(this.v, { size: 5.2, life: 0.5, ground: true, floor: true, gain: 2.2, core: this.col, edge: this.deep });
    vfx.ring(this.v, { size: 2.6, life: 0.3, ground: true, floor: true, gain: 1.8, edge: this.col });
    this.v.y = vfx.floorY(at.x, at.z, at.y);
    vfx.dustBurst(this.v, 26, 2.8, 5);
    this.v.y += 0.3;
    vfx.embers(this.v, this.violet, 18, 2, 1.5);
    this.shake(0.5);
  }

  update(dt: number, sim: WellView, centerOf: CenterOf): void {
    this.time += dt;
    if (this.preview.advance(dt)) this.crush(this.preview.view.center);
    const f = sim.active ? sim : this.preview.view.active ? this.preview.view : null;
    if (f) {
      if (this.mode !== "live") this.enter();
      this.live(dt, f, centerOf);
      return;
    }
    if (this.mode === "live") {
      this.mode = "fade"; // cleared without a crush (reset): fade out
      this.tail = 0;
    }
    if (this.mode === "off") return;
    this.tail += dt;
    const crush = this.mode === "crush";
    const k = Math.min(1, this.tail / (crush ? 0.32 : 0.16));
    // crush: the ball implodes to a point in the first 80 ms; the rings and disc fling out and fade
    const imp = crush ? Math.max(0, 1 - this.tail / 0.08) : 1 - k;
    this.ball.scaling.setAll(Math.max(0.001, this.grow * imp));
    this.ballMat.alpha = 0.92 * imp;
    for (let i = 0; i < this.rings.length; i++) {
      this.rings[i]!.scaling.setAll((1 + k * (crush ? 1.6 : 0)) * (1 - i * 0.1));
      this.ringMats[i]!.alpha = 0.8 * (1 - k);
    }
    this.disc.scaling.set(1 + k * 1.2, 0.06, 1 + k * 1.2);
    this.discMat.alpha = 0.35 * (1 - k);
    this.poolMat.alpha = 0.5 * (1 - k);
    if (k >= 1) {
      this.mode = "off";
      this.root.setEnabled(false);
      this.pool.setEnabled(false);
    }
  }

  private enter(): void {
    this.mode = "live";
    this.grow = 0;
    this.root.setEnabled(true);
    this.pool.setEnabled(true);
  }

  private live(dt: number, f: WellView, centerOf: CenterOf): void {
    this.at.set(f.center.x, f.center.y, f.center.z);
    this.root.position.copyFrom(this.at);
    const pull = f.phase === "pull";
    const k = pull ? Math.min(1, f.t / GRAVITY.pullFrames) : 1;
    const hk = pull ? 0 : Math.min(1, f.t / GRAVITY.holdFrames);
    this.grow = smoothOut(k);
    const t = this.time;
    // the ball grows in (as big as the crowd it holds), then throbs harder as the crush nears
    const size = Math.max(1, f.shell * 0.75);
    this.ball.scaling.setAll(this.grow * size * (1 + Math.sin(t * (9 + hk * 20)) * (0.03 + hk * 0.05)));
    // its light shines out between the victims (additive: it reads through the dark bodies); round 11: kept small
    // and dim, a new flare every frame stacked into a white bloom ball that hid the pulled bodies
    this.vfx.flare(this.at, this.coreDim, (0.7 + hk * 0.35) * size * this.grow, 0.05);
    this.ballMat.alpha = 0.92 * this.grow;
    for (let i = 0; i < this.rings.length; i++) {
      const ring = this.rings[i]!;
      ring.scaling.setAll(this.grow * (1 - hk * 0.25) * (1 - i * 0.1));
      ring.rotation.set(1.15 + i * 0.7, t * (2.5 + i * 1.5) * (i ? -1 : 1), 0.3);
      this.ringMats[i]!.alpha = 0.8 * this.grow;
    }
    this.disc.rotation.set(0.35, t * (5 + hk * 6), 0.15);
    const ds = this.grow * (0.8 + f.shell * 0.35) * (1 - hk * 0.3);
    this.disc.scaling.set(ds, 0.06, ds);
    this.discMat.alpha = 0.35 * this.grow;
    // the pool under the clump: as wide as the clump, darkening through the hold
    // on the floor under the ball, tilted to a slope (at world y = 0 it was buried in a hill)
    layOnGround(this.pool, this.stage.ground, this.at.x, this.at.y, this.at.z, 0.03, FLAT);
    this.pool.scaling.setAll(Math.max(0.3, f.shell + 1.1) * this.grow);
    this.poolMat.alpha = (0.45 + hk * 0.3) * this.grow;
    // streaks: from every victim into the ball (the pull made visible), and a few out of empty air
    this.streakAcc += dt * (pull ? 30 : 18);
    const n = Math.floor(this.streakAcc);
    this.streakAcc -= n;
    for (let s = 0; s < n; s++) {
      const ids = f.ids;
      if (ids.length > 0 && s % 2 === 0) {
        const id = ids[Math.floor(this.vfx.rand(0, ids.length))]!;
        if (!centerOf(id, this.c)) continue;
      } else {
        const a = this.vfx.rand(0, Math.PI * 2), u = this.vfx.rand(-0.5, 0.9), r = 1.4 + (1 - k) * 2.4;
        const ring = Math.sqrt(1 - u * u);
        this.c.set(this.at.x + Math.cos(a) * ring * r, this.at.y + u * r, this.at.z + Math.sin(a) * ring * r);
      }
      this.vel.copyFrom(this.at).subtractInPlace(this.c).scaleInPlace(3);
      this.vfx.streak(this.c, this.vel, 0.24, 0.05, 0.06, this.vfx.rand(0, 1) < 0.6 ? this.violet : this.ink);
    }
  }
}

/**
 * Magnet (KH2): a hot magenta orb over the target with two counter-spinning rings and a faint field
 * shell the size of the clump. While it pulls, streaks run from the victims into the orb; each hold
 * tick flashes the rings and arcs a spark out to every victim; the release flings the rings out and
 * the orb pops.
 */
export class MagnetFx {
  private readonly root: TransformNode;
  private readonly orb: Mesh;
  private readonly orbMat: StandardMaterial;
  private readonly rings: Mesh[] = [];
  private readonly ringMats: StandardMaterial[] = [];
  private readonly field: Mesh;
  private readonly fieldMat: StandardMaterial;
  private mode: "off" | "live" | "fade" = "off";
  private tail = 0;
  private time = 0;
  private grow = 0;
  private shell = 1;
  /** Tick flash, 1 on a tick and decaying. */
  private zap = 0;
  private readonly preview = new PreviewWell(MAGNET.pullFrames, MAGNET.holdFrames);
  private readonly at = new Vector3();
  private readonly c = new Vector3();
  private readonly vel = new Vector3();
  private readonly magenta: Color4;
  private readonly white = new Color4(1, 0.9, 1, 1);
  private readonly ringBase: Color3[];
  private streakAcc = 0;
  private lastIds: readonly number[] = [];
  private centerOf: CenterOf = () => false;

  constructor(stage: Stage, private readonly vfx: Vfx, private readonly shake: (amount: number) => void) {
    const { scene } = stage;
    this.magenta = Color4.FromColor3(hex(MAGNET_COLOR), 1);
    this.root = new TransformNode("magnetFx", scene);
    this.root.parent = stage.root;
    this.orb = MeshBuilder.CreateSphere("magnetOrb", { diameter: 0.55, segments: 16 }, scene);
    this.orb.parent = this.root;
    this.orb.isPickable = false;
    // a hot magenta core, not white: bloomed, a white orb washed the clump out
    this.orbMat = stage.emissive("magnetOrbM", "#ff9cff", 1);
    this.orbMat.emissiveFresnelParameters = new FresnelParameters();
    this.orbMat.emissiveFresnelParameters.leftColor = hex(MAGNET_COLOR).scale(1.4);
    this.orbMat.emissiveFresnelParameters.rightColor = new Color3(1, 0.7, 1);
    this.orbMat.emissiveFresnelParameters.power = 1.5;
    this.orb.material = this.orbMat;
    this.ringBase = [hex(MAGNET_COLOR), hex(MAGNET_DEEP)];
    for (let i = 0; i < 2; i++) {
      const r = MeshBuilder.CreateTorus("magnetRing" + i, { diameter: 2, thickness: 0.035, tessellation: 48 }, scene);
      r.parent = this.root;
      r.isPickable = false;
      const rm = stage.emissive("magnetRingM" + i, i === 0 ? MAGNET_COLOR : MAGNET_DEEP, 1);
      rm.alpha = 0.85;
      r.material = rm;
      stage.noGlow(r);
      this.rings.push(r);
      this.ringMats.push(rm);
    }
    this.field = MeshBuilder.CreateSphere("magnetField", { diameter: 2, segments: 18 }, scene);
    this.field.parent = this.root;
    this.field.isPickable = false;
    const fm = (this.fieldMat = stage.emissive("magnetFieldM", "#000000", 1));
    fm.alpha = 0.2;
    fm.backFaceCulling = false;
    fm.disableDepthWrite = true;
    fm.emissiveFresnelParameters = new FresnelParameters();
    fm.emissiveFresnelParameters.leftColor = hex(MAGNET_COLOR).scale(0.9);
    fm.emissiveFresnelParameters.rightColor = Color3.Black();
    fm.emissiveFresnelParameters.power = 3;
    fm.emissiveFresnelParameters.bias = 0;
    this.field.material = fm;
    stage.noGlow(this.field);
    this.root.setEnabled(false);
  }

  /** View-only preview (previewFx). */
  start(at: Vec3): void {
    this.preview.start(at, 1.1);
  }

  /** A hold tick landed (magnetWell "tick"): the rings flash and a spark arcs out to every victim. */
  tick(): void {
    if (this.mode !== "live") return;
    this.zap = 1;
    this.vfx.flare(this.at, this.magenta, 0.9, 0.08);
    for (const id of this.lastIds) {
      if (!this.centerOf(id, this.c)) continue;
      this.vel.copyFrom(this.c).subtractInPlace(this.at).scaleInPlace(5);
      this.vfx.streak(this.at, this.vel, 0.12, 0.05, 0.05, this.white);
      this.vfx.embers(this.c, this.magenta, 2, 0.15, 1);
    }
    this.shake(0.05);
  }

  /**
   * Round 11 (KH2): the hold ends in a small crush (magnetWell "crush"): the orb implodes with a flash, a shock ring
   * runs across the floor under the clump and the rings fling out as the victims are slammed down.
   */
  crush(at: Vec3): void {
    this.at.set(at.x, at.y, at.z);
    const vfx = this.vfx;
    vfx.flare(this.at, this.white, 1.3, 0.08);
    vfx.flare(this.at, this.magenta, 2.6, 0.2);
    vfx.embers(this.at, this.magenta, 24, 0.6, -4);
    for (const id of this.lastIds) {
      if (!this.centerOf(id, this.c)) continue;
      this.vel.copyFrom(this.c).subtractInPlace(this.at).scaleInPlace(6);
      this.vel.y = -6;
      vfx.streak(this.at, this.vel, 0.16, 0.06, 0.06, this.white);
    }
    this.c.set(at.x, vfx.floorY(at.x, at.z, at.y), at.z);
    vfx.ring(this.c, { size: 2.2 + this.shell, life: 0.4, ground: true, floor: true, gain: 2, core: this.ringBase[0], edge: this.ringBase[1] });
    vfx.dustBurst(this.c, 16, 1.6 + this.shell * 0.5, 4);
    this.shake(0.25);
    // the live orb fades from here without the softer "release" pop
    if (this.mode === "live") {
      this.mode = "fade";
      this.tail = 0;
    }
  }

  /** The orb lets go (magnetWell "release"): the rings fling out, the orb pops. */
  release(): void {
    if (this.mode !== "live") return;
    this.vfx.flare(this.at, this.white, 1, 0.08);
    this.vfx.flare(this.at, this.magenta, 1.8, 0.18);
    this.vfx.embers(this.at, this.magenta, 16, 0.4, 2);
  }

  update(dt: number, sim: WellView, centerOf: CenterOf): void {
    this.time += dt;
    this.centerOf = centerOf;
    if (this.preview.advance(dt)) this.release();
    const f = sim.active ? sim : this.preview.view.active ? this.preview.view : null;
    this.zap = Math.max(0, this.zap - dt / 0.18);
    if (f) {
      if (this.mode !== "live") {
        this.mode = "live";
        this.grow = 0;
        this.root.setEnabled(true);
      }
      this.live(dt, f);
      return;
    }
    if (this.mode === "live") {
      this.release();
      this.mode = "fade";
      this.tail = 0;
    }
    if (this.mode === "off") return;
    this.tail += dt;
    const k = Math.min(1, this.tail / 0.25);
    this.orb.scaling.setAll(Math.max(0.001, (1 - k) * (1 + k)));
    for (let i = 0; i < this.rings.length; i++) {
      this.rings[i]!.scaling.setAll((this.shell + 0.35) * (1 + k * 1.5));
      this.ringMats[i]!.alpha = 0.85 * (1 - k);
    }
    this.fieldMat.alpha = 0.2 * (1 - k);
    if (k >= 1) {
      this.mode = "off";
      this.root.setEnabled(false);
    }
  }

  private live(dt: number, f: WellView): void {
    this.at.set(f.center.x, f.center.y, f.center.z);
    this.root.position.copyFrom(this.at);
    this.lastIds = f.ids;
    const pull = f.phase === "pull";
    const k = pull ? Math.min(1, f.t / MAGNET.pullFrames) : 1;
    this.grow = smoothOut(k);
    this.shell += (Math.max(0.5, f.shell) - this.shell) * (1 - Math.exp(-12 * dt));
    const t = this.time, z = this.zap;
    this.orb.scaling.setAll(this.grow * (1 + Math.sin(t * 7) * 0.07 + z * 0.35));
    for (let i = 0; i < this.rings.length; i++) {
      const ring = this.rings[i]!;
      ring.scaling.setAll(this.grow * (this.shell + 0.35) * (1 + z * 0.08));
      ring.rotation.set(1.25 + i * 0.6, t * (i ? -3.2 : 2.4), i ? 0.5 : -0.3);
      this.ringBase[i]!.scaleToRef(1 + z * 1.6, this.ringMats[i]!.emissiveColor);
      this.ringMats[i]!.alpha = 0.85 * this.grow;
    }
    this.field.scaling.setAll(this.grow * (this.shell + 0.5));
    this.fieldMat.alpha = (0.2 + z * 0.15) * this.grow;
    // pull: streaks from the victims (and the air round the orb) into it
    this.streakAcc += dt * (pull ? 34 : 8);
    const n = Math.floor(this.streakAcc);
    this.streakAcc -= n;
    for (let s = 0; s < n; s++) {
      if (f.ids.length > 0 && s % 2 === 0) {
        const id = f.ids[Math.floor(this.vfx.rand(0, f.ids.length))]!;
        if (!this.centerOf(id, this.c)) continue;
      } else {
        const a = this.vfx.rand(0, Math.PI * 2), u = this.vfx.rand(-0.6, 0.9), r = 1.2 + (1 - k) * 1.8;
        const ring = Math.sqrt(1 - u * u);
        this.c.set(this.at.x + Math.cos(a) * ring * r, this.at.y + u * r, this.at.z + Math.sin(a) * ring * r);
      }
      this.vel.copyFrom(this.at).subtractInPlace(this.c).scaleInPlace(3.2);
      this.vfx.streak(this.c, this.vel, 0.22, 0.045, 0.05, this.magenta);
    }
  }
}

const AERO_BANDS: readonly { y: number; r: number; tilt: number; speed: number; arc: number }[] = [
  { y: 0.25, r: 1.0, tilt: 0.12, speed: 7.5, arc: 250 },
  { y: 0.75, r: 1.12, tilt: -0.22, speed: -6.2, arc: 220 },
  { y: 1.25, r: 1.06, tilt: 0.3, speed: 8.4, arc: 240 },
  { y: 1.8, r: 0.9, tilt: -0.15, speed: -7, arc: 200 },
];

/**
 * Aero (round 9): a whirlwind round the hero for AERO.frames: four comet-tailed wind bands sweeping
 * round him at different heights and tilts, a faint shell, streaks spiralling up, and a ground ring
 * breathing out every half second so it reads at gameplay distance. The cast bursts a gust ring;
 * the end flings the bands out. Follows the sim's barrier (World.fields.aeroLeft).
 */
export class AeroFx {
  private readonly root: TransformNode;
  private readonly shell: Mesh;
  private readonly shellMat: StandardMaterial;
  private readonly bands: { node: TransformNode; mat: ShaderMaterial }[] = [];
  private mode: "off" | "live" | "fade" = "off";
  private tail = 0;
  private age = 0;
  private previewLeft = 0;
  private readonly radius = 0.4 + AERO.radius;
  private readonly v = new Vector3();
  private readonly vel = new Vector3();
  private readonly wind: Color4;
  private readonly flash: Color4;
  private readonly edge: Color3;

  constructor(stage: Stage, private readonly vfx: Vfx) {
    const { scene } = stage;
    this.wind = c4(AERO_COLOR, 1);
    this.flash = c4("#f2ffff", 1);
    this.edge = hex(AERO_EDGE);
    this.root = new TransformNode("aeroFx", scene);
    this.root.parent = stage.root;
    this.shell = MeshBuilder.CreateSphere("aeroShell", { diameter: this.radius * 2, segments: 18 }, scene);
    this.shell.parent = this.root;
    this.shell.isPickable = false;
    this.shell.position.y = 0.95;
    const m = (this.shellMat = stage.emissive("aeroShellM", "#000000", 1));
    m.alpha = 0.16;
    m.backFaceCulling = false;
    m.disableDepthWrite = true;
    m.emissiveFresnelParameters = new FresnelParameters();
    m.emissiveFresnelParameters.leftColor = hex(AERO_COLOR).scale(0.8);
    m.emissiveFresnelParameters.rightColor = Color3.Black();
    m.emissiveFresnelParameters.power = 3.2;
    m.emissiveFresnelParameters.bias = 0;
    this.shell.material = m;
    stage.noGlow(this.shell);
    AERO_BANDS.forEach((b, i) => {
      const node = new TransformNode("aeroBand" + i, scene);
      node.parent = this.root;
      node.position.y = b.y;
      const mesh = arcMesh(scene, "aeroBandMesh" + i, 0.9, 1, 0, b.arc, 40, "xz");
      mesh.parent = node;
      mesh.isPickable = false;
      mesh.scaling.setAll(this.radius * b.r);
      mesh.alwaysSelectAsActiveMesh = true;
      const mat = arcMaterial(scene, "aeroBandM" + i, hex(AERO_COLOR), this.edge);
      mat.setFloat("tail", 0.85);
      mat.setFloat("gain", 1.5);
      mesh.material = mat;
      stage.noGlow(mesh);
      this.bands.push({ node, mat });
    });
    this.root.setEnabled(false);
  }

  /** View-only preview (previewFx): the barrier for its full duration round the hero. */
  start(): void {
    this.previewLeft = AERO.frames / 60;
  }

  /** The cast (aero event): a gust ring and a flare so it reads at once; round 11: a wide shove ring out to `pulse` m. */
  burst(at: Vec3, pulse = 0): void {
    this.v.set(at.x, at.y + 0.05, at.z);
    this.vfx.ring(this.v, { size: this.radius * 1.6, life: 0.4, ground: true, gain: 2, core: hex(AERO_COLOR), edge: this.edge });
    if (pulse > 0) {
      this.vfx.ring(this.v, { size: pulse, life: 0.3, ground: true, gain: 2.4, core: this.edge, edge: hex(AERO_COLOR) });
      this.vfx.dustBurst(at, 22, pulse * 0.8, 7);
    }
    this.v.y = at.y + 1;
    this.vfx.flare(this.v, this.flash, 1.3, 0.14);
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      this.vel.set(Math.sin(a) * 9, this.vfx.rand(0, 1.5), Math.cos(a) * 9);
      this.v.set(at.x + Math.sin(a) * 0.5, at.y + this.vfx.rand(0.3, 1.5), at.z + Math.cos(a) * 0.5);
      this.vfx.streak(this.v, this.vel, 0.26, 0.06, 0.04, this.wind);
    }
  }

  update(dt: number, simLeft: number, heroPos: Vector3): void {
    this.previewLeft = Math.max(0, this.previewLeft - dt);
    const on = simLeft > 0 || this.previewLeft > 0;
    this.root.position.set(heroPos.x, heroPos.y, heroPos.z);
    if (on) {
      if (this.mode !== "live") {
        this.mode = "live";
        this.age = 0;
        this.root.setEnabled(true);
      }
      this.live(dt, simLeft > 0 ? simLeft / 60 : this.previewLeft, heroPos);
      return;
    }
    if (this.mode === "live") {
      this.mode = "fade";
      this.tail = 0;
    }
    if (this.mode === "off") return;
    this.tail += dt;
    const k = Math.min(1, this.tail / 0.3);
    this.shellMat.alpha = 0.16 * (1 - k);
    for (let i = 0; i < this.bands.length; i++) {
      const b = this.bands[i]!;
      b.node.rotation.y += AERO_BANDS[i]!.speed * dt * 1.5;
      b.node.scaling.set(1 + k * 0.8, 1, 1 + k * 0.8);
      b.mat.setFloat("fade", 1 - k);
    }
    if (k >= 1) {
      this.mode = "off";
      this.root.setEnabled(false);
    }
  }

  private live(dt: number, left: number, heroPos: Vector3): void {
    this.age += dt;
    const age = this.age;
    const fadeIn = Math.min(1, age / 0.18);
    const fadeOut = Math.min(1, left / 0.35);
    const k = fadeIn * fadeOut;
    this.shellMat.alpha = 0.16 * k;
    this.shell.rotation.y = age * 1.6;
    for (let i = 0; i < this.bands.length; i++) {
      const b = this.bands[i]!, d = AERO_BANDS[i]!;
      b.node.rotation.set(d.tilt + Math.sin(age * 2 + i) * 0.08, b.node.rotation.y + d.speed * dt, 0);
      const s = 0.6 + 0.4 * fadeIn;
      b.node.scaling.set(s, 1, s);
      b.mat.setFloat("fade", k * (0.75 + Math.sin(age * 9 + i * 1.7) * 0.25));
    }
    // a ground ring breathes out every half second so the barrier still reads at gameplay distance
    if (Math.floor(age * 2) !== Math.floor((age - dt) * 2)) {
      this.v.set(heroPos.x, heroPos.y + 0.04, heroPos.z);
      this.vfx.ring(this.v, { size: this.radius * 1.2, life: 0.45, ground: true, gain: 1.1, edge: this.edge });
    }
    // wind streaks spiral up round the barrier: tangential and rising
    if (Math.floor(age * 14) !== Math.floor((age - dt) * 14)) {
      const a = this.vfx.rand(0, Math.PI * 2), r = this.radius * this.vfx.rand(0.85, 1.05);
      this.v.set(heroPos.x + Math.cos(a) * r, heroPos.y + this.vfx.rand(0.1, 1.2), heroPos.z + Math.sin(a) * r);
      this.vel.set(-Math.sin(a) * 7, 2.2, Math.cos(a) * 7);
      this.vfx.streak(this.v, this.vel, 0.28, 0.05, 0.035, this.wind);
    }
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
