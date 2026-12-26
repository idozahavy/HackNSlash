import { Color3, Matrix, Mesh, MeshBuilder, Quaternion, Vector3, Vector4, VertexData, type DynamicTexture, type Scene, type StandardMaterial } from "@babylonjs/core";
import { Rng } from "../core/rng";
import { canvasTexture } from "./textures";

/**
 * Art helpers for the free-roam field (Opus pass, round 9): procedural canvas textures (masonry, ground
 * detail), world-scaled box UVs so stone courses keep one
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
  }, scene); // repeats (canvasTexture default): walls and floors span many tiles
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

/**
 * A height grid's geometry: everything about it that does not depend on the look. Its arrays are handed to every
 * mesh built from it (Babylon uploads them, it does not write to them), so one geometry serves many builds.
 */
export interface Heightfield {
  /** Vertices per side; vertex `k` = row * n + column, rows along z. */
  readonly n: number;
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly uvs: Float32Array;
  readonly indices: Uint32Array;
  /** Unrounded height and slope (rise over run) per vertex, for the colour function. */
  readonly height: Float64Array;
  readonly slope: Float64Array;
}

/**
 * A square grid of `seg` x `seg` cells of `step` m from (x0, z0), with smooth normals from central differences half a
 * cell apart. Neighbouring vertices share those half-way samples, so `heightFn` runs three times a vertex, not five.
 */
export function heightfield(x0: number, z0: number, step: number, seg: number, heightFn: (x: number, z: number) => number, uvScale: number): Heightfield {
  const n = seg + 1;
  const positions = new Float32Array(n * n * 3);
  const normals = new Float32Array(n * n * 3);
  const uvs = new Float32Array(n * n * 2);
  const height = new Float64Array(n * n);
  const slope = new Float64Array(n * n);
  const e = step / 2;
  const south = new Float64Array(n); // the row's half-way samples toward -z: the previous row's toward +z
  for (let i = 0; i < n; i++) south[i] = heightFn(x0 + i * step, z0 - e);
  for (let j = 0; j < n; j++) {
    const z = z0 + j * step;
    let west = heightFn(x0 - e, z);
    for (let i = 0; i < n; i++) {
      const k = j * n + i;
      const x = x0 + i * step;
      const h = heightFn(x, z), east = heightFn(x + e, z), north = heightFn(x, z + e);
      const gx = (east - west) / step, gz = (north - south[i]!) / step;
      west = east;
      south[i] = north;
      const l = Math.hypot(gx, 1, gz);
      positions[k * 3] = x;
      positions[k * 3 + 1] = h;
      positions[k * 3 + 2] = z;
      normals[k * 3] = -gx / l;
      normals[k * 3 + 1] = 1 / l;
      normals[k * 3 + 2] = -gz / l;
      uvs[k * 2] = x / uvScale;
      uvs[k * 2 + 1] = z / uvScale;
      height[k] = h;
      slope[k] = Math.hypot(gx, gz);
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
  return { n, positions, normals, uvs, indices, height, slope };
}

/** A mesh of a heightfield with a colour per vertex (`k` = the vertex, for data cached beside the heightfield). */
export function heightfieldMesh(name: string, scene: Scene, hf: Heightfield, colorFn: (x: number, z: number, h: number, slope: number, k: number) => readonly [number, number, number]): Mesh {
  const colors = new Float32Array(hf.n * hf.n * 4);
  for (let k = 0; k < hf.n * hf.n; k++) {
    const c = colorFn(hf.positions[k * 3]!, hf.positions[k * 3 + 2]!, hf.height[k]!, hf.slope[k]!, k);
    colors[k * 4] = c[0];
    colors[k * 4 + 1] = c[1];
    colors[k * 4 + 2] = c[2];
    colors[k * 4 + 3] = 1;
  }
  const vd = new VertexData();
  vd.positions = hf.positions;
  vd.normals = hf.normals;
  vd.colors = colors;
  vd.uvs = hf.uvs;
  vd.indices = hf.indices;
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
  // no instances: hide the mesh (a thin-instance mesh without any draws its source once at the origin)
  if (items.length === 0) {
    mesh.setEnabled(false);
    return;
  }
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
