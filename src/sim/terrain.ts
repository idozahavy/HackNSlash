/**
 * Field scene layout data (round 9 phase 10, decision "Round 9": open field + ruins). Pure math and
 * hand-placed data, no Babylon imports, so the sim, the view and headless tests all read the exact
 * same numbers (the terrain mesh, the collider mesh and `heightAt` must agree everywhere).
 */

/** The field is a 200x200 m square centered on the origin. */
export const FIELD_SIZE = 200;
export const FIELD_HALF = FIELD_SIZE / 2;
/** Soft bound (a circle inscribed in the square, well short of the edge): nothing can walk or fly out. */
export const FIELD_BOUNDS = 90;

/** Rolling hills: a few overlapping waves at different wavelengths so the terrain reads as natural, not tiled. */
function hills(x: number, z: number): number {
  return (
    Math.sin(x * 0.021 + 1.3) * Math.cos(z * 0.024) * 3.4 +
    Math.sin(x * 0.05 - 0.6) * Math.cos(z * 0.045 + 0.4) * 1.6 +
    Math.sin((x + z) * 0.014) * 2.1 +
    // one steeper slope band north-east of spawn (a rise up toward the tower)
    Math.max(0, Math.sin((x - 20) * 0.03 + (z - 5) * 0.02)) * 2.6
  );
}

/** A dry riverbed: a shallow winding trough carved along a diagonal line across the field. */
function riverbed(x: number, z: number): number {
  const ax = -85, az = -60, bx = 85, bz = 55;
  const dx = bx - ax, dz = bz - az;
  const len2 = dx * dx + dz * dz;
  let t = ((x - ax) * dx + (z - az) * dz) / len2;
  t = Math.max(0, Math.min(1, t));
  const px = ax + dx * t, pz = az + dz * t;
  const d = Math.hypot(x - px, z - pz);
  const width = 8.5, depth = 2.4;
  return -depth * Math.exp(-(d * d) / (2 * width * width));
}

/** Terrain height at a world (x, z). Deterministic, no RNG: the sim collider, the view mesh and tests all call this. */
export function heightAt(x: number, z: number): number {
  return Math.max(-2.6, hills(x, z) + riverbed(x, z));
}

/** How deep the dry riverbed cuts at (x, z) (0 away from it, up to ~2.4 m on its line): the view tints the bed by it. */
export function riverbedDepth(x: number, z: number): number {
  return -riverbed(x, z);
}

export interface WallSeg {
  /** Center in world x/z; base y comes from heightAt at build time. */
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
 * Ruined stone walls, different heights: some low (~2.2-2.8 m, wall-jump / ledge-grab height), some tall
 * (~4.5-6 m, sightline breaks). Two pairs sit close together (a ~2.6 m corridor) for chained wall kicks.
 */
export const RUIN_WALLS: WallSeg[] = [
  // wall-kick corridor near spawn: two facing panels ~2.6 m apart
  { x: 6, z: 6, yaw: Math.PI / 2, length: 7, height: 5, thick: 0.5 },
  { x: 8.6, z: 6, yaw: Math.PI / 2, length: 7, height: 5, thick: 0.5 },
  // second, shorter wall-kick corridor south of spawn
  { x: -4, z: -10, yaw: 0, length: 6, height: 4.4, thick: 0.5 },
  { x: -4, z: -7.2, yaw: 0, length: 6, height: 4.4, thick: 0.5 },
  // a low wall for the ledge-grab test / general ledge practice
  { x: -14, z: 8, yaw: 0.3, length: 7, height: 2.3, thick: 0.6 },
  // a run of tall broken walls (sightline breaks, general ruin dressing)
  { x: 20, z: 18, yaw: 0.5, length: 10, height: 4.6, thick: 0.7 },
  { x: 30, z: 24, yaw: 0.9, length: 8, height: 3.6, thick: 0.7 },
  { x: -22, z: -22, yaw: -0.4, length: 9, height: 4.2, thick: 0.7 },
  { x: -32, z: -30, yaw: 0.2, length: 7, height: 2.6, thick: 0.6 },
  // the rampart wall: tall, with a stair up to a wall walk on top (see STAIRS)
  { x: -18, z: 22, yaw: Math.PI / 2, length: 16, height: 4.8, thick: 0.8 },
  // broken arch (two piers; the lintel between them is gone, so no collider there)
  { x: 12, z: -22, yaw: 0.1, length: 3, height: 5.2, thick: 0.9 },
  { x: 12, z: -14, yaw: 0.1, length: 3, height: 5.2, thick: 0.9 },
];

/** A colonnade: an evenly spaced row of stone pillars. */
export const PILLARS: PillarDef[] = Array.from({ length: 6 }, (_, i) => ({
  x: -6 + i * 4.4,
  z: -28,
  height: 5.4,
  radius: 0.55,
}));

/** Collapsed stair beside the rampart wall (x -18, z 22) climbing up to its wall-walk top. */
export const STAIRS: StepDef[] = Array.from({ length: 9 }, (_, i) => ({
  x: -24.5 + i * 0.75,
  z: 16.5,
  yaw: 0,
  width: 1.9,
  height: 0.55 + i * 0.55,
  depth: 0.9,
}));

/** The rampart's wall walk: a slab along the top of RUIN_WALLS[`wall`], wider than the wall itself. */
export const WALL_WALK = { wall: 9, width: 1.5, thick: 0.3 };

/**
 * One ruined tower (~18 m) with a climbing route that uses every wall move (Opus pass, round 9):
 *   1. ground -> the east shelf (top 3.6 m): jump + ledge grab + climb;
 *   2. east shelf -> the south landing (top 9.6 m, 6 m up): from the shelf's south end, jump + double jump
 *      straight up and grab the landing's edge that overhangs past the shaft's corner;
 *   3. the landing is the floor of a 2.6 m chimney between the shaft and a broken piece of the outer
 *      shell (up to 17 m): wall kicks back and forth, then grab the shell's broken top;
 *   4. a short leap across from the shell top reaches the roof slab's edge (top 18.2 m): grab + climb.
 * No block sits straight above another one's standing room, so every jump has a clear arc.
 */
export const TOWER: TowerDef = {
  x: 42, z: -30, half: 3, height: 18, topOver: 0.3, topThick: 0.4,
  blocks: [
    { kind: "shelf", u0: 3, u1: 4.5, v0: -2.9, v1: 0.8, y0: 3.0, y1: 3.6 },
    { kind: "shelf", u0: -2.8, u1: 4.5, v0: -6.4, v1: -3, y0: 8.9, y1: 9.6 },
    { kind: "shell", u0: -2.8, u1: 3, v0: -6.4, v1: -5.6, y0: 9.6, y1: 17 },
  ],
};

export interface ZoneDef {
  id: string;
  x: number;
  z: number;
  radius: number;
}

/** Encounter zones (KH ambush): standing stones / a ground sigil mark each one (view/field.ts). */
export const ZONES: ZoneDef[] = [
  { id: "hollow", x: 26, z: 24, radius: 7.5 },
  { id: "riverside", x: -35, z: 18, radius: 7 },
  { id: "crossing", x: 0, z: -38, radius: 7 },
  { id: "westgate", x: -28, z: -28, radius: 7 },
  { id: "towerfoot", x: 30, z: -26, radius: 7 },
];

/** Where the hero starts in the field: flat ground a short walk from the wall-kick corridor and the ruins. */
export const FIELD_SPAWN_X = 0;
export const FIELD_SPAWN_Z = 12;
