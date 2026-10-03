import {
  BRIDGE, COLONNADE_BEAMS, COURT, courtPieces, clampInsideRim, FIELD_HALF, heightAt, MOON_GATE, PILLARS, RIM, RUIN_WALLS, STAIRS, SWORD, TOWER, WALL_WALK, ZONES,
} from "./terrain";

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
   * The floor under a standing capsule whose round bottom is at `y` (the hero, round 12): the terrain under its
   * axis, or the highest solid top at most SUPPORT_RISE above `y` whose footprint comes within `radius` of the axis
   * (the capsule rests on that edge, as Havok's would). Higher tops are only reached by stepping up onto them.
   */
  supportAt(x: number, z: number, y: number, radius: number): number;
  /**
   * How high above the terrain under its axis a capsule of `radius` rests at (x, z): 0 on flat ground; on a
   * slope its round bottom touches the ground uphill of the axis (r (1 / cos a - 1) on a plane), and at a crease
   * (a ramp's foot) the steeper side lifts it. Terrain only (box tops are flat).
   */
  restLift(x: number, z: number, radius: number): number;
  /**
   * Pushes a standing capsule (feet `pos`, `radius`, `height`) out of every solid it overlaps, sideways
   * only, and removes the velocity into the solid. Solids whose top is within STEP_UP of the feet are
   * stood on instead (floorAt), never pushed out of. `prev` (the body's position a step ago) picks the
   * side it came from, so a fast body cannot tunnel through a thin wall or a zone seal. Returns whether
   * it moved; `impact` then holds the speed it lost into the solid.
   */
  pushOut(pos: MutVec3, radius: number, height: number, vel?: MutVec3, prev?: { x: number; z: number }): boolean;
  /** Speed (m/s) the last pushOut removed into a solid (0 when it did not hit one), and whether that was a zone seal. */
  readonly impact: number;
  readonly impactSeal: boolean;
  /** The point is under the terrain or inside a solid (projectiles end there). */
  blocked(x: number, y: number, z: number): boolean;
  /** Terrain surface normal at (x, z) (unit, y up). */
  normalAt(x: number, z: number, out: MutVec3): MutVec3;
  /** Moves (x, z) inside the play area, `margin` m from its edge (the field's rim cliffs; the arena has its own round bound). */
  clampIn(pos: { x: number; z: number }, margin: number): boolean;
}

export interface MutVec3 {
  x: number;
  y: number;
  z: number;
}

/** A body walks up (and is not pushed off) anything this much above its feet (a stair step, a kerb). */
export const STEP_UP = 0.6;
/** Ground.supportAt: a solid top this far above a capsule's bottom still holds it up (a lip its round bottom rode onto). */
export const SUPPORT_RISE = 0.1;

export type SolidKind =
  | "wall" | "pillar" | "step" | "walk" | "tower" | "shelf" | "shell" | "roof"
  | "court" | "lintel" | "seal" | "cliff" | "blade" | "guard" | "grip" | "pommel" | "ring" | "deck" | "pier" | "rail" | "beam";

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
  /**
   * A fence (rim cliffs, courtyard walls): bodies that are not on Havok (enemies, thrown bodies) treat it
   * as infinitely tall, so a knockback or a sky toss never carries one over it; projectiles and the
   * hero still see its real height.
   */
  readonly fence?: boolean;
  /** A zone seal (index into FIELD_SEALS): solid only while its FieldGround says it is closed. */
  readonly seal?: number;
}

/** A zone seal: its box, the zone and opening it closes, which way is into the courtyard, gate or rubble. */
export interface SealSolid extends Solid {
  readonly seal: number;
  readonly zone: number;
  readonly opening: number;
  readonly inX: number;
  readonly inZ: number;
  readonly sealKind: "gate" | "rubble";
}

function solid(kind: SolidKind, x: number, z: number, yaw: number, width: number, depth: number, y0: number, y1: number, fence = false): Solid {
  const hx = width / 2, hz = depth / 2;
  const sd: Solid = { kind, x, z, yaw, hx, hz, y0, y1, c: Math.cos(yaw), s: Math.sin(yaw), r: Math.hypot(hx, hz) };
  return fence ? { ...sd, fence } : sd;
}

/**
 * Where a box standing on the terrain starts: a little under the lowest ground its footprint covers, so
 * no corner of a wall on a slope hangs in the air (the builder used the height at the centre, which left
 * the downhill end of a long wall floating by up to a metre).
 */
export function baseUnder(x: number, z: number, yaw: number, width: number, depth: number): number {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  let lo = Infinity;
  const nu = Math.max(2, Math.ceil(width / 3)), nv = Math.max(2, Math.ceil(depth / 3));
  for (let a = 0; a <= nu; a++) {
    for (let b = 0; b <= nv; b++) {
      const lx = (a / nu - 0.5) * width, lz = (b / nv - 0.5) * depth;
      lo = Math.min(lo, heightAt(x + lx * c + lz * s, z - lx * s + lz * c));
    }
  }
  return lo - 0.15;
}

/** Local offset (u along the yaw's x axis, v along its z axis) from (x, z) back to world. */
function worldOf(x: number, z: number, yaw: number, u: number, v: number): [number, number] {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return [x + u * c + v * s, z - u * s + v * c];
}

/** Rim cliff thickness (m, outward from the rim edge) and collider height: no jump or kick chain gets over it. */
export const CLIFF = { thick: 6, height: 200 };

/** Every static box of the field scene, in world space (bases sunk into the terrain under each one), and the zone seals. */
function buildSolids(): { solids: Solid[]; seals: SealSolid[] } {
  const out: Solid[] = [];
  const seals: SealSolid[] = [];
  for (const w of RUIN_WALLS) {
    const b = baseUnder(w.x, w.z, w.yaw, w.length, w.thick);
    out.push(solid("wall", w.x, w.z, w.yaw, w.length, w.thick, b, b + w.height));
  }
  const rw = RUIN_WALLS[WALL_WALK.wall]!;
  const walkTop = baseUnder(rw.x, rw.z, rw.yaw, rw.length, rw.thick) + rw.height;
  out.push(solid("walk", rw.x, rw.z, rw.yaw, rw.length, WALL_WALK.width, walkTop - 0.02, walkTop - 0.02 + WALL_WALK.thick));
  const pillarTop: number[] = [];
  for (const p of PILLARS) {
    const b = baseUnder(p.x, p.z, 0, p.radius * 2, p.radius * 2);
    // a square box collider under a round visual mesh: cheap and plenty accurate for a 0.55 m pillar
    out.push(solid("pillar", p.x, p.z, 0, p.radius * 2, p.radius * 2, b, b + p.height));
    pillarTop.push(b + p.height);
  }
  // architraves resting on the column capitals (the tallest column of the span sets the level)
  for (const bm of COLONNADE_BEAMS) {
    const cols = PILLARS.map((p, i) => ({ p, i })).filter((e) => e.p.x === bm.x);
    const z0 = cols[bm.from]!.p.z, z1 = cols[bm.to]!.p.z;
    const top = Math.max(...cols.slice(bm.from, bm.to + 1).map((e) => pillarTop[e.i]!)) + 0.5;
    out.push(solid("beam", bm.x, (z0 + z1) / 2, 0, 1.1, Math.abs(z1 - z0) + 1.3, top - 0.55, top));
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

  // the Giant Sword: blade, crossguard, grip, pommel stacked on the mound
  {
    const S = SWORD, sb = heightAt(S.x, S.z);
    let y = sb + S.blade.h;
    out.push(solid("blade", S.x, S.z, S.yaw, S.blade.w, S.blade.d, baseUnder(S.x, S.z, S.yaw, S.blade.w, S.blade.d) - 0.8, y));
    out.push(solid("guard", S.x, S.z, S.yaw, S.guard.w, S.guard.d, y, y + S.guard.h));
    y += S.guard.h;
    out.push(solid("grip", S.x, S.z, S.yaw, S.grip.w, S.grip.w, y, y + S.grip.h));
    y += S.grip.h;
    out.push(solid("pommel", S.x, S.z, S.yaw, S.pommel.w, S.pommel.w, y, y + S.pommel.h));
  }

  // the Moon Gate: the ring as stepped rows, each row only where the ring covers its whole height
  {
    const G = MOON_GATE, gb = heightAt(G.x, G.z) - 0.1;
    const cy = gb + G.lift, ro = G.R + G.tube, ri = G.R - G.tube;
    for (let ya = gb; ya < cy + ro - 0.3; ya += G.row) {
      const yb = Math.min(ya + G.row, cy + ro);
      const far = Math.max(Math.abs(ya - cy), Math.abs(yb - cy)), near = ya <= cy && yb >= cy ? 0 : Math.min(Math.abs(ya - cy), Math.abs(yb - cy));
      if (far >= ro) {
        // the keystone: up to 0.3 m under the ring's crown, as wide as the ring is at that height
        const top = cy + ro - 0.3;
        if (top > ya + 0.1) out.push(solid("ring", G.x, G.z, 0, 2 * Math.sqrt(ro * ro - (ro - 0.3) * (ro - 0.3)), G.depth, ya, top));
        break;
      }
      const xo = Math.sqrt(ro * ro - far * far);
      const xi = near < ri ? Math.sqrt(ri * ri - near * near) : 0;
      if (xi <= 0.05) out.push(solid("ring", G.x, G.z, 0, xo * 2, G.depth, ya, yb));
      else if (xo - xi > 0.25) {
        for (const sgn of [-1, 1]) out.push(solid("ring", G.x + sgn * (xo + xi) / 2, G.z, 0, xo - xi, G.depth, ya, yb));
      }
    }
  }

  // the broken bridge: two deck spans on piers, parapet rails along both edges
  {
    const B = BRIDGE;
    B.spans.forEach((sp, i) => {
      const outer = i === 0 ? sp.z0 : sp.z1;
      const top = heightAt(B.x, outer) + B.rise;
      const zc = (sp.z0 + sp.z1) / 2, len = Math.abs(sp.z0 - sp.z1);
      out.push(solid("deck", B.x, zc, 0, B.width, len, top - B.thick, top));
      for (const side of [-1, 1]) out.push(solid("rail", B.x + side * (B.width / 2 - B.rail.thick / 2), zc, 0, B.rail.thick, len, top, top + B.rail.h));
      const pz = B.piers[i]!;
      out.push(solid("pier", B.x, pz, 0, B.width - 0.6, 1.4, baseUnder(B.x, pz, 0, B.width - 0.6, 1.4), top - B.thick));
    });
  }

  // the courtyards: walls and lintels are fences; the seals exist from the start but stay off until a wave
  ZONES.forEach((_z, zi) => {
    const pieces = courtPieces(zi);
    const base = Math.min(...pieces.map((p) => baseUnder(p.x, p.z, p.yaw, p.length, p.thick)));
    for (const p of pieces) {
      if (p.part === "wall") out.push(solid("court", p.x, p.z, p.yaw, p.length, p.thick, base, base + p.height, true));
      else if (p.part === "lintel") out.push(solid("lintel", p.x, p.z, p.yaw, p.length, p.thick, base + COURT.doorHeight, base + p.height, true));
      else {
        const sd = solid("seal", p.x, p.z, p.yaw, p.length, p.thick, base, base + p.height, true);
        const seal: SealSolid = { ...sd, seal: seals.length, zone: zi, opening: p.opening!, inX: p.inX!, inZ: p.inZ!, sealKind: p.seal! };
        seals.push(seal);
        out.push(seal);
      }
    }
  });

  // the rim: one tall cliff box per edge, its inner face on the edge (ends overlap at the corners)
  for (let i = 0; i < RIM.length; i++) {
    const [ax, az] = RIM[i]!, [bx, bz] = RIM[(i + 1) % RIM.length]!;
    const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz);
    const yaw = Math.atan2(-dz, dx);
    // outward = away from the origin side of the edge
    let ox = dz / len, oz = -dx / len;
    if (ox * (ax + bx) + oz * (az + bz) < 0) {
      ox = -ox;
      oz = -oz;
    }
    const cx = (ax + bx) / 2 + ox * (CLIFF.thick / 2), cz = (az + bz) / 2 + oz * (CLIFF.thick / 2);
    const b = baseUnder(cx, cz, yaw, len + CLIFF.thick, CLIFF.thick) - 3;
    out.push(solid("cliff", cx, cz, yaw, len + CLIFF.thick, CLIFF.thick, b, b + CLIFF.height, true));
  }
  return { solids: out, seals };
}

const BUILT = buildSolids();
export const FIELD_SOLIDS: readonly Solid[] = BUILT.solids;
/** The zone seals, by index (Solid.seal); `zone` / `opening` say which courtyard doorway each one closes. */
export const FIELD_SEALS: readonly SealSolid[] = BUILT.seals;

/** Local (box) coordinates of a world x/z offset from the box centre: Babylon's rotation.y convention. */
function toLocal(sd: Solid, dx: number, dz: number, out: { x: number; z: number }): void {
  out.x = dx * sd.c - dz * sd.s;
  out.z = dx * sd.s + dz * sd.c;
}

/** restLift's samples: 12 directions on three rings (shares of the radius) round the axis. */
const LIFT_RINGS = [0.35, 0.6, 0.8] as const;
const LIFT_DIRS = Array.from({ length: 12 }, (_, k) => [Math.cos((k * Math.PI) / 6), Math.sin((k * Math.PI) / 6)] as const);

/**
 * How high above the ground under its axis a sphere-bottomed capsule of `radius` rests at (x, z) (Ground.restLift):
 * the ground at distance d from the axis must stay under the sphere, which there is r - sqrt(r^2 - d^2) above its
 * lowest point. Sampled (36 points); exact on a plane to ~1 cm. 0 on flat ground (exactly).
 */
export function capsuleLift(heightFn: (x: number, z: number) => number, x: number, z: number, radius: number): number {
  const h0 = heightFn(x, z);
  let lift = 0;
  for (const f of LIFT_RINGS) {
    const d = radius * f;
    const drop = Math.sqrt(radius * radius - d * d) - radius;
    for (const [c, s] of LIFT_DIRS) {
      const v = heightFn(x + c * d, z + s * d) - h0 + drop;
      if (v > lift) lift = v;
    }
  }
  return lift;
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
  impact: 0,
  impactSeal: false,
  terrainAt: () => 0,
  floorAt: () => 0,
  supportAt: () => 0,
  restLift: () => 0,
  pushOut: () => false,
  blocked: (_x, y) => y < 0,
  normalAt: (_x, _z, out) => {
    out.x = 0;
    out.y = 1;
    out.z = 0;
    return out;
  },
  clampIn: () => false,
};

/**
 * Spatial hash for the solids (8 m cells over the field square): a query only walks the solids whose
 * footprint (plus GRID_PAD, more than any body radius) touches its cell. ~200 solids, 30-60 bodies a step.
 */
const CELL = 8;
const GRID_ORIGIN = -FIELD_HALF - 8;
const GRID_N = Math.ceil((FIELD_HALF * 2 + 16) / CELL);
const GRID_PAD = 1.6;
const EMPTY: readonly Solid[] = [];

function buildGrid(solids: readonly Solid[], pad = GRID_PAD): Solid[][] {
  const cells: Solid[][] = Array.from({ length: GRID_N * GRID_N }, () => []);
  for (const sd of solids) {
    const r = sd.r + pad;
    const i0 = Math.max(0, Math.floor((sd.x - r - GRID_ORIGIN) / CELL)), i1 = Math.min(GRID_N - 1, Math.floor((sd.x + r - GRID_ORIGIN) / CELL));
    const j0 = Math.max(0, Math.floor((sd.z - r - GRID_ORIGIN) / CELL)), j1 = Math.min(GRID_N - 1, Math.floor((sd.z + r - GRID_ORIGIN) / CELL));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) cells[j * GRID_N + i]!.push(sd);
  }
  return cells;
}
const DEFAULT_GRID = buildGrid(FIELD_SOLIDS);

/** The field: the authored terrain (terrain.ts heightAt) plus the ruins', landmarks' and rim's solids, and the zone seals. */
export class FieldGround implements Ground {
  private readonly l = { x: 0, z: 0 };
  private readonly pl = { x: 0, z: 0 };
  private readonly grid: Solid[][];
  /** Per seal (FIELD_SEALS index): closed = solid. Per instance, so parallel worlds (tests) never share it. */
  readonly sealOn: boolean[] = FIELD_SEALS.map(() => false);
  impact = 0;
  impactSeal = false;

  constructor(readonly solids: readonly Solid[] = FIELD_SOLIDS, pad = GRID_PAD) {
    this.grid = solids === FIELD_SOLIDS && pad === GRID_PAD ? DEFAULT_GRID : buildGrid(solids, pad);
  }

  /** The solids near (x, z) (always including every one whose footprint is within GRID_PAD of it). */
  near(x: number, z: number): readonly Solid[] {
    const i = Math.floor((x - GRID_ORIGIN) / CELL), j = Math.floor((z - GRID_ORIGIN) / CELL);
    if (i < 0 || j < 0 || i >= GRID_N || j >= GRID_N) return EMPTY;
    return this.grid[j * GRID_N + i]!;
  }

  /** A seal box is solid (closed) now; every other solid always is. */
  on(sd: Solid): boolean {
    return sd.seal === undefined || this.sealOn[sd.seal] === true;
  }

  setSeal(i: number, closed: boolean): void {
    this.sealOn[i] = closed;
  }

  terrainAt(x: number, z: number): number {
    return heightAt(x, z);
  }

  floorAt(x: number, z: number, y?: number): number {
    let h = heightAt(x, z);
    if (y === undefined) return h;
    const reach = y + STEP_UP;
    for (const sd of this.near(x, z)) {
      if (sd.y1 <= h || sd.y1 > reach || !this.on(sd)) continue;
      const dx = x - sd.x, dz = z - sd.z;
      if (dx * dx + dz * dz > sd.r * sd.r) continue;
      toLocal(sd, dx, dz, this.l);
      if (Math.abs(this.l.x) <= sd.hx && Math.abs(this.l.z) <= sd.hz) h = sd.y1;
    }
    return h;
  }

  supportAt(x: number, z: number, y: number, radius: number): number {
    let h = heightAt(x, z);
    const reach = y + SUPPORT_RISE;
    for (const sd of this.near(x, z)) {
      if (sd.y1 <= h || sd.y1 > reach || !this.on(sd)) continue;
      const dx = x - sd.x, dz = z - sd.z;
      const rr = sd.r + radius;
      if (dx * dx + dz * dz > rr * rr) continue;
      toLocal(sd, dx, dz, this.l);
      const ox = Math.max(0, Math.abs(this.l.x) - sd.hx), oz = Math.max(0, Math.abs(this.l.z) - sd.hz);
      if (ox * ox + oz * oz <= radius * radius) h = sd.y1;
    }
    return h;
  }

  restLift(x: number, z: number, radius: number): number {
    return capsuleLift(heightAt, x, z, radius);
  }

  pushOut(pos: MutVec3, radius: number, height: number, vel?: MutVec3, prev?: { x: number; z: number }): boolean {
    let moved = false;
    this.impact = 0;
    this.impactSeal = false;
    for (const sd of this.near(pos.x, pos.z)) {
      if (!sd.fence && sd.y1 <= pos.y + STEP_UP) continue; // stood on
      if (sd.y0 >= pos.y + height || !this.on(sd)) continue; // overhead, or an open seal
      const dx = pos.x - sd.x, dz = pos.z - sd.z;
      const reach = sd.r + radius;
      if (dx * dx + dz * dz >= reach * reach) continue;
      const l = this.l;
      toLocal(sd, dx, dz, l);
      if (Math.abs(l.x) >= sd.hx + radius || Math.abs(l.z) >= sd.hz + radius) continue;
      // came from the far side of a thin box in one step (a thrown body, a fast slide): back out the way it came
      let nx = 0, nz = 0, depth = -1;
      if (prev) {
        const pl = this.pl;
        toLocal(sd, prev.x - sd.x, prev.z - sd.z, pl);
        if (Math.abs(pl.z) >= sd.hz && Math.sign(pl.z) !== Math.sign(l.z) && Math.abs(l.x) < sd.hx) {
          nz = Math.sign(pl.z);
          depth = sd.hz + radius + Math.abs(l.z);
        } else if (Math.abs(pl.x) >= sd.hx && Math.sign(pl.x) !== Math.sign(l.x) && Math.abs(l.z) < sd.hz) {
          nx = Math.sign(pl.x);
          depth = sd.hx + radius + Math.abs(l.x);
        }
      }
      if (depth < 0) {
        const cx = Math.max(-sd.hx, Math.min(sd.hx, l.x));
        const cz = Math.max(-sd.hz, Math.min(sd.hz, l.z));
        nx = l.x - cx;
        nz = l.z - cz;
        const d2 = nx * nx + nz * nz;
        if (d2 >= radius * radius) continue;
        if (d2 > 1e-10) {
          const d = Math.sqrt(d2);
          nx /= d;
          nz /= d;
          depth = radius - d;
        } else {
          // centre inside the footprint: out through the side it came from, else the nearest side
          const pl = this.pl;
          const px = sd.hx - Math.abs(l.x), pz = sd.hz - Math.abs(l.z);
          let alongX = px < pz;
          if (prev) {
            toLocal(sd, prev.x - sd.x, prev.z - sd.z, pl);
            if (Math.abs(pl.x) >= sd.hx) alongX = true;
            else if (Math.abs(pl.z) >= sd.hz) alongX = false;
          }
          if (alongX) {
            nx = (prev ? pl.x : l.x) < 0 ? -1 : 1;
            nz = 0;
            depth = sd.hx - nx * l.x + radius;
          } else {
            nx = 0;
            nz = (prev ? pl.z : l.z) < 0 ? -1 : 1;
            depth = sd.hz - nz * l.z + radius;
          }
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
          if (-vn > this.impact) {
            this.impact = -vn;
            this.impactSeal = sd.seal !== undefined;
          }
        }
      }
      moved = true;
    }
    return moved;
  }

  blocked(x: number, y: number, z: number): boolean {
    if (y < heightAt(x, z)) return true;
    for (const sd of this.near(x, z)) {
      if (y < sd.y0 || y > sd.y1 || !this.on(sd)) continue;
      const dx = x - sd.x, dz = z - sd.z;
      if (dx * dx + dz * dz > sd.r * sd.r) continue;
      toLocal(sd, dx, dz, this.l);
      if (Math.abs(this.l.x) <= sd.hx && Math.abs(this.l.z) <= sd.hz) return true;
    }
    return false;
  }

  /**
   * A capsule (feet `y`, `radius`, `height`) overlaps the box's footprint (plus the radius) and its height
   * span: a seal about to close checks its doorway is clear with this.
   */
  overlaps(sd: Solid, x: number, y: number, z: number, radius: number, height: number): boolean {
    if (y >= sd.y1 || y + height <= sd.y0) return false;
    toLocal(sd, x - sd.x, z - sd.z, this.l);
    return Math.abs(this.l.x) < sd.hx + radius && Math.abs(this.l.z) < sd.hz + radius;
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

  clampIn(pos: { x: number; z: number }, margin: number): boolean {
    return clampInsideRim(pos, margin);
  }
}

/** Where a seal's box sits across its doorway, in world x / z, for `u` along it and `v` into the courtyard (the view's gate and rubble). */
export function sealPoint(sd: SealSolid, u: number, v: number): [number, number] {
  const [x, z] = worldOf(sd.x, sd.z, sd.yaw, u, 0);
  return [x + sd.inX * v, z + sd.inZ * v];
}
