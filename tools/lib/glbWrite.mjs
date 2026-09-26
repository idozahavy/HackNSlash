/**
 * Minimal glTF 2.0 binary writer (JSON chunk + BIN chunk, 4-byte aligned) for tools that make model files:
 * the test fixtures (tools/model-fixtures.mjs). No dependencies; returns a Uint8Array.
 *
 *   writeGlb({ nodes, roots, meshes, materials, generator })
 *   nodes:  [{ name, translation?, children?: number[], mesh?: number }]
 *   meshes: [{ primitives: [{ positions: number[], normals: number[], indices: number[], material: number }] }]
 *   materials: [{ name, baseColorFactor: [r,g,b,a], metallicFactor, roughnessFactor, emissiveFactor? }]
 */
export function writeGlb({ nodes, roots, meshes, materials, generator = "HackNSlash tools" }) {
  const chunks = [];
  let offset = 0;
  const bufferViews = [], accessors = [];
  const push = (typed, target) => {
    const bytes = new Uint8Array(typed.buffer, typed.byteOffset, typed.byteLength);
    const pad = (4 - (bytes.length % 4)) % 4;
    bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: bytes.length, target });
    chunks.push(bytes, new Uint8Array(pad));
    offset += bytes.length + pad;
    return bufferViews.length - 1;
  };
  const gltfMeshes = meshes.map((m) => ({
    primitives: m.primitives.map((p) => {
      const pos = new Float32Array(p.positions);
      const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < pos.length; i += 3) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], pos[i + k]); max[k] = Math.max(max[k], pos[i + k]); }
      accessors.push({ bufferView: push(pos, 34962), componentType: 5126, count: pos.length / 3, type: "VEC3", min, max });
      const posA = accessors.length - 1;
      accessors.push({ bufferView: push(new Float32Array(p.normals), 34962), componentType: 5126, count: p.normals.length / 3, type: "VEC3" });
      const nrmA = accessors.length - 1;
      const big = pos.length / 3 > 65535;
      accessors.push({ bufferView: push(big ? new Uint32Array(p.indices) : new Uint16Array(p.indices), 34963), componentType: big ? 5125 : 5123, count: p.indices.length, type: "SCALAR" });
      return { attributes: { POSITION: posA, NORMAL: nrmA }, indices: accessors.length - 1, material: p.material, mode: 4 };
    }),
  }));
  const json = {
    asset: { version: "2.0", generator },
    scene: 0,
    scenes: [{ nodes: roots }],
    nodes: nodes.map((n) => {
      const o = { name: n.name };
      if (n.translation && n.translation.some((v) => v !== 0)) o.translation = n.translation;
      if (n.children?.length) o.children = n.children;
      if (n.mesh !== undefined) o.mesh = n.mesh;
      return o;
    }),
    meshes: gltfMeshes,
    materials,
    accessors,
    bufferViews,
    buffers: [{ byteLength: offset }],
  };
  const enc = new TextEncoder();
  let jb = enc.encode(JSON.stringify(json));
  const jpad = (4 - (jb.length % 4)) % 4;
  const jfull = new Uint8Array(jb.length + jpad).fill(0x20);
  jfull.set(jb);
  jb = jfull;
  const total = 12 + 8 + jb.length + 8 + offset;
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  out.set(enc.encode("glTF"), 0);
  dv.setUint32(4, 2, true);
  dv.setUint32(8, total, true);
  dv.setUint32(12, jb.length, true);
  out.set(enc.encode("JSON"), 16);
  out.set(jb, 20);
  let at = 20 + jb.length;
  dv.setUint32(at, offset, true);
  out.set(enc.encode("BIN\0"), at + 4);
  at += 8;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}

/** sRGB "#rrggbb" to the linear floats glTF's baseColorFactor wants. */
export function hexToLinear(hex) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  return c.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
}
