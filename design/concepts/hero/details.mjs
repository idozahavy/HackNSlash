// Key detail call-outs: sword, gauntlet fist, open glove, boot, coat emblem. Each returns SVG in its
// own local space (see the viewBox the page gives it).
import { part, taper, tube } from "./ink.mjs";
import { S, poly, xf, ellPts } from "./geo.mjs";
import { M } from "./mats.mjs";
import { sword, emblemPath } from "./sword.mjs";
import { handGrip, handOpen } from "./hands.mjs";
import { limb, across, boneAt, ARM_FRONT } from "./body.mjs";
import { fold } from "./front.mjs";

/** Sword laid horizontally, tip to the right. Local: guard at (0, 0). */
export function detailSword() {
  return sword(0, 0, -90, 1, { lw: 2 });
}

/**
 * Gauntlet: four overlapping lames from the elbow cop to a flared wrist cuff, each with a glowing
 * groove; armoured fist on the grip. Local: wrist at (0, 0), forearm to the left, blade up.
 */
export function detailGauntlet() {
  const o = [];
  const K = 1.4;
  // the hilt passes through the fist; guard above, pommel below
  o.push(sword(4 + 58 * K, -2 - 34 * K, 180, K, { lw: 2, parts: ["hilt"] }));
  // elbow cop with a toy-like rounded spike
  o.push(part(S([[-330, -40], [-290, -52], [-252, -40], [-246, 0], [-258, 40], [-300, 50], [-334, 34], [-356, 58, 1], [-346, 10]]), M.steel, { v: "m", gloss: true, lw: 2.2,
    inner: taper([[-322, -30], [-296, -40], [-266, -30]], 2.4, { color: M.lining.c, a: 0.2, b: 0.2 }) }));
  const lame = (x0, x1, h0, h1) => [[x0, -h0], [(x0 + x1) / 2, -(h0 + h1) / 2 - 2], [x1, -h1], [x1 + 8, 0], [x1, h1], [(x0 + x1) / 2, (h0 + h1) / 2 + 2], [x0, h0], [x0 - 6, 0]];
  const lames = [[-262, -178, 40, 37], [-190, -110, 37, 34], [-122, -48, 34, 31]];
  lames.forEach(([x0, x1, h0, h1], i) => {
    o.push(part(S(lame(x0, x1, h0, h1)), M.steel, { v: "m", gloss: true, lw: 2,
      sh: [[S([[x0 - 10, 10], [x1 + 12, 8], [x1 + 12, 50], [x0 - 10, 50]]), "s"]],
      inner: [taper([[x0 + 8, -8], [x1 - 4, -8]], 5, { color: "#1c1f33", a: 0.6, b: 0.6 }), taper([[x0 + 10, -8], [x1 - 6, -8]], 2.2, { color: M.glow, a: 0.4, b: 0.4 }),
        `<path d="${S(ellPts(x0 + 12, 22, 3.6, 3.6, 0, 8))}" fill="${M.brass.c}" stroke="${M.brass.ln}" stroke-width="0.9"/>`,
        `<path d="${S(ellPts(x1 - 10, 22, 3.6, 3.6, 0, 8))}" fill="${M.brass.c}" stroke="${M.brass.ln}" stroke-width="0.9"/>`].join("") }));
  });
  // flared wrist cuff with red trim
  o.push(part(S([[-60, -32], [-10, -36], [14, -44], [18, 0], [14, 44], [-10, 36], [-60, 32], [-66, 0]]), M.steel, { v: "m", gloss: true, lw: 2,
    inner: taper([[8, -38], [12, 0], [8, 38]], 3.4, { color: M.lining.c, a: 0.3, b: 0.3 }) }));
  o.push(handGrip({ tx: 4, ty: -2, rot: -90, s: K }, { armored: true }));
  return o.join("");
}

/** Open left glove, palm toward the viewer, fingers up, with the red turn-back sleeve cuff. Local: wrist at (0, 0). */
export function detailGlove() {
  const o = [];
  o.push(handOpen({ tx: 0, ty: 0, rot: 180, fx: true, s: 1.5 }, { curl: 0.12, fat: 1.2 }));
  o.push(part(S([[-44, -8], [44, -8], [50, 60], [-50, 60]]), M.lining, { v: "m", lw: 2,
    inner: taper([[-46, 22], [46, 22]], 1.6, { color: M.lining.ln, op: 0.6 }) }));
  o.push(part(S([[-50, 60], [50, 60], [46, 90], [-46, 90]]), M.coat, { v: "m", lw: 2 }));
  return o.join("");
}

/** Emblem: the crescent fang in a brass roundel. Local: centre (0, 0), radius ~60. */
export function detailEmblem() {
  const o = [];
  o.push(part(S(ellPts(0, 0, 62, 62, 0, 20)) + " " + S(ellPts(0, 0, 50, 50, 0, 18).reverse()), M.brass, { v: "m", gloss: true, lw: 2, rule: "evenodd" }));
  o.push(part(S(ellPts(0, 0, 50, 50, 0, 18)), M.coat, { v: "l", lw: 1.2 }));
  o.push(part(emblemPath(0, 0, 38), M.brass, { v: "s", gloss: true, lw: 1.6 }));
  return o.join("");
}
