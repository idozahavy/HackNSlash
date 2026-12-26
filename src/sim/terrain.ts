import { Rng } from "../core/rng";

/**
 * Field scene layout data (round 11: a hand-made map with landmarks, decision "Round 11 / Free-roam
 * field"). Pure math and authored tables, no Babylon imports, so the sim, the view and headless tests
 * all read the exact same numbers.
 *
 * The ground is authored as a few shapes (plateau hills, one dry river valley, flattened pads under the
 * ruins and landmarks, a rim of cliffs) evaluated once into a 1 m height grid at module load;
 * `heightAt` interpolates that grid over the same two triangles per cell the Havok terrain collider is
 * built from (sim/fieldColliders.ts), so the floor API and the hero's physics agree exactly.
 *
 * Map sketch (x east, z north; spawn S faces south down the colonnade avenue):
 *
 *                      [Moon Gate]  (north ridge)
 *        hollow              moonward             highcourt
 *     rampart+stair      S     [Giant Sword]
 *  riverside  wellspring  |colonnade        [Tower] on the Tower Rise
 *   ~~~~~~~~~ dry river valley ~~~~[broken bridge]~~~~~~~~~~  towerfoot
 *        sunken              crossing
 *                 (cliffs all round the rim)
 */

/** The field is a 200x200 m square centered on the origin (the terrain collider covers all of it). */
export const FIELD_SIZE = 200;
export const FIELD_HALF = FIELD_SIZE / 2;
/**
 * Last-resort circular bound (m from the origin) for bodies that are not on Havok: well outside the rim
 * cliffs, which are the real edge (solids in sim/ground.ts). Only a body tunnelling through a cliff could
 * ever reach it.
 */
export const FIELD_BOUNDS = 97;

const smooth = (a: number, b: number, v: number): number => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// ------------------------------------------------------------------------------------------ shapes

/** A plateau hill: height `h` inside `top` (share of its radii), easing to 0 at the ellipse (rx, rz). */
export interface HillDef {
  x: number;
  z: number;
  rx: number;
  rz: number;
  yaw: number;
  top: number;
  h: number;
}

/** A flattened pad (under a courtyard or a landmark): the ground eases to one level across a rectangle. */
export interface PadDef {
  x: number;
  z: number;
  yaw: number;
  hx: number;
  hz: number;
  /** Width of the ease from the pad level back to the natural ground (m). */
  blend: number;
  /** Pad level; omitted = the natural ground height at its centre. */
  h?: number;
}

/**
 * Plateau hills. The Tower Rise (east of spawn) is the one the round 9 slope tests stand on: it climbs
 * ~0.2 m per m toward +x round (20..28, 3).
 */
export const HILLS: readonly HillDef[] = [
  { x: 60, z: 4, rx: 48, rz: 34, yaw: 0, top: 0.35, h: 5 }, // the Tower Rise
  { x: 0, z: 94, rx: 62, rz: 26, yaw: 0, top: 0.4, h: 7 }, // the north ridge (Moon Gate)
  { x: 50, z: 46, rx: 17, rz: 16, yaw: 0.4, top: 0.55, h: 3 }, // highcourt hill
  { x: -28, z: 36, rx: 16, rz: 17, yaw: 0, top: 0.5, h: 2.4 }, // rampart hill
  { x: 24, z: 32, rx: 11, rz: 11, yaw: 0, top: 0.25, h: 2.2 }, // the Giant Sword's mound
  { x: -74, z: 30, rx: 20, rz: 16, yaw: 0.5, top: 0.3, h: 4 }, // west highland
  { x: -40, z: 8, rx: 13, rz: 11, yaw: 0.3, top: 0.2, h: 1.6 },
  { x: 30, z: -30, rx: 15, rz: 12, yaw: -0.4, top: 0.2, h: 1.8 },
  { x: 76, z: -52, rx: 14, rz: 10, yaw: 0.6, top: 0.3, h: 3 },
  { x: -62, z: -58, rx: 14, rz: 12, yaw: 0, top: 0.3, h: 2.5 },
];

/** The dry river valley: a flat sandy bed `half` m either side of its line, banks easing out over `bank` m. */
export const VALLEY = {
  points: [[-104, -20], [-70, -30], [-40, -40], [-12, -46], [12, -51], [36, -61], [62, -58], [104, -48]] as readonly (readonly [number, number])[],
  half: 4.5,
  bank: 6.5,
  /** Bed level (world y). */
  bed: -2.2,
};

/** A gorge under the broken bridge (x 0): the valley bed drops `extra` m deeper within `half` m of it, easing out over `blend`. */
export const GORGE = { x: 0, half: 7, blend: 9, extra: 4.2 };

/**
 * The rim: a closed ring of cliffs round the play area (radius per 10 degrees, starting north and turning
 * toward +x). Cliff solids stand on its edges (sim/ground.ts); outside it the ground climbs into mountains.
 */
const RIM_RADII = [90, 89, 91, 92, 91, 90, 89, 89, 91, 92, 91, 89, 88, 88, 90, 92, 92, 91, 90, 90, 89, 90, 92, 91, 90, 89, 89, 91, 92, 91, 90, 89, 88, 89, 90, 91];
export const RIM: readonly (readonly [number, number])[] = RIM_RADII.map((r, i) => {
  const a = (i / RIM_RADII.length) * Math.PI * 2;
  return [Math.sin(a) * r, Math.cos(a) * r] as const;
});
/** Outside the rim the mountains climb over this distance (m); farther out the height no longer depends on the rim. */
export const RIM_RISE = 45;
/** Past this distance from the centre every point is over RIM_RISE outside the rim: `designHeight(x, z, -RIM_RISE)` is exact there. */
export const RIM_FAR = Math.max(...RIM_RADII) + RIM_RISE;

/** Distance from (x, z) to segment a-b, and the segment parameter of the closest point. */
function segDist(x: number, z: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax, dz = bz - az;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
}

/** Signed distance to the rim edge: positive inside the play area, negative outside. */
export function rimDistance(x: number, z: number): number {
  let best = Infinity;
  let inside = false;
  for (let i = 0, j = RIM.length - 1; i < RIM.length; j = i++) {
    const [ax, az] = RIM[j]!, [bx, bz] = RIM[i]!;
    best = Math.min(best, segDist(x, z, ax, az, bx, bz));
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
  }
  return inside ? best : -best;
}

/**
 * Moves (x, z) inside the rim, at least `margin` m from its edge (spawns, warps). Returns whether it moved.
 * The rim is nearly round, so a push toward the origin is a good enough "inward".
 */
export function clampInsideRim(pos: { x: number; z: number }, margin: number): boolean {
  const d = rimDistance(pos.x, pos.z);
  if (d >= margin) return false;
  const r = Math.hypot(pos.x, pos.z) || 1;
  const k = Math.max(0, (r - (margin - d) - 0.05) / r);
  pos.x *= k;
  pos.z *= k;
  return true;
}

function hillHeight(x: number, z: number): number {
  let h = 0;
  for (const hl of HILLS) {
    const dx = x - hl.x, dz = z - hl.z;
    const c = Math.cos(hl.yaw), s = Math.sin(hl.yaw);
    const lx = (dx * c - dz * s) / hl.rx, lz = (dx * s + dz * c) / hl.rz;
    const d = Math.hypot(lx, lz);
    if (d >= 1) continue;
    h = Math.max(h, hl.h * (d <= hl.top ? 1 : smooth(0, 1, (1 - d) / (1 - hl.top))));
  }
  return h;
}

/** Distance to the valley's line. */
function valleyDist(x: number, z: number): number {
  const p = VALLEY.points;
  let best = Infinity;
  for (let i = 0; i + 1 < p.length; i++) best = Math.min(best, segDist(x, z, p[i]![0], p[i]![1], p[i + 1]![0], p[i + 1]![1]));
  return best;
}

/** How much of the valley's carve applies at (x, z): 1 on the bed, easing to 0 at the top of the banks. */
export function valleyWeight(x: number, z: number): number {
  return 1 - smooth(VALLEY.half, VALLEY.half + VALLEY.bank, valleyDist(x, z));
}

/** Ground before pads: a gentle authored roll (+-0.3 m, so open ground is not dead flat), hills, the valley. `rim` = rimDistance(x, z). */
function baseHeight(x: number, z: number, rim = rimDistance(x, z)): number {
  const roll = 0.22 * Math.sin(x * 0.11 + 0.7) * Math.sin(z * 0.09 - 1.1) + 0.12 * Math.sin((x - z) * 0.05);
  const w = valleyWeight(x, z);
  // the gorge: under the broken bridge the bed drops GORGE.extra deeper, easing out along the valley
  const gorge = GORGE.extra * (1 - smooth(GORGE.half, GORGE.half + GORGE.blend, Math.abs(x - GORGE.x)));
  let h = (roll + hillHeight(x, z)) * (1 - w) + (VALLEY.bed - gorge) * w;
  // a scree rise at the cliff foot (pads, applied after, flatten it where a courtyard comes close)
  if (rim > 0) h += 1.4 * (1 - smooth(0, 8, rim));
  return h;
}

function padWeight(p: PadDef, x: number, z: number): number {
  const dx = x - p.x, dz = z - p.z;
  const c = Math.cos(p.yaw), s = Math.sin(p.yaw);
  const ox = Math.abs(dx * c - dz * s) - p.hx, oz = Math.abs(dx * s + dz * c) - p.hz;
  const out = Math.hypot(Math.max(0, ox), Math.max(0, oz));
  return 1 - smooth(0, p.blend, out);
}

/** Base shapes and pads (no doorway ramps): what a ramp's far end meets. */
function padHeight(x: number, z: number, rim = rimDistance(x, z)): number {
  let h = baseHeight(x, z, rim);
  for (let i = 0; i < PADS.length; i++) {
    const w = padWeight(PADS[i]!, x, z);
    if (w > 0) h += (PAD_LEVEL[i]! - h) * w;
  }
  return h;
}

/**
 * The authored ground at any (x, z), including outside the grid (the view's far terrain): base shapes,
 * pads, the doorway ramps, and the rim (a scree rise at the cliff foot inside, mountains outside). The sim
 * reads `heightAt` (the grid) instead: this function is the source the grid is sampled from. `rim` is
 * rimDistance(x, z): a caller that already has it passes it on (it is the costly part of a sample).
 */
export function designHeight(x: number, z: number, rim = rimDistance(x, z)): number {
  let h = padHeight(x, z, rim);
  for (const r of RAMP_SHAPES) {
    const rx = x - r.sx, rz = z - r.sz;
    const t = rx * r.ox + rz * r.oz;
    if (t < 0 || t > r.length + r.blend) continue;
    const w = (1 - smooth(r.half, r.half + r.blend, Math.abs(rz * r.ox - rx * r.oz))) * (1 - smooth(r.length, r.length + r.blend, t));
    if (w > 0) h += (r.from + (r.to - r.from) * Math.min(1, t / r.length) - h) * w;
  }
  // outside the rim (behind the cliffs): the ground climbs into mountains
  if (rim < 0) h += 24 * smooth(0, 14, -rim) + 10 * smooth(14, RIM_RISE, -rim);
  return h;
}

// ------------------------------------------------------------------------------------------ layout

export interface WallSeg {
  /** Center in world x/z; the base comes from the terrain under it at build time. */
  x: number;
  z: number;
  /** Yaw (radians): the wall's long axis after rotation. */
  yaw: number;
  length: number;
  height: number;
  thick: number;
}

export interface PillarDef {
  x: number;
  z: number;
  height: number;
  radius: number;
}

export interface StepDef {
  x: number;
  z: number;
  yaw: number;
  width: number;
  height: number;
  depth: number;
}

/** A box on the tower, relative to the tower's centre and base: `u` / `v` are x / z offsets (m). */
export interface TowerBlock {
  /** What it is on the climb (the view dresses each kind differently). */
  kind: "shelf" | "shell";
  u0: number;
  u1: number;
  v0: number;
  v1: number;
  /** Bottom and top above the tower's base (m). */
  y0: number;
  y1: number;
}

export interface TowerDef {
  x: number;
  z: number;
  /** Half-width of the square shaft. */
  half: number;
  height: number;
  /** The roof slab: overhang past the shaft (m) and thickness (its top is height + thick / 2). */
  topOver: number;
  topThick: number;
  /** The climbing route's boxes (shelves to grab, the broken outer shell that forms the kick chimney). */
  blocks: TowerBlock[];
}

/**
 * Free-standing ruined walls. The first five are the movement practice pieces near spawn (tests and
 * screens use them by index): two wall-kick corridors, a low ledge wall; then the rampart (a wall walk on
 * top, a stair up its west side) and broken walls dressing the paths.
 */
export const RUIN_WALLS: WallSeg[] = [
  // 0, 1: wall-kick corridor east of spawn: two facing panels ~2.6 m apart
  { x: 6, z: 6, yaw: Math.PI / 2, length: 7, height: 5, thick: 0.5 },
  { x: 8.6, z: 5.4, yaw: Math.PI / 2, length: 6.2, height: 5.8, thick: 0.5 },
  // 2, 3: a second, shorter corridor west of the colonnade avenue
  { x: -12, z: -8, yaw: 0, length: 6, height: 4.4, thick: 0.5 },
  { x: -12, z: -5.2, yaw: 0, length: 6, height: 4.4, thick: 0.5 },
  // 4: a low wall for ledge grab practice
  { x: -14, z: 8, yaw: 0.3, length: 7, height: 2.3, thick: 0.6 },
  // 5: the rampart on its hill: tall, a stair up to the wall walk on top (STAIRS, WALL_WALK)
  { x: -26, z: 34, yaw: Math.PI / 2, length: 16, height: 4.8, thick: 0.8 },
  // 6, 7: the rampart's broken return walls
  { x: -30.2, z: 42.1, yaw: 0, length: 8, height: 3.6, thick: 0.8 },
  { x: -21.5, z: 26.4, yaw: 0, length: 6, height: 2.8, thick: 0.8 },
  // 8-10: broken walls on the Tower Rise path and the sword mound
  { x: 38, z: 14, yaw: 0.5, length: 9, height: 4.2, thick: 0.7 },
  { x: 44, z: -6, yaw: -0.3, length: 7, height: 3.2, thick: 0.7 },
  { x: 16, z: 22, yaw: 1.1, length: 6, height: 2.6, thick: 0.6 },
  // 11, 12: a broken arch west of spawn (two piers, the lintel is gone)
  { x: -22, z: 4, yaw: 0.1, length: 3, height: 5.2, thick: 0.9 },
  { x: -22, z: 12, yaw: 0.1, length: 3, height: 5.2, thick: 0.9 },
];

/**
 * The colonnade avenue: two rows of columns from spawn south to the bridge. Some are broken short (their
 * tops are platforms to jump between); architraves (COLONNADE_BEAMS) still span a few pairs.
 */
const COLUMN_Z = [-14, -19, -24, -29, -34];
const COLUMN_H = [[5.4, 5.4], [5.4, 3.1], [2.4, 5.4], [5.4, 5.4], [3.6, 5.4]];
export const PILLARS: PillarDef[] = COLUMN_Z.flatMap((z, k) => [
  { x: -4.2, z, height: COLUMN_H[k]![0]!, radius: 0.55 },
  { x: 4.2, z, height: COLUMN_H[k]![1]!, radius: 0.55 },
]);
/** Architraves along a row, between column pairs (indices into COLUMN_Z; both columns 5.4 m). */
export const COLONNADE_BEAMS: readonly { x: number; from: number; to: number }[] = [
  { x: 4.2, from: 2, to: 4 },
  { x: -4.2, from: 0, to: 1 },
];

/** The rampart's stair (RUIN_WALLS[5] at x -26, z 26..42), climbing east along z 28.5 up to its wall walk. */
export const STAIRS: StepDef[] = Array.from({ length: 9 }, (_, i) => ({
  x: -32.5 + i * 0.75,
  z: 28.5,
  yaw: 0,
  width: 1.9,
  height: 0.55 + i * 0.55,
  depth: 0.9,
}));

/** The rampart's wall walk: a slab along the top of RUIN_WALLS[`wall`], wider than the wall itself. */
export const WALL_WALK = { wall: 5, width: 1.5, thick: 0.3 };

/**
 * The ruined tower (~18 m) on the Tower Rise plateau, with a climbing route that uses every wall move:
 *   1. ground -> the east shelf (top 3.6 m): jump + ledge grab + climb;
 *   2. east shelf -> the south landing (top 9.6 m, 6 m up): from the shelf's south end, jump + double jump
 *      straight up and grab the landing's edge that overhangs past the shaft's corner;
 *   3. the landing is the floor of a 2.6 m chimney between the shaft and a broken piece of the outer
 *      shell (up to 17 m): wall kicks back and forth, then grab the shell's broken top;
 *   4. a short leap across from the shell top reaches the roof slab's edge (top 18.2 m): grab + climb.
 */
export const TOWER: TowerDef = {
  x: 60, z: 6, half: 3, height: 18, topOver: 0.3, topThick: 0.4,
  blocks: [
    { kind: "shelf", u0: 3, u1: 4.5, v0: -2.9, v1: 0.8, y0: 3.0, y1: 3.6 },
    { kind: "shelf", u0: -2.8, u1: 4.5, v0: -6.4, v1: -3, y0: 8.9, y1: 9.6 },
    { kind: "shell", u0: -2.8, u1: 3, v0: -6.4, v1: -5.6, y0: 9.6, y1: 17 },
  ],
};

/**
 * The Giant Sword: a colossal blade driven into its mound north-east of spawn (the map's centre piece,
 * seen from everywhere). Blade faces take wall kicks; the crossguard is a ledge 11 m up; grip and pommel
 * above it. Sizes in m; `yaw` turns the whole sword.
 */
export const SWORD = {
  x: 24, z: 32, yaw: 0.35,
  blade: { w: 4.2, d: 0.9, h: 11 },
  guard: { w: 9, d: 1.5, h: 1.2 },
  grip: { w: 1.1, h: 3 },
  pommel: { w: 1.9, h: 1.9 },
};

/**
 * The Moon Gate: a stone ring (radius R to the tube's centre, tube half-thickness `tube`) standing on the
 * north ridge, its plane facing z. Its collider is stepped rows (sim/ground.ts), so the ring can be
 * climbed like a stair of 1.2 m ledges up to the keystone at ~14 m.
 */
export const MOON_GATE = { x: -6, z: 80, R: 8, tube: 0.8, lift: 5.5, depth: 1.8, row: 1.2 };

/**
 * The broken bridge over the dry river on the avenue's line (x 0): two deck spans on piers with a 4.5 m
 * gap in the middle (a running jump clears it; the valley below is walkable too). z0 / z1 = each span's
 * north / south end.
 */
export const BRIDGE = {
  x: 0, width: 4, thick: 0.7, rise: 0.35,
  spans: [{ z0: -36, z1: -46.5 }, { z0: -51, z1: -62 }] as readonly { z0: number; z1: number }[],
  piers: [-44.5, -53] as readonly number[],
  rail: { h: 0.55, thick: 0.3 },
};

// ------------------------------------------------------------------------------------------ zones

export type Side = "n" | "e" | "s" | "w";

export interface OpeningDef {
  side: Side;
  /** Offset of the opening's centre along its side (m, local x for n / s, local z for e / w). */
  at: number;
  /** What seals it during a wave: a portcullis gate dropping from the arch, or the arch collapsing into rubble. */
  seal: "gate" | "rubble";
}

/**
 * An encounter zone (decision round 11): an enclosed ruin courtyard. The interior is a rectangle of half
 * extents (hx, hz) turned by `yaw` round (x, z); walls stand round it with 1-3 arched openings. Entering
 * the interior starts a wave and seals the openings. `tier` (1-3) scales the wave's mix.
 */
export interface ZoneDef {
  id: string;
  x: number;
  z: number;
  yaw: number;
  hx: number;
  hz: number;
  tier: 1 | 2 | 3;
  openings: OpeningDef[];
}

/** Courtyard build numbers shared by the sim (solids) and the view. */
export const COURT = {
  /**
   * Wall thickness and height (+ up to `heightVar` more per piece: broken tops). 9.2 m is above what a jump,
   * the air jump and one wall kick reach with a ledge grab (~8.4 m): leaving a sealed courtyard over its
   * walls takes a deliberate chain of kicks.
   */
  thick: 1.2,
  height: 9.2,
  heightVar: 1.8,
  /** Arched openings: clear width and height under the lintel. */
  doorWidth: 3.4,
  doorHeight: 4.2,
  /** The hero triggers the wave once this far inside the inner wall faces (clear of every doorway). */
  triggerInset: 1.5,
};

export const ZONES: ZoneDef[] = [
  { id: "wellspring", x: -28, z: -16, yaw: 0.2, hx: 8, hz: 7, tier: 1, openings: [{ side: "e", at: 0, seal: "gate" }, { side: "s", at: 2, seal: "rubble" }] },
  { id: "riverside", x: -68, z: -6, yaw: -0.15, hx: 8.5, hz: 7.5, tier: 2, openings: [{ side: "e", at: 1, seal: "gate" }, { side: "n", at: -2, seal: "rubble" }] },
  { id: "hollow", x: -48, z: 44, yaw: 0.3, hx: 8.5, hz: 8.5, tier: 1, openings: [{ side: "s", at: 0, seal: "gate" }] },
  { id: "moonward", x: 6, z: 58, yaw: -0.08, hx: 10, hz: 7.5, tier: 2, openings: [{ side: "s", at: -3, seal: "gate" }, { side: "n", at: 3, seal: "rubble" }] },
  { id: "highcourt", x: 50, z: 44, yaw: 0.45, hx: 9, hz: 9, tier: 2, openings: [{ side: "w", at: 0, seal: "gate" }, { side: "s", at: 2, seal: "gate" }, { side: "e", at: -2, seal: "rubble" }] },
  { id: "towerfoot", x: 62, z: -22, yaw: -0.2, hx: 9, hz: 8, tier: 3, openings: [{ side: "n", at: 0, seal: "gate" }, { side: "w", at: 2, seal: "rubble" }] },
  { id: "crossing", x: 0, z: -72, yaw: 0, hx: 10, hz: 8, tier: 3, openings: [{ side: "n", at: 0, seal: "gate" }, { side: "e", at: 0, seal: "rubble" }, { side: "w", at: 1, seal: "rubble" }] },
  { id: "sunken", x: -30, z: -62, yaw: -0.2, hx: 7.5, hz: 6.5, tier: 3, openings: [{ side: "n", at: 0, seal: "gate" }, { side: "e", at: 0, seal: "rubble" }] },
];

/** Zone-local coordinates of a world point (the courtyard's frame; same convention as a Solid's yaw). */
export function zoneLocal(z: ZoneDef, x: number, wz: number, out: { x: number; z: number }): { x: number; z: number } {
  const dx = x - z.x, dz = wz - z.z;
  const c = Math.cos(z.yaw), s = Math.sin(z.yaw);
  out.x = dx * c - dz * s;
  out.z = dx * s + dz * c;
  return out;
}

const ZL = { x: 0, z: 0 };
/** (x, z) is inside the courtyard's interior, at least `inset` m from its inner wall faces (negative = past them). */
export function insideZone(z: ZoneDef, x: number, wz: number, inset = 0): boolean {
  zoneLocal(z, x, wz, ZL);
  return Math.abs(ZL.x) <= z.hx - inset && Math.abs(ZL.z) <= z.hz - inset;
}

/** Zone-local offset back to world x / z. */
export function zoneWorld(z: ZoneDef, lx: number, lz: number, out: { x: number; z: number }): { x: number; z: number } {
  const c = Math.cos(z.yaw), s = Math.sin(z.yaw);
  out.x = z.x + lx * c + lz * s;
  out.z = z.z - lx * s + lz * c;
  return out;
}

/** One straight piece of a courtyard (world centre, yaw, length along it), its part and, for a seal, which opening. */
export interface CourtPiece {
  part: "wall" | "lintel" | "seal";
  x: number;
  z: number;
  yaw: number;
  length: number;
  thick: number;
  /** Height above the courtyard base (m): a wall piece's top, a lintel's top; seals and lintels start at doorHeight. */
  height: number;
  /** Seal / lintel: the opening (index in its zone's `openings`) and the unit vector pointing into the courtyard. */
  opening?: number;
  inX?: number;
  inZ?: number;
  seal?: "gate" | "rubble";
}

/**
 * The masonry dressing that is also solid (playtest 2 #6, #12: what you see is what you collide with). Sizes in m.
 *  - `coping`: the lighter capstone course at the top of every wall (ruin walls, courtyard walls and lintels, the
 *    tower's shell). The view draws the wall `coping` short and the course from there to the top, so the visible top
 *    is the collider's top and the two meshes share no face (their coplanar tops z-fought: the wall tops flickered).
 *    `over` = how far it overhangs the wall's faces.
 *  - `merlon`: broken battlements along every courtyard wall and lintel top: a row centred on each piece, `pitch`
 *    apart (+- `jitter`), the end ones' centres at least `end` from the piece's ends, a share `skip` of them fallen;
 *    `width` wide, h[0]..h[1] tall, a crenellated parapet on the wall's OUTER edge (decision "Solid wall dressing"):
 *    `depth` thick, `inset` in from the outer face, so the wall walk inside it stays clear (thick - inset - depth =
 *    0.92 m: the hero, 0.8 m wide, walks it without a hop; the gaps take him too, >= 1 m).
 *  - `pilaster`: a jamb pilaster either side of every doorway on both wall faces, from the courtyard base to `up`
 *    over the doorway; its inner side `setBack` back from the opening, off the plane of the wall's end face (their
 *    coplanar faces drew outline lines), so the ink line falls on the doorway's own corner; its back `sunk` inside the
 *    wall face, `depth` deep.
 *  - `keystone`: over every doorway on both faces, from `drop` under the lintel's soffit, its back `sunk` inside the
 *    face, `depth` deep. Both 0 (flush with the soffit and the wall face): hanging 0.1 m under the soffit it was a
 *    corner the hero's head slid off when he jumped in a doorway (up to 0.18 m sideways in a frame).
 */
export const COURT_TRIM = {
  coping: 0.2,
  copingOver: 0.07,
  merlon: { width: 0.8, depth: 0.25, pitch: 1.95, jitter: 0.06, skip: 0.4, inset: 0.03, h: [0.5, 1] as const, end: 0.85 },
  pilaster: { width: 0.6, depth: 0.3, sunk: 0.03, up: 0.5, setBack: 0.02 },
  keystone: { width: 0.9, height: 0.9, depth: 0.34, sunk: 0, drop: 0 },
};
/** Seed of the merlons' rolls (one stream per courtyard: COURT_TRIM_SEED + zone index). */
const COURT_TRIM_SEED = 701;

/** A piece of courtyard dressing: a box in world x / z (yaw as a Solid's), its height span above the courtyard base. */
export interface TrimPiece {
  part: "merlon" | "pilaster" | "keystone";
  x: number;
  z: number;
  yaw: number;
  /** Size along the yaw's x axis (along the wall) and across it. */
  length: number;
  thick: number;
  /** Bottom and top above the courtyard base (m). */
  y0: number;
  y1: number;
}

/**
 * Courtyard `zi`'s solid dressing (COURT_TRIM): merlons on its wall and lintel tops, then per doorway its jamb pilasters
 * and keystones on both faces. Pure data: the sim builds colliders from it (sim/ground.ts), the view draws the same boxes.
 */
export function courtTrim(zi: number): TrimPiece[] {
  const { merlon: M, pilaster: P, keystone: K } = COURT_TRIM;
  const t = COURT.thick, dw = COURT.doorWidth, dh = COURT.doorHeight;
  const rng = new Rng(COURT_TRIM_SEED + zi);
  const out: TrimPiece[] = [];
  const pieces = courtPieces(zi);
  const zone = ZONES[zi]!;
  for (const p of pieces) {
    if (p.part === "seal") continue;
    const c = Math.cos(p.yaw), s = Math.sin(p.yaw);
    // the parapet line: on the outer edge, across the piece (its local z: world (s, c)) away from the courtyard
    const edge = Math.sign((p.x - zone.x) * s + (p.z - zone.z) * c) * (t / 2 - M.inset - M.depth / 2);
    // a row centred on the piece, its end merlons at least `end` (centre) from the piece's ends
    const n = p.length < 2 * M.end ? 0 : Math.floor((p.length - 2 * M.end) / M.pitch) + 1;
    for (let k = 0; k < n; k++) {
      const fallen = rng.next() < M.skip;
      const u = (k - (n - 1) / 2) * M.pitch + (rng.next() * 2 - 1) * M.jitter;
      const h = M.h[0] + rng.next() * (M.h[1] - M.h[0]);
      if (fallen) continue;
      out.push({ part: "merlon", x: p.x + u * c + edge * s, z: p.z - u * s + edge * c, yaw: p.yaw, length: M.width, thick: M.depth, y0: p.height, y1: p.height + h });
    }
  }
  for (const p of pieces) {
    if (p.part !== "seal") continue;
    const ax = Math.cos(p.yaw), az = -Math.sin(p.yaw); // along the doorway
    for (const face of [-1, 1]) {
      const pv = face * (t / 2 - P.sunk + P.depth / 2), kv = face * (t / 2 - K.sunk + K.depth / 2);
      for (const side of [-1, 1]) {
        const u = side * (dw / 2 + P.setBack + P.width / 2);
        out.push({ part: "pilaster", x: p.x + ax * u + p.inX! * pv, z: p.z + az * u + p.inZ! * pv, yaw: p.yaw, length: P.width, thick: P.depth, y0: 0, y1: dh + P.up });
      }
      out.push({ part: "keystone", x: p.x + p.inX! * kv, z: p.z + p.inZ! * kv, yaw: p.yaw, length: K.width, thick: K.depth, y0: dh - K.drop, y1: dh - K.drop + K.height });
    }
  }
  return out;
}

/** Deterministic 0..1 per piece (broken wall tops): a hash, not the Rng, so the sim and view agree without state. */
function pieceHash(a: number, b: number, c: number): number {
  const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453;
  return s - Math.floor(s);
}

/**
 * The walls of one courtyard: per side, the wall between its openings (n / s sides run past the corners
 * so they close them), an arch lintel over each opening, and the opening's seal (inactive until a wave).
 */
export function courtPieces(zi: number): CourtPiece[] {
  const z = ZONES[zi]!;
  const t = COURT.thick, dw = COURT.doorWidth;
  const out: CourtPiece[] = [];
  const at = { x: 0, z: 0 };
  const sides: { side: Side; cx: number; cz: number; along: "x" | "z"; half: number; inX: number; inZ: number }[] = [
    { side: "n", cx: 0, cz: z.hz + t / 2, along: "x", half: z.hx + t, inX: 0, inZ: -1 },
    { side: "s", cx: 0, cz: -(z.hz + t / 2), along: "x", half: z.hx + t, inX: 0, inZ: 1 },
    { side: "e", cx: z.hx + t / 2, cz: 0, along: "z", half: z.hz, inX: -1, inZ: 0 },
    { side: "w", cx: -(z.hx + t / 2), cz: 0, along: "z", half: z.hz, inX: 1, inZ: 0 },
  ];
  const c = Math.cos(z.yaw), s = Math.sin(z.yaw);
  const yawOf = (along: "x" | "z") => (along === "x" ? z.yaw : z.yaw + Math.PI / 2);
  sides.forEach((sd, si) => {
    const ops = z.openings.map((o, oi) => ({ o, oi })).filter((e) => e.o.side === sd.side).sort((a, b) => a.o.at - b.o.at);
    const place = (u: number) => zoneWorld(z, sd.along === "x" ? u : sd.cx, sd.along === "x" ? sd.cz : u, at);
    // wall pieces between the openings
    let from = -sd.half;
    const cuts = [...ops.map((e) => [e.o.at - dw / 2, e.o.at + dw / 2] as const), [sd.half, sd.half] as const];
    cuts.forEach(([a, b], k) => {
      const len = a - from;
      if (len > 0.3) {
        const p = place((from + a) / 2);
        out.push({ part: "wall", x: p.x, z: p.z, yaw: yawOf(sd.along), length: len, thick: t, height: COURT.height + COURT.heightVar * pieceHash(zi, si, k) });
      }
      from = b;
    });
    // arch lintel + seal per opening
    for (const { o, oi } of ops) {
      const p = place(o.at);
      const inX = sd.inX * c + sd.inZ * s, inZ = -sd.inX * s + sd.inZ * c;
      out.push({ part: "lintel", x: p.x, z: p.z, yaw: yawOf(sd.along), length: dw + 0.2, thick: t, height: COURT.height, opening: oi, inX, inZ });
      out.push({ part: "seal", x: p.x, z: p.z, yaw: yawOf(sd.along), length: dw + 0.4, thick: t + 0.3, height: COURT.doorHeight + 0.15, opening: oi, inX, inZ, seal: o.seal });
    }
  });
  return out;
}

// ------------------------------------------------------------------------------------------ pads

/** Flattened ground under the courtyards and landmarks (after the hills and the valley). */
export const PADS: readonly PadDef[] = [
  ...ZONES.map((z) => ({ x: z.x, z: z.z, yaw: z.yaw, hx: z.hx + 3, hz: z.hz + 3, blend: 5 })),
  { x: TOWER.x, z: TOWER.z, yaw: 0, hx: 9, hz: 10, blend: 4 },
  { x: -28, z: 34, yaw: 0, hx: 8, hz: 10, blend: 4 }, // the rampart
  { x: SWORD.x, z: SWORD.z, yaw: SWORD.yaw, hx: 5, hz: 3.5, blend: 5 },
  { x: MOON_GATE.x, z: MOON_GATE.z, yaw: 0, hx: 12, hz: 5, blend: 5 },
  { x: BRIDGE.x, z: -33.5, yaw: 0, hx: 3.5, hz: 3, blend: 3 },
  { x: BRIDGE.x, z: -64.5, yaw: 0, hx: 3.5, hz: 2.5, blend: 2.5 },
  { x: 0, z: 12, yaw: 0, hx: 5, hz: 5, blend: 6, h: 0 }, // spawn
];
/** Each pad's level: its own `h`, else the natural ground at its centre (before any pad). */
const PAD_LEVEL: readonly number[] = PADS.map((p) => p.h ?? baseHeight(p.x, p.z));

/**
 * Doorway approach ramps (round 12, playtest-2 #5): a courtyard whose pad sits on a hillside met the natural
 * ground in a 40-60 degree bank right outside some doorways (highcourt's plateau, towerfoot under the Tower Rise,
 * moonward under the north ridge), too steep to run through. A ramp is a straight cut / fill out of the doorway
 * along its outward normal: from the pad's edge its level runs evenly from the courtyard floor to the ground
 * `length` m out, `half` m either side of its line, easing into the bank at its sides and its far end over
 * `blend` m. Every ramp stays under SLOPE.walkMax (sim/slope.ts); the view's dirt paths run up them.
 */
export interface RampDef {
  /** The courtyard (ZONES id) and the side of its doorway (its only opening on that side). */
  zone: string;
  side: Side;
  length: number;
  half: number;
  blend: number;
}

export const RAMPS: readonly RampDef[] = [
  { zone: "highcourt", side: "e", length: 10, half: 2.6, blend: 3 }, // up 2.1 m onto the plateau (12 deg)
  { zone: "highcourt", side: "w", length: 10, half: 2.6, blend: 3 }, // up 3 m (17 deg)
  { zone: "towerfoot", side: "n", length: 10, half: 2.6, blend: 3 }, // out and up 3.6 m onto the Tower Rise (20 deg)
  { zone: "moonward", side: "n", length: 17, half: 2.6, blend: 3 }, // out and up ~7 m onto the north ridge, east of the Moon Gate (23 deg)
  { zone: "sunken", side: "n", length: 8, half: 2.6, blend: 3 }, // down 2.4 m into the dry river (17 deg)
];

/** A ramp in world space: start (the pad's edge on the doorway's line), outward unit direction, levels at both ends. */
interface RampShape {
  sx: number;
  sz: number;
  ox: number;
  oz: number;
  length: number;
  half: number;
  blend: number;
  from: number;
  to: number;
}

const RAMP_SHAPES: readonly RampShape[] = RAMPS.map((r) => {
  const zi = ZONES.findIndex((z) => z.id === r.zone);
  const zone = ZONES[zi]!;
  const op = zone.openings.find((o) => o.side === r.side)!;
  const pad = PADS[zi]!; // the courtyard pads come first, in ZONES order
  const [lx, lz, dx, dz] = r.side === "n" ? [op.at, pad.hz, 0, 1] : r.side === "s" ? [op.at, -pad.hz, 0, -1] : r.side === "e" ? [pad.hx, op.at, 1, 0] : [-pad.hx, op.at, -1, 0];
  const s = zoneWorld(zone, lx, lz, { x: 0, z: 0 });
  const c = Math.cos(zone.yaw), sn = Math.sin(zone.yaw);
  const ox = dx * c + dz * sn, oz = -dx * sn + dz * c;
  return { sx: s.x, sz: s.z, ox, oz, length: r.length, half: r.half, blend: r.blend, from: PAD_LEVEL[zi]!, to: padHeight(s.x + ox * r.length, s.z + oz * r.length) };
});

/** Each ramp's centre line in world x / z (RAMPS order): from the pad's edge at its doorway to its far end. */
export const RAMP_LINES: readonly (readonly [number, number, number, number])[] = RAMP_SHAPES.map((r) => [r.sx, r.sz, r.sx + r.ox * r.length, r.sz + r.oz * r.length] as const);

// ------------------------------------------------------------------------------------------ the grid

/** Height grid spacing (m) and cells per side: the Havok terrain collider is built from the same grid. */
export const GRID_STEP = 1;
export const GRID_CELLS = FIELD_SIZE / GRID_STEP;
const GN = GRID_CELLS + 1;

/** Vertex heights, row-major (z rows, x columns), from -FIELD_HALF. */
export const HEIGHT_GRID: Float32Array = (() => {
  const g = new Float32Array(GN * GN);
  for (let j = 0; j < GN; j++) {
    for (let i = 0; i < GN; i++) g[j * GN + i] = designHeight(-FIELD_HALF + i * GRID_STEP, -FIELD_HALF + j * GRID_STEP);
  }
  return g;
})();

/**
 * Terrain height at a world (x, z): the height grid, interpolated over the same two triangles per cell
 * as the collider mesh (a = (i, j), b = (i+1, j), c = (i, j+1), d = (i+1, j+1); triangles a-b-c and
 * b-d-c). Deterministic and O(1); outside the grid it holds the edge value.
 */
export function heightAt(x: number, z: number): number {
  let u = (x + FIELD_HALF) / GRID_STEP, v = (z + FIELD_HALF) / GRID_STEP;
  u = u < 0 ? 0 : u > GRID_CELLS ? GRID_CELLS : u;
  v = v < 0 ? 0 : v > GRID_CELLS ? GRID_CELLS : v;
  let i = Math.floor(u), j = Math.floor(v);
  if (i >= GRID_CELLS) i = GRID_CELLS - 1;
  if (j >= GRID_CELLS) j = GRID_CELLS - 1;
  const fx = u - i, fz = v - j;
  const k = j * GN + i;
  const ha = HEIGHT_GRID[k]!, hb = HEIGHT_GRID[k + 1]!, hc = HEIGHT_GRID[k + GN]!, hd = HEIGHT_GRID[k + GN + 1]!;
  if (fx + fz <= 1) return ha + (hb - ha) * fx + (hc - ha) * fz;
  return hd + (hc - hd) * (1 - fx) + (hb - hd) * (1 - fz);
}

/** How deep the dry river cuts at (x, z) (0 away from it, ~2.2 m on the bed): the view tints the bed by it. */
export function riverbedDepth(x: number, z: number): number {
  return valleyWeight(x, z) * -VALLEY.bed;
}

/** Where the hero starts in the field: the head of the colonnade avenue, facing south toward the bridge. */
export const FIELD_SPAWN_X = 0;
export const FIELD_SPAWN_Z = 12;
