// Drawing helpers for the art-direction sheets. The shapes themselves are hand-authored paths in
// the per-style modules; these helpers only wrap them in fill + clipped shade + ink outline.

let clipId = 0;

/**
 * A style's pen: ink colour and line weight shared by every part of every figure in that style.
 * P(d, fill, shades, opts): a filled part. `shades` are [d, fill] shapes clipped to the part, so
 * shadow/highlight shapes can be drawn loosely and still stay inside the part. Outline drawn last.
 * L(d, w, color): an interior ink line (fold, seam, lid). Poly(points, fill): flat facet.
 */
export function pen({ ink, w, prefix }) {
  const P = (d, fill, shades = [], o = {}) => {
    const sw = o.w ?? w;
    let out = `<path d="${d}" fill="${fill}"/>`;
    const rims = o.rims ?? [];
    if (shades.length || rims.length) {
      const id = `${prefix}c${++clipId}`;
      // rims: [d, width, colour] strokes along an edge; clipped, only the inner half shows (a crisp rim light)
      out = `<clipPath id="${id}"><path d="${d}"/></clipPath>` + out +
        `<g clip-path="url(#${id})">${shades.map(([sd, sf, op]) => `<path d="${sd}" fill="${sf}"${op != null ? ` opacity="${op}"` : ""}/>`).join("")}` +
        rims.map(([rd, rw, rc]) => `<path d="${rd}" fill="none" stroke="${rc ?? o.rimColor}" stroke-width="${rw}" stroke-linecap="round" stroke-linejoin="round"/>`).join("") + `</g>`;
    }
    if (sw > 0) out += `<path d="${d}" fill="none" stroke="${o.ink ?? ink}" stroke-width="${sw}" stroke-linejoin="round" stroke-linecap="round"/>`;
    return out;
  };
  const L = (d, lw = w * 0.6, color = ink, o = "") =>
    `<path d="${d}" fill="none" stroke="${color}" stroke-width="${lw}" stroke-linecap="round" stroke-linejoin="round"${o}/>`;
  const F = (d, fill, o = "") => `<path d="${d}" fill="${fill}"${o}/>`;
  const Poly = (pts, fill, edge) =>
    `<polygon points="${pts}" fill="${fill}" stroke="${edge ?? fill}" stroke-width="${edge ? 0.9 : 0.6}" stroke-linejoin="round"/>`;
  return { P, L, F, Poly, ink, w };
}

/** Group with an optional transform. */
export const G = (t, ...kids) => `<g${t ? ` transform="${t}"` : ""}>${kids.join("")}</g>`;
/** Effects group (slash trails): hidden where a <use> sets --fx: none (the silhouette row). */
export const FXG = (...kids) => `<g style="display: var(--fx, inline)">${kids.join("")}</g>`;

const r1 = (v) => Math.round(v * 10) / 10;
const pt = (p) => `${r1(p[0])} ${r1(p[1])}`;

/**
 * Smooth cubic-bezier path through hand-placed points (Catmull-Rom). A point [x, y, 1] is a sharp
 * corner (hair tips, coat points, claws). Closed by default.
 */
export function spline(pts, closed = true) {
  const n = pts.length, t = 1 / 6;
  const P = (i) => (closed ? pts[(i + n) % n] : pts[Math.max(0, Math.min(n - 1, i))]);
  let d = `M ${pt(pts[0])}`;
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2);
    const c1 = p1[2] ? p1 : [p1[0] + (p2[0] - p0[0]) * t, p1[1] + (p2[1] - p0[1]) * t];
    const c2 = p2[2] ? p2 : [p2[0] - (p3[0] - p1[0]) * t, p2[1] - (p3[1] - p1[1]) * t];
    d += ` C ${pt(c1)} ${pt(c2)} ${pt(p2)}`;
  }
  return closed ? d + " Z" : d;
}

/** Offsets of a joint chain: left/right contour points for widths `ws` (one per joint). */
function sides(pts, ws) {
  const L = [], R = [], T = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    let tx = b[0] - a[0], ty = b[1] - a[1];
    const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
    const h = ws[i] / 2;
    L.push([pts[i][0] - ty * h, pts[i][1] + tx * h]);
    R.push([pts[i][0] + ty * h, pts[i][1] - tx * h]);
    T.push([tx, ty]);
  }
  return { L, R, T };
}

/**
 * A limb (or tail, horn, lock of hair) along hand-placed joints with a width per joint: one closed
 * smooth outline with rounded ends, so a bent arm is a single shape with no seam at the elbow.
 * `tip: true` ends it in a point instead of a round cap.
 */
export function tube(pts, ws, { tip = false } = {}) {
  const { L, R, T } = sides(pts, ws);
  const e = pts.length - 1, he = ws[e] / 2, h0 = ws[0] / 2;
  const endCap = tip ? [[pts[e][0], pts[e][1], 1]] : [[pts[e][0] + T[e][0] * he * 0.9, pts[e][1] + T[e][1] * he * 0.9]];
  const startCap = [[pts[0][0] - T[0][0] * h0 * 0.9, pts[0][1] - T[0][1] * h0 * 0.9]];
  const outline = tip ? [...L.slice(0, e), ...endCap, ...R.slice(0, e).reverse(), ...startCap] : [...L, ...endCap, ...R.reverse(), ...startCap];
  return spline(outline);
}

/**
 * Low-poly limb: each segment between joints becomes two flat facets split along the bone, the
 * one facing the upper-left light gets `lit`, the other `dark`. Returns [points, tone] pairs.
 */
export function facetTube(pts, ws, { far = false } = {}) {
  const { L, R } = sides(pts, ws);
  const out = [];
  const s = (p) => `${r1(p[0])},${r1(p[1])}`;
  const [lit, unlit] = far ? ["M", "D"] : ["L", "M"];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const nL = [L[i][0] - a[0], L[i][1] - a[1]];
    const lIsLit = nL[0] + nL[1] < 0; // normal pointing up/left faces the light
    out.push([`${s(L[i])} ${s(L[i + 1])} ${s(b)} ${s(a)}`, lIsLit ? lit : unlit]);
    out.push([`${s(a)} ${s(b)} ${s(R[i + 1])} ${s(R[i])}`, lIsLit ? unlit : lit]);
  }
  return out;
}
