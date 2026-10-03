// Style-meter bot table (playtest 2 #2): runs every style bot in the headless World for 90 s and prints seconds to
// each rank, share of time at SSS, the rank it sits at, points/s, Surge gain/min, rank flicker and hit recovery.
//   npm run style-table                                  -> qa/style/table.txt + .json
//   npm run style-table -- --only mash,casual            (bots whose name contains one of these)
//   npm run style-table -- --rules "{\"holdFrames\":20}" --tag try   (tuning: override STYLE for this run -> table-try.*)
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const opt = (k) => {
  const i = args.indexOf(`--${k}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const env = { ...process.env, STYLE_TABLE: "1" };
delete env.STYLE_ONLY;
delete env.STYLE_RULES;
delete env.STYLE_TAG;
if (opt("only")) env.STYLE_ONLY = opt("only");
if (opt("rules")) env.STYLE_RULES = opt("rules");
const tag = opt("tag");
if (tag !== undefined) {
  if (!/^[a-z0-9-]{1,32}$/i.test(tag)) {
    console.error("--tag: 1-32 letters, digits or dashes");
    process.exit(2);
  }
  env.STYLE_TAG = tag;
}
const r = spawnSync(process.execPath, [path.join(root, "node_modules", "vitest", "vitest.mjs"), "run", "tests/style-budget.test.ts", "-t", "table"], {
  cwd: root,
  env,
  stdio: ["ignore", "ignore", "inherit"],
});
if (r.status !== 0) process.exit(r.status ?? 1);
console.log(readFileSync(path.join(root, "qa", "style", `table${tag ? `-${tag}` : ""}.txt`), "utf8"));
