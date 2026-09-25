import type { ProjectileKind, Team, Vec3 } from "../combat/types";

/**
 * Plain-data snapshot of the collision world for the sandbox's hitbox / frame-data view (decision 4b).
 * Filled by the World at the end of a step only while the view is switched on (World.setDebugShapes).
 * Allocation-light: the arrays and their objects are reused from step to step, so a consumer must copy
 * anything it wants to keep past the next step.
 */

/** An active hit shape in world space. Arc: ring sector at `center` facing `yaw` (rMin..rMax, a0..a1 degrees, y0..y1 above center.y). Sphere: ball of radius `r` at `center`. */
export interface DebugHit {
  kind: "arc" | "sphere";
  attacker: number;
  move: string;
  /** Frame of the move (land hits: frames since landing). */
  frame: number;
  /** It hit something this step. */
  connected: boolean;
  center: Vec3;
  yaw: number;
  r: number;
  rMin: number;
  rMax: number;
  a0: number;
  a1: number;
  y0: number;
  y1: number;
}

/** A vertical hurt capsule standing on `pos`. */
export interface DebugHurt {
  id: number;
  kind: string;
  team: Team;
  pos: Vec3;
  radius: number;
  height: number;
  /** Cannot be hit right now (hero knocked down / waking / reacting; dead or grabbed targets are left out). */
  invuln: boolean;
}

export interface DebugShot {
  id: number;
  kind: ProjectileKind;
  owner: number;
  team: Team;
  pos: Vec3;
  r: number;
}

/** A raised guard's protected front: +-halfAngle degrees around `yaw`, at `pos`. */
export interface DebugGuard {
  owner: number;
  pos: Vec3;
  yaw: number;
  halfAngle: number;
  /** Frames the guard has been up. */
  held: number;
  /** Hero only: a hit landing now would be a perfect guard, and for how many more frames. */
  perfect: boolean;
  perfectLeft: number;
}

/** The hero's current move against its frame data. */
export interface DebugHeroMove {
  move: string;
  frame: number;
  total: number;
  phase: "startup" | "active" | "recovery";
  startup: number | null;
  cancelFrom: number;
  /** A buffered attack would chain now. */
  cancellable: boolean;
}

export interface DebugShapes {
  frame: number;
  hits: DebugHit[];
  hurt: DebugHurt[];
  shots: DebugShot[];
  guards: DebugGuard[];
  hero: DebugHeroMove | null;
}

const v = (): Vec3 => ({ x: 0, y: 0, z: 0 });

/** Reusable output buffers for DebugShapes. */
export class DebugShapesBuffer {
  readonly data: DebugShapes = { frame: 0, hits: [], hurt: [], shots: [], guards: [], hero: null };
  private readonly hitPool: DebugHit[] = [];
  private readonly hurtPool: DebugHurt[] = [];
  private readonly shotPool: DebugShot[] = [];
  private readonly guardPool: DebugGuard[] = [];
  private readonly heroMove: DebugHeroMove = { move: "", frame: 0, total: 0, phase: "startup", startup: null, cancelFrom: 0, cancellable: false };

  begin(frame: number): void {
    const d = this.data;
    d.frame = frame;
    d.hits.length = d.hurt.length = d.shots.length = d.guards.length = 0;
    d.hero = null;
  }

  hit(): DebugHit {
    return take(this.hitPool, this.data.hits, () => ({ kind: "sphere", attacker: 0, move: "", frame: 0, connected: false, center: v(), yaw: 0, r: 0, rMin: 0, rMax: 0, a0: 0, a1: 0, y0: 0, y1: 0 }));
  }

  hurt(): DebugHurt {
    return take(this.hurtPool, this.data.hurt, () => ({ id: 0, kind: "", team: "enemy", pos: v(), radius: 0, height: 0, invuln: false }));
  }

  shot(): DebugShot {
    return take(this.shotPool, this.data.shots, () => ({ id: 0, kind: "bullet", owner: 0, team: "enemy", pos: v(), r: 0 }));
  }

  guard(): DebugGuard {
    return take(this.guardPool, this.data.guards, () => ({ owner: 0, pos: v(), yaw: 0, halfAngle: 0, held: 0, perfect: false, perfectLeft: 0 }));
  }

  hero(): DebugHeroMove {
    this.data.hero = this.heroMove;
    return this.heroMove;
  }
}

function take<T>(pool: T[], out: T[], make: () => T): T {
  const i = out.length;
  const o = pool[i] ?? (pool[i] = make());
  out.push(o);
  return o;
}

export function setVec(dst: Vec3, src: Vec3): void {
  dst.x = src.x;
  dst.y = src.y;
  dst.z = src.z;
}
