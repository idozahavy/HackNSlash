#!/usr/bin/env node
/**
 * Sim step cost, headless: the real World (src/sim/world.ts) on a Babylon NullEngine with Havok in Node,
 * loaded through Vite's SSR module loader (the same TypeScript the game runs; no extra dependencies).
 *
 *   npm run bench:sim                                   0 / 16 / 30 enemies -> table + prof/sim-step.json
 *   node bench/sim-step.mjs --enemies 30 --print p95    one bare number (perf/baseline.json metric)
 *   node bench/sim-step.mjs --profile                   also a CPU profile per count -> prof/sim-step-<n>.cpuprofile
 *
 * Setup per count (seed 1): hero at (0, -6) looping the same 4-hit blade string as tools/perf.mjs, AI on,
 * enemies mixed like the browser scenarios (16 = 10 imps + 2 wisps + 2 brutes + 2 gunners, 30 = 18 imps +
 * 4 + 4 + 4). Every 60 steps the enemies the hero killed are replaced (outside the timed steps), so the
 * count holds. 120 warm-up steps, then --steps timed steps (default 1800 = 30 s of sim), each timed alone.
 * GC time comes from a PerformanceObserver ("gc" entries) over the timed steps.
 */
import { createServer } from "vite";
import { PerformanceObserver, performance } from "node:perf_hooks";
import { Session } from "node:inspector/promises";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = parseCli(process.argv.slice(2));
const counts = (args.enemies ?? "0,16,30").split(",").map((v) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0 || n > 60) fail(`--enemies: integers 0..60, got "${v}"`);
  return n;
});
const steps = Number(args.steps ?? "1800");
if (!Number.isInteger(steps) || steps < 60 || steps > 60 * 60 * 10) fail("--steps must be an integer 60..36000");
const printKey = args.print ?? null;
const log = printKey ? (...a) => console.error(...a) : (...a) => console.log(...a);

const server = await createServer({ root, logLevel: "error", appType: "custom", server: { middlewareMode: true, hmr: false, watch: null } });
const results = {};
try {
  const { headlessWorld } = await server.ssrLoadModule("/tests/helpers/headlessWorld.ts");
  const { parseScript, ScriptInput } = await server.ssrLoadModule("/src/input/scriptInput.ts");
  const { InputHub } = await server.ssrLoadModule("/src/input/inputHub.ts");
  const { Vector3 } = await import("@babylonjs/core");
  for (const n of counts) results[n] = await measure(n, { headlessWorld, parseScript, ScriptInput, InputHub, Vector3 });
} finally {
  await server.close();
}

await mkdir(path.join(root, "prof"), { recursive: true });
await writeFile(path.join(root, "prof", "sim-step.json"), JSON.stringify({ date: new Date().toISOString(), node: process.version, steps, results }, null, 1));
if (printKey) {
  const [n, stat] = printKey.includes(".") ? printKey.split(".") : [String(counts[0]), printKey];
  const v = results[n]?.step?.[stat];
  if (typeof v !== "number") { console.error(`sim-step: --print ${printKey}: no number`); process.exit(1); }
  console.log(String(v));
} else {
  log(`node ${process.version}, ${steps} timed steps per count (ms per 1/60 s step)`);
  log("enemies  p50     p95     p99     max     mean    gc ms/s  alive(min..max)  havok% (profile)");
  for (const [n, r] of Object.entries(results)) {
    log(`${n.padEnd(9)}${f(r.step.p50)}${f(r.step.p95)}${f(r.step.p99)}${f(r.step.max)}${f(r.step.mean)}${f(r.gcMsPerSec)} ${`${r.aliveMin}..${r.aliveMax}`.padEnd(17)}${r.profile ? r.profile.wasmPct : "-"}`);
  }
  log("prof/sim-step.json");
}
process.exit(0);

async function measure(n, m) {
  const h = await m.headlessWorld(1);
  const w = h.world;
  const mix = n === 0 ? [] : n <= 16 ? [["imp", n - 6], ["wisp", 2], ["brute", 2], ["gunner", 2]] : [["imp", n - 12], ["wisp", 4], ["brute", 4], ["gunner", 4]];
  const spots = { imp: { x: 0, z: -1 }, wisp: { x: 3, z: 1 }, brute: { x: -3, z: 1 }, gunner: { x: 4, z: -3 } };
  w.player.place(new m.Vector3(0, 0, -6), 0);
  const topUp = () => {
    const c = w.enemyCounts();
    for (const [kind, want] of mix) if (want > 0 && c[kind] < want) w.spawn(kind, want - c[kind], spots[kind]);
  };
  topUp();
  const hub = new m.InputHub([]);
  hub.setScript(new m.ScriptInput(m.parseScript(combo(steps + 400))));
  const times = new Float64Array(steps);
  let aliveMin = Infinity, aliveMax = 0;
  const alive = () => w.enemies.filter((e) => e.alive).length;
  for (let i = 0; i < 120; i++) w.step(hub.sample(0), 1 / 60);
  let gcMs = 0;
  const obs = new PerformanceObserver((list) => { for (const e of list.getEntries()) gcMs += e.duration; });
  obs.observe({ entryTypes: ["gc"] });
  let session = null;
  if (args.profile) {
    session = new Session();
    session.connect();
    await session.post("Profiler.enable");
    await session.post("Profiler.setSamplingInterval", { interval: 100 });
    await session.post("Profiler.start");
  }
  const tStart = performance.now();
  for (let i = 0; i < steps; i++) {
    if (i % 60 === 0) {
      topUp();
      const a = alive();
      aliveMin = Math.min(aliveMin, a);
      aliveMax = Math.max(aliveMax, a);
    }
    const input = hub.sample(0);
    const t0 = performance.now();
    w.step(input, 1 / 60);
    times[i] = performance.now() - t0;
  }
  const wall = performance.now() - tStart;
  let profile = null;
  if (session) {
    const { profile: p } = await session.post("Profiler.stop");
    session.disconnect();
    const file = path.join(root, "prof", `sim-step-${n}.cpuprofile`);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, JSON.stringify(p));
    profile = { file: path.relative(root, file), ...summarize(p) };
  }
  await new Promise((r) => setTimeout(r, 50)); // let the GC observer flush
  obs.disconnect();
  const snap = w.snapshot();
  h.dispose();
  return {
    enemies: n,
    mix: Object.fromEntries(mix),
    step: stats(Array.from(times)),
    gcMsPerSec: round(gcMs / (wall / 1000), 2),
    aliveMin: n === 0 ? 0 : aliveMin,
    aliveMax,
    heroHp: snap.player.hp,
    frame: snap.frame,
    profile,
  };
}

/** Same blade-string loop as tools/perf.mjs (auto-aim picks the soft target). */
function combo(frames) {
  const s = [];
  for (let f = 4; f < frames; f += 70) {
    s.push({ at: f, move: [0, 1] }, { at: f + 6, move: [0, 0] });
    for (const d of [8, 16, 30, 44]) s.push({ at: f + d, tap: ["attack"] });
  }
  return s;
}

/** Self time: Havok wasm share and the top functions. */
function summarize(p) {
  const byId = new Map(p.nodes.map((n) => [n.id, n]));
  const self = new Map();
  for (let i = 0; i < p.samples.length; i++) self.set(p.samples[i], (self.get(p.samples[i]) ?? 0) + (p.timeDeltas[i + 1] ?? 0) / 1000);
  let total = 0, wasm = 0, idle = 0;
  const fns = new Map();
  for (const [id, ms] of self) {
    const cf = byId.get(id).callFrame;
    if (cf.functionName === "(idle)") { idle += ms; continue; }
    total += ms;
    const isWasm = cf.url.startsWith("wasm://") || cf.url.includes(".wasm") || /^\$?func\d+|^wasm-function/.test(cf.functionName);
    if (isWasm) wasm += ms;
    const key = `${cf.functionName || "(anonymous)"} ${isWasm ? "[wasm]" : cf.url.replace(/^.*?(\/src\/|@babylonjs\/)/, "$1")}${cf.lineNumber >= 0 && !isWasm ? `:${cf.lineNumber + 1}` : ""}`;
    fns.set(key, (fns.get(key) ?? 0) + ms);
  }
  const pct = (v) => round((100 * v) / Math.max(total, 1e-6), 1);
  return { busyMs: round(total, 1), wasmPct: pct(wasm), top: [...fns].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([k, v]) => ({ fn: k, pct: pct(v) })) };
}

function stats(a) {
  const s = [...a].sort((x, y) => x - y);
  const q = (p) => s[Math.min(s.length - 1, Math.max(0, Math.ceil(p * s.length) - 1))];
  return { n: s.length, mean: round(s.reduce((x, y) => x + y, 0) / s.length, 4), p50: round(q(0.5), 4), p95: round(q(0.95), 4), p99: round(q(0.99), 4), max: round(s.at(-1), 4) };
}
function round(v, d) {
  const k = 10 ** d;
  return Math.round(v * k) / k;
}
function f(v) {
  return (typeof v === "number" ? v.toFixed(3) : "-").padEnd(8);
}
function parseCli(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) fail(`unexpected argument "${a}"`);
    const k = a.slice(2);
    if (k === "profile") out.profile = true;
    else if (i + 1 < argv.length) out[k] = argv[++i];
    else fail(`${a} needs a value`);
  }
  return out;
}
function fail(msg) {
  console.error(`sim-step: ${msg}`);
  process.exit(2);
}
