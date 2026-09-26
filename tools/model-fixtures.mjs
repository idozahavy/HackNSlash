#!/usr/bin/env node
/**
 * Test fixture models for the drop-in model pipeline: one crude but complete .glb per contract model
 * (design/models/contract.json), built from rounded boxes, segments and rings in the listed materials, that
 * passes the checker exactly like a delivered file must.
 *
 *   npm run model-fixtures          writes design/models/fixtures/<id>.glb and checks every file (exit 1 on a failure)
 *
 * Every model is built in glTF FILE space (right-handed, the character's RIGHT at -X). Each joint's parts sit
 * on the joint node itself (its first part) or on translation-only child nodes `<joint>_<n>` (the rest), so
 * the loader's re-basing path is exercised both ways; the hero's coat tails are two-primitive meshes. Each
 * model carries a deliberate left/right marker so a mirrored import shows in a capture: the hero's emblem is
 * on his LEFT chest, the bracer and its glowing seams on his RIGHT forearm, the red-tipped lock on his RIGHT;
 * the imp has a dark scar on its right cheek, the wisp a horn stud on the mask's right, the brute a spike on
 * its right shoulder only, the gunner's gun is its right forearm, the scythe blade leaves toward the hero's
 * right, the pistol has a sight nub on its right side.
 *
 * Used by tests/models-load.test.ts and by the game with ?models=fixtures (vite.config.ts serves this folder
 * at /__model-fixtures/ in dev), e.g. the md-* capture screens (tools/screens/models.json).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { checkModel, loadContract, root } from "./lib/modelContract.mjs";
import { hexToLinear, writeGlb } from "./lib/glbWrite.mjs";

const OUT = path.join(root, "design", "models", "fixtures");
const contract = loadContract();
const DEG = Math.PI / 180;

// ------------------------------------------------------------------ shapes (vertices relative to their centre)

/**
 * A box with chamfer-rounded edges and smooth normals: each face is a grid whose outer lines sit on the
 * edges; every vertex is clamped into the inner box (half-size minus r) and pushed out by r along the
 * offset, so the edges round off and shared edge vertices get the same normal (the ink outline stays whole).
 * seg 1 = a plain box (face normals), 2 = light rounding, 3 = the rounded look.
 */
function roundedBox(size, r, seg) {
  const h = size.map((v) => v / 2);
  const rr = seg === 1 ? 0 : Math.min(r, ...h.map((v) => v * 0.8));
  const inner = h.map((v) => v - rr);
  const P = [], N = [], I = [];
  const lines = (k) => (seg === 3 ? [-h[k], -inner[k], inner[k], h[k]] : seg === 2 ? [-h[k], 0, h[k]] : [-h[k], h[k]]);
  for (const [ax, s] of [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1], [2, -1]]) {
    const u = (ax + 1) % 3, v = (ax + 2) % 3, base = P.length / 3;
    const lu = lines(u), lv = lines(v), n = lu.length;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const p = [0, 0, 0];
        p[ax] = s * h[ax]; p[u] = lu[i]; p[v] = lv[j];
        if (seg === 1) {
          const nn = [0, 0, 0];
          nn[ax] = s;
          P.push(...p); N.push(...nn);
          continue;
        }
        const c = p.map((x, k) => Math.max(-inner[k], Math.min(inner[k], x)));
        const d = p.map((x, k) => x - c[k]);
        const l = Math.hypot(...d) || 1;
        const nn = d.map((x) => x / l);
        P.push(...c.map((x, k) => x + nn[k] * rr));
        N.push(...nn);
      }
    }
    for (let j = 0; j < n - 1; j++) {
      for (let i = 0; i < n - 1; i++) {
        const a = base + j * n + i, b = a + 1, c = a + n, d = c + 1;
        // counter-clockwise seen from outside (glTF front faces)
        if (s > 0) I.push(a, b, d, a, d, c);
        else I.push(a, d, b, a, c, d);
      }
    }
  }
  return { P, N, I };
}

/** A ring lying flat in the XZ plane (major radius R, tube radius r). */
function torus(R, r, seg = 28, sides = 6) {
  const P = [], N = [], I = [];
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
    for (let j = 0; j <= sides; j++) {
      const b = (j / sides) * Math.PI * 2, cb = Math.cos(b), sb = Math.sin(b);
      N.push(ca * cb, sb, sa * cb);
      P.push(ca * (R + r * cb), r * sb, sa * (R + r * cb));
    }
  }
  const w = sides + 1;
  for (let i = 0; i < seg; i++) {
    for (let j = 0; j < sides; j++) {
      const a = i * w + j, b = a + w, c = a + 1, d = b + 1;
      I.push(a, c, b, b, c, d);
    }
  }
  return { P, N, I };
}

function rotateXYZ(g, [rx, ry, rz]) {
  const m = matXYZ(rx * DEG, ry * DEG, rz * DEG);
  return { P: mul(m, g.P), N: mul(m, g.N), I: g.I };
}
function matXYZ(x, y, z) {
  const cx = Math.cos(x), sx = Math.sin(x), cy = Math.cos(y), sy = Math.sin(y), cz = Math.cos(z), sz = Math.sin(z);
  // R = Rz * Ry * Rx
  return [
    [cz * cy, cz * sy * sx - sz * cx, cz * sy * cx + sz * sx],
    [sz * cy, sz * sy * sx + cz * cx, sz * sy * cx - cz * sx],
    [-sy, cy * sx, cy * cx],
  ];
}
function mul(m, arr) {
  const out = [];
  for (let i = 0; i < arr.length; i += 3) {
    const x = arr[i], y = arr[i + 1], z = arr[i + 2];
    out.push(m[0][0] * x + m[0][1] * y + m[0][2] * z, m[1][0] * x + m[1][1] * y + m[1][2] * z, m[2][0] * x + m[2][1] * y + m[2][2] * z);
  }
  return out;
}
/** Rotation taking +Y to the unit vector d (Rodrigues). */
function alignY(d) {
  const [x, y, z] = d;
  const c = y; // cos of the angle between +Y and d
  const ax = [z, 0, -x]; // +Y x d
  const s = Math.hypot(...ax);
  if (s < 1e-9) return c > 0 ? [[1, 0, 0], [0, 1, 0], [0, 0, 1]] : [[1, 0, 0], [0, -1, 0], [0, 0, -1]];
  const [kx, ky, kz] = ax.map((v) => v / s), t = 1 - c;
  return [
    [t * kx * kx + c, t * kx * ky - s * kz, t * kx * kz + s * ky],
    [t * kx * ky + s * kz, t * ky * ky + c, t * ky * kz - s * kx],
    [t * kx * kz - s * ky, t * ky * kz + s * kx, t * kz * kz + c],
  ];
}

/** A rounded box centred at c (joint-local), size s, optional Euler rotation (degrees, X then Y then Z). */
const box = (c, s, o = {}) => {
  const r = o.r ?? Math.min(...s) * 0.3;
  const seg = o.seg ?? (r > 0 ? (Math.min(...s) >= 0.12 ? 3 : 2) : 1);
  let g = roundedBox(s, r, seg);
  if (o.rot) g = rotateXYZ(g, o.rot);
  return { center: c, ...g };
};
/** A limb from a to b (joint-local), radius r: a rounded box along the segment, its ends overhanging by r/2. */
const seg = (a, b, r, o = {}) => {
  const d = b.map((v, k) => v - a[k]);
  const len = Math.hypot(...d);
  const g = roundedBox([2 * r, len + r, 2 * r * (o.flat ?? 1)], r * 0.8, o.seg ?? (r >= 0.05 ? 3 : 2));
  const m = alignY(d.map((v) => v / len));
  return { center: a.map((v, k) => (v + b[k]) / 2), P: mul(m, g.P), N: mul(m, g.N), I: g.I };
};
const ring = (c, R, r) => ({ center: c, ...torus(R, r) });

// ------------------------------------------------------------------ the fixtures (file space: right = -X)

const SIDES = [["R", -1], ["L", 1]];

const FIXTURES = {
  hero(add) {
    add("hips", "heroSuit", box([0, -0.03, 0], [0.34, 0.16, 0.25], { r: 0.06 }));
    add("hips", "heroStrap", box([0, 0.03, 0], [0.38, 0.07, 0.28], { r: 0.025 }));
    add("hips", "heroTrim", box([0, 0.03, 0.145], [0.08, 0.06, 0.03], { r: 0.01 }));
    add("torso", "heroCoat", box([0, 0.33, 0], [0.42, 0.62, 0.3], { r: 0.09 }));
    add("torso", "heroSuit", box([0, 0.06, 0], [0.34, 0.14, 0.24], { r: 0.05 }));
    add("torso", "heroCoatLining", box([0, 0.64, -0.02], [0.3, 0.12, 0.24], { r: 0.04 }));
    add("torso", "heroStrap", box([0, 0.36, 0.15], [0.05, 0.62, 0.025], { r: 0.01, rot: [0, 0, 35] }));
    // the emblem over the heart: the hero's LEFT (+X in the file)
    add("torso", "heroTrim", box([0.1, 0.47, 0.165], [0.08, 0.08, 0.025], { r: 0.01 }));
    add("head", "heroSkin", box([0, 0.1, 0.01], [0.26, 0.3, 0.27], { r: 0.06 }));
    add("head", "heroSkin", box([0, -0.05, 0], [0.1, 0.12, 0.1], { r: 0.03 }));
    add("head", "heroHair", box([0, 0.22, -0.03], [0.3, 0.16, 0.3], { r: 0.07 }));
    add("head", "heroHair", box([0, 0.12, -0.14], [0.26, 0.2, 0.08], { r: 0.03 }));
    // the long lock with the ember tip hangs on his RIGHT (-X)
    add("head", "heroHair", seg([-0.12, 0.2, 0.06], [-0.15, 0.02, 0.1], 0.025));
    add("head", "heroHairTip", box([-0.152, -0.02, 0.102], [0.05, 0.06, 0.05], { r: 0.015 }));
    for (const [, sx] of SIDES) {
      add("head", "heroEyeWhite", box([sx * 0.06, 0.1, 0.146], [0.065, 0.045, 0.012], { r: 0.004 }));
      add("head", "heroIris", box([sx * 0.06, 0.098, 0.153], [0.03, 0.038, 0.008], { r: 0.003 }));
      add("head", "heroInk", box([sx * 0.06, 0.126, 0.154], [0.075, 0.01, 0.008], { r: 0 }));
      add("head", "heroHair", box([sx * 0.06, 0.158, 0.146], [0.07, 0.016, 0.012], { r: 0 }));
    }
    add("head", "heroInk", box([-0.015, 0.02, 0.15], [0.05, 0.008, 0.008], { r: 0 }));
    for (const [side, sx] of SIDES) {
      add("sh" + side, "heroMetal", box([sx * 0.02, 0.01, 0], [0.17, 0.13, 0.17], { r: 0.05 }));
      add("sh" + side, "heroCoat", box([0, -0.17, 0], [0.13, 0.34, 0.13], { r: 0.05 }));
      add("el" + side, "heroCoat", box([0, -0.14, 0], [0.12, 0.3, 0.12], { r: 0.045 }));
      add("wr" + side, "heroSuit", box([0, 0, 0.005], [0.1, 0.12, 0.12], { r: 0.035 }));
      add("hip" + side, "heroSuit", box([0, -0.23, 0], [0.16, 0.48, 0.16], { r: 0.06 }));
      add("kn" + side, "heroSuit", box([0, -0.2, 0], [0.13, 0.4, 0.13], { r: 0.05 }));
      add("kn" + side, "heroBoots", box([0, -0.44, 0.035], [0.14, 0.16, 0.24], { r: 0.05 }));
      add("kn" + side, "heroSoles", box([0, -0.515, 0.045], [0.15, 0.03, 0.27], { r: 0.012, seg: 2 }));
      // coat tail: a panel 35 degrees off straight back toward its side, cobalt outside, ember lining inside
      // (one mesh, two primitives)
      const a = 35 * DEG, yaw = sx * (180 - 35);
      const out = (d) => [sx * Math.sin(a) * d, -0.35, -Math.cos(a) * d];
      add("tail" + side, "heroCoat", box(out(0.175), [0.3, 0.7, 0.016], { r: 0.006, seg: 2, rot: [0, yaw, 0] }), "tail");
      add("tail" + side, "heroCoatLining", box(out(0.162), [0.28, 0.66, 0.012], { r: 0.005, seg: 2, rot: [0, yaw, 0] }), "tail");
    }
    // the RIGHT forearm only: the bracer and its glowing seams
    add("elR", "heroMetal", box([0, -0.2, 0], [0.14, 0.16, 0.14], { r: 0.04 }));
    add("elR", "heroGlow", box([0, -0.2, 0.073], [0.022, 0.13, 0.012], { r: 0 }));
    add("elR", "heroGlow", box([-0.073, -0.2, 0], [0.012, 0.13, 0.022], { r: 0 }));
  },

  imp(add) {
    add("impPelvis", "dark", box([0, 0, -0.01], [0.26, 0.12, 0.2], { r: 0.05, seg: 2 }));
    add("impBody", "body", box([0, 0.2, 0], [0.36, 0.42, 0.3], { r: 0.12 }));
    add("impBody", "dark", box([0, 0.12, 0.1], [0.24, 0.24, 0.14], { r: 0.06, seg: 2 }));
    add("impBody", "body", box([0, 0.5, 0.08], [0.38, 0.3, 0.3], { r: 0.1 }));
    add("impBody", "dark", box([0, 0.42, 0.235], [0.2, 0.035, 0.03], { r: 0 }));
    // the scar on its RIGHT cheek (-X): the mirror marker
    add("impBody", "dark", box([-0.15, 0.54, 0.2], [0.06, 0.08, 0.05], { r: 0 }));
    for (const [, sx] of SIDES) {
      add("impBody", "body", seg([sx * 0.16, 0.55, 0.06], [sx * 0.34, 0.66, -0.12], 0.035, { seg: 2 }));
      add("impBody", "horn", seg([sx * 0.07, 0.62, 0.08], [sx * 0.13, 0.72, -0.02], 0.03, { seg: 2 }));
    }
    add("impBody", "horn", seg([0, 0.3, -0.15], [0, 0.36, -0.26], 0.03, { seg: 2 }));
    add("impBody", "horn", seg([0, 0.16, -0.16], [0, 0.2, -0.26], 0.03, { seg: 2 }));
    for (const [side, sx] of SIDES) {
      add("impEyes", "glow", box([sx * 0.08, 0, 0], [0.09, 0.04, 0.03], { r: 0, rot: [0, 0, -sx * 20] }));
      const arm = "impArm" + side, el = [sx * 0.03, -0.25, -0.02], wr = [sx * 0.02, -0.5, 0.1];
      add(arm, "body", seg([0, 0, 0], el, 0.05, { seg: 2 }));
      add(arm, "body", seg(el, wr, 0.045, { seg: 2 }));
      add(arm, "dark", box(wr, [0.1, 0.09, 0.1], { r: 0.035, seg: 2 }));
      for (const dx of [-0.04, 0, 0.04]) add(arm, "horn", seg([wr[0] + dx, wr[1] - 0.03, wr[2] + 0.02], [wr[0] + dx * 1.5, wr[1] - 0.17, wr[2] + 0.1], 0.016, { seg: 2 }));
      const leg = "impLeg" + side, kn = [sx * 0.03, -0.21, 0.1], an = [sx * 0.02, -0.39, -0.04];
      add(leg, "body", seg([0, 0, 0], kn, 0.06, { seg: 2 }));
      add(leg, "dark", seg(kn, an, 0.045, { seg: 2 }));
      add(leg, "dark", box([an[0], -0.385, 0.05], [0.12, 0.06, 0.2], { r: 0.025, seg: 2 }));
      add(leg, "horn", seg([an[0], -0.395, 0.13], [an[0], -0.4, 0.2], 0.012, { seg: 2 }));
    }
    add("impTail", "body", seg([0, 0, 0], [0, -0.1, -0.2], 0.035, { seg: 2 }));
    add("impTail", "body", seg([0, -0.1, -0.2], [0, -0.06, -0.4], 0.028, { seg: 2 }));
    add("impTail", "horn", box([0, -0.02, -0.47], [0.12, 0.1, 0.03], { r: 0, rot: [60, 0, 0] }));
  },

  wisp(add) {
    add("wispCore", "body", box([0, 0, 0], [0.72, 0.72, 0.72], { r: 0.3 }));
    add("wispCore", "dark", box([0, 0.3, -0.08], [0.5, 0.3, 0.45], { r: 0.12 }));
    add("wispCore", "mask", box([0, 0.03, 0.3], [0.44, 0.4, 0.16], { r: 0.07 }));
    // a stud on the mask's RIGHT (-X): the mirror marker
    add("wispCore", "horn", box([-0.13, -0.08, 0.38], [0.05, 0.05, 0.03], { r: 0 }));
    for (const [side, sx] of SIDES) {
      add("wispEyes", "glow", box([sx * 0.1, 0, 0], [0.1, 0.03, 0.03], { r: 0, rot: [0, 0, -sx * 17] }));
      const hand = "wispHand" + side;
      add(hand, "mask", box([0, 0, 0], [0.17, 0.08, 0.15], { r: 0.035, seg: 2 }));
      for (const dx of [-0.05, 0, 0.05]) add(hand, "dark", seg([dx, 0, 0.06], [dx * 1.2, 0.01, 0.17], 0.018, { seg: 2 }));
    }
    add("wispHalo", "halo", ring([0, 0, 0], 0.47, 0.0175));
    add("wispTail0", "body", box([0, 0, 0], [0.34, 0.34, 0.34], { r: 0.14 }));
    add("wispTail1", "body", box([0, 0, 0], [0.25, 0.25, 0.25], { r: 0.1 }));
    add("wispTail2", "horn", box([0, 0, 0], [0.17, 0.17, 0.17], { r: 0.07 }));
  },

  brute(add) {
    add("bruteHips", "dark", box([0, 0, 0], [0.9, 0.3, 0.6], { r: 0.1 }));
    add("bruteTorso", "body", box([0, 0.75, 0], [1.6, 0.9, 0.9], { r: 0.3 }));
    add("bruteTorso", "body", box([0, 0.3, 0], [0.9, 0.5, 0.7], { r: 0.2 }));
    add("bruteTorso", "body", box([0, 1.05, -0.2], [0.9, 0.4, 0.6], { r: 0.15 }));
    add("bruteTorso", "dark", box([0, 0.85, 0.36], [1.0, 0.4, 0.22], { r: 0.1 }));
    for (const [, sx] of SIDES) add("bruteTorso", "dark", box([sx * 0.8, 0.95, -0.03], [0.55, 0.42, 0.6], { r: 0.18 }));
    // one spike, on its RIGHT shoulder (-X): the mirror marker
    add("bruteTorso", "horn", seg([-0.85, 1.12, -0.03], [-1.0, 1.36, -0.06], 0.07, { seg: 2 }));
    add("bruteHead", "body", box([0, 0.05, 0], [0.46, 0.44, 0.46], { r: 0.15 }));
    add("bruteHead", "dark", box([0, -0.12, 0.1], [0.36, 0.14, 0.3], { r: 0.05, seg: 2 }));
    for (const [, sx] of SIDES) {
      add("bruteHead", "glow", box([sx * 0.1, 0.07, 0.235], [0.1, 0.04, 0.03], { r: 0, rot: [0, 0, sx * 15] }));
      add("bruteHead", "horn", seg([sx * 0.12, -0.12, 0.22], [sx * 0.14, 0.02, 0.28], 0.028, { seg: 2 }));
    }
    for (const [side] of SIDES) add("bruteSh" + side, "body", box([0, -0.3, 0], [0.44, 0.7, 0.44], { r: 0.18 }));
    add("bruteElR", "body", box([0, -0.3, 0], [0.44, 0.6, 0.44], { r: 0.18 }));
    add("bruteElR", "horn", box([0, -0.66, 0.02], [0.52, 0.56, 0.52], { r: 0.18 }));
    add("bruteElL", "body", box([0, -0.3, 0], [0.42, 0.6, 0.42], { r: 0.16 }));
    add("bruteElL", "dark", box([0, -0.36, 0], [0.52, 0.4, 0.52], { r: 0.12 }));
    add("bruteElL", "body", box([0, -0.66, 0], [0.32, 0.32, 0.32], { r: 0.12 }));
    add("bruteShield", "dark", box([0, 0, 0], [1.1, 1.8, 0.2], { r: 0.08 }));
    add("bruteShield", "horn", box([-0.52, 0, 0.02], [0.08, 1.7, 0.24], { r: 0.03, seg: 2 }));
    add("bruteShield", "horn", box([0.52, 0, 0.02], [0.08, 1.7, 0.24], { r: 0.03, seg: 2 }));
    add("bruteShield", "horn", box([0, 0.86, 0.02], [1.0, 0.08, 0.24], { r: 0.03, seg: 2 }));
    add("bruteShield", "dark", box([0, 0.1, -0.14], [0.9, 0.12, 0.08], { r: 0.03, seg: 2 }));
    // emblem: a downward fang chevron
    for (const [, sx] of SIDES) add("bruteShield", "glow", box([sx * 0.13, 0.1, 0.115], [0.07, 0.5, 0.03], { r: 0, rot: [0, 0, -sx * 28] }));
    for (const [side, sx] of SIDES) {
      const leg = "bruteLeg" + side, kn = [sx * 0.04, -0.46, 0.08], an = [sx * 0.02, -0.86, 0];
      add(leg, "body", seg([0, 0, 0], kn, 0.25));
      add(leg, "body", seg(kn, an, 0.2));
      add(leg, "dark", box([kn[0], -0.46, 0.25], [0.3, 0.3, 0.12], { r: 0.05, seg: 2 }));
      add(leg, "dark", box([an[0], -0.947, 0.1], [0.38, 0.2, 0.58], { r: 0.06 }));
    }
  },

  gunner(add) {
    add("gunHips", "body", box([0, -0.28, -0.03], [0.46, 0.6, 0.34], { r: 0.08 }));
    add("gunTorso", "body", box([0, 0.32, 0], [0.36, 0.62, 0.26], { r: 0.1 }));
    add("gunTorso", "dark", box([0, 0.3, 0.1], [0.28, 0.36, 0.1], { r: 0.04, seg: 2 }));
    add("gunTorso", "horn", box([0, 0.64, 0], [0.3, 0.1, 0.26], { r: 0.04, seg: 2 }));
    add("gunHead", "dark", box([0, 0.02, 0], [0.3, 0.3, 0.3], { r: 0.11 }));
    add("gunHead", "glow", box([0, 0.02, 0.152], [0.2, 0.045, 0.03], { r: 0 }));
    for (const [side] of SIDES) add("gunSh" + side, "body", box([0, -0.15, 0], [0.11, 0.32, 0.11], { r: 0.04, seg: 2 }));
    // the RIGHT forearm is the gun
    add("gunElR", "body", box([0, -0.14, 0], [0.1, 0.3, 0.1], { r: 0.035, seg: 2 }));
    add("gunElR", "dark", box([0, -0.5, 0.07], [0.13, 0.5, 0.19], { r: 0.05 }));
    add("gunElR", "dark", box([0, -0.86, 0.08], [0.1, 0.3, 0.1], { r: 0.035, seg: 2 }));
    add("gunElR", "horn", box([0, -0.36, 0.06], [0.18, 0.16, 0.15], { r: 0.04, seg: 2 }));
    add("gunElR", "glow", box([0, -0.5, 0.175], [0.035, 0.46, 0.035], { r: 0 }));
    add("gunElL", "body", box([0, -0.14, 0], [0.1, 0.3, 0.1], { r: 0.035, seg: 2 }));
    add("gunElL", "dark", box([0, -0.3, 0], [0.1, 0.1, 0.1], { r: 0.03, seg: 2 }));
    for (const [side] of SIDES) {
      add("gunHip" + side, "dark", box([0, -0.22, 0], [0.14, 0.46, 0.14], { r: 0.05, seg: 2 }));
      add("gunKnee" + side, "dark", box([0, -0.2, 0], [0.12, 0.42, 0.12], { r: 0.045, seg: 2 }));
      add("gunKnee" + side, "body", box([0, -0.41, 0.05], [0.13, 0.1, 0.25], { r: 0.035, seg: 2 }));
    }
  },

  dummy(add) {
    add("dummy", "wood", box([0, 0.95, 0], [0.14, 1.9, 0.14], { r: 0.05 }));
    add("dummy", "wood", box([0, 0.073, 0], [0.7, 0.14, 0.7], { r: 0.05 }));
    add("dummy", "straw", box([0, 1.15, 0], [0.6, 0.9, 0.45], { r: 0.18 }));
    add("dummy", "wood", box([0, 1.38, 0], [1.2, 0.12, 0.12], { r: 0.04 }));
    add("dummy", "straw", box([0, 1.78, 0], [0.34, 0.34, 0.34], { r: 0.13 }));
    add("dummy", "sash", box([0, 0.95, 0], [0.64, 0.1, 0.49], { r: 0.04 }));
    add("dummy", "sash", box([-0.25, 0.95, 0.2], [0.09, 0.09, 0.09], { r: 0 }));
    add("dummy", "target", box([0, 1.2, 0.235], [0.26, 0.26, 0.03], { r: 0.01, seg: 2 }));
  },

  blade(add) {
    add("sword", "leather", box([0, -0.01, 0], [0.05, 0.24, 0.05], { r: 0.015, seg: 2 }));
    add("sword", "trim", box([0, 0.135, 0], [0.06, 0.05, 0.06], { r: 0.015, seg: 2 }));
    add("sword", "darkMetal", box([0, -0.14, 0], [0.38, 0.06, 0.09], { r: 0.02, seg: 2 }));
    add("sword", "metal", box([0, -0.72, 0], [0.15, 1.12, 0.045], { r: 0.015, seg: 2 }));
    add("sword", "metal", box([0, -1.33, 0], [0.1, 0.14, 0.04], { r: 0.015, seg: 2 }));
    add("sword", "darkMetal", box([0, -0.6, 0], [0.035, 0.8, 0.05], { r: 0 }));
    for (const [, sx] of SIDES) add("sword", "glow", box([sx * 0.078, -0.72, 0], [0.02, 1.08, 0.05], { r: 0 }));
    add("scabbard", "leather", box([0, -0.81, 0], [0.21, 1.3, 0.085], { r: 0.03, seg: 2 }));
    add("scabbard", "trim", box([0, -0.2, 0], [0.24, 0.07, 0.1], { r: 0.02, seg: 2 }));
    add("scabbard", "trim", box([0, -1.4, 0], [0.16, 0.08, 0.09], { r: 0.02, seg: 2 }));
  },

  gauntlets(add) {
    for (const [side, sx] of SIDES) {
      const g = "gauntlet" + side;
      add(g, "darkMetal", box([0, -0.03, 0.01], [0.19, 0.2, 0.22], { r: 0.05 }));
      add(g, "darkMetal", box([0, -0.11, 0.07], [0.2, 0.07, 0.12], { r: 0.025, seg: 2 }));
      add(g, "glow", box([0, -0.15, 0.08], [0.2, 0.04, 0.05], { r: 0 }));
      add(g, "leather", box([0, 0.13, 0], [0.22, 0.2, 0.22], { r: 0.05 }));
      // a brass plate on the OUTER side (right gauntlet: -X)
      add(g, "trim", box([sx * 0.105, -0.03, 0.01], [0.03, 0.12, 0.12], { r: 0 }));
    }
  },

  whip(add) {
    add("whipHandle", "leather", box([0, -0.08, 0], [0.07, 0.36, 0.07], { r: 0.02, seg: 2 }));
    add("whipHandle", "trim", box([0, 0.11, 0], [0.09, 0.06, 0.09], { r: 0.02, seg: 2 }));
    add("whipHandle", "darkMetal", box([0, -0.28, 0], [0.09, 0.04, 0.09], { r: 0.01, seg: 2 }));
    add("whipHandle", "glow", box([0, -0.3, 0], [0.1, 0.012, 0.1], { r: 0 }));
  },

  scythe(add) {
    add("scythe", "wood", box([0, -0.63, 0], [0.062, 2.18, 0.062], { r: 0.02, seg: 2 }));
    add("scythe", "trim", box([0, 0.47, 0], [0.08, 0.06, 0.08], { r: 0.02, seg: 2 }));
    for (const y of [0.02, 0.4]) add("scythe", "trim", box([0, y, 0], [0.078, 0.13, 0.078], { r: 0.02, seg: 2 }));
    add("scythe", "darkMetal", box([0, -1.72, 0], [0.13, 0.2, 0.09], { r: 0.03, seg: 2 }));
    // the crescent leaves the head toward the hero's RIGHT (-X), curling back up toward the hands
    const pts = [[-0.03, -1.8], [-0.3, -1.84], [-0.58, -1.76], [-0.84, -1.58], [-1.03, -1.33]];
    for (let i = 0; i < pts.length - 1; i++) {
      const [a, b] = [pts[i], pts[i + 1]];
      add("scythe", "metal", seg([a[0], a[1], 0], [b[0], b[1], 0], 0.07, { flat: 0.36, seg: 2 }));
      add("scythe", "glow", seg([a[0], a[1] + 0.07, 0], [b[0], b[1] + 0.07, 0], 0.015, { flat: 1.2, seg: 2 }));
    }
  },

  pistol(add) {
    add("pistol", "leather", box([0, 0.0, -0.02], [0.05, 0.08, 0.14], { r: 0.015, seg: 2 }));
    add("pistol", "darkMetal", box([0, -0.16, 0.05], [0.07, 0.34, 0.1], { r: 0.02, seg: 2 }));
    add("pistol", "metal", box([0, -0.345, 0.05], [0.04, 0.03, 0.04], { r: 0 }));
    for (const [, sx] of SIDES) add("pistol", "glow", box([sx * 0.04, -0.16, 0.08], [0.012, 0.28, 0.02], { r: 0 }));
    // a sight nub on its RIGHT side (-X)
    add("pistol", "metal", box([-0.045, -0.05, 0.09], [0.02, 0.04, 0.03], { r: 0 }));
  },

  shotgun(add) {
    add("shotgun", "wood", box([0, 0.02, 0.04], [0.05, 0.07, 0.13], { r: 0.015, seg: 2 }));
    add("shotgun", "darkMetal", box([0, -0.04, 0.14], [0.085, 0.24, 0.1], { r: 0.02, seg: 2 }));
    add("shotgun", "darkMetal", box([0, -0.45, 0.165], [0.05, 0.58, 0.05], { r: 0.015, seg: 2 }));
    add("shotgun", "wood", box([0, -0.36, 0.105], [0.075, 0.17, 0.075], { r: 0.02, seg: 2 }));
    add("shotgun", "wood", box([0, 0.23, 0.1], [0.065, 0.3, 0.09], { r: 0.02, seg: 2, rot: [-7, 0, 0] }));
    add("shotgun", "glow", box([0, -0.04, 0.195], [0.02, 0.18, 0.012], { r: 0 }));
    add("shotgun", "trim", box([-0.046, -0.04, 0.14], [0.012, 0.1, 0.05], { r: 0 }));
  },

  rocket(add) {
    add("rocket", "darkMetal", box([0, -0.12, 0.21], [0.2, 1.2, 0.2], { r: 0.06 }));
    add("rocket", "metal", box([0, 0.45, 0.21], [0.26, 0.1, 0.26], { r: 0.03, seg: 2 }));
    add("rocket", "accent", box([0, -0.78, 0.21], [0.15, 0.14, 0.15], { r: 0.05, seg: 2 }));
    add("rocket", "darkMetal", box([0, 0.02, 0.06], [0.05, 0.07, 0.13], { r: 0.015, seg: 2 }));
    add("rocket", "darkMetal", box([0, -0.3, 0.07], [0.05, 0.06, 0.13], { r: 0.015, seg: 2 }));
    add("rocket", "metal", box([0.11, -0.12, 0.26], [0.04, 0.12, 0.06], { r: 0 }));
    for (const y of [-0.42, 0.14]) {
      add("rocket", "trim", box([0, y, 0.21], [0.215, 0.03, 0.215], { r: 0.01, seg: 2 }));
      add("rocket", "glow", box([0, y, 0.32], [0.1, 0.02, 0.012], { r: 0 }));
    }
  },

  spread(add) {
    add("spread", "leather", box([0, 0.02, 0.04], [0.05, 0.07, 0.13], { r: 0.015, seg: 2 }));
    add("spread", "darkMetal", box([0, -0.08, 0.13], [0.15, 0.26, 0.12], { r: 0.03, seg: 2 }));
    for (const [bx, rz] of [[-0.06, -17], [0, 0], [0.06, 17]]) add("spread", "metal", box([bx, -0.31, 0.14], [0.045, 0.24, 0.045], { r: 0.012, seg: 2, rot: [0, 0, rz] }));
    add("spread", "glow", box([0, -0.08, 0.195], [0.08, 0.12, 0.02], { r: 0 }));
  },
};

// ------------------------------------------------------------------ writing

const FIN = contract.finishes;

function buildModel(model) {
  const parts = [];
  FIXTURES[model.id]((node, material, shape, mesh) => parts.push({ node, material, shape, mesh }));
  const cnodes = model.nodes;
  const index = new Map(cnodes.map((n, i) => [n.name, i]));
  const isNothing = (n) => /^Nothing\b/.test(n.holds);
  const nodes = cnodes.map((n) => ({ name: n.name, translation: [...n.t], children: [] }));
  for (const n of cnodes) if (n.parent) nodes[index.get(n.parent)].children.push(index.get(n.name));
  const matIndex = new Map(model.materials.map((m, i) => [m.name, i]));
  const materials = model.materials.map((m) => {
    const f = FIN[m.finish];
    const c = hexToLinear(m.color);
    const o = { name: m.name, pbrMetallicRoughness: { baseColorFactor: [...c, 1], metallicFactor: f.metallic, roughnessFactor: f.roughness } };
    if (f.emissive) o.emissiveFactor = c;
    return o;
  });
  const meshes = [];
  const used = new Set();
  const onJoint = new Set();
  // parts grouped into glTF meshes: one per part, except parts sharing a `mesh` key on the same joint
  const groups = [];
  for (const p of parts) {
    if (!index.has(p.node)) throw new Error(`${model.id}: no contract node ${p.node}`);
    if (isNothing(cnodes[index.get(p.node)])) throw new Error(`${model.id}: ${p.node} holds nothing`);
    if (!matIndex.has(p.material)) throw new Error(`${model.id}: no material ${p.material}`);
    used.add(p.material);
    const g = p.mesh ? groups.find((x) => x.node === p.node && x.key === p.mesh) : undefined;
    if (g) g.parts.push(p);
    else groups.push({ node: p.node, key: p.mesh, parts: [p] });
  }
  for (const g of groups) {
    const j = index.get(g.node);
    // the group's origin: its first part's centre (on a child node), or the joint itself (first group per joint)
    const onSelf = !onJoint.has(g.node);
    onJoint.add(g.node);
    const origin = onSelf ? [0, 0, 0] : g.parts[0].shape.center;
    const mesh = {
      primitives: g.parts.map((p) => ({
        positions: p.shape.P.map((v, i) => v + p.shape.center[i % 3] - origin[i % 3]),
        normals: p.shape.N,
        indices: p.shape.I,
        material: matIndex.get(p.material),
      })),
    };
    meshes.push(mesh);
    if (onSelf) nodes[j].mesh = meshes.length - 1;
    else {
      nodes.push({ name: `${g.node}_${nodes[j].children.length}`, translation: origin, children: [], mesh: meshes.length - 1 });
      nodes[j].children.push(nodes.length - 1);
    }
  }
  const missing = model.materials.filter((m) => !used.has(m.name)).map((m) => m.name);
  if (missing.length) throw new Error(`${model.id}: fixture does not use ${missing.join(", ")}`);
  const roots = cnodes.filter((n) => n.parent === null).map((n) => index.get(n.name));
  return writeGlb({ nodes, roots, meshes, materials, generator: "HackNSlash tools/model-fixtures.mjs (test fixture)" });
}

mkdirSync(OUT, { recursive: true });
let failed = false;
for (const model of contract.models) {
  const bytes = buildModel(model);
  const file = path.join(OUT, model.file);
  writeFileSync(file, bytes);
  const { failures, stats } = checkModel(bytes, model, contract.tolerance.position);
  const box = `x ${stats.min[0].toFixed(2)}..${stats.max[0].toFixed(2)} y ${stats.min[1].toFixed(2)}..${stats.max[1].toFixed(2)} z ${stats.min[2].toFixed(2)}..${stats.max[2].toFixed(2)}`;
  console.log(`${failures.length ? "FAIL" : "PASS"}  ${model.id.padEnd(10)} ${path.relative(root, file)}  ${stats.triangles} tris, ${stats.materials} materials, ${box}`);
  for (const f of failures) console.log(`        - ${f}`);
  if (failures.length) failed = true;
}
process.exit(failed ? 1 : 0);
