// Acting face parts: eyes with lids that move, brows, mouths. Local shapes are authored for an eye
// whose outer corner is at +x (side = +1); side = -1 mirrors the shape (highlights stay put, the
// light does not mirror).
import { taper, shade } from "./ink.mjs";
import { S, ell, xf } from "./geo.mjs";
import { M } from "./mats.mjs";

let gid = 0;
const rot = (pts, deg, c) => xf(pts.map((p) => [p[0] - c[0], p[1] - c[1]]), { rot: deg, tx: c[0], ty: c[1] });

/**
 * Eye centred on (cx, cy). sx: horizontal compression (3/4 far eye ~0.7). open: vertical scale.
 * drop: upper lid lowered (0..1, half lid ~0.45). lift: lower lid raised (squint). slant: inner
 * corner of the upper lid pulled down (anger). tilt: whole eye rotation, outer corner up.
 * iris: iris size, pupil: pupil size, look: iris offset.
 */
export function eyeA(cx, cy, side, o = {}) {
  const { sx = 1, open = 1, drop = 0, lift = 0, slant = 0, tilt = 0, iris = 1, pupil = 1, look = [0, 0], lash = 1, k = 1 } = o;
  const id = `ea${++gid}`;
  const topBase = [[-16, 1], [-10, -5.5], [0, -7.8], [10, -6.8], [16, -2.2]];
  const w = [0.3, 0.8, 1, 0.9, 0.5];
  const top = topBase.map(([x, y], i) => [x, y + drop * 11 * w[i] + slant * 5 * ((16 - x) / 32) ** 1.4]);
  const bot = [[12.5, 5], [3, 8], [-8, 7]].map(([x, y], i) => [x, y - lift * [5, 6.5, 5][i]]);
  const place = (pts) => rot(xf(pts, { s: [side * sx * k, open * k], tx: cx, ty: cy }), tilt * side, [cx, cy]);
  const sclera = place([...top, ...bot]);
  const ic = [cx + look[0] * k, cy + (0.5 + look[1]) * k];
  const ir = [7.2 * iris * sx * k, 9.2 * iris * k];
  const grad = `<linearGradient id="${id}g" x1="0" y1="${ic[1] - ir[1]}" x2="0" y2="${ic[1] + ir[1]}" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="${M.iris[0]}"/><stop offset="0.5" stop-color="${M.iris[1]}"/><stop offset="1" stop-color="${M.iris[2]}"/></linearGradient>`;
  const lidShadow = place([[-18, -12], [18, -12], ...top.slice().reverse().map(([x, y]) => [x, y + 3.2])]);
  const out = [];
  out.push(`<defs>${grad}<clipPath id="${id}c"><path d="${S(sclera)}"/></clipPath></defs>`);
  out.push(`<g clip-path="url(#${id}c)"><path d="${S(sclera)}" fill="${M.white.c}"/>
<path d="${S(lidShadow)}" fill="#cbbde2"/>
<path d="${ell(ic[0], ic[1], ir[0], ir[1])}" fill="url(#${id}g)" stroke="#4a1a08" stroke-width="${0.9 * k}"/>
<path d="${ell(ic[0], ic[1] + 0.6 * k, ir[0] * 0.42 * pupil, ir[1] * 0.5 * pupil)}" fill="#2b0d06"/>
<path d="${S(place([[-18, -14], [18, -14], ...top.slice().reverse().map(([x, y]) => [x, y + 4.2])]))}" fill="#5a2a1a" opacity="0.35"/>
<path d="${ell(ic[0] - 3 * k * sx, ic[1] - 3.6 * k, 2.6 * k * Math.max(0.7, sx), 2.2 * k, -20)}" fill="#fff"/>
<path d="${ell(ic[0] + 3 * k * sx, ic[1] + 4.2 * k, 1.1 * k, 1 * k)}" fill="#fff" opacity="0.9"/></g>`);
  // lash line: thick, heavier toward the outer corner, with a flick
  const lashPts = place([[-17, 1.8], ...top.slice(1).map(([x, y]) => [x, y - 1.1]), [19.5, 1.4 + drop * 4]]);
  out.push(taper(lashPts, 4.6 * k * lash, { a: 0.3, b: 0.15, bias: 0.72, color: M.lash }));
  out.push(taper(place([[14, top[4][1] - 1], [20, top[4][1] - 0.2], [23.5, top[4][1] + 3.2]]), 2.2 * k, { a: 0.8, b: 0, bias: 0.2, color: M.lash }));
  out.push(taper(place(bot.map(([x, y]) => [x, y + 0.6])), 1.7 * k, { a: 0.6, b: 0.1, bias: 0.3, color: "#7a3a34" }));
  // lid crease follows the lid
  out.push(taper(place(top.slice(1, 5).map(([x, y]) => [x * 0.85, y - 5.2 - drop * 2])), 1.3 * k, { a: 0.1, b: 0.1, color: "#a86a60", op: 0.75 }));
  return out.join("");
}

/** Brow along pts (inner end first): heavy at the inner end, tapering out. */
export const brow = (pts, w = 5.4) => taper(pts, w, { a: 0.95, b: 0.1, bias: 0.3, color: M.brow });

/**
 * Mouth shapes around centre (mx, my), width w, far-side compression f (3/4 view: the far corner
 * is at +x and shorter). kind: smirk | grin | firm | oh | shout.
 */
export function mouth(kind, mx, my, w = 24, f = 0.7) {
  const X = (t) => (t < 0 ? mx + t * w * 0.5 : mx + t * w * 0.5 * f);
  const lip = "#6e2c2c", inside = "#5a1622", tongue = "#d66a74", teeth = "#fbf6fb";
  const o = [];
  if (kind === "firm") {
    o.push(taper([[X(-1), my + 0.5], [X(-0.3), my + 1], [X(0.4), my + 0.4], [X(1), my + 1.2]], 2.4, { a: 0.4, b: 0.35, color: lip }));
    o.push(taper([[X(-0.3), my + 7], [X(0.3), my + 6.8]], 1.6, { color: "#b86a60", op: 0.55 }));
  } else if (kind === "smirk") {
    o.push(taper([[X(-1), my + 1.5], [X(-0.2), my + 1.8], [X(0.5), my], [X(1), my - 3.5]], 2.4, { a: 0.35, b: 0.5, color: lip }));
    o.push(taper([[X(0.86), my - 5], [X(1.08), my - 2.5]], 1.4, { color: lip, op: 0.7 }));
    o.push(taper([[X(-0.25), my + 7.5], [X(0.35), my + 7]], 1.6, { color: "#b86a60", op: 0.55 }));
  } else if (kind === "grin") {
    // lopsided open grin: wide on the near side, upper teeth and a single fang
    const outer = [[X(-1), my - 1], [X(-0.4), my + 1.5], [X(0.3), my + 0.5], [X(1), my - 5, 1], [X(0.7), my + 5], [X(0.1), my + 9], [X(-0.6), my + 6]];
    o.push(`<path d="${S(outer)}" fill="${inside}"/>`);
    o.push(`<defs><clipPath id="mg${++gid}"><path d="${S(outer)}"/></clipPath></defs><g clip-path="url(#mg${gid})">
<path d="${S([[X(-1.2), my - 4], [X(1.2), my - 8], [X(1.2), my + 3.2], [X(0.2), my + 4.6], [X(-1.2), my + 3.4]])}" fill="${teeth}"/>
<path d="${S([[X(-0.7), my + 9], [X(0.1), my + 5.5], [X(0.8), my + 8], [X(0.1), my + 12]])}" fill="${tongue}"/></g>`);
    o.push(`<path d="${S([[X(-0.62), my + 2.6], [X(-0.48), my + 2.8], [X(-0.55), my + 6.2, 1]])}" fill="${teeth}" stroke="${lip}" stroke-width="0.6"/>`);
    o.push(taper(outer.slice(0, 4).map((p) => [p[0], p[1]]), 2.4, { a: 0.3, b: 0.4, color: lip }));
    o.push(taper([[X(-1), my - 1], [X(-0.6), my + 6], [X(0.1), my + 9], [X(0.7), my + 5]], 1.3, { a: 0.3, b: 0.3, color: lip, op: 0.8 }));
    o.push(taper([[X(-1.18), my - 3], [X(-1.02), my + 0.2]], 1.4, { color: lip, op: 0.7 }));
  } else if (kind === "oh") {
    const outer = [[X(-0.45), my], [X(-0.2), my - 3], [X(0.25), my - 2.5], [X(0.45), my + 1], [X(0.3), my + 7], [X(-0.2), my + 7.5]];
    o.push(`<path d="${S(outer)}" fill="${inside}" stroke="${lip}" stroke-width="1.6" stroke-linejoin="round"/>`);
    o.push(`<path d="${S([[X(-0.25), my + 5.5], [X(0.2), my + 4.2], [X(0.28), my + 6.6], [X(-0.15), my + 7]])}" fill="${tongue}"/>`);
  } else if (kind === "shout") {
    const outer = [[X(-1.05), my - 2], [X(-0.3), my - 4], [X(0.5), my - 4.5], [X(1.05), my - 3], [X(0.8), my + 9], [X(0.1), my + 15], [X(-0.7), my + 11]];
    o.push(`<path d="${S(outer)}" fill="${inside}"/>`);
    o.push(`<defs><clipPath id="ms${++gid}"><path d="${S(outer)}"/></clipPath></defs><g clip-path="url(#ms${gid})">
<path d="${S([[X(-1.3), my - 8], [X(1.3), my - 8], [X(1.3), my - 0.2], [X(0), my + 0.8], [X(-1.3), my - 0.4]])}" fill="${teeth}"/>
<path d="${S([[X(-1.3), my + 16], [X(1.3), my + 16], [X(1.3), my + 9.2], [X(0), my + 11.2], [X(-1.3), my + 9]])}" fill="${teeth}"/>
<path d="${S([[X(-0.6), my + 12], [X(0.1), my + 8], [X(0.7), my + 11], [X(0.1), my + 14.5]])}" fill="${tongue}"/></g>`);
    o.push(`<path d="${S([[X(-0.72), my - 0.8], [X(-0.56), my - 0.6], [X(-0.64), my + 3, 1]])}" fill="${teeth}" stroke="${lip}" stroke-width="0.6"/>`);
    o.push(taper([[X(-1.05), my - 2], [X(-0.3), my - 4], [X(0.5), my - 4.5], [X(1.05), my - 3]], 2.4, { a: 0.4, b: 0.4, color: lip }));
    o.push(taper([[X(-1.05), my - 2], [X(-0.7), my + 11], [X(0.1), my + 15], [X(0.8), my + 9], [X(1.05), my - 3]], 1.6, { a: 0.3, b: 0.3, color: lip }));
  }
  return o.join("");
}
