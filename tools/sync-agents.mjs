// AGENTS.md and .agents/skills/ are copies of CLAUDE.md and .claude/skills/ for other agent tools.
// `npm run agents-sync` rewrites them; `npm run agents-sync -- --check` exits 1 when they drift.
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const check = process.argv.includes("--check");

/** [target, expected content] for every copy. */
const copies = [];
copies.push([
  join(root, "AGENTS.md"),
  readFileSync(join(root, "CLAUDE.md"), "utf8").replaceAll(".claude/skills/", ".agents/skills/"),
]);
const walk = (dir) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path);
    else copies.push([join(root, ".agents", relative(join(root, ".claude"), path)), readFileSync(path, "utf8")]);
  }
};
walk(join(root, ".claude", "skills"));

const stale = copies.filter(([path, text]) => !existsSync(path) || readFileSync(path, "utf8") !== text);
if (check) {
  for (const [path] of stale) console.log(`out of sync: ${relative(root, path)}`);
  console.log(stale.length ? "run: npm run agents-sync" : "agent copies in sync");
  process.exit(stale.length ? 1 : 0);
}
for (const [path, text] of stale) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  console.log(`wrote ${relative(root, path)}`);
}
console.log(`${copies.length} files, ${stale.length} updated`);
