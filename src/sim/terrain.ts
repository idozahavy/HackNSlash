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

export interface TowerDef {
  x: number;
  z: number;
  /** Half-width of the square shaft. */
  half: number;
  height: number;
  /** Ledge collars every this many metres, starting at this height. */
  ledgeEvery: number;
  ledgeFirst: number;
  /** How far a collar sticks out past the shaft face (m): a ledge to grab. */
  ledgeOut: number;
  ledgeThick: number;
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

/** One ruined tower (~18 m), climbable by wall kicks between kicks and ledge grabs up the collars. */
export const TOWER: TowerDef = { x: 42, z: -30, half: 3, height: 18, ledgeEvery: 3.1, ledgeFirst: 3.4, ledgeOut: 0.55, ledgeThick: 0.35 };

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
