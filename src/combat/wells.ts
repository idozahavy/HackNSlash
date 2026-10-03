import type { Vec3 } from "./types";

/**
 * Clump layout for the Gravity / Magnet wells (round 9). Pure math, no Babylon: the sim (World) places
 * each victim on a spinning shell round the well's centre; the view reads the same shell through
 * World.fields. Victims spread over a band of a sphere (golden-angle spiral), sized so their
 * silhouettes cover only part of it: up close the clump reads as distinct bodies being crushed
 * together, not one dark blob.
 */

/**
 * Victims turn to face the well's centre at most this fast (rad/s): a half turn takes ~0.3 s of the pull instead
 * of snapping round on the capture step (playtest 2 #9; the clump spins far slower, so they keep facing it).
 */
export const WELL_TURN = 10;

/** Share of the shell band the victims' silhouettes cover (below 1 leaves visible gaps between bodies). */
export const CLUMP_FILL = 0.55;
/** The band the victims spread over, as the cosine of the angle from straight up: never right under the centre (where the hero stands under Gravity). */
export const CLUMP_UP = 0.85;
export const CLUMP_DOWN = -0.45;
const GOLDEN = Math.PI * (3 - Math.sqrt(5));

/** How much room one victim needs on the shell (m): its width, or most of its height for tall ones. */
export function clumpSize(radius: number, height: number): number {
  return Math.max(radius, height * 0.45);
}

/** Shell radius (m) that fits victims of these sizes at CLUMP_FILL; never under `min`. */
export function clumpShell(sizes: readonly number[], min: number): number {
  let area = 0;
  for (const s of sizes) area += s * s;
  // n discs of radius s on the band of a sphere of radius R: 2 pi R^2 (up - down) * fill >= sum(pi s^2)
  return Math.max(min, Math.sqrt(area / (2 * (CLUMP_UP - CLUMP_DOWN) * CLUMP_FILL)));
}

/** Unit direction of victim `i` of `n` on the shell (a lone victim sits at the centre: zero vector). */
export function clumpDir(i: number, n: number, out: Vec3): Vec3 {
  if (n <= 1) {
    out.x = out.y = out.z = 0;
    return out;
  }
  const u = CLUMP_UP - ((CLUMP_UP - CLUMP_DOWN) * (i + 0.5)) / n;
  const ring = Math.sqrt(1 - u * u);
  const a = i * GOLDEN;
  out.x = ring * Math.sin(a);
  out.y = u;
  out.z = ring * Math.cos(a);
  return out;
}
