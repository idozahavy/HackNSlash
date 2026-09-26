/**
 * Checks externally made models against the drop-in contract (design/models/contract.json).
 *
 *   npm run model-check                     every model file present in public/models/
 *   npm run model-check -- path/to/hero.glb one file (the model is picked by file name: hero*.glb = hero)
 *   npm run model-check -- file.glb --as hero   force the model
 *   npm run model-check -- --json           machine-readable output
 *
 * Exits 1 if any checked file fails. Missing files are listed, not failed (the game keeps its
 * built-in primitive model until a file arrives).
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { checkModel, loadContract, root } from "./lib/modelContract.mjs";

const args = process.argv.slice(2);
const json = args.includes("--json");
const asIdx = args.indexOf("--as");
const forced = asIdx >= 0 ? args[asIdx + 1] : null;
const files = args.filter((a, i) => !a.startsWith("--") && !(asIdx >= 0 && i === asIdx + 1));
const contract = loadContract();

/** The model a file is for: `--as <id>`, else the longest model id the file name starts with (hero-v2.glb -> hero). */
function modelFor(f) {
  if (forced) return contract.models.find((m) => m.id === forced);
  const base = path.basename(f).toLowerCase();
  return contract.models.filter((m) => base.startsWith(m.id)).sort((a, b) => b.id.length - a.id.length)[0];
}

const targets = files.length
  ? files.map((f) => {
      const m = modelFor(f);
      if (!m) {
        console.error(`${f}: cannot tell which model this is; name it <model>.glb or pass --as <model> (${contract.models.map((x) => x.id).join(", ")})`);
        process.exit(2);
      }
      return { model: m, file: path.resolve(f) };
    })
  : contract.models.map((m) => ({ model: m, file: path.join(root, contract.folder, m.file) }));

const report = [];
for (const { model, file } of targets) {
  if (!existsSync(file)) {
    report.push({ id: model.id, file: path.relative(root, file), status: "missing" });
    continue;
  }
  const { failures, stats } = checkModel(readFileSync(file), model, contract.tolerance.position);
  // the quality floor warns (the prompts' self-check fails on it); the game still loads the file
  const warnings = model.minTriangles && stats.triangles < model.minTriangles
    ? [`${stats.triangles} triangles, under the quality floor ${model.minTriangles}: loads fine, but the next delivery should be denser`]
    : [];
  report.push({ id: model.id, file: path.relative(root, file), status: failures.length ? "fail" : "pass", failures, warnings, stats });
}

if (json) {
  console.log(JSON.stringify(report, null, 2));
} else {
  for (const r of report) {
    if (r.status === "missing") { console.log(`-     ${r.id.padEnd(10)} ${r.file} (not delivered yet: the game uses its built-in model)`); continue; }
    const s = r.stats;
    const box = `x ${s.min[0].toFixed(2)}..${s.max[0].toFixed(2)} y ${s.min[1].toFixed(2)}..${s.max[1].toFixed(2)} z ${s.min[2].toFixed(2)}..${s.max[2].toFixed(2)}`;
    console.log(`${r.status === "pass" ? "PASS " : "FAIL "} ${r.id.padEnd(10)} ${r.file}  ${s.triangles} tris, ${s.materials} materials, ${box}`);
    for (const f of r.failures) console.log(`        - ${f}`);
    for (const w of r.warnings) console.log(`        ~ warning: ${w}`);
  }
}
process.exit(report.some((r) => r.status === "fail") ? 1 : 0);
