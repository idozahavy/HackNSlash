/**
 * Builds the conversion plan for npm run model-convert: one JSON document that tells the Blender step
 * (tools/model-convert/py/convert.py) everything about the target model (contract nodes in world space,
 * materials with their linear / OKLab colours, triangle budget, size box) and how to cut it (the resolved
 * rules of rules.mjs: every point in world coordinates). Pure (no file access): the CLI does the I/O.
 */
import { FRONT } from "../../src/view/models/modelCheck.mjs";
import { hexToLinear, linearToOklab } from "./colors.mjs";
import { RULES } from "./rules.mjs";

/** Share of maxTriangles the output aims for (never under minTriangles). */
export const BUDGET_SHARE = 0.9;

const isAnchor = (m, n) => /^Nothing\b/.test(n.holds) && !m.nodes.some((c) => c.parent === n.name);

/** World position of every contract node (translation-only nodes: the sum down the chain). */
export function worldPositions(model) {
  const byName = new Map(model.nodes.map((n) => [n.name, n]));
  const out = new Map();
  const walk = (name, depth = 0) => {
    if (out.has(name)) return out.get(name);
    const n = byName.get(name);
    if (!n || depth > model.nodes.length) throw new Error(`${model.id}: bad node ${name}`);
    const p = n.parent ? walk(n.parent, depth + 1) : [0, 0, 0];
    const w = [p[0] + n.t[0], p[1] + n.t[1], p[2] + n.t[2]];
    out.set(name, w);
    return w;
  };
  for (const n of model.nodes) walk(n.name);
  return out;
}

/** Nodes that may hold geometry (not "Nothing", not an anchor). */
export function meshNodes(model) {
  return model.nodes.filter((n) => !/^Nothing\b/.test(n.holds)).map((n) => n.name);
}

/**
 * Turns every point in a rules spec into world coordinates: "node" -> its position, [node, [dx,dy,dz]] -> position
 * + offset, [x,y,z] stays. Throws on an unknown node (a rules typo must not reach Blender).
 */
export function resolvePoint(p, world, where = "") {
  if (typeof p === "string") {
    const w = world.get(p);
    if (!w) throw new Error(`rules ${where}: unknown node "${p}"`);
    return [...w];
  }
  if (Array.isArray(p) && typeof p[0] === "string") {
    const w = resolvePoint(p[0], world, where);
    return [w[0] + p[1][0], w[1] + p[1][1], w[2] + p[1][2]];
  }
  if (Array.isArray(p) && p.length === 3 && p.every(Number.isFinite)) return [...p];
  throw new Error(`rules ${where}: bad point ${JSON.stringify(p)}`);
}

function resolvePrim(p, world, where) {
  if (p.seg) {
    const r = Array.isArray(p.r) ? p.r : [p.r, p.r];
    const out = { kind: "seg", pts: p.seg.map((q) => resolvePoint(q, world, where)), r, end: p.end ?? Math.min(...r) };
    if (p.hollow !== undefined) out.hollow = p.hollow;
    return out;
  }
  if (p.ell) return { kind: "ell", c: resolvePoint(p.ell, world, where), r: [...p.r] };
  if (p.box) return { kind: "box", min: [...p.box[0]], max: [...p.box[1]], pad: p.pad ?? 0.05, inside: p.inside ?? 0.8 };
  if (p.ring) return { kind: "ring", c: resolvePoint(p.ring, world, where), R: p.R, r: p.r };
  throw new Error(`rules ${where}: unknown primitive ${JSON.stringify(p)}`);
}

function resolveRegion(g, world, where) {
  if (!g) return null;
  if (g.sphere) return { kind: "sphere", c: resolvePoint(g.sphere.c, world, where), r: g.sphere.r };
  if (g.cyl) return { kind: "cyl", c: [...g.cyl.c], r: g.cyl.r, y: [...g.cyl.y] };
  if (g.box) return { kind: "box", min: [...g.box[0]], max: [...g.box[1]] };
  throw new Error(`rules ${where}: unknown region ${JSON.stringify(g)}`);
}

const unit = (v) => {
  const l = Math.hypot(...v);
  if (!(l > 0)) throw new Error(`zero vector ${JSON.stringify(v)}`);
  return v.map((x) => x / l);
};

/** Resolves the model's rules against its contract entry; validates every node and material name used. */
export function resolveRules(model) {
  const rules = RULES[model.id];
  if (!rules) throw new Error(`no conversion rules for ${model.id}`);
  const world = worldPositions(model);
  const holders = new Set(meshNodes(model));
  const mats = new Set(model.materials.map((m) => m.name));
  const node = (n, where) => {
    if (!holders.has(n)) throw new Error(`rules ${model.id} ${where}: "${n}" is not a node that holds geometry`);
    return n;
  };
  const mat = (m, where) => {
    if (!mats.has(m)) throw new Error(`rules ${model.id} ${where}: "${m}" is not a material of ${model.id}`);
    return m;
  };
  const out = { orient: rules.orient, fit: rules.fit ?? null, regions: {}, materialNodes: [], only: {}, bias: [], chains: [], cuts: [], allow: {}, caps: rules.caps ?? {} };
  for (const [n, list] of Object.entries(rules.only ?? {})) out.only[node(n, "only")] = list.map((m) => mat(m, `only.${n}`));
  for (const [n, prims] of Object.entries(rules.regions ?? {})) {
    out.regions[node(n, "regions")] = prims.map((p, i) => resolvePrim(p, world, `${model.id}.regions.${n}[${i}]`));
  }
  if (rules.orient === "upright" && holders.size > 1) {
    for (const n of holders) if (!out.regions[n]) throw new Error(`rules ${model.id}: node ${n} holds geometry but has no region`);
  }
  for (const r of rules.materialNodes ?? []) {
    out.materialNodes.push({ materials: r.materials.map((m) => mat(m, "materialNodes")), node: node(r.node, "materialNodes"), region: resolveRegion(r.region, world, "materialNodes"), minRadius: r.minRadius ?? 0 });
  }
  for (const b of rules.bias ?? []) {
    out.bias.push({ materials: b.materials.map((m) => mat(m, "bias")), box: b.box ?? null, prefer: node(b.prefer, "bias"), weight: b.weight });
  }
  for (const c of rules.chains ?? []) {
    const where = `${model.id}.chains.${c.name}`;
    const links = c.links.map((l, i) => {
      const pivot = resolvePoint(l.pivot, world, where);
      const template = l.template.map((p) => resolvePoint(p, world, where));
      return { node: node(l.node, where), carry: (l.carry ?? []).map((n) => node(n, where)), pivot, template, stations: [...l.stations], r: l.r, index: i };
    });
    let root;
    if (c.root.kind === "lateral") root = { kind: "lateral", x: c.root.x, y: [...c.root.y], dome: c.root.dome ?? 0.35, a: parentOfChainRoot(model, links[0].node), b: links[0].node };
    else root = { kind: "joint", a: node(c.root.a, where), b: node(c.root.b, where), labels: (c.root.labels ?? [c.root.a, c.root.b]).map((n) => node(n, where)), point: resolvePoint(c.root.point, world, where), normal: unit(c.root.normal), radius: c.root.radius, dome: c.root.dome ?? 0.4, linkA: -1, linkB: 0 };
    const joints = (c.joints ?? []).map((j) => ({ a: node(j.a, where), b: node(j.b, where), labels: [j.a, j.b], point: resolvePoint(j.point, world, where), normal: unit(j.normal), linkA: j.linkA, linkB: j.linkB, radius: j.radius, tube: j.tube ?? null, dome: j.dome ?? 0.5 }));
    out.chains.push({ name: c.name, side: c.side, abduct: [...c.abduct], flex: [...c.flex], root, links, joints });
  }
  for (const c of rules.cuts ?? []) {
    out.cuts.push({ a: node(c.a, "cuts"), b: node(c.b, "cuts"), labels: [c.a, c.b], point: resolvePoint(c.point, world, `${model.id}.cuts`), normal: unit(c.normal), region: resolveRegion(c.region, world, `${model.id}.cuts`), dome: c.dome ?? 0.5 });
  }
  for (const [m, list] of Object.entries(rules.allow ?? {})) {
    mat(m, "allow");
    out.allow[m] = Array.isArray(list) ? list.map((n) => node(n, `allow.${m}`)) : [...holders].filter((n) => !list.not.map((x) => node(x, `allow.${m}`)).includes(n));
  }
  out.zones = {};
  for (const [m, z] of Object.entries(rules.zones ?? {})) {
    mat(m, "zones");
    const inside = z.inside !== undefined;
    out.zones[m] = { inside, region: resolveRegion(inside ? z.inside : z.outside, world, `${model.id}.zones.${m}`) };
  }
  for (const [n, how] of Object.entries(out.caps)) {
    node(n, "caps");
    if (how !== "inset") throw new Error(`rules ${model.id} caps.${n}: only "inset"`);
  }
  return out;
}

function parentOfChainRoot(model, nodeName) {
  return model.nodes.find((n) => n.name === nodeName)?.parent ?? null;
}

/**
 * @param {object} contract design/models/contract.json
 * @param {string} id model id
 * @param {object} io { input, output, report, workDir, reference (v1 file for weapons) | null, existing (current output file) | null }
 * @param {object} options { facing, up, pose, node, debug, colors (parsed --colors map) }
 */
export function buildPlan(contract, id, io, options) {
  const model = contract.models.find((m) => m.id === id);
  if (!model) throw new Error(`unknown model "${id}" (${contract.models.map((m) => m.id).join(", ")})`);
  const world = worldPositions(model);
  const rules = resolveRules(model);
  const holders = meshNodes(model);
  const roots = model.nodes.filter((n) => n.parent === null).map((n) => n.name);
  const partRoots = roots.filter((r) => holders.includes(r));
  const colors = options.colors ?? { palette: {}, remap: [], allow: {} };
  if (options.node) {
    if (rules.orient !== "reference" || !partRoots.includes(options.node)) {
      throw new Error(`--node is for weapons with several root parts (blade: sword / scabbard, gauntlets: gauntletR / gauntletL); ${id} has ${partRoots.join(", ")}`);
    }
  } else if (partRoots.length > 1) {
    throw new Error(`${id} has ${partRoots.length} root parts (${partRoots.join(", ")}): convert each from its own input with --node <name>; the other part is kept from the current ${model.file}`);
  }
  const finishes = contract.finishes;
  const materials = model.materials.map((m) => {
    const linear = hexToLinear(m.color);
    const f = finishes[m.finish];
    return {
      name: m.name, hex: m.color, linear, oklab: linearToOklab(linear), extra: colors.palette[m.name] ?? [],
      finish: m.finish, metallic: f.metallic, roughness: f.roughness, emissive: !!f.emissive,
    };
  });
  const allow = { ...rules.allow, ...colors.allow };
  const target = Math.floor(model.maxTriangles * BUDGET_SHARE);
  return {
    version: 1,
    id,
    kind: model.kind,
    input: io.input,
    output: io.output,
    report: io.report,
    workDir: io.workDir,
    reference: io.reference ?? null,
    existing: io.existing ?? null,
    options: { facing: options.facing ?? "auto", up: options.up ?? "auto", pose: options.pose ?? "auto", node: options.node ?? null, debug: !!options.debug, seed: 1 },
    triangles: { min: model.minTriangles ?? 0, max: model.maxTriangles, target: Math.max(target, model.minTriangles ?? 0) },
    bounds: model.bounds,
    tolerance: contract.tolerance.position,
    nodes: model.nodes.map((n) => ({ name: n.name, parent: n.parent, t: [...n.t], world: world.get(n.name), mesh: holders.includes(n.name), anchor: isAnchor(model, n) })),
    materials,
    front: FRONT[id] ?? null,
    rules: { ...rules, allow },
    remap: colors.remap,
  };
}
