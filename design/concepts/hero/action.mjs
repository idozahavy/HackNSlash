// Splash: the follow-through of a rising slash into a deep lunge, facing viewer right.
// Line of action: back boot (lower left) -> extended back leg -> spine -> sword arm -> blade tip
// (upper right). The upper body turns nearly to profile over hips at 3/4, the head turns back to
// 3/4 toward the viewer; coat tails, hair and the free arm trail to the left.
import { part, taper, tube } from "./ink.mjs";
import { S, poly, xf, ell } from "./geo.mjs";
import { M } from "./mats.mjs";
import { head3q } from "./head3q.mjs";
import { limb, across, boneAt, ARM_SIDE, LEG_SIDE, LEG_FRONT, ARM_FRONT } from "./body.mjs";
import { handGrip, handOpen } from "./hands.mjs";
import { fold, sheen } from "./front.mjs";
import { blendProfile } from "./rig.mjs";
import { sword, BLADE_LEN } from "./sword.mjs";

export const AJ = {
  // near (hero's right) leg leads, far leg extends behind
  hipN: [-6, 690], knN: [228, 738], anN: [246, 946],
  hipF: [22, 680], knF: [-160, 812], anF: [-326, 924],
  shN: [156, 432], elN: [320, 414], wrN: [464, 398],
  shF: [176, 424], elF: [60, 338], wrF: [-60, 280],
  blade: -55,
};

/** Boot from ankle, heel and toe points (screen space), shaft along the shin direction. */
function bootAt(an, heel, toe, shinDir, { far = false, lift = 0 } = {}) {
  const mat = far ? { ...M.boot, c: "#4a1826" } : M.boot;
  const [sx, sy] = shinDir; // unit vector from ankle up the shin
  const px = -sy, py = sx; // perpendicular
  const up = (d, w) => [an[0] + sx * d + px * w, an[1] + sy * d + py * w];
  const along = [toe[0] - heel[0], toe[1] - heel[1]];
  const L = Math.hypot(...along), ax = along[0] / L, ay = along[1] / L; // heel -> toe
  const nx = ay, ny = -ax; // sole normal (up from the sole)
  const F = (u, v) => [heel[0] + ax * u + nx * v, heel[1] + ay * u + ny * v];
  const o = [];
  // sole
  o.push(part(S([F(-6, 0), F(L * 0.55, -1), F(L + 6, 4), F(L + 8, 18), F(L * 0.6, 22), F(-8, 22)]), M.sole, { v: "s", lw: 1.8,
    inner: [0, 1, 2, 3, 4, 5, 6].map((i) => taper([F(6 + i * L * 0.14, 4), F(8 + i * L * 0.14, -1)], 2, { color: M.sole.ln, op: 0.5 })).join("") }));
  // foot box
  o.push(part(S([F(-2, 18), F(L * 0.3, 20), F(L * 0.7, 30), F(L + 4, 22), F(L + 2, 50), F(L * 0.62, 70), F(L * 0.3, 78), up(10, -30), F(-4, 60)]), mat, { v: "m", gloss: true, lw: 2 }));
  // shaft
  o.push(part(S([up(-14, -32), up(-12, 30), up(60, 30), up(122, 30), up(124, -30), up(60, -32)]), mat, { v: "m", gloss: true, lw: 2 }));
  o.push(part(S([up(118, -33), up(118, 32), up(132, 32), up(132, -33)]), M.lining, { v: "flat", lw: 1.4 }));
  for (const d of [40, 88]) {
    o.push(part(S([up(d, -33), up(d, 31), up(d + 13, 31), up(d + 13, -33)]), M.strap, { v: "xs", lw: 1.3 }));
    o.push(part(S([up(d - 5, 4), up(d - 5, 18), up(d + 18, 18), up(d + 18, 4)]), M.brass, { v: "xs", gloss: true, lw: 1.1 }));
  }
  return o.join("");
}

/** Slash trail: a tapered crescent along an ellipse arc (degrees), behind or in front of the figure. */
function slashArc(cx, cy, rx, ry, a0, a1, w, { color = M.glow, core = "#ffffff", op = 1 } = {}) {
  const n = 40, outer = [], inner = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, a = ((a0 + (a1 - a0) * t) * Math.PI) / 180;
    const th = w * Math.sin(Math.PI * t ** 0.8) ** 1.2;
    outer.push([cx + Math.cos(a) * (rx + th * 0.5), cy + Math.sin(a) * (ry + th * 0.5)]);
    inner.push([cx + Math.cos(a) * (rx - th * 0.5), cy + Math.sin(a) * (ry - th * 0.5)]);
  }
  const d = poly([...outer, ...inner.reverse()]);
  const coreD = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, a = ((a0 + (a1 - a0) * t) * Math.PI) / 180;
    const th = w * 0.36 * Math.sin(Math.PI * t ** 0.7) ** 1.5;
    coreD.push([cx + Math.cos(a) * (rx + th * 0.3), cy + Math.sin(a) * (ry + th * 0.3)]);
  }
  const coreIn = [];
  for (let i = n; i >= 0; i--) {
    const t = i / n, a = ((a0 + (a1 - a0) * t) * Math.PI) / 180;
    const th = w * 0.36 * Math.sin(Math.PI * t ** 0.7) ** 1.5;
    coreIn.push([cx + Math.cos(a) * (rx - th * 0.7), cy + Math.sin(a) * (ry - th * 0.7)]);
  }
  return `<g opacity="${op}"><path d="${d}" fill="${color}" opacity="0.85"/><path d="${poly([...coreD, ...coreIn])}" fill="${core}"/></g>`;
}

export function heroAction({ fx = true } = {}) {
  const o = [];
  const C = M.coat, R = M.lining;
  const legP = blendProfile(LEG_FRONT, LEG_SIDE, 0.7);
  const armP = blendProfile(ARM_FRONT, ARM_SIDE, 0.6);
  const legN = [AJ.hipN, AJ.knN, AJ.anN], legF = [AJ.hipF, AJ.knF, AJ.anF];
  const armN = [AJ.shN, AJ.elN, AJ.wrN], armF = [AJ.shF, AJ.elF, AJ.wrF];

  // ---- slash trail behind the figure: rising arc from low behind to the blade tip
  const K = 1.18, GX = AJ.wrN[0] + 4 + 67 * K, GY = AJ.wrN[1] - 18 + 5 * K;
  const TIP = [GX + 0.574 * 584 * K, GY - 0.819 * 584 * K];
  if (fx) {
    const path = [[-80, 910], [260, 1000], [620, 860], [860, 540], [960, 190], TIP];
    const grad = `<defs><linearGradient id="slashG" gradientUnits="userSpaceOnUse" x1="-80" y1="910" x2="${TIP[0]}" y2="${TIP[1]}"><stop offset="0" stop-color="${M.glow}" stop-opacity="0"/><stop offset="0.45" stop-color="${M.glow}" stop-opacity="0.35"/><stop offset="1" stop-color="${M.glow}" stop-opacity="0.95"/></linearGradient>
<linearGradient id="slashW" gradientUnits="userSpaceOnUse" x1="-80" y1="910" x2="${TIP[0]}" y2="${TIP[1]}"><stop offset="0.3" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#fff" stop-opacity="1"/></linearGradient></defs>`;
    o.push(`<g style="display: var(--fx, inline)">${grad}${taper(path, 120, { a: 0, b: 0.05, bias: 0.8, color: "url(#slashG)" })}${taper(path.map((p) => [p[0] - 14, p[1] + 6]), 34, { a: 0, b: 0.05, bias: 0.82, color: "url(#slashW)" })}${[0, 1, 2].map((i) => taper([[560 + i * 60, 980 - i * 40], [800 + i * 40, 700 - i * 60], [900 + i * 20, 420 - i * 60]], 5, { a: 0, b: 0, color: "#ffd0e6", op: 0.6 })).join("")}</g>`);
  }

  // ---- far arm swung back for balance, open hand
  const sF = limb(armF, armP.filter((r) => r[0] <= 1.72), { add: 7, k: 1.05, capB: 0.2 });
  o.push(part(sF.d, { ...C, c: "#2c3d6c" }, { v: "l", lw: 2 }));
  const [d0, d1] = across(armF, 1.64, 21, 21), [e0, e1] = across(armF, 1.9, 26, 26);
  o.push(part(S([d0, d1, e1, e0]), R, { v: "s", lw: 1.8 }));
  o.push(handOpen({ tx: AJ.wrF[0] - 4, ty: AJ.wrF[1] - 2, rot: 118, s: 0.95 }, { curl: 0.2 }));

  // ---- flowing hair locks trailing behind the head (drawn before the head)
  const H = M.hair;
  const lockT = (pts, ws) => tube(pts, ws, { tip: true, tip0: true });
  o.push(part(lockT([[190, 270], [130, 250], [70, 250], [20, 226]], [0, [14, 20], [10, 12], 0]), H, { v: "m" }));
  o.push(part(lockT([[196, 300], [130, 300], [70, 316], [10, 306]], [0, [16, 18], [10, 10], 0]), H, { v: "m" }));
  o.push(part(lockT([[196, 330], [140, 346], [90, 372], [40, 372]], [0, [12, 14], [8, 8], 0]), H, { v: "m" }));

  // ---- coat tails whipping back (lining flashes red underneath)
  const tailA = [[40, 600], [-40, 590], [-150, 566], [-260, 580], [-350, 624], [-470, 626, 1], [-410, 660], [-372, 690, 1], [-330, 672], [-270, 690], [-190, 674], [-110, 690], [-20, 690], [30, 700]];
  const tailB = [[40, 660], [-40, 690], [-140, 724], [-230, 770], [-320, 832], [-400, 884, 1], [-330, 890], [-300, 918, 1], [-250, 876], [-180, 836], [-100, 806], [-20, 776], [60, 720]];
  o.push(part(S(tailB), R, { v: "l", lw: 2.2, sh: [[S([[-400, 860], [60, 700], [60, 760], [-400, 920]]), "s"]],
    inner: fold([[20, 720], [-120, 776], [-260, 846]], 2, R) }));
  o.push(part(S([[40, 656], [-40, 684], [-140, 716], [-230, 762], [-320, 824], [-400, 884, 1], [-350, 846], [-260, 790], [-150, 736], [-40, 700], [40, 676]]), C, { v: "m", lw: 1.8 }));
  o.push(part(S(tailA), C, { v: "xl", lw: 2.2,
    sh: [[S([[-470, 670], [40, 690], [40, 720], [-470, 720]]), "s"]],
    inner: [fold([[0, 640], [-140, 626], [-300, 650]], 1.8, C, 0.7), sheen([[-40, 612], [-180, 598], [-320, 624]], 3.4, M.coatHi, 0.8)].join("") }));
  // the upper tail twists near its tip: the red lining turns up
  o.push(part(S([[-392, 646], [-470, 626, 1], [-418, 660], [-404, 664]]), R, { v: "s", lw: 1.4 }));
  o.push(fold([[-160, 590], [-230, 640], [-270, 686]], 1.8, C, 0.8), fold([[-60, 604], [-110, 650], [-120, 688]], 1.6, C, 0.6));

  // ---- far leg extended behind
  const lF = limb(legF, legP, { add: 7, flip: true, ext: [26, 0] });
  o.push(part(lF.d, { ...M.pants, c: "#35344a" }, { v: "l", lw: 2,
    inner: [fold([[-150, 790], [-164, 810], [-160, 834]], 2, M.pants), fold([[-60, 740], [-90, 780]], 1.8, M.pants, 0.6)].join("") }));
  const dF = [AJ.knF[0] - AJ.anF[0], AJ.knF[1] - AJ.anF[1]], lf = Math.hypot(...dF);
  o.push(bootAt(AJ.anF, [-372, 948], [-262, 998], [dF[0] / lf, dF[1] / lf], { far: true }));

  // ---- torso (near profile, leaning into the lunge): pecs forward, scapula and lumbar curve behind
  const torso = [[130, 378], [200, 400], [236, 440], [248, 490], [238, 530], [214, 574], [186, 612], [160, 656], [100, 700], [10, 712], [-44, 680], [-30, 620], [0, 580], [26, 512], [62, 438], [96, 398]];
  o.push(part(S(torso), M.shirt, { v: "l", lw: 1.6 }));
  // belts, tilted with the pelvis
  o.push(part(tube([[-40, 626], [30, 646], [110, 660], [178, 648]], [20, 20, 20, 20]), M.strap, { v: "s", lw: 1.6 }));
  o.push(part(tube([[-36, 650], [30, 680], [100, 698], [160, 690]], [14, 14, 14, 14]), M.strap, { v: "s", lw: 1.5 }));
  o.push(part(poly([[142, 640], [170, 638], [172, 664], [144, 668]]), M.brass, { v: "s", gloss: true, lw: 1.5 }));
  const coat = [[122, 370], [198, 396], [240, 436], [258, 488], [250, 532], [226, 576], [196, 612], [176, 648, 1], [110, 650], [30, 640, 1], [-38, 626], [-10, 586], [18, 516], [54, 436], [88, 392]];
  o.push(part(S(coat), C, { v: "xl", lw: 2.2,
    sh: [[S([[230, 470], [280, 470], [280, 660], [170, 660], [200, 600], [232, 540]]), "s"], [S([[-40, 560], [60, 580], [80, 660], [-40, 660]]), "s"],
      [S([[40, 470], [90, 420], [70, 520], [40, 560]]), "s", 0.6]],
    inner: [`<path d="${S([[70, 420], [110, 392], [160, 392], [196, 404], [170, 424], [120, 440], [80, 470]])}" fill="${M.coatHi}" opacity="0.55"/>`, fold([[206, 440], [196, 520], [176, 600]], 1.8, C, 0.7), fold([[190, 500], [226, 516], [252, 506]], 2, C, 0.8), fold([[150, 560], [166, 600], [150, 636]], 1.6, C, 0.6), fold([[60, 470], [90, 520]], 1.6, C, 0.5), sheen([[70, 438], [36, 494], [8, 560]], 3.4), sheen([[196, 420], [226, 452]], 2.6, M.coatHi, 0.7)].join("") }));
  o.push(part(S([[196, 400], [224, 420], [214, 440], [194, 424]]), M.shirt, { v: null, lw: 1 }));
  o.push(part(tube([[210, 414], [236, 460], [240, 510], [222, 566], [190, 616], [170, 648]], [8, 8, 8, 8, 8, 8]), R, { v: "flat", lw: 1.1 }));
  // harness strap across the back and chest
  o.push(part(tube([[84, 404], [150, 440], [206, 508], [210, 600]], [16, 16, 16, 16]), M.strap, { v: "s", lw: 1.6 }));

  // ---- near leg leading, knee over the boot
  const lN = limb(legN, legP, { add: 7, flip: true, ext: [26, 0] });
  o.push(part(lN.d, M.pants, { v: "l", lw: 2,
    sh: [[S([[0, 716], [120, 740], [220, 770], [262, 800], [262, 820], [0, 820]]), "s"]],
    inner: [fold([[200, 720], [214, 746], [236, 760]], 2, M.pants), fold([[90, 700], [120, 746]], 1.8, M.pants, 0.6), sheen([[40, 676], [120, 690], [190, 700]], 3.4, "#6c6b8a", 0.9), sheen([[250, 780], [262, 850], [258, 900]], 3, "#6c6b8a", 0.8)].join("") }));
  const dN = [AJ.knN[0] - AJ.anN[0], AJ.knN[1] - AJ.anN[1]], ln = Math.hypot(...dN);
  o.push(bootAt(AJ.anN, [200, 978], [338, 978], [dN[0] / ln, dN[1] / ln]));

  // ---- head (3/4, cocky grin), collar
  o.push(part(S([[124, 372], [112, 318], [120, 284, 1], [144, 294], [168, 340], [200, 398], [160, 418]]), C, { v: "m", lw: 2 }));
  o.push(part(S([[160, 338], [184, 374], [202, 406], [166, 424], [132, 402]]), M.skin, { v: "m", lw: 1.5, sh: [[S([[150, 330], [220, 340], [220, 430], [150, 430]]), "s"]] }));
  o.push(`<g transform="translate(192 222) rotate(10) scale(1.06)">${head3q("cocky", { bust: false })}</g>`);
  o.push(part(S([[206, 432], [236, 400], [250, 362, 1], [230, 360], [212, 400], [186, 420]]), R, { v: "m", lw: 2 }));

  // ---- sword arm: shoulder cap, sleeve, gauntlet, fist on the grip
  const sN = limb(armN, armP.filter((r) => r[0] <= 1.02), { add: 11, k: 1.22, capB: 0.2 });
  o.push(part(sN.d, C, { v: "l", lw: 2.2, sh: [[S([[150, 440], [330, 420], [330, 460], [150, 480]]), "s"]], inner: sheen([[176, 408], [240, 398], [296, 396]], 3.4) + fold([[270, 398], [262, 414], [270, 432]], 1.8, C, 0.8) + fold([[290, 400], [286, 420]], 1.6, C, 0.7) }));
  const [c0, c1] = across(armN, 0.98, 27, 25);
  o.push(part(S([c0, c1, [c1[0] + 14, c1[1] + 2], [c0[0] + 14, c0[1] + 2]]), R, { v: "s", lw: 1.8 }));
  const g = [across(armN, 1.06, 29, 26), across(armN, 1.3, 33, 29), across(armN, 1.7, 28, 24), across(armN, 1.97, 24, 20)];
  const ring = (tt) => { const [p, q] = across(armN, tt, 35, 30); return fold([p, q], 1.6, M.steel); };
  o.push(part(S([g[0][0], g[1][0], g[2][0], g[3][0], g[3][1], g[2][1], g[1][1], g[0][1]]), M.steel, { v: "m", gloss: true, lw: 2,
    inner: [ring(1.42), ring(1.75),
      taper([boneAt(armN, 1.1), boneAt(armN, 1.5), boneAt(armN, 1.9)].map((p) => [p[0], p[1] - 5]), 3.8, { color: M.glow, a: 0.3, b: 0.3 }),
      taper([boneAt(armN, 1.14), boneAt(armN, 1.5), boneAt(armN, 1.86)].map((p) => [p[0], p[1] - 5]), 1.4, { color: M.glowCore, a: 0.3, b: 0.3 })].join("") }));
  o.push(part(S(xf([[-34, 10], [-26, -12], [0, -21], [26, -14], [36, 6], [30, 25], [0, 16], [-28, 23]], { tx: AJ.shN[0] + 4, ty: AJ.shN[1] - 14 })), C, { v: "m", gloss: true, lw: 2,
    inner: taper(xf([[-30, 18], [0, 12], [32, 20]], { tx: AJ.shN[0] + 4, ty: AJ.shN[1] - 14 }), 2.8, { color: R.c, a: 0.2, b: 0.2 }) }));
  // sword (guard on the thumb side of the fist), then the fist over the grip
  o.push(sword(GX, GY, -145, K, { parts: ["blade", "hilt"], lw: 2.2 }));
  o.push(handGrip({ tx: AJ.wrN[0] + 4, ty: AJ.wrN[1] - 18, rot: -55, s: K }, { armored: true }));
  return o.join("");
}
