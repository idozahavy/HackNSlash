// Drawing kit for the hero concept sheet (design/concepts/hero.html).
//
// Rendering model (a 2D stand-in for a 3D anime toon shader):
// - every part is a filled shape; its outline is drawn UNDER the fill as a stroke plus a copy of
//   the stroke offset away from the key light, so line weight is thin on the lit side and heavy on
//   the shadow side, with no per-line bookkeeping;
// - the fill goes through a "toon" SVG filter: the part's alpha is blurred into a height field
//   (a rounded, vinyl-like volume) and compared with a copy shifted toward the key light; where the
//   surface turns away from the light a hard-edged cel shadow (multiply tint) appears, and where it
//   turns toward the dusk sun (back right) a thin warm rim light. Offsets and blurs are in user
//   units, so the shading is identical at every zoom and device pixel ratio;
// - hand-drawn shade shapes (cast shadows, occlusion, folds) and gloss shapes are clipped to the part.
//
// Light: key from upper left front (cool sky), dusk sun rim from the right and slightly behind.

import { spline } from "../src/lib.mjs";
export { spline };

export const LIGHT = [-0.55, -0.83]; // 2D direction toward the key light
export const SUN = [0.97, -0.25]; // 2D direction toward the dusk sun (rim)
export const SHADE_TINT = "#b7a2d9"; // anime multiply layer: lavender
export const DEEP_TINT = "#8f76b8"; // second, deeper tone for occlusions (multiplied on top of shade)
export const RIM = "#ffb27a";

// ---------------------------------------------------------------- colour
const hx = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const toHex = (c) => "#" + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("");
export const mul = (a, b) => { const A = hx(a), B = hx(b); return toHex(A.map((v, i) => (v * B[i]) / 255)); };
export const mix = (a, b, t) => { const A = hx(a), B = hx(b); return toHex(A.map((v, i) => v + (B[i] - v) * t)); };
export const shade = (c, dk) => mul(c, dk ? "#7462a6" : SHADE_TINT);
export const deep = (c, dk) => mul(shade(c, dk), DEEP_TINT);

// ---------------------------------------------------------------- geometry
const r1 = (v) => Math.round(v * 10) / 10;
/** Sample a Catmull-Rom curve through pts (same curve as spline()) into n points per segment. */
export function sample(pts, closed = false, n = 10) {
  const N = pts.length, out = [];
  const P = (i) => (closed ? pts[(i + N) % N] : pts[Math.max(0, Math.min(N - 1, i))]);
  const segs = closed ? N : N - 1;
  for (let i = 0; i < segs; i++) {
    const p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2);
    const c1 = p1[2] ? p1 : [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = p2[2] ? p2 : [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    for (let k = 0; k < n; k++) {
      const t = k / n, u = 1 - t;
      out.push([
        u * u * u * p1[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * p2[0],
        u * u * u * p1[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * p2[1],
      ]);
    }
  }
  if (!closed) out.push([pts[N - 1][0], pts[N - 1][1]]);
  return out;
}

/**
 * A tapered ink line along a smooth curve through `pts`, drawn as a filled shape.
 * w: max width; a, b: start/end widths as a fraction of w (0 = sharp tip). The profile swells in
 * the middle (a brush stroke), `bias` moves the thickest point (0..1).
 */
export function taper(pts, w, { a = 0.15, b = 0.15, bias = 0.5, color = "#1b1426", op } = {}) {
  const s = sample(pts, false, 12);
  const n = s.length, Lft = [], Rgt = [];
  for (let i = 0; i < n; i++) {
    const p = s[Math.max(0, i - 1)], q = s[Math.min(n - 1, i + 1)];
    let tx = q[0] - p[0], ty = q[1] - p[1];
    const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
    const t = i / (n - 1);
    const e = t < bias ? a + (1 - a) * Math.sin((t / bias) * Math.PI / 2) : b + (1 - b) * Math.sin(((1 - t) / (1 - bias)) * Math.PI / 2);
    const h = (w * e) / 2;
    Lft.push([s[i][0] - ty * h, s[i][1] + tx * h]);
    Rgt.push([s[i][0] + ty * h, s[i][1] - tx * h]);
  }
  const all = [...Lft, ...Rgt.reverse()];
  const d = "M" + all.map((p) => `${r1(p[0])} ${r1(p[1])}`).join("L") + "Z";
  return `<path d="${d}" fill="${color}"${op != null ? ` opacity="${op}"` : ""}/>`;
}

/** Offset joint chain -> closed smooth outline (limb, lock, strap). ws: width per joint, or [left, right]. */
export function tube(pts, ws, { tip = false, tip0 = false } = {}) {
  const L = [], R = [], T = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    let tx = b[0] - a[0], ty = b[1] - a[1];
    const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
    const w = ws[i], hl = (Array.isArray(w) ? w[0] : w / 2), hr = (Array.isArray(w) ? w[1] : w / 2);
    L.push([pts[i][0] - ty * hl, pts[i][1] + tx * hl]);
    R.push([pts[i][0] + ty * hr, pts[i][1] - tx * hr]);
    T.push([tx, ty]);
  }
  const e = pts.length - 1;
  const he = (Array.isArray(ws[e]) ? (ws[e][0] + ws[e][1]) / 2 : ws[e] / 2);
  const h0 = (Array.isArray(ws[0]) ? (ws[0][0] + ws[0][1]) / 2 : ws[0] / 2);
  const end = tip ? [[pts[e][0], pts[e][1], 1]] : [[pts[e][0] + T[e][0] * he * 0.85, pts[e][1] + T[e][1] * he * 0.85]];
  const start = tip0 ? [[pts[0][0], pts[0][1], 1]] : [[pts[0][0] - T[0][0] * h0 * 0.85, pts[0][1] - T[0][1] * h0 * 0.85]];
  const Ls = tip ? L.slice(0, e) : L, Rs = tip ? R.slice(0, e) : R;
  const L2 = tip0 ? Ls.slice(1) : Ls, R2 = tip0 ? Rs.slice(1) : Rs;
  return spline([...L2, ...end, ...R2.reverse(), ...start]);
}

/** Mirror a point list across x = 0. */
export const flip = (pts) => pts.map((p) => [-p[0], p[1], p[2]]);
export const G = (t, ...kids) => `<g${t ? ` transform="${t}"` : ""}>${kids.join("")}</g>`;

// ---------------------------------------------------------------- filters
/**
 * Toon filter: D is the cel-shadow crescent depth in user units (the shape moved toward the key
 * light by D; what it no longer covers is in shadow). The terminator is rounded by a blur of
 * D * soft before thresholding. Rim: the same trick toward the dusk sun with depth `rimD`.
 * `gloss` adds the vinyl banana highlight: a band inset from the lit edge, trimmed at both ends.
 */
export function toonFilter(id, D, { gloss = false, rim = 0, rimD, soft = 0.3, shadow = 1, deepD = 0, tintHex = SHADE_TINT } = {}) {
  const [lx, ly] = LIGHT, [sx, sy] = SUN;
  const t = hx(tintHex).map((v) => (v / 255).toFixed(3));
  const dp = hx(DEEP_TINT).map((v) => (v / 255).toFixed(3));
  const rc = hx(RIM).map((v) => (v / 255).toFixed(3));
  const tint = (c, name, inp, a = 1) => `<feColorMatrix in="${inp}" type="matrix" values="0 0 0 0 ${c[0]} 0 0 0 0 ${c[1]} 0 0 0 0 ${c[2]} 0 0 0 ${a} 0" result="${name}"/>`;
  const thr = (inp, name, s = 4) => `<feComponentTransfer in="${inp}" result="${name}"><feFuncA type="linear" slope="${s}" intercept="${-(s - 1) / 2}"/></feComponentTransfer>`;
  const Dr = rimD ?? Math.max(1.1, Math.min(5, D * 0.22));
  let f = `<filter id="${id}" filterUnits="userSpaceOnUse" x="-3000" y="-3000" width="6000" height="6000" color-interpolation-filters="sRGB">`;
  let last = "SourceGraphic";
  if (shadow > 0) {
    f += `<feOffset in="SourceAlpha" dx="${r1(lx * D)}" dy="${r1(ly * D)}" result="o1"/>
<feGaussianBlur in="o1" stdDeviation="${r1(Math.max(0.5, D * soft))}" result="o1b"/>${thr("o1b", "o1t", 5)}
<feComposite in="SourceAlpha" in2="o1t" operator="out" result="sh"/>
${tint(t, "shc", "sh", shadow)}<feBlend in="shc" in2="SourceGraphic" mode="multiply" result="b1"/>`;
    last = "b1";
    if (deepD > 0) {
      f += `<feOffset in="SourceAlpha" dx="${r1(lx * deepD)}" dy="${r1(ly * deepD)}" result="o3"/>
<feGaussianBlur in="o3" stdDeviation="${r1(Math.max(0.5, deepD * 0.5))}" result="o3b"/>${thr("o3b", "o3t", 5)}
<feComposite in="SourceAlpha" in2="o3t" operator="out" result="dsh"/>
${tint(dp, "dshc", "dsh", 0.6)}<feBlend in="dshc" in2="b1" mode="multiply" result="b2"/>`;
      last = "b2";
    }
  }
  if (rim > 0) {
    f += `<feOffset in="SourceAlpha" dx="${r1(-sx * Dr)}" dy="${r1(-sy * Dr)}" result="o2"/>
<feGaussianBlur in="o2" stdDeviation="${r1(Math.max(0.35, Dr * 0.3))}" result="o2b"/>${thr("o2b", "o2t", 3)}
<feComposite in="SourceAlpha" in2="o2t" operator="out" result="rm"/>
${tint(rc, "rmc", "rm", rim)}<feBlend in="rmc" in2="${last}" mode="screen" result="b3"/>`;
    last = "b3";
  }
  if (gloss) {
    const a = D * 0.75, b = D * 0.28, c = D * 1.1, px = -ly, py = lx;
    f += `<feOffset in="SourceAlpha" dx="${r1(-lx * a)}" dy="${r1(-ly * a)}" result="ga"/>
<feOffset in="SourceAlpha" dx="${r1(-lx * b)}" dy="${r1(-ly * b)}" result="gb"/>
<feComposite in="gb" in2="ga" operator="out" result="gc"/>
<feOffset in="SourceAlpha" dx="${r1(px * c)}" dy="${r1(py * c)}" result="gp"/>
<feOffset in="SourceAlpha" dx="${r1(-px * c)}" dy="${r1(-py * c)}" result="gm"/>
<feComposite in="gc" in2="gp" operator="in" result="gd"/><feComposite in="gd" in2="gm" operator="in" result="ge"/>
<feGaussianBlur in="ge" stdDeviation="${r1(Math.max(0.5, D * 0.12))}" result="gf"/>${thr("gf", "gg", 3)}
<feColorMatrix in="gg" type="matrix" values="0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 0.85 0" result="gh"/>
<feComposite in="gh" in2="SourceAlpha" operator="in" result="gi"/><feComposite in="gi" in2="${last}" operator="over"/>`;
  }
  return f + `</filter>`;
}

export const SIZES = { xs: 3, s: 6, m: 10, l: 16, xl: 24, xxl: 36 };
export const DARK_TINT = "#7462a6"; // dark materials need a stronger multiply to read
export function filters() {
  let out = "";
  for (const [k, D] of Object.entries(SIZES)) {
    out += toonFilter(`tn-${k}`, D);
    out += toonFilter(`tg-${k}`, D, { gloss: true });
    out += toonFilter(`td-${k}`, D, { tintHex: DARK_TINT });
    out += toonFilter(`tdg-${k}`, D, { gloss: true, tintHex: DARK_TINT });
  }
  // flat: no volume shading, rim only (straps, trims, lining seen edge-on)
  out += toonFilter("tn-flat", 1, { shadow: 0, rim: 0.8 });
  out += toonFilter("td-flat", 1, { shadow: 0, rim: 0.8 });
  out += `<filter id="sil" filterUnits="userSpaceOnUse" x="-3000" y="-3000" width="6000" height="6000" color-interpolation-filters="sRGB"><feFlood flood-color="#120d18"/><feComposite in2="SourceAlpha" operator="in"/></filter>`;
  return out;
}

// ---------------------------------------------------------------- parts
let uid = 0;
export const nextId = (p = "c") => `${p}${++uid}`;

/**
 * A filled part: outline under it (heavy on the side away from the key light), toon-shaded fill,
 * clipped hand shades and gloss. mat: { c: fill, ln: line colour }.
 * o.lw: outline width (outside the shape) on the lit side; o.heavy: extra width on the shadow side.
 * o.v: volume size key for the toon filter ("s", "m", "l", ...), o.gloss: vinyl highlight band.
 * o.sh: [[d, tone]] with tone "s" (shade), "d" (deep), "hi" (lighter), or a colour; o.gl: [d] gloss shapes.
 */
export function part(d, mat, o = {}) {
  const lw = o.lw ?? 1.6, heavy = o.heavy ?? lw * 0.9;
  const ln = o.ln ?? mat.ln;
  const ox = r1(-LIGHT[0] * heavy), oy = r1(-LIGHT[1] * heavy);
  const fr = o.rule ? ` fill-rule="${o.rule}" clip-rule="${o.rule}"` : "";
  let out = "";
  if (lw > 0) {
    out += `<path d="${d}" transform="translate(${ox} ${oy})" fill="${ln}"${fr} stroke="${ln}" stroke-width="${r1(lw * 2)}" stroke-linejoin="round"/>`;
    out += `<path d="${d}" fill="${ln}"${fr} stroke="${ln}" stroke-width="${r1(lw * 2)}" stroke-linejoin="round"/>`;
  }
  const fam = mat.dk ? (o.gloss ? "tdg" : "td") : (o.gloss ? "tg" : "tn");
  const f = o.v === null ? "" : ` filter="url(#${fam}-${o.v ?? "m"})"`;
  out += `<path d="${d}" fill="${mat.c}"${fr}${f}/>`;
  const sh = o.sh ?? [], gl = o.gl ?? [], extra = o.inner ?? "";
  if (sh.length || gl.length || extra) {
    const id = nextId();
    const tone = (t) => (t === "s" ? shade(mat.c, mat.dk) : t === "d" ? deep(mat.c, mat.dk) : t === "hi" ? mix(mat.c, "#ffffff", 0.35) : t === "rim" ? mix(mat.c, RIM, 0.75) : t);
    out += `<clipPath id="${id}"><path d="${d}"${fr}/></clipPath><g clip-path="url(#${id})">` +
      sh.map(([sd, t, op]) => `<path d="${sd}" fill="${tone(t)}"${op != null ? ` opacity="${op}"` : ""}/>`).join("") +
      extra +
      gl.map((gd) => (Array.isArray(gd) ? `<path d="${gd[0]}" fill="#ffffff" opacity="${gd[1]}"/>` : `<path d="${gd}" fill="#ffffff" opacity="0.92"/>`)).join("") +
      `</g>`;
  }
  return `<g>${out}</g>`;
}

/** Outer contour for a whole figure: dilated alpha, heavier toward the shadow side. */
export function contourFilter(id, w, color = "#140e1c", rimW = w * 1.5) {
  const ox = r1(-LIGHT[0] * w * 0.9), oy = r1(-LIGHT[1] * w * 0.9);
  const rc = hx(RIM).map((v) => (v / 255).toFixed(3));
  return `<filter id="${id}" filterUnits="userSpaceOnUse" x="-3000" y="-3000" width="6000" height="6000" color-interpolation-filters="sRGB">
<feMorphology in="SourceAlpha" operator="dilate" radius="${w}" result="d1"/>
<feOffset in="d1" dx="${ox}" dy="${oy}" result="d2"/>
<feMerge result="d3"><feMergeNode in="d1"/><feMergeNode in="d2"/></feMerge>
<feGaussianBlur in="d3" stdDeviation="0.5" result="d4"/>
<feComponentTransfer in="d4" result="d5"><feFuncA type="linear" slope="3" intercept="-1"/></feComponentTransfer>
<feFlood flood-color="${color}"/><feComposite in2="d5" operator="in" result="ink"/>
<feOffset in="SourceAlpha" dx="${r1(-SUN[0] * rimW)}" dy="${r1(-SUN[1] * rimW)}" result="r0"/>
<feGaussianBlur in="r0" stdDeviation="${r1(rimW * 0.3)}" result="r1"/>
<feComponentTransfer in="r1" result="r2"><feFuncA type="linear" slope="3" intercept="-1"/></feComponentTransfer>
<feComposite in="SourceAlpha" in2="r2" operator="out" result="r3"/>
<feColorMatrix in="r3" type="matrix" values="0 0 0 0 ${rc[0]} 0 0 0 0 ${rc[1]} 0 0 0 0 ${rc[2]} 0 0 0 0.95 0" result="r4"/>
<feBlend in="r4" in2="SourceGraphic" mode="screen" result="lit"/>
<feMerge><feMergeNode in="ink"/><feMergeNode in="lit"/></feMerge>
</filter>`;
}
