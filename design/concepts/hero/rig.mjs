// 3D landmark rig. The figure is inked in 2D, but its joints and torso cross-sections live in 3D
// (x: hero's left, y: down, z: toward the viewer in the front view) and are projected per view,
// so the 3/4 and side views are genuinely turned (near shoulder wider, far limbs overlapped).
import { spline } from "./ink.mjs";

/** Rotate about the vertical axis by yaw degrees (positive turns the hero to face viewer-right), then orthographic projection. */
export function proj(p, yaw = 0, pitch = 0) {
  const a = (yaw * Math.PI) / 180, b = (pitch * Math.PI) / 180;
  const x = p[0] * Math.cos(a) + p[2] * Math.sin(a);
  const z0 = -p[0] * Math.sin(a) + p[2] * Math.cos(a);
  const y = p[1] * Math.cos(b) - z0 * Math.sin(b);
  const z = p[1] * Math.sin(b) + z0 * Math.cos(b);
  return [x, y, z];
}

/**
 * Torso silhouette from elliptical cross-sections [cx, y, cz, a (half-width), b (half-depth)].
 * Returns the outline path plus per-section left/right/front points (for seams, the V opening,
 * straps) after rotation.
 */
export function sections(secs, yaw = 0, add = 0) {
  const a = (yaw * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const rows = secs.map(([cx, y, cz, ha, hb]) => {
    const A = ha + add, B = hb + add;
    const x0 = cx * c + cz * s;
    const ext = Math.sqrt((A * c) ** 2 + (B * s) ** 2);
    const at = (phi) => [x0 + A * Math.sin(phi) * c + B * Math.cos(phi) * s, y, -A * Math.sin(phi) * s + B * Math.cos(phi) * c];
    return { y, L: [x0 - ext, y], R: [x0 + ext, y], at };
  });
  const d = spline([...rows.map((r) => r.L), ...rows.slice().reverse().map((r) => r.R)]);
  return { d, rows };
}

/** Blend two limb profiles (same rows) by t (0 = p, 1 = q), optionally swapping q's sides. */
export function blendProfile(p, q, t, swapQ = false) {
  return p.map((row, i) => {
    const r = q[i] ?? q.at(-1);
    const [qa, qb] = swapQ ? [r[2], r[1]] : [r[1], r[2]];
    return [row[0], row[1] * (1 - t) + qa * t, row[2] * (1 - t) + qb * t];
  });
}
