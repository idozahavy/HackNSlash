// The hero's sword "Dusk Fang" and the coat emblem. The sword is authored in its own axis space
// (origin at the guard, +y toward the tip, edge on +x) and baked into figure space with xf(), so
// the toon shading keeps the screen-space light whatever the angle.
import { part, taper, G } from "./ink.mjs";
import { S, poly, xf, ellPts } from "./geo.mjs";
import { M } from "./mats.mjs";

export const BLADE_LEN = 580;

/**
 * Sword with the guard at (x, y), blade pointing along `deg` (0 = straight down, positive turns
 * the tip toward -x... i.e. counter-clockwise on screen), size k. fx mirrors the edge side.
 * parts: which pieces to draw ("blade", "hilt"), so a figure can put the hilt in front of a hand.
 */
export function sword(x, y, deg, k = 1, { fx = false, parts = ["blade", "hilt"], glow = 1, lw = 2 } = {}) {
  const T = (pts) => xf(pts, { s: k, rot: deg, tx: x, ty: y, fx });
  const out = [];
  if (parts.includes("blade")) {
    const blade = [[-26, 12], [-26, 34], [-38, 44, 1], [-26, 56], [-26, 78], [-38, 88, 1], [-26, 100], [-26, 122], [-36, 131, 1], [-26, 140],
      [-24, 470], [-16, 530], [2, 584, 1], [40, 500, 1], [40, 12]];
    out.push(part(poly(T(blade)), M.blade, { v: "m", gloss: true, lw,
      sh: [[poly(T([[-60, 0], [-6, 0], [-6, 600], [-60, 600]])), "#343a50", 0.55]],
      inner: [
        // edge bevel
        `<path d="${poly(T([[27, 12], [40, 12], [40, 500], [2, 584], [8, 552], [27, 494]]))}" fill="${M.edge.c}"/>`,
        `<path d="${poly(T([[33, 12], [40, 12], [40, 500], [2, 584], [5, 560], [33, 497]]))}" fill="#ffffff" opacity="0.7"/>`,
        // glowing fuller
        `<path d="${S(T([[-12, 170], [-4, 160], [4, 170], [4, 420], [-4, 432], [-12, 420]]))}" fill="${M.glow}" opacity="${glow}"/>`,
        `<path d="${S(T([[-5.5, 180], [-4, 176], [-2.5, 180], [-2.5, 410], [-4, 414], [-5.5, 410]]))}" fill="${M.glowCore}" opacity="${glow}"/>`,
        taper(T([[-14, 30], [-14, 150]]), 2.2, { color: "#7a82a8", op: 0.8 }),
      ].join(""),
    }));
  }
  if (parts.includes("hilt")) {
    const grip = [[-11, -6], [11, -6], [10, -94], [-10, -94]];
    const wraps = [];
    for (let i = 0; i < 5; i++) {
      const y0 = -12 - i * 17;
      wraps.push(taper(T([[-10, y0], [10, y0 - 9]]), 2.4, { color: M.wrap.ln, op: 0.9 }));
      wraps.push(taper(T([[10, y0], [-10, y0 - 9]]), 1.6, { color: M.wrap.ln, op: 0.55 }));
    }
    out.push(part(poly(T(grip)), M.wrap, { v: "s", lw, inner: wraps.join("") }));
    // pommel ring
    const ringO = ellPts(0, -112, 17, 17, 0, 16), ringI = ellPts(0, -112, 8, 8, 0, 12);
    out.push(part(S(T(ringO)) + " " + S(T(ringI).reverse()), M.brass, { v: "s", gloss: true, lw, rule: "evenodd" }));
    out.push(part(poly(T([[-8, -92], [8, -92], [6, -98], [-6, -98]])), M.brass, { v: null, lw: 1.2 }));
    // crescent guard with the horns bent toward the blade
    const guard = [[-68, 26, 1], [-56, 2], [-30, -10], [0, -13], [30, -10], [62, 0], [78, 28, 1], [52, 13], [24, 9], [0, 11], [-24, 9], [-48, 13]];
    out.push(part(S(T(guard)), M.steel, { v: "s", gloss: true, lw }));
    out.push(part(S(T(ellPts(0, 0, 13, 13, 0, 12))), M.brass, { v: "xs", gloss: true, lw: 1.4,
      inner: `<path d="${S(T(ellPts(0, 0, 6, 6, 0, 10)))}" fill="${M.glow}"/>` }));
  }
  return out.join("");
}

/** Crescent-and-fang emblem centred on (cx, cy), radius r (flat, for stitching or brass relief). */
export function emblemPath(cx, cy, r) {
  // crescent: outer circle minus a circle shifted up-right, drawn as one closed shape
  const pts = [];
  for (let i = 0; i <= 20; i++) { const a = Math.PI * (0.15 + 1.5 * (i / 20)); pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); }
  for (let i = 20; i >= 0; i--) { const a = Math.PI * (0.15 + 1.5 * (i / 20)); pts.push([cx + r * 0.3 + Math.cos(a) * r * 0.78, cy - r * 0.22 + Math.sin(a) * r * 0.78]); }
  const fang = [[cx - r * 0.18, cy - r * 1.05], [cx + r * 0.2, cy - r * 0.2], [cx + r * 0.02, cy + r * 1.15], [cx - r * 0.28, cy - r * 0.1]];
  return poly(pts) + " " + poly(fang);
}
