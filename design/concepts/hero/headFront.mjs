// Front head. Local space: crown (0, 0), chin (0, 148). Light from the upper left.
import { part, taper, tube, shade, deep, G } from "./ink.mjs";
import { S, ell, mirror, xf } from "./geo.mjs";
import { M } from "./mats.mjs";

const lock = (pts, ws) => tube(pts, ws, { tip: true, tip0: true });

let gid = 0;
/** Anime eye centred on (cx, cy); side +1 = viewer right, -1 = viewer left (shapes mirror, highlights do not). */
export function eye(cx, cy, side, { look = [0, 0], lid = 0, open = 1, irisR = 1 } = {}) {
  const m = (pts) => xf(pts, { s: [side, open], tx: cx, ty: cy });
  const id = `ey${++gid}`;
  const sclera = m([[-16, 1], [-10, -5.5], [0, -7.8], [10, -6.8], [16, -2.2], [12.5, 5], [3, 8], [-8, 7]]);
  const ic = [cx + look[0], cy + 0.5 + look[1]];
  const ir = [7.4 * irisR, 9.4 * irisR];
  const grad = `<linearGradient id="${id}g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${M.iris[0]}"/><stop offset="0.45" stop-color="${M.iris[1]}"/><stop offset="1" stop-color="${M.iris[2]}"/></linearGradient>`;
  const clip = `<clipPath id="${id}c"><path d="${S(sclera)}"/></clipPath>`;
  const inner = `<g clip-path="url(#${id}c)">
<path d="${S(sclera)}" fill="${M.white.c}"/>
<path d="${S(m([[-18, -9], [18, -9], [18, -1.5], [6, -3.6], [-6, -3.2], [-18, -0.5]]))}" fill="#cfc2e4"/>
<path d="${ell(ic[0], ic[1], ir[0], ir[1])}" fill="url(#${id}g)" stroke="#4a1a08" stroke-width="1"/>
<path d="${ell(ic[0], ic[1] + 0.6, ir[0] * 0.43, ir[1] * 0.5)}" fill="#2b0d06"/>
<path d="${S(m([[-18, -10], [18, -10], [18, -3], [5, -4.4], [-5, -3.6], [-18, -1]]))}" fill="#5a2a1a" opacity="0.45"/>
<path d="${ell(ic[0] - 3.2, ic[1] - 3.6, 2.7, 2.3, -20)}" fill="#ffffff"/>
<path d="${ell(ic[0] + 3.3, ic[1] + 4.4, 1.2, 1.1)}" fill="#ffffff" opacity="0.9"/>
</g>`;
  const lash = taper(m([[-17, 1.8], [-12, -4.8], [-2, -8.9], [9, -8.3], [16, -3.6], [19.8, 1.6]]), 4.6, { a: 0.28, b: 0.12, bias: 0.72, color: M.lash });
  const flick = taper(m([[14.5, -3], [20, -2.4], [23.5, 1.2]]), 2.2, { a: 0.8, b: 0, bias: 0.2, color: M.lash });
  const lower = taper(m([[-8, 7.6], [3, 8.8], [12.4, 5.2]]), 1.7, { a: 0.1, b: 0.6, bias: 0.7, color: "#7a3a34" });
  const crease = taper(m([[-10, -11.5 - lid], [1, -13.8 - lid], [12.5, -11 - lid]]), 1.3, { a: 0.1, b: 0.1, color: "#a86a60", op: 0.8 });
  return `<defs>${grad}${clip}</defs>${inner}${lash}${flick}${lower}${crease}`;
}

export function headFront() {
  // older-teen proportions: eye line at 0.53 of the head, long lower face, narrow tapering jaw
  const face = [[0, -1], [34, 4], [50, 22], [55.5, 48], [56, 72], [54.5, 90], [50, 104], [42.5, 118], [29, 133], [14, 144], [5, 148], [0, 148.8]];
  const faceAll = [...face, ...mirror(face).reverse().slice(1, -1)];
  const ear = [[52, 72], [59.5, 68.5], [64.5, 75], [63.5, 88], [59.5, 98], [52, 104]];
  const earIn = [[57, 76], [60.5, 84], [58, 94]];
  const back = [[-54, 126, 1], [-64, 100], [-92, 84, 1], [-74, 60], [-116, 24, 1], [-78, 6], [-96, -40, 1], [-54, -30], [-40, -84, 1], [-14, -48], [10, -94, 1], [26, -50], [58, -78, 1], [58, -34], [104, -28, 1], [76, 2], [100, 40, 1], [78, 56], [86, 92, 1], [66, 96], [54, 124, 1], [30, 100], [-30, 100]];
  const H = M.hair;
  const hairShadow = [[-64, 10], [64, 10], [64, 50], [58, 64], [48, 50], [34, 70], [26, 54], [8, 72], [4, 96], [-4, 70], [-16, 80], [-30, 70], [-40, 80], [-50, 60], [-64, 88]];
  const inner = (pts, w = 1.6) => taper(pts, w, { a: 0, b: 0, color: H.ln, op: 0.55 });
  return [
    part(S(back), H, { v: "l", sh: [[S([[-110, 50], [-62, 44], [-50, 130], [-110, 130]]), "s"], [S([[62, 20], [120, 20], [120, 130], [52, 130]]), "s"]],
      inner: inner([[-20, -14], [-30, -50], [-38, -78]]) + inner([[4, -18], [8, -56], [10, -86]]) + inner([[30, -16], [48, -50], [56, -72]]) + inner([[-44, 8], [-74, -14], [-92, -36]]) + inner([[54, 6], [84, -10], [100, -26]]) }),
    part(S(ear), M.skin, { v: "s", lw: 1.3, inner: taper(earIn, 1.6, { color: "#b0645c" }) }),
    part(S(mirror(ear)), M.skin, { v: "s", lw: 1.3, inner: taper(mirror(earIn), 1.6, { color: "#b0645c" }) }),
    part(S(faceAll), M.skin, { v: "l", lw: 1.5, sh: [[S(hairShadow), "s"], [ell(-30, 98, 8, 3), M.blush, 0.1], [ell(30, 98, 8, 3), M.blush, 0.1]] }),
    eye(27, 80, 1, { open: 0.92 }), eye(-27, 80, -1, { open: 0.92 }),
    taper([[9, 66], [22, 61.5], [36, 60.2], [47, 62.5]], 5.2, { a: 0.95, b: 0.1, bias: 0.3, color: M.brow }),
    taper(mirror([[9, 66], [22, 61.5], [36, 60.2], [47, 62.5]]), 5.2, { a: 0.95, b: 0.1, bias: 0.3, color: M.brow }),
    taper([[3.4, 93], [5.6, 101], [3.6, 107]], 2.1, { a: 0.1, b: 0.5, color: "#b86a60" }),
    `<path d="${S([[-1.5, 107.5], [4.5, 106.5], [6.5, 109.2], [1, 110]])}" fill="${shade(M.skin.c)}"/>`,
    taper([[-10.5, 124.5], [-2, 125.6], [6, 125], [11.5, 122.2]], 2.3, { a: 0.25, b: 0.45, color: "#6e2c2c" }),
    taper([[-4, 131.5], [4.5, 131.2]], 1.5, { color: "#b86a60", op: 0.55 }),
    // bangs: parted on the viewer's left, the big clump sweeps across to the right temple
    part(lock([[40, -6], [56, 30], [63, 74], [62, 108], [55, 138]], [0, 16, 15, 10, 0]), H, { v: "s" }),
    `<defs><linearGradient id="rlF" gradientUnits="userSpaceOnUse" x1="0" y1="40" x2="0" y2="144"><stop offset="0.68" stop-color="${H.c}"/><stop offset="0.84" stop-color="${M.lining.c}"/><stop offset="1" stop-color="#a8182e"/></linearGradient></defs>`,
    part(lock([[-42, -8], [-54, 32], [-62, 76], [-60.5, 112], [-52, 144]], [0, 20, 19, 13, 0]), { ...H, c: "url(#rlF)" }, { v: "s" }),
    part(lock([[-16, -36], [-40, -8], [-56, 24], [-63, 54], [-67, 84]], [0, [13, 14], [13, 12], [9, 6], [0, 0]]), H, { v: "m" }),
    part(lock([[-14, -34], [-26, -4], [-34, 28], [-40, 54], [-35, 74]], [0, [13, 13], [12, 10], [7, 6], [0, 0]]), H, { v: "m" }),
    part(lock([[-8, -30], [8, 4], [24, 28], [34, 48], [31, 70]], [0, 15, 12, 8, 0]), H, { v: "m" }),
    part(lock([[-14, -36], [-12, -2], [-7, 34], [-2, 62], [5, 92]], [0, [11, 13], [10, 10], [6, 6], [0, 0]]), H, { v: "m" }),
    part(lock([[-16, -38], [-18, -12], [16, 2], [46, 26], [58, 62]], [0, [12, 16], [14, 13], [10, 7], [0, 0]]), H, { v: "m",
      gl: [S([[-6, -2], [14, 2], [30, 12], [20, 10], [2, 4]])] }),
  ].join("");
}
