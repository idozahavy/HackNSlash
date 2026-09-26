import { Color3, Matrix, Mesh, MeshBuilder, Quaternion, Vector3, Vector4, VertexData, type DynamicTexture, type Scene, type StandardMaterial } from "@babylonjs/core";
import { Rng } from "../core/rng";
import { canvasTexture } from "./textures";

/**
 * Art helpers for the free-roam field (Opus pass, round 9): procedural canvas textures (masonry, ground
 * detail, the encounter sigil, the barrier's light wall), world-scaled box UVs so stone courses keep one
 * size on every wall, deterministic value noise for the ground colours, and thin-instance scattering.
 * Everything stays inside the game's primitive stylised look: flat-shaded shapes, outlines, vertex
 * colour and look accents, no photo textures.
 */

// ---------------------------------------------------------------- noise

function hash2(ix: number, iz: number, seed: number): number {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263) ^ Math.imul(seed, 144665);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth value noise in [0, 1] (bilinear over a hashed lattice, smoothstep weights). */
export function valueNoise(x: number, z: number, seed = 1): number {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz, seed), b = hash2(ix + 1, iz, seed), c = hash2(ix, iz + 1, seed), d = hash2(ix + 1, iz + 1, seed);
  return a + (b - a) * sx + (c - a) * sz + (a - b - c + d) * sx * sz;
}

/** Two octaves of value noise, [0, 1]. */
export function fbm(x: number, z: number, seed = 1): number {
  return valueNoise(x, z, seed) * 0.65 + valueNoise(x * 2.3 + 17, z * 2.3 - 9, seed + 7) * 0.35;
}

// ---------------------------------------------------------------- textures

/**
 * Tileable running-bond masonry (greyscale, multiplied with a wall's look colour): courses of blocks
 * with varied widths and tones, dark mortar, a few cracks. One repeat = STONE_TILE m.
 */
export const STONE_TILE = 2.4;
export function stoneTexture(scene: Scene, seed: number): DynamicTexture {
  const r = new Rng(seed);
  return canvasTexture(`stone${seed}`, 512, 512, (g, w, h) => {
    g.fillStyle = "#6c6c6c";
    g.fillRect(0, 0, w, h);
    const rows = 8, rh = h / rows;
    for (let row = 0; row < rows; row++) {
      let x = -r.next() * 60;
      while (x < w) {
        const bw = 70 + r.next() * 90;
        const tone = 150 + Math.floor(r.next() * 70);
        g.fillStyle = `rgb(${tone},${tone},${tone - 4})`;
        // wrap horizontally so the texture tiles
        for (const ox of [0, -w]) g.fillRect(x + ox + 3, row * rh + 3, bw - 6, rh - 6);
        // a chipped corner or a lighter top edge on some blocks
        if (r.next() < 0.35) {
          g.fillStyle = `rgba(255,255,255,0.12)`;
          for (const ox of [0, -w]) g.fillRect(x + ox + 3, row * rh + 3, bw - 6, 5);
        }
        if (r.next() < 0.18) {
          g.strokeStyle = "rgba(40,40,40,0.55)";
          g.lineWidth = 2;
          g.beginPath();
          const cx = x + bw * (0.2 + r.next() * 0.6), cy = row * rh + 4;
          g.moveTo(cx, cy);
          g.lineTo(cx + (r.next() - 0.5) * 20, cy + rh * 0.45);
          g.lineTo(cx + (r.next() - 0.5) * 26, cy + rh - 8);
          g.stroke();
        }
        x += bw;
      }
    }
  }, scene);
}

/** Fine ground detail (speckles, blade dashes) multiplied over the terrain's vertex colours. */
export function groundDetailTexture(scene: Scene): DynamicTexture {
  const r = new Rng(31);
  return canvasTexture("groundDetail", 256, 256, (g, w, h) => {
    g.fillStyle = "#e6e6e6";
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 1400; i++) {
      const v = r.next();
      g.fillStyle = v < 0.5 ? `rgba(0,0,0,${0.05 + r.next() * 0.07})` : `rgba(255,255,255,${0.06 + r.next() * 0.08})`;
      const x = r.next() * w, y = r.next() * h;
      g.fillRect(x, y, 1 + r.next() * 2, 3 + r.next() * 5);
    }
  }, scene);
}

/**
 * The encounter sigil (KH ambush circle): concentric rings, tick marks, an eight-point star and rune
 * dashes, white on transparent (tinted by the material). Drawn once.
 */
export function sigilTexture(scene: Scene): DynamicTexture {
  const r = new Rng(5);
  return canvasTexture("sigil", 512, 512, (g, w) => {
    const c = w / 2;
    g.clearRect(0, 0, w, w);
    g.strokeStyle = "#ffffff";
    g.fillStyle = "#ffffff";
    const ring = (rad: number, lw: number, a = 1) => { g.globalAlpha = a; g.lineWidth = lw; g.beginPath(); g.arc(c, c, rad, 0, Math.PI * 2); g.stroke(); };
    ring(c * 0.97, 14);
    ring(c * 0.9, 4, 0.8);
    ring(c * 0.62, 6, 0.9);
    ring(c * 0.56, 2, 0.6);
    ring(c * 0.2, 5, 0.9);
    // ticks between the outer rings
    g.globalAlpha = 0.9;
    for (let i = 0; i < 72; i++) {
      const a = (i / 72) * Math.PI * 2, long = i % 6 === 0;
      g.lineWidth = long ? 6 : 3;
      g.beginPath();
      g.moveTo(c + Math.cos(a) * c * 0.9, c + Math.sin(a) * c * 0.9);
      g.lineTo(c + Math.cos(a) * c * (long ? 0.8 : 0.85), c + Math.sin(a) * c * (long ? 0.8 : 0.85));
      g.stroke();
    }
    // rune dashes in the band between 0.62 and 0.8
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2 + 0.07;
      g.save();
      g.translate(c + Math.cos(a) * c * 0.71, c + Math.sin(a) * c * 0.71);
      g.rotate(a + Math.PI / 2);
      g.globalAlpha = 0.85;
      for (let k = 0; k < 3; k++) {
        const bx = (r.next() - 0.5) * 30, by = (r.next() - 0.5) * 30;
        g.fillRect(bx - 3, by - 12, 6 + r.next() * 10, 5);
        g.fillRect(bx - 3, by - 12, 5, 12 + r.next() * 14);
      }
      g.restore();
    }
    // eight-point star
    g.globalAlpha = 1;
    g.lineWidth = 7;
    for (const off of [0, Math.PI / 8]) {
      g.beginPath();
      for (let i = 0; i <= 8; i++) {
        const a = off + (i * 3 * Math.PI * 2) / 8;
        const x = c + Math.cos(a) * c * 0.56, y = c + Math.sin(a) * c * 0.56;
        if (i === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.globalAlpha = off === 0 ? 0.95 : 0.45;
      g.stroke();
    }
  }, scene, { alpha: true, clamp: true });
}

/** The barrier's light wall: bright at its foot fading up, with soft vertical bars (scrolls in u). */
export function barrierTexture(scene: Scene): DynamicTexture {
  return canvasTexture("barrier", 512, 128, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    for (let x = 0; x < w; x++) {
      const bar = 0.35 + 0.65 * Math.pow(0.5 + 0.5 * Math.sin((x / w) * Math.PI * 2 * 24), 6);
      const grad = g.createLinearGradient(0, h, 0, 0);
      grad.addColorStop(0, `rgba(255,255,255,${0.95 * bar})`);
      grad.addColorStop(0.15, `rgba(255,255,255,${0.75 * bar})`);
      grad.addColorStop(0.6, `rgba(255,255,255,${0.28 * bar})`);
      grad.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = grad;
      g.fillRect(x, 0, 1, h);
    }
  }, scene, { alpha: true });
}

// ---------------------------------------------------------------- meshes

/**
 * A box whose UVs are in world metres / STONE_TILE on every face, so masonry courses keep one size on
 * walls of any length (Babylon's box UVs stretch one 0..1 square over each face).
 */
export function stoneBox(name: string, width: number, height: number, depth: number, scene: Scene): Mesh {
  const t = STONE_TILE;
  const uv = (a: number, b: number) => new Vector4(0, 0, a / t, b / t);
  // CreateBox face order: back, front, right, left, top, bottom
  const faceUV = [uv(width, height), uv(width, height), uv(depth, height), uv(depth, height), uv(width, depth), uv(width, depth)];
  return MeshBuilder.CreateBox(name, { width, height, depth, faceUV, wrap: true }, scene);
}

/** A mesh grid over (x, z) from a height and a colour function, with smooth normals from the height function. */
export function heightfieldMesh(
  name: string, scene: Scene, x0: number, z0: number, size: number, seg: number,
  heightFn: (x: number, z: number) => number, colorFn: (x: number, z: number, h: number, slope: number) => readonly [number, number, number], uvScale: number,
): Mesh {
  const n = seg + 1;
  const positions = new Float32Array(n * n * 3);
  const normals = new Float32Array(n * n * 3);
  const colors = new Float32Array(n * n * 4);
  const uvs = new Float32Array(n * n * 2);
  const e = 0.5;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const k = j * n + i;
      const x = x0 + (i / seg) * size, z = z0 + (j / seg) * size;
      const h = heightFn(x, z);
      const gx = (heightFn(x + e, z) - heightFn(x - e, z)) / (2 * e);
      const gz = (heightFn(x, z + e) - heightFn(x, z - e)) / (2 * e);
      const l = Math.hypot(gx, 1, gz);
      positions[k * 3] = x;
      positions[k * 3 + 1] = h;
      positions[k * 3 + 2] = z;
      normals[k * 3] = -gx / l;
      normals[k * 3 + 1] = 1 / l;
      normals[k * 3 + 2] = -gz / l;
      const c = colorFn(x, z, h, Math.hypot(gx, gz));
      colors[k * 4] = c[0];
      colors[k * 4 + 1] = c[1];
      colors[k * 4 + 2] = c[2];
      colors[k * 4 + 3] = 1;
      uvs[k * 2] = x / uvScale;
      uvs[k * 2 + 1] = z / uvScale;
    }
  }
  const indices = new Uint32Array(seg * seg * 6);
  let p = 0;
  for (let j = 0; j < seg; j++) {
    for (let i = 0; i < seg; i++) {
      const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
      indices[p++] = a; indices[p++] = b; indices[p++] = c;
      indices[p++] = b; indices[p++] = d; indices[p++] = c;
    }
  }
  const vd = new VertexData();
  vd.positions = positions;
  vd.normals = normals;
  vd.colors = colors;
  vd.uvs = uvs;
  vd.indices = indices;
  const m = new Mesh(name, scene);
  vd.applyToMesh(m, false);
  return m;
}

export interface Scatter {
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Extra tilt (radians, about a random horizontal axis) and non-uniform scale. */
  tilt: number;
  sx: number;
  sy: number;
  sz: number;
  color: Color3;
}

const SM = new Matrix();
const SQ = new Quaternion();
const SQ2 = new Quaternion();
const SV = new Vector3();
const SP = new Vector3();
const AX = new Vector3();

/**
 * Thin instances of `mesh` (one draw call for all of them) with per-instance transforms and colours;
 * its material must be white (the instance colour multiplies it).
 */
export function scatter(mesh: Mesh, items: readonly Scatter[], mat: StandardMaterial): void {
  const m = new Float32Array(items.length * 16);
  const c = new Float32Array(items.length * 4);
  items.forEach((it, i) => {
    Quaternion.RotationYawPitchRollToRef(it.yaw, 0, 0, SQ);
    if (it.tilt !== 0) {
      AX.set(Math.cos(it.yaw * 1.7), 0, Math.sin(it.yaw * 1.7));
      Quaternion.RotationAxisToRef(AX, it.tilt, SQ2);
      SQ2.multiplyToRef(SQ, SQ);
    }
    SV.set(it.sx, it.sy, it.sz);
    SP.set(it.x, it.y, it.z);
    Matrix.ComposeToRef(SV, SQ, SP, SM);
    SM.copyToArray(m, i * 16);
    c[i * 4] = it.color.r;
    c[i * 4 + 1] = it.color.g;
    c[i * 4 + 2] = it.color.b;
    c[i * 4 + 3] = 1;
  });
  mesh.material = mat;
  mesh.thinInstanceSetBuffer("matrix", m, 16, true);
  mesh.thinInstanceSetBuffer("color", c, 4, true);
}
