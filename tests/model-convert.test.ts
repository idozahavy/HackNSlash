import { describe, expect, it } from "vitest";
import { loadContract } from "../tools/lib/modelContract.mjs";
import { parseArgs } from "../tools/model-convert/args.mjs";
import { hexToLinear, hexToOklab, labDistance, linearToOklab, nearest, parseColorMap } from "../tools/model-convert/colors.mjs";
import { BUDGET_SHARE, buildPlan, meshNodes, resolvePoint, worldPositions } from "../tools/model-convert/plan.mjs";
import { mirror } from "../tools/model-convert/rules.mjs";

/**
 * The pure-JS half of npm run model-convert (design/models/README.md, "From an image-to-3D tool"): the command
 * line, the colour maths and --colors map, and the plan the Blender step runs on (contract + tools/model-convert/
 * rules.mjs). The geometry itself runs in Blender and is covered by `npm run model-convert -- --selftest`.
 */

const contract = loadContract();
const model = (id: string) => contract.models.find((m) => m.id === id)!;
const io = { input: "in.glb", output: "out.glb", report: "report.json", workDir: "work" };
const plan = (id: string, options: Parameters<typeof buildPlan>[3] = {}) => buildPlan(contract, id, io, options);

describe("model-convert command line", () => {
  it("reads a conversion", () => {
    const a = parseArgs(["--id", "hero", "--in", "C:/x/hero_meshy.GLB", "--facing", "-z", "--pose", "T", "--preview"]);
    expect(a).toMatchObject({ mode: "convert", id: "hero", input: "C:/x/hero_meshy.GLB", facing: "-z", pose: "t", preview: true, up: "auto", output: null });
  });

  it("reads the selftest and its cases", () => {
    expect(parseArgs(["--selftest"])).toMatchObject({ mode: "selftest", cases: [] });
    expect(parseArgs(["--selftest", "hero", "scythe", "--preview"])).toMatchObject({ mode: "selftest", cases: ["hero", "scythe"], preview: true });
  });

  it("refuses what it cannot do, with the reason", () => {
    expect(() => parseArgs(["--in", "a.glb"])).toThrow(/--id/);
    expect(() => parseArgs(["--id", "hero"])).toThrow(/--in/);
    expect(() => parseArgs(["--id", "hero", "--in", "a.blend"])).toThrow(/unsupported format/);
    expect(() => parseArgs(["--id", "hero", "--in", "a.glb", "--out", "b.gltf"])).toThrow(/\.glb/);
    expect(() => parseArgs(["--id", "hero", "--in", "a.glb", "--facing", "front"])).toThrow(/--facing/);
    expect(() => parseArgs(["--id", "hero", "--in", "a.glb", "--facing", "+y"])).toThrow(/--up/);
    expect(() => parseArgs(["--id", "hero", "--in", "a.glb", "--up", "+z", "--facing", "-z"])).toThrow(/different axes/);
    expect(() => parseArgs(["--id", "hero", "--in", "a.glb", "--pose", "x"])).toThrow(/--pose/);
    expect(() => parseArgs(["--id", "hero", "--in", "a.glb", "--frobnicate"])).toThrow(/unknown argument/);
    expect(() => parseArgs(["--id", "hero", "--in"])).toThrow(/needs a value/);
    expect(() => parseArgs(["--id", "../hero", "--in", "a.glb"])).toThrow(/not a model id/);
  });
});

describe("model-convert colours", () => {
  it("converts sRGB hex to linear and to OKLab", () => {
    expect(hexToLinear("#ffffff")).toEqual([1, 1, 1]);
    expect(hexToLinear("#000000")).toEqual([0, 0, 0]);
    const white = linearToOklab([1, 1, 1]);
    expect(white[0]).toBeCloseTo(1, 4);
    expect(Math.abs(white[1]) + Math.abs(white[2])).toBeLessThan(1e-4);
    // Ottosson's reference value for sRGB red
    const red = hexToOklab("#ff0000");
    expect(red[0]).toBeCloseTo(0.628, 3);
    expect(red[1]).toBeCloseTo(0.2249, 3);
    expect(red[2]).toBeCloseTo(0.1258, 3);
    expect(() => hexToLinear("red")).toThrow(/#rrggbb/);
  });

  it("maps every contract colour to its own material (or one with the same colour)", () => {
    for (const m of contract.models) {
      const refs = m.materials.map((x) => ({ name: x.name, labs: [hexToOklab(x.color)] }));
      for (const mat of m.materials) {
        const hit = nearest(hexToOklab(mat.color), refs);
        expect(hit.distance).toBeLessThan(1e-9);
        expect(m.materials.find((x) => x.name === hit.name)!.color.toLowerCase()).toBe(mat.color.toLowerCase());
      }
    }
  });

  it("tells materials that share a colour apart by where they may appear (allow lists or zones)", () => {
    for (const m of contract.models) {
      const p = plan(m.id, m.id === "blade" ? { node: "sword" } : m.id === "gauntlets" ? { node: "gauntletR" } : {});
      const nodes = meshNodes(m);
      const where = (name: string) => p.rules.allow[name] ?? nodes;
      for (const a of m.materials) for (const b of m.materials) {
        if (a.name >= b.name || labDistance(hexToOklab(a.color), hexToOklab(b.color)) > 0.02) continue;
        if (p.rules.zones[a.name] || p.rules.zones[b.name]) continue; // told apart by place on the node
        const shared = where(a.name).filter((n) => where(b.name).includes(n));
        expect(shared, `${m.id}: ${a.name} and ${b.name} share a colour and a node`).toEqual([]);
      }
    }
  });

  it("validates a --colors map against the model", () => {
    const hero = model("hero");
    const nodes = meshNodes(hero);
    const map = parseColorMap({
      palette: { heroCoat: ["#2b3d7a", "#35498a"], heroInk: "#15131c" },
      remap: [{ to: "heroInk", from: "heroSuit", nodes: ["head"] }, { to: "heroGlow", near: "#ff40a0" }, { to: "heroEyeWhite", box: { min: [-0.1, 1.77, 0.08], max: [0.1, 1.84, 0.2] } }],
      allow: { heroGlow: ["elR", "elL"] },
    }, hero, nodes);
    expect(map.palette.heroCoat).toHaveLength(2);
    expect(map.remap[0]).toMatchObject({ to: "heroInk", from: ["heroSuit"], nodes: ["head"] });
    expect(map.remap[1]!.within).toBe(0.08);
    expect(map.allow.heroGlow).toEqual(["elR", "elL"]);
    const bad = (json: unknown) => () => parseColorMap(json, hero, nodes);
    expect(bad([])).toThrow(/JSON object/);
    expect(bad({ pallete: {} })).toThrow(/unknown key/);
    expect(bad({ palette: { heroCape: "#000000" } })).toThrow(/not a material/);
    expect(bad({ palette: { heroCoat: "blue" } })).toThrow(/#rrggbb/);
    expect(bad({ remap: [{ to: "heroInk", nodes: ["hero"] }] })).toThrow(/holds geometry/);
    expect(bad({ remap: [{ to: "heroInk" }] })).toThrow(/at least one condition/);
    expect(bad({ remap: [{ to: "heroInk", from: "heroSuit", within: 0.1 }] })).toThrow(/needs "near"/);
    expect(bad({ remap: [{ to: "heroInk", near: "#000000", within: 3 }] })).toThrow(/within/);
    expect(bad({ remap: [{ to: "heroInk", box: { min: [0, 1, 0], max: [0, 0, 0] } }] })).toThrow(/min <= max/);
    expect(bad({ allow: { heroGlow: [] } })).toThrow(/list of node names/);
  });
});

describe("model-convert plan", () => {
  it("builds a plan for every contract model", () => {
    for (const m of contract.models) {
      const multiRoot = m.id === "blade" || m.id === "gauntlets";
      if (multiRoot) expect(() => plan(m.id)).toThrow(/--node/);
      const p = plan(m.id, multiRoot ? { node: m.nodes.find((n) => n.parent === null)!.name } : {});
      expect(p.triangles.target).toBe(Math.max(Math.floor(m.maxTriangles * BUDGET_SHARE), m.minTriangles ?? 0));
      expect(p.triangles.target).toBeLessThanOrEqual(m.maxTriangles);
      expect(p.nodes.map((n) => n.name)).toEqual(m.nodes.map((n) => n.name));
      if (p.front) expect(m.materials.map((x) => x.name)).toContain(p.front);
      if (p.rules.orient === "upright") {
        expect(p.rules.fit, m.id).not.toBeNull();
        const fit = p.rules.fit!;
        expect(fit.topY).toBeGreaterThanOrEqual(m.bounds.maxY[0]);
        expect(fit.topY).toBeLessThanOrEqual(m.bounds.maxY[1]);
        expect(fit.soleY).toBeGreaterThanOrEqual(m.bounds.minY[0]);
        expect(fit.soleY).toBeLessThanOrEqual(m.bounds.minY[1]);
      }
      // a multi-part character: every node that holds geometry has a region to score faces against
      if (p.rules.orient === "upright" && meshNodes(m).length > 1) {
        for (const n of meshNodes(m)) expect(p.rules.regions[n], `${m.id}.${n}`).toBeDefined();
      }
    }
  });

  it("mirrors right-side rules into left-side ones", () => {
    const names = { shR: "shL", elR: "elL" };
    const right = { node: "shR", pivot: ["elR", [-0.1, 0.2, 0.3]], seg: ["shR", [-0.29, 1.58, 0]], normal: [-1, 0, 0], box: [[-0.3, 0, -1], [-0.1, 1, 1]], side: -1, r: [0.1, 0.2] };
    const left = mirror(right, names);
    expect(left).toEqual({ node: "shL", pivot: ["elL", [0.1, 0.2, 0.3]], seg: ["shL", [0.29, 1.58, 0]], normal: [1, 0, 0], box: [[0.1, 0, -1], [0.3, 1, 1]], side: 1, r: [0.1, 0.2] });
    expect(mirror(left, { shL: "shR", elL: "elR" })).toEqual(right);
  });

  it("puts the hero's limb chains on the contract joints, left mirroring right", () => {
    const p = plan("hero");
    const chain = (n: string) => p.rules.chains.find((c) => c.name === n)!;
    const world = worldPositions(model("hero"));
    expect(chain("armR").links.map((l) => l.node)).toEqual(["shR", "elR"]);
    expect(chain("armR").links[1]!.carry).toEqual(["wrR"]);
    expect(chain("armR").links[0]!.pivot).toEqual(world.get("shR"));
    expect(chain("armL").links[0]!.pivot).toEqual(world.get("shL"));
    expect(chain("armR").side).toBe(-1);
    expect(chain("armL").side).toBe(1);
    expect(chain("armR").root).toMatchObject({ kind: "lateral", a: "torso", b: "shR" });
    expect((chain("armR").root.x as number) * (chain("armL").root.x as number)).toBeLessThan(0);
    for (const c of p.rules.chains) {
      for (const l of c.links) expect(l.template[0]).toEqual(l.pivot);
    }
  });

  it("refuses rules that name nodes the contract does not have", () => {
    const world = worldPositions(model("hero"));
    expect(resolvePoint("elR", world)).toEqual(world.get("elR"));
    expect(resolvePoint(["wrR", [0, 0.1, 0]], world)[1]).toBeCloseTo(world.get("wrR")![1] + 0.1, 9);
    expect(() => resolvePoint("elbowR", world)).toThrow(/unknown node/);
    expect(() => resolvePoint([0, 1], world)).toThrow(/bad point/);
  });

  it("carries the --colors map into the plan", () => {
    const hero = model("hero");
    const colors = parseColorMap({ palette: { heroCoat: "#2b3d7a" }, allow: { heroGlow: ["elR", "elL"] }, remap: [{ to: "heroInk", from: "heroSuit", nodes: ["head"] }] }, hero, meshNodes(hero));
    const p = plan("hero", { colors });
    expect(p.materials.find((m) => m.name === "heroCoat")!.extra).toHaveLength(1);
    expect(p.rules.allow.heroGlow).toEqual(["elR", "elL"]);
    expect(p.remap).toHaveLength(1);
    expect(() => plan("hero", { node: "hero" })).toThrow(/--node is for weapons/);
  });
});
