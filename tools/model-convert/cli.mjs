/**
 * npm run model-convert: an image-to-3D export -> a drop-in contract model (design/models/README.md,
 * "From an image-to-3D tool").
 *
 *   npm run model-convert -- --id hero --in C:\Downloads\hero_meshy.glb --preview
 *   npm run model-convert -- --selftest
 *
 * Node builds the plan (plan.mjs: contract + rules.mjs + options), Blender does the geometry
 * (py/convert.py), Node checks the result with the contract checker the game uses
 * (src/view/models/modelCheck.mjs) and copies it to --out only when it passes.
 */
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { checkModel, loadContract, root } from "../lib/modelContract.mjs";
import { USAGE, parseArgs } from "./args.mjs";
import { findBlender, runBlender } from "./blender.mjs";
import { parseColorMap } from "./colors.mjs";
import { buildPlan, meshNodes } from "./plan.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const PY = { convert: path.join(HERE, "py", "convert.py"), preview: path.join(HERE, "py", "preview.py") };
/** The approved v1 models: the weapons' registration target (also the selftest's source). */
export const V1_DIR = path.join(root, "design", "models", "production", "glb");

/**
 * Converts one file. Returns { ok, report, failures, warnings, stats, output, previews, workDir }.
 * @param {ReturnType<typeof parseArgs>} opts
 */
export async function convert(opts, { quiet = false, blender } = {}) {
  const contract = loadContract();
  const model = contract.models.find((m) => m.id === opts.id);
  if (!model) throw new Error(`--id ${opts.id}: not a contract model (${contract.models.map((m) => m.id).join(", ")})`);
  const input = path.resolve(opts.input);
  if (!existsSync(input) || !statSync(input).isFile()) throw new Error(`--in ${opts.input}: no such file`);
  if (statSync(input).size === 0) throw new Error(`--in ${opts.input}: the file is empty`);
  const output = path.resolve(opts.output ?? path.join(root, contract.folder, model.file));
  if (!existsSync(path.dirname(output))) throw new Error(`--out ${opts.output}: folder ${path.dirname(output)} does not exist`);
  let colors;
  if (opts.colors) {
    let raw;
    try {
      raw = JSON.parse(readFileSync(path.resolve(opts.colors), "utf8"));
    } catch (e) {
      throw new Error(`--colors ${opts.colors}: ${e.message}`);
    }
    colors = parseColorMap(raw, model, meshNodes(model));
  }
  const workDir = mkdtempSync(path.join(os.tmpdir(), `model-convert-${model.id}-`));
  const tmpOut = path.join(workDir, model.file);
  const reference = path.join(V1_DIR, model.file);
  const plan = buildPlan(contract, model.id, {
    input, output: tmpOut, report: path.join(workDir, "report.json"), workDir,
    reference: existsSync(reference) ? reference : null,
    existing: existsSync(output) ? output : null,
  }, { facing: opts.facing, up: opts.up, pose: opts.pose, node: opts.node, debug: opts.debug, colors });
  const planPath = path.join(workDir, "plan.json");
  writeFileSync(planPath, JSON.stringify(plan, null, 2));
  const exe = blender ?? findBlender();
  const say = quiet ? () => undefined : (s) => console.log(s);
  say(`model-convert: ${model.id} <- ${shown(input)} (Blender: ${exe})`);
  const run = await runBlender(exe, PY.convert, ["--plan", planPath], { quiet });
  if (run.code !== 0 || !existsSync(plan.report)) {
    const msg = run.tail.filter((l) => /FAILED|Error|Traceback|error/i.test(l)).slice(-6).join("\n  ");
    throw new Error(`conversion failed (Blender exit ${run.code}; work folder kept: ${workDir})\n  ${msg || run.tail.slice(-8).join("\n  ")}`);
  }
  const report = JSON.parse(readFileSync(plan.report, "utf8"));
  const { failures, stats } = checkModel(readFileSync(tmpOut), model, contract.tolerance.position);
  const warnings = [...report.warnings];
  if (model.minTriangles && stats.triangles < model.minTriangles) warnings.push(`${stats.triangles} triangles, under the quality floor ${model.minTriangles}`);
  const ok = failures.length === 0;
  let written = null;
  if (ok) {
    copyFileSync(tmpOut, output);
    written = output;
  }
  let previews = [];
  if (opts.preview) {
    const target = written ?? tmpOut;
    const prefix = target.replace(/\.glb$/i, "");
    const pr = await runBlender(exe, PY.preview, ["--in", target, "--out", prefix], { quiet: true });
    if (pr.code !== 0) warnings.push(`preview failed: ${pr.tail.slice(-3).join(" / ")}`);
    else previews = ["front", "side", "threequarter", "parts"].map((v) => `${prefix}.preview-${v}.png`).filter((p) => existsSync(p));
  }
  if (!opts.keep && ok) rmSync(workDir, { recursive: true, force: true });
  return { ok, report, failures, warnings, stats, output: written, candidate: ok ? null : tmpOut, previews, workDir: opts.keep || !ok ? workDir : null };
}

/** A path relative to the current folder when it is inside it, else absolute. */
const shown = (p) => {
  const r = path.relative(process.cwd(), p);
  return r && !r.startsWith("..") && !path.isAbsolute(r) ? r : p;
};

export function printResult(res, model) {
  const s = res.stats;
  const r = res.report;
  const box = `x ${s.min[0].toFixed(2)}..${s.max[0].toFixed(2)} y ${s.min[1].toFixed(2)}..${s.max[1].toFixed(2)} z ${s.min[2].toFixed(2)}..${s.max[2].toFixed(2)}`;
  console.log("");
  console.log(`${res.ok ? "PASS" : "FAIL"}  ${model.id}: ${s.triangles} triangles (budget ${model.minTriangles ?? 0}-${model.maxTriangles}), ${s.materials} materials, ${box}`);
  for (const f of res.failures) console.log(`      - ${f}`);
  const o = r.orientation ?? {};
  console.log(`      orientation: facing ${o.facing ?? "?"}${o.scaleFrom ? `, scale x${o.scale} from the ${o.scaleFrom}` : ""}`);
  for (const [chain, links] of Object.entries(r.pose ?? {})) {
    const moved = links.filter((l) => l.angle > 0);
    if (moved.length) console.log(`      ${chain}: straightened ${moved.map((l) => `${l.node} ${l.angle.toFixed(0)} deg`).join(", ")}`);
  }
  if (r.perNode && Object.keys(r.perNode).length > 1) console.log(`      parts: ${Object.entries(r.perNode).map(([n, t]) => `${n} ${t}`).join(", ")}`);
  const used = Object.entries(r.perMaterial ?? {}).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
  console.log(`      materials: ${used.map(([n, t]) => `${n} ${((t / Math.max(1, r.triangles)) * 100).toFixed(1)}%`).join(", ")}`);
  const unused = Object.entries(r.perMaterial ?? {}).filter(([, n]) => n === 0).map(([n]) => n);
  if (unused.length) console.log(`      not found in the colours: ${unused.join(", ")} (map them with --colors if the model has them)`);
  for (const w of res.warnings) console.log(`      ~ ${w}`);
  if (res.output) console.log(`      wrote ${shown(res.output)}`);
  else console.log(`      NOT written to the game folder; the candidate is ${res.candidate}`);
  for (const p of res.previews) console.log(`      preview ${shown(p)}`);
  if (res.workDir) console.log(`      work folder ${res.workDir}`);
}

async function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(`model-convert: ${e.message}\n\n${USAGE}`);
    process.exit(2);
  }
  if (args.mode === "help") {
    console.log(USAGE);
    return;
  }
  if (args.mode === "selftest") {
    const { runSelftest } = await import(pathToFileURL(path.join(HERE, "selftest", "run.mjs")).href);
    process.exit(await runSelftest(args));
  }
  try {
    const res = await convert(args, { quiet: args.json });
    const model = loadContract().models.find((m) => m.id === args.id);
    if (args.json) console.log(JSON.stringify(res, null, 2));
    else printResult(res, model);
    process.exit(res.ok ? 0 : 1);
  } catch (e) {
    console.error(`model-convert: ${e.message}`);
    process.exit(3);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
