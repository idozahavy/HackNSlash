import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkModel, FRONT, loadContract, type ContractModel } from "../tools/lib/modelContract.mjs";

/**
 * The drop-in model checker (npm run model-check, design/models/contract.json): a spec-compliant file passes,
 * the typical ways an external model goes wrong fail with a readable reason. Synthetic models are built here
 * as real GLB bytes (JSON + BIN chunks).
 */

const contract = loadContract();
const model = (id: string) => contract.models.find((m) => m.id === id)!;

interface GNode { name: string; translation?: number[]; rotation?: number[]; scale?: number[]; children?: number[]; mesh?: number }

function glbBytes(json: Record<string, unknown>, bin: Uint8Array): Uint8Array {
  const enc = new TextEncoder();
  let j = enc.encode(JSON.stringify(json));
  const jpad = (4 - (j.length % 4)) % 4;
  const jp = new Uint8Array(j.length + jpad).fill(0x20);
  jp.set(j);
  j = jp;
  const bpad = (4 - (bin.length % 4)) % 4;
  const bp = new Uint8Array(bin.length + bpad);
  bp.set(bin);
  const total = 12 + 8 + j.length + 8 + bp.length;
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  out.set(enc.encode("glTF"), 0);
  dv.setUint32(4, 2, true);
  dv.setUint32(8, total, true);
  dv.setUint32(12, j.length, true);
  out.set(enc.encode("JSON"), 16);
  out.set(j, 20);
  const b0 = 20 + j.length;
  dv.setUint32(b0, bp.length, true);
  out.set(enc.encode("BIN\0"), b0 + 4);
  out.set(bp, b0 + 8);
  return out;
}

/**
 * A model that satisfies its contract entry: every node, a box mesh filling the allowed bounds on the first
 * node that may hold a mesh, and (for characters) a small box in the "front" material on the +Z side.
 */
function build(m: ContractModel, tweak: (nodes: GNode[], json: Record<string, unknown>) => void = () => undefined, frontZ = 0.05): Uint8Array {
  const nodes: GNode[] = m.nodes.map((n) => ({ name: n.name, translation: [...n.t] }));
  const index = new Map(m.nodes.map((n, i) => [n.name, i]));
  m.nodes.forEach((n) => { if (n.parent) (nodes[index.get(n.parent)!]!.children ??= []).push(index.get(n.name)!); });
  const world = (name: string): number[] => {
    const n = m.nodes.find((x) => x.name === name)!;
    const p = n.parent ? world(n.parent) : [0, 0, 0];
    return [p[0]! + n.t[0], p[1]! + n.t[1], p[2]! + n.t[2]];
  };
  const floats: number[] = [], ints: number[] = [];
  const views: Record<string, unknown>[] = [], accessors: Record<string, unknown>[] = [], meshes: Record<string, unknown>[] = [];
  const box = (lo: number[], hi: number[], material: number) => {
    const P: number[] = [], N: number[] = [], I: number[] = [];
    for (const [ax, s] of [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1], [2, -1]] as const) {
      const u = (ax + 1) % 3, v = (ax + 2) % 3, base = P.length / 3;
      for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
        const p = [0, 0, 0];
        p[ax] = s > 0 ? hi[ax]! : lo[ax]!;
        p[u] = a ? hi[u]! : lo[u]!;
        p[v] = b ? hi[v]! : lo[v]!;
        P.push(...p);
        const nn = [0, 0, 0];
        nn[ax] = s;
        N.push(...nn);
      }
      I.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    const acc = (arr: number[], type: string, isIndex: boolean, extra: Record<string, unknown> = {}) => {
      const offset = isIndex ? ints.length * 2 : floats.length * 4;
      (isIndex ? ints : floats).push(...arr);
      views.push({ buffer: 0, byteOffset: offset, byteLength: arr.length * (isIndex ? 2 : 4), _kind: isIndex ? "i" : "f" });
      accessors.push({ bufferView: views.length - 1, componentType: isIndex ? 5123 : 5126, count: arr.length / (type === "VEC3" ? 3 : 1), type, ...extra });
      return accessors.length - 1;
    };
    const pos = acc(P, "VEC3", false, { min: lo, max: hi });
    const nor = acc(N, "VEC3", false);
    const ind = acc(I, "SCALAR", true);
    meshes.push({ primitives: [{ attributes: { POSITION: pos, NORMAL: nor }, indices: ind, material, mode: 4 }] });
    return meshes.length - 1;
  };
  const host = m.nodes.find((n) => !/^Nothing\b/.test(n.holds))!;
  const hw = world(host.name), b = m.bounds;
  const lo = [-b.halfWidthX * 0.9, (b.minY[0] + b.minY[1]) / 2, -b.halfDepthZ * 0.9];
  const hi = [b.halfWidthX * 0.9, (b.maxY[0] + b.maxY[1]) / 2, b.halfDepthZ * 0.9];
  const local = (p: number[]) => p.map((x, k) => x - hw[k]!);
  const fill = nodes.push({ name: host.name + "_body", mesh: box(local(lo), local(hi), 0) }) - 1;
  (nodes[index.get(host.name)!]!.children ??= []).push(fill);
  const front = FRONT[m.id];
  if (front) {
    const fm = m.materials.findIndex((x) => x.name === front);
    const y = (lo[1]! + hi[1]!) / 2;
    const fb = nodes.push({ name: host.name + "_front", mesh: box(local([-0.02, y - 0.02, frontZ - 0.01]), local([0.02, y + 0.02, frontZ + 0.01]), fm) }) - 1;
    nodes[index.get(host.name)!]!.children!.push(fb);
  }
  // pack floats first, then the uint16 indices
  const fbytes = new Uint8Array(new Float32Array(floats).buffer);
  const ibytes = new Uint8Array(new Uint16Array(ints).buffer);
  const bin = new Uint8Array(fbytes.length + ibytes.length);
  bin.set(fbytes);
  bin.set(ibytes, fbytes.length);
  for (const v of views) {
    if (v._kind === "i") v.byteOffset = (v.byteOffset as number) + fbytes.length;
    delete v._kind;
  }
  const json: Record<string, unknown> = {
    asset: { version: "2.0" },
    scene: 0,
    scenes: [{ nodes: m.nodes.filter((n) => n.parent === null).map((n) => index.get(n.name)!) }],
    nodes,
    meshes,
    materials: m.materials.map((x) => ({ name: x.name, pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1] } })),
    accessors,
    bufferViews: views,
    buffers: [{ byteLength: bin.length }],
  };
  tweak(nodes, json);
  return glbBytes(json, bin);
}

describe("model contract checker (npm run model-check)", () => {
  it("every contract model has consistent data (parents exist, unique names, materials within the limit)", () => {
    for (const m of contract.models) {
      const names = new Set(m.nodes.map((n) => n.name));
      expect(names.size, m.id).toBe(m.nodes.length);
      for (const n of m.nodes) if (n.parent) expect(names.has(n.parent), `${m.id}.${n.name}`).toBe(true);
      expect(m.materials.length, m.id).toBeLessThanOrEqual(m.maxMaterials);
      // round 10: a quality floor under every budget (prompts fail under it; the game's check ignores it,
      // which the "spec-compliant file passes" case below proves with a 24-triangle model)
      expect(m.minTriangles ?? 0, m.id).toBeGreaterThan(0);
      expect(m.minTriangles!, m.id).toBeLessThan(m.maxTriangles);
    }
  });

  it("a spec-compliant file passes for every model", () => {
    for (const m of contract.models) expect(checkModel(build(m), m).failures, m.id).toEqual([]);
  });

  it("the reference skeletons are not finished models: placeholders and the placeholder material fail", () => {
    for (const m of contract.models) {
      const f = checkModel(readFileSync(`design/models/reference/${m.id}.reference.glb`), m).failures;
      expect(f.some((x) => x.includes("placeholder left in")), m.id).toBe(true);
      expect(f.some((x) => x.includes("material 'placeholder'")), m.id).toBe(true);
      expect(f.some((x) => x.startsWith("missing node")), m.id).toBe(false); // every required node is in the reference
      expect(f.some((x) => /: (parent|translation) /.test(x)), m.id).toBe(false);
    }
  });

  it("a mirrored model (right and left swapped) fails on the joint translations", () => {
    const hero = model("hero");
    const f = checkModel(build(hero, (nodes) => { for (const n of nodes) if (n.translation) n.translation[0] = -n.translation[0]!; }), hero).failures;
    expect(f.some((x) => x.startsWith("shR: translation"))).toBe(true);
  });

  it("a model built facing -Z fails the front check", () => {
    const imp = model("imp");
    expect(checkModel(build(imp, undefined, -0.05), imp).failures.some((x) => x.includes("FRONT (+Z)"))).toBe(true);
  });

  it("rotations, scales, extensions, skins and animations are rejected", () => {
    const blade = model("blade");
    const f = checkModel(build(blade, (nodes, json) => {
      nodes[0]!.rotation = [0, 0.7071, 0, 0.7071];
      nodes[1]!.scale = [2, 2, 2];
      json.extensionsUsed = ["KHR_draco_mesh_compression"];
      json.skins = [{ joints: [0] }];
      json.animations = [{ channels: [], samplers: [] }];
    }), blade).failures;
    expect(f).toEqual(expect.arrayContaining([
      "sword: has a rotation (bake it into the vertices)",
      "bladeBase: has a scale (bake it into the vertices)",
      "uses glTF extensions (none allowed)",
      "file has skins (not allowed)",
      "file has animations (not allowed)",
    ]));
  });

  it("an unknown material, too many triangles and a missing anchor fail", () => {
    const pistol = { ...model("pistol"), maxTriangles: 10 };
    const f = checkModel(build(pistol, (nodes, json) => {
      (json.materials as { name: string }[])[0]!.name = "Material.001";
      const muzzle = nodes.findIndex((n) => n.name === "muzzle");
      nodes[muzzle]!.name = "Muzzle";
    }), pistol).failures;
    expect(f).toEqual(expect.arrayContaining([
      expect.stringContaining("material 'Material.001'"),
      expect.stringContaining("triangles, limit 10"),
      "missing node muzzle",
    ]));
  });

  it("the lowest / highest point and the width are enforced", () => {
    const hero = model("hero");
    const f = checkModel(build(hero, (_nodes, json) => {
      const acc = json.accessors as { min?: number[]; max?: number[] }[];
      acc[0]!.max = [acc[0]!.max![0]! + 2, acc[0]!.max![1]! + 1, acc[0]!.max![2]!];
    }), hero).failures;
    expect(f.some((x) => x.startsWith("highest point"))).toBe(true);
    expect(f.some((x) => x.startsWith("x spans"))).toBe(true);
  });
});
