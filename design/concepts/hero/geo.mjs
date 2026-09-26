// Point-list helpers. Shading filters work in the element's own space, so rotations and mirrors
// are baked into coordinates here (a rotated or mirrored <g> would turn the light with it).
import { spline } from "./ink.mjs";

const r1 = (v) => Math.round(v * 10) / 10;
/** Transform points: scale s (or [sx, sy]), rotate deg about the origin, then translate. Keeps sharp flags. */
export function xf(pts, { s = 1, rot = 0, tx = 0, ty = 0, fx = false } = {}) {
  const [sx, sy] = Array.isArray(s) ? s : [s, s];
  const c = Math.cos((rot * Math.PI) / 180), n = Math.sin((rot * Math.PI) / 180);
  return pts.map((p) => {
    const x = p[0] * sx * (fx ? -1 : 1), y = p[1] * sy;
    const q = [x * c - y * n + tx, x * n + y * c + ty];
    if (p[2]) q.push(p[2]);
    return q;
  });
}
export const S = (pts) => spline(pts); // closed smooth
export const poly = (pts) => "M" + pts.map((p) => `${r1(p[0])} ${r1(p[1])}`).join("L") + "Z";
/** Ellipse as points (so it can be transformed like everything else). */
export function ellPts(cx, cy, rx, ry, rot = 0, n = 12) {
  const out = [];
  const c = Math.cos((rot * Math.PI) / 180), s = Math.sin((rot * Math.PI) / 180);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, x = Math.cos(a) * rx, y = Math.sin(a) * ry;
    out.push([cx + x * c - y * s, cy + x * s + y * c]);
  }
  return out;
}
export const ell = (cx, cy, rx, ry, rot = 0) => spline(ellPts(cx, cy, rx, ry, rot));
export const mirror = (pts) => pts.map((p) => (p[2] ? [-p[0], p[1], p[2]] : [-p[0], p[1]]));
/** Linear interpolation between two points. */
export const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
