/**
 * Slope movement rules for the hero on the field's terrain (round 12, playtest-2 items #5 and #15): pure math, no
 * Babylon, so the numbers can be tested headless. Angles are in degrees; "uphill speed" is the horizontal velocity's
 * component along the terrain's steepest-ascent direction.
 *
 *  - Up to `walkMax` the slope is walkable at any speed: standing holds, running climbs at a target speed scaled by
 *    (1 - uphillLoss * sin a) for the climb along the run.
 *  - Above it nothing adds uphill speed any more (no grip): the uphill speed only decays, at steepDecay * g * sin a,
 *    and once it is gone the same pull slides the hero back down (capped at slideMax). That is the momentum: a fast
 *    run carries him several metres up a steep bank, a walk none.
 *  - How steep a bank he can run onto at all rises with the speed he brings (`climbLimit`, linear through the run and
 *    Quick Run anchors, capped at climbCap): a steeper one stops him at its foot like a wall.
 *
 * Only the terrain obeys these: walls, cliffs and every box are vertical faces the character controller stops at.
 */
export const SLOPE = {
  /** Walkable at any speed, standing still included (deg). */
  walkMax: 33,
  /**
   * Steepest bank the hero can run onto, by the horizontal speed he brings: linear through these anchors (m/s, deg),
   * the run and Quick Run of decision #13 (11.25 / 18 m/s; a dodge's 14 m/s gets onto 41 deg, a walk under 7 m/s
   * nothing past walkMax, 27 m/s would reach the cap).
   */
  climb: [
    { speed: 11.25, deg: 38 }, // run
    { speed: 18, deg: 46 }, // Quick Run: clears highcourt's 41-46 degree banks
  ] as readonly { readonly speed: number; readonly deg: number }[],
  /** This steep and steeper is never climbable, at any speed (deg): the Moon Gate cut, the gorge walls. */
  climbCap: 55,
  /** Uphill run target x (1 - uphillLoss * sin a) on a walkable slope (a = the climb along the run). */
  uphillLoss: 0.4,
  /**
   * Above walkMax the uphill speed decays at steepDecay * gravity * sin a (m/s^2); the same pull slides him back.
   * 0.75 with the 11.25 m/s run (0.5 at 7.5): a run coasts ~3 m up a 36 degree bank, Quick Run ~6-7 m up 40-45.
   */
  steepDecay: 0.75,
  /** Slide speed cap (m/s). */
  slideMax: 9,
};

/** The terrain's slope at a point: tangent (rise per metre), sine and angle, and the unit uphill direction. */
export interface SlopeAt {
  tan: number;
  sin: number;
  deg: number;
  ux: number;
  uz: number;
}

export function freshSlope(): SlopeAt {
  return { tan: 0, sin: 0, deg: 0, ux: 0, uz: 0 };
}

/** Slope from a unit terrain normal (y up). */
export function slopeOf(n: { readonly x: number; readonly y: number; readonly z: number }, out: SlopeAt): SlopeAt {
  const h = Math.hypot(n.x, n.z);
  if (h < 1e-9 || n.y <= 0) {
    out.tan = out.sin = out.deg = out.ux = out.uz = 0;
    return out;
  }
  out.tan = h / n.y;
  out.sin = h;
  out.deg = (Math.atan2(h, n.y) * 180) / Math.PI;
  // the normal leans away from the uphill side
  out.ux = -n.x / h;
  out.uz = -n.z / h;
  return out;
}

/** Steepest bank (deg) a body moving at `speed` m/s can run onto: never under walkMax, never over climbCap. */
export function climbLimit(speed: number): number {
  const [a, b] = SLOPE.climb as [{ speed: number; deg: number }, { speed: number; deg: number }];
  const deg = a.deg + ((b.deg - a.deg) * (speed - a.speed)) / (b.speed - a.speed);
  return Math.max(SLOPE.walkMax, Math.min(SLOPE.climbCap, deg));
}

/**
 * Run target factor for moving along the unit direction (dx, dz) on a walkable slope: 1 - uphillLoss * sin(climb),
 * where the climb is the slope's rise along that direction (downhill and across: 1).
 */
export function uphillScale(s: SlopeAt, dx: number, dz: number): number {
  const along = s.tan * (dx * s.ux + dz * s.uz);
  if (along <= 0) return 1;
  return 1 - (SLOPE.uphillLoss * along) / Math.sqrt(1 + along * along);
}

/**
 * Above walkMax: the uphill component of `v` (horizontal velocity after this step's drive) may not exceed what it
 * was a step ago (prevX, prevZ) minus the gravity decay; below zero the same pull is the slide back, capped at
 * slideMax (a drive or dash already faster downhill is left alone, and only braked back to the cap).
 */
export function steepClamp(v: { x: number; z: number }, prevX: number, prevZ: number, s: SlopeAt, gravity: number, dt: number): void {
  const u0 = prevX * s.ux + prevZ * s.uz;
  const u1 = v.x * s.ux + v.z * s.uz;
  const decayed = u0 - SLOPE.steepDecay * gravity * s.sin * dt;
  const max = u0 >= -SLOPE.slideMax ? Math.max(decayed, -SLOPE.slideMax) : -SLOPE.slideMax;
  if (u1 > max) {
    v.x -= s.ux * (u1 - max);
    v.z -= s.uz * (u1 - max);
  }
}

/**
 * A bank steeper than walkMax and than the climb limit for `ref` (the speed carried onto it), or climbCap and
 * steeper at any speed, stops the uphill part of `v` like a wall would. Returns whether it did.
 */
export function climbGate(v: { x: number; z: number }, s: SlopeAt, ref: number): boolean {
  if (s.deg <= SLOPE.walkMax || (s.deg <= climbLimit(ref) && s.deg < SLOPE.climbCap)) return false;
  const u = v.x * s.ux + v.z * s.uz;
  if (u <= 0) return false;
  v.x -= s.ux * u;
  v.z -= s.uz * u;
  return true;
}
