import "./helpers/viewShims";
import { AbstractMesh, InstancedMesh, LoadAssetContainerAsync, NullEngine, Scene, TransformNode, Vector3, VertexData, type Mesh } from "@babylonjs/core";
import "@babylonjs/loaders/glTF/2.0/index.js";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { DEFAULT_SETTINGS } from "../src/core/settings";
import type { World } from "../src/sim/world";
import { parseGlb, readAccessor } from "../src/view/models/glb";
import { CONTRACT, loadModelSet, MAX_MODEL_BYTES, type ModelSet } from "../src/view/models/modelSet";
import { mirrorPart, type ModelData } from "../src/view/models/rebase";
import { HeroRig } from "../src/view/rig/heroRig";
import { Stage } from "../src/view/stage";
import { View } from "../src/view/view";
import { fixtureFiles, fixtureModels, joinGlb, splitGlb } from "./helpers/fixtureModels";
import { headlessWorld } from "./helpers/headlessWorld";

/**
 * External models (design/models/README.md) through the game's real loading path: the committed fixtures
 * (tools/model-fixtures.mjs) are checked, re-based into game space and built into the rigs of a real View on a
 * NullEngine. Covers: the mirror (compared with Babylon's own glTF loader), front faces (nothing inside-out),
 * the hero's parts riding the joints the pose system drives, weapons in the right hand, and refused files
 * falling back to the primitives with one warning.
 */

const files = fixtureFiles();
const models = fixtureModels();

describe("loading the fixtures", () => {
  test("every contract model loads", () => {
    expect(models.status.filter((s) => s.status !== "loaded")).toEqual([]);
    expect(models.size).toBe(CONTRACT.models.length);
  });

  test("the re-based geometry is where Babylon's glTF loader puts the file (x mirrored)", async () => {
    // Babylon's loader hangs the file under a mirroring __root__: its world space IS the game's. Our parts sit
    // relative to their joint; the joint's rest position is the sum of the file's (mirrored) translations.
    const engine = new NullEngine();
    const scene = new Scene(engine);
    try {
      for (const m of CONTRACT.models) {
        const data = models.get(m.id as never)!;
        const c = await LoadAssetContainerAsync(files[m.id]!, scene, { pluginExtension: ".glb" });
        const joint = (n: TransformNode | null): string | null => {
          for (; n; n = n.parent as TransformNode | null) if (m.nodes.some((x) => x.name === n!.name)) return n.name;
          return null;
        };
        const theirs = new Map<string, [number[], number[]]>();
        for (const mesh of c.meshes) {
          if (!mesh.getTotalVertices()) continue;
          mesh.computeWorldMatrix(true);
          const key = `${joint(mesh)}/${mesh.material?.name}`;
          const b = mesh.getBoundingInfo().boundingBox;
          const cur = theirs.get(key) ?? [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]];
          const lo = b.minimumWorld.asArray(), hi = b.maximumWorld.asArray();
          theirs.set(key, [cur[0].map((v, k) => Math.min(v, lo[k]!)), cur[1].map((v, k) => Math.max(v, hi[k]!))]);
        }
        const world = restWorld(m.id, data);
        const ours = new Map<string, [number[], number[]]>();
        for (const p of data.parts) {
          const o = world.get(p.node)!;
          const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
          for (let i = 0; i < p.positions.length; i += 3) for (let k = 0; k < 3; k++) {
            lo[k] = Math.min(lo[k]!, p.positions[i + k]! + o[k]!);
            hi[k] = Math.max(hi[k]!, p.positions[i + k]! + o[k]!);
          }
          ours.set(`${p.node}/${p.material}`, [lo, hi]);
        }
        expect([...ours.keys()].sort(), m.id).toEqual([...theirs.keys()].sort());
        for (const [k, [lo, hi]] of ours) {
          const [tlo, thi] = theirs.get(k)!;
          for (let a = 0; a < 3; a++) {
            expect(lo[a], `${m.id} ${k} min[${a}]`).toBeCloseTo(tlo[a]!, 4);
            expect(hi[a], `${m.id} ${k} max[${a}]`).toBeCloseTo(thi[a]!, 4);
          }
        }
        c.dispose();
      }
    } finally {
      scene.dispose();
      engine.dispose();
    }
  });

  test("front faces point out: Babylon's winding rule agrees with the (mirrored) file normals", () => {
    for (const m of CONTRACT.models) {
      for (const part of models.get(m.id as never)!.parts) {
        for (const p of [part, mirrorPart(part)]) {
          const faceN: number[] = [];
          VertexData.ComputeNormals(p.positions, p.indices, faceN);
          let agree = 0;
          const n = p.normals.length / 3;
          for (let v = 0; v < n; v++) if (faceN[v * 3]! * p.normals[v * 3]! + faceN[v * 3 + 1]! * p.normals[v * 3 + 1]! + faceN[v * 3 + 2]! * p.normals[v * 3 + 2]! > 0) agree++;
          // flat boxes on a chamfer can tip a vertex or two; an inside-out part would disagree everywhere
          expect(agree / n, `${m.id} ${part.node}/${part.material}`).toBeGreaterThan(0.95);
        }
      }
    }
  });
});

/** Rest world position (game space) of every contract node, from the file's translations. */
function restWorld(id: string, data: ModelData): Map<string, number[]> {
  const model = CONTRACT.models.find((x) => x.id === id)!;
  const out = new Map<string, number[]>();
  const at = (name: string): number[] => {
    const hit = out.get(name);
    if (hit) return hit;
    const n = model.nodes.find((x) => x.name === name)!;
    const p = n.parent ? at(n.parent) : [0, 0, 0];
    const t = data.local.get(name)!;
    const w = [p[0]! + t[0], p[1]! + t[1], p[2]! + t[2]];
    out.set(name, w);
    return w;
  };
  for (const n of model.nodes) at(n.name);
  return out;
}

describe("refused files keep the primitive model", () => {
  const hero = files.hero!;

  function load(bytes: Uint8Array) {
    const warn = vi.fn<(m: string) => void>();
    const set = loadModelSet({ hero: bytes }, "on", warn);
    return { set, warn };
  }

  test("a node moved off the contract: one warning naming the file and the problem, no hero model", () => {
    const { json, bin } = splitGlb(hero);
    const nodes = json.nodes as { name: string; translation?: number[] }[];
    nodes.find((n) => n.name === "elR")!.translation = [0, -0.4, 0];
    const { set, warn } = load(joinGlb(json, bin));
    expect(set.get("hero")).toBeUndefined();
    expect(set.status.find((s) => s.id === "hero")?.status).toBe("failed");
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]![0]).toMatch(/hero\.glb.*elR: translation/);
  });

  const hostile: [string, () => Uint8Array][] = [
    ["truncated", () => hero.slice(0, hero.length >> 1)],
    ["not a glb", () => new TextEncoder().encode("hello, this is not a model at all")],
    ["an accessor past the end of its data", () => {
      const { json, bin } = splitGlb(hero);
      const acc = json.accessors as { count: number }[];
      acc[0]!.count = 1_000_000;
      return joinGlb(json, bin);
    }],
    ["an index past the vertices", () => {
      const { json, bin } = splitGlb(hero);
      const g = parseGlb(hero);
      const prim = g.json.meshes![0]!.primitives![0]!;
      const view = (json.bufferViews as { byteOffset?: number }[])[(json.accessors as { bufferView: number }[])[prim.indices!]!.bufferView]!;
      new DataView(bin.buffer, bin.byteOffset).setUint16(view.byteOffset ?? 0, 60000, true);
      return joinGlb(json, bin);
    }],
    ["a NaN vertex", () => {
      const { json, bin } = splitGlb(hero);
      const g = parseGlb(hero);
      const prim = g.json.meshes![0]!.primitives![0]!;
      const view = (json.bufferViews as { byteOffset?: number }[])[(json.accessors as { bufferView: number }[])[prim.attributes!.POSITION!]!.bufferView]!;
      new DataView(bin.buffer, bin.byteOffset).setFloat32(view.byteOffset ?? 0, NaN, true);
      return joinGlb(json, bin);
    }],
    ["an external buffer", () => {
      const { json, bin } = splitGlb(hero);
      (json.buffers as { uri?: string }[])[0]!.uri = "https://example.com/steal.bin";
      return joinGlb(json, bin);
    }],
    ["a node cycle", () => {
      const { json, bin } = splitGlb(hero);
      const nodes = json.nodes as { name: string; children?: number[] }[];
      const knR = nodes.findIndex((n) => n.name === "knR"), hipR = nodes.findIndex((n) => n.name === "hipR");
      (nodes[knR]!.children ??= []).push(hipR);
      return joinGlb(json, bin);
    }],
    ["oversized", () => new Uint8Array(MAX_MODEL_BYTES + 1)],
  ];
  for (const [name, make] of hostile) {
    test(`${name}: refused with one warning, never a throw`, () => {
      const { set, warn } = load(make());
      expect(set.get("hero")).toBeUndefined();
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0]![0]).toMatch(/^\[models\] hero\.glb does not fit the model contract/);
    });
  }

  test("reading an accessor checks its bounds", () => {
    const g = parseGlb(hero);
    const acc = g.json.accessors![0]!;
    acc.count += 1;
    expect(() => readAccessor(g, 0, "VEC3")).toThrow(/past its bufferView/);
    expect(() => readAccessor(g, 0, "VEC3", 10)).toThrow(/out of range/);
  });

  test("millions of vertices from a few bytes (a data-less accessor) are refused before anything is allocated", () => {
    const { json, bin } = splitGlb(hero);
    const g = parseGlb(hero);
    const prim = g.json.meshes![0]!.primitives![0]!;
    const acc = json.accessors as { bufferView?: number; count: number }[];
    for (const k of [prim.attributes!.POSITION!, prim.attributes!.NORMAL!]) {
      delete acc[k]!.bufferView;
      acc[k]!.count = 3_000_000;
    }
    const { warn } = load(joinGlb(json, bin));
    expect(warn.mock.calls[0]![0]).toMatch(/count 3000000 is out of range/);
  });
});

describe("the fixtures in a real View", () => {
  let h: Awaited<ReturnType<typeof headlessWorld>>;
  let world: World;
  let stage: Stage;
  let view: View;
  const draw = () => view.render(0, 1 / 60, { dx: 0, dy: 0 }, world.drainEvents());
  const heroRig = () => view["hero"] as HeroRig;
  const named = (name: string) => stage.scene.meshes.filter((m) => m.name === name && m.isEnabled());
  const hasAncestor = (m: TransformNode, a: TransformNode) => {
    for (let n = m.parent as TransformNode | null; n; n = n.parent as TransformNode | null) if (n === a) return true;
    return false;
  };

  beforeAll(async () => {
    h = await headlessWorld(1);
    world = h.world;
    stage = new Stage(new NullEngine() as never);
    stage.models = models;
    view = new View(stage, world, "plaza", { ...DEFAULT_SETTINGS });
    draw();
  });
  afterAll(() => {
    stage.scene.dispose();
    stage.engine.dispose();
    h.dispose();
  });

  test("the hero is built from hero.glb under the game's own joints (no primitive body)", () => {
    const rig = heroRig();
    const J = rig["j"] as Record<string, TransformNode>;
    expect(stage.scene.getMeshByName("chest")).toBeNull();
    expect(stage.scene.getMeshByName("skull")).toBeNull();
    for (const [contract, game] of [["torso", J.torso], ["head", J.head], ["elR", J.elR], ["wrR", J.wrR], ["wrL", rig["handL"]], ["knL", J.knL], ["tailR", rig["tails"].R]] as [string, TransformNode][]) {
      const mine = stage.scene.meshes.filter((m) => m.name.startsWith(`hero_${contract}_`) && !m.name.endsWith("Ghost"));
      expect(mine.length, contract).toBeGreaterThan(0);
      for (const m of mine) expect(m.parent, `${m.name} parent`).toBe(game);
    }
    // the face decals carry no ink outline; the body does
    expect(named("hero_head_heroIris")[0]?.renderOutline).toBeFalsy();
    expect(named("hero_head_heroSkin")[0]?.renderOutline).toBe(true);
  });

  test("the right fist follows the pose: a blade swing moves it, and it stays on the wrist joint", () => {
    const fist = named("hero_wrR_heroSuit")[0] as Mesh;
    const wrist = (heroRig()["j"] as Record<string, TransformNode>).wrR!;
    const at = () => {
      fist.computeWorldMatrix(true);
      return fist.getBoundingInfo().boundingBox.centerWorld.clone();
    };
    for (let i = 0; i < 20; i++) { h.idle(1); draw(); }
    const idle = at();
    h.run([{ at: 0, tap: ["attack"] }], 7);
    draw();
    const swing = at();
    expect(Vector3.Distance(idle, swing), "the fist moved with blade.s1").toBeGreaterThan(0.15);
    // the mesh adds nothing of its own: its world matrix is the wrist joint's
    wrist.computeWorldMatrix(true);
    expect(fist.getWorldMatrix().asArray().map((v) => +v.toFixed(5))).toEqual(wrist.getWorldMatrix().asArray().map((v) => +v.toFixed(5)));
  });

  test("weapons hang from the right hand: sword, gauntlets, pistols and the two-handed guns", () => {
    const rig = heroRig();
    const J = rig["j"] as Record<string, TransformNode>;
    const byName = (n: string) => stage.scene.meshes.filter((m) => m.name === n);
    for (const n of ["sword_metal", "gauntletR_darkMetal", "pistolR_darkMetal", "shotgun_darkMetal", "rocket_darkMetal", "spread_darkMetal", "whipHandle_leather", "heroScythe_metal"]) {
      const list = byName(n);
      expect(list.length, n).toBeGreaterThan(0);
      expect(hasAncestor(list[0]!, J.wrR!), `${n} under the right hand`).toBe(true);
    }
    expect(hasAncestor(byName("pistolL_darkMetal")[0]!, rig["handL"] as TransformNode)).toBe(true);
    expect(hasAncestor(byName("gauntletL_darkMetal")[0]!, rig["handL"] as TransformNode)).toBe(true);
    // the scabbard rides the back, the thrown copies are the file's sword too
    expect(byName("scabbard_leather").length).toBe(1);
    expect(byName("tSword0_metal").length).toBe(1);
    // no primitive weapon left anywhere
    for (const n of ["blade", "gFist", "pSlide", "sgReceiver", "rkTube", "spBody", "whipGripM", "heroScytheShaft", "tBlade", "sheath"]) expect(stage.scene.getMeshByName(n), n).toBeNull();
  });

  test("the left pistol is the right one mirrored (its sight nub on the outer, left side)", () => {
    const nubX = (name: string) => {
      const m = stage.scene.meshes.find((x) => x.name === name)!;
      const p = m.getVerticesData("position")!;
      let lo = Infinity, hi = -Infinity;
      for (let i = 0; i < p.length; i += 3) { lo = Math.min(lo, p[i]!); hi = Math.max(hi, p[i]!); }
      return lo + hi; // the metal parts' x centre: the nub pulls it outward
    };
    expect(nubX("pistolR_metal")).toBeGreaterThan(0);
    expect(nubX("pistolL_metal")).toBeLessThan(0);
  });

  test("enemies and the dummy come from their files; enemy skins stay one thin-instanced mesh per kind part", () => {
    for (const kind of ["imp", "wisp", "brute", "gunner"] as const) world.spawn(kind, 2, { x: 0, z: 2 });
    draw();
    stage.scene.render(); // the thin buffers are written before each render of the scene
    expect(stage.scene.meshes.some((m) => m instanceof InstancedMesh && m.isEnabled())).toBe(false);
    for (const node of ["impBody", "impArmR", "wispCore", "wispHandL", "bruteShield", "bruteLegR", "gunElR", "gunKneeL"]) {
      const mine = stage.scene.meshes.filter((m) => m.name === node + "Src" && m.isEnabled()) as Mesh[];
      expect(mine.length, `${node}: one mesh`).toBe(1);
      expect(mine[0]!.thinInstanceCount, node).toBeGreaterThanOrEqual(2);
    }
    // glow parts stay per rig (telegraphs): the imp's eyes use its own emissive material
    // (an idle rig draws them through the kind's shared copy, PERF-020: the rig's own mesh is disabled meanwhile)
    const eyes = stage.scene.meshes.filter((m) => m.name === "impEyes_glow" && m.parent?.isEnabled());
    expect(eyes.length).toBeGreaterThanOrEqual(2);
    expect(new Set(eyes.map((m) => m.material)).size).toBe(eyes.length);
    const shared = stage.scene.meshes.filter((m) => m.name === "impEyes_glowShared") as Mesh[];
    expect(shared.length).toBe(1);
    expect(shared[0]!.thinInstanceCount + eyes.filter((m) => m.isEnabled()).length).toBe(eyes.length);
    // no primitive enemy parts
    for (const n of ["impTorso", "wispShell", "bruteChest", "gunChest"]) expect(stage.scene.meshes.some((m) => m.name === n + "Src"), n).toBe(false);
    expect(stage.scene.meshes.some((m) => m.name === "dummy_wood" && m.isEnabled())).toBe(true);
    expect(stage.scene.getMeshByName("post")).toBeNull();
    world.clearEnemies();
    draw();
  });

  test("a look switch rebuilds everything from the same model data", () => {
    view.setLook("neon");
    draw();
    expect(named("hero_wrR_heroSuit").length).toBe(1);
    expect(stage.scene.getMeshByName("chest")).toBeNull();
    view.setLook("plaza");
    draw();
  });
});

describe("no files: the primitives", () => {
  test("an empty model set builds the built-in hero", async () => {
    const hh = await headlessWorld(1);
    const st = new Stage(new NullEngine() as never);
    st.models = loadModelSet({}, "off") as ModelSet;
    const v = new View(st, hh.world, "plaza", { ...DEFAULT_SETTINGS });
    v.render(0, 1 / 60, { dx: 0, dy: 0 }, hh.world.drainEvents());
    expect(st.scene.getMeshByName("chest")).not.toBeNull();
    expect(st.scene.meshes.some((m: AbstractMesh) => m.name.startsWith("hero_"))).toBe(false);
    st.scene.dispose();
    st.engine.dispose();
    hh.dispose();
  });
});
