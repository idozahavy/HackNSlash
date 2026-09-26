// Three-quarter view (turned 40 degrees to face viewer right). Landmarks come from the 3D rig, so
// the near (hero's right) shoulder is wider and in front, the chest plane is angled, the far arm
// and leg overlap behind. Figure space as the other views.
import { part, taper, tube } from "./ink.mjs";
import { S, poly, xf } from "./geo.mjs";
import { M } from "./mats.mjs";
import { head3q } from "./head3q.mjs";
import { limb, across, boneAt, ARM_FRONT, ARM_SIDE, LEG_FRONT, LEG_SIDE } from "./body.mjs";
import { handBack, handHang } from "./hands.mjs";
import { fold, sheen } from "./front.mjs";
import { proj, sections, blendProfile } from "./rig.mjs";
import { emblemPath } from "./sword.mjs";

const YAW = 40;
const P = (p) => { const q = proj(p, YAW); return [q[0], q[1]]; };

// 3D joints (x: hero's left, z: toward the viewer in the front view)
const J = {
  shR: [-96, 226, -6], elR: [-112, 396, -14], wrR: [-114, 506, 8],
  shL: [94, 214, -6], elL: [112, 388, -14], wrL: [122, 498, 8],
  hipR: [-48, 482, 0], knR: [-38, 730, 10], anR: [-28, 948, -8],
  hipL: [40, 494, 0], knL: [50, 738, 16], anL: [70, 946, 0],
};
// torso cross-sections [cx, y, cz, half-width, half-depth]
const TORSO = [[-2, 174, -6, 26, 24], [-2, 206, -10, 70, 40], [-2, 250, -2, 92, 58], [-2, 320, 2, 84, 56], [-2, 404, 0, 68, 50], [-4, 470, -4, 80, 58]];

function bootQ(an) {
  const T = (pts) => xf(pts, { tx: an[0], ty: 0 });
  const b = [];
  b.push(part(S(T([[-40, 976], [52, 972], [84, 966], [92, 990], [70, 1000], [-42, 1000]])), M.sole, { v: "s", lw: 1.8,
    inner: [0, 1, 2, 3, 4, 5, 6].map((i) => taper(T([[-34 + i * 17, 991], [-31 + i * 17, 999]]), 2, { color: M.sole.ln, op: 0.55 })).join("") }));
  b.push(part(S(T([[-34, 920], [14, 912], [52, 924], [80, 946], [86, 968], [60, 980], [-36, 980]])), M.boot, { v: "m", gloss: true, lw: 2,
    inner: taper(T([[4, 924], [40, 932], [66, 948]]), 1.6, { color: "#d8a0b0", op: 0.35 }) }));
  b.push(part(S(T([[-31, 834], [28, 834], [27, 870], [26, 934], [-32, 938], [-34, 870]])), M.boot, { v: "m", gloss: true, lw: 2,
    sh: [[S(T([[-40, 828], [40, 828], [40, 844], [-40, 848]])), "d"]] }));
  b.push(part(S(T([[-34, 828], [31, 828], [30, 840], [-33, 842]])), M.lining, { v: "flat", lw: 1.4 }));
  for (const y of [866, 906]) {
    b.push(part(S(T([[-33, y], [28, y - 4], [27, y + 11], [-33, y + 14]])), M.strap, { v: "xs", lw: 1.3 }));
    b.push(part(poly(T([[-8, y - 6], [6, y - 7], [6, y + 13], [-8, y + 14]])), M.brass, { v: "xs", gloss: true, lw: 1.1,
      inner: `<path d="${poly(T([[-4.5, y - 2.5], [2.5, y - 3], [2.5, y + 9.5], [-4.5, y + 10]]))}" fill="${M.strap.c}"/>` }));
  }
  return b.join("");
}

export function heroQuarter() {
  const o = [];
  const C = M.coat, R = M.lining;
  const t = Math.sin((YAW * Math.PI) / 180) ** 2;
  const armP = blendProfile(ARM_FRONT, ARM_SIDE, t);
  const legP = blendProfile(LEG_FRONT, LEG_SIDE, t);
  const armR = [P(J.shR), P(J.elR), P(J.wrR)], armL = [P(J.shL), P(J.elL), P(J.wrL)];
  const legR = [P(J.hipR), P(J.knR), P(J.anR)], legL = [P(J.hipL), P(J.knL), P(J.anL)];
  const torso = sections(TORSO, YAW, 0);
  const coatS = sections(TORSO.slice(0, 5), YAW, 7);

  // ---- far arm (hero's left): behind the torso, only the sleeve edge, cuff and hand show
  const sL = limb(armL, armP.filter((r) => r[0] <= 1.72), { add: 7, k: 1.05, flip: true, capB: 0.2 });
  o.push(part(sL.d, { ...C, c: "#2c3d6c" }, { v: "l", lw: 2 }));
  const [d0, d1] = across(armL, 1.66, 20, 22), [e0, e1] = across(armL, 1.9, 24, 26);
  o.push(part(S([d0, d1, e1, e0]), R, { v: "s", lw: 1.8 }));
  o.push(handHang({ tx: armL[2][0] + 2, ty: armL[2][1] + 4, fx: true, rot: -4, s: 0.88 }));

  // ---- coat tails behind (the back turns to viewer left)
  const tail = [[-70, 430], [-104, 560], [-128, 700], [-146, 846], [-122, 862, 1], [-98, 836], [-76, 856, 1], [-44, 760], [-10, 640], [20, 520], [40, 450]];
  o.push(part(S(tail), C, { v: "xl", lw: 2.2,
    sh: [[S([[-60, 520], [30, 520], [0, 880], [-90, 880]]), "s"]],
    inner: [fold([[-70, 540], [-96, 690], [-118, 830]], 1.8, C, 0.7), sheen([[-86, 480], [-110, 620], [-130, 760]], 3, M.coatHi, 0.7)].join("") }));
  o.push(part(S([[-4, 470], [-20, 600], [-50, 740], [-76, 850], [-60, 852], [-30, 740], [0, 620], [20, 500]]), R, { v: "m", lw: 1.6 }));

  // ---- legs: far first
  const lL = limb(legL, legP, { add: 8, k: 1.1, flip: true, ext: [30, 0] });
  o.push(part(lL.d, { ...M.pants, c: "#35344a" }, { v: "l", lw: 2,
    inner: fold([[26, 716], [46, 728], [64, 720]], 2, M.pants) }));
  o.push(bootQ(legL[2]));
  const lR = limb(legR, legP, { add: 8, k: 1.1, ext: [30, 0] });
  o.push(part(lR.d, M.pants, { v: "l", lw: 2,
    inner: [fold([[-50, 708], [-30, 722], [-12, 714]], 2, M.pants), fold([[-40, 774], [-22, 768]], 1.8, M.pants),
      sheen([[-62, 530], [-60, 610], [-52, 690]], 3.4, "#5c5b78", 0.8)].join("") }));
  o.push(bootQ(legR[2]));

  // ---- torso: shirt, belts, coat body with the V opening turned toward viewer right
  const front = (row, phi) => { const p = row.at(phi); return [p[0], p[1]]; };
  const tr = torso.rows;
  o.push(part(torso.d, M.shirt, { v: "l", lw: 1.6 }));
  // belts follow the hip section's front curve
  const hip = sections([[-4, 474, -4, 84, 62]], YAW).rows[0], hip2 = sections([[-4, 494, -4, 86, 64]], YAW).rows[0];
  const arc = (row, a0, a1, n = 6) => Array.from({ length: n + 1 }, (_, i) => front(row, a0 + ((a1 - a0) * i) / n));
  o.push(part(tube(arc(hip, -1.9, 1.35), Array(7).fill(20)), M.strap, { v: "s", lw: 1.6 }));
  o.push(part(tube(arc(hip2, -1.7, 1.2).map((p, i) => [p[0], p[1] + i * 5]), Array(7).fill(14)), M.strap, { v: "s", lw: 1.5 }));
  const bk = front(hip, -0.1);
  o.push(part(poly([[bk[0] - 16, bk[1] - 12], [bk[0] + 14, bk[1] - 12], [bk[0] + 13, bk[1] + 14], [bk[0] - 15, bk[1] + 14]]), M.brass, { v: "s", gloss: true, lw: 1.5,
    inner: `<path d="${emblemPath(bk[0] - 1, bk[1] + 1, 8)}" fill="${M.brass.ln}" opacity="0.75"/>` }));
  // coat panels: near panel from the near side round to the V edge, far panel from the V to the far side
  const cr = coatS.rows;
  const vN = [front(cr[1], -0.34), front(cr[2], -0.14), front(cr[3], -0.06), [front(cr[4], -0.2)[0], cr[4].y + 20]];
  const vF = [front(cr[1], 0.36), front(cr[2], 0.16), front(cr[3], 0.06), [front(cr[4], 0.26)[0] + 6, cr[4].y + 26]];
  const near = [cr[0].L, cr[1].L, cr[2].L, cr[3].L, cr[4].L, [cr[4].L[0] - 4, cr[4].y + 50, 1], [vN[3][0] - 20, vN[3][1] + 6], [vN[3][0], vN[3][1], 1], vN[2], [vN[1][0], vN[1][1], 1], vN[0]];
  const farP = [vF[0], [vF[1][0], vF[1][1], 1], vF[2], [vF[3][0], vF[3][1], 1], [cr[4].R[0] + 2, cr[4].y + 52, 1], cr[4].R, cr[3].R, cr[2].R, cr[1].R, cr[0].R];
  o.push(part(S(farP), C, { v: "xl", lw: 2.2,
    sh: [[S([[cr[2].R[0] - 30, 200], [200, 200], [200, 520], [cr[4].R[0] - 20, 520]]), "s"]],
    inner: fold([[vF[2][0] + 20, 360], [vF[2][0] + 22, 420]], 1.6, C, 0.6) }));
  o.push(part(S(near), C, { v: "xl", lw: 2.2,
    sh: [[S([[vN[1][0] - 40, 300], [vN[1][0] - 6, 300], [vN[2][0] - 4, 340], [vN[1][0] - 40, 330]]), "s", 0.9]],
    inner: [fold([[vN[2][0] - 30, 380], [vN[2][0] - 24, 440]], 1.6, C, 0.6), sheen([[cr[1].L[0] + 10, 220], [cr[1].L[0] + 40, 206], [vN[0][0] - 6, 200]], 3)].join("") }));
  o.push(part(tube([vN[1], vN[2], vN[3]], [7, 7, 7]), R, { v: "flat", lw: 1.1 }));
  // harness strap from the near shoulder across the chest to the far hip
  const s0 = [cr[1].L[0] + 30, 204], s1 = front(cr[2], -0.1), s2 = front(cr[3], 0.5), s3 = front(cr[4], 1.0);
  o.push(part(tube([s0, s1, s2, [s3[0], s3[1] + 60]], [16, 16, 16, 16]), M.strap, { v: "s", lw: 1.6 }));
  o.push(part(S(xf([[0, -16], [14, -8], [14, 9], [0, 17], [-14, 9], [-14, -8]], { tx: s1[0] + 6, ty: s1[1] + 44 })), M.brass, { v: "s", gloss: true, lw: 1.6,
    inner: `<path d="${emblemPath(s1[0] + 6, s1[1] + 44, 9)}" fill="${M.brass.ln}" opacity="0.8"/>` }));

  // ---- near arm (hero's right): rolled sleeve, gauntlet, back of the hand
  const sR = limb(armR, armP.filter((r) => r[0] <= 1.02), { add: 7, k: 1.1, capB: 0.2 });
  o.push(part(sR.d, C, { v: "l", lw: 2.2,
    sh: [[S([[armR[0][0] + 14, 200], [armR[0][0] + 40, 200], [armR[1][0] + 30, 420], [armR[1][0] + 8, 420]]), "s"]],
    inner: sheen([[armR[0][0] - 18, 240], [armR[0][0] - 24, 290], [armR[1][0] - 22, 330]], 3) }));
  const [c0, c1] = across(armR, 0.98, 25, 23);
  o.push(part(S([[c0[0] - 4, c0[1] - 8], [c1[0] + 3, c1[1] - 8], [c1[0] + 3, c1[1] + 12], [c0[0] - 4, c0[1] + 14]]), R, { v: "s", lw: 1.8 }));
  const g = [across(armR, 1.06, 27, 24), across(armR, 1.3, 30, 26), across(armR, 1.7, 25, 22), across(armR, 1.97, 21, 18)];
  const ring = (tt) => { const [p, q] = across(armR, tt, 31, 28); return fold([p, q], 1.6, M.steel); };
  o.push(part(S([g[0][0], g[1][0], g[2][0], g[3][0], g[3][1], g[2][1], g[1][1], g[0][1]]), M.steel, { v: "m", gloss: true, lw: 2,
    inner: [ring(1.42), ring(1.75),
      taper([boneAt(armR, 1.1), boneAt(armR, 1.5), boneAt(armR, 1.9)].map((p) => [p[0] + 2, p[1]]), 3.4, { color: M.glow, a: 0.3, b: 0.3 }),
      taper([boneAt(armR, 1.14), boneAt(armR, 1.5), boneAt(armR, 1.86)].map((p) => [p[0] + 2, p[1]]), 1.2, { color: M.glowCore, a: 0.3, b: 0.3 })].join("") }));
  o.push(part(S(xf([[-16, -10], [10, -12], [16, 4], [4, 14], [-14, 10]], { tx: armR[1][0] - 10, ty: armR[1][1] + 8 })), M.steel, { v: "s", gloss: true, lw: 1.6 }));
  o.push(handBack({ tx: armR[2][0] + 2, ty: armR[2][1] + 2, rot: -6, s: 0.92, sx: 0.85 }, { armored: true }));
  // shoulder caps: near one full, far one peeking over the collar
  const cap = (cx, cy, k = 1) => part(S(xf([[-30, 8], [-22, -10], [0, -18], [22, -12], [32, 6], [26, 22], [0, 14], [-24, 20]], { tx: cx, ty: cy, s: [k, 1] })), C, { v: "m", gloss: true, lw: 2,
    inner: taper(xf([[-26, 16], [0, 10], [28, 18]], { tx: cx, ty: cy, s: [k, 1] }), 2.6, { color: R.c, a: 0.2, b: 0.2 }) });
  o.push(cap(armR[0][0] - 2, 216, 1.05));

  // ---- sword hilt over the near shoulder
  o.push(part(poly([[-66, 150], [-54, 150], [-40, 60], [-52, 58]]), M.wrap, { v: "s", lw: 1.6,
    inner: [0, 1, 2, 3, 4].map((i) => taper([[-62 + i * 2.6, 140 - i * 17], [-50 + i * 2.6, 132 - i * 17]], 2.2, { color: M.wrap.ln, op: 0.9 })).join("") }));
  o.push(part(S(xf([[0, -17], [15, -10], [17, 4], [8, 16], [-8, 16], [-17, 4], [-15, -10]], { tx: -44, ty: 44 })) + " " + S(xf([[0, -7], [7, 0], [0, 7], [-7, 0]], { tx: -44, ty: 44 }).reverse()), M.brass, { v: "s", gloss: true, lw: 1.5, rule: "evenodd" }));
  o.push(part(S([[-96, 146], [-60, 136], [-30, 150], [-60, 158]]), M.steel, { v: "xs", gloss: true, lw: 1.5 }));

  // ---- collar: far wing shows its red inside, near wing its navy outside
  o.push(part(S([[20, 196], [34, 150], [44, 112, 1], [66, 110], [78, 124, 1], [74, 170], [62, 206]]), R, { v: "m", lw: 2, sh: [[S([[20, 100], [50, 100], [46, 210], [20, 210]]), "d"]] }));
  o.push(part(S([[-30, 120], [-26, 150], [-30, 184], [-6, 204], [30, 192], [34, 170], [28, 150], [24, 142]]), M.skin, { v: "m", lw: 1.5,
    sh: [[S([[-40, 110], [-10, 136], [14, 152], [30, 150], [40, 110]]), "s"]] }));
  o.push(head3q("neutral", { bust: false }).replace(/^/, `<g transform="translate(-6 0)">`) + "</g>");
  o.push(part(S([[-8, 208], [-40, 190], [-56, 150], [-58, 116], [-48, 108], [-38, 118], [-34, 150], [-18, 184], [6, 196]]), C, { v: "m", lw: 2,
    inner: taper([[-50, 118], [-44, 150], [-18, 192]], 3, { color: R.c, a: 0.3, b: 0.3 }) }));
  return o.join("");
}
