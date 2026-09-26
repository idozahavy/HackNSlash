// True side view, facing viewer right (the hero's right side, gauntlet arm and sword hilt nearest).
// Figure space as the front view: crown (0, 0), soles y = 1000; +x is the front of the body.
import { part, taper, tube } from "./ink.mjs";
import { S, poly, xf } from "./geo.mjs";
import { M } from "./mats.mjs";
import { headSide } from "./headSide.mjs";
import { limb, across, boneAt, ARM_SIDE, LEG_SIDE } from "./body.mjs";
import { handBack } from "./hands.mjs";
import { fold, sheen } from "./front.mjs";

export const SKS = {
  sh: [-6, 224], el: [-14, 398], wr: [4, 506],
  hip: [-6, 500], kn: [6, 736], an: [-6, 950],
  hipF: [0, 500], knF: [22, 738], anF: [18, 950],
};

export function bootSide(an, dx = 0, far = false) {
  const T = (pts) => xf(pts, { tx: an[0] + dx, ty: 0 });
  const b = [];
  const mat = far ? { ...M.boot, c: "#4a1826" } : M.boot;
  b.push(part(S(T([[-40, 975], [96, 974], [106, 984], [102, 1000], [-42, 1000]])), M.sole, { v: "s", lw: 1.8,
    inner: [0, 1, 2, 3, 4, 5, 6, 7].map((i) => taper(T([[-34 + i * 18, 991], [-31 + i * 18, 999]]), 2, { color: M.sole.ln, op: 0.55 })).join("") }));
  b.push(part(S(T([[-34, 920], [8, 912], [52, 928], [86, 948], [100, 972], [-38, 978]])), mat, { v: "m", gloss: true, lw: 2,
    inner: taper(T([[16, 922], [44, 934], [70, 950]]), 1.6, { color: "#d8a0b0", op: 0.35 }) }));
  b.push(part(S(T([[-32, 834], [28, 834], [26, 870], [24, 934], [-34, 938], [-36, 870]])), mat, { v: "m", gloss: true, lw: 2,
    sh: [[S(T([[-40, 828], [40, 828], [40, 844], [-40, 848]])), "d"]] }));
  b.push(part(S(T([[-35, 828], [31, 828], [30, 840], [-34, 842]])), M.lining, { v: "flat", lw: 1.4 }));
  for (const y of [866, 906]) {
    b.push(part(S(T([[-36, y], [27, y - 4], [26, y + 11], [-36, y + 14]])), M.strap, { v: "xs", lw: 1.3 }));
    b.push(part(poly(T([[-20, y - 6], [-6, y - 7], [-6, y + 13], [-20, y + 14]])), M.brass, { v: "xs", gloss: true, lw: 1.1,
      inner: `<path d="${poly(T([[-16.5, y - 2.5], [-9.5, y - 3], [-9.5, y + 9.5], [-16.5, y + 10]]))}" fill="${M.strap.c}"/>` }));
  }
  return b.join("");
}

export function heroSide() {
  const o = [];
  const C = M.coat, R = M.lining;
  const arm = [SKS.sh, SKS.el, SKS.wr], leg = [SKS.hip, SKS.kn, SKS.an], legF = [SKS.hipF, SKS.knF, SKS.anF];

  // far leg and boot (slightly forward, darker)
  const lf = limb(legF, LEG_SIDE, { add: 8, k: 1.08, flip: true, ext: [20, 0] });
  o.push(part(lf.d, { ...M.pants, c: "#33324a" }, { v: "l", lw: 2 }));
  o.push(bootSide(SKS.anF, 0, true));

  // coat tails down the back, lining showing on the inner face
  o.push(part(S([[-4, 440], [-26, 560], [-50, 700], [-72, 850, 1], [-84, 846], [-100, 720], [-94, 580], [-66, 440], [-56, 400]]), R, { v: "m", lw: 1.8 }));
  const tail = [[-58, 250], [-54, 380], [-72, 520], [-96, 700], [-116, 846], [-96, 864, 1], [-80, 840], [-64, 856, 1], [-48, 760], [-30, 620], [-12, 490], [10, 440]];
  o.push(part(S(tail), C, { v: "xl", lw: 2.2,
    sh: [[S([[-60, 520], [-40, 600], [-60, 860], [-120, 860]]), "s"]],
    inner: [fold([[-50, 520], [-70, 680], [-90, 830]], 1.8, C, 0.7), sheen([[-66, 460], [-86, 600], [-102, 740]], 3, M.coatHi, 0.7)].join("") }));

  // near leg
  const ln = limb(leg, LEG_SIDE, { add: 8, k: 1.08, flip: true, ext: [20, 0] });
  o.push(part(ln.d, M.pants, { v: "l", lw: 2,
    inner: [fold([[-18, 720], [4, 732], [26, 724]], 2, M.pants), fold([[-24, 780], [-6, 776]], 1.8, M.pants),
      sheen([[20, 540], [32, 620], [30, 690]], 3.4, "#5c5b78", 0.8)].join("") }));
  o.push(bootSide(SKS.an));

  // torso: shirt at the front opening, coat body
  o.push(part(S([[-30, 176], [18, 172], [44, 230], [56, 300], [44, 420], [46, 470], [-20, 470]]), M.shirt, { v: "l", lw: 1.6 }));
  // belts
  o.push(part(tube([[-44, 468], [0, 472], [44, 474]], [20, 20, 20]), M.strap, { v: "s", lw: 1.6 }));
  o.push(part(tube([[-40, 486], [4, 500], [40, 508]], [14, 14, 14]), M.strap, { v: "s", lw: 1.5 }));
  o.push(part(poly([[34, 462], [48, 462], [49, 488], [35, 488]]), M.brass, { v: "s", gloss: true, lw: 1.4 }));
  const body = [[-38, 170], [-10, 176], [20, 178], [48, 212], [64, 256], [60, 304], [48, 352], [42, 410], [46, 440, 1], [10, 452], [-22, 472, 1], [-44, 400], [-58, 330], [-70, 262], [-64, 212]];
  o.push(part(S(body), C, { v: "xl", lw: 2.2,
    sh: [[S([[-70, 170], [-30, 200], [-20, 300], [-30, 470], [-70, 470]]), "s"]],
    inner: [fold([[20, 330], [26, 390], [30, 432]], 1.6, C, 0.6), sheen([[-40, 214], [-20, 200], [4, 196]], 3)].join("") }));
  o.push(part(S([[46, 440], [10, 452], [-22, 472], [-20, 482], [12, 462], [48, 450]]), R, { v: "flat", lw: 1.2 }));
  o.push(taper([[56, 300], [40, 312], [22, 306]], 2, { color: C.ln, op: 0.7 }));
  // sword on the back, seen edge-on: a thin spine with the guard sticking out
  o.push(part(S([[-60, 150], [-50, 152], [-56, 420], [-66, 620], [-72, 640, 1], [-74, 600], [-68, 420]]), M.blade, { v: "s", lw: 1.6,
    inner: taper([[-58, 160], [-62, 420], [-70, 610]], 2, { color: M.edge.c, op: 0.8, a: 0.2, b: 0.1 }) }));
  o.push(part(S([[-74, 146], [-36, 140], [-34, 152], [-72, 158]]), M.steel, { v: "xs", gloss: true, lw: 1.5 }));
  o.push(part(poly([[-60, 144], [-48, 144], [-44, 56], [-56, 56]]), M.wrap, { v: "s", lw: 1.6,
    inner: [0, 1, 2, 3, 4].map((i) => taper([[-58, 136 - i * 17], [-46, 128 - i * 17]], 2.2, { color: M.wrap.ln, op: 0.9 })).join("") }));
  o.push(part(S(xf([[-4, -18], [4, -18], [6, 0], [4, 18], [-4, 18], [-6, 0]], { tx: -50, ty: 40 })), M.brass, { v: "s", gloss: true, lw: 1.5 }));
  // harness strap over the near shoulder and down the chest
  o.push(part(tube([[-44, 196], [-10, 190], [22, 206], [40, 260], [44, 300]], [15, 15, 15, 15, 15]), M.strap, { v: "s", lw: 1.5 }));

  // arm: sleeve to the elbow, gauntlet, back of the gloved hand
  const sl = limb(arm, ARM_SIDE.filter((r) => r[0] <= 1.02), { add: 7, k: 1.08, flip: true, capB: 0.2 });
  o.push(part(sl.d, C, { v: "l", lw: 2.2,
    sh: [[S([[6, 200], [40, 200], [30, 420], [0, 420]]), "s"]],
    inner: [fold([[-30, 300], [-14, 312]], 1.6, C, 0.7), sheen([[-26, 232], [-30, 280], [-30, 330]], 3)].join("") }));
  const [c0, c1] = across(arm, 0.98, 24, 24);
  o.push(part(S([[c0[0] - 3, c0[1] - 8], [c1[0] + 3, c1[1] - 8], [c1[0] + 3, c1[1] + 12], [c0[0] - 3, c0[1] + 14]]), R, { v: "s", lw: 1.8 }));
  const g = [across(arm, 1.06, 25, 25), across(arm, 1.3, 27, 28), across(arm, 1.7, 22, 23), across(arm, 1.97, 18, 19)];
  const ring = (t) => { const [p, q] = across(arm, t, 30, 30); return fold([p, q], 1.6, M.steel); };
  o.push(part(S([g[0][0], g[1][0], g[2][0], g[3][0], g[3][1], g[2][1], g[1][1], g[0][1]]), M.steel, { v: "m", gloss: true, lw: 2,
    inner: [ring(1.42), ring(1.75),
      taper([boneAt(arm, 1.1), boneAt(arm, 1.5), boneAt(arm, 1.9)].map((p) => [p[0] + 4, p[1]]), 3.4, { color: M.glow, a: 0.3, b: 0.3 }),
      taper([boneAt(arm, 1.14), boneAt(arm, 1.5), boneAt(arm, 1.86)].map((p) => [p[0] + 4, p[1]]), 1.2, { color: M.glowCore, a: 0.3, b: 0.3 })].join("") }));
  o.push(part(S(xf([[-14, -12], [8, -14], [16, 2], [6, 16], [-14, 10]], { tx: SKS.el[0] - 8, ty: SKS.el[1] + 6 })), M.steel, { v: "s", gloss: true, lw: 1.6 }));
  o.push(handBack({ tx: SKS.wr[0] + 2, ty: SKS.wr[1] + 2, rot: -10, s: 0.92 }, { armored: true }));
  // shoulder cap
  o.push(part(S(xf([[-30, 8], [-22, -10], [0, -18], [22, -12], [32, 6], [26, 22], [0, 14], [-24, 20]], { tx: -6, ty: 214 })), C, { v: "m", gloss: true, lw: 2,
    inner: taper(xf([[-26, 16], [0, 10], [28, 18]], { tx: -6, ty: 214 }), 2.6, { color: R.c, a: 0.2, b: 0.2 }) }));

  // neck, collar (tall at the back, open at the front), head
  o.push(part(S([[-34, 110], [8, 140], [16, 176], [-6, 186], [-34, 180]]), M.skin, { v: "m", lw: 1.5,
    sh: [[S([[-40, 100], [10, 136], [20, 150], [-40, 150]]), "s"]] }));
  o.push(part(S([[-52, 190], [-60, 140], [-56, 96, 1], [-40, 94], [-24, 120], [-4, 156], [18, 176], [-10, 190]]), R, { v: "m", lw: 2 }));
  o.push(part(S([[-54, 192], [-62, 140], [-58, 94, 1], [-48, 96], [-50, 140], [-40, 186]]), C, { v: "m", lw: 2 }));
  o.push(headSide());
  return o.join("");
}
