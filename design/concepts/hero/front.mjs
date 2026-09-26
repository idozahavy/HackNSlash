// Front turnaround view. Figure space: crown (0, 0), soles y = 1000, x = 0 centre, viewer's left is
// the hero's right. Contrapposto: weight on the hero's right leg (viewer left), so that hip rides
// up and that shoulder drops; the free leg relaxes out.
import { part, taper, tube, shade, deep, mix } from "./ink.mjs";
import { S, poly, ell, mirror, xf } from "./geo.mjs";
import { M } from "./mats.mjs";
import { headFront } from "./headFront.mjs";
import { sword, emblemPath } from "./sword.mjs";

const fold = (pts, w = 1.8, mat = M.coat, op = 0.8) => taper(pts, w, { a: 0.05, b: 0.05, color: mat.ln, op });
const lightFold = (pts, w = 1.6, c = "#ffffff", op = 0.18) => taper(pts, w, { a: 0.05, b: 0.05, color: c, op });

/** Relaxed gloved hand hanging at the side, seen from the thumb side. side -1 = viewer left. */
export function hangingHand(wx, wy, side, mat = M.glove, { armored = false } = {}) {
  const T = (pts) => xf(pts, { s: [side, 1], tx: wx, ty: wy });
  const out = [];
  // far fingers (ring, little) first, then middle, index, then the back of the hand and the thumb
  out.push(part(tube(T([[-10, 58], [-12, 80], [-6, 96]]), [13, 12, 11]), mat, { v: "s", lw: 1.3 }));
  out.push(part(tube(T([[-2, 60], [-2, 86], [4, 104]]), [14, 13, 12]), mat, { v: "s", lw: 1.3 }));
  out.push(part(tube(T([[8, 58], [10, 82], [16, 98], [12, 106]]), [15, 14, 13, 12]), mat, { v: "s", lw: 1.3 }));
  const palm = [[-16, 4], [14, 2], [20, 30], [18, 58], [6, 66], [-12, 64], [-19, 34]];
  out.push(part(S(T(palm)), mat, { v: "s", lw: 1.5, gloss: true,
    inner: taper(T([[-8, 60], [2, 63], [12, 60]]), 1.4, { color: "#6a5a7a", op: 0.7 }) }));
  if (armored) out.push(part(S(T([[-12, 40], [14, 38], [18, 52], [14, 60], [-10, 60], [-15, 50]])), M.steel, { v: "xs", gloss: true, lw: 1.2 }));
  out.push(part(tube(T([[16, 18], [26, 38], [28, 56], [24, 68]]), [16, 14, 12, 11]), mat, { v: "s", lw: 1.4, gloss: true }));
  return out.join("");
}

export function heroFront() {
  const o = [];
  const C = M.coat, R = M.lining;
  // ---- sword on the back: guard behind the right shoulder, blade tip out past the free leg
  o.push(sword(-78, 148, -21.5, 1, { lw: 2.2 }));

  // ---- coat tails and back skirt (behind the legs: we see the red lining)
  const skirt = [[-94, 440], [-122, 560], [-140, 690], [-148, 800], [-130, 856, 1], [-96, 808], [-60, 800], [-18, 846, 1], [10, 800], [60, 812], [100, 812], [136, 862, 1], [154, 804], [148, 690], [130, 566], [96, 450]];
  o.push(part(S(skirt), R, { v: "l", lw: 2.2,
    sh: [[S([[-60, 480], [60, 480], [70, 860], [-70, 860]]), "d"], [S([[100, 460], [170, 460], [170, 900], [120, 870], [110, 700]]), "s"]],
    inner: [fold([[-116, 600], [-128, 720], [-134, 810]], 2, R), fold([[124, 610], [136, 730], [140, 820]], 2, R)].join("") }));
  // outer shell showing where the tail edges curl forward
  o.push(part(tube([[-96, 446], [-124, 566], [-142, 694], [-150, 800], [-131, 855]], [8, 9, 10, 10, 4], { tip: true }), C, { v: "flat", lw: 1.6 }));
  o.push(part(tube([[98, 456], [131, 572], [150, 694], [155, 804], [137, 860]], [8, 9, 10, 10, 4], { tip: true }), C, { v: "flat", lw: 1.6 }));

  // ---- legs
  const legW = tube([[-50, 440], [-51, 560], [-47, 650], [-44, 728], [-40, 805]], [[52, 44], [52, 40], [41, 30], [31, 27], [33, 26]]);
  o.push(part(legW, M.pants, { v: "l", lw: 2,
    sh: [[S([[-20, 520], [0, 520], [-10, 800], [-30, 800]]), "d", 0.6]],
    inner: [fold([[-68, 700], [-50, 716], [-36, 712]], 2, M.pants), fold([[-60, 760], [-44, 752]], 1.8, M.pants), lightFold([[-86, 520], [-84, 600], [-76, 680]], 3)].join("") }));
  const legF = tube([[48, 448], [53, 565], [58, 650], [62, 732], [70, 805]], [[42, 52], [40, 50], [30, 40], [27, 31], [27, 33]]);
  o.push(part(legF, M.pants, { v: "l", lw: 2,
    inner: [fold([[44, 706], [62, 718], [80, 708]], 2, M.pants), fold([[56, 764], [72, 758]], 1.8, M.pants), lightFold([[14, 540], [22, 620], [34, 690]], 3)].join("") }));

  // ---- boots: chunky shaft, bulbous toe, bone sole, two strap buckles
  const boot = (cx, turn) => {
    const T = (pts) => xf(pts, { tx: cx, ty: 0 });
    const b = [];
    const shaft = [[-38, 786], [36, 788], [34, 860], [32, 934], [-34, 936], [-38, 860]];
    const toe = turn ? [[-36, 918], [30, 912], [54, 930], [64, 962], [40, 984], [-38, 986], [-44, 952]] : [[-40, 920], [36, 922], [44, 950], [42, 982], [-44, 984], [-48, 952]];
    const sole = turn ? [[-42, 974], [44, 974], [68, 966], [70, 996], [-44, 1000]] : [[-50, 974], [48, 976], [50, 1000], [-52, 1000]];
    b.push(part(S(T(sole)), M.sole, { v: "s", lw: 1.8, inner: [0, 1, 2, 3, 4, 5].map((i) => taper(T([[-40 + i * 16, 990], [-36 + i * 16, 999]]), 2, { color: M.sole.ln, op: 0.6 })).join("") }));
    b.push(part(S(T(toe)), M.boot, { v: "m", gloss: true, lw: 2 }));
    b.push(part(S(T(shaft)), M.boot, { v: "m", gloss: true, lw: 2,
      sh: [[S(T([[-40, 780], [40, 780], [40, 800], [-40, 804]])), "d"]] }));
    b.push(part(S(T([[-42, 780], [40, 782], [38, 800], [-41, 800]])), M.lining, { v: "flat", lw: 1.6 }));
    for (const y of [826, 884]) {
      b.push(part(S(T([[-40, y], [37, y - 4], [36, y + 11], [-39, y + 14]])), M.strap, { v: "xs", lw: 1.4 }));
      b.push(part(poly(T([[8, y - 6], [24, y - 7], [24, y + 14], [8, y + 15]])), M.brass, { v: "xs", gloss: true, lw: 1.2,
        inner: `<path d="${poly(T([[12, y - 2], [20, y - 3], [20, y + 10], [12, y + 11]]))}" fill="${M.strap.c}"/>` }));
    }
    return b.join("");
  };
  o.push(boot(-40, false), boot(80, true));

  // ---- shirt (visible in the V and under the cropped coat front)
  o.push(part(S([[-34, 168], [0, 180], [34, 166], [44, 300], [46, 470], [-44, 466], [-42, 300]]), M.shirt, { v: "l", lw: 1.6,
    sh: [[S([[-40, 160], [40, 160], [40, 214], [0, 226], [-40, 214]]), "d", 0.7]] }));

  // ---- belts: hip belt with the emblem buckle, a slung belt with the thigh holster
  o.push(part(tube([[-96, 470], [-40, 476], [30, 482], [98, 474]], [20, 20, 20, 20]), M.strap, { v: "s", lw: 1.6 }));
  o.push(part(tube([[-90, 486], [-20, 506], [50, 530], [104, 540]], [14, 14, 14, 14]), M.strap, { v: "s", lw: 1.5 }));
  o.push(part(S([[88, 520], [124, 522], [128, 610], [104, 626], [86, 604]]), M.strap, { v: "m", lw: 1.8,
    inner: taper([[92, 540], [120, 542]], 1.6, { color: "#b0705a", op: 0.8 }) }));
  o.push(part(S([[92, 500], [118, 498], [122, 528], [96, 530]]), M.glove, { v: "s", gloss: true, lw: 1.5 }));
  o.push(part(poly([[-24, 462], [16, 466], [14, 494], [-26, 490]]), M.brass, { v: "s", gloss: true, lw: 1.5,
    inner: `<path d="${emblemPath(-5, 478, 9)}" fill="${M.brass.ln}" opacity="0.75"/>` }));

  // ---- coat body: two front panels, open V to the harness, cut away below the waist
  const panelL = [[-30, 174], [-62, 182], [-100, 194], [-128, 206], [-136, 236], [-120, 290], [-104, 330], [-94, 380], [-90, 430], [-100, 480, 1], [-62, 470], [-26, 460, 1], [-16, 380], [-8, 322, 1], [-18, 250], [-24, 196]];
  const panelR = [[30, 172], [62, 180], [100, 188], [128, 198], [136, 228], [122, 284], [106, 326], [96, 380], [93, 436], [104, 488, 1], [64, 478], [28, 464, 1], [14, 380], [6, 322, 1], [18, 250], [24, 194]];
  o.push(part(S(panelL), C, { v: "xl", lw: 2.2,
    sh: [[S([[-140, 300], [-104, 290], [-86, 420], [-96, 500], [-140, 500]]), "s"]],
    inner: [fold([[-80, 250], [-70, 330], [-60, 400]], 1.6, C, 0.6), lightFold([[-110, 214], [-80, 208], [-50, 210]], 3, M.coatHi, 0.9)].join("") }));
  o.push(part(S(panelR), C, { v: "xl", lw: 2.2,
    sh: [[S([[70, 200], [140, 200], [140, 500], [70, 500], [96, 380]]), "s"]],
    inner: [fold([[70, 250], [62, 330], [54, 400]], 1.6, C, 0.6), lightFold([[50, 206], [80, 200], [104, 202]], 3, M.coatHi, 0.7)].join("") }));
  // red facing along the lower front edges
  o.push(part(S([[-8, 322], [-16, 380], [-26, 460], [-36, 458], [-26, 380], [-17, 330]]), R, { v: "flat", lw: 1.2 }));
  o.push(part(S([[6, 322], [14, 380], [28, 464], [38, 462], [24, 380], [15, 330]]), R, { v: "flat", lw: 1.2 }));

  // ---- harness strap for the sword, emblem plate at the sternum
  o.push(part(tube([[-80, 196], [-40, 262], [0, 322], [42, 400], [78, 470]], [17, 17, 17, 17, 17]), M.strap, { v: "s", lw: 1.6,
    inner: fold([[-78, 202], [-38, 266], [2, 326], [44, 404], [76, 468]], 1, { ln: "#c07a5a" }, 0.7) }));
  o.push(part(S(xf([[0, -17], [16, -8], [16, 10], [0, 18], [-16, 10], [-16, -8]], { tx: 0, ty: 322 })), M.brass, { v: "s", gloss: true, lw: 1.6,
    inner: `<path d="${emblemPath(0, 322, 10)}" fill="${M.brass.ln}" opacity="0.8"/>` }));

  // ---- arms. Hero's right (viewer left): short sleeve over a heavy gauntlet
  o.push(part(tube([[-124, 214], [-134, 300], [-141, 380], [-145, 420]], [[32, 26], [31, 24], [29, 22], [29, 21]]), C, { v: "l", lw: 2.2,
    sh: [[S([[-128, 200], [-100, 200], [-110, 440], [-126, 440]]), "s"]],
    inner: [fold([[-150, 330], [-136, 340]], 1.6, C, 0.7), fold([[-152, 390], [-132, 396]], 1.6, C, 0.7)].join("") }));
  o.push(part(S([[-178, 418], [-116, 414], [-112, 440], [-180, 446]]), R, { v: "s", lw: 1.8 }));
  const gaunt = [[-178, 440], [-122, 436], [-118, 470], [-124, 522], [-134, 548], [-168, 550], [-178, 520], [-182, 476]];
  o.push(part(S(gaunt), M.steel, { v: "m", gloss: true, lw: 2,
    inner: [fold([[-180, 480], [-120, 474]], 1.6, M.steel), fold([[-178, 516], [-124, 510]], 1.6, M.steel),
      taper([[-152, 446], [-150, 480], [-151, 530]], 3.4, { color: M.glow, a: 0.3, b: 0.3 }),
      taper([[-152, 452], [-150, 480], [-151, 522]], 1.2, { color: M.glowCore, a: 0.3, b: 0.3 })].join("") }));
  o.push(hangingHand(-151, 544, -1, M.glove, { armored: true }));

  // hero's left (viewer right): full sleeve, wide red turn-back cuff, leather glove
  o.push(part(tube([[124, 206], [134, 296], [140, 380], [146, 460], [150, 505]], [[24, 30], [24, 30], [22, 28], [21, 26], [22, 27]]), C, { v: "l", lw: 2.2,
    sh: [[S([[140, 200], [180, 200], [180, 520], [156, 520]]), "s"]],
    inner: [fold([[118, 400], [138, 410], [160, 404]], 1.6, C, 0.7), fold([[124, 330], [150, 336]], 1.6, C, 0.6)].join("") }));
  o.push(part(S([[122, 496], [178, 490], [182, 534], [120, 540]]), R, { v: "s", lw: 1.8,
    inner: fold([[124, 512], [180, 506]], 1.4, R, 0.6) }));
  o.push(hangingHand(151, 538, 1, M.glove));

  // ---- shoulder shapes: squared coat shoulders with a stitched seam
  o.push(fold([[-124, 206], [-130, 240], [-126, 280]], 1.6, C, 0.7), fold([[126, 198], [132, 236], [128, 276]], 1.6, C, 0.7));

  // ---- neck, collar, head
  const wingL = [[-28, 184], [-38, 148], [-46, 100, 1], [-68, 96], [-88, 108, 1], [-92, 150], [-102, 200]];
  o.push(part(S(wingL), R, { v: "m", lw: 2, sh: [[S([[-50, 90], [-30, 90], [-24, 200], [-50, 200]]), "d"]] }));
  o.push(part(S(mirror(wingL).map((p) => [p[0], p[1] - 6, p[2]])), R, { v: "m", lw: 2, sh: [[S([[30, 90], [50, 90], [50, 200], [24, 200]]), "d"]] }));
  o.push(part(S([[-46, 100], [-68, 96], [-88, 108], [-94, 116], [-68, 104], [-48, 108]]), C, { v: "flat", lw: 1.4 }));
  o.push(part(S([[46, 94], [68, 90], [88, 102], [94, 110], [68, 98], [48, 102]]), C, { v: "flat", lw: 1.4 }));
  o.push(part(S([[-22, 112], [-23, 140], [-26, 162], [-32, 180], [0, 186], [32, 178], [26, 160], [23, 140], [22, 112]]), M.skin, { v: "m", lw: 1.5,
    sh: [[S([[-40, 100], [-22, 134], [0, 146], [22, 134], [40, 100]]), "s"], [S([[-40, 170], [40, 168], [40, 200], [-40, 200]]), "d", 0.6]],
    inner: [taper([[-16, 140], [-9, 164], [-3, 176]], 1.4, { color: M.skin.ln, op: 0.45 }), taper([[16, 140], [9, 164], [3, 176]], 1.4, { color: M.skin.ln, op: 0.45 })].join("") }));
  o.push(headFront());
  return o.join("");
}
