import { PLAYER_ID, type Vec3 } from "../combat/types";
import type { DebugShapes } from "../sim/debugShapes";

/**
 * Line geometry for the hitbox view (decision 4b), as plain data: no Babylon imports, so the builders
 * run headless in tests and can be checked against the sim's own collision tests (combat/geometry).
 * Angles follow the combat code: yaw 0 = +z, positive yaw turns toward +x; arc angles are degrees
 * with 0 = straight ahead and + = to the attacker's right.
 */

const RAD = Math.PI / 180;
const TAU = Math.PI * 2;
const EPS = 1e-3;
/** Chord step for body-sized circles (capsules, spheres, projectiles): 18 per circle, ~76 segments a capsule. */
const STEP = 20 * RAD;
/** Finer step for hit arcs: they reach 2-3 m, where a coarse chord visibly cuts inside the real reach. */
const FINE = 7.5 * RAD;
/** Upright ribs along a hit arc's outer wall (and a guard fan's spokes), so the band reads as a volume. */
const RIB = 30 * RAD;
const DASH = 0.1;

export type Rgb = readonly [number, number, number];

/** Overlay palette. Unlit and saturated: they must read on every look, through the post pipeline. */
export const HITBOX_COLORS = {
  hero: [0.1, 0.95, 1],
  enemy: [1, 0.92, 0.15],
  invuln: [0.55, 0.57, 0.62],
  hit: [1, 0.15, 0.2],
  connected: [1, 1, 1],
  shot: [1, 0.5, 0.05],
  guard: [0.2, 0.5, 1],
  perfect: [1, 0.62, 0.02],
  shield: [0.72, 0.4, 1],
} as const satisfies Record<string, Rgb>;

/**
 * Growable line list (two vertices per segment, RGBA per vertex) that the overlay uploads to one
 * LinesMesh. Reused for every rebuild; it only reallocates when a crowded arena outgrows it
 * (doubling, up to `max` segments; beyond that segments are dropped and counted, never thrown).
 */
export class LineBuffer {
  pos: Float32Array;
  col: Float32Array;
  /** Segments written since clear(). */
  count = 0;
  /** Segments dropped since clear() because the buffer is at `max`. */
  dropped = 0;
  /** Bumped when the arrays are reallocated: the GPU buffers must then be recreated. */
  version = 0;
  private cap: number;
  private r = 1;
  private g = 1;
  private b = 1;
  private ox = 0;
  private oy = 0;
  private oz = 0;

  constructor(capacity = 2048, readonly max = 32768) {
    this.cap = Math.min(capacity, max);
    this.pos = new Float32Array(this.cap * 6);
    this.col = new Float32Array(this.cap * 8);
  }

  get capacity(): number {
    return this.cap;
  }

  clear(): void {
    this.count = 0;
    this.dropped = 0;
    this.ox = this.oy = this.oz = 0;
  }

  color(c: Rgb): void {
    this.r = c[0];
    this.g = c[1];
    this.b = c[2];
  }

  /** Shift every following point (render interpolation: the owner is drawn between its last two steps). */
  offset(o: Vec3): void {
    this.ox = o.x;
    this.oy = o.y;
    this.oz = o.z;
  }

  seg(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): void {
    if (this.count === this.cap && !this.grow()) {
      this.dropped++;
      return;
    }
    const p = this.count * 6;
    const pos = this.pos;
    pos[p] = x0 + this.ox;
    pos[p + 1] = y0 + this.oy;
    pos[p + 2] = z0 + this.oz;
    pos[p + 3] = x1 + this.ox;
    pos[p + 4] = y1 + this.oy;
    pos[p + 5] = z1 + this.oz;
    const c = this.count * 8;
    const col = this.col;
    col[c] = col[c + 4] = this.r;
    col[c + 1] = col[c + 5] = this.g;
    col[c + 2] = col[c + 6] = this.b;
    col[c + 3] = col[c + 7] = 1;
    this.count++;
  }

  private grow(): boolean {
    if (this.cap >= this.max) return false;
    this.cap = Math.min(this.cap * 2, this.max);
    const pos = new Float32Array(this.cap * 6);
    const col = new Float32Array(this.cap * 8);
    pos.set(this.pos);
    col.set(this.col);
    this.pos = pos;
    this.col = col;
    this.version++;
    return true;
  }
}

/**
 * Arc of radius r around c in the plane of unit vectors u, v: c + r (u cos t + v sin t), t0..t1 radians.
 * Dashed draws every other chord.
 */
export function arc(b: LineBuffer, c: Vec3, u: Vec3, v: Vec3, r: number, t0: number, t1: number, step = STEP, dashed = false): void {
  // Even chord count: the midpoint is a vertex, so a dome's crown and a fan's centre line are drawn exactly.
  const n = Math.min(64, Math.max(2, 2 * Math.ceil(Math.abs(t1 - t0) / step / 2)));
  // Rotate (cos, sin) by a fixed step instead of calling trig per point: the builders' hot loop.
  const cd = Math.cos((t1 - t0) / n);
  const sd = Math.sin((t1 - t0) / n);
  let co = Math.cos(t0);
  let si = Math.sin(t0);
  let px = c.x + r * (u.x * co + v.x * si);
  let py = c.y + r * (u.y * co + v.y * si);
  let pz = c.z + r * (u.z * co + v.z * si);
  for (let i = 1; i <= n; i++) {
    const nc = co * cd - si * sd;
    si = si * cd + co * sd;
    co = nc;
    const x = c.x + r * (u.x * co + v.x * si);
    const y = c.y + r * (u.y * co + v.y * si);
    const z = c.z + r * (u.z * co + v.z * si);
    if (!dashed || i % 2 === 1) b.seg(px, py, pz, x, y, z);
    px = x;
    py = y;
    pz = z;
  }
}

const X: Vec3 = { x: 1, y: 0, z: 0 };
const Y: Vec3 = { x: 0, y: 1, z: 0 };
const DOWN: Vec3 = { x: 0, y: -1, z: 0 };
const Z: Vec3 = { x: 0, y: 0, z: 1 };
/** Scratch centre for builders (single-threaded, never kept). */
const at: Vec3 = { x: 0, y: 0, z: 0 };

/** Horizontal arc at height y: world heading t = yaw + local angle, so (u, v) = (+z, +x) gives (sin t, cos t). */
function hArc(b: LineBuffer, cx: number, y: number, cz: number, r: number, t0: number, t1: number, step: number, dashed = false): void {
  at.x = cx;
  at.y = y;
  at.z = cz;
  arc(b, at, Z, X, r, t0, t1, step, dashed);
}

function vLine(b: LineBuffer, x: number, y0: number, y1: number, z: number, dashed: boolean): void {
  if (!dashed) {
    b.seg(x, y0, z, x, y1, z);
    return;
  }
  const n = Math.max(2, Math.round((y1 - y0) / DASH));
  for (let i = 0; i < n; i += 2) b.seg(x, y0 + ((y1 - y0) * i) / n, z, x, y0 + ((y1 - y0) * (i + 1)) / n, z);
}

/**
 * An arc hit shape: ring sector around `c` (the attacker's feet) facing `yaw`, radii rMin..rMax,
 * local angles a0..a1 degrees, heights y0..y1 above c.y. Drawn as its floor and ceiling outlines,
 * the corner uprights and ribs along the outer wall. rMin = rMax draws a thin wall (brute shield).
 */
export function arcSector(b: LineBuffer, c: Vec3, yaw: number, rMin: number, rMax: number, a0: number, a1: number, y0: number, y1: number): void {
  const full = a1 - a0 >= 360;
  const t0 = yaw + a0 * RAD;
  const t1 = full ? t0 + TAU : yaw + a1 * RAD;
  const ya = c.y + y0;
  const yb = c.y + y1;
  const hasInner = rMin > EPS && rMax - rMin > EPS;
  const hasDepth = rMax - rMin > EPS;
  for (let i = 0; i < 2; i++) {
    const y = i === 0 ? ya : yb;
    hArc(b, c.x, y, c.z, rMax, t0, t1, FINE);
    if (hasInner) hArc(b, c.x, y, c.z, rMin, t0, t1, FINE);
  }
  if (!full) {
    for (let i = 0; i < 2; i++) {
      const t = i === 0 ? t0 : t1;
      const sx = Math.sin(t);
      const sz = Math.cos(t);
      const ix = c.x + sx * rMin;
      const iz = c.z + sz * rMin;
      const ox = c.x + sx * rMax;
      const oz = c.z + sz * rMax;
      if (hasDepth) {
        b.seg(ix, ya, iz, ox, ya, oz);
        b.seg(ix, yb, iz, ox, yb, oz);
      }
      b.seg(ox, ya, oz, ox, yb, oz);
      if (hasInner) b.seg(ix, ya, iz, ix, yb, iz);
    }
    if (rMin <= EPS && hasDepth) b.seg(c.x, ya, c.z, c.x, yb, c.z);
  }
  const m = Math.max(1, Math.round((t1 - t0) / RIB));
  for (let k = full ? 0 : 1; k < m; k++) {
    const t = t0 + ((t1 - t0) * k) / m;
    const x = c.x + Math.sin(t) * rMax;
    const z = c.z + Math.cos(t) * rMax;
    b.seg(x, ya, z, x, yb, z);
  }
}

/** A hit sphere or a projectile's radius: three great circles. */
export function sphere(b: LineBuffer, c: Vec3, r: number): void {
  arc(b, c, Z, X, r, 0, TAU);
  arc(b, c, X, Y, r, 0, TAU);
  arc(b, c, Z, Y, r, 0, TAU);
}

/**
 * A vertical hurt capsule standing on `p` (feet), like combat/geometry's HurtCapsule: rings where the
 * domes meet the cylinder, four uprights and two half-circles over each dome. Dashed = invulnerable.
 */
export function capsule(b: LineBuffer, p: Vec3, radius: number, height: number, dashed = false): void {
  const r = Math.min(radius, height / 2);
  const yb = p.y + r;
  const yt = Math.max(yb, p.y + height - r);
  hArc(b, p.x, yb, p.z, r, 0, TAU, STEP, dashed);
  if (yt > yb + EPS) {
    hArc(b, p.x, yt, p.z, r, 0, TAU, STEP, dashed);
    vLine(b, p.x + r, yb, yt, p.z, dashed);
    vLine(b, p.x - r, yb, yt, p.z, dashed);
    vLine(b, p.x, yb, yt, p.z + r, dashed);
    vLine(b, p.x, yb, yt, p.z - r, dashed);
  }
  for (let i = 0; i < 2; i++) {
    at.x = p.x;
    at.y = i === 0 ? yt : yb;
    at.z = p.z;
    const up = i === 0 ? Y : DOWN;
    arc(b, at, X, up, r, 0, Math.PI, STEP, dashed);
    arc(b, at, Z, up, r, 0, Math.PI, STEP, dashed);
  }
}

/** A raised guard's protected front (+-halfDeg around yaw) as a flat fan at height y; `spokes` 0 = just the edges. */
export function guardFan(b: LineBuffer, p: Vec3, y: number, yaw: number, halfDeg: number, r: number, spokes = true): void {
  const t0 = yaw - halfDeg * RAD;
  const t1 = yaw + halfDeg * RAD;
  hArc(b, p.x, y, p.z, r, t0, t1, FINE);
  const m = spokes ? Math.max(2, Math.ceil((t1 - t0) / RIB)) : 1;
  for (let k = 0; k <= m; k++) {
    const t = t0 + ((t1 - t0) * k) / m;
    b.seg(p.x, y, p.z, p.x + Math.sin(t) * r, y, p.z + Math.cos(t) * r);
  }
}

/** Where an owner is drawn relative to its sim position (render interpolation); zero when absent. */
export interface ShapeOffsets {
  actor(id: number, out: Vec3): void;
  shot(id: number, out: Vec3): void;
}

const NO_OFFSETS: ShapeOffsets = {
  actor: zero,
  shot: zero,
};
function zero(_id: number, out: Vec3): void {
  out.x = out.y = out.z = 0;
}
const off: Vec3 = { x: 0, y: 0, z: 0 };

/** Guard fan reach beyond the owner's body, and the shield wall's gap from it (cosmetic: guards are angular only). */
const FAN_REACH = 0.8;
const SHIELD_GAP = 0.25;
/** The perfect-window flash: an outer gold rim this much wider, on alternate 2-frame beats. */
const FLASH_REACH = 1.3;

/**
 * Fills `b` with one step's shapes: hurt capsules (hero cyan, others yellow, invulnerable grey and
 * dashed), guards (hero: blue fan; gold while a perfect guard is possible, flashing an outer rim in
 * 2-frame beats so it pulses yet stays gold in any single frame; enemies: violet shield wall),
 * projectile radii (orange) and active hits last (red, white on the step they connect). Returns the
 * segment count.
 */
export function buildHitboxLines(b: LineBuffer, d: DebugShapes, offsets: ShapeOffsets = NO_OFFSETS): number {
  b.clear();
  for (const h of d.hurt) {
    offsets.actor(h.id, off);
    b.offset(off);
    b.color(h.invuln ? HITBOX_COLORS.invuln : h.id === PLAYER_ID ? HITBOX_COLORS.hero : HITBOX_COLORS.enemy);
    capsule(b, h.pos, h.radius, h.height, h.invuln);
  }
  for (const g of d.guards) {
    const body = bodyOf(d, g.owner);
    const radius = body?.radius ?? 0.5;
    const height = body?.height ?? 2;
    offsets.actor(g.owner, off);
    b.offset(off);
    if (g.owner === PLAYER_ID) {
      const y = g.pos.y + height * 0.55;
      const r = radius + FAN_REACH;
      b.color(g.perfect ? HITBOX_COLORS.perfect : HITBOX_COLORS.guard);
      guardFan(b, g.pos, y, g.yaw, g.halfAngle, r);
      if (g.perfect && ((g.perfectLeft >> 1) & 1) === 1) guardFan(b, g.pos, y, g.yaw, g.halfAngle, r * FLASH_REACH, false);
    } else {
      b.color(HITBOX_COLORS.shield);
      const r = radius + SHIELD_GAP;
      arcSector(b, g.pos, g.yaw, r, r, -g.halfAngle, g.halfAngle, height * 0.1, height * 0.95);
    }
  }
  b.color(HITBOX_COLORS.shot);
  for (const s of d.shots) {
    offsets.shot(s.id, off);
    b.offset(off);
    sphere(b, s.pos, s.r);
  }
  for (const h of d.hits) {
    offsets.actor(h.attacker, off);
    b.offset(off);
    b.color(h.connected ? HITBOX_COLORS.connected : HITBOX_COLORS.hit);
    if (h.kind === "arc") arcSector(b, h.center, h.yaw, h.rMin, h.rMax, h.a0, h.a1, h.y0, h.y1);
    else sphere(b, h.center, h.r);
  }
  return b.count;
}

function bodyOf(d: DebugShapes, id: number): DebugShapes["hurt"][number] | null {
  for (const h of d.hurt) if (h.id === id) return h;
  return null;
}
