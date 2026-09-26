import { heightAt, PILLARS, RUIN_WALLS, STAIRS, TOWER, WALL_WALK } from "./terrain";

/**
 * The one floor API (Opus pass, round 9): "how high is the ground here" and "is this spot inside a
 * wall" for everything that is not the hero's Havok character controller: enemy and dummy bodies,
 * spawns, wells, projectiles, and the view's shadows, rings and decals. Pure math over the same data
 * the Havok colliders are built from (fieldColliders.ts builds its boxes from FIELD_SOLIDS), so the
 * answers agree with what the hero collides with. No Babylon imports: headless combat tests can use it.
 */
export interface Ground {
  /** Base terrain height at (x, z), ignoring walls and ledges (0 on the flat arena). */
  terrainAt(x: number, z: number): number;
  /**
   * The walkable surface under (x, z) for a body whose feet are at `y`: the highest solid top at or
   * below `y + STEP_UP`, else the terrain. Omit `y` for the terrain alone (same as terrainAt).
   */
  floorAt(x: number, z: number, y?: number): number;
  /**
   * Pushes a standing capsule (feet `pos`, `radius`, `height`) out of every solid it overlaps, sideways
   * only, and removes the velocity into the solid. Solids whose top is within STEP_UP of the feet are
   * stood on instead (floorAt), never pushed out of. Returns whether it moved.
   */
  pushOut(pos: MutVec3, radius: number, height: number, vel?: MutVec3): boolean;
  /** The point is under the terrain or inside a solid (projectiles end there). */
  blocked(x: number, y: number, z: number): boolean;
  /** Terrain surface normal at (x, z) (unit, y up). */
  normalAt(x: number, z: number, out: MutVec3): MutVec3;
}

export interface MutVec3 {
  x: number;
  y: number;
  z: number;
}

/** A body walks up (and is not pushed off) anything this much above its feet (a stair step, a kerb). */
export const STEP_UP = 0.6;

export type SolidKind = "wall" | "pillar" | "step" | "walk" | "tower" | "shelf" | "shell" | "roof";

/** A yaw-rotated box: centre (x, z), half extents along its local x / z, vertical span y0..y1 (world). */
export interface Solid {
  readonly kind: SolidKind;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly hx: number;
  readonly hz: number;
  readonly y0: number;
  readonly y1: number;
  /** cos / sin of yaw and the footprint's bounding radius (cheap rejects). */
  readonly c: number;
  readonly s: number;
  readonly r: number;
}

function solid(kind: SolidKind, x: number, z: number, yaw: number, width: number, depth: number, y0: number, y1: number): Solid {
  const hx = width / 2, hz = depth / 2;
  return { kind, x, z, yaw, hx, hz, y0, y1, c: Math.cos(yaw), s: Math.sin(yaw), r: Math.hypot(hx, hz) };
}

/**
 * Where a box standing on the terrain starts: a little under the lowest ground its footprint covers, so
 * no corner of a wall on a slope hangs in the air (the builder used the height at the centre, which left
 * the downhill end of a long wall floating by up to a metre).
 */
export function baseUnder(x: number, z: number, yaw: number, width: number, depth: number): number {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  let lo = Infinity;
  for (const u of [-0.5, 0, 0.5]) {
    for (const v of [-0.5, 0, 0.5]) {
      const lx = u * width, lz = v * depth;
      lo = Math.min(lo, heightAt(x + lx * c + lz * s, z - lx * s + lz * c));
    }
  }
  return lo - 0.15;
}

/** Every static box of the field scene, in world space (bases sunk into the terrain under each one). */
function buildSolids(): Solid[] {
  const out: Solid[] = [];
  for (const w of RUIN_WALLS) {
    const b = baseUnder(w.x, w.z, w.yaw, w.length, w.thick);
    out.push(solid("wall", w.x, w.z, w.yaw, w.length, w.thick, b, b + w.height));
  }
  const rw = RUIN_WALLS[WALL_WALK.wall]!;
  const walkTop = baseUnder(rw.x, rw.z, rw.yaw, rw.length, rw.thick) + rw.height;
  out.push(solid("walk", rw.x, rw.z, rw.yaw, rw.length, WALL_WALK.width, walkTop - 0.02, walkTop - 0.02 + WALL_WALK.thick));
  for (const p of PILLARS) {
    const b = baseUnder(p.x, p.z, 0, p.radius * 2, p.radius * 2);
    // a square box collider under a round visual mesh: cheap and plenty accurate for a 0.55 m pillar
    out.push(solid("pillar", p.x, p.z, 0, p.radius * 2, p.radius * 2, b, b + p.height));
  }
  // the stair climbs to the wall walk: every step measured from the same base so the treads line up
  const stairBase = Math.min(...STAIRS.map((st) => baseUnder(st.x, st.z, st.yaw, st.width, st.depth)));
  for (const st of STAIRS) out.push(solid("step", st.x, st.z, st.yaw, st.width, st.depth, stairBase, stairBase + st.height));
  const t = TOWER;
  const tb = heightAt(t.x, t.z);
  // the shaft sinks into the ground under its whole footprint; the route heights stay relative to its centre
  out.push(solid("tower", t.x, t.z, 0, t.half * 2, t.half * 2, baseUnder(t.x, t.z, 0, t.half * 2, t.half * 2), tb + t.height));
  for (const k of t.blocks) {
    out.push(solid(k.kind, t.x + (k.u0 + k.u1) / 2, t.z + (k.v0 + k.v1) / 2, 0, k.u1 - k.u0, k.v1 - k.v0, tb + k.y0, tb + k.y1));
  }
  const roof = t.half * 2 + t.topOver * 2;
  out.push(solid("roof", t.x, t.z, 0, roof, roof, tb + t.height - t.topThick / 2, tb + t.height + t.topThick / 2));
  return out;
}

export const FIELD_SOLIDS: readonly Solid[] = buildSolids();

/** Local (box) coordinates of a world x/z offset from the box centre: Babylon's rotation.y convention. */
function toLocal(sd: Solid, dx: number, dz: number, out: { x: number; z: number }): void {
  out.x = dx * sd.c - dz * sd.s;
  out.z = dx * sd.s + dz * sd.c;
}

/** Terrain slope (rise per metre) from a central difference. */
export function slopeAt(x: number, z: number, heightFn: (x: number, z: number) => number = heightAt): number {
  const e = 0.6;
  const dx = heightFn(x + e, z) - heightFn(x - e, z);
  const dz = heightFn(x, z + e) - heightFn(x, z - e);
  return Math.hypot(dx, dz) / (2 * e);
}

/** The training arena: a flat floor at y = 0, no solids inside the ring (its wall is the round bound). */
export const FLAT_GROUND: Ground = {
  terrainAt: () => 0,
  floorAt: () => 0,
  pushOut: () => false,
  blocked: (_x, y) => y < 0,
  normalAt: (_x, _z, out) => {
    out.x = 0;
    out.y = 1;
    out.z = 0;
    return out;
  },
};

/** The field: rolling terrain (terrain.ts heightAt) plus the ruins' solids. */
export class FieldGround implements Ground {
  private readonly l = { x: 0, z: 0 };

  constructor(readonly solids: readonly Solid[] = FIELD_SOLIDS) {}

  terrainAt(x: number, z: number): number {
    return heightAt(x, z);
  }

  floorAt(x: number, z: number, y?: number): number {
    let h = heightAt(x, z);
    if (y === undefined) return h;
    const reach = y + STEP_UP;
    for (const sd of this.solids) {
      if (sd.y1 <= h || sd.y1 > reach) continue;
      const dx = x - sd.x, dz = z - sd.z;
      if (dx * dx + dz * dz > sd.r * sd.r) continue;
      toLocal(sd, dx, dz, this.l);
      if (Math.abs(this.l.x) <= sd.hx && Math.abs(this.l.z) <= sd.hz) h = sd.y1;
    }
    return h;
  }

  pushOut(pos: MutVec3, radius: number, height: number, vel?: MutVec3): boolean {
    let moved = false;
    for (const sd of this.solids) {
      if (sd.y1 <= pos.y + STEP_UP || sd.y0 >= pos.y + height) continue; // stood on, or overhead
      const dx = pos.x - sd.x, dz = pos.z - sd.z;
      const reach = sd.r + radius;
      if (dx * dx + dz * dz >= reach * reach) continue;
      const l = this.l;
      toLocal(sd, dx, dz, l);
      const cx = Math.max(-sd.hx, Math.min(sd.hx, l.x));
      const cz = Math.max(-sd.hz, Math.min(sd.hz, l.z));
      let nx = l.x - cx, nz = l.z - cz;
      const d2 = nx * nx + nz * nz;
      if (d2 >= radius * radius) continue;
      let depth: number;
      if (d2 > 1e-10) {
        const d = Math.sqrt(d2);
        nx /= d;
        nz /= d;
        depth = radius - d;
      } else {
        // centre inside the footprint: out through the nearest side
        const px = sd.hx - Math.abs(l.x), pz = sd.hz - Math.abs(l.z);
        if (px < pz) {
          nx = l.x < 0 ? -1 : 1;
          nz = 0;
          depth = px + radius;
        } else {
          nx = 0;
          nz = l.z < 0 ? -1 : 1;
          depth = pz + radius;
        }
      }
      // local normal back to world (inverse of toLocal)
      const wx = nx * sd.c + nz * sd.s, wz = -nx * sd.s + nz * sd.c;
      pos.x += wx * depth;
      pos.z += wz * depth;
      if (vel) {
        const vn = vel.x * wx + vel.z * wz;
        if (vn < 0) {
          vel.x -= vn * wx;
          vel.z -= vn * wz;
        }
      }
      moved = true;
    }
    return moved;
  }

  blocked(x: number, y: number, z: number): boolean {
    if (y < heightAt(x, z)) return true;
    for (const sd of this.solids) {
      if (y < sd.y0 || y > sd.y1) continue;
      const dx = x - sd.x, dz = z - sd.z;
      if (dx * dx + dz * dz > sd.r * sd.r) continue;
      toLocal(sd, dx, dz, this.l);
      if (Math.abs(this.l.x) <= sd.hx && Math.abs(this.l.z) <= sd.hz) return true;
    }
    return false;
  }

  normalAt(x: number, z: number, out: MutVec3): MutVec3 {
    const e = 0.5;
    const gx = (heightAt(x + e, z) - heightAt(x - e, z)) / (2 * e);
    const gz = (heightAt(x, z + e) - heightAt(x, z - e)) / (2 * e);
    const l = Math.hypot(gx, 1, gz);
    out.x = -gx / l;
    out.y = 1 / l;
    out.z = -gz / l;
    return out;
  }
}
