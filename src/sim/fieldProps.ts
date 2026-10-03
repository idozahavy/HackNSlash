import { Rng } from "../core/rng";
import type { Solid, SolidKind } from "./ground";
import { BRIDGE, COURT, courtPieces, heightAt, insideZone, MOON_GATE, RAMP_LINES, RAMPS, rimDistance, riverbedDepth, SWORD, TOWER, ZONES } from "./terrain";

/**
 * The field's seeded props that are gameplay, and what every prop of the scatter keeps clear of (playtest 2 #17:
 * the trees were drawn by the view alone, so the hero ran through their trunks). Pure data and math, no Babylon:
 * the sim builds the trunks' colliders from FIELD_TREES (sim/ground.ts), the view draws the very same trees, and
 * its rocks and grass keep clear of the same paths, ramps and solids.
 */

// ------------------------------------------------------------------------------------------ doorways and paths

/** A courtyard doorway: the middle of its seal box and the unit normal pointing into the courtyard. */
export interface Door {
  zone: number;
  x: number;
  z: number;
  inX: number;
  inZ: number;
  seal: "gate" | "rubble";
}

/** Every courtyard doorway, in FIELD_SEALS order (sim/ground.ts builds the seals from the same courtyard pieces). */
export const DOORS: readonly Door[] = ZONES.flatMap((_z, zi) =>
  courtPieces(zi).filter((p) => p.part === "seal").map((p) => ({ zone: zi, x: p.x, z: p.z, inX: p.inX!, inZ: p.inZ!, seal: p.seal! })));

/** A doorway's outside point, `d` m past its middle away from the courtyard: where the paths arrive. */
export function doorOutside(door: { x: number; z: number; inX: number; inZ: number }, d: number): [number, number] {
  return [door.x - door.inX * d, door.z - door.inZ * d];
}

/** Index in PATHS of the path up to the Moon Gate (the view re-routes its dirt up moonward's north ramp). */
export const MOON_PATH = 6;

/**
 * Worn paths between the landmarks: spawn down the colonnade avenue to the bridge and on to the crossing, to the
 * tower, the sword, the rampart; and from a hub to every courtyard's gate. Props keep clear of these.
 */
export const PATHS: readonly (readonly [number, number])[][] = (() => {
  const out: [number, number][][] = [
    [[0, 12], [0, -12], [0, -36]],
    [[0, -62], [0, -64]],
    [[0, 12], [14, 8], [30, 4], [48, 4], [TOWER.x + 7, TOWER.z - 1]],
    [[0, 12], [10, 22], [SWORD.x - 3, SWORD.z - 4]],
    [[0, 12], [-10, 18], [-24, 26], [-33, 28.5]],
    [[0, 12], [2, 30], [4, 44]],
    [[4, 60], [-2, 70], [MOON_GATE.x, MOON_GATE.z - 3]],
    [[-4, 2], [-14, -4]],
  ];
  const hubs: [number, number][] = [[0, 12], [-4, 2], [4, 44], [SWORD.x, SWORD.z - 6], [48, 4], [-24, 26], [0, -64], [-18, -36]];
  for (const door of DOORS) {
    if (door.seal !== "gate") continue;
    const at = doorOutside(door, 2);
    let best = hubs[0]!, bd = Infinity;
    for (const h of hubs) {
      const d = Math.hypot(h[0] - at[0], h[1] - at[1]);
      if (d < bd) {
        bd = d;
        best = h;
      }
    }
    out.push([best, doorOutside(door, 7), at]);
  }
  return out;
})();

/** Distance from (x, z) to the nearest of `paths` (default PATHS). */
export function distToPaths(x: number, z: number, paths: readonly (readonly (readonly [number, number])[])[] = PATHS): number {
  let best = Infinity;
  for (const p of paths) {
    for (let i = 0; i + 1 < p.length; i++) {
      const [ax, az] = p[i]!, [bx, bz] = p[i + 1]!;
      const dx = bx - ax, dz = bz - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
      best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
    }
  }
  return best;
}

/** Distance from (x, z) to doorway ramp `i`'s centre line (terrain.ts RAMP_LINES), the line run on `ext` m past both its ends. */
export function rampDistance(i: number, x: number, z: number, ext = 0): number {
  const [ax, az, bx, bz] = RAMP_LINES[i]!;
  const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz);
  const t = Math.max(-ext / len, Math.min(1 + ext / len, ((x - ax) * dx + (z - az) * dz) / (len * len)));
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
}

/** (x, z) is more than `pad` m past every ramp's half width from its line (`ext` m past its ends too). */
export function clearOfRamps(x: number, z: number, pad: number, ext = 0): boolean {
  return !RAMP_LINES.some((_, i) => rampDistance(i, x, z, ext) < RAMPS[i]!.half + pad);
}

/**
 * Solids a prop's clearance ignores: the rim cliffs (props reach up to them), the trunks themselves, and the masonry
 * dressing made solid after the scatter was laid out (merlons, pilasters, keystones: none comes within any prop's
 * clearance, and ignoring them keeps every seeded roll, so the round 11 layout).
 */
export const PROP_IGNORES: ReadonlySet<SolidKind> = new Set<SolidKind>(["cliff", "trunk", "merlon", "pilaster", "keystone"]);

/**
 * Distance (capped at `cap`) from (x, z) to the nearest footprint among `solids` that stands on the ground (raised
 * ones, open seals and the `ignore` kinds left out): prop clearance, and the view's darkening at wall feet.
 */
export function solidClearance(solids: readonly Solid[], x: number, z: number, cap: number, ignore: ReadonlySet<SolidKind> = PROP_IGNORES): number {
  let best = cap;
  for (const sd of solids) {
    if (ignore.has(sd.kind) || sd.seal !== undefined || sd.y0 > heightAt(sd.x, sd.z) + 0.5) continue;
    const dx = x - sd.x, dz = z - sd.z;
    if (sd.round) {
      best = Math.min(best, Math.max(0, Math.hypot(dx, dz) - sd.hx));
      continue;
    }
    const lx = Math.abs(dx * sd.c - dz * sd.s) - sd.hx, lz = Math.abs(dx * sd.s + dz * sd.c) - sd.hz;
    best = Math.min(best, Math.hypot(Math.max(0, lx), Math.max(0, lz)));
  }
  return best;
}

/**
 * Open ground for a prop at (x, z): inside the rim, `clear` m from the solids (`clearance(x, z)`, solidClearance over
 * them), outside every courtyard and its walls, off the tower's climb start and the bridge.
 */
export function propFree(clearance: (x: number, z: number) => number, x: number, z: number, clear: number): boolean {
  if (rimDistance(x, z) < 1) return false;
  if (clearance(x, z) < clear) return false;
  for (const zn of ZONES) if (insideZone(zn, x, z, -(COURT.thick + 1.5))) return false;
  if (Math.hypot(x - TOWER.x, z - TOWER.z) < 10) return false; // keep the climb start clear
  if (Math.abs(x - BRIDGE.x) < 4 && z < -32 && z > -66) return false;
  return true;
}

// ------------------------------------------------------------------------------------------ trees

/** The scatter's seed: the view's rocks and grass draw from Rng(PROP_SEED), in that order. */
export const PROP_SEED = 23;
/**
 * The trees draw from the same stream starting at this draw: where the rocks and the grass left it when the trees
 * were drawn after them (round 11). Its own start keeps the trees (now solid) where they are whatever the rocks and
 * grass draw.
 */
export const TREE_DRAW = 46216;

/**
 * A stylised low tree at scale 1 (m): a leaning trunk (a 6-sided cylinder, its base at the tree's y) and a crown of
 * three faceted blobs [x, y, z, radius] squashed to `squash` of their height. The view draws exactly this; the trunk
 * is solid (a cylinder of the trunk's base radius up to its top); the crown is not (the camera keeps out of it).
 */
export const TREE = {
  trunk: { height: 3.2, rBottom: 0.21, rTop: 0.11 },
  crowns: [[0, 3.7, 0, 1.25], [0.8, 3.1, 0.3, 0.85], [-0.6, 3.3, -0.5, 0.9]] as readonly (readonly [number, number, number, number])[],
  squash: 0.85,
  /** How many, how many tries, the scale range, and how far they keep from solids / courtyards / paths / ramps. */
  count: 34,
  tries: 600,
  scale: [0.8, 1.5] as const,
  clear: 4,
  courtClear: 6,
  pathClear: 3,
  rampClear: 2.5,
};

export interface TreeDef {
  /** Base of the trunk (world). */
  x: number;
  y: number;
  z: number;
  /** Uniform scale, yaw, and lean (rad) about the axis (cos 1.7 yaw, 0, sin 1.7 yaw) (fieldArt.ts scatter's tilt). */
  s: number;
  yaw: number;
  lean: number;
  /** Bark and leaf shade (multiplies the look's colour). */
  bark: number;
  leaf: number;
}

/**
 * The trees, rolled as the round 11 view rolled them (TREE_DRAW): `clearance` is the solids' clearance (propFree).
 * A tree near a doorway ramp is left out with its crown (the camera flew through a canopy on highcourt's west ramp).
 */
export function placeTrees(clearance: (x: number, z: number) => number): TreeDef[] {
  const rng = new Rng(PROP_SEED).skip(TREE_DRAW);
  const out: TreeDef[] = [];
  for (let i = 0; i < TREE.tries && out.length < TREE.count; i++) {
    const a = rng.next() * Math.PI * 2, r = 14 + Math.sqrt(rng.next()) * 70;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (!propFree(clearance, x, z, TREE.clear) || ZONES.some((zn) => insideZone(zn, x, z, -(COURT.thick + TREE.courtClear))) || distToPaths(x, z) < TREE.pathClear || riverbedDepth(x, z) > 0.8 || rimDistance(x, z) < 4) continue;
    const s = TREE.scale[0] + rng.next() * (TREE.scale[1] - TREE.scale[0]), y = heightAt(x, z) - 0.1, yaw = rng.next() * 6.28, lean = (rng.next() - 0.5) * 0.18;
    const bark = 0.9 + rng.next() * 0.3, leaf = 0.8 + rng.next() * 0.45;
    out.push({ x, y, z, s, yaw, lean, bark, leaf });
  }
  return out.filter((t) => clearOfRamps(t.x, t.z, TREE.rampClear));
}

/**
 * A point of a tree given in its own frame at scale 1 (x, y, z: y up from the trunk's base) in world space, as
 * fieldArt.ts scatter draws it: scaled, turned by the yaw (Babylon's rotation.y), then leaned by `lean` about the
 * tilt axis k = (cos 1.7 yaw, 0, sin 1.7 yaw) (Rodrigues), then moved to the tree's base.
 */
export function treePoint(t: TreeDef, x: number, y: number, z: number): [number, number, number] {
  const c = Math.cos(t.yaw), s = Math.sin(t.yaw);
  const vx = (x * c + z * s) * t.s, vy = y * t.s, vz = (-x * s + z * c) * t.s;
  const kx = Math.cos(t.yaw * 1.7), kz = Math.sin(t.yaw * 1.7), cl = Math.cos(t.lean), sl = Math.sin(t.lean);
  const kv = kx * vx + kz * vz;
  return [
    t.x + vx * cl - kz * vy * sl + kx * kv * (1 - cl),
    t.y + vy * cl + (kz * vx - kx * vz) * sl,
    t.z + vz * cl + kx * vy * sl + kz * kv * (1 - cl),
  ];
}

/** Where a tree's leaning trunk axis is `h` m above its base, in world x / z. */
export function trunkAxisAt(t: TreeDef, h: number): [number, number] {
  const p = treePoint(t, 0, h / (t.s * Math.max(1e-6, Math.cos(t.lean))), 0);
  return [p[0], p[2]];
}

/** A blob of a tree's crown in world space: centre, radius across, radius up (squashed). */
export type Canopy = readonly [x: number, y: number, z: number, r: number, ry: number];

/** A tree's crown as upright ellipsoids (TREE.crowns, scaled and squashed): what the camera keeps out of (cameraRig.ts). */
export function canopyBlobs(t: TreeDef): Canopy[] {
  return TREE.crowns.map(([x, y, z, r]) => [...treePoint(t, x, y, z), r * t.s, r * t.s * TREE.squash] as const);
}
