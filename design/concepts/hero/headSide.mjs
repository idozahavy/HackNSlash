// Profile head, facing viewer right. Local space: crown (0, 0), chin bottom y ~ 150, ear at x ~ 0.
import { part, taper, tube, shade } from "./ink.mjs";
import { S, ell, xf } from "./geo.mjs";
import { M } from "./mats.mjs";

const lock = (pts, ws) => tube(pts, ws, { tip: true, tip0: true });

export function headSide() {
  const H = M.hair;
  const face = [[-40, 20], [-6, -1], [26, 8], [41, 32], [46, 57], [43.5, 69], [46, 80], [56.5, 97, 1], [48, 103], [48.5, 112], [44, 118, 1], [47, 123], [41.5, 131], [44, 141], [36, 150], [8, 146], [-14, 128], [-30, 110], [-46, 80]];
  const ear = [[-12, 74], [0, 70], [8, 80], [7, 96], [0, 107], [-10, 106], [-14, 92]];
  const back = [[36, -4], [14, -40], [-10, -90, 1], [-24, -48], [-44, -54], [-80, -82, 1], [-64, -40], [-76, -24], [-122, -30, 1], [-84, 4], [-92, 20], [-128, 44, 1], [-86, 56], [-94, 86, 1], [-72, 88], [-78, 118, 1], [-56, 108], [-52, 134, 1], [-38, 110], [-20, 90], [0, 60], [24, 30]];
  const inner = (pts, w = 1.6) => taper(pts, w, { a: 0, b: 0, color: H.ln, op: 0.5 });
  const o = [];
  o.push(part(S(back), H, { v: "l",
    inner: inner([[-14, -16], [-40, -40], [-70, -72]]) + inner([[-30, 10], [-70, -2], [-110, -24]]) + inner([[-40, 50], [-70, 60], [-86, 82]]) + inner([[0, -14], [-6, -50], [-10, -80]]) }));
  o.push(part(S(face), M.skin, { v: "l", lw: 1.5,
    sh: [[S([[-50, 60], [-12, 60], [-2, 112], [12, 136], [20, 150], [-50, 150]]), "s"], [S([[10, 20], [60, 20], [60, 56], [40, 60], [30, 44], [10, 50]]), "s"]] }));
  o.push(part(S(ear), M.skin, { v: "s", lw: 1.3, inner: taper([[-6, 78], [2, 84], [1, 98]], 1.6, { color: "#b0645c" }) + taper([[-8, 88], [-2, 92]], 1.4, { color: "#b0645c", op: 0.7 }) }));
  // eye in profile: wedge of lash line, a sliver of iris
  const id = "eyS";
  o.push(`<defs><clipPath id="${id}"><path d="${S([[30, 76], [36, 70.5], [42.5, 71], [43.5, 76.5], [40, 81]])}"/></clipPath></defs>
<g clip-path="url(#${id})"><path d="${S([[28, 68], [46, 68], [46, 84], [28, 84]])}" fill="${M.white.c}"/>
<path d="${ell(40.2, 76.5, 3.6, 7.6)}" fill="${M.iris[1]}"/><path d="${ell(40.2, 72, 3.6, 3.4)}" fill="${M.iris[0]}"/>
<path d="${ell(41.6, 76.8, 1.4, 3.2)}" fill="#2b0d06"/><path d="${ell(39.4, 73.4, 1.2, 1.2)}" fill="#fff"/></g>`);
  o.push(taper([[29, 74], [35, 69.5], [42, 69.8], [45.5, 73.5]], 3.8, { a: 0.3, b: 0.3, bias: 0.6, color: M.lash }));
  o.push(taper([[29.5, 74.5], [27, 77], [26.5, 80]], 1.8, { a: 0.8, b: 0, color: M.lash }));
  o.push(taper([[33.5, 81.2], [40, 81.5]], 1.4, { color: "#7a3a34" }));
  o.push(taper([[26, 58.5], [36, 55.8], [46, 58]], 4.6, { a: 0.9, b: 0.15, bias: 0.3, color: M.brow }));
  o.push(taper([[44, 118.5], [37.5, 120]], 2, { a: 0.3, b: 0.8, color: "#6e2c2c" }));
  o.push(taper([[48, 104], [44, 104.5]], 1.4, { color: "#b86a60" }));
  // front hair: the swoop over the brow, side lock in front of the ear, sideburn
  o.push(part(lock([[-18, -20], [8, -6], [30, 16], [42, 40], [40, 60]], [0, 22, 18, 12, 0]), H, { v: "m" }));
  o.push(part(lock([[-22, -10], [0, 14], [18, 38], [26, 62]], [0, 18, 14, 0]), H, { v: "m" }));
  o.push(`<defs><linearGradient id="rlS" gradientUnits="userSpaceOnUse" x1="0" y1="40" x2="0" y2="140"><stop offset="0.68" stop-color="${H.c}"/><stop offset="0.84" stop-color="${M.lining.c}"/><stop offset="1" stop-color="#a8182e"/></linearGradient></defs>`);
  o.push(part(lock([[-30, 10], [-24, 40], [-18, 76], [-16, 112], [-12, 142]], [0, 20, 18, 12, 0]), { ...H, c: "url(#rlS)" }, { v: "s" }));
  o.push(part(lock([[-36, 0], [-30, 40], [-22, 76], [-24, 104]], [0, 20, 16, 0]), H, { v: "s" }));
  return o.join("");
}
