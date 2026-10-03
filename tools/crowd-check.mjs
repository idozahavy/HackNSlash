#!/usr/bin/env node
/**
 * Crowd pressure per difficulty, headless (playtest 2 #11, the attack director): the real World on a Babylon
 * NullEngine with Havok in Node, loaded through Vite's SSR module loader (the same TypeScript the game runs),
 * measured with the same harness as tests/director-world.test.ts (tests/helpers/crowd.ts) and, with --flank, the
 * brute flank bots of tests/brute-stagger.test.ts (tests/helpers/flankBot.ts).
 *
 *   npm run crowd-check                                    Easy / Normal / Hard x 4 / 6 / 10 enemies -> table + prof/crowd.json
 *   npm run crowd-check -- --ai normal --crowd n6 --seeds 1,2,3,4,5
 *   npm run crowd-check -- --damage normal                 every Enemy AI preset at one Damage difficulty (default: the same as the AI)
 *   npm run crowd-check -- --flank                         also the flank bots against a lone brute (low-HP stagger rule)
 *
 * Per row (seeds merged): most attackers at once, fewest frames between two attack starts, share of attack starts
 * more than 90 / 110 degrees off the camera's forward (seen from the hero), damage per second standing still and
 * guarding (locked on), seconds to the first knockout standing (none = not within the run).
 */
import { createServer } from "vite";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const LEVELS = ["easy", "normal", "hard"];
const CROWD_NAMES = ["n4", "n6", "n10"];
const args = parseCli(process.argv.slice(2));
const levels = list(args.ai ?? LEVELS.join(","), LEVELS, "--ai");
const crowds = list(args.crowd ?? CROWD_NAMES.join(","), CROWD_NAMES, "--crowd");
const damage = args.damage === undefined ? null : list(args.damage, LEVELS, "--damage")[0];
const seeds = (args.seeds ?? "1,2,3").split(",").map((v) => {
  if (!/^\d{1,9}$/.test(v)) fail(`--seeds: integers, got "${v}"`);
  return Number(v);
});
const frames = Number(args.frames ?? "1320");
if (!Number.isInteger(frames) || frames < 60 || frames > 36000) fail("--frames must be an integer 60..36000");

// every headless world announces its NullEngine: keep the table readable
const log = console.log;
console.log = (...a) => {
  if (typeof a[0] === "string" && a[0].startsWith("BJS - ")) return;
  log(...a);
};
const server = await createServer({ root, logLevel: "error", appType: "custom", server: { middlewareMode: true, hmr: false, watch: null } });
const report = { date: new Date().toISOString(), seeds, frames, crowd: {}, flank: null };
try {
  const { CROWDS, runCrowd, mergeRuns } = await server.ssrLoadModule("/tests/helpers/crowd.ts");
  console.log(`seeds ${seeds.join(",")}, ${(frames / 60).toFixed(0)} s each; damage ${damage ?? "= AI"}`);
  console.log("AI      crowd  maxAtt  minGap  >90deg  >110deg  stand HP/s  guard HP/s  stand KO  | fight: starts/10s  longest gap  ready off-frame  clear");
  for (const ai of levels) {
    for (const c of crowds) {
      const row = {};
      for (const mode of ["stand", "guard", "fight"]) {
        const rs = [];
        for (const seed of seeds) rs.push(await runCrowd({ mix: CROWDS[c], mode, seed, frames, ai, damage: damage ?? ai }));
        row[mode] = mergeRuns(rs);
        delete row[mode].log;
      }
      report.crowd[`${ai}.${c}`] = row;
      const s = row.stand;
      const g = row.guard;
      const fi = row.fight;
      const gap = Math.min(s.minStartGap, g.minStartGap, fi.minStartGap);
      console.log(
        `${ai.padEnd(8)}${c.padEnd(7)}${String(Math.max(s.maxAttackers, g.maxAttackers, fi.maxAttackers)).padEnd(8)}${(Number.isFinite(gap) ? String(gap) : "-").padEnd(8)}` +
          `${pct((s.behind90 + g.behind90) / 2).padEnd(8)}${pct((s.behind110 + g.behind110) / 2).padEnd(9)}${s.dps.toFixed(1).padEnd(12)}${g.dps.toFixed(1).padEnd(12)}${(s.koS === null ? "none" : `${s.koS.toFixed(1)} s`).padEnd(10)}` +
          `| ${fi.startsPer10s.toFixed(1).padEnd(18)}${`${fi.longestGapS.toFixed(1)} s`.padEnd(13)}${pct((s.readyBehind + g.readyBehind + fi.readyBehind) / 3).padEnd(17)}${fi.fightS.toFixed(1)} s`,
      );
      // the lock-on fight per kind: share of ready time out of the frame, attack starts per run
      const kinds = Object.entries(fi.readyByKind).map(([k, [a, b]]) => `${k} ${pct(a ? b / a : 0)} off of ${(a / 60).toFixed(0)} s ready, ${(fi.startsByKind[k] ?? 0).toFixed(1)} starts`);
      console.log(`${"".padEnd(15)}fight by kind: ${kinds.join(" | ")}`);
    }
  }
  if (args.flank) {
    const { runFlank } = await server.ssrLoadModule("/tests/helpers/flankBot.ts");
    const low = { hp: 0.3, holdHp: 0.3, frames: 60 * 20, recenter: true };
    const bots = {
      "masher (stays behind, last 40%)": { ...low, stay: true },
      "flanker (circles back at once, last 40%)": low,
      "human flanker (0.25 s reaction, no Quick Run)": { ...low, react: 15, rush: false },
      "flanker, full HP to the kill": { recenter: true },
    };
    report.flank = {};
    console.log("\nflank bots vs a lone brute (Normal):");
    for (const [name, o] of Object.entries(bots)) {
      const r = await runFlank(o);
      report.flank[name] = r;
      console.log(`  ${name.padEnd(46)} strings ${String(r.strings).padEnd(3)} came round after ${String(r.stringsBeforeCameRound ?? "never").padEnd(6)} attacks ${String(r.bruteAttacks).padEnd(3)} max turn/string ${Math.round(r.maxTurnBetweenStrings)} deg${r.killS === null ? "" : `, killed in ${r.killS.toFixed(1)} s`}`);
    }
  }
} finally {
  await server.close();
}
await mkdir(path.join(root, "prof"), { recursive: true });
await writeFile(path.join(root, "prof", "crowd.json"), JSON.stringify(report, null, 1));
console.log("prof/crowd.json");
process.exit(0);

function pct(v) {
  return `${Math.round(v * 100)}%`;
}
function list(v, allowed, flag) {
  const out = v.split(",");
  for (const x of out) if (!allowed.includes(x)) fail(`${flag}: one of ${allowed.join(", ")}, got "${x.slice(0, 20)}"`);
  return out;
}
function parseCli(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) fail(`unexpected argument "${a}"`);
    const k = a.slice(2);
    if (!["ai", "crowd", "damage", "seeds", "frames", "flank"].includes(k)) fail(`unknown option ${a}`);
    if (k === "flank") out.flank = true;
    else if (i + 1 < argv.length) out[k] = argv[++i];
    else fail(`${a} needs a value`);
  }
  return out;
}
function fail(msg) {
  console.error(`crowd-check: ${msg}`);
  process.exit(2);
}
