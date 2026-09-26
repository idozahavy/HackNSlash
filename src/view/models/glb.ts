/**
 * A small glTF 2.0 binary (.glb) reader for the drop-in model contract (design/models/README.md): the JSON
 * chunk, the binary chunk and typed reads of accessors. Pure (no Babylon), synchronous, browser and Node.
 *
 * The files are external input (made by ChatGPT or a modeller), so every offset, length and count is checked
 * against the bytes that are really there before anything is read or allocated; a bad file throws an Error
 * with a readable reason (the loader turns it into one console warning and keeps the primitive model).
 */

export interface GltfNode {
  name?: string;
  children?: number[];
  mesh?: number;
  translation?: number[];
  rotation?: number[];
  scale?: number[];
  matrix?: number[];
}
export interface GltfPrimitive {
  attributes?: Record<string, number>;
  indices?: number;
  material?: number;
  mode?: number;
}
export interface GltfMaterial {
  name?: string;
  pbrMetallicRoughness?: { baseColorFactor?: number[]; metallicFactor?: number; roughnessFactor?: number };
  emissiveFactor?: number[];
}
interface GltfAccessor {
  bufferView?: number;
  byteOffset?: number;
  componentType: number;
  normalized?: boolean;
  count: number;
  type: string;
  sparse?: {
    count: number;
    indices: { bufferView: number; byteOffset?: number; componentType: number };
    values: { bufferView: number; byteOffset?: number };
  };
}
interface GltfBufferView { buffer: number; byteOffset?: number; byteLength: number; byteStride?: number }
export interface GltfJson {
  nodes?: GltfNode[];
  meshes?: { primitives?: GltfPrimitive[] }[];
  materials?: GltfMaterial[];
  accessors?: GltfAccessor[];
  bufferViews?: GltfBufferView[];
  buffers?: { byteLength: number; uri?: string }[];
}

export interface Glb {
  json: GltfJson;
  /** The BIN chunk (buffer 0), or null when the file has none. */
  bin: Uint8Array | null;
}

/** Largest accessor we will allocate (elements); the contract budgets are far below (hero: 24k triangles). */
const MAX_ELEMENTS = 4_000_000;

const COMPONENTS: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };
const COMPONENT_BYTES: Record<number, number> = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };

const chunkType = (b: Uint8Array, at: number) => String.fromCharCode(b[at]!, b[at + 1]!, b[at + 2]!, b[at + 3]!);

/** Splits a .glb into its JSON and BIN chunks (glTF 2.0 binary container, little endian). */
export function parseGlb(bytes: Uint8Array): Glb {
  if (bytes.length < 20 || chunkType(bytes, 0) !== "glTF") throw new Error("not a .glb (bad magic)");
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (dv.getUint32(4, true) !== 2) throw new Error("not glTF 2.0");
  const total = dv.getUint32(8, true);
  if (total > bytes.length || total < 20) throw new Error(`header says ${total} bytes, the file has ${bytes.length}`);
  let at = 12;
  let json: GltfJson | null = null;
  let bin: Uint8Array | null = null;
  while (at + 8 <= total) {
    const len = dv.getUint32(at, true);
    const type = chunkType(bytes, at + 4);
    const start = at + 8;
    if (start + len > total) throw new Error(`chunk ${type.trim()} runs past the end of the file`);
    if (json === null) {
      if (type !== "JSON") throw new Error("first chunk is not JSON");
      const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes.subarray(start, start + len)));
      if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("JSON chunk is not an object");
      json = parsed as GltfJson;
    } else if (type === "BIN\0" && bin === null) {
      bin = bytes.subarray(start, start + len);
    }
    at = start + len + ((4 - (len % 4)) % 4);
  }
  if (!json) throw new Error("no JSON chunk");
  return { json, bin };
}

/** The bytes of buffer `i`: the GLB's BIN chunk, or an embedded base64 data URI. External files are refused. */
function bufferBytes(g: Glb, i: number): Uint8Array {
  const b = g.json.buffers?.[i];
  if (!b) throw new Error(`buffer ${i} does not exist`);
  if (b.uri === undefined) {
    if (i !== 0 || !g.bin) throw new Error(`buffer ${i} has no data (no BIN chunk)`);
    return g.bin;
  }
  const m = /^data:[\w/+.-]*;base64,([A-Za-z0-9+/=]*)$/.exec(b.uri);
  if (!m) throw new Error(`buffer ${i} points at an external file (everything must be embedded)`);
  const s = atob(m[1]!);
  const out = new Uint8Array(s.length);
  for (let k = 0; k < s.length; k++) out[k] = s.charCodeAt(k);
  return out;
}

function viewBytes(g: Glb, index: number): { bytes: Uint8Array; stride: number | undefined } {
  const v = g.json.bufferViews?.[index];
  if (!v) throw new Error(`bufferView ${index} does not exist`);
  const buf = bufferBytes(g, v.buffer);
  const off = v.byteOffset ?? 0;
  if (!Number.isInteger(off) || !Number.isInteger(v.byteLength) || off < 0 || v.byteLength < 0 || off + v.byteLength > buf.length) {
    throw new Error(`bufferView ${index} lies outside its buffer`);
  }
  return { bytes: buf.subarray(off, off + v.byteLength), stride: v.byteStride };
}

function readComponent(dv: DataView, at: number, type: number, normalized: boolean): number {
  switch (type) {
    case 5126: return dv.getFloat32(at, true);
    case 5125: return dv.getUint32(at, true);
    case 5123: { const x = dv.getUint16(at, true); return normalized ? x / 65535 : x; }
    case 5121: { const x = dv.getUint8(at); return normalized ? x / 255 : x; }
    case 5122: { const x = dv.getInt16(at, true); return normalized ? Math.max(x / 32767, -1) : x; }
    case 5120: { const x = dv.getInt8(at); return normalized ? Math.max(x / 127, -1) : x; }
    default: throw new Error(`component type ${type} is not glTF`);
  }
}

/**
 * Accessor `index` as a flat array (count x components; Float32Array for VEC3 data, Uint32Array for indices),
 * strides, normalisation and sparse substitutions applied. `want` is the accessor type the caller needs (VEC3 for
 * positions and normals, SCALAR for indices). Throws when any element would be read outside its bufferView.
 */
export function readAccessor(g: Glb, index: number, want: "SCALAR" | "VEC3", maxCount = MAX_ELEMENTS): { data: Float32Array | Uint32Array; count: number } {
  const a = g.json.accessors?.[index];
  if (!a) throw new Error(`accessor ${index} does not exist`);
  if (a.type !== want) throw new Error(`accessor ${index} is ${a.type}, expected ${want}`);
  const comps = COMPONENTS[a.type]!;
  const cbytes = COMPONENT_BYTES[a.componentType];
  if (!cbytes) throw new Error(`accessor ${index}: component type ${a.componentType} is not glTF`);
  if (!Number.isInteger(a.count) || a.count < 0 || a.count > Math.min(maxCount, MAX_ELEMENTS)) throw new Error(`accessor ${index}: count ${a.count} is out of range`);
  const isIndex = want === "SCALAR";
  if (isIndex && a.componentType !== 5121 && a.componentType !== 5123 && a.componentType !== 5125) throw new Error(`accessor ${index}: indices must be unsigned integers`);
  const out = isIndex ? new Uint32Array(a.count * comps) : new Float32Array(a.count * comps);
  const norm = a.normalized === true;
  const elem = comps * cbytes;
  if (a.bufferView !== undefined) {
    const { bytes, stride } = viewBytes(g, a.bufferView);
    const step = stride ?? elem;
    const base = a.byteOffset ?? 0;
    if (!Number.isInteger(step) || step < elem || !Number.isInteger(base) || base < 0) throw new Error(`accessor ${index}: bad stride or offset`);
    if (a.count > 0 && base + (a.count - 1) * step + elem > bytes.length) throw new Error(`accessor ${index} reads past its bufferView`);
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (let i = 0; i < a.count; i++) {
      const at = base + i * step;
      for (let c = 0; c < comps; c++) out[i * comps + c] = readComponent(dv, at + c * cbytes, a.componentType, norm);
    }
  }
  const sp = a.sparse;
  if (sp) {
    if (!Number.isInteger(sp.count) || sp.count < 1 || sp.count > a.count) throw new Error(`accessor ${index}: bad sparse count`);
    const ib = COMPONENT_BYTES[sp.indices.componentType];
    if (!ib || sp.indices.componentType === 5126) throw new Error(`accessor ${index}: bad sparse index type`);
    const iv = viewBytes(g, sp.indices.bufferView), vv = viewBytes(g, sp.values.bufferView);
    const io = sp.indices.byteOffset ?? 0, vo = sp.values.byteOffset ?? 0;
    if (io + sp.count * ib > iv.bytes.length || vo + sp.count * elem > vv.bytes.length) throw new Error(`accessor ${index}: sparse data runs past its bufferView`);
    const idv = new DataView(iv.bytes.buffer, iv.bytes.byteOffset, iv.bytes.byteLength);
    const vdv = new DataView(vv.bytes.buffer, vv.bytes.byteOffset, vv.bytes.byteLength);
    for (let s = 0; s < sp.count; s++) {
      const target = readComponent(idv, io + s * ib, sp.indices.componentType, false);
      if (target >= a.count) throw new Error(`accessor ${index}: sparse index out of range`);
      for (let c = 0; c < comps; c++) out[target * comps + c] = readComponent(vdv, vo + (s * comps + c) * cbytes, a.componentType, norm);
    }
  }
  return { data: out, count: a.count };
}
