// Front turnaround view. Figure space: crown (0, 0), soles y = 1000, x = 0 centre, viewer's left is
// the hero's right. Contrapposto: weight on the hero's right leg (viewer left), so that hip rides
// up and that shoulder drops; the free leg relaxes, knee in, foot turned out.
import { part, taper, tube } from "./ink.mjs";
import { S, poly, mirror, xf } from "./geo.mjs";
import { M } from "./mats.mjs";
import { headFront } from "./headFront.mjs";
import { sword, emblemPath } from "./sword.mjs";
import { limb, across, boneAt, ARM_FRONT, LEG_FRONT } from "./body.mjs";
import { handHang } from "./hands.mjs";

export const fold = (pts, w = 1.8, mat = M.coat, op = 0.8) => taper(pts, w, { a: 0.05, b: 0.05, color: mat.ln, op });
export const sheen = (pts, w = 2.4, c = M.coatHi, op = 0.9) => taper(pts, w, { a: 0.05, b: 0.05, color: c, op });

// skeleton (hero's right = viewer left = "R")
export const SK = {
  neck: [-2, 174],
  shR: [-98, 226], elR: [-114, 396], wrR: [-118, 506],
  shL: [96, 214], elL: [116, 388], wrL: [126, 498],
  hipR: [-50, 480], knR: [-38, 730], anR: [-26, 948],
  hipL: [40, 494], knL: [52, 738], anL: [80, 946],
};

/** Chunky boot around an ankle. turn: 0 facing front, 1 toe turned out to viewer right. */
export function bootFront(an, knee, turn = 0) {
  const T = (pts) => xf(pts, { tx: an[0], ty: 0 });
  const b = [];
  const lean = (knee[0] - an[0]) * 0.18;
  const shaft = [[-29 + lean, 834], [28 + lean, 834], [27, 870], [25, 934], [-26, 936], [-28, 870]];
  const toe = turn ? [[-28, 922], [24, 916], [44, 930], [54, 958], [38, 980], [-30, 982], [-35, 954]] : [[-31, 922], [29, 922], [37, 948], [35, 978], [-35, 980], [-38, 950]];
  const sole = turn ? [[-34, 976], [40, 974], [58, 968], [60, 996], [-36, 1000]] : [[-40, 975], [38, 976], [40, 1000], [-42, 1000]];
  b.push(part(S(T(sole)), M.sole, { v: "s", lw: 1.8,
    sh: [[poly(T([[-60, 992], [80, 992], [80, 1010], [-60, 1010]])), "s"]],
    inner: [0, 1, 2, 3, 4, 5].map((i) => taper(T([[-38 + i * 15, 991], [-35 + i * 15, 999]]), 2, { color: M.sole.ln, op: 0.55 })).join("") }));
  b.push(part(S(T(toe)), M.boot, { v: "m", gloss: true, lw: 2,
    inner: taper(T(turn ? [[-30, 930], [10, 924], [40, 932]] : [[-32, 932], [0, 928], [32, 932]]), 1.6, { color: "#d8a0b0", op: 0.35 }) }));
  b.push(part(S(T(shaft)), M.boot, { v: "m", gloss: true, lw: 2,
    sh: [[S(T([[-40, 828], [40, 828], [40, 844], [-40, 848]])), "d"]] }));
  b.push(part(S(T([[-31 + lean, 828], [30 + lean, 828], [29 + lean, 840], [-30 + lean, 842]])), M.lining, { v: "flat", lw: 1.4 }));
  for (const y of [866, 906]) {
    b.push(part(S(T([[-29, y], [27, y - 4], [26, y + 11], [-28, y + 14]])), M.strap, { v: "xs", lw: 1.3 }));
    b.push(part(poly(T([[6, y - 6], [18, y - 7], [18, y + 13], [6, y + 14]])), M.brass, { v: "xs", gloss: true, lw: 1.1,
      inner: `<path d="${poly(T([[9, y - 2.5], [15, y - 3], [15, y + 9.5], [9, y + 10]]))}" fill="${M.strap.c}"/>` }));
  }
  return b.join("");
}

export function heroFront() {
  const o = [];
  const C = M.coat, R = M.lining;
  const armR = [SK.shR, SK.elR, SK.wrR], armL = [SK.shL, SK.elL, SK.wrL];
  const legR = [SK.hipR, SK.knR, SK.anR], legL = [SK.hipL, SK.knL, SK.anL];

  // ---- sword on the back: guard behind the right shoulder, blade tip out past the free leg
  o.push(sword(-74, 146, -20, 1, { lw: 2.2 }));

  // ---- back skirt and split tails behind the legs (we see the lining)
  const skirt = [[-78, 440], [-100, 560], [-112, 690], [-118, 796], [-104, 850, 1], [-80, 806], [-52, 800], [-14, 842, 1], [14, 800], [58, 812], [88, 812], [114, 856, 1], [128, 800], [122, 690], [108, 566], [82, 450]];
  o.push(part(S(skirt), R, { v: "l", lw: 2.2,
    sh: [[S([[-56, 480], [56, 480], [66, 860], [-66, 860]]), "d"], [S([[92, 460], [160, 460], [160, 900], [110, 870], [100, 700]]), "s"]],
    inner: [fold([[-94, 600], [-104, 720], [-108, 810]], 2, R), fold([[102, 610], [112, 730], [116, 820]], 2, R)].join("") }));
  o.push(part(tube([[-80, 446], [-102, 566], [-114, 694], [-120, 796], [-105, 849]], [8, 9, 10, 10, 4], { tip: true }), C, { v: "flat", lw: 1.6 }));
  o.push(part(tube([[84, 456], [109, 572], [124, 694], [129, 800], [115, 854]], [8, 9, 10, 10, 4], { tip: true }), C, { v: "flat", lw: 1.6 }));

  // ---- legs (trousers: +4 over the anatomy)
  const lR = limb(legR, LEG_FRONT, { add: 8, k: 1.1, ext: [30, 0] });
  o.push(part(lR.d, M.pants, { v: "l", lw: 2,
    inner: [fold([[-64, 706], [-46, 720], [-30, 714]], 2, M.pants), fold([[-54, 770], [-36, 764]], 1.8, M.pants),
      sheen([[-80, 530], [-78, 610], [-68, 690]], 3.4, "#5c5b78", 0.8), sheen([[-58, 742], [-50, 790]], 2.6, "#5c5b78", 0.7)].join("") }));
  const lL = limb(legL, LEG_FRONT, { add: 8, k: 1.1, flip: true, ext: [30, 0] });
  o.push(part(lL.d, M.pants, { v: "l", lw: 2,
    inner: [fold([[36, 714], [56, 726], [74, 716]], 2, M.pants), fold([[50, 774], [68, 768]], 1.8, M.pants),
      sheen([[10, 540], [18, 620], [30, 700]], 3.4, "#5c5b78", 0.7)].join("") }));
  o.push(bootFront(SK.anR, SK.knR, 0), bootFront(SK.anL, SK.knL, 1));

  // ---- shirt: high crew neck, fitted
  o.push(part(S([[-32, 170], [0, 180], [32, 166], [42, 300], [44, 470], [-44, 466], [-42, 300]]), M.shirt, { v: "l", lw: 1.6,
    sh: [[S([[-40, 160], [40, 160], [40, 214], [0, 226], [-40, 214]]), "d", 0.7]],
    inner: fold([[-2, 186], [0, 240], [0, 300]], 1.4, { ln: "#5a586e" }, 0.8) }));

  // ---- belts: hip belt with the emblem buckle, a slung belt with the thigh holster
  o.push(part(tube([[-86, 470], [-40, 476], [30, 482], [88, 476]], [20, 20, 20, 20]), M.strap, { v: "s", lw: 1.6 }));
  o.push(part(tube([[-84, 488], [-20, 506], [46, 530], [96, 542]], [14, 14, 14, 14]), M.strap, { v: "s", lw: 1.5 }));
  o.push(part(S([[80, 524], [114, 526], [118, 612], [96, 628], [78, 606]]), M.strap, { v: "m", lw: 1.8,
    inner: taper([[84, 544], [110, 546]], 1.6, { color: "#b0705a", op: 0.8 }) }));
  o.push(part(S([[84, 502], [110, 500], [114, 530], [88, 532]]), M.glove, { v: "s", gloss: true, lw: 1.5 }));
  o.push(part(poly([[-24, 462], [16, 466], [14, 494], [-26, 490]]), M.brass, { v: "s", gloss: true, lw: 1.5,
    inner: `<path d="${emblemPath(-5, 478, 9)}" fill="${M.brass.ln}" opacity="0.75"/>` }));

  // ---- coat body: V-tapered torso, open to the harness plate, cut away below the waist
  const panelR = [[-28, 172], [-62, 190], [-96, 210], [-110, 232], [-100, 280], [-92, 320], [-82, 370], [-74, 412], [-80, 452], [-92, 482, 1], [-56, 470], [-24, 460, 1], [-14, 380], [-7, 322, 1], [-18, 250], [-24, 196]];
  const panelL = [[28, 170], [62, 184], [94, 198], [108, 220], [98, 272], [90, 314], [80, 366], [72, 408], [80, 454], [94, 488, 1], [58, 478], [26, 464, 1], [13, 380], [6, 322, 1], [18, 250], [24, 194]];
  o.push(part(S(panelR), C, { v: "xl", lw: 2.2,
    sh: [[S([[-60, 300], [-36, 304], [-26, 322], [-50, 316], [-80, 318]]), "s", 0.9]],
    inner: [fold([[-60, 380], [-50, 420], [-46, 452]], 1.6, C, 0.6), sheen([[-94, 222], [-70, 208], [-44, 204]], 3), sheen([[-86, 260], [-84, 300]], 2.4, M.coatHi, 0.6)].join("") }));
  o.push(part(S(panelL), C, { v: "xl", lw: 2.2,
    sh: [[S([[40, 200], [120, 200], [120, 500], [60, 500], [76, 380], [70, 290]]), "s"]],
    inner: [fold([[58, 380], [50, 420], [44, 454]], 1.6, C, 0.6), sheen([[44, 200], [70, 196], [90, 202]], 2.4, M.coatHi, 0.6)].join("") }));
  o.push(part(S([[-7, 322], [-14, 380], [-24, 460], [-34, 458], [-24, 380], [-16, 330]]), R, { v: "flat", lw: 1.2 }));
  o.push(part(S([[6, 322], [13, 380], [26, 464], [36, 462], [23, 380], [15, 330]]), R, { v: "flat", lw: 1.2 }));
  o.push(part(S([[-7, 322], [-18, 250], [-24, 196], [-30, 196], [-24, 252], [-13, 322]]), R, { v: "flat", lw: 1 }));
  o.push(part(S([[6, 322], [18, 250], [24, 194], [30, 194], [24, 252], [12, 322]]), R, { v: "flat", lw: 1 }));

  // ---- harness strap for the sword, emblem plate at the sternum
  o.push(part(tube([[-78, 202], [-40, 264], [0, 322], [40, 398], [74, 468]], [16, 16, 16, 16, 16]), M.strap, { v: "s", lw: 1.6,
    inner: taper([[-76, 208], [-38, 268], [2, 326], [42, 402], [72, 466]], 1, { color: "#c07a5a", op: 0.7, a: 0, b: 0 }) }));
  o.push(part(S(xf([[0, -17], [16, -8], [16, 10], [0, 18], [-16, 10], [-16, -8]], { tx: 0, ty: 322 })), M.brass, { v: "s", gloss: true, lw: 1.6,
    inner: `<path d="${emblemPath(0, 322, 10)}" fill="${M.brass.ln}" opacity="0.8"/>` }));

  // ---- arms. Hero's right (viewer left): sleeve rolled to the elbow over a heavy gauntlet
  const sR = limb(armR, ARM_FRONT.filter((r) => r[0] <= 1.02), { add: 7, k: 1.08, capB: 0.2 });
  o.push(part(sR.d, C, { v: "l", lw: 2.2,
    sh: [[S([[-102, 200], [-80, 210], [-94, 420], [-110, 420]]), "s"]],
    inner: [fold([[-126, 300], [-112, 310]], 1.6, C, 0.7), sheen([[-118, 232], [-126, 270], [-128, 320]], 3)].join("") }));
  const [c0, c1] = across(armR, 0.98, 24, 22);
  o.push(part(S([[c0[0] - 4, c0[1] - 8], [c1[0] + 3, c1[1] - 8], [c1[0] + 3, c1[1] + 12], [c0[0] - 4, c0[1] + 14]]), R, { v: "s", lw: 1.8 }));
  const g = [across(armR, 1.06, 27, 23), across(armR, 1.3, 30, 25), across(armR, 1.7, 26, 21), across(armR, 1.97, 22, 18)];
  const gaunt = [g[0][0], g[1][0], g[2][0], g[3][0], g[3][1], g[2][1], g[1][1], g[0][1]];
  const ring = (t) => { const [p, q] = across(armR, t, 30, 28); return fold([p, q], 1.6, M.steel); };
  o.push(part(S(gaunt), M.steel, { v: "m", gloss: true, lw: 2,
    inner: [ring(1.42), ring(1.75),
      taper([boneAt(armR, 1.1), boneAt(armR, 1.5), boneAt(armR, 1.9)].map((p) => [p[0] - 6, p[1]]), 3.4, { color: M.glow, a: 0.3, b: 0.3 }),
      taper([boneAt(armR, 1.14), boneAt(armR, 1.5), boneAt(armR, 1.86)].map((p) => [p[0] - 6, p[1]]), 1.2, { color: M.glowCore, a: 0.3, b: 0.3 })].join("") }));
  o.push(part(S(xf([[-16, -10], [10, -12], [16, 4], [4, 14], [-14, 10]], { tx: SK.elR[0] - 10, ty: SK.elR[1] + 8 })), M.steel, { v: "s", gloss: true, lw: 1.6 }));
  o.push(handHang({ tx: SK.wrR[0], ty: SK.wrR[1] + 2, rot: 2, s: 0.92 }, { armored: true }));

  // hero's left (viewer right): full sleeve with a wide red turn-back cuff, leather glove
  const sL = limb(armL, ARM_FRONT.filter((r) => r[0] <= 1.72), { add: 7, k: 1.08, flip: true, capB: 0.2 });
  o.push(part(sL.d, C, { v: "l", lw: 2.2,
    sh: [[S([[118, 200], [160, 200], [170, 520], [134, 520], [124, 390]]), "s"]],
    inner: [fold([[108, 392], [120, 402], [136, 398]], 1.6, C, 0.7), fold([[104, 320], [126, 330]], 1.6, C, 0.6), sheen([[98, 214], [112, 206]], 2.4, M.coatHi, 0.6)].join("") }));
  const [d0, d1] = across(armL, 1.66, 20, 22), [e0, e1] = across(armL, 1.9, 24, 26);
  o.push(part(S([d0, d1, e1, e0]), R, { v: "s", lw: 1.8 }));
  o.push(handHang({ tx: SK.wrL[0] + 2, ty: SK.wrL[1] + 4, fx: true, rot: -3, s: 0.92 }));

  // ---- rounded shoulder caps with red piping (the toy-like top of the silhouette)
  const cap = (cx, cy, fx) => {
    const P = (pts) => xf(pts, { tx: cx, ty: cy, fx });
    return part(S(P([[-30, 8], [-22, -10], [0, -18], [22, -12], [32, 6], [26, 22], [0, 14], [-24, 20]])), C, { v: "m", gloss: true, lw: 2,
      inner: taper(P([[-26, 16], [0, 10], [28, 18]]), 2.6, { color: R.c, a: 0.2, b: 0.2 }) });
  };
  o.push(cap(-100, 218, false), cap(98, 206, true));
  // ---- collar: tall standing collar, open at the front, red inside
  const wingR = [[-26, 186], [-36, 148], [-44, 100, 1], [-66, 94], [-86, 106, 1], [-92, 150], [-100, 206]];
  o.push(part(S(wingR), R, { v: "m", lw: 2, sh: [[S([[-50, 90], [-30, 90], [-24, 200], [-50, 200]]), "d"]] }));
  o.push(part(S(mirror(wingR).map((p) => [p[0], p[1] - 6, p[2]])), R, { v: "m", lw: 2, sh: [[S([[30, 90], [50, 90], [50, 200], [24, 200]]), "d"]] }));
  o.push(part(S([[-44, 100], [-66, 94], [-86, 106], [-92, 114], [-66, 102], [-46, 106]]), C, { v: "flat", lw: 1.4 }));
  o.push(part(S([[44, 94], [66, 88], [86, 100], [92, 108], [66, 96], [46, 100]]), C, { v: "flat", lw: 1.4 }));
  o.push(part(S([[-22, 112], [-23, 140], [-25, 160], [-30, 178], [0, 184], [30, 176], [25, 158], [23, 140], [22, 112]]), M.skin, { v: "m", lw: 1.5,
    sh: [[S([[-40, 100], [-24, 128], [0, 150], [24, 128], [40, 100]]), "s"], [S([[6, 120], [40, 110], [40, 200], [16, 200]]), "s"]],
    inner: [taper([[-16, 140], [-9, 162], [-3, 174]], 1.4, { color: M.skin.ln, op: 0.45 }), taper([[16, 140], [9, 162], [3, 174]], 1.4, { color: M.skin.ln, op: 0.45 })].join("") }));
  o.push(headFront());
  return o.join("");
}
