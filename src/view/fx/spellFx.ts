import { Color3, Color4, FresnelParameters, MeshBuilder, TransformNode, Vector3, type Mesh, type StandardMaterial } from "@babylonjs/core";
import type { Vec3 } from "../../combat/types";
import { hex, type Stage } from "../stage";
import { Beam } from "./beam";
import type { Vfx } from "./vfx";

const GRAVITY_TIME = 0.8; // s the dome lives
const DROP = 0.1; // s: the dome falls onto the target and hits the floor (the sim's hits land now)
const CRUSH = 0.24; // s: squashed flat under its own weight
const RINGS = 3;

/**
 * Gravity: a dark violet dome drops out of the air onto the target area, hits the floor as the
 * spell lands and crushes flat. The dome is alpha-blended (it darkens what is inside; additive light
 * could not read as "heavy") with a violet rim; three deep-violet rings fall inward from above, and at
 * the impact a crack ring and dust race out along the floor while dark motes rain down. Nothing in it
 * is white: the Explosion finisher owns the bright pillar. One dome at a time (a re-cast restarts it).
 */
export class GravityFx {
  private readonly root: TransformNode;
  private readonly dome: Mesh;
  private readonly domeMat: StandardMaterial;
  private readonly rings: Mesh[] = [];
  private readonly ringMats: StandardMaterial[] = [];
  private t = -1;
  private radius = 3;
  private crushed = false;
  private readonly at = new Vector3();
  private readonly v = new Vector3();
  private readonly violet: Color4;
  private readonly dark = new Color4(0.16, 0.08, 0.3, 1);

  constructor(stage: Stage, private readonly vfx: Vfx, private readonly shake: (amount: number) => void) {
    const { scene } = stage;
    const col = hex(GRAVITY_COLOR);
    this.violet = Color4.FromColor3(col, 1);
    this.root = new TransformNode("gravityFx", scene);
    this.root.parent = stage.root;
    this.dome = MeshBuilder.CreateSphere("gravityDome", { diameter: 2, segments: 20, slice: 0.5 }, scene);
    this.dome.parent = this.root;
    this.dome.isPickable = false;
    const m = (this.domeMat = stage.emissive("gravityDomeM", "#1a0f3a", 1));
    m.alpha = 0.45;
    m.backFaceCulling = false;
    // the silhouette glows violet, the face stays dark
    m.emissiveFresnelParameters = new FresnelParameters();
    m.emissiveFresnelParameters.leftColor = col.scale(1.6);
    m.emissiveFresnelParameters.rightColor = new Color3(0.06, 0.02, 0.14);
    m.emissiveFresnelParameters.power = 2.2;
    m.emissiveFresnelParameters.bias = 0;
    this.dome.material = m;
    stage.noGlow(this.dome);
    for (let i = 0; i < RINGS; i++) {
      const r = MeshBuilder.CreateTorus("gravityRing" + i, { diameter: 2, thickness: 0.05, tessellation: 40 }, scene);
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

  /** Drops the dome over `at` (floor point), `radius` metres wide. */
  start(at: Vec3, radius: number): void {
    this.at.set(at.x, 0, at.z);
    this.radius = radius;
    this.t = 0;
    this.crushed = false;
    this.root.position.copyFrom(this.at);
    this.root.setEnabled(true);
  }

  update(dt: number): void {
    if (this.t < 0) return;
    this.t += dt;
    const t = this.t, R = this.radius;
    if (t >= GRAVITY_TIME) {
      this.t = -1;
      this.root.setEnabled(false);
      return;
    }
    // dome: falls from above (accelerating), lands, then crushes flat and fades
    const fall = Math.min(1, t / DROP);
    const crush = t < DROP ? 0 : Math.min(1, (t - DROP) / (CRUSH - DROP));
    const heavy = 1 - (1 - crush) * (1 - crush);
    const fade = t < 0.45 ? 1 : 1 - (t - 0.45) / (GRAVITY_TIME - 0.45);
    this.dome.position.y = R * 0.9 * (1 - fall * fall);
    this.dome.scaling.set(R * (1 + 0.05 * heavy), R * (0.95 - 0.6 * heavy), R * (1 + 0.05 * heavy));
    this.domeMat.alpha = (0.38 + 0.2 * heavy) * fade;
    // rings fall inward from above the dome to the floor, staggered, landing with it
    for (let i = 0; i < RINGS; i++) {
      const k = Math.min(1, Math.max(0, (t - i * 0.035) / (DROP + 0.06)));
      const ring = this.rings[i]!;
      ring.setEnabled(k > 0 && k < 1);
      const e = k * k;
      ring.position.y = R * 1.7 * (1 - e) + 0.05;
      ring.scaling.setAll(R * (0.9 - 0.5 * e));
      this.ringMats[i]!.alpha = 0.75 * (1 - k * 0.5);
    }
    if (!this.crushed && t >= DROP) {
      this.crushed = true;
      // the crack: a hard ring racing out across the floor, dust, dark motes raining in
      this.v.set(this.at.x, 0.05, this.at.z);
      this.vfx.ring(this.v, { size: R * 1.1, life: 0.45, ground: true, gain: 2, core: hex(GRAVITY_COLOR), edge: hex(GRAVITY_DEEP) });
      this.vfx.ring(this.v, { size: R * 0.55, life: 0.3, ground: true, gain: 1.6, edge: hex(GRAVITY_COLOR) });
      this.vfx.dustBurst(this.v, 20, R * 0.8, 4);
      this.v.y = 2.2;
      this.vfx.embers(this.v, this.dark, 26, R * 0.6, -4);
      this.v.y = 0.3;
      this.vfx.embers(this.v, this.violet, 18, R * 0.7, 1.5);
      this.shake(0.4);
    }
  }
}

/** Gravity's colour in every look (a dark, cold violet reads as "weight" against the warm dusk). */
export const GRAVITY_COLOR = "#9b6bff";
const GRAVITY_DEEP = "#5a2ee0";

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
