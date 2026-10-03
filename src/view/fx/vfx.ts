import { Color3, Color4, Mesh, Quaternion, Vector3, type ShaderMaterial } from "@babylonjs/core";
import type { Vec3 } from "../../combat/types";
import type { Settings } from "../../core/settings";
import { Rng } from "../../core/rng";
import type { Look } from "../looks";
import { layOnGround } from "../groundFx";
import { hex, type Stage } from "../stage";
import { ParticleField, type CamAxes } from "./particles";
import { arcMaterial, arcMesh } from "./shaders";

interface Ring {
  mesh: Mesh;
  mat: ShaderMaterial;
  t: number;
  life: number;
  size: number;
  gain: number;
}

export interface RingOpts {
  size: number;
  life: number;
  core?: Color3;
  edge?: Color3;
  /**
   * Lies flat instead of facing the camera. Within 0.6 m of the floor under it (or below it) it is laid
   * on that floor, tilted to a slope (the field's terrain, a ruin top); higher up it stays level where
   * it is (an air-jump ring under the feet).
   */
  ground?: boolean;
  /** With `ground`: always on the floor under the point, however high the point is (a strike's floor mark). */
  floor?: boolean;
  gain?: number;
}

const RINGS = 10;
/** A ring mesh is built in the xy plane: this lays it flat (normal up). */
const FLAT = Quaternion.RotationAxis(new Vector3(1, 0, 0), Math.PI / 2);

/**
 * Hit feedback and small effects, all pooled and built once per look: additive sparks, soft dust,
 * expanding rings. Randomness comes from a fixed-seed Rng so captures are reproducible.
 */
export class Vfx {
  readonly sparks: ParticleField;
  readonly dust: ParticleField;
  private readonly rings: Ring[] = [];
  private ringNext = 0;
  private readonly rng = new Rng(0x51a5);
  readonly cam: CamAxes = { right: new Vector3(1, 0, 0), up: new Vector3(0, 1, 0), fwd: new Vector3(0, 0, 1) };
  private readonly look: Look;
  private readonly spark: [Color4, Color4, Color4];
  private readonly sparkDead: Color4;
  private readonly dustC0: Color4;
  private readonly dustC1: Color4;
  // scratch
  private readonly p = new Vector3();
  private readonly v = new Vector3();
  private readonly c0 = new Color4();
  private readonly c1 = new Color4();

  constructor(private readonly stage: Stage, private readonly settings: Settings) {
    this.look = stage.look;
    this.sparks = new ParticleField(stage, "fxSparks", 900, true);
    this.dust = new ParticleField(stage, "fxDust", 360, false); // round 9: room for rocket smoke too
    const [s0, s1, s2] = this.look.spark;
    this.spark = [c4(s0, 1), c4(s1, 1), c4(s2, 1)];
    this.sparkDead = c4(s2, 0);
    // dust takes the floor's dusk tint so it reads on every look
    this.dustC0 = Color4.FromColor3(hex(this.look.hemi.sky).scale(0.55).add(new Color3(0.18, 0.15, 0.17)), 0.5);
    this.dustC1 = Color4.FromColor3(hex(this.look.fog).scale(0.8), 0);
    for (let i = 0; i < RINGS; i++) {
      const mesh = arcMesh(stage.scene, "fxRing", 0.84, 1, -180, 180, 48, "xy");
      mesh.parent = stage.root;
      mesh.alwaysSelectAsActiveMesh = true;
      const mat = arcMaterial(stage.scene, "fxRingM" + i, hex("#ffffff"), hex(this.look.slash[1]));
      mesh.material = mat;
      stage.noGlow(mesh);
      mesh.setEnabled(false);
      this.rings.push({ mesh, mat, t: 0, life: 1, size: 1, gain: 2 });
    }
  }

  get sparkScale(): number {
    return this.settings.sparks;
  }

  /**
   * Hit sparks: a burst out of the struck surface (sideways, up and back toward the attacker, never
   * into the victim where its body would hide them), a white flare and an impact ring. Everything
   * spawns pulled toward the camera so the victim's own mesh cannot cover the flash.
   */
  hit(at: Vec3, dir: Vec3, heavy: boolean, rings = true, amount = 1): void {
    const r = this.rng, k = this.settings.sparks;
    const n = Math.round((heavy ? 30 : 22) * k * amount);
    const [white, warm, tint] = this.spark;
    const F = this.cam.fwd;
    const cx = at.x - F.x * 0.45, cy = at.y - F.y * 0.45, cz = at.z - F.z * 0.45;
    for (let i = 0; i < n; i++) {
      // random direction on the sphere, pushed back along -dir and up: a fan out of the surface
      const u = r.range(-1, 1), w = r.range(0, Math.PI * 2), sp = Math.sqrt(1 - u * u);
      const spd = heavy ? r.range(7, 19) : r.range(5, 12);
      this.v.set(sp * Math.cos(w) - dir.x * 0.55, u * 0.8 + 0.45, sp * Math.sin(w) - dir.z * 0.55).normalize().scaleInPlace(spd);
      this.p.set(cx + r.range(-0.08, 0.08), cy + r.range(-0.08, 0.08), cz + r.range(-0.08, 0.08));
      const c = r.next();
      this.c0.copyFrom(c < 0.35 ? white : c < 0.75 ? warm : tint);
      this.sparks.spawn(this.p, this.v, r.range(0.12, heavy ? 0.42 : 0.3), r.range(0.05, heavy ? 0.09 : 0.08), 0.045, 16, 3, -0.4, this.c0, this.sparkDead);
    }
    this.p.set(cx, cy, cz);
    // `amount` < 1 (a pellet or a spell tick among several landing at once): fewer sparks, smaller flashes,
    // so a burst of simultaneous hits does not stack into one white blob over the victims
    const fl = Math.sqrt(amount);
    // heavy flashes kept small enough that the victim stays visible through them (round 11 review)
    // (round 11 review: at most about the victim's head size, so the body always reads through the flash)
    this.flare(this.p, warm, (heavy ? 0.6 : 0.5) * fl, heavy ? 0.08 : 0.06);
    this.flare(this.p, white, (heavy ? 0.24 : 0.2) * fl, heavy ? 0.07 : 0.06);
    if (!rings) return;
    // small, quick rings: camera-facing rings grow into bubbles that hide the victim on multi-hits
    this.ring(this.p, { size: heavy ? 0.5 : 0.42, life: heavy ? 0.14 : 0.1, gain: heavy ? 1.2 : 1.1 });
    if (heavy) this.ring(this.p, { size: 0.75, life: 0.2, gain: 0.5, edge: hex(this.look.spark[2]) });
  }

  /**
   * A soft additive flash for this frame only, `dt` = this frame's effect time: its owner draws it again each frame
   * where the thing it sits on now is (the hero's muzzle flashes ride the gun as it kicks and as he runs).
   */
  flareFrame(at: Vector3, color: Color4, size: number, dt: number): void {
    this.v.setAll(0);
    this.sparks.spawn(at, this.v, Math.max(dt, 1 / 240) * 1.5, size, 0, 0, 0, 0, color, color);
  }

  /** A soft additive flash (no motion). */
  flare(at: Vector3, color: Color4, size: number, life: number): void {
    this.v.setAll(0);
    this.c1.copyFrom(color);
    this.c1.a = 0;
    this.sparks.spawn(at, this.v, life, size, 0, 0, 0, 0.4, color, this.c1);
  }

  ring(at: Vector3, o: RingOpts): void {
    const ring = this.rings[this.ringNext++ % RINGS]!;
    ring.t = 0;
    ring.life = o.life;
    ring.size = o.size;
    ring.gain = o.gain ?? 2;
    ring.mat.setColor3("core", o.core ?? Color3.White());
    ring.mat.setColor3("edge", o.edge ?? hex(this.look.slash[1]));
    const m = ring.mesh;
    m.billboardMode = o.ground ? Mesh.BILLBOARDMODE_NONE : Mesh.BILLBOARDMODE_ALL;
    const ground = this.stage.ground;
    if (o.ground && (o.floor || at.y - ground.floorAt(at.x, at.z, at.y + 0.3) < 0.6)) {
      layOnGround(m, ground, at.x, at.y, at.z, 0.05, FLAT);
    } else {
      m.rotationQuaternion = null;
      m.position.copyFrom(at);
      m.rotation.set(o.ground ? Math.PI / 2 : 0, 0, 0);
    }
    m.scaling.setAll(0.2);
    m.setEnabled(true);
  }

  /** Ground dust: a low ring of soft puffs rolling outward. */
  dustBurst(at: Vec3, count: number, radius: number, speed: number): void {
    const r = this.rng;
    for (let i = 0; i < count; i++) {
      const a = r.range(0, Math.PI * 2), rr = r.range(0.2, 1) * radius;
      const px = at.x + Math.sin(a) * rr, pz = at.z + Math.cos(a) * rr;
      this.p.set(px, Math.max(this.stage.ground.floorAt(px, pz, at.y + 0.3) + 0.08, at.y + 0.08), pz);
      const s = speed * r.range(0.5, 1);
      this.v.set(Math.sin(a) * s, r.range(0.4, 1.4), Math.cos(a) * s);
      this.dust.spawn(this.p, this.v, r.range(0.35, 0.8), r.range(0.35, 0.8), 0, -0.6, 4, 1.4, this.dustC0, this.dustC1);
    }
  }

  /**
   * One soft alpha-blended puff in the dust field (rocket smoke): drifts with `vel`, slows, swells by
   * `grow` per second and fades from `c0` to `c1` over `life`.
   */
  puff(at: Vector3, vel: Vector3, life: number, size: number, grow: number, c0: Color4, c1: Color4): void {
    this.dust.spawn(at, vel, life, size, 0, -0.5, 2.2, grow, c0, c1);
  }

  /** Rising embers (charge glow, shockwave wake); a negative `rise` rains them down, `size` scales the motes. */
  embers(at: Vector3, color: Color4, count: number, spread: number, rise: number, size = 1): void {
    const r = this.rng;
    this.c1.copyFrom(color);
    this.c1.a = 0;
    for (let i = 0; i < count; i++) {
      this.p.set(at.x + r.range(-spread, spread), at.y + r.range(-spread, spread) * 0.5, at.z + r.range(-spread, spread));
      this.v.set(r.range(-0.6, 0.6), r.range(0.5, 1) * rise, r.range(-0.6, 0.6));
      this.sparks.spawn(this.p, this.v, r.range(0.25, 0.5) * (size > 1 ? 1.6 : 1), r.range(0.05, 0.1) * size, 0.05, -1, 1.5, -0.5, color, this.c1);
    }
  }

  /** The floor under (x, z) below height `y` (the arena's y = 0, the field's terrain or a ruin top). */
  floorY(x: number, z: number, y: number): number {
    return this.stage.ground.floorAt(x, z, y + 0.3);
  }

  /** Seeded random in [a, b) for effect placement (captures stay deterministic). */
  rand(a: number, b: number): number {
    return this.rng.range(a, b);
  }

  /** One motion streak (speed lines, wing-tip vapour, slide smears): a stretched mote fading as it flies. */
  streak(at: Vector3, vel: Vector3, life: number, size: number, stretch: number, color: Color4): void {
    this.c1.copyFrom(color);
    this.c1.a = 0;
    this.sparks.spawn(at, vel, life, size, stretch, 0, 0, -0.3, color, this.c1);
  }

  /**
   * A flat radial burst on the horizontal plane: `count` streaks flying out from `at` (explosion
   * finishers), plus `orbs` soft balls of light rolling outward more slowly.
   */
  radial(at: Vector3, count: number, speed: number, color: Color4, orbs = 0): void {
    const r = this.rng;
    this.c1.copyFrom(color);
    this.c1.a = 0;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + r.range(-0.1, 0.1), s = speed * r.range(0.7, 1.15);
      this.v.set(Math.sin(a) * s, r.range(-0.5, 1.5), Math.cos(a) * s);
      this.sparks.spawn(at, this.v, r.range(0.2, 0.34), r.range(0.05, 0.09), 0.05, 2, 2, -0.4, color, this.c1);
    }
    for (let i = 0; i < orbs; i++) {
      const a = (i / orbs) * Math.PI * 2 + 0.3, s = speed * 0.55;
      this.v.set(Math.sin(a) * s, 0.4, Math.cos(a) * s);
      this.sparks.spawn(at, this.v, 0.42, 0.34, 0, 0, 2.5, -0.6, color, this.c1);
    }
  }

  /** Advances every effect; call after the camera moved (billboards face its final pose). */
  update(dt: number): void {
    this.readCamera();
    this.sparks.update(dt, this.cam);
    this.dust.update(dt, this.cam);
    for (const ring of this.rings) {
      if (!ring.mesh.isEnabled()) continue;
      ring.t += dt;
      const k = ring.t / ring.life;
      if (k >= 1) { ring.mesh.setEnabled(false); continue; }
      const s = 0.2 + (1 - (1 - k) ** 3) * ring.size;
      ring.mesh.scaling.setAll(s);
      ring.mat.setFloat("fade", (1 - k) * (1 - k));
      ring.mat.setFloat("gain", ring.gain);
    }
  }

  private readCamera(): void {
    // view matrix rows hold the camera axes (Babylon row-major, left-handed look-at)
    const e = this.stage.camera.getViewMatrix(true).m;
    this.cam.right.set(e[0]!, e[4]!, e[8]!);
    this.cam.up.set(e[1]!, e[5]!, e[9]!);
    this.cam.fwd.set(e[2]!, e[6]!, e[10]!);
  }

  clear(): void {
    this.sparks.clear();
    this.dust.clear();
    for (const ring of this.rings) ring.mesh.setEnabled(false);
  }
}

export function c4(h: string, a: number): Color4 {
  const c = hex(h);
  return new Color4(c.r, c.g, c.b, a);
}
