// The Dusk Fang mark: a crescent (the dusk moon) with a single fang standing in its mouth, the
// fang's root breaking the top of the circle and its tip piercing the lower horn.
//
// Geometry, in grid units u (R = 6u is the mark radius, origin = centre of C1):
//   C1  outer circle, centre O (0, 0), r = 6u
//   C2  cutting circle, r = 4.8u (0.8 R), centre offset 3u from O along the 3:4:5 direction
//       (+2.4u, -1.8u), i.e. 36.87 degrees above the horizontal toward the upper right
//   horns = the two points where C1 and C2 cross; crescent = inside C1, outside C2
//   fang: root cut 2u wide at y = -6.6u (x 0.2u .. 2.2u), tip at (1.0u, +5.4u); each side is one
//       quadratic curve (controls (-0.3u, -1.2u) left and (2.7u, -0.6u) right), so it curves like a tooth
//   gap: where the fang crosses the crescent it is outlined in the background colour, 0.5u wide
//   below 20 px the gap is dropped and both shapes merge into one silhouette.
// Colour rule: 1 colour = one ink; 2 colours = crescent in metal (brass, or steel on steel), fang in
// ember red; on weapons the fang may be lit in surge magenta.

export const GEO = {
  R: 6, c2: [2.4, -1.8], r2: 4.8,
  root: [[0.2, -6.6], [2.2, -6.6]], tip: [1.0, 5.4], ctrlL: [-0.3, -1.2], ctrlR: [2.7, -0.6], gap: 0.5,
};

/** Where C1 and C2 cross (the horn tips): [top, right]. */
export function horns() {
  const { R, c2, r2 } = GEO;
  const d = Math.hypot(...c2), ux = c2[0] / d, uy = c2[1] / d;
  const a = (R * R - r2 * r2 + d * d) / (2 * d), h = Math.sqrt(R * R - a * a);
  const px = ux * a, py = uy * a;
  // perpendicular (-uy, ux)
  const p1 = [px + uy * h, py - ux * h], p2 = [px - uy * h, py + ux * h];
  return p1[1] < p2[1] ? [p1, p2] : [p2, p1];
}

const f1 = (v) => Math.round(v * 100) / 100;
/**
 * Path data for the mark. T maps grid units to the caller's space (translate, rotate: anything
 * that preserves circles), k is its scale, mirrored flips the arc sweeps.
 * Both shapes wind the same way, so their union fills with the default nonzero rule.
 */
export function markPaths(T, k, mirrored = false) {
  const [top, right] = horns().map(T);
  const P = (p) => { const q = T(p); return `${f1(q[0])} ${f1(q[1])}`; };
  const s0 = mirrored ? 1 : 0, s1 = mirrored ? 0 : 1;
  const crescent = `M ${f1(top[0])} ${f1(top[1])} A ${f1(GEO.R * k)} ${f1(GEO.R * k)} 0 1 ${s0} ${f1(right[0])} ${f1(right[1])} A ${f1(GEO.r2 * k)} ${f1(GEO.r2 * k)} 0 1 ${s1} ${f1(top[0])} ${f1(top[1])} Z`;
  const [rl, rr] = GEO.root;
  const fang = `M ${P(rl)} Q ${P(GEO.ctrlL)} ${P(GEO.tip)} Q ${P(GEO.ctrlR)} ${P(rr)} Z`;
  return { crescent, fang };
}

/** The mark centred at (cx, cy) with radius r (= 6u) in plain axis-aligned space. */
export function markAt(cx, cy, r) {
  const k = r / GEO.R;
  return markPaths((p) => [cx + p[0] * k, cy + p[1] * k], k);
}

/**
 * Mark as SVG markup. crescent / fang: fills; gap: background colour for the 0.5u knockout (null
 * drops it, as required below 20 px).
 */
export function markSVG(cx, cy, r, { crescent = "#1c0d30", fang = crescent, gap = null, T = null, k = null, mirrored = false } = {}) {
  const kk = k ?? r / GEO.R;
  const p = T ? markPaths(T, kk, mirrored) : markAt(cx, cy, r);
  const g = gap ? ` stroke="${gap}" stroke-width="${f1(GEO.gap * 2 * kk)}" stroke-linejoin="round" paint-order="stroke"` : "";
  return `<path d="${p.crescent}" fill="${crescent}"/><path d="${p.fang}" fill="${fang}"${g}/>`;
}

import { part } from "./ink.mjs";
import { S, ellPts } from "./geo.mjs";
import { M } from "./mats.mjs";

/** Full-colour metal plate as worn: brass rim, cobalt enamel field, raised brass crescent, ember enamel fang. */
export function markPlate(cx, cy, r) {
  const o = [];
  const R1 = r * 1.34, R2 = r * 1.16;
  o.push(part(S(ellPts(cx, cy, R1, R1, 0, 24)) + " " + S(ellPts(cx, cy, R2, R2, 0, 24).reverse()), M.brass, { v: "m", gloss: true, lw: 2, rule: "evenodd" }));
  o.push(part(S(ellPts(cx, cy, R2, R2, 0, 24)), { c: "#2f4480", ln: "#0f1329", dk: 1 }, { v: "l", lw: 1.2 }));
  const p = markAt(cx, cy, r), k = r / GEO.R;
  o.push(part(p.crescent, M.brass, { v: "s", gloss: true, lw: 1.4 }));
  o.push(`<path d="${p.fang}" fill="none" stroke="#2f4480" stroke-width="${GEO.gap * 2 * k}" stroke-linejoin="round"/>`);
  o.push(part(p.fang, M.lining, { v: "s", gloss: true, lw: 1.2 }));
  return o.join("");
}
