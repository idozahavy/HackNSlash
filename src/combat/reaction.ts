import type { HitResult } from "./hits";
import type { HurtView, Vec3 } from "./types";

/**
 * Victim reaction tuning. Custom kinematics instead of Havok dynamics (plan): launches, juggles and
 * slams must hit exact heights and timings every time, which a rigid-body solver does not promise.
 */
export const VICTIM = {
  gravity: 30,
  /** Horizontal braking while sliding on the ground (m/s^2). */
  groundFriction: 28,
  airDrag: 1.5,
  /** DMC-style hang: after an air hit, gravity is scaled down for a few frames. */
  hangFrames: 20,
  hangGravity: 0.3,
  /** Minimum lift from a flinch / stagger landing on an airborne victim. */
  airLift: 2.5,
  /** A slam drives the victim down at least this fast, then it bounces once. */
  slamDown: 12,
  slamBounce: 5,
  downFrames: 50,
  getUpFrames: 24,
  maxFall: 40,
  /** Fall speed that counts as a hard landing (bigger thud) even without a knockdown. */
  hardLand: 9,
  /** Fliers float back up to their hover height at this speed after a knockdown (m/s). */
  riseSpeed: 3,
  /** A standing body follows the floor down steps up to this high; a bigger drop is a fall (m). */
  stepDown: 0.6,
};

/**
 * The floor under (x, z) for a body whose feet are at `y` (sim/ground.ts Ground.floorAt). VictimBody.step
 * asks it after the step's horizontal move, so a fast slide (bowling), a hook drag or a pull on a slope lands
 * on the floor where the body now is, not where it was one step ago.
 */
export type FloorFn = (x: number, z: number, y: number) => number;

export interface LandInfo {
  hard: boolean;
  /** It bounced (slam) rather than settling. */
  bounce: boolean;
}

/**
 * A hit victim's body: velocity, airborne / knocked-down state, get-up, hitstop freeze. Moves `pos`
 * in place (the sim passes its own position vector) and writes the HurtView the renderer reads.
 * The floor height under the body comes in each step (y = 0 on the arena, the field's terrain and
 * ruin tops via sim/ground.ts); the bound is a circle around the origin.
 *
 * Fliers (wisp) set `hover`: that height is their "ground". A hovering victim counts as airborne for hit
 * reactions (air hits juggle it, launchers pop it higher); a juggled one falls to the real floor, lies
 * down, then floats back up. A light air hit that does not juggle it only bobs it: it catches itself
 * at its hover height instead of falling.
 */
export class VictimBody {
  readonly vel: Vec3 = { x: 0, y: 0, z: 0 };
  /** Hitstop frames left: the body stands still. */
  freeze = 0;
  /** Resting height for fliers (feet, m); 0 = stands on the floor. */
  hover = 0;
  /** Frames lying down after a knockdown. */
  downFrames = VICTIM.downFrames;
  private hang = 0;
  /** Went airborne from a launch / juggle / knockback / slam: lands knocked down. */
  private juggled = false;
  private slamPending = false;
  private downLeft = 0;
  private getUpLeft = 0;
  /** Scythe hook (round 9): frames left of a kinematic drag toward (dragX, dragZ); 0 = not dragged. */
  private dragLeft = 0;
  private dragX = 0;
  private dragZ = 0;

  constructor(readonly pos: Vec3, readonly hurt: HurtView, readonly radius: number) {}

  get airborne(): boolean {
    return this.hurt.airborne;
  }

  applyHit(r: HitResult, frame: number): void {
    const h = this.hurt;
    h.lastHitFrame = frame;
    h.dir = { ...r.dir };
    h.stun = r.stun;
    const { x: hx, y: up, z: hz } = r.push;
    const air = h.airborne || (this.hover > 0 && !h.down);
    this.getUpLeft = 0;
    this.dragLeft = 0; // a new hit takes over from a hook drag (the hook itself calls dragTo after this)
    if (r.reaction !== "slam") this.slamPending = false;
    this.vel.x = hx;
    this.vel.z = hz;

    if (h.down && r.reaction !== "launch" && r.reaction !== "knockback" && r.reaction !== "slam") {
      // lying on the ground: stays down, nudged
      this.vel.x *= 0.5;
      this.vel.z *= 0.5;
      this.downLeft = Math.max(this.downLeft, 20);
      this.sync();
      return;
    }
    switch (r.reaction) {
      case "launch":
        this.takeOff(up);
        this.hang = 0;
        h.reaction = "launch";
        break;
      case "slam":
        // no air hang left over from earlier juggle / flinch hits (a Magnet clump's ticks): the bounce falls at full gravity
        this.hang = 0;
        if (air) {
          this.vel.y = Math.min(up, -VICTIM.slamDown);
          this.slamPending = true;
          this.juggled = true;
          h.airborne = true;
        } else {
          this.takeOff(VICTIM.slamBounce * 0.6); // crushed into the floor, pops up, lands down
        }
        h.reaction = "slam";
        break;
      case "knockback":
        if (up > 0) this.takeOff(up);
        else if (air) this.vel.y = up;
        this.hang = 0;
        if (air) {
          this.juggled = true;
          h.airborne = true;
        }
        h.reaction = "knockback";
        break;
      case "juggle":
        if (air) {
          this.vel.y = up;
          this.hang = VICTIM.hangFrames;
          this.juggled = true;
          h.airborne = true;
          h.reaction = "juggle";
        } else {
          h.reaction = "flinch"; // air hits on a standing victim only flinch: launch it first
        }
        break;
      default: // flinch, stagger, grab (gauntlets, phase 4)
        if (air) {
          this.vel.y = Math.max(this.vel.y, up, VICTIM.airLift);
          this.hang = VICTIM.hangFrames;
          h.airborne = true;
        } else if (up > 0) {
          this.vel.y = up; // small hop, lands on its feet
          h.airborne = true;
        }
        h.reaction = r.reaction === "grab" ? "flinch" : r.reaction;
    }
    h.down = false;
    this.sync();
  }

  /**
   * Scythe hook (round 9): dragged along the floor to (x, z) over `frames` steps, fast at first and settling
   * in (each step closes 2 / (frames left + 1) of the remaining gap, so it arrives on the last one). Horizontal
   * velocity is held at zero meanwhile; gravity and the rest of the reaction run as usual. Separation pushes
   * between steps are kept (each step moves from wherever the body is), so a dragged pile never overlaps.
   */
  dragTo(x: number, z: number, frames: number): void {
    this.dragX = x;
    this.dragZ = z;
    this.dragLeft = Math.max(1, Math.floor(frames));
    this.vel.x = this.vel.z = 0;
  }

  /** Frames of hook drag left (0 = not being dragged). */
  get dragging(): number {
    return this.dragLeft;
  }

  /**
   * Advances one step. `floor`: the ground under the body, as a fixed height (0 on the flat arena) or a
   * lookup (the field's terrain and ruin tops, World passes Ground.floorAt) asked once, after this step's
   * horizontal move. Returns landing info when it touched the floor this step.
   */
  step(dt: number, arenaRadius: number, floor: number | FloorFn = 0): LandInfo | null {
    const h = this.hurt;
    if (this.freeze > 0) {
      this.freeze--;
      return null;
    }
    if (this.dragLeft > 0) {
      const k = 2 / (this.dragLeft + 1);
      this.pos.x += (this.dragX - this.pos.x) * k;
      this.pos.z += (this.dragZ - this.pos.z) * k;
      this.vel.x = this.vel.z = 0;
      this.dragLeft--;
    }
    let land: LandInfo | null = null;
    if (h.airborne) {
      const g = VICTIM.gravity * (this.hang > 0 ? VICTIM.hangGravity : 1);
      if (this.hang > 0) this.hang--;
      this.vel.y = Math.max(this.vel.y - g * dt, -VICTIM.maxFall);
      this.brake(VICTIM.airDrag * dt);
      const prevY = this.pos.y;
      this.pos.x += this.vel.x * dt;
      this.pos.y += this.vel.y * dt;
      this.pos.z += this.vel.z * dt;
      // looked up from the height it fell from: a fast fall onto a ruin top still finds the top, not the terrain inside it
      const floorY = typeof floor === "number" ? floor : floor(this.pos.x, this.pos.z, prevY);
      if (this.hover > 0 && !this.juggled && !this.slamPending && this.vel.y <= 0 && this.pos.y <= floorY + this.hover) {
        // a flier that was only bobbed catches itself (at its hover height, or where it is if still rising)
        this.pos.y = Math.max(floorY, Math.min(prevY, floorY + this.hover));
        this.vel.y = 0;
        this.hang = 0;
        h.airborne = false;
      } else if (this.pos.y <= floorY) {
        this.pos.y = floorY;
        const fall = -this.vel.y;
        if (this.slamPending) {
          this.slamPending = false;
          this.vel.y = VICTIM.slamBounce;
          land = { hard: true, bounce: true };
        } else {
          h.airborne = false;
          this.vel.y = 0;
          land = { hard: this.juggled || fall > VICTIM.hardLand, bounce: false };
          if (this.juggled) {
            h.down = true;
            this.downLeft = this.downFrames;
          }
          this.juggled = false;
          this.hang = 0;
        }
      }
    } else {
      this.brake(VICTIM.groundFriction * dt);
      this.pos.x += this.vel.x * dt;
      this.pos.z += this.vel.z * dt;
      const floorY = typeof floor === "number" ? floor : floor(this.pos.x, this.pos.z, this.pos.y);
      if (h.down) {
        if (--this.downLeft <= 0) {
          h.down = false;
          this.getUpLeft = VICTIM.getUpFrames;
        }
      } else if (this.getUpLeft > 0) {
        this.getUpLeft--;
      }
      if (this.hover > 0 && !h.down) {
        // a flier drifts to its hover height over the local floor: back up after a knockdown, and up or
        // down with the terrain as it moves over hills
        const d = floorY + this.hover - this.pos.y;
        const max = VICTIM.riseSpeed * dt;
        this.pos.y += Math.max(-max, Math.min(max, d));
      } else if (this.pos.y - floorY > VICTIM.stepDown) {
        h.airborne = true; // walked or slid off a ledge (a wall top, the riverbank): falls, lands on its feet
      } else {
        this.pos.y = floorY; // walking / sliding / lying on sloped ground follows it (Opus pass: it used to keep its old height)
      }
    }
    if (h.stun > 0) h.stun--;
    if (!h.airborne && !h.down && this.getUpLeft === 0 && h.stun === 0) h.reaction = null;
    this.keepInside(arenaRadius);
    this.sync();
    return land;
  }

  /** Back to standing still (respawn, debug reset). */
  reset(): void {
    this.vel.x = this.vel.y = this.vel.z = 0;
    this.freeze = this.hang = this.downLeft = this.getUpLeft = this.dragLeft = 0;
    this.juggled = this.slamPending = false;
    const h = this.hurt;
    h.reaction = null;
    h.stun = 0;
    h.airborne = false;
    h.down = false;
    this.sync();
  }

  /** Death of a flier: stops hovering and falls to the floor (lands on its feet, no knockdown). */
  drop(): void {
    this.hover = 0;
    if (this.pos.y > 0 && !this.hurt.airborne) {
      this.hurt.airborne = true;
      this.vel.y = Math.min(this.vel.y, 0);
    }
  }

  private takeOff(up: number): void {
    this.vel.y = up;
    this.hurt.airborne = true;
    this.juggled = true;
  }

  private brake(amount: number): void {
    const s = Math.hypot(this.vel.x, this.vel.z);
    if (s <= amount) {
      this.vel.x = this.vel.z = 0;
      return;
    }
    const k = (s - amount) / s;
    this.vel.x *= k;
    this.vel.z *= k;
  }

  /** Clamp inside the round arena, killing outward velocity (wall stop). */
  keepInside(arenaRadius: number): void {
    const max = arenaRadius - this.radius;
    const d = Math.hypot(this.pos.x, this.pos.z);
    if (d <= max) return;
    const nx = this.pos.x / d;
    const nz = this.pos.z / d;
    this.pos.x = nx * max;
    this.pos.z = nz * max;
    const vn = this.vel.x * nx + this.vel.z * nz;
    if (vn > 0) {
      this.vel.x -= vn * nx;
      this.vel.z -= vn * nz;
    }
  }

  private sync(): void {
    this.hurt.getUp = this.getUpLeft;
  }
}
