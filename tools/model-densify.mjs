/**
 * Stress models for triangle-budget checks (design/models/contract.json maxTriangles): splits every triangle
 * of a contract .glb into 4 (midpoint subdivision with shared edge midpoints, so closed shells stay closed),
 * keeping every node, name, translation and material. Same shape, `4^levels` times the triangles.
 *
 *   node tools/model-densify.mjs <in.glb> <out.glb> [levels=1]
 *   node tools/model-densify.mjs --dir <inDir> <outDir> [levels=1]     every .glb in a folder
 *
 * Reads POSITION, NORMAL, TEXCOORD_0 (if any) and indices; other attributes are dropped. Plain Node, no
 * dependencies.
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const COMP = { 5120: [Int8Array, 1], 5121: [Uint8Array, 1], 5122: [Int16Array, 2], 5123: [Uint16Array, 2], 5125: [Uint32Array, 4], 5126: [Float32Array, 4] };
const SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

function parse(buf) {
  if (buf.toString("ascii", 0, 4) !== "glTF") throw new Error("not a .glb");
  const jlen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.toString("utf8", 20, 20 + jlen));
  const b0 = 20 + jlen;
  const blen = buf.readUInt32LE(b0);
  return { json, bin: buf.subarray(b0 + 8, b0 + 8 + blen) };
}

function read(json, bin, index) {
  const a = json.accessors[index];
  const v = json.bufferViews[a.bufferView];
  const [T, bytes] = COMP[a.componentType];
  const n = SIZE[a.type];
  const stride = v.byteStride ?? bytes * n;
  const base = (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
  const out = new Array(a.count * n);
  for (let i = 0; i < a.count; i++) {
    for (let k = 0; k < n; k++) {
      const off = base + i * stride + k * bytes;
      out[i * n + k] = bytes === 4 ? (T === Float32Array ? bin.readFloatLE(off) : bin.readUInt32LE(off)) : bytes === 2 ? bin.readUInt16LE(off) : bin.readUInt8(off);
    }
  }
  return out;
}

/** One midpoint subdivision pass: every triangle -> 4, edge midpoints shared between neighbours. */
function subdivide(P, N, UV, I) {
  const mids = new Map();
  const mid = (a, b) => {
    const key = a < b ? a * 4294967296 + b : b * 4294967296 + a;
    let m = mids.get(key);
    if (m !== undefined) return m;
    m = P.length / 3;
    for (let k = 0; k < 3; k++) P.push((P[a * 3 + k] + P[b * 3 + k]) / 2);
    if (N) {
      const nx = N[a * 3] + N[b * 3], ny = N[a * 3 + 1] + N[b * 3 + 1], nz = N[a * 3 + 2] + N[b * 3 + 2];
      const l = Math.hypot(nx, ny, nz) || 1;
      N.push(nx / l, ny / l, nz / l);
    }
    if (UV) UV.push((UV[a * 2] + UV[b * 2]) / 2, (UV[a * 2 + 1] + UV[b * 2 + 1]) / 2);
    mids.set(key, m);
    return m;
  };
  const out = [];
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t], b = I[t + 1], c = I[t + 2];
    const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
    out.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
  }
  return out;
}

function densify(buf, levels) {
  const { json, bin } = parse(buf);
  const chunks = [];
  let offset = 0;
  const views = [], accessors = [];
  const add = (arr, type, isIndex) => {
    const n = SIZE[type];
    const big = isIndex && arr.some((x) => x > 65535);
    const T = isIndex ? (big ? Uint32Array : Uint16Array) : Float32Array;
    const bytes = Buffer.from(new T(arr).buffer);
    const pad = (4 - (bytes.length % 4)) % 4;
    views.push({ buffer: 0, byteOffset: offset, byteLength: bytes.length, target: isIndex ? 34963 : 34962 });
    chunks.push(bytes, Buffer.alloc(pad));
    offset += bytes.length + pad;
    const acc = { bufferView: views.length - 1, componentType: isIndex ? (big ? 5125 : 5123) : 5126, count: arr.length / n, type };
    if (type === "VEC3" && !isIndex) {
      const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < arr.length; i += 3) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], arr[i + k]); max[k] = Math.max(max[k], arr[i + k]); }
      acc.min = min;
      acc.max = max;
    }
    accessors.push(acc);
    return accessors.length - 1;
  };
  for (const mesh of json.meshes ?? []) {
    for (const p of mesh.primitives) {
      const P = read(json, bin, p.attributes.POSITION);
      const N = p.attributes.NORMAL !== undefined ? read(json, bin, p.attributes.NORMAL) : null;
      const UV = p.attributes.TEXCOORD_0 !== undefined ? read(json, bin, p.attributes.TEXCOORD_0) : null;
      let I = p.indices !== undefined ? read(json, bin, p.indices) : [...Array(P.length / 3).keys()];
      for (let l = 0; l < levels; l++) I = subdivide(P, N, UV, I);
      const attributes = { POSITION: add(P, "VEC3", false) };
      if (N) attributes.NORMAL = add(N, "VEC3", false);
      if (UV) attributes.TEXCOORD_0 = add(UV, "VEC2", false);
      p.attributes = attributes;
      p.indices = add(I, "SCALAR", true);
      p.mode = 4;
    }
  }
  json.accessors = accessors;
  json.bufferViews = views;
  json.buffers = [{ byteLength: offset }];
  let jb = Buffer.from(JSON.stringify(json), "utf8");
  jb = Buffer.concat([jb, Buffer.alloc((4 - (jb.length % 4)) % 4, 0x20)]);
  const bb = Buffer.concat(chunks);
  const head = Buffer.alloc(12);
  head.write("glTF", 0, "ascii");
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(12 + 8 + jb.length + 8 + bb.length, 8);
  const chunk = (len, type) => { const c = Buffer.alloc(8); c.writeUInt32LE(len, 0); c.write(type, 4, "ascii"); return c; };
  return Buffer.concat([head, chunk(jb.length, "JSON"), jb, chunk(bb.length, "BIN\0"), bb]);
}

const args = process.argv.slice(2);
if (args[0] === "--dir") {
  const [, inDir, outDir, lv] = args;
  mkdirSync(outDir, { recursive: true });
  for (const f of readdirSync(inDir).filter((x) => x.endsWith(".glb"))) {
    writeFileSync(path.join(outDir, f), densify(readFileSync(path.join(inDir, f)), Number(lv ?? 1)));
    console.log(`${f} -> ${path.join(outDir, f)}`);
  }
} else if (args.length >= 2) {
  writeFileSync(args[1], densify(readFileSync(args[0]), Number(args[2] ?? 1)));
  console.log(`${args[0]} -> ${args[1]}`);
} else {
  console.error("usage: node tools/model-densify.mjs <in.glb> <out.glb> [levels] | --dir <inDir> <outDir> [levels]");
  process.exit(2);
}
