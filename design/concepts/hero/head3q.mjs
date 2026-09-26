// Three-quarter head, turned to the viewer's right. Local space: crown (0, 0), chin (13, 150).
// The face centre line runs from (22, 30) through (20, 80) to the chin; the near (hero's right)
// ear is on the left, the far cheekbone breaks the right contour.
import { part, taper, tube, shade, deep, mix } from "./ink.mjs";
import { S, ell, xf } from "./geo.mjs";
import { M } from "./mats.mjs";
import { eyeA, brow, mouth } from "./face.mjs";

const lock = (pts, ws) => tube(pts, ws, { tip: true, tip0: true });

export const EXPR = {
  neutral: { near: { drop: 0.12 }, far: { drop: 0.12 }, bn: [[12, 63], [-2, 59], [-22, 61.5]], bf: [[28, 61], [40, 58.5], [51, 60]], mouth: "smirk" },
  cocky: { near: { drop: 0.42, look: [2, 0.5] }, far: { drop: 0.3, look: [2, 0.5] }, bn: [[12, 66], [-2, 63], [-22, 65]], bf: [[28, 55], [40, 48], [52, 51]], mouth: "grin" },
  focus: { near: { drop: 0.12, lift: 0.4, slant: 0.9, iris: 0.94, pupil: 0.85 }, far: { drop: 0.12, lift: 0.4, slant: 0.9, iris: 0.94, pupil: 0.85 }, bn: [[12, 67.5], [-2, 61.5], [-22, 59.5]], bf: [[28, 66], [40, 60.5], [51, 57.5]], mouth: "firm" },
  surprise: { near: { open: 1.22, iris: 0.72, pupil: 0.55 }, far: { open: 1.22, iris: 0.72, pupil: 0.55 }, bn: [[12, 56], [-4, 46], [-22, 49]], bf: [[28, 54], [40, 45], [51, 48]], mouth: "oh" },
  rage: { near: { drop: 0.05, lift: 0.6, slant: 1.8, iris: 0.72, pupil: 0.45 }, far: { drop: 0.05, lift: 0.6, slant: 1.8, iris: 0.72, pupil: 0.45 }, bn: [[12, 73], [-2, 62], [-22, 54]], bf: [[28, 72], [40, 60], [51, 53]], mouth: "shout", rage: true },
};

export function head3q(exprName = "neutral", { bust = true } = {}) {
  const E = EXPR[exprName];
  const H = M.hair;
  const o = [];
  const inner = (pts, w = 1.7, op = 0.5) => taper(pts, w, { a: 0, b: 0, color: H.ln, op });
  // ---- back hair mass: big clumps sweeping back and up, spikes to the nape
  // five big swept flames (varied size, all raked back and up) instead of a saw edge
  const back = [[-40, 134, 1], [-58, 112], [-90, 106, 1], [-74, 84], [-80, 60], [-120, 30, 1], [-84, 18], [-80, 0], [-118, -40, 1], [-68, -24], [-52, -44], [-84, -76, 1], [-30, -52], [-10, -56], [-24, -92, 1], [14, -52], [34, -46], [56, -70, 1], [56, -24], [60, 8], [40, 30], [-10, 60], [-30, 110]];
  o.push(part(S(back), H, { v: "l",
    sh: [[S([[-110, 40], [-60, 40], [-40, 140], [-110, 140]]), "s"], [S([[20, -10], [80, -40], [80, 40], [30, 40]]), "s"]],
    inner: inner([[-20, -22], [-48, -46], [-72, -68]]) + inner([[-34, 0], [-70, -14], [-104, -34]]) + inner([[-44, 38], [-80, 32], [-110, 30]]) + inner([[-46, 80], [-70, 94], [-84, 102]]) + inner([[0, -26], [-8, -56], [-18, -84]]) + inner([[22, -26], [40, -46], [52, -64]]) }));
  if (bust) {
    // collar back (behind the neck), neck
    // far collar wing: its red inside faces us; the near wing (navy outside) is drawn after the face
    o.push(part(S([[10, 214], [30, 176], [52, 146], [66, 110, 1], [84, 118], [90, 170], [80, 222]]), M.lining, { v: "l", lw: 2,
      sh: [[S([[20, 100], [70, 100], [60, 230], [10, 230]]), "d", 0.8]] }));
    o.push(part(S([[-80, 240], [-60, 204], [-20, 190], [40, 192], [96, 204], [126, 240]]), M.coat, { v: "l", lw: 2, inner: taper([[40, 196], [80, 204], [110, 226]], 3, { color: M.coatHi, a: 0.1, b: 0.1 }) }));
    o.push(part(S([[-22, 118], [-20, 150], [-24, 186], [-16, 210], [26, 210], [30, 184], [26, 152], [24, 142]]), M.skin, { v: "m", lw: 1.6,
      sh: [[S([[-40, 110], [-12, 134], [14, 152], [30, 150], [40, 110]]), "s"], [S([[10, 140], [44, 140], [44, 210], [18, 210]]), "s"]],
      inner: taper([[-12, 150], [2, 176], [8, 196]], 1.6, { color: M.skin.ln, op: 0.45 }) }));
  }
  // ---- ear (near side)
  o.push(part(S([[-30, 76], [-42, 70], [-50, 80], [-48, 96], [-42, 108], [-32, 110]]), M.skin, { v: "s", lw: 1.4,
    inner: taper([[-44, 80], [-46, 90], [-40, 101]], 1.7, { color: "#b0645c" }) + taper([[-38, 86], [-40, 94]], 1.3, { color: "#b0645c", op: 0.7 }) }));
  // ---- face
  const face = [[-10, -2], [24, 4], [42, 20], [49, 40], [52.5, 61], [49, 72], [53.5, 86], [51, 100], [44, 116], [34, 132], [24, 145], [18, 150.5, 1], [6, 147], [-10, 138], [-24, 124], [-33, 108], [-38, 84], [-44, 52], [-36, 20]];
  const hairShadow = [[-50, 20], [60, 10], [60, 46], [54, 76], [48, 52], [38, 66], [30, 50], [20, 90], [12, 56], [2, 66], [-6, 50], [-18, 70], [-30, 56], [-38, 74], [-50, 64]];
  const faceSh = [[S(hairShadow), "s", 0.7],
    // far side of the face turns away from the light: cheekbone to jaw
    [S([[42, 62], [60, 60], [60, 150], [22, 150], [36, 128], [44, 108], [46, 90]]), "s", 0.9],
    [S([[-12, 138], [2, 144], [14, 150], [-20, 150]]), "s"],
    [ell(-10, 104, 11, 4.5), M.blush, E.rage ? 0.05 : 0.14], [ell(38, 104, 6, 3.5), M.blush, E.rage ? 0.05 : 0.14]];
  if (E.rage) faceSh.push([S([[-50, 30], [60, 30], [60, 70], [30, 74], [20, 66], [0, 72], [-20, 66], [-50, 72]]), "s", 0.9]);
  o.push(part(S(face), M.skin, { v: "l", lw: 1.6, sh: faceSh }));
  // ---- features
  o.push(eyeA(-2, 79, -1, { k: 1.1, ...E.near }));
  o.push(eyeA(38, 79, 1, { sx: 0.68, k: 1.08, ...E.far }));
  if (E.rage) {
    o.push(taper([[7, 64], [14, 70], [12, 76]], 1.5, { color: "#b0645c", op: 0.7 }));
    o.push(taper([[-38, 32], [-30, 26]], 2, { color: "#c24a50", op: 0.9 }) + taper([[-34, 22], [-32, 32]], 2, { color: "#c24a50", op: 0.9 }));
  }
  o.push(taper([[28.2, 97], [30.4, 102.5], [31.6, 106]], 1.9, { a: 0.1, b: 0.6, color: "#b86a60" }));
  o.push(`<path d="${S([[30.5, 101], [36, 108], [29.5, 110.5], [26, 108.5]])}" fill="${shade(M.skin.c)}"/>`);
  o.push(taper([[24.5, 109.5], [30.5, 108.8]], 1.5, { color: "#b86a60" }));
  o.push(mouth(E.mouth, 21, 125, E.mouth === "shout" ? 34 : 29, 0.62));
  // ---- front hair: the swoop crosses to the far temple, one ember-red tipped lock between the eyes
  const redId = `rl${exprName}`;
  o.push(`<defs><linearGradient id="${redId}" gradientUnits="userSpaceOnUse" x1="-36" y1="40" x2="-30" y2="150"><stop offset="0.68" stop-color="${H.c}"/><stop offset="0.84" stop-color="${M.lining.c}"/><stop offset="1" stop-color="#a8182e"/></linearGradient></defs>`);
  // side lock in front of the ear carries the one ember-red tip (a signature, away from the face)
  o.push(part(lock([[-30, 4], [-38, 46], [-42, 92], [-38, 128], [-30, 150]], [0, 22, 20, 13, 0]), { ...H, c: `url(#${redId})` }, { v: "s" }));
  o.push(part(lock([[-40, -12], [-58, 22], [-68, 56], [-72, 88]], [0, 28, 18, 0]), H, { v: "m" }));
  o.push(part(lock([[44, 16], [60, 50], [65, 88], [60, 118]], [0, 18, 13, 0]), H, { v: "s" }));
  // bangs: four clumps, tips at brow level so the brows can act; one lock drops between the eyes
  o.push(part(lock([[-2, -20], [16, 12], [26, 44], [22, 90]], [0, 22, 15, 0]), H, { v: "m" }));
  o.push(part(lock([[-26, -22], [-24, 10], [-30, 38], [-40, 62]], [0, 30, 20, 0]), H, { v: "m" }));
  o.push(part(lock([[-16, -24], [-4, 8], [4, 34], [2, 58]], [0, 28, 18, 0]), H, { v: "m" }));
  o.push(part(lock([[-18, -28], [10, -2], [40, 18], [56, 44], [60, 74]], [0, 32, 24, 13, 0]), H, { v: "m",
    gl: [S([[-6, -8], [12, 0], [32, 12], [20, 11], [0, 3]])] }));
  // hair shine band across the crown
  o.push(`<path d="${S([[-40, -2], [-24, -10], [-10, -6], [4, -16], [16, -12], [26, -22], [30, -16], [16, -4], [2, -6], [-12, 2], [-26, -2]])}" fill="#ffffff" opacity="0.75"/>`);
  // brows drawn through the bangs (anime convention) so they can act
  o.push(`<g opacity="0.92">${brow(E.bn, 6.2)}${brow(E.bf, 5.2)}</g>`);
  if (bust) o.push(part(S([[-84, 236], [-72, 190], [-76, 140], [-72, 104, 1], [-56, 108], [-48, 150], [-30, 188], [0, 200], [-30, 236]]), M.coat, { v: "m", lw: 2,
    inner: taper([[-68, 112], [-58, 150], [-34, 192]], 3.4, { color: M.lining.c, a: 0.3, b: 0.3 }) }));
  return o.join("");
}
