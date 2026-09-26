// Hands, authored in hand space (wrist at the origin, fingers toward +y, ~100 long for an adult
// male hand at 0.68 of the head height) and baked into place with xf(). Gloved: dark leather, so
// the construction lines are drawn as light sheen lines instead of dark ones.
import { part, taper, tube } from "./ink.mjs";
import { S, xf } from "./geo.mjs";
import { M } from "./mats.mjs";

const sheen = (pts, w = 1.5, op = 0.35) => taper(pts, w, { a: 0.1, b: 0.1, color: "#c9bde0", op });

/**
 * Relaxed hanging hand seen from the thumb side (radial view). In hand space the back of the hand
 * is -x, the palm +x, the thumb in front. place: { tx, ty, rot, s, fx }.
 */
export function handHang(place, { mat = M.glove, armored = false, lw = 1.4 } = {}) {
  const T = (pts) => xf(pts, place);
  const t = (pts, ws, o = {}) => tube(T(pts), ws.map((w) => w * (place.s ?? 1)), o);
  const o = [];
  // little + ring (furthest): only their back edge and tips show
  o.push(part(t([[-9, 50], [-13, 70], [-11, 84], [-6, 93]], [13, 12, 11, 10]), mat, { v: "s", lw }));
  // middle
  o.push(part(t([[-5, 52], [-7, 74], [-3, 90], [3, 99]], [13, 12.5, 11.5, 10.5]), mat, { v: "s", lw }));
  // back of hand + palm block
  o.push(part(S(T([[-12, -2], [-13.5, 24], [-12, 48], [-6, 56], [6, 56], [14.5, 42], [16, 22], [12, -2]])), mat, { v: "s", lw, gloss: true,
    inner: sheen([[-9, 12], [-10, 30], [-8, 46]], 1.6) }));
  // index, curling toward the palm
  o.push(part(t([[-1, 50], [0, 68], [5, 82], [11, 90]], [13, 12, 11, 10]), mat, { v: "s", lw,
    inner: sheen([[-4, 64], [-2, 72]], 1.3, 0.3) + sheen([[3, 80], [7, 85]], 1.2, 0.3) }));
  if (armored) {
    o.push(part(S(T([[-15, 38], [-4, 34], [10, 40], [12, 52], [0, 58], [-14, 54]])), M.steel, { v: "xs", gloss: true, lw: 1.1 }));
  }
  // thumb in front: metacarpal from the wrist, pad toward the palm
  o.push(part(t([[8, 10], [16, 28], [19, 44], [16, 58]], [15, 14, 12.5, 11]), mat, { v: "s", lw, gloss: true,
    inner: sheen([[12, 22], [16, 36]], 1.4, 0.3) }));
  return o.join("");
}

/**
 * Fist around a grip seen from the back of the hand: knuckle row across, fingers wrapped under,
 * the thumb locked over the index. The grip axis runs along hand-space x.
 */
export function handGrip(place, { mat = M.glove, armored = false, lw = 1.4 } = {}) {
  const T = (pts) => xf(pts, place);
  const o = [];
  // wrapped fingers (seen below the knuckles as four stacked pads)
  const pads = [[-17, 60], [-5, 63], [7, 63], [18, 59]];
  pads.forEach(([x, y], i) => o.push(part(S(T([[x - 6.5, y - 12], [x + 6.5, y - 12], [x + 6.8, y + 2], [x + 3, y + 7], [x - 3, y + 7], [x - 6.8, y + 2]])), mat, { v: "xs", lw })));
  // back of the hand, knuckle row, wrist
  o.push(part(S(T([[-15, 0], [15, 0], [22, 22], [26, 44], [22, 54], [10, 57], [-4, 58], [-18, 55], [-25, 46], [-22, 22]])), mat, { v: "s", lw, gloss: true,
    inner: [sheen([[-18, 50], [-6, 53], [6, 53], [18, 49]], 1.5, 0.4), sheen([[-10, 20], [-12, 40]], 1.4, 0.3), sheen([[8, 20], [10, 40]], 1.4, 0.3)].join("") }));
  if (armored) {
    [[-16, 46], [-4, 49], [8, 49], [19, 45]].forEach(([x, y]) =>
      o.push(part(S(T([[x - 5.5, y - 6], [x + 5.5, y - 6], [x + 6, y + 3], [x - 6, y + 3]])), M.steel, { v: "xs", gloss: true, lw: 1 })));
    o.push(part(S(T([[-14, 8], [14, 8], [18, 30], [0, 36], [-18, 30]])), M.steel, { v: "s", gloss: true, lw: 1.1,
      inner: taper(T([[0, 12], [0, 30]]), 2.2, { color: M.glow, a: 0.3, b: 0.3 }) }));
  }
  // thumb crossing over the index toward the wrapped fingers
  o.push(part(tube(T([[24, 18], [30, 36], [22, 52], [10, 58]]), [16, 15, 13, 11].map((w) => w * (place.s ?? 1))), mat, { v: "s", lw, gloss: true }));
  return o.join("");
}

/**
 * Open hand, fingers spread, palm toward the viewer (hand space: thumb on +x). curl 0..1 bends
 * the finger tips toward the palm.
 */
export function handOpen(place, { mat = M.glove, lw = 1.4, curl = 0.25, fat = 1 } = {}) {
  const T = (pts) => xf(pts, place);
  const k = place.s ?? 1;
  const o = [];
  const finger = (base, ang, len, w) => {
    const a = (ang * Math.PI) / 180;
    const d = [Math.sin(a), Math.cos(a)];
    const p1 = [base[0] + d[0] * len * 0.45, base[1] + d[1] * len * 0.45];
    const a2 = a - curl * 0.5, d2 = [Math.sin(a2), Math.cos(a2)];
    const p2 = [p1[0] + d2[0] * len * 0.3, p1[1] + d2[1] * len * 0.3];
    const a3 = a2 - curl * 0.6, d3 = [Math.sin(a3), Math.cos(a3)];
    const p3 = [p2[0] + d3[0] * len * 0.25, p2[1] + d3[1] * len * 0.25];
    return part(tube(T([base, p1, p2, p3]), [w, w * 0.94, w * 0.86, w * 0.78].map((x) => x * k * fat)), mat, { v: "s", lw,
      inner: sheen([p1, [p1[0] + d2[0] * 3, p1[1] + d2[1] * 3]], 1.2, 0.3) });
  };
  o.push(finger([-17, 50], -16, 40, 11));
  o.push(finger([-6, 54], -5, 48, 12));
  o.push(finger([6, 54], 5, 50, 12.5));
  o.push(part(S(T([[-15, -2], [15, -2], [22, 20], [20, 46], [10, 58], [-8, 58], [-21, 50], [-22, 22]])), mat, { v: "s", lw, gloss: true,
    inner: [sheen([[-14, 26], [0, 34], [12, 30]], 1.5, 0.3), sheen([[4, 12], [10, 30]], 1.4, 0.25)].join("") }));
  o.push(finger([15, 50], 16, 45, 12));
  // thumb swings out from the heel of the palm
  o.push(part(tube(T([[14, 10], [28, 22], [38, 34], [44, 44]]), [17, 14, 12, 10.5].map((x) => x * k * fat)), mat, { v: "s", lw, gloss: true }));
  return o.join("");
}

/**
 * Relaxed hand seen from the back (dorsum toward the viewer), fingers together and curling toward
 * hand-space +x (the thumb side). For side views of a hanging arm.
 */
export function handBack(place, { mat = M.glove, lw = 1.4, curl = 0.35, armored = false } = {}) {
  const T = (pts) => xf(pts, place);
  const k = place.s ?? 1;
  const o = [];
  const finger = (base, len, w, c = curl) => {
    const pts = [base];
    let a = 0.04, p = base;
    for (const f of [0.45, 0.3, 0.25]) { a += c * 0.55; p = [p[0] + Math.sin(a) * len * f, p[1] + Math.cos(a) * len * f]; pts.push(p); }
    return part(tube(T(pts), [w, w * 0.95, w * 0.88, w * 0.8].map((x) => x * k)), mat, { v: "s", lw });
  };
  o.push(finger([-15, 48], 34, 10.5, curl * 1.2));
  o.push(finger([-5, 53], 44, 11.5));
  o.push(finger([6, 54], 48, 12));
  o.push(finger([16, 50], 43, 11.5, curl * 0.9));
  o.push(part(S(T([[-14, -2], [14, -2], [20, 18], [22, 44], [12, 55], [-4, 57], [-19, 50], [-19, 22]])), mat, { v: "s", lw, gloss: true,
    inner: [sheen([[-12, 46], [-2, 50], [8, 51], [18, 46]], 1.5, 0.4), sheen([[-6, 12], [-8, 38]], 1.3, 0.3), sheen([[6, 12], [8, 38]], 1.3, 0.3)].join("") }));
  if (armored) {
    [[-14, 44], [-4, 49], [7, 50], [17, 46]].forEach(([x, y]) =>
      o.push(part(S(T([[x - 5, y - 5], [x + 5, y - 5], [x + 5.5, y + 3], [x - 5.5, y + 3]])), M.steel, { v: "xs", gloss: true, lw: 1 })));
    o.push(part(S(T([[-13, 6], [13, 6], [17, 28], [0, 34], [-17, 28]])), M.steel, { v: "s", gloss: true, lw: 1.1,
      inner: taper(T([[0, 10], [0, 28]]), 2.2, { color: M.glow, a: 0.3, b: 0.3 }) }));
  }
  o.push(part(tube(T([[16, 12], [25, 30], [27, 46], [24, 56]]), [15, 13, 11.5, 10.5].map((x) => x * k)), mat, { v: "s", lw, gloss: true }));
  return o.join("");
}
