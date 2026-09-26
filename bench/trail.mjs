#!/usr/bin/env node
/**
 * Hero blade-trail cost and output, headless (perf/state.md PERF-008): the real HeroRig on a Babylon
 * NullEngine (loaded through Vite's SSR loader, like bench/sim-step.mjs), `updateTrail` called for every
 * trail window of every blade / gauntlet move at fractional frames.
 *
 *   node bench/trail.mjs                 table + prof/trail.json
 *   node bench/trail.mjs --print mean    one bare number: microseconds per updateTrail call
 *   node bench/trail.mjs --print hash    SHA-256 of every ribbon vertex written (the trail shape)
 *   node bench/trail.mjs --save-ref      also store every vertex in prof/trail-ref.bin; later runs report the
 *                                        largest vertex difference (m) against it
 *
 * The hash covers the exact Float32 ribbon positions, so a refactor that keeps the trail identical keeps
 * the hash; any shape change, however small, changes it.
 */
import { createServer } from "vite";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { performance } from "node:perf_hooks";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const argv = process.argv.slice(2);
const printKey = argv.includes("--print") ? argv[argv.indexOf("--print") + 1] : null;
const REPS = 40;

// The rig draws canvas textures and registers debug tools on window: minimal Node stand-ins.
const noop2d = new Proxy({}, {
  get: (_t, k) => (k === "measureText" ? () => ({ width: 1 }) : k === "createLinearGradient" || k === "createRadialGradient" ? () => ({ addColorStop() {} }) : k === "getImageData" ? (_x, _y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }) : () => undefined),
  set: () => true,
});
globalThis.window ??= globalThis;
globalThis.addEventListener ??= () => undefined;
globalThis.removeEventListener ??= () => undefined;
globalThis.OffscreenCanvas ??= class { constructor(w, h) { this.width = w; this.height = h; } getContext() { return noop2d; } };

const server = await createServer({ root, logLevel: "error", appType: "custom", server: { middlewareMode: true, hmr: false, watch: null } });
let out;
try {
  const { NullEngine, Vector3 } = await import("@babylonjs/core");
  const { Stage } = await server.ssrLoadModule("/src/view/stage.ts");
  const { HeroRig } = await server.ssrLoadModule("/src/view/rig/heroRig.ts");
  const { BLADE_MOVES } = await server.ssrLoadModule("/src/combat/moves/blade.ts");
  const { GAUNTLET_MOVES } = await server.ssrLoadModule("/src/combat/moves/gauntlets.ts");
  const { trackFor, trailWindows } = await server.ssrLoadModule("/src/view/rig/moveAnims.ts");
  const stage = new Stage(new NullEngine());
  stage.applyLook("plaza");
  const hero = new HeroRig(stage);
  const act = {
    state: "move", move: null, f: 0, landF: -1, chargeLevel: 0, bladeOut: true, surge: false, hurt: null, hurtK: 0,
    weapon: "blade", gunsOut: false, gunAim: { x: 0, y: 0, z: 1 }, gunCharge: 0, vial: null, cast: null,
  };
  const rootAt = (back, o) => o.set(0.013 * back, 0, 0.021 * back); // a little root motion, so it is covered too
  const pos = new Vector3(0, 0, 0);
  const cases = [];
  for (const m of [...BLADE_MOVES, ...GAUNTLET_MOVES]) {
    if (!trackFor(m)?.trail) continue;
    for (const [a, b] of trailWindows(m)) for (let f = a; f <= b + 8; f += 0.37) cases.push({ m, f });
  }
  const hash = createHash("sha256");
  const verts = [];
  const ribbon = hero["trail"];
  const times = [];
  let calls = 0, drawn = 0;
  for (const c of cases) {
    act.move = c.m;
    act.weapon = c.m.weapon === "gauntlets" ? "gauntlets" : "blade";
    act.f = c.f;
    hero.update(1 / 60, 1, pos, 0.4, 0, false, act, rootAt); // pose the rig as the view would
    const t0 = performance.now();
    for (let r = 0; r < REPS; r++) hero["updateTrail"](act, 0.4, rootAt);
    times.push((performance.now() - t0) / REPS);
    calls += REPS;
    const n = ribbon["n"];
    if (n > 0) drawn++;
    hash.update(new Uint8Array(ribbon["pos"].buffer, 0, Math.max(0, n) * 6 * 4));
    verts.push(ribbon["pos"].slice(0, Math.max(0, n) * 6));
    hash.update(String(n));
  }
  times.sort((x, y) => x - y);
  const q = (p) => times[Math.min(times.length - 1, Math.ceil(p * times.length) - 1)] * 1000;
  out = {
    cases: cases.length, withTrail: drawn, calls,
    meanUs: Math.round((times.reduce((x, y) => x + y, 0) / times.length) * 1000 * 100) / 100,
    p50Us: Math.round(q(0.5) * 100) / 100, p95Us: Math.round(q(0.95) * 100) / 100,
    hash: hash.digest("hex"),
  };
  const all = new Float32Array(verts.reduce((a, v) => a + v.length, 0));
  let o = 0;
  for (const v of verts) { all.set(v, o); o += v.length; }
  const refPath = path.join(root, "prof", "trail-ref.bin");
  if (argv.includes("--save-ref")) { await mkdir(path.dirname(refPath), { recursive: true }); await writeFile(refPath, Buffer.from(all.buffer)); }
  const ref = await readFile(refPath).then((b) => new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4), () => null);
  if (ref) {
    let max = ref.length === all.length ? 0 : Infinity;
    if (max === 0) for (let i = 0; i < all.length; i++) max = Math.max(max, Math.abs(all[i] - ref[i]));
    out.maxDiffVsRef = max;
  }
  stage.scene.dispose();
} finally {
  await server.close();
}
await mkdir(path.join(root, "prof"), { recursive: true });
await writeFile(path.join(root, "prof", "trail.json"), JSON.stringify(out, null, 1));
if (printKey === "mean") console.log(String(out.meanUs));
else if (printKey === "hash") console.log(out.hash);
else console.log(`updateTrail: ${out.cases} cases (${out.withTrail} with a trail), mean ${out.meanUs} us, p50 ${out.p50Us} us, p95 ${out.p95Us} us per call\nshape hash ${out.hash}${out.maxDiffVsRef === undefined ? "" : `, max vertex difference vs prof/trail-ref.bin: ${out.maxDiffVsRef} m`}\nprof/trail.json`);
process.exit(0);
