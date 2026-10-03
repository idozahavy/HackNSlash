/**
 * The sun's shadow box in the field (playtest 2 #10: "some shadows are cut off ... in the left side").
 *
 * The arena fits its shadow map to every caster (Babylon's auto-extend) inside a fixed 1-90 m depth slab from
 * a sun 34 m up-sun of the centre (Stage): the 17.5 m arena fits. The field's play area (r ~89 m) did not:
 * Babylon's PCF reads a receiver outside the map's depth range as lit and clips casters past its planes, so
 * shadows ended on a straight line (towerfoot) or were missing from whole courtyards (hollow, riverside), and
 * the fit stretched 2048 texels over ~260 m (12.7 cm, blurry character shadows).
 *
 * In the field the box has a fixed size and follows the hero (Stage.followShadows, once per frame from the
 * View): the light sits `back` m up-sun of him, its position across the sun snapped to whole shadow-map texels
 * so the map's texel grid stays put in the world while he moves (edges do not crawl or shimmer); the depth
 * range holds everything up to the tallest caster wherever its shadow lands in the box, and the frustum-edge
 * falloff fades shadows out toward the border instead of ending them on a new edge (tests/shadow-box.test.ts).
 *
 * Plain math, no Babylon: the tests run it headless.
 */

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface ShadowBoxSpec {
  /** Half the box's width and height across the sun (m): the map spans 2 * half m per side. */
  readonly half: number;
  /** How far up-sun of the hero the light sits (m): the hero's depth in the box. */
  readonly back: number;
  /** Depth range from the light along the sun (m): shadowMinZ 0 .. shadowMaxZ = depth. */
  readonly depth: number;
  /** ShadowGenerator.bias, in clip-space depth (2 units per `depth` m). */
  readonly bias: number;
  /** ShadowGenerator.frustumEdgeFalloff: shadows fade out between light-space radius sqrt(1 - falloff) * half and half. */
  readonly falloff: number;
}

/** Texels per side of the sun's shadow map (Stage's ShadowGenerator). */
export const SHADOW_MAP_SIZE = 2048;

/**
 * The field's box. half 45 m / falloff 0.2: 4.4 cm texels, full-strength shadows to ~40 m round the hero
 * across the sun's azimuth, faded out by 45 m (along it the floor footprint stretches by 1 / sin(sun
 * elevation)); at 35 m / 0.3 a tree's shadow ~30 m ahead of the 6.4 m camera faded out (review of 6fa93eb).
 * back 120 / depth 230: plaza's low sun (33 deg) is the worst case, points 20 m over the floor (the tower's
 * roof, the Giant Sword, the Moon Gate stand up to ~18.4 m) up to ~116 m up-sun of the hero, and the floor
 * ~107 m down-sun of him on the tower's roof. bias 0.00057 = 6.6 cm (x 230 / 2), what the arena's 0.0015 over
 * its 1-90 m slab gives.
 */
export const FIELD_SHADOW_BOX: ShadowBoxSpec = { half: 45, back: 120, depth: 230, bias: 0.00057, falloff: 0.2 };

/** The shadow view's axes: x, y across the map, d along the sun (normalised). */
export interface LightAxes {
  readonly x: Vec3;
  readonly y: Vec3;
  readonly d: Vec3;
}

/**
 * Light-space axes of a sun shining along `dir`, as Babylon's shadow generator builds its view
 * (Matrix.LookAtLH from the light along the direction, up +y): x = up cross d (horizontal), y = d cross x.
 */
export function lightAxes(dir: Readonly<Vec3>, out: LightAxes = { x: { x: 0, y: 0, z: 0 }, y: { x: 0, y: 0, z: 0 }, d: { x: 0, y: 0, z: 0 } }): LightAxes {
  const l = Math.hypot(dir.x, dir.y, dir.z);
  const dx = dir.x / l, dy = dir.y / l, dz = dir.z / l;
  const h = Math.hypot(dx, dz);
  // a sun straight overhead has no up cross d: Babylon falls back to +x
  const xx = h > 0 ? dz / h : 1, xz = h > 0 ? -dx / h : 0;
  out.d.x = dx; out.d.y = dy; out.d.z = dz;
  out.x.x = xx; out.x.y = 0; out.x.z = xz;
  out.y.x = dy * xz; out.y.y = dz * xx - dx * xz; out.y.z = -dy * xx;
  return out;
}

/** Light-space coordinates of `p` for a light at `eye` (m): x, y across the map from its centre, z = depth. */
export function toLight(a: LightAxes, eye: Readonly<Vec3>, p: Readonly<Vec3>, out: Vec3): Vec3 {
  const rx = p.x - eye.x, ry = p.y - eye.y, rz = p.z - eye.z;
  out.x = a.x.x * rx + a.x.y * ry + a.x.z * rz;
  out.y = a.y.x * rx + a.y.y * ry + a.y.z * rz;
  out.z = a.d.x * rx + a.d.y * ry + a.d.z * rz;
  return out;
}

/** One shadow-map texel of a box (m). */
export function shadowTexel(box: ShadowBoxSpec, mapSize = SHADOW_MAP_SIZE): number {
  return (2 * box.half) / mapSize;
}

/**
 * Where the light sits for a box round `focus`: `back` m up-sun of it, its position across the sun rounded to
 * whole texels, so a world point keeps its place in the texel grid wherever the box moves.
 */
export function shadowBoxEye(a: LightAxes, focus: Readonly<Vec3>, box: ShadowBoxSpec, out: Vec3, mapSize = SHADOW_MAP_SIZE): Vec3 {
  const t = shadowTexel(box, mapSize);
  const u = Math.round((a.x.x * focus.x + a.x.y * focus.y + a.x.z * focus.z) / t) * t;
  const v = Math.round((a.y.x * focus.x + a.y.y * focus.y + a.y.z * focus.z) / t) * t;
  const w = a.d.x * focus.x + a.d.y * focus.y + a.d.z * focus.z - box.back;
  out.x = a.x.x * u + a.y.x * v + a.d.x * w;
  out.y = a.x.y * u + a.y.y * v + a.d.y * w;
  out.z = a.x.z * u + a.y.z * v + a.d.z * w;
  return out;
}
