import { sphereHits, type HurtCapsule } from "./geometry";
import { HitTracker } from "./hits";
import type { ProjectileDef, Vec3 } from "./types";
import { forwardOf, localToWorld } from "./vec";

export const PROJ = {
  /** Seeking projectiles snap onto the target when this close. */
  arrive: 0.35,
  /** Returning projectiles are caught this close to the owner's chest. */
  catch: 0.6,
  /** Return flight is faster than the throw so the owner is never waiting long. */
  returnSpeedMul: 1.35,
  /** Returning projectiles give up and snap home after this many frames. */
  maxReturn: 240,
  /** A seeking projectile thrown with no target turns back after this distance. */
  noTargetRange: 8,
  /** Spawn offset in the owner's local space (x right, y up, z forward). */
  spawnAir: { x: 0, y: 1.1, z: 0.8 },
  spawnGround: { x: 0, y: 0, z: 1.2 },
};

/**
 * Orbiting projectiles (round 9 scythe throw): frames to grow the ring out / back in, and its start size (share of
 * the radius). Round 11 (orbit on the lock target): the ring's centre glides at `glide` m/s from the thrower to the
 * target and back; it heads home `back` frames before the end (or as soon as the target is gone), is caught within
 * `catch` m of the thrower's chest, and gives up after PROJ.maxReturn more frames. Round a target the ring tightens
 * to `targetRing` m (the blade then passes through the target itself every turn, and whoever stands next to it).
 */
export const ORBIT = { grow: 10, minRadius: 0.3, glide: 22, back: 30, catch: 0.6, targetRing: 1.2 } as const;

export type ProjectilePhase = "fly" | "hover" | "return";

/** What a projectile needs from the world each step. */
export interface ProjectileWorld {
  /** Owner's chest (returning projectiles fly back to it). */
  ownerCenter(owner: number): Vec3 | null;
  /** A target's chest, or null once it is gone. */
  targetCenter(id: number): Vec3 | null;
  arenaRadius: number;
  /** Floor height under (x, z) for something at `y` (ground waves ride it). Default: flat y = 0. */
  floorAt?(x: number, z: number, y: number): number;
  /** The point is inside the ground or a wall (a flying shot ends there). Default: below y = 0. */
  blocked?(x: number, y: number, z: number): boolean;
}

/**
 * One projectile: straight shots, ground waves, and seekers that fly to a target, hover multi-hitting
 * and come back (the boomerang blade). General enough for bullets, orbs and spells later: the def
 * decides seek / ground / pierce, the world only supplies positions.
 */
export class Projectile {
  readonly pos: Vec3;
  readonly prevPos: Vec3;
  readonly vel: Vec3 = { x: 0, y: 0, z: 0 };
  yaw: number;
  age = 0;
  phase: ProjectilePhase = "fly";
  done = false;
  readonly tracker = new HitTracker();
  private phaseAge = 0;
  private travelled = 0;

  /** Reflected shots home on this target (its old shooter) at `homeSpeed`; null = normal flight. */
  homing: number | null = null;
  private homeSpeed = 0;
  private homeLife = 0;
  /** Orbiting projectiles (the thrown scythe): angle around the centre, radians (0 = +z). */
  private orbitAng = 0;
  /** Round 11: the orbit's current centre when it circles a target (null = the owner's chest, exactly). */
  private orbitC: Vec3 | null = null;
  /** Round 11: the orbited target died or left: the ring goes home and stays with the owner. */
  private orbitLost = false;
  /** Round 11: the ring's full radius right now (eases between the def's radius and ORBIT.targetRing). */
  private orbitR = -1;

  constructor(
    readonly id: number,
    readonly def: ProjectileDef,
    /** Who fired it (changes to the hero when he reflects an enemy shot). */
    public owner: number,
    /** Move that spawned it (readout / style credit). */
    readonly move: string,
    /** Move use it belongs to (style variety). */
    readonly use: number,
    ownerPos: Vec3,
    ownerYaw: number,
    readonly target: number | null,
    /** Aimed shots (enemy orbs / bullets): spawn point and unit 3D direction instead of the facing. */
    aim?: { from: Vec3; dir: Vec3 },
  ) {
    this.pos = aim ? { ...aim.from } : localToWorld(ownerPos, ownerYaw, def.ground ? PROJ.spawnGround : PROJ.spawnAir);
    this.prevPos = { ...this.pos };
    this.yaw = ownerYaw;
    if (aim) {
      const l = Math.hypot(aim.dir.x, aim.dir.y, aim.dir.z) || 1;
      this.vel.x = (aim.dir.x / l) * def.speed;
      this.vel.y = (aim.dir.y / l) * def.speed;
      this.vel.z = (aim.dir.z / l) * def.speed;
      if (Math.hypot(this.vel.x, this.vel.z) > 0.01) this.yaw = Math.atan2(this.vel.x, this.vel.z);
      return;
    }
    const f = forwardOf(ownerYaw);
    this.vel.x = f.x * def.speed;
    this.vel.z = f.z * def.speed;
    this.orbitAng = ownerYaw; // an orbit starts straight ahead of the thrower
  }

  step(dt: number, w: ProjectileWorld): void {
    this.prevPos.x = this.pos.x;
    this.prevPos.y = this.pos.y;
    this.prevPos.z = this.pos.z;
    this.age++;
    this.phaseAge++;
    const d = this.def;
    if (d.orbit && this.homing === null) return this.stepOrbit(dt, w);
    if (this.homing !== null) {
      // reflected: steer at the old shooter (straight on if it is gone), for its own lifetime
      const c = w.targetCenter(this.homing);
      if (c && this.seekTo(c, this.homeSpeed, dt, 0)) return;
      if (this.phaseAge >= this.homeLife) {
        this.done = true;
        return;
      }
    } else if (this.phase === "fly") {
      if (d.seek && this.target !== null) {
        const c = w.targetCenter(this.target);
        if (!c) return this.turnBack();
        if (this.seekTo(c, d.speed, dt, PROJ.arrive)) {
          this.enter("hover");
          return;
        }
      }
      if (this.phaseAge >= d.life) return this.turnBack();
      if (d.seek && this.target === null && this.travelled >= PROJ.noTargetRange) return this.turnBack();
    } else if (this.phase === "hover") {
      const c = this.target !== null ? w.targetCenter(this.target) : null;
      if (c) this.moveTo(c);
      this.vel.x = this.vel.y = this.vel.z = 0;
      if (!c || this.phaseAge >= (d.seek?.hover ?? 0)) this.turnBack();
      return;
    } else {
      const home = w.ownerCenter(this.owner);
      if (!home || this.phaseAge > PROJ.maxReturn || this.seekTo(home, d.speed * PROJ.returnSpeedMul, dt, PROJ.catch)) {
        this.done = true;
        return;
      }
    }
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    this.pos.y = d.ground ? (w.floorAt ? w.floorAt(this.pos.x, this.pos.z, this.pos.y) : 0) : this.pos.y + this.vel.y * dt;
    this.travelled += Math.hypot(this.vel.x, this.vel.y, this.vel.z) * dt;
    if (Math.hypot(this.vel.x, this.vel.z) > 0.01) this.yaw = Math.atan2(this.vel.x, this.vel.z);
    if (this.phase === "fly" && !d.seek && (Math.hypot(this.pos.x, this.pos.z) > w.arenaRadius || (w.blocked ? w.blocked(this.pos.x, this.pos.y, this.pos.z) : this.pos.y < 0))) this.done = true;
  }

  /** Metres flown so far (round 11 shotgun: pellet damage by distance). */
  get distance(): number {
    return this.travelled;
  }

  /** Hit sphere center (world). */
  hitCenter(): Vec3 {
    const s = this.def.hit.shape;
    return s.kind === "sphere" ? localToWorld(this.pos, this.yaw, s.at) : { ...this.pos };
  }

  /** Can it hit this capsule now (overlap + multi-hit bookkeeping)? Records the hit when true. */
  tryHit(targetId: number, c: HurtCapsule): boolean {
    if (this.done) return false;
    if (!this.tracker.canHit(this.def.hit, 0, targetId, this.age)) return false;
    if (!sphereHits(this.hitCenter(), this.def.radius, c)) return false;
    this.tracker.record(0, targetId, this.age);
    if (!this.def.pierce) this.done = true;
    return true;
  }

  /** Sent back (reflect): now owned by `owner`, homing on `target` at `speed` for up to `life` frames; hit bookkeeping starts over. */
  reflect(owner: number, target: number, speed: number, life: number): void {
    this.owner = owner;
    this.homing = target;
    this.homeSpeed = speed;
    this.homeLife = life;
    this.phase = "fly";
    this.phaseAge = 0;
    this.tracker.reset();
  }

  /** Does the shot overlap the capsule right now (no bookkeeping)? */
  overlaps(c: HurtCapsule): boolean {
    return !this.done && sphereHits(this.hitCenter(), this.def.radius, c);
  }

  /** First overlap with a capsule that is not hurt (a dodged shot): recorded so it never hits it later, keeps flying. */
  graze(targetId: number, c: HurtCapsule): boolean {
    if (this.done || !this.tracker.canHit(this.def.hit, 0, targetId, this.age)) return false;
    if (!sphereHits(this.hitCenter(), this.def.radius, c)) return false;
    this.tracker.record(0, targetId, this.age);
    return true;
  }

  /**
   * Orbit (the thrown scythe): circles a centre, its ring growing out over ORBIT.grow frames and shrinking back
   * over the last ORBIT.grow, then it is caught (done). The owner gone = done at once. With no target the centre
   * is the owner's chest (round 9). With a target (round 11: the lock target when thrown) the centre glides to
   * the target's chest and follows it, and heads back to the owner ORBIT.back frames before the end, or at once
   * if the target dies / leaves; it is caught when the ring is done and the centre is back on the owner.
   */
  private stepOrbit(dt: number, w: ProjectileWorld): void {
    const o = this.def.orbit!;
    const home = w.ownerCenter(this.owner);
    if (!home) {
      this.done = true;
      return;
    }
    let c: Vec3 = home;
    let ring = o.radius;
    if (this.target !== null) {
      const tc = this.orbitLost || this.age >= o.frames - ORBIT.back ? null : w.targetCenter(this.target);
      if (!tc && this.age < o.frames - ORBIT.back) this.orbitLost = true;
      const want = tc ?? home;
      if (tc) ring = Math.min(o.radius, ORBIT.targetRing);
      const oc = (this.orbitC ??= { ...home });
      const dx = want.x - oc.x, dy = want.y - oc.y, dz = want.z - oc.z;
      const d = Math.hypot(dx, dy, dz);
      const stepLen = ORBIT.glide * dt;
      if (d <= stepLen) {
        oc.x = want.x;
        oc.y = want.y;
        oc.z = want.z;
      } else {
        oc.x += (dx / d) * stepLen;
        oc.y += (dy / d) * stepLen;
        oc.z += (dz / d) * stepLen;
      }
      c = oc;
    }
    const homeGap = c === home ? 0 : Math.hypot(c.x - home.x, c.y - home.y, c.z - home.z);
    if ((this.age >= o.frames && homeGap <= ORBIT.catch) || this.age >= o.frames + PROJ.maxReturn) {
      this.done = true;
      return;
    }
    this.orbitAng += o.spin * dt;
    const k = Math.max(0, Math.min(1, this.age / ORBIT.grow, (o.frames - this.age) / ORBIT.grow));
    this.orbitR = this.orbitR < 0 ? ring : this.orbitR + (ring - this.orbitR) * 0.15;
    const r = this.orbitR * (ORBIT.minRadius + (1 - ORBIT.minRadius) * (1 - (1 - k) * (1 - k)));
    this.pos.x = c.x + Math.sin(this.orbitAng) * r;
    this.pos.z = c.z + Math.cos(this.orbitAng) * r;
    // never under the floor it passes over (a slope rising beside the hero on the field; y = 0 on the arena)
    const y = c.y + o.y;
    this.pos.y = Math.max((w.floorAt ? w.floorAt(this.pos.x, this.pos.z, y) : 0) + 0.3, y);
    this.vel.x = (this.pos.x - this.prevPos.x) / dt;
    this.vel.y = 0;
    this.vel.z = (this.pos.z - this.prevPos.z) / dt;
    if (Math.hypot(this.vel.x, this.vel.z) > 0.01) this.yaw = Math.atan2(this.vel.x, this.vel.z);
  }

  private turnBack(): void {
    if (this.def.seek?.returns) this.enter("return");
    else this.done = true;
  }

  private enter(p: ProjectilePhase): void {
    this.phase = p;
    this.phaseAge = 0;
  }

  /** Steers the velocity at `c`; returns true (and snaps there) when it arrives this step. */
  private seekTo(c: Vec3, speed: number, dt: number, arrive: number): boolean {
    const dx = c.x - this.pos.x;
    const dy = c.y - this.pos.y;
    const dz = c.z - this.pos.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist <= speed * dt + arrive) {
      this.moveTo(c);
      return true;
    }
    this.vel.x = (dx / dist) * speed;
    this.vel.y = (dy / dist) * speed;
    this.vel.z = (dz / dist) * speed;
    return false;
  }

  private moveTo(c: Vec3): void {
    this.pos.x = c.x;
    this.pos.y = c.y;
    this.pos.z = c.z;
  }
}
