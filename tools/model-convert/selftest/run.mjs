/**
 * npm run model-convert -- --selftest [hero | imp | scythe | all | <case> ...]
 *
 * Checks the converter without a real image-to-3D file: each case builds a synthetic "image-to-3D-like" input
 * from an approved v1 model (selftest/make_input.py: parts posed into a T- or A-pose, joined into ONE over-dense
 * mesh (the "fused" case also voxel-remeshed into one surface), colours baked per texel into a texture or vertex
 * colours, rotated / scaled / moved, exported as GLB or OBJ), converts it back with the real CLI path, and scores
 * the result against the v1 model (selftest/evaluate.py). Pass: model-check PASS, triangles within the budget, >= 95% of faces on their original
 * joint, >= 95% on their original material, arms back within 5 degrees of the rest pose.
 * Files: qa/model-convert/<case>/ (input, output, previews, report); a summary in qa/model-convert/selftest.json.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadContract, root } from "../../lib/modelContract.mjs";
import { findBlender, runBlender } from "../blender.mjs";
import { V1_DIR, convert } from "../cli.mjs";
import { buildPlan } from "../plan.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(root, "qa", "model-convert");

/**
 * Synthetic inputs: pose (degrees of outward raise per joint), colour source, format, density, an arbitrary
 * transform. The main cases join the v1 parts as they are (one mesh, over-dense); "fused" cases also
 * voxel-remesh them into one connected surface (touching parts melt together, as in a real tool's output).
 */
export const CASES = {
  "hero-t": { model: "hero", arms: { shR: 90, shL: 90 }, format: "glb", colours: "texture", subdivide: 2, texture: 2048, rotate: [0, 127, 0], scale: 0.53, offset: [0.3, 0.1, -0.2] },
  "hero-a": { model: "hero", arms: { shR: 45, shL: 45 }, legs: { hipR: 8, hipL: 8 }, format: "glb", colours: "texture", subdivide: 2, texture: 2048, rotate: [0, -90, 0], scale: 1.7, offset: [-1, 0, 2] },
  "imp-t": { model: "imp", arms: { impArmR: 90, impArmL: 90 }, format: "glb", colours: "texture", subdivide: 3, texture: 1024, rotate: [0, 180, 0], scale: 2.4, offset: [0, 0.5, 0] },
  "imp-a": { model: "imp", arms: { impArmR: 45, impArmL: 45 }, format: "obj", colours: "vertex", subdivide: 3, rotate: [0, 63, 0], scale: 0.8, offset: [0.2, 0, 0.1] },
  scythe: { model: "scythe", format: "glb", colours: "texture", subdivide: 3, texture: 1024, rotate: [35, 60, 110], scale: 0.4, offset: [0.5, 1, 0] },
  "hero-t-fused": { model: "hero", arms: { shR: 90, shL: 90 }, format: "glb", colours: "texture", remesh: 0.004, faces: 150000, texture: 2048, rotate: [0, 127, 0], scale: 0.53, offset: [0.3, 0.1, -0.2] },
  // every other model once (the rules for all 14): rest pose unless noted, arbitrary transforms
  "gunner-a": { model: "gunner", arms: { gunShR: 35, gunShL: 35 }, format: "glb", colours: "texture", subdivide: 2, texture: 1024, rotate: [0, 30, 0], scale: 1.1, offset: [0, 0, 0] },
  "brute-i": { model: "brute", format: "glb", colours: "texture", subdivide: 2, texture: 2048, rotate: [0, -120, 0], scale: 0.7, offset: [0, 0, 0] },
  "wisp-i": { model: "wisp", format: "glb", colours: "texture", subdivide: 2, texture: 1024, rotate: [0, 45, 0], scale: 1.3, offset: [0, 0, 0] },
  "dummy-i": { model: "dummy", format: "glb", colours: "texture", subdivide: 2, texture: 1024, rotate: [0, 90, 0], scale: 0.5, offset: [0, 0, 0] },
  "blade-sword": { model: "blade", only: "sword", node: "sword", format: "glb", colours: "texture", subdivide: 3, texture: 1024, rotate: [0, 0, 90], scale: 1.2, offset: [0, 0, 0] },
  "gauntlets-r": { model: "gauntlets", only: "gauntletR", node: "gauntletR", format: "glb", colours: "texture", subdivide: 3, texture: 1024, rotate: [30, 0, 0], scale: 2, offset: [0, 0, 0] },
  whip: { model: "whip", format: "glb", colours: "texture", subdivide: 3, texture: 1024, rotate: [80, 10, 0], scale: 3, offset: [0, 0, 0] },
  pistol: { model: "pistol", format: "glb", colours: "texture", subdivide: 3, texture: 1024, rotate: [0, 90, 90], scale: 2, offset: [0, 0, 0] },
  shotgun: { model: "shotgun", format: "glb", colours: "texture", subdivide: 3, texture: 1024, rotate: [90, 0, 30], scale: 0.9, offset: [0, 0, 0] },
  rocket: { model: "rocket", format: "glb", colours: "texture", subdivide: 3, texture: 1024, rotate: [0, 0, 90], scale: 1.5, offset: [0, 0, 0] },
  spread: { model: "spread", format: "glb", colours: "texture", subdivide: 3, texture: 1024, rotate: [45, 45, 0], scale: 0.6, offset: [0, 0, 0] },
};
const GROUPS = {
  hero: ["hero-t", "hero-a"], imp: ["imp-t", "imp-a"], scythe: ["scythe"],
  required: ["hero-t", "hero-a", "imp-t", "imp-a", "scythe"],
  others: ["gunner-a", "brute-i", "wisp-i", "dummy-i", "blade-sword", "gauntlets-r", "whip", "pistol", "shotgun", "rocket", "spread"],
  all: Object.keys(CASES),
};
export const PASS = { assigned: 95, colour: 95, armDeg: 5 };

function expand(names) {
  const out = [];
  for (const n of names.length ? names : ["required"]) {
    if (GROUPS[n]) out.push(...GROUPS[n]);
    else if (CASES[n]) out.push(n);
    else throw new Error(`--selftest ${n}: one of ${[...Object.keys(GROUPS), ...Object.keys(CASES)].join(", ")}`);
  }
  return [...new Set(out)];
}

async function runCase(name, exe, preview) {
  const c = CASES[name];
  const contract = loadContract();
  const model = contract.models.find((m) => m.id === c.model);
  const dir = path.join(OUT, name);
  mkdirSync(dir, { recursive: true });
  const t0 = Date.now();
  const input = path.join(dir, `input.${c.format}`);
  const spec = { ...c, src: path.join(V1_DIR, model.file), out: input };
  writeFileSync(path.join(dir, "input-spec.json"), JSON.stringify(spec, null, 2));
  const mk = await runBlender(exe, path.join(HERE, "make_input.py"), ["--spec", path.join(dir, "input-spec.json")], { quiet: true });
  if (mk.code !== 0 || !existsSync(input)) throw new Error(`${name}: making the input failed:\n  ${mk.tail.slice(-8).join("\n  ")}`);
  const res = await convert({ id: c.model, input, output: path.join(dir, model.file), facing: "auto", up: "auto", pose: "auto", colors: null, node: c.node ?? null, preview, keep: true, debug: true }, { quiet: true, blender: exe });
  const plan = buildPlan(contract, c.model, { input, output: "", report: "", workDir: "" }, { node: c.node ?? null });
  const chains = plan.rules.chains.filter((ch) => ch.name.startsWith("arm")).map((ch) => {
    const last = ch.links[ch.links.length - 1];
    return { name: ch.name, pivot: ch.links[0].pivot, nodes: [last.node, ...last.carry] };
  });
  const out = res.output ?? res.candidate;
  const work = res.workDir ?? dir;
  const evalSpec = {
    out, src: spec.src, caps: path.join(work, "caps.json"), input, truth: input.replace(/\.[a-z]+$/i, "_truth.npy"),
    transforms: path.join(work, "transforms.json"), chains, result: path.join(dir, "score.json"),
  };
  writeFileSync(path.join(dir, "eval-spec.json"), JSON.stringify(evalSpec, null, 2));
  const ev = await runBlender(exe, path.join(HERE, "evaluate.py"), ["--spec", path.join(dir, "eval-spec.json")], { quiet: true });
  if (ev.code !== 0) throw new Error(`${name}: scoring failed:\n  ${ev.tail.slice(-8).join("\n  ")}`);
  const score = JSON.parse(readFileSync(evalSpec.result, "utf8"));
  writeFileSync(path.join(dir, "report.json"), JSON.stringify(res.report, null, 2));
  const armErr = Math.max(0, ...Object.values(score.arms).map((a) => a.errorDeg));
  const tri = res.stats.triangles;
  const checks = {
    check: res.ok,
    budget: tri >= (model.minTriangles ?? 0) && tri <= model.maxTriangles,
    assigned: score.assigned >= PASS.assigned,
    colour: score.colour >= PASS.colour,
    arms: armErr <= PASS.armDeg,
  };
  return { name, model: c.model, pass: Object.values(checks).every(Boolean), checks, triangles: tri, failures: res.failures, score, armErr, seconds: Math.round((Date.now() - t0) / 1000), report: res.report, previews: res.previews, workDir: res.workDir };
}

export async function runSelftest(args) {
  let names;
  try {
    names = expand(args.cases);
  } catch (e) {
    console.error(e.message);
    return 2;
  }
  const exe = findBlender();
  mkdirSync(OUT, { recursive: true });
  console.log(`model-convert selftest: ${names.join(", ")} (about 1-2 min per case; Blender ${exe})`);
  const rows = [];
  for (const n of names) {
    try {
      const r = await runCase(n, exe, args.preview);
      rows.push(r);
      const s = r.score;
      console.log(`${r.pass ? "PASS" : "FAIL"}  ${n.padEnd(12)} check ${r.checks.check ? "PASS" : "FAIL"}  ${String(r.triangles).padStart(6)} tris  joints ${s.assigned.toFixed(1)}%  colours ${s.colour.toFixed(1)}%  arms ${r.armErr.toFixed(1)} deg  (rest overlap ${s.overlapAssigned.toFixed(1)}% / ${s.overlapColour.toFixed(1)}%, caps ${s.capFaces}, ${r.seconds}s)`);
      if (!r.pass) {
        for (const f of r.failures) console.log(`        - ${f}`);
        console.log(`        joint errors ${JSON.stringify(s.assignErrors)}`);
        console.log(`        colour errors ${JSON.stringify(s.colourErrors)}`);
        console.log(`        arms ${JSON.stringify(s.arms)}`);
      }
    } catch (e) {
      rows.push({ name: n, pass: false, error: e.message });
      console.log(`FAIL  ${n}: ${e.message}`);
    }
  }
  writeFileSync(path.join(OUT, "selftest.json"), JSON.stringify(rows.map(({ report, ...r }) => ({ ...r, orientation: report?.orientation, pose: report?.pose })), null, 2));
  const ok = rows.every((r) => r.pass);
  console.log(`\n${ok ? "ALL PASS" : "SOME FAILED"} (${rows.filter((r) => r.pass).length}/${rows.length}); details in ${path.relative(process.cwd(), OUT)}`);
  return ok ? 0 : 1;
}
