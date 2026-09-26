// Anatomy kit: limbs are fleshed along a 3-joint skeleton (root, middle, end) from a width profile
// that encodes the muscle landmarks (deltoid, biceps, brachioradialis; quads, knee, calf bulges
// at their different heights on the two sides). One profile, any pose: the spline through the
// offset points gives the alternating S-contours of a real limb.
import { spline } from "./ink.mjs";

const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

// [t, sideA, sideB]: t 0..1 on the upper bone, 1..2 on the lower. Widths are half-widths.
// Front/back views: A = outer (away from the body), B = inner.
export const ARM_FRONT = [[0, 17, 15], [0.3, 19.5, 14], [0.55, 16, 13.5], [0.75, 14, 14.5], [1, 12.5, 12], [1.22, 15.5, 13.5], [1.55, 12.5, 11.5], [2, 9.5, 9]];
export const LEG_FRONT = [[0, 31, 18], [0.22, 31, 23], [0.55, 27, 21], [0.85, 20, 19.5], [1, 17.5, 16], [1.18, 20.5, 17], [1.36, 18, 19.5], [1.7, 12.5, 12.5], [2, 10.5, 10.5]];
// Side views: A = front of the body, B = back.
export const ARM_SIDE = [[0, 18, 18], [0.3, 17, 18.5], [0.6, 15.5, 14], [0.8, 14.5, 13], [1, 12, 13], [1.2, 14.5, 13.5], [1.55, 12, 11], [2, 9, 8.5]];
export const LEG_SIDE = [[0, 30, 34], [0.18, 30, 33], [0.5, 27.5, 24], [0.85, 20, 17.5], [1, 19, 15.5], [1.15, 15, 22], [1.35, 12.5, 22], [1.65, 11, 13.5], [2, 11, 10.5]];

/**
 * Limb outline along joints [a, b, c] with profile rows [t, wA, wB]. `flip` swaps which geometric
 * side gets A (so the same profile serves a left and a right limb). k scales widths; add adds
 * clothing thickness to both sides. Returns { d, pts } (pts: the outline points, for reuse).
 */
export function limb(joints, profile, { flip = false, k = 1, add = 0, capA = 0.9, capB = 0.8, ext = [0, 0] } = {}) {
  const [a, b, c] = joints;
  const at = (t) => (t <= 1 ? lerp(a, b, t) : lerp(b, c, t - 1));
  const dirAt = (t) => {
    const e = 0.04, p = at(Math.max(0, t - e)), q = at(Math.min(2, t + e));
    let dx = q[0] - p[0], dy = q[1] - p[1];
    // smooth the bend: average the two bone directions near the joint
    if (Math.abs(t - 1) < 0.12) {
      const d1 = [b[0] - a[0], b[1] - a[1]], d2 = [c[0] - b[0], c[1] - b[1]];
      const l1 = Math.hypot(...d1), l2 = Math.hypot(...d2);
      dx = d1[0] / l1 + d2[0] / l2; dy = d1[1] / l1 + d2[1] / l2;
    }
    const l = Math.hypot(dx, dy) || 1;
    return [dx / l, dy / l];
  };
  const L = [], R = [];
  for (const [t, wA, wB] of profile) {
    const p = at(t), [tx, ty] = dirAt(t);
    const [wl, wr] = flip ? [wB, wA] : [wA, wB];
    L.push([p[0] - ty * (wl * k + add), p[1] + tx * (wl * k + add)]);
    R.push([p[0] + ty * (wr * k + add), p[1] - tx * (wr * k + add)]);
  }
  const [t0x, t0y] = dirAt(0), [t1x, t1y] = dirAt(2);
  const w0 = (profile[0][1] + profile[0][2]) * 0.5 * k + add, w1 = (profile.at(-1)[1] + profile.at(-1)[2]) * 0.5 * k + add;
  const start = [a[0] - t0x * (w0 * capA + ext[0]), a[1] - t0y * (w0 * capA + ext[0])];
  const end = [c[0] + t1x * (w1 * capB + ext[1]), c[1] + t1y * (w1 * capB + ext[1])];
  const pts = [...L, end, ...R.reverse(), start];
  return { d: spline(pts), L, R };
}

/** Point on the skeleton at t (for placing folds, cuffs, straps). */
export function boneAt(joints, t) {
  const [a, b, c] = joints;
  return t <= 1 ? lerp(a, b, t) : lerp(b, c, t - 1);
}

/** Cross-section segment at t: [left point, right point] with half widths wl, wr. */
export function across(joints, t, wl, wr = wl) {
  const [a, b, c] = joints;
  const p = boneAt(joints, t);
  const q = t < 1 ? b : c, r = t < 1 ? a : b;
  let dx = q[0] - r[0], dy = q[1] - r[1];
  const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
  return [[p[0] - dy * wl, p[1] + dx * wl], [p[0] + dy * wr, p[1] - dx * wr]];
}
