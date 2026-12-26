import { Vector3, type Scene, type UniversalCamera } from "@babylonjs/core";
import type { Settings } from "../core/settings";
import { canopyBlobs, type Canopy } from "../sim/fieldProps";
import { FIELD_SOLIDS, FIELD_TREES, type Ground } from "../sim/ground";
import { angleDiff } from "../sim/player";
import { castRay, type RayHit } from "../sim/wallSense";

const PITCH_MIN = -0.25;
const PITCH_MAX = 1.1;
/**
 * Air framing (round 9 Opus pass: launchers read as a subtle rise because the orbit rose 1:1 with the hero).
 * The orbit centre rises only (1 - AIR_LAG) of the hero's height, the view aims at the hero himself, and the
 * camera eases back a little with height: a launch now climbs up the frame with the floor still in view.
 */
const AIR_LAG = 0.45;
/** Steps as a ramp (CameraRig.rampOff): the floor's mean over this far (m) either side of him (a stair's tread is 0.75 m), its samples a side, a riser's least and most height (m). */
const RAMP_HALF = 0.75;
const RAMP_N = 12;
const RAMP_RISER = 0.12;
const RAMP_STEP = 0.65;
const AIR_AIM = 1.3;
/** How far the aim moves from the lagging orbit centre up to the hero (1 = centred on him; less keeps him high in frame). */
const AIR_AIM_K = 0.65;
const AIR_PULL = 0.32;
const AIR_PULL_MAX = 1.6;
/**
 * Follow rates (1/s) of the orbit centre (playtest-2 #8): at a steady speed v it trails the hero by v / rate
 * at any refresh rate. Across the view it trails a little, so a strafe or a turn reads as motion (~0.47 m at
 * 7.5 m/s); along the view it keeps up, so running straight at the camera or away from it barely changes his
 * size on screen (one rate across and along grew him 7-20 % at 7.5-18 m/s toward the camera and sank his feet
 * behind the HP bar). 15.8 / 38.9 give the lags the earlier per-frame 14/s and 30/s gave at 60 Hz.
 */
const FOLLOW_ACROSS = 15.8;
const FOLLOW_ALONG = 38.9;
/**
 * The view's aim eases at this rate (1/s), but only its lock-on shift across the floor and its height: the
 * orbit centre it aims at already trails the hero, and easing the aim a second time aimed the view up to
 * 2.8 m past him at speed.
 */
const AIM_EASE = 10;
/**
 * Camera near walls (decision 11a; field). When a wall blocks the orbit behind the hero the camera rises and
 * looks down over him instead of closing in: it takes the least extra pitch at which it fits at the
 * distance that keeps his size on screen (keepSize: nearly its own distance), up to CLIMB_MAX. A pose fits
 * when it stays WALL_GAP off the surface behind it, the camera ray is clear SPREAD above and below (a lintel,
 * a wall top) and the hero's feet are in view. Nothing fits: whichever of the steepest pitch or the player's
 * pitch, pulled in, keeps him nearer his size. The terrain only ever pulls it in, as before.
 */
const CLIMB_MAX = 1.2;
const CLIMB_STEPS = 6;
/**
 * 1/s: the climb rises fast (a wall closing in) and settles back slowly (a dip under a lintel: down fast, back
 * up slowly), never faster than CLIMB_SPEED
 * rad/s (turning the camera into a wall tilts it smoothly instead of jumping); the distance eases back out at
 * DIST_EASE (in: at once). A wall that appears at once with the camera still (a gate dropping behind it)
 * cuts straight to the climbed pose: CUT_TURN rad/s of yaw or more is the player turning, never a cut.
 */
const CLIMB_RISE = 30;
const CLIMB_FALL = 6;
const CLIMB_SPEED = 3;
const CUT_TURN = 1;
/** Turning the camera, the climb also looks this far ahead (s of the turn, at most TURN_AHEAD_MAX rad). */
const TURN_AHEAD = 0.4;
const TURN_AHEAD_MAX = 1.4;
const DIST_EASE = 12;
const WALL_GAP = 0.35;
const SPREAD = 0.3;
/** How much wider than its bark a tree trunk is to the camera's rays (m): one grazing past it stays this far off. */
const TRUNK_CLEAR = 0.25;
/** The lower pitches tried (added to the player's) when a lintel is just over the camera ray. */
const DUCK = [-0.12, -0.24, -0.36] as const;
/**
 * How far over the camera ray (m) a lintel already makes it duck: more than SPREAD, so the duck has begun before the
 * soffit (and the keystone under it) reach the top of the frame.
 */
const OVERHEAD = 0.55;
/** The feet sightline starts this high on the hero (m). */
const FEET_UP = 0.25;
/** Locked on while climbed: his feet no lower than this down the screen, the target no higher (frameLock). */
const LOCK_FEET = 0.8;
const LOCK_TOP = 0.12;
const CLIMB_BLEND = 0.15;
/**
 * 1/s: frameLock's re-aim eases in when the lock starts (or the climb begins) and out when it ends, at most
 * LOCK_AIM_SPEED rad/s (open-ground lock-on turns the view under 1 deg a frame).
 */
const LOCK_EASE = 10;
const LOCK_AIM_SPEED = 0.8;

/**
 * Exponential chase of a goal that moved in a straight line from `last` to `goal` since the last update
 * (rate 1/s): the same lag at any refresh rate, like the orbit centre's follow. dt > 0.
 */
function chase(value: number, last: number, goal: number, rate: number, dt: number): number {
  const k = -Math.expm1(-rate * dt);
  return value + (last - value) * k + (goal - last) * (1 - k / (rate * dt));
}

/** The hero as a box around the orbit centre (m): feet below it, head above it, half his width / depth. */
const BELOW = 1.5;
const ABOVE = 0.3;
const HALF = 0.3;

/**
 * How big the hero looks (in units of the focal length) seen from `d` m at pitch `th`, looking at the orbit
 * centre: the square root of his box's width x height on screen. Looking down shortens him but shows his
 * depth, so a steep camera keeps nearly its distance for the same size (it does not dive at him from above).
 */
function heroSize(th: number, d: number): number {
  const c = Math.cos(th), s = Math.sin(th);
  let top = -Infinity, bottom = Infinity, wide = 0;
  for (const y of [-BELOW, ABOVE]) {
    for (const a of [-HALF, HALF]) {
      const depth = Math.max(0.05, d + a * c - y * s), up = (a * s + y * c) / depth;
      top = Math.max(top, up);
      bottom = Math.min(bottom, up);
      wide = Math.max(wide, (2 * HALF) / depth);
    }
  }
  return Math.sqrt(wide * (top - bottom));
}

/**
 * The distance at pitch `th` at which the hero looks as big as from `full` m at pitch `p` (`full` at or
 * under `p`): heroSize(th, d) = heroSize(p, full), halved toward d (heroSize falls as d grows).
 */
function keepSize(th: number, p: number, full: number): number {
  if (th <= p) return full;
  const want = heroSize(p, full);
  let lo = 0.3, hi = full;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (heroSize(th, mid) > want) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/**
 * Lock-on turn (review of decision #13). The yaw eases toward the target at `rate` (1/s; 3.5 before the 50 %
 * faster run, 5.25 keeps a strafe at 11.25 m/s framing the target 43-52 % across the screen), its turn speed
 * capped at `maxSpin` (rad/s, 630 deg/s: what a 180 deg switch peaked at with 3.5) and its change of speed at
 * `maxAccel` (rad/s^2: a switch eases in, no first-frame snap). The mouse's offset from it eases back at
 * `mouseBack` (1/s, the old 3.5), so looking around while locked is pulled back no harder than before.
 */
const LOCK_TURN = { rate: 5.25, maxSpin: 11, maxAccel: 110, mouseBack: 3.5 };

/**
 * Scenes whose camera pulls in when static geometry comes between it and the hero. Not the arena: its ring
 * wall is an invisible collider with open floor and sky beyond it, so the camera may sit outside it, and a
 * pull-in there would close in on the hero at the plaza's edge for nothing the player can see.
 */
export function usesObstructionRay(scene: "arena" | "field"): boolean {
  return scene === "field";
}

/**
 * Trees to the camera (playtest 2 #17: it sat inside a canopy, the screen full of leaves, and grazed the bark): their
 * crowns as upright ellipsoids, and their trunks as upright cylinders (x, z, radius, y0, y1). The trunks are Havok
 * colliders too; the camera keeps TRUNK_CLEAR more off them, so a ray grazing past one never leaves it at the bark.
 */
export interface TreeObstacles {
  crowns: readonly Canopy[];
  trunks: readonly (readonly [x: number, z: number, r: number, y0: number, y1: number])[];
}

/** A scene's trees for the camera (the field's, sim/ground.ts FIELD_TREES; none in the arena). */
export function sceneTrees(scene: "arena" | "field"): TreeObstacles {
  if (scene !== "field") return { crowns: [], trunks: [] };
  return { crowns: FIELD_TREES.flatMap(canopyBlobs), trunks: FIELD_SOLIDS.filter((s) => s.kind === "trunk").map((s) => [s.x, s.z, s.hx, s.y0, s.y1] as const) };
}

/**
 * Third-person orbit camera. The mouse (or right stick) orbits freely; while locked on,
 * the camera eases its yaw toward the target so both hero and target stay in frame.
 * Screen shake uses a trauma value (squared, decays) scaled by the player's shake setting
 * (decision: 150% default), with a little roll so heavy hits twist the frame.
 */
export class CameraRig {
  yaw = 0;
  pitch = 0.3;
  distance = 6.4;
  private trauma = 0;
  private fovKick = 0;
  private baseFov = 0;
  private readonly pivot = new Vector3(0, 1.5, -6);
  private readonly lookAt = new Vector3(0, 1.5, 0);
  /** What the camera aims at this frame: lookAt, re-aimed in height while a climb and a lock-on share the view. */
  private readonly viewAt = new Vector3();
  /** Where the view aims before the lock-on shift: the orbit centre, raised toward the airborne hero. */
  private readonly aim = new Vector3();
  /** The lock-on shift of the aim across the floor (part way to the target), eased in and out. */
  private readonly lockShift = { x: 0, z: 0 };
  /** The hero's floor position at the last update (the follow takes his move since then as a straight line). */
  private readonly lastHero = { x: 0, z: 0 };
  /** Steps under him (rampOff): the way he moves (unit), whether he stands on some, the offset from his height to their ramp (m). */
  private wayX = 0;
  private wayZ = 1;
  private onRamp = false;
  private rampY = 0;
  /** Smoothed hero height above the floor (m) for the air framing. */
  private lift = 0;
  private readonly wantLook = new Vector3();
  private readonly pos = new Vector3();
  private readonly off = new Vector3();
  private snap = true;
  /** Orbit distance after obstructions (field), never past what the camera ray meets. */
  private obstructDist = 6.4;
  private distGoal = 6.4;
  /**
   * The distance as a share of the size-keeping one at the camera's pitch (1 = the hero at his size; less =
   * pulled in): out at DIST_EASE, in at once. With its goal.
   */
  private ratio = 1;
  private ratioGoal = 1;
  /** Wall climb (decision 11a): pitch added to the player's while a wall is behind the camera, eased, and its goal. */
  private climb = 0;
  private climbGoal = 0;
  /** The yaw at the last obstruction pass (a turn of CUT_TURN rad/s or more never cuts). */
  private lastYaw = 0;
  /** frameLock's re-aim of the view's elevation (rad), eased, and its goal. */
  private lockAim = 0;
  private lockAimGoal = 0;
  private readonly dir = new Vector3();
  private readonly ray = new Vector3();
  private readonly from = new Vector3();
  /** The last reach() ray's hit: whether it hit a solid (not the terrain), where, and its normal. */
  private hitSolid = false;
  private readonly hitP = new Vector3();
  private readonly hitN = new Vector3();
  /** Lock-on turn (LOCK_TURN): the yaw it eases toward the target, its turn speed (rad/s), the mouse's offset. */
  private locked = false;
  private lockYaw = 0;
  private lockSpin = 0;
  private lockOff = 0;

  /** Tree crowns, flat (x, y, z, r, ry per blob), and trunks (x, z, r + TRUNK_CLEAR, y0, y1): what treeHit tests. */
  private readonly crowns: Float32Array;
  private readonly trunks: Float32Array;
  /** The last treeHit's surface normal. */
  private readonly treeN = new Vector3();

  constructor(
    private readonly camera: UniversalCamera,
    private readonly settings: Pick<Settings, "shake">,
    private readonly scene: Scene | null = null,
    /** The floor under the camera (field terrain): it never dips below it, like the arena's y = 0.4 floor. */
    private readonly ground: Pick<Ground, "terrainAt" | "floorAt"> | null = null,
    /** The trees the camera keeps out of like walls (sceneTrees). */
    trees: TreeObstacles = { crowns: [], trunks: [] },
  ) {
    this.crowns = new Float32Array(trees.crowns.flatMap((c) => [...c]));
    this.trunks = new Float32Array(trees.trunks.flatMap(([x, z, r, y0, y1]) => [x, z, r + TRUNK_CLEAR, y0, y1]));
  }

  addTrauma(amount: number): void {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  /** A quick zoom-in that eases back out (perfect guard). Scaled by the shake setting like the shake. */
  punch(amount: number): void {
    this.fovKick = Math.min(1, Math.max(this.fovKick, amount));
  }

  /** Current shake strength after the player's setting (0 = still). */
  get shake(): number {
    return this.trauma * this.trauma * this.settings.shake;
  }

  /** Jump straight to the target framing next update (spawn, teleports, captures). */
  cut(): void {
    this.snap = true;
  }

  /**
   * What to add to the hero's height so that steps are a ramp to the view (item #25 round 3: each 0.55 m riser jolted
   * it, and stepping down read as a moment in the air): the floor averaged over RAMP_HALF either side of him along his
   * way, while he stands on it; off it (a jump) the last offset fades out. Risers only: open terrain is smooth as it is.
   */
  private rampOff(dt: number, hero: Vector3): number {
    const g = this.ground;
    if (!g) return 0;
    const mx = hero.x - this.lastHero.x, mz = hero.z - this.lastHero.z, md = Math.hypot(mx, mz);
    if (!this.snap && md > 1e-4) {
      this.wayX = mx / md;
      this.wayZ = mz / md;
    }
    const y0 = g.floorAt(hero.x, hero.z, hero.y + 0.3);
    let sum = y0, lo = y0, hi = y0, riser = false;
    for (let s = 1; s >= -1; s -= 2) {
      let y = y0;
      for (let i = 1; i <= RAMP_N; i++) {
        const d = (s * i * RAMP_HALF) / RAMP_N, f = g.floorAt(hero.x + this.wayX * d, hero.z + this.wayZ * d, y + RAMP_STEP);
        // (a wall or a ledge's drop is no step: the floor goes on level there)
        if (Math.abs(f - y) <= RAMP_STEP) {
          if (Math.abs(f - y) > RAMP_RISER) riser = true;
          y = f;
        }
        sum += y;
        lo = Math.min(lo, y);
        hi = Math.max(hi, y);
      }
    }
    this.onRamp = riser && hero.y > lo - 0.15 && hero.y < hi + 0.15;
    if (this.onRamp) this.rampY = sum / (2 * RAMP_N + 1) - hero.y;
    else this.rampY *= this.snap ? 0 : Math.exp(-10 * dt);
    return this.rampY;
  }

  /**
   * The orbit centre chases the hero on the floor, along the view (fx, fz) at FOLLOW_ALONG and across it at
   * FOLLOW_ACROSS. Exact for a hero moving in a straight line since the last update: per axis
   * pivot += e0 k + move (1 - k / (rate dt)), e0 = his offset from the centre at the last update, k = 1 - e^(-rate dt),
   * so a steady run trails by speed / rate whatever the refresh rate (a plain per-frame ease trailed by
   * less at 60 Hz than at 144 or 240 Hz).
   */
  private follow(dt: number, hero: Vector3): void {
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    const ex = this.lastHero.x - this.pivot.x, ez = this.lastHero.z - this.pivot.z;
    const mx = hero.x - this.lastHero.x, mz = hero.z - this.lastHero.z;
    const kc = -Math.expm1(-FOLLOW_ACROSS * dt), ka = -Math.expm1(-FOLLOW_ALONG * dt);
    const gc = 1 - kc / (FOLLOW_ACROSS * dt), ga = 1 - ka / (FOLLOW_ALONG * dt);
    const ea = ex * fx + ez * fz, ma = mx * fx + mz * fz; // along the view; the rest is across it
    this.pivot.x += (ex - ea * fx) * kc + ea * fx * ka + (mx - ma * fx) * gc + ma * fx * ga;
    this.pivot.z += (ez - ea * fz) * kc + ea * fz * ka + (mz - ma * fz) * gc + ma * fz * ga;
    this.lastHero.x = hero.x;
    this.lastHero.z = hero.z;
  }

  /** Unit direction from the orbit centre to the camera at pitch `th` (the orbit's yaw), into `out`. */
  private orbitDir(th: number, out: Vector3): Vector3 {
    const c = Math.cos(th);
    return out.set(-Math.sin(this.yaw) * c, Math.sin(th), -Math.cos(this.yaw) * c);
  }

  /** The hit is on the terrain (the floor the y clamp already keeps the camera above), not on a solid. */
  private onTerrain(hit: RayHit): boolean {
    return hit.normal.y > 0.7 && Math.abs(hit.point.y - (this.ground?.terrainAt(hit.point.x, hit.point.z) ?? 0)) < 0.15;
  }

  /**
   * How far the camera can sit from the orbit centre at pitch `th`, at most `len`: WALL_GAP off whatever the
   * ray meets, measured square to its surface. Leaves the hit in hitSolid / hitP / hitN.
   */
  private reach(th: number, len: number): number {
    const dir = this.orbitDir(th, this.ray);
    const max = len + 2 * WALL_GAP;
    const hit = castRay(this.scene!, this.pivot, dir, max);
    const leaves = this.treeHit(this.pivot, dir, hit ? hit.distance : max);
    this.hitSolid = false;
    if (leaves < Infinity) {
      this.hitSolid = true;
      this.hitP.set(this.pivot.x + dir.x * leaves, this.pivot.y + dir.y * leaves, this.pivot.z + dir.z * leaves);
      this.hitN.copyFrom(this.treeN);
    } else {
      if (!hit) return len;
      this.hitSolid = !this.onTerrain(hit);
      this.hitP.copyFrom(hit.point);
      this.hitN.copyFrom(hit.normal);
    }
    const facing = Math.max(0.5, -Vector3.Dot(dir, this.hitN));
    return Math.min(len, Math.max(0, (leaves < Infinity ? leaves : hit!.distance) - WALL_GAP / facing));
  }

  /** A ray from `from` meets a solid (not the terrain) or a tree within `len`. */
  private solidWithin(from: Vector3, dir: Vector3, len: number): boolean {
    const hit = castRay(this.scene!, from, dir, len);
    return (hit !== null && !this.onTerrain(hit)) || this.treeHit(from, dir, len) < Infinity;
  }

  /**
   * Distance along the unit ray from `from` to the first tree crown or (widened) trunk it enters within `len`
   * (Infinity: none), its normal in treeN. A ray starting inside one (the hero under a small tree) does not see it.
   */
  private treeHit(from: Vector3, dir: Vector3, len: number): number {
    let best = Infinity;
    const tr = this.trunks;
    for (let i = 0; i < tr.length; i += 5) {
      const r = tr[i + 2]!, ox = from.x - tr[i]!, oz = from.z - tr[i + 1]!;
      const a = dir.x * dir.x + dir.z * dir.z, b = ox * dir.x + oz * dir.z, c = ox * ox + oz * oz - r * r;
      if (c <= 0 || b >= 0 || a < 1e-9) continue;
      const disc = b * b - a * c;
      if (disc <= 0) continue;
      const d = (-b - Math.sqrt(disc)) / a, y = from.y + dir.y * d;
      if (d >= best || d > len || y < tr[i + 3]! || y > tr[i + 4]!) continue;
      best = d;
      this.treeN.set((ox + dir.x * d) / r, 0, (oz + dir.z * d) / r);
    }
    const k = this.crowns;
    for (let i = 0; i < k.length; i += 5) {
      const r = k[i + 3]!, sy = r / k[i + 4]!; // squash the crown back to a sphere of radius r
      const ox = from.x - k[i]!, oy = (from.y - k[i + 1]!) * sy, oz = from.z - k[i + 2]!;
      const dx = dir.x, dy = dir.y * sy, dz = dir.z;
      const a = dx * dx + dy * dy + dz * dz, b = ox * dx + oy * dy + oz * dz, c = ox * ox + oy * oy + oz * oz - r * r;
      if (c <= 0 || b >= 0) continue; // inside it, or heading away
      const disc = b * b - a * c;
      if (disc <= 0) continue;
      const d = (-b - Math.sqrt(disc)) / a;
      if (d >= best || d > len) continue;
      best = d;
      // normal of the ellipsoid there: the sphere's normal with y scaled by sy again
      this.treeN.set(ox + dx * d, (oy + dy * d) * sy, oz + dz * d).normalize();
    }
    return best;
  }

  /**
   * Nothing solid SPREAD above or below the camera ray at pitch `th` out to `d`, and the hero's feet in view from
   * there. The two side rays run parallel to it, SPREAD off it the whole way (playtest 2: fanned out of the orbit
   * centre they closed in toward it, so a lintel the camera passed close under, on its way out of a doorway, kept
   * only a few cm: its soffit crept into the top of the frame, then the camera ray met it and jumped in at once).
   */
  private clearAround(th: number, d: number, hero: Vector3): boolean {
    // square to the ray, in its vertical plane
    const ux = Math.sin(this.yaw) * Math.sin(th), uy = Math.cos(th), uz = Math.cos(this.yaw) * Math.sin(th);
    this.orbitDir(th, this.ray);
    for (const s of [SPREAD, -SPREAD]) {
      this.from.set(this.pivot.x + ux * s, this.pivot.y + uy * s, this.pivot.z + uz * s);
      if (this.solidWithin(this.from, this.ray, d)) return false;
    }
    this.from.set(hero.x, hero.y + FEET_UP, hero.z);
    const dx = this.pivot.x + this.ray.x * d - this.from.x, dy = this.pivot.y + this.ray.y * d - this.from.y, dz = this.pivot.z + this.ray.z * d - this.from.z;
    const len = Math.hypot(dx, dy, dz);
    if (len < 0.3) return true;
    this.ray.set(dx / len, dy / len, dz / len);
    return !this.solidWithin(this.from, this.ray, len - 0.1);
  }

  /** The camera fits at pitch `th`, `d` from the orbit centre (see CLIMB_MAX). */
  private fits(th: number, d: number, hero: Vector3): boolean {
    return this.reach(th, d) >= d - 0.02 && this.clearAround(th, d, hero);
  }

  /**
   * Where the camera wants to be this frame, into climbGoal (pitch added to the player's) and distGoal:
   * the player's pitch at `full` when that fits; else (a wall behind) the least climb that fits at the
   * size-keeping distance (decision 11a); else a lower pitch at `full` (a lintel overhead); else pulled in
   * at the steepest or the player's pitch, whichever keeps the hero nearer his size. The terrain behind the
   * camera only pulls it in, as before the climb.
   */
  private aimAround(hero: Vector3, full: number): void {
    const p = this.pitch;
    // locked on it climbs the same (frameLock shares the view between him and the target): capping the climb
    // so both always fit made it close in on him with his back to a wall, which is what the climb avoids
    const top = CLIMB_MAX;
    const r0 = this.reach(p, full);
    const open = r0 >= full - 0.02;
    // a lintel over the camera ray (its soffit within OVERHEAD over it, or the ray meeting its underside: on the way
    // out of a doorway): duck under it at the player's distance first. The climb would put the camera over the wall
    // beyond, swinging it out through the doorway with its distance clamped in at once on the way (playtest 2: 22 %
    // closer for a frame, the soffit in the top of the frame the frame before). Ducked already, it stays ducked
    // while that fits and the player's pitch does not.
    const above = open ? this.overhead(p, full) : this.hitN.y < -0.5;
    const clear = open ? this.clearAround(p, full, hero) : !this.hitSolid;
    if (clear && !above) return this.goal(0, r0);
    if ((above || this.climbGoal < 0) && this.duck(p, full, hero)) return;
    if (clear) return this.goal(0, r0);
    // first guess for a flat wall: the pitch that puts the camera WALL_GAP in front of the plane the ray hit
    if (r0 < full - 0.02 && Math.abs(this.hitN.y) < 0.5) {
      const nu = -this.hitN.x * Math.sin(this.yaw) - this.hitN.z * Math.cos(this.yaw);
      if (nu < -0.2) {
        const gap = this.hitN.x * (this.pivot.x - this.hitP.x) + this.hitN.y * (this.pivot.y - this.hitP.y) + this.hitN.z * (this.pivot.z - this.hitP.z);
        const room = (gap - WALL_GAP - 0.03) / -nu; // horizontal room in front of the wall
        // the size-keeping camera's horizontal offset shrinks as it tilts down: halve toward `room`
        let lo = p, hi = top;
        if (hi > p && keepSize(hi, p, full) * Math.cos(hi) <= room) {
          for (let j = 0; j < 14; j++) {
            const mid = (lo + hi) / 2;
            if (keepSize(mid, p, full) * Math.cos(mid) <= room) hi = mid;
            else lo = mid;
          }
          if (this.fits(hi, keepSize(hi, p, full), hero)) return this.goal(hi - p, keepSize(hi, p, full));
        }
      }
    }
    // stepped search up to the top, then two halvings toward the least climb that fits
    let lo = p;
    for (let i = 1; i <= CLIMB_STEPS; i++) {
      let hi = p + ((top - p) * i) / CLIMB_STEPS;
      if (hi <= p + 1e-3) break;
      if (!this.fits(hi, keepSize(hi, p, full), hero)) {
        lo = hi;
        continue;
      }
      for (let j = 0; j < 2; j++) {
        const mid = (lo + hi) / 2;
        if (this.fits(mid, keepSize(mid, p, full), hero)) hi = mid;
        else lo = mid;
      }
      return this.goal(hi - p, keepSize(hi, p, full));
    }
    if (this.duck(p, full, hero)) return;
    // nothing fits (his back to the wall): pull in where he stays nearer his idle size on screen
    const rTop = this.reach(top, keepSize(top, p, full));
    const t = heroSize(p, full);
    const atTop = heroSize(top, Math.max(0.3, rTop)) / t, atP = heroSize(p, Math.max(0.3, r0)) / t;
    if (Math.abs(Math.log(atTop)) < Math.abs(Math.log(atP))) this.goal(top - p, rTop);
    else this.goal(0, r0);
  }

  /** A lower pitch at `full` that fits (a lintel overhead), as the goal; false when none does. */
  private duck(p: number, full: number, hero: Vector3): boolean {
    for (const th of DUCK) {
      if (p + th < PITCH_MIN) break;
      if (this.fits(p + th, full, hero)) {
        this.goal(th, full);
        return true;
      }
    }
    return false;
  }

  /** Something solid within OVERHEAD over the camera ray at pitch `th` out to `d` (a ray parallel to it). */
  private overhead(th: number, d: number): boolean {
    this.orbitDir(th, this.ray);
    const k = OVERHEAD;
    this.from.set(this.pivot.x + Math.sin(this.yaw) * Math.sin(th) * k, this.pivot.y + Math.cos(th) * k, this.pivot.z + Math.cos(this.yaw) * Math.sin(th) * k);
    return this.solidWithin(this.from, this.ray, d);
  }

  private goal(climb: number, dist: number): void {
    this.climbGoal = climb;
    this.distGoal = dist;
  }

  /**
   * Obstructions (field): eases the climb toward its goal (up fast, back down slowly) and the distance's
   * share of the size-keeping one (out at DIST_EASE, in at once), then clamps the distance to what the camera
   * ray meets at the climb reached so far. Returns the orbit distance; the pitch is pitch + climb.
   */
  private obstruct(dt: number, snap: boolean, hero: Vector3, full: number): number {
    const lastClimb = this.climbGoal, lastRatio = this.ratioGoal;
    const p = this.pitch;
    const turn = dt > 0 ? angleDiff(this.lastYaw, this.yaw) / dt : 0;
    const turning = Math.abs(turn) >= CUT_TURN;
    this.lastYaw = this.yaw;
    this.aimAround(hero, full);
    this.ratioGoal = Math.min(1, this.distGoal / keepSize(p + this.climbGoal, p, full));
    // turning, look where the camera is turning to: a wall coming round starts the climb early, so the
    // capped climb is up by the time the ray reaches the wall instead of the distance snapping in
    if (Math.abs(turn) > 0.5 && !snap) {
      const yaw = this.yaw, now = this.climbGoal, dist = this.distGoal;
      this.yaw += Math.sign(turn) * Math.min(TURN_AHEAD_MAX, Math.abs(turn) * TURN_AHEAD);
      this.aimAround(hero, full);
      this.yaw = yaw;
      if (this.climbGoal < now) this.climbGoal = now;
      this.distGoal = dist;
    }
    const wasClear = this.obstructDist >= keepSize(p + this.climb, p, full) * this.ratio - 0.05;
    if (snap) {
      this.climb = this.climbGoal;
      this.ratio = this.ratioGoal;
    } else if (dt > 0) {
      const was = this.climb;
      // away from the player's pitch (up a wall, or down under a lintel) fast, back to it slowly
      const away = this.climbGoal > this.climb ? this.climbGoal > 0 : this.climbGoal < 0;
      this.climb = chase(this.climb, lastClimb, this.climbGoal, away ? CLIMB_RISE : CLIMB_FALL, dt);
      this.climb = Math.max(was - CLIMB_SPEED * dt, Math.min(was + CLIMB_SPEED * dt, this.climb));
      if (Math.abs(this.climb - this.climbGoal) < 1e-4) this.climb = this.climbGoal;
      this.ratio = this.ratioGoal <= this.ratio ? this.ratioGoal : Math.min(1, chase(this.ratio, lastRatio, this.ratioGoal, DIST_EASE, dt));
      if (Math.abs(this.ratio - this.ratioGoal) < 1e-4) this.ratio = this.ratioGoal;
    }
    let want = this.ratio * keepSize(p + this.climb, p, full);
    // open ground: aimAround's own ray at the player's pitch already measured this
    let safe = this.climb === 0 && this.climbGoal === 0 && this.ratio === this.ratioGoal ? this.distGoal : this.reach(p + this.climb, want);
    // a wall at once where there was room with the camera still (a seal dropping behind it): cut to the
    // climbed pose instead of diving at the hero first; turning into a wall climbs at CLIMB_SPEED instead
    if (!turning && wasClear && safe < want * 0.5 && this.climbGoal > this.climb) {
      this.climb = this.climbGoal;
      this.ratio = this.ratioGoal;
      want = this.distGoal;
      safe = this.reach(p + this.climb, want);
    }
    this.obstructDist = Math.min(want, safe);
    return this.obstructDist;
  }

  /**
   * Locked on while climbed (decision 11a): the lock-on aim, made for a camera behind the hero, tilted a
   * steep camera's view up toward the target and sank his feet under the HP bar. Re-aims viewAt in height so
   * his feet stay at or above LOCK_FEET and the target at or under LOCK_TOP from the top; when both cannot (his
   * back pressed to a wall, the camera near top-down) the target keeps its place and his feet sink, at most
   * to the bottom edge. Blended in over the first CLIMB_BLEND of climb and eased at LOCK_EASE (a lock taken
   * while climbed snapped the view 8 deg in one frame).
   */
  private frameLock(dt: number, snap: boolean, hero: Vector3, target: Vector3 | null): void {
    const c = this.pos;
    const hd = (x: number, z: number) => Math.max(0.5, Math.hypot(x - c.x, z - c.z));
    // the lock-on shift aims the view toward the target across the floor; seen from a steep camera that also
    // tilts it up a long way, so while climbed the view's elevation comes from the unshifted aim instead
    // and only the eased re-aim below moves it
    const shifted = Math.atan2(this.viewAt.y - c.y, hd(this.viewAt.x, this.viewAt.z));
    const plain = Math.atan2(this.viewAt.y - c.y, hd(this.aim.x, this.aim.z));
    const w = Math.min(1, this.climb / CLIMB_BLEND);
    const look = shifted + (plain - shifted) * w;
    let goal = 0;
    if (target && this.climb > 0) {
      const tanHalf = Math.tan(this.camera.fov / 2);
      const below = Math.atan((LOCK_FEET - 0.5) * 2 * tanHalf), above = Math.atan((0.5 - LOCK_TOP) * 2 * tanHalf);
      const feet = Math.atan2(hero.y - c.y, hd(hero.x, hero.z));
      const tgt = Math.atan2(target.y - c.y, hd(target.x, target.z));
      // the target in view first: his feet may then sink to the bottom edge; past that, split the difference
      const edge = feet + Math.atan(0.47 * 2 * tanHalf);
      const lo = tgt - above, hi = feet + below;
      const want = lo <= hi ? Math.min(hi, Math.max(lo, look)) : lo <= edge ? lo : (lo + edge) / 2;
      goal = (want - look) * w;
    }
    const last = this.lockAimGoal;
    this.lockAimGoal = goal;
    if (snap) this.lockAim = goal;
    else if (dt > 0) {
      const was = this.lockAim;
      this.lockAim = chase(this.lockAim, last, goal, LOCK_EASE, dt);
      this.lockAim = Math.max(was - LOCK_AIM_SPEED * dt, Math.min(was + LOCK_AIM_SPEED * dt, this.lockAim));
    }
    if (Math.abs(this.lockAim) < 1e-5 && Math.abs(look - shifted) < 1e-5) return;
    this.viewAt.y = c.y + Math.tan(Math.max(-1.45, Math.min(0.6, look + this.lockAim))) * hd(this.viewAt.x, this.viewAt.z);
  }

  update(dt: number, t: number, look: { dx: number; dy: number }, hero: Vector3, lockTarget: Vector3 | null): void {
    const wasSnap = this.snap;
    this.yaw += look.dx;
    this.pitch = Math.max(PITCH_MIN, Math.min(PITCH_MAX, this.pitch + look.dy));
    let lockFacing = 1;
    if (lockTarget) {
      const want = Math.atan2(lockTarget.x - hero.x, lockTarget.z - hero.z);
      if (!this.locked) {
        this.locked = true;
        this.lockYaw = this.yaw;
        this.lockSpin = 0;
        this.lockOff = 0;
      }
      // the mouse's own offset from the lock yaw eases back at the old rate (decoupled from the turn below)
      this.lockOff = (this.lockOff + look.dx) * Math.exp(-LOCK_TURN.mouseBack * dt);
      // the turn toward the target: an ease at LOCK_TURN.rate, its speed and its change of speed capped
      const h = Math.min(dt, 0.1);
      const err = angleDiff(this.lockYaw, want);
      const wantSpin = Math.max(-LOCK_TURN.maxSpin, Math.min(LOCK_TURN.maxSpin, err * LOCK_TURN.rate));
      this.lockSpin += Math.max(-LOCK_TURN.maxAccel * h, Math.min(LOCK_TURN.maxAccel * h, wantSpin - this.lockSpin));
      const step = this.lockSpin * h;
      this.lockYaw += step * err > 0 && Math.abs(step) > Math.abs(err) ? err : step;
      this.yaw = this.lockYaw + this.lockOff;
      // the aim shifts toward the target only as far as the view faces it: a switch to a target behind swings round
      // the hero without the aim sliding across him
      lockFacing = Math.max(0, Math.cos(angleDiff(this.yaw, want)));
    } else {
      this.locked = false;
    }
    const heroY = hero.y + this.rampOff(dt, hero);
    const ky = this.snap ? 1 : 1 - Math.exp(-7 * dt); // softer vertical follow so jumps don't jolt the view
    if (this.snap) {
      this.pivot.x = hero.x;
      this.pivot.z = hero.z;
      this.lastHero.x = hero.x;
      this.lastHero.z = hero.z;
    } else if (dt > 0) {
      this.follow(dt, hero);
    }
    // height above the floor under the hero (the field's terrain / a ruin top), not above world y = 0: on a
    // hill the air framing read him as metres up and dropped the orbit into his back
    const up = this.onRamp ? 0 : Math.max(0, hero.y - (this.ground?.floorAt(hero.x, hero.z, hero.y) ?? 0));
    this.lift = this.snap ? up : this.lift + (up - this.lift) * ky;
    this.pivot.y += (heroY + 1.5 - up * AIR_LAG - this.pivot.y) * ky;
    this.aim.set(this.pivot.x, this.pivot.y + (heroY + AIR_AIM - this.pivot.y) * AIR_AIM_K * Math.min(1, this.lift), this.pivot.z);
    if (lockTarget) {
      Vector3.LerpToRef(this.aim, lockTarget, 0.35 * lockFacing, this.wantLook);
      // the shift slides the aim down the view's pitch line, so the view tilts as it does unlocked and the hero's
      // feet stay at ~72 % of the screen (aiming at a ground target's centre sank them to ~81 %, onto the HP bar);
      // only a target above the aim (airborne) still raises it
      const along = (this.wantLook.x - this.aim.x) * Math.sin(this.yaw) + (this.wantLook.z - this.aim.z) * Math.cos(this.yaw);
      this.wantLook.y = this.aim.y - along * Math.tan(this.pitch) + 0.35 * lockFacing * Math.max(0, lockTarget.y - this.aim.y);
    } else {
      this.wantLook.copyFrom(this.aim);
    }
    // across the floor the view aims at the orbit centre itself plus the eased lock-on shift; its height eases
    const ke = this.snap ? 1 : 1 - Math.exp(-AIM_EASE * dt);
    this.lockShift.x += (this.wantLook.x - this.aim.x - this.lockShift.x) * ke;
    this.lockShift.z += (this.wantLook.z - this.aim.z - this.lockShift.z) * ke;
    this.lookAt.set(this.aim.x + this.lockShift.x, this.lookAt.y + (this.wantLook.y - this.lookAt.y) * ke, this.aim.z + this.lockShift.z);
    this.snap = false;

    // orbit the hero; the lock target only shifts where we aim, never how close we sit to the hero.
    const full = this.distance + Math.min(AIR_PULL_MAX, this.lift * AIR_PULL);
    let pitch = this.pitch, d = full;
    if (this.scene) {
      d = this.obstruct(dt, wasSnap, hero, full);
      pitch = this.pitch + this.climb;
    }
    this.orbitDir(pitch, this.dir);
    this.pos.set(this.pivot.x + this.dir.x * d, this.pivot.y + this.dir.y * d, this.pivot.z + this.dir.z * d);
    this.pos.y = Math.max(this.pos.y, (this.ground?.terrainAt(this.pos.x, this.pos.z) ?? 0) + 0.4);
    this.viewAt.copyFrom(this.lookAt);
    this.frameLock(dt, wasSnap, hero, lockTarget);

    const tr = this.shake;
    const n = (f: number, o: number) => Math.sin(t * f + o) * 0.6 + Math.sin(t * f * 2.3 + o * 1.7) * 0.4;
    this.off.set(n(47, 1), n(53, 2), n(41, 3)).scaleInPlace(0.3 * tr);
    this.camera.position.copyFrom(this.pos).addInPlace(this.off);
    this.off.scaleInPlace(0.5).addInPlace(this.viewAt);
    this.camera.setTarget(this.off);
    const roll = n(37, 4) * 0.04 * tr;
    this.camera.upVector.set(Math.sin(roll), Math.cos(roll), 0);
    this.trauma = Math.max(0, this.trauma - dt * 1.6);
    if (this.baseFov === 0) this.baseFov = this.camera.fov;
    this.fovKick = Math.max(0, this.fovKick - dt * 3);
    this.camera.fov = this.baseFov * (1 - this.fovKick * this.fovKick * 0.1 * Math.min(1, this.settings.shake));
  }
}
