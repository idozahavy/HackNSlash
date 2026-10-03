import { Color3, Color4, Vector3 } from "@babylonjs/core";
import type { Vfx } from "./fx/vfx";
import type { HeroRig } from "./rig/heroRig";
import { hex, type Stage } from "./stage";

/**
 * Hero mobility feedback (round 8): the air-jump light burst, the Rush burst dash and its speed
 * lines, glide wing-tip vapour, and the smear of a magnetism slide (the combo sliding the hero into
 * range). Particles only (the shared spark field): no meshes of its own, no per-frame allocations.
 */
export class MobilityFx {
  private readonly white = new Color4(1, 1, 1, 0.9);
  private readonly line: Color4;
  private readonly soft: Color4;
  private readonly slash: Color4;
  private readonly p = new Vector3();
  private readonly v = new Vector3();
  private readonly h = new Vector3();
  private lineAcc = 0;
  private dustAcc = 0;
  private vapourAcc = 0;
  private smearAcc = 0;
  private ghostAcc = 0;
  private driftAcc = 0;

  constructor(stage: Stage, private readonly vfx: Vfx, private readonly hero: HeroRig) {
    const look = stage.look;
    const s = hex(look.slash[1]);
    this.slash = Color4.FromColor3(s, 1);
    // speed lines: mostly white with a touch of the slash colour, never opaque
    this.line = new Color4(0.85 + s.r * 0.15, 0.85 + s.g * 0.15, 0.85 + s.b * 0.15, 1);
    this.soft = new Color4(s.r * 0.6, s.g * 0.6, s.b * 0.6, 1);
  }

  /** Air jump: a disc of light kicked off under the feet (the hero "steps" on it) and falling sparkles. */
  airJump(feet: Vector3): void {
    const vfx = this.vfx;
    this.p.set(feet.x, feet.y - 0.05, feet.z);
    vfx.ring(this.p, { size: 0.8, life: 0.3, ground: true, gain: 2.4, core: Color3.White(), edge: new Color3(this.slash.r, this.slash.g, this.slash.b) });
    vfx.ring(this.p, { size: 0.45, life: 0.2, ground: true, gain: 1.8 });
    // light kicked straight down off the step: says "mid-air", not a mark on the floor
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      this.h.set(feet.x + Math.sin(a) * 0.3, feet.y - 0.05, feet.z + Math.cos(a) * 0.3);
      this.v.set(0, -9, 0);
      vfx.streak(this.h, this.v, 0.16, 0.03, 0.05, this.white);
    }
    vfx.flare(this.p, this.white, 0.9, 0.12);
    vfx.flare(this.p, this.soft, 1.4, 0.16);
    vfx.embers(this.p, this.slash, 12, 0.35, -2.5);
  }

  /** Air guard raised: the fall stops for a beat; a thin flat ring under the feet marks the hang. */
  airGuard(feet: Vector3): void {
    // at the waist, not the floor: it has to read as "he stopped in mid-air"
    this.p.set(feet.x, feet.y + 0.9, feet.z);
    this.vfx.ring(this.p, { size: 1.2, life: 0.4, ground: true, gain: 1.8, core: Color3.White(), edge: new Color3(0.6, 0.8, 1) });
    this.vfx.flare(this.p, this.soft, 0.9, 0.14);
  }

  /** Air guard hang / drift: thin streaks of air rushing up past the body. */
  airGuardDrift(dt: number, pos: Vector3): void {
    this.driftAcc += dt * 26;
    for (; this.driftAcc >= 1; this.driftAcc--) {
      const a = this.vfx.rand(0, Math.PI * 2), r = this.vfx.rand(0.35, 0.7);
      this.p.set(pos.x + Math.sin(a) * r, pos.y + this.vfx.rand(-0.2, 1.4), pos.z + Math.cos(a) * r);
      this.v.set(0, 7, 0);
      this.vfx.streak(this.p, this.v, 0.14, 0.025, 0.06, this.line);
    }
  }

  /** Rush starts: a kick of dust behind, a flat ring at the feet and a burst of speed lines. */
  rushStart(pos: Vector3, yaw: number): void {
    const vfx = this.vfx;
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    this.p.set(pos.x - fx * 0.4, pos.y, pos.z - fz * 0.4);
    vfx.dustBurst(this.p, 14, 0.5, 4.5);
    this.p.y = pos.y + 0.05;
    vfx.ring(this.p, { size: 1.2, life: 0.22, ground: true, gain: 1.6 });
    for (let i = 0; i < 12; i++) this.speedLine(pos, fx, fz, 16);
  }

  /**
   * Dodge roll starts: dust kicked back along the roll and a few speed lines. (Item #25: the "faint afterimage" it
   * also left, three slash-coloured flares stacked 0.5-1.4 m over the start, read as a magenta column in the plaza look.)
   */
  dodge(pos: Vector3, dx: number, dz: number): void {
    const vfx = this.vfx;
    this.p.set(pos.x - dx * 0.3, pos.y, pos.z - dz * 0.3);
    vfx.dustBurst(this.p, 10, 0.4, 3.5);
    for (let i = 0; i < 8; i++) this.speedLine(pos, dx, dz, 12);
  }

  /** While the roll dashes: a low dust streak off the ground and a few lines. */
  dodgeTrail(dt: number, pos: Vector3, vel: { x: number; z: number }): void {
    const sp = Math.hypot(vel.x, vel.z);
    if (sp < 1) return;
    const fx = vel.x / sp, fz = vel.z / sp;
    this.dustAcc += dt * 40;
    for (; this.dustAcc >= 1; this.dustAcc--) {
      this.p.set(pos.x - fx * 0.2, pos.y, pos.z - fz * 0.2);
      this.vfx.dustBurst(this.p, 1, 0.15, 1.2);
    }
    this.lineAcc += dt * 30;
    for (; this.lineAcc >= 1; this.lineAcc--) this.speedLine(pos, fx, fz, sp);
  }

  /** While rushing: speed lines streaming past the body, a puff of dust off the heels now and then. */
  rushTrail(dt: number, pos: Vector3, vel: { x: number; z: number }): void {
    const sp = Math.hypot(vel.x, vel.z);
    if (sp < 0.5) return;
    const fx = vel.x / sp, fz = vel.z / sp;
    this.lineAcc += dt * 70;
    for (; this.lineAcc >= 1; this.lineAcc--) this.speedLine(pos, fx, fz, sp, true);
    this.dustAcc += dt * 6;
    if (this.dustAcc >= 1) {
      this.dustAcc -= 1;
      this.p.set(pos.x - fx * 0.3, pos.y, pos.z - fz * 0.3);
      this.vfx.dustBurst(this.p, 2, 0.2, 1.5);
    }
  }

  /** Gliding: thin vapour streaks off both hands (the wing tips) and the coat's hem. */
  glideTrail(dt: number, pos: Vector3, vel: { x: number; y: number; z: number }): void {
    this.vapourAcc += dt * 30;
    for (; this.vapourAcc >= 1; this.vapourAcc--) {
      for (const side of ["R", "L"] as const) {
        this.hero.hand(side, this.h);
        this.v.set(-vel.x * 0.6, -vel.y * 0.6 + 0.2, -vel.z * 0.6);
        this.vfx.streak(this.h, this.v, 0.3, 0.035, 0.08, this.line);
      }
    }
    const sp = Math.hypot(vel.x, vel.z);
    if (sp > 0.5) {
      this.lineAcc += dt * 40;
      for (; this.lineAcc >= 1; this.lineAcc--) this.speedLine(pos, vel.x / sp, vel.z / sp, Math.max(sp, 8), true);
    }
  }

  /**
   * Magnetism slide: smear streaks across the body along the slide and a few faint afterimage
   * flashes left behind. `k` 0..1 scales it with the slide speed.
   */
  smear(dt: number, pos: Vector3, vel: { x: number; z: number }, k: number): void {
    const sp = Math.hypot(vel.x, vel.z);
    if (sp < 0.5 || k <= 0) return;
    const fx = vel.x / sp, fz = vel.z / sp;
    this.smearAcc += dt * 70 * k;
    for (; this.smearAcc >= 1; this.smearAcc--) this.speedLine(pos, fx, fz, sp * 0.8);
    this.ghostAcc += dt * 22 * k;
    for (; this.ghostAcc >= 1; this.ghostAcc--) {
      for (const y of [0.55, 1.05, 1.45]) {
        this.p.set(pos.x - fx * 0.25, pos.y + y, pos.z - fz * 0.25);
        this.vfx.flare(this.p, this.soft, 0.55, 0.12);
      }
    }
  }

  /**
   * One streak at a random spot round the body, flying back against the motion. `long`: the rush's
   * wind lines, longer and spread wider so they read as direction lines from behind too.
   */
  private speedLine(pos: Vector3, fx: number, fz: number, speed: number, long = false): void {
    const side = this.vfx.rand(-1, 1);
    const y = this.vfx.rand(long ? 0.1 : 0.15, long ? 2.1 : 1.75);
    const wide = long ? 0.7 + Math.abs(side) * 0.8 : 0.55 * Math.abs(side);
    // offset sideways (perpendicular to the motion) so the lines frame the body instead of crossing it; seen from the
    // side, every line goes on the far side of him (item #25: the near ones streaked across his body; the far ones
    // pass behind it), seen from behind / ahead either side, clear of his outline
    const cam = this.vfx.cam.fwd, across = -fz * cam.x + fx * cam.z; // the camera's view along the lines' sideways axis
    const sd = Math.abs(across) > 0.35 ? (across > 0 ? wide : -wide) : side < 0 ? -wide : wide;
    this.p.set(pos.x - fz * sd + fx * (long ? 0.6 : -0.2), pos.y + y, pos.z + fx * sd + fz * (long ? 0.6 : -0.2));
    this.v.set(-fx * speed * 0.9, 0, -fz * speed * 0.9);
    this.vfx.streak(this.p, this.v, long ? 0.2 : 0.14, long ? 0.03 : 0.045, long ? 0.16 : 0.07, this.line);
  }
}
