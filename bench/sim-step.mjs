#!/usr/bin/env node
/**
 * Sim step cost, headless: the real World (src/sim/world.ts) on a Babylon NullEngine with Havok in Node,
 * loaded through Vite's SSR module loader (the same TypeScript the game runs; no extra dependencies).
 *
 *   npm run bench:sim                                   0 / 16 / 30 / 60 / 100 / 150 enemies -> table + prof/sim-step.json
 *   node bench/sim-step.mjs --enemies 30 --print p95    one bare number (perf/baseline.json metric)
 *   node bench/sim-step.mjs --enemies 150 --print hash  the behaviour hash (a performance fix must not change it)
 *   node bench/sim-step.mjs --profile                   also a CPU profile per count -> prof/sim-step-<n>.cpuprofile
 *   node bench/sim-step.mjs --scene field               the field: the hero in the towerfoot courtyard (sealed by its
 *                                                       own wave on entry), the same mixes on spots inside it
 *
 * Setup per count (seed 1): hero at (0, -6) looping the same 4-hit blade string as tools/perf.mjs, AI on,
 * enemies mixed like the browser scenarios (16 = 10 imps + 2 wisps + 2 brutes + 2 gunners, 30 = 18 imps +
 * 4 + 4 + 4; above 30: 2/15 each of wisps, brutes and gunners, the rest imps: 60 = 36 + 8 + 8 + 8,
 * 100 = 61 + 13 + 13 + 13, 150 = 90 + 20 + 20 + 20), imps in chunks of MAX_SPAWN on spots round the hero.
 * Every 60 steps the enemies the hero killed are replaced (outside the timed steps), so the count holds.
 * 120 warm-up steps, then --steps timed steps (default 1800 = 30 s of sim), each timed alone. GC time comes
 * from a PerformanceObserver ("gc" entries) over the timed steps.
 * The hash (FNV-1a over the full-precision state every 60 steps: frame, hero, every target's id / position /
 * yaw / hp / reaction / AI timers, live projectiles, meters, the Rng's next draw) shows whether a
 * performance change kept the simulation bit-identical: compare it before and after (same --steps).
 */
import { createServer } from "vite";
import { PerformanceObserver, performance } from "node:perf_hooks";
import { Session } from "node:inspector/promises";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// state hash (stateHash below): declared before the top-level awaits that use it
const FNV_OFFSET = 0x811c9dc5;
const F64 = new Float64Array(1);
const U32 = new Uint32Array(F64.buffer);
const args = parseCli(process.argv.slice(2));
const MAX_COUNT = 150; // the game's MAX_ENEMIES (src/sim/world.ts), checked once the module is loaded
const counts = (args.enemies ?? "0,16,30,60,100,150").split(",").map((v) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0 || n > MAX_COUNT) fail(`--enemies: integers 0..${MAX_COUNT}, got "${v}"`);
  return n;
});
const steps = Number(args.steps ?? "1800");
if (!Number.isInteger(steps) || steps < 60 || steps > 60 * 60 * 10) fail("--steps must be an integer 60..36000");
const scene = args.scene ?? "arena";
if (scene !== "arena" && scene !== "field") fail("--scene must be arena or field");
const printKey = args.print ?? null;
const log =printKey ? (...a) => console.error(...a) : (...a) => console.log(...a);

const server = await createServer({ root, logLevel: "error", appType: "custom", server: { middlewareMode: true, hmr: false, watch: null } });
const results = {};
try {
  const { headlessWorld } = await server.ssrLoadModule("/tests/helpers/headlessWorld.ts");
  const { parseScript, ScriptInput } = await server.ssrLoadModule("/src/input/scriptInput.ts");
  const { InputHub } = await server.ssrLoadModule("/src/input/inputHub.ts");
  const { MAX_ENEMIES, MAX_SPAWN } = await server.ssrLoadModule("/src/sim/world.ts");
  if (MAX_ENEMIES < MAX_COUNT) fail(`MAX_ENEMIES is ${MAX_ENEMIES}, below this bench's ${MAX_COUNT}`);
  const { Vector3 } = await import("@babylonjs/core");
  for (const n of counts) results[n] = await measure(n, { headlessWorld, parseScript, ScriptInput, InputHub, Vector3, MAX_SPAWN });
} finally {
  await server.close();
}

await mkdir(path.join(root, "prof"), { recursive: true });
await writeFile(path.join(root, "prof", "sim-step.json"), JSON.stringify({ date: new Date().toISOString(), node: process.version, scene, steps, results }, null, 1));
if (printKey) {
  const [n, stat] = printKey.includes(".") ? printKey.split(".") : [String(counts[0]), printKey];
  const v = stat === "hash" ? results[n]?.hash : results[n]?.step?.[stat];
  if (typeof v !== "number" && typeof v !== "string") { console.error(`sim-step: --print ${printKey}: no value`); process.exit(1); }
  console.log(String(v));
} else {
  log(`node ${process.version}, ${scene}, ${steps} timed steps per count (ms per 1/60 s step)`);
  log("enemies  p50     p95     p99     max     mean    gc ms/s  alive(min..max)  havok% (profile)  hash");
  for (const [n, r] of Object.entries(results)) {
    log(`${n.padEnd(9)}${f(r.step.p50)}${f(r.step.p95)}${f(r.step.p99)}${f(r.step.max)}${f(r.step.mean)}${f(r.gcMsPerSec)} ${`${r.aliveMin}..${r.aliveMax}`.padEnd(17)}${String(r.profile ? r.profile.wasmPct : "-").padEnd(18)}${r.hash}`);
  }
  log("prof/sim-step.json");
}
process.exit(0);

async function measure(n, m) {
  const h = await m.headlessWorld(1, scene);
  const w = h.world;
  const mix = mixFor(n);
  // imps past one spawn call go to the next spot round the hero; the others have one spot. Arena: the hero at
  // (0, -6); field: in the towerfoot courtyard (62, -22), as tools/perf.mjs fieldcrowd*
  const spots = scene === "field"
    ? { imp: [{ x: 62, z: -19 }, { x: 60, z: -25 }, { x: 65, z: -22 }, { x: 58, z: -18 }], wisp: [{ x: 66, z: -22 }], brute: [{ x: 58, z: -21 }], gunner: [{ x: 65, z: -26 }] }
    : { imp: [{ x: 0, z: -1 }, { x: -6, z: -9 }, { x: 6, z: -9 }, { x: 0, z: -12 }], wisp: [{ x: 3, z: 1 }], brute: [{ x: -3, z: 1 }], gunner: [{ x: 4, z: -3 }] };
  if (scene === "field") w.player.place(new m.Vector3(62, w.groundY(62, -26), -26), 0);
  else w.player.place(new m.Vector3(0, 0, -6), 0);
  const topUp = () => {
    const c = w.enemyCounts();
    for (const [kind, want] of mix) {
      for (let d = want - c[kind], k = 0; d > 0; k++) {
        const chunk = Math.min(d, m.MAX_SPAWN);
        w.spawn(kind, chunk, spots[kind][k % spots[kind].length]);
        d -= chunk;
      }
    }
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
  let hash = FNV_OFFSET;
  for (let i = 0; i < steps; i++) {
    if (i % 60 === 0) {
      hash = stateHash(w, hash);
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
  hash = stateHash(w, hash);
  let profile = null;
  if (session) {
    const { profile: p } = await session.post("Profiler.stop");
    session.disconnect();
    const file = path.join(root, "prof", `sim-step-${scene === "field" ? "field-" : ""}${n}.cpuprofile`);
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
    hash: hash.toString(16).padStart(8, "0"),
    profile,
  };
}

/** The enemy mix for a count (see the header): [kind, count] in spawn order. */
function mixFor(n) {
  if (n === 0) return [];
  if (n <= 16) return [["imp", n - 6], ["wisp", 2], ["brute", 2], ["gunner", 2]];
  if (n <= 30) return [["imp", n - 12], ["wisp", 4], ["brute", 4], ["gunner", 4]];
  const o = Math.round((n * 2) / 15);
  return [["imp", n - 3 * o], ["wisp", o], ["brute", o], ["gunner", o]];
}

/** FNV-1a over the full-precision sim state (the bit pattern of every number), folded into `h`. */
function stateHash(w, h) {
  const num = (v) => {
    F64[0] = typeof v === "number" ? v : v === true ? 1 : v === false ? 0 : -1;
    for (let k = 0; k < 2; k++) {
      let x = U32[k];
      for (let b = 0; b < 4; b++) {
        h = Math.imul(h ^ (x & 0xff), 0x01000193) >>> 0;
        x >>>= 8;
      }
    }
  };
  const v3 = (v) => { num(v.x); num(v.y); num(v.z); };
  const p = w.player;
  num(w.frame); v3(p.pos); num(p.yaw); num(p.hp); num(p.combat.frame);
  for (const t of w.targets) {
    num(t.id); v3(t.pos); num(t.yaw); num(t.hp); num(t.alive); num(t.hurt.stun); num(t.hurt.airborne); num(t.hurt.down);
    v3(t.body.vel);
    if (t.mind) { num(t.mind.cooldown); num(t.mind.frame); }
  }
  for (const s of w.projectiles) { num(s.id); num(s.age); v3(s.pos); }
  num(w.style.points);
  num(w.surge.value);
  num(w.tokens.count);
  num(w.rng.s); // the seeded stream's state (private in TypeScript only)
  return h;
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
