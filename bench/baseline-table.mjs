#!/usr/bin/env node
/**
 * Regenerates the "Current numbers" table in perf/baseline.md from perf/baseline.json (the table is never
 * hand-edited). Replaces everything between the two marker comments.
 *
 *   node bench/baseline-table.mjs
 */
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const START = "<!-- numbers:start -->";
const END = "<!-- numbers:end -->";
const base = JSON.parse(await readFile(path.join(root, "perf", "baseline.json"), "utf8"));
const mdPath = path.join(root, "perf", "baseline.md");
const md = await readFile(mdPath, "utf8");
const a = md.indexOf(START), b = md.indexOf(END);
if (a < 0 || b < a) {
  console.error("baseline-table: markers not found in perf/baseline.md");
  process.exit(1);
}
const rows = ["| Metric | Median | Unit | Runs | Budget | Notes |", "|---|---|---|---|---|---|"];
for (const m of base.metrics) {
  const runs = Array.isArray(m.runs) ? m.runs.join(", ") : "-";
  rows.push(`| \`${m.id}\` | ${m.median} | ${m.unit} | ${runs} | ${m.budget ?? "-"} | ${m.note ?? ""} |`);
}
const table = `${START}\nGenerated from perf/baseline.json (${base.date}) by \`node bench/baseline-table.mjs\`.\n\n${rows.join("\n")}\n${END}`;
await writeFile(mdPath, md.slice(0, a) + table + md.slice(b + END.length));
console.log(`perf/baseline.md: ${base.metrics.length} metrics`);
