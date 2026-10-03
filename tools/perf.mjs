#!/usr/bin/env node
/**
 * One-command performance run of the real game: the installed Microsoft Edge with the REAL GPU
 * (ANGLE / D3D11, headless), the real requestAnimationFrame loop, deterministic scenarios.
 *
 *   npm run perf                                   empty, crowd, fx (1 run each) -> table + prof/perf/last.json
 *   npm run perf -- --scenario crowd,fx --runs 3   median of 3 fresh pages per scenario
 *   npm run perf -- --scenario crowd --runs 3 --print cpu.p95      one bare number (perf/baseline.json metrics)
 *   npm run perf -- --scenario fx --ablate post,glow,shadows,outline,pdb,msaa,hud   one extra run per switch
 *        (join switches with + to turn several off in the same run: --ablate pdb+ctxaa)
 *   npm run perf -- --scenario crowd30 --ab post,glow,shadows,outline,msaa,hud --ab-rounds 3
 *        same page, alternating 3 s windows switch-on / switch-off per round (cleanest deltas; not pdb)
 *   npm run perf -- --scenario crowd --profile     CDP CPU profile -> prof/perf/crowd.cpuprofile + phase split
 *   npm run perf -- --scenario startup             cold (fresh browser) and warm load to __game.ready + build sizes
 *   npm run perf -- --scenario build --print build.sizes.js.gzip   build only: time and sizes (bytes)
 *   npm run perf -- --scenario spawn --runs 3      main-thread block of a spawn wave, empty rig pool vs pooled
 *
 * Options: --size 1920x1080  --dpr 1 (2 = HiDPI: 4K pixels at 1920x1080)  --cpu-throttle 1 (N = main thread
 * N times slower through CDP, a weaker CPU; the GPU is untouched)  --warmup 3  --window 5 (seconds)  --serve dist|dev (default dist: a fresh
 * `vite build` into prof/perf-dist; --profile uses dev so function names map to src files)
 * --no-build (reuse prof/perf-dist)  --dist <dir> (serve a build made elsewhere, e.g. the code before a change, for
 * alternated before / after rounds: `npx vite build --outDir <dir> --emptyOutDir` on the old commit; implies --no-build)
 * --gpu hw|swiftshader  --no-gpu-timer  --no-isolate  --json
 * --models on|off|fixtures (the external 3D models, design/models/README.md: fixtures = the test models)
 *
 * Scenarios (seed 1, look plaza, scripted input; the sim is fixed-step so what happens is the same every
 * run, only which sim frame each browser frame draws varies):
 *   empty    plaza idle: hero standing, the 3 training dummies, no enemies
 *   crowd    8 imps + 2 wisps + 2 brutes + 2 gunners, AI on, hero looping a 4-hit blade string
 *   fx       crowd + Trigger Surge + Fire / Blizzard / Thunder casts between blade strings
 *   crowd30  18 imps + 4 wisps + 4 brutes + 4 gunners, same combo loop (scaling)
 *   crowd60  36 imps + 8 wisps + 8 brutes + 8 gunners (scaling; the cap before the 100+ enemy work)
 *   crowd100 / crowd150   61 + 13 + 13 + 13 / 90 + 20 + 20 + 20 round the hero (150 = MAX_ENEMIES)
 *   field       field scene idle (terrain, ruins, props), no enemies
 *   fieldcrowd  a sealed field courtyard: its wave + 25 more (crowd30 mix), same combo loop
 *   fieldcrowd100 / fieldcrowd150   the same courtyard with its wave + 90 / + 140
 * Crowd scenarios keep their count: once a second, enemies the hero killed are replaced at the scenario's
 * spawn spots (a wave; __game.spawn draws one extra frame, so ~1 frame in 60 renders twice); fx also
 * refills the Surge meter once a second so the Trigger Surge stays on.
 *
 * Per frame (debug API __game.perfSample): CPU time of the whole rAF tick and its phases (sim steps,
 * View.render, audio, HUD, misc, Babylon scene.render), rAF interval, draw calls, active meshes,
 * Babylon render-target / active-mesh / draw-phase times, JS heap, and the GPU frame time from the
 * EXT_disjoint_timer_query when the driver exposes it (sampled: one query in flight at a time).
 * Other load on the machine skews every number (a SwiftShader capture from a parallel tool takes ~10
 * cores): before each run the tool waits up to --wait-quiet seconds (default 90, 0 = off) for the system
 * CPU to stay under 20% busy (QUIET_PCT), records the system busy % over the window, and marks a run
 * CONTENDED above 15% (CONTENDED_PCT; this tool's own browser uses ~5-8% of 12 threads). Contended runs
 * are retried and kept out of the median (see scenarioRuns). The test browser's processes also run at High
 * priority (--no-boost to skip), so a background job slows it less.
 * Exit code: 0 ok, 1 page errors, 2 bad arguments.
 */
import { build, createServer, preview } from "vite";
import { chromium } from "playwright-core";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { execFile } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { root, watchErrors } from "./lib/harness.mjs";

const OUT = path.join(root, "prof", "perf");
const DEFAULT_DIST = path.join(root, "prof", "perf-dist");
const ISOLATION = { "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "require-corp" };
const HW_ARGS = ["--enable-gpu", "--use-angle=d3d11", "--ignore-gpu-blocklist"];
const SW_ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"];
const COMMON_ARGS = [
  "--enable-precise-memory-info", "--autoplay-policy=no-user-gesture-required",
  "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows",
];
let launchSeq = 0; // browsers launched by this run (their --perf-run-id marker)
const QUIET_PCT = 20;
const CONTENDED_PCT = 15;
const VSYNC_MS = 1000 / 60;
const DROP_MS = VSYNC_MS * 1.5;

// ---------------------------------------------------------------- arguments

const FLAGS = new Set(["profile", "no-build", "no-gpu-timer", "no-isolate", "no-boost", "json", "help"]);
const args = parseCli(process.argv.slice(2));
if (args.help) { console.log(readHelp()); process.exit(0); }
const scenarioNames = (args.scenario ?? "empty,crowd,fx").split(",");
const ablations = args.ablate ? args.ablate.split(",") : [];
const abList = args.ab ? args.ab.split(",") : [];
const abRounds = int(args["ab-rounds"] ?? "2", 1, 10, "--ab-rounds");
const abWindowS = num(args["ab-window"] ?? "3", 1, 30, "--ab-window");
for (const a of abList) if (a === "pdb" || a === "ctxaa") fail(`--ab cannot switch ${a} (context creation); use --ablate ${a}`);
const runs = int(args.runs ?? "1", 1, 9, "--runs");
const warmupS = num(args.warmup ?? "3", 0, 60, "--warmup");
const windowS = num(args.window ?? "5", 1, 120, "--window");
const sizeM = /^(\d{3,4})x(\d{3,4})$/.exec(args.size ?? "1920x1080") ?? fail(`bad --size "${args.size}"`);
const viewport = { width: Number(sizeM[1]), height: Number(sizeM[2]) };
const cpuThrottle = num(args["cpu-throttle"] ?? "1", 1, 20, "--cpu-throttle"); // CDP main-thread slowdown (a weaker CPU)
const dpr = num(args.dpr ?? "1", 0.5, 3, "--dpr"); // devicePixelRatio: the engine adapts to it (4K at 1920x1080 --dpr 2)
const weapon = args.weapon ?? null; // melee weapon in hand for the scenario (default: the blade)
if (weapon !== null && !/^[a-z]{1,16}$/.test(weapon)) fail("--weapon must be a melee weapon id (blade, gauntlets, scythe ...)");
const look = args.look ?? "plaza";
// external 3D models (design/models/README.md): on = public/models (default), off = the primitives, fixtures = the test fixtures
const models = args.models ?? "on";
if (!["on", "off", "fixtures"].includes(models)) fail("--models must be on, off or fixtures");
if (!/^[a-z]{1,16}$/.test(look)) fail("--look must be a look name (plaza, neon, golden, eclipse)");
const gpuMode = args.gpu ?? "hw";
if (gpuMode !== "hw" && gpuMode !== "swiftshader") fail("--gpu must be hw or swiftshader");
const profile = !!args.profile;
const serve = args.serve ?? (profile ? "dev" : "dist");
if (serve !== "dist" && serve !== "dev") fail("--serve must be dist or dev");
const DIST = args.dist ? path.resolve(args.dist) : DEFAULT_DIST;
if (args.dist && serve !== "dist") fail("--dist needs --serve dist");
const waitQuietS = num(args["wait-quiet"] ?? "90", 0, 1800, "--wait-quiet");
const printKey = args.print ?? null;
const log = printKey || args.json ? (...a) => console.error(...a) : (...a) => console.log(...a);

// ---------------------------------------------------------------- scenarios

const PLACE = ["placePlayer", [0, -6, 0]];
const spawns = (list) => list.map(([kind, n, x, z]) => ["spawn", [kind, n, x, z]]);
const CROWD = [["imp", 8, 0, -1], ["wisp", 2, 3, 1], ["brute", 2, -3, 1], ["gunner", 2, 4, -3]];
const CROWD30 = [["imp", 18, 0, -1], ["wisp", 4, 3, 1], ["brute", 4, -3, 1], ["gunner", 4, 4, -3]];
/** The old cap (MAX_ENEMIES was 60 alive): imps come in two spawn calls (MAX_SPAWN = 30 per call). */
const CROWD60 = [["imp", 18, 0, -1], ["imp", 18, -5, -3], ["wisp", 8, 3, 1], ["brute", 8, -3, 1], ["gunner", 8, 4, -3]];
/**
 * 100+ enemies round the hero (the user's "over 100 enemies around me"): 2/15 each of wisps, brutes and
 * gunners, the rest imps (bench/sim-step.mjs uses the same mix), imps in chunks of 30 on spots round the hero.
 */
const CROWD100 = [["imp", 30, 0, -1], ["imp", 30, -6, -9], ["imp", 1, 6, -9], ["wisp", 13, 3, 1], ["brute", 13, -3, 1], ["gunner", 13, 4, -3]];
const CROWD150 = [["imp", 30, 0, -1], ["imp", 30, -6, -9], ["imp", 30, 6, -9], ["wisp", 20, 3, 1], ["brute", 20, -3, 1], ["gunner", 20, 4, -3]];

/** fieldcrowd: the crowd30 mix inside the towerfoot courtyard (62, -22, sealed while its wave runs); the zone adds its own two-part wave on entry. */
const FIELD_CROWD = [["imp", 16, 62, -19], ["wisp", 3, 66, -22], ["brute", 3, 58, -22], ["gunner", 3, 63, -17]];
/** The same courtyard with 90 / 140 spawned (+ the zone's own 7-10): the 100 / 150 crowds in a sealed ruin. */
const FIELD_CROWD100 = [["imp", 30, 62, -19], ["imp", 24, 60, -25], ["wisp", 12, 66, -22], ["brute", 12, 58, -21], ["gunner", 12, 65, -26]];
const FIELD_CROWD150 = [["imp", 30, 62, -19], ["imp", 30, 60, -25], ["imp", 24, 65, -22], ["wisp", 18, 66, -22], ["brute", 18, 58, -21], ["gunner", 20, 65, -26]];

/** Top-up targets per kind (a kind spawned in two calls counts once, with the sum, at its first spot). */
function mergeKeep(list) {
  const out = [];
  for (const [kind, n, x, z] of list) {
    const e = out.find((o) => o[0] === kind);
    if (e) e[1] += n;
    else out.push([kind, n, x, z]);
  }
  return out;
}

/** Blade strings on a loop (auto-aim picks the soft target), optionally Surge first and a spell after each string. */
function combo(frames, { surge = false, spells = false } = {}) {
  const s = [];
  if (surge) s.push({ at: 1, tap: ["surge"] });
  const slots = ["slot1", "slot2", "slot3"];
  let f = 4, k = 0;
  while (f < frames) {
    s.push({ at: f, move: [0, 1] }, { at: f + 6, move: [0, 0] });
    for (const d of [8, 16, 30, 44]) s.push({ at: f + d, tap: ["attack"] });
    f += 70;
    if (spells) {
      s.push({ at: f + 2, tap: [slots[k++ % 3]] }); // 1-4 alone cast (decision 2a)
      f += 42;
    }
  }
  return s;
}

const SCENARIOS = {
  empty: { desc: "plaza idle: hero standing, 3 training dummies, no enemies", setup: [], script: () => [] },
  field: { desc: "field scene (round 11 map): hero at spawn looking north over the terrain, ruins and landmarks, no enemies", scene: "field", setup: [["placePlayer", [0, 12, 0]]], script: () => [] },
  crowd: { desc: "8 imps + 2 wisps + 2 brutes + 2 gunners, AI on, hero looping a 4-hit blade string", setup: [PLACE, ...spawns(CROWD)], keep: CROWD, script: (n) => combo(n) },
  fx: { desc: "crowd + Trigger Surge + Fire/Blizzard/Thunder between blade strings", setup: [PLACE, ...spawns(CROWD), ["giveMeter", [10]]], keep: CROWD, meter: true, script: (n) => combo(n, { surge: true, spells: true }) },
  crowd30: { desc: "18 imps + 4 wisps + 4 brutes + 4 gunners, AI on, blade-string loop", setup: [PLACE, ...spawns(CROWD30)], keep: CROWD30, script: (n) => combo(n) },
  crowd30whip: { desc: "crowd30 with the whip equipped (round 9): whip-string loop", setup: [PLACE, ["setWeapon", ["whip"]], ...spawns(CROWD30)], keep: CROWD30, script: (n) => combo(n) },
  fieldcrowd: { desc: "field scene: a sealed ruin courtyard (towerfoot) with 30 enemies (the zone wave + a crowd30 mix), AI on, blade-string loop", scene: "field", setup: [["placePlayer", [62, -26, 0]], ...spawns(FIELD_CROWD)], keep: FIELD_CROWD, script: (n) => combo(n) },
  crowd60: { desc: "36 imps + 8 wisps + 8 brutes + 8 gunners (the old MAX_ENEMIES cap), AI on, blade-string loop", setup: [PLACE, ...spawns(CROWD60)], keep: mergeKeep(CROWD60), script: (n) => combo(n) },
  crowd100: { desc: "61 imps + 13 wisps + 13 brutes + 13 gunners round the hero, AI on, blade-string loop", setup: [PLACE, ...spawns(CROWD100)], keep: mergeKeep(CROWD100), script: (n) => combo(n) },
  crowd150: { desc: "90 imps + 20 wisps + 20 brutes + 20 gunners round the hero (the MAX_ENEMIES cap), AI on, blade-string loop", setup: [PLACE, ...spawns(CROWD150)], keep: mergeKeep(CROWD150), script: (n) => combo(n) },
  fieldcrowd100: { desc: "field: the towerfoot courtyard sealed with ~100 enemies (its wave + 90), AI on, blade-string loop", scene: "field", setup: [["placePlayer", [62, -26, 0]], ...spawns(FIELD_CROWD100)], keep: mergeKeep(FIELD_CROWD100), script: (n) => combo(n) },
  fieldcrowd150: { desc: "field: the towerfoot courtyard sealed with ~150 enemies (its wave + 140, the cap), AI on, blade-string loop", scene: "field", setup: [["placePlayer", [62, -26, 0]], ...spawns(FIELD_CROWD150)], keep: mergeKeep(FIELD_CROWD150), script: (n) => combo(n) },
};
for (const n of scenarioNames) if (n !== "startup" && n !== "build" && n !== "spawn" && n !== "wave" && !SCENARIOS[n]) fail(`unknown scenario "${n}". Known: ${Object.keys(SCENARIOS).join(", ")}, startup, build, spawn, wave`);

/** View-side switches applied through __game.scene (no product code involved), one extra run each. */
const ABLATIONS = {
  post: "scene.postProcessesEnabled = false (bloom, chromatic aberration, grain, FXAA, tone mapping, MSAA pipeline RT)",
  glow: "every effect layer (GlowLayer) disabled",
  shadows: "scene.shadowsEnabled = false (2048 PCF shadow map)",
  outline: "renderOutline = false on every mesh",
  inkhull: "off = the ink outline drawn by Babylon's own two-step outline (__game.outline('babylon'), as before playtest 2) instead of the inverted hull",
  msaa: "rendering pipeline samples 4 -> 1",
  hud: "HUD hidden (__game.hudDemo('hidden'))",
  pdb: "WebGL context created with preserveDrawingBuffer: false (init script)",
  ctxaa: "WebGL context created with antialias: false (init script; the pipeline's own 4x MSAA target stays)",
  // "what if" switches: turning these OFF applies a candidate optimization, so the saving is its gain
  culling: "frustum culling off (scene.skipFrustumClipping = true): the cost of per-mesh isInFrustum minus extra draws",
  matcheck: "every material frozen (skips per-submesh isReady / effect checks; timing only, visuals may go stale)",
  autoextend: "sun.autoUpdateExtends = false (shadow frustum no longer refit to every caster each frame)",
  static: "static arena meshes (houses, roofs, windows, lamps, floor, tower...) get freezeWorldMatrix() + doNotSyncBoundingInfo",
  enemydraw: "every enemy rig mesh isVisible = false (upper bound of what batching / instancing enemy draws can save; world matrices still update)",
  enemyskin: "the enemy skin part meshes (the kind parts' thin-instance meshes, names ending in Src) isVisible = false",
  enemyglow: "the enemy rigs' own glow meshes (eyes, visor, halo, emblem, orb: every enemy mesh but the skin parts and blobs) isVisible = false",
  blobs: "every blob shadow (the soft disc under each body, names ending in Blob) isVisible = false",
  instance: "PROTOTYPE (timing only, flash / tint colours wrong): every enemy part mesh replaced by an InstancedMesh of the first rig's same part (same parent, outline, shadow)",
  fullres: "render resolution: off = 0.7 of the CSS pixel resolution (engine.setHardwareScalingLevel(1 / 0.7)), a weak-GPU setting",
};
/** Mesh names built by src/view/arena.ts (static for the whole look; the clock hand turns, so it is left out). */
const STATIC_NAMES = ["house", "roof", "window", "neon", "pole", "bulb", "clock", "clockCap", "clockFace", "floor", "rim", "stars", "sunDisc", "corona", "blackSun"];
for (const a of [...ablations.flatMap((x) => x.split("+")), ...abList]) if (!ABLATIONS[a]) fail(`unknown --ablate "${a}". Known: ${Object.keys(ABLATIONS).join(", ")}`);

// ---------------------------------------------------------------- main

await mkdir(OUT, { recursive: true });
const t0 = Date.now();
const result = { ab: {}, date: new Date().toISOString(), dist: args.dist ? DIST : null, viewport, dpr, cpuThrottle, look, models, serve, gpuMode, warmupS, windowS, runs, renderer: null, software: null, scenarios: {}, ablations: {}, startup: null, spawn: null, wave: null, build: null };
let pageErrors = false;

if (args.dist && !(await exists(path.join(DIST, "index.html")))) fail(`--dist ${args.dist}: no index.html there`);
if (serve === "dist" && !args.dist && (!args["no-build"] || !(await exists(path.join(DIST, "index.html"))))) {
  const b0 = Date.now();
  await build({ root, logLevel: "error", build: { outDir: DIST, emptyOutDir: true } });
  result.build = { ms: Date.now() - b0, sizes: await distSizes(DIST) };
  log(`build: ${result.build.ms} ms -> prof/perf-dist (js ${kb(result.build.sizes.js.raw)} KB, gzip ${kb(result.build.sizes.js.gzip)} KB; wasm ${kb(result.build.sizes.wasm.raw)} KB)`);
}

const server = scenarioNames.every((n) => n === "build") ? { base: null, close: async () => undefined } : await startServer();
try {
  for (const name of scenarioNames) {
    if (name === "build") continue; // the build (and its sizes) already ran above
    if (name === "startup") {
      result.startup = await startupRuns(server.base);
      continue;
    }
    if (name === "spawn") {
      result.spawn = await spawnRuns(server.base);
      continue;
    }
    if (name === "wave") {
      result.wave = await waveRuns(server.base);
      continue;
    }
    result.scenarios[name] = await scenarioRuns(server.base, name, []);
    await writeFile(path.join(OUT, "last.json"), JSON.stringify(result, null, 1)); // partial results survive a timeout
    for (const a of ablations) {
      result.ablations[`${name}-no-${a}`] = await scenarioRuns(server.base, name, a.split("+")); // "pdb+ctxaa": both in one run
      await writeFile(path.join(OUT, "last.json"), JSON.stringify(result, null, 1));
    }
  }
} finally {
  await server.close();
}

await writeFile(path.join(OUT, "last.json"), JSON.stringify(result, null, 1));
if (printKey) {
  const v = pick(result, printKey);
  if (typeof v !== "number" || !Number.isFinite(v)) { console.error(`perf: --print ${printKey}: no number (got ${JSON.stringify(v)})`); process.exit(1); }
  console.log(String(v));
} else if (args.json) {
  console.log(JSON.stringify(result, null, 1));
} else {
  printReport(result);
  log(`prof/perf/last.json  (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
}
process.exit(pageErrors ? 1 : 0);

// ---------------------------------------------------------------- server and browser

async function startServer() {
  const headers = args["no-isolate"] ? {} : ISOLATION;
  if (serve === "dist") {
    const s = await preview({ root, logLevel: "error", build: { outDir: DIST }, preview: { port: 5196, strictPort: false, headers } });
    return { base: s.resolvedUrls.local[0], close: () => s.close() };
  }
  const s = await createServer({ root, logLevel: "error", server: { port: 5197, strictPort: false, hmr: false, watch: null, headers } });
  await s.listen();
  return { base: s.resolvedUrls.local[0], close: () => s.close() };
}

async function launch() {
  const runId = `${process.pid}x${++launchSeq}`;
  const browser = await chromium.launch({ channel: "msedge", headless: true, args: [...(gpuMode === "hw" ? HW_ARGS : SW_ARGS), ...COMMON_ARGS, `--perf-run-id=${runId}`] });
  browser.perfRunId = runId;
  return browser;
}

/** Raises this run's Edge processes (browser + its children: GPU, renderers) to High priority. Returns how many. */
function boost(browser) {
  if (args["no-boost"] || process.platform !== "win32") return Promise.resolve(null);
  const id = browser.perfRunId;
  const ps = `$all = Get-CimInstance Win32_Process; $n = 0; foreach ($b in ($all | Where-Object { $_.Name -eq 'msedge.exe' -and $_.CommandLine -like '*--perf-run-id=${id}*' })) { foreach ($p in (@($b) + @($all | Where-Object { $_.ParentProcessId -eq $b.ProcessId }))) { try { (Get-Process -Id $p.ProcessId -ErrorAction Stop).PriorityClass = 'High'; $n++ } catch {} } }; $n`;
  return new Promise((res) => execFile("powershell", ["-NoProfile", "-NonInteractive", "-Command", ps], { timeout: 30000, windowsHide: true }, (e, out) => res(e ? null : Number(String(out).trim()))));
}

/** Renderer string straight from the driver (WEBGL_debug_renderer_info), and whether it is software. */
async function rendererOf(page) {
  const r = await page.evaluate(() => {
    const gl = document.createElement("canvas").getContext("webgl2");
    const ext = gl?.getExtension("WEBGL_debug_renderer_info");
    return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl ? gl.getParameter(gl.RENDERER) : "no WebGL2";
  });
  const software = /swiftshader|software|llvmpipe|basic render/i.test(r);
  if (result.renderer === null) { result.renderer = r; result.software = software; }
  return { renderer: r, software };
}

async function openGame(page, base, scene = "arena") {
  await page.goto(`${base}?paused=1&seed=1&look=${look}&scene=${scene}&models=${models}`);
  await page.waitForFunction(() => window.__game?.ready === true, null, { timeout: 120_000 });
  if (models === "fixtures") {
    // a fixture that fell back to its primitive would measure the wrong thing
    const st = await page.evaluate(() => window.__game.models());
    const bad = st.models.filter((m) => m.status !== "loaded");
    if (bad.length) fail(`fixture models did not load: ${bad.map((m) => `${m.id} ${m.status}`).join(", ")}`);
  }
}

// ---------------------------------------------------------------- frame-time scenarios

async function scenarioRuns(base, name, ablate) {
  // A run CONTENDED by other load on the machine is retried (up to 2x --runs attempts) and left out of
  // the median whenever at least one clean run exists.
  const list = [];
  for (let i = 0; i < runs * 2 && list.filter((r) => !r.contended).length < runs; i++) {
    const quiet = await waitQuiet();
    const browser = await launch();
    try {
      list.push({ ...(await scenarioOnce(browser, base, name, ablate)), quietWait: quiet });
    } finally {
      await browser.close();
    }
    const r = list.at(-1);
    log(`${label(name, ablate)} run ${i + 1}/${runs}${r.contended ? ` CONTENDED (system ${r.systemBusyPct}% busy)` : ``}: cpu p95 ${fmt(r.cpu?.p95)} ms, gpu p95 ${fmt(r.gpu?.p95)} ms, interval p95 ${fmt(r.interval?.p95)} ms, draws ${r.draws?.p50}`);
  }
  const clean = list.filter((r) => !r.contended);
  const use = clean.length ? clean : list;
  return use.length === 1 && list.length === 1 ? list[0] : { ...medianOfRuns(use), cleanRuns: clean.length, runs: list };
}

async function scenarioOnce(browser, base, name, ablate) {
  const sc = SCENARIOS[name];
  const context = await browser.newContext({ viewport, deviceScaleFactor: dpr });
  // shader programs linked while the fight runs (first-use compiles): timestamps, no product code involved
  await context.addInitScript(() => {
    const links = (window.__perfLinks = []);
    for (const P of [WebGL2RenderingContext.prototype, WebGLRenderingContext.prototype]) {
      const link = P.linkProgram;
      P.linkProgram = function (p) { links.push(performance.now()); return link.call(this, p); };
    }
  });
  if (ablate.includes("pdb") || ablate.includes("ctxaa")) {
    await context.addInitScript((o) => {
      const get = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type, attrs) {
        return get.call(this, type, String(type).startsWith("webgl") ? { ...(attrs ?? {}), ...o } : attrs);
      };
    }, { ...(ablate.includes("pdb") ? { preserveDrawingBuffer: false } : {}), ...(ablate.includes("ctxaa") ? { antialias: false } : {}) });
  }
  const page = await context.newPage();
  const errors = watchErrors(page, base);
  await openGame(page, base, sc.scene ?? "arena");
  const boosted = await boost(browser);
  if (cpuThrottle > 1) await (await context.newCDPSession(page)).send("Emulation.setCPUThrottlingRate", { rate: cpuThrottle });
  const gpu = await rendererOf(page);
  await page.keyboard.press("z"); // a user gesture (unbound key): the game unlocks its AudioContext, as for a player
  await page.evaluate(() => window.__game.setCamera(0, 0.3));
  // main-thread time of the setup calls (a spawn builds every rig its pool lacks and draws one frame): the
  // freeze a fresh wave of this size causes
  let setupMs = 0;
  for (const [call, a] of sc.setup) setupMs += await page.evaluate(({ call, a }) => { const t = performance.now(); window.__game[call](...a); return performance.now() - t; }, { call, a });
  setupMs = round(setupMs, 1);
  if (weapon) await page.evaluate((w) => window.__game.weapon(w), weapon);
  await applyAblations(page, ablate);
  const abS = abList.length * abRounds * 2 * (abWindowS + 0.5);
  const scriptFrames = Math.ceil((warmupS + windowS + abS + 20) * 60);
  await page.evaluate((s) => { window.__game.runScript(s, 0); window.__game.setPaused(false); }, sc.script(scriptFrames));
  // warmup: first-use shader compiles and pool growth land here; recorded separately
  const topUp = startTopUp(page, sc.keep, !!sc.meter);
  const warmStart = await page.evaluate(() => { window.__game.perfSample(true); return performance.now(); });
  const linksBefore = await page.evaluate(() => window.__perfLinks.length);
  await page.waitForTimeout(warmupS * 1000);
  const warm = await page.evaluate(() => window.__game.perfSample(false));
  const before = await snap(page);
  let cdp = null;
  if (profile) {
    cdp = await context.newCDPSession(page);
    await cdp.send("Profiler.enable");
    await cdp.send("Profiler.setSamplingInterval", { interval: 250 });
    await cdp.send("Profiler.start");
  }
  await page.evaluate((gpuTimer) => window.__game.perfSample(true, gpuTimer), !args["no-gpu-timer"]);
  const cpu0 = cpuTimes();
  await page.waitForTimeout(windowS * 1000);
  const systemBusyPct = busyPct(cpu0, cpuTimes());
  const data = await page.evaluate(() => window.__game.perfSample(false));
  let prof = null;
  if (cdp) {
    const { profile: p } = await cdp.send("Profiler.stop");
    const file = path.join(OUT, `${label(name, ablate)}.cpuprofile`);
    await writeFile(file, JSON.stringify(p));
    prof = { file: path.relative(root, file), ...summarizeProfile(p) };
  }
  const after = await snap(page);
  if (abList.length && !ablate.length) result.ab[name] = await abWindows(page);
  const spawned = await topUp.stop();
  const shaderLinks = await page.evaluate(({ from, t0 }) => ({ atStartup: from, sinceWarmupMs: window.__perfLinks.slice(from).map((t) => Math.round(t - t0)) }), { from: linksBefore, t0: warmStart }).catch(() => null);
  await page.evaluate(() => window.__game.setPaused(true));
  await context.close();
  if (errors.some((e) => e.startsWith("pageerror") || e.startsWith("error"))) pageErrors = true;
  return { scenario: name, desc: sc.desc, ablate, renderer: gpu.renderer, software: gpu.software, boostedProcesses: boosted, systemBusyPct, contended: systemBusyPct > CONTENDED_PCT, ...summarizeFrames(data, warm), setupMs, sim: { before, after, topUpSpawns: spawned }, shaderLinks, profile: prof, errors };
}

/** Replaces killed enemies once a second (crowd scenarios); returns how many were spawned. */
function startTopUp(page, keep, meter) {
  let spawned = 0, stopped = false, busy = Promise.resolve();
  const timer = keep ? setInterval(() => {
    busy = busy.then(async () => {
      if (stopped) return;
      spawned += await page.evaluate(({ keep, meter }) => {
        const g = window.__game, c = g.enemyCounts();
        if (meter) g.giveMeter(10); // keeps the Trigger Surge running for the whole run
        let n = 0;
        for (const [kind, want, x, z] of keep) {
          const d = want - (c[kind] ?? 0);
          if (d > 0) { g.spawn(kind, Math.min(d, 30), x, z); n += Math.min(d, 30); } // MAX_SPAWN per call
        }
        return n;
      }, { keep, meter }).catch(() => 0);
    });
  }, 1000) : null;
  return { stop: async () => { stopped = true; if (timer) clearInterval(timer); await busy; return spawned; } };
}

async function snap(page) {
  return page.evaluate(() => {
    const s = window.__game.snapshot();
    const alive = s.enemies.filter((e) => e.alive);
    const kinds = {};
    for (const e of alive) kinds[e.kind] = (kinds[e.kind] ?? 0) + 1;
    // scene size: what Babylon walks every frame (enabled = not pooled / hidden)
    const sc = window.__game.scene;
    const on = sc.meshes.filter((m) => m.isEnabled());
    const casters = sc.lights.reduce((a, l) => a + (l.getShadowGenerator?.()?.getShadowMap()?.renderList?.length ?? 0), 0);
    const scene = {
      meshes: sc.meshes.length, enabledMeshes: on.length, outlinedEnabled: on.filter((m) => m.renderOutline).length,
      transformNodes: sc.transformNodes.length, enabledTransformNodes: sc.transformNodes.filter((n) => n.isEnabled()).length,
      materials: sc.materials.length, shadowCasters: casters, effectLayers: sc.effectLayers.length,
      frozenWorldMatrices: sc.meshes.filter((m) => m.isWorldMatrixFrozen).length,
    };
    return { frame: s.frame, enemiesAlive: alive.length, kinds, heroHp: s.player.hp, ko: s.player.hurt.ko, mp: s.player.mp, surgeActive: s.surgeActive, projectiles: s.projectiles.length, style: s.style.name, scene };
  });
}

async function applyAblations(page, ablate, on = false) {
  for (const a of ablate) {
    await page.evaluate(({ a, on, names }) => {
      const g = window.__game, scene = g.scene;
      const keep = (window.__perfAblate ??= { outlined: null, samples: new Map() });
      if (a === "post") scene.postProcessesEnabled = on;
      else if (a === "glow") for (const l of scene.effectLayers) l.isEnabled = on;
      else if (a === "shadows") scene.shadowsEnabled = on;
      else if (a === "outline") {
        if (!on) { keep.outlined = scene.meshes.filter((m) => m.renderOutline); for (const m of keep.outlined) m.renderOutline = false; }
        else { for (const m of keep.outlined ?? []) if (!m.isDisposed()) m.renderOutline = true; keep.outlined = null; }
      } else if (a === "inkhull") g.outline(on ? "ink" : "babylon");
      else if (a === "msaa") {
        for (const p of scene.postProcessRenderPipelineManager.supportedPipelines) {
          if (!("samples" in p)) continue;
          if (!on) { keep.samples.set(p, p.samples); p.samples = 1; } else p.samples = keep.samples.get(p) ?? p.samples;
        }
      } else if (a === "hud") g.hudDemo(on ? "live" : "hidden");
      else if (a === "culling") scene.skipFrustumClipping = !on;
      else if (a === "matcheck") for (const m of scene.materials) { if (on) m.unfreeze(); else m.freeze(); }
      else if (a === "autoextend") {
        // braces matter: an unbraced for / if here swallowed every later else-if (dangling else)
        for (const l of scene.lights) if (l.getClassName() === "DirectionalLight") l.autoUpdateExtends = on;
      } else if (a === "enemydraw" || a === "enemyskin" || a === "enemyglow" || a === "blobs") {
        const enemy = (m) => /^(imp|wisp|brute|gun)[A-Z]/.test(m.name);
        const which = {
          enemydraw: enemy,
          enemyskin: (m) => enemy(m) && m.name.endsWith("Src"),
          enemyglow: (m) => enemy(m) && !m.name.endsWith("Src") && !m.name.endsWith("Blob"),
          blobs: (m) => m.name.endsWith("Blob"),
        }[a];
        keep.hiddenBy ??= {};
        // meshes that appear later (top-up spawns build rigs) are hidden by the per-frame hook while the switch is off
        if (!on) {
          const hide = () => { for (const m of scene.meshes) if (m.isVisible && which(m)) { m.isVisible = false; (keep.hiddenBy[a] ??= new Set()).add(m); } };
          hide();
          keep.hooks ??= {};
          keep.hooks[a] = scene.onBeforeRenderObservable.add(hide);
        } else {
          if (keep.hooks?.[a]) scene.onBeforeRenderObservable.remove(keep.hooks[a]);
          for (const m of keep.hiddenBy[a] ?? []) if (!m.isDisposed()) m.isVisible = true;
          keep.hiddenBy[a] = null;
        }
      } else if (a === "instance") {
        if (!on) {
          const sg = scene.lights.map((l) => l.getShadowGenerator?.()).find(Boolean);
          const casters = new Set(sg?.getShadowMap()?.renderList ?? []);
          const src = new Map();
          keep.inst = [];
          for (const m of scene.meshes.slice()) {
            if (m.getClassName() !== "Mesh" || !/^(imp|wisp|brute|gun)[A-Z]/.test(m.name) || m.name.endsWith("Blob")) continue;
            const s0 = src.get(m.name);
            if (!s0) { src.set(m.name, m); continue; }
            const inst = s0.createInstance(m.name + "I");
            inst.parent = m.parent;
            inst.position.copyFrom(m.position);
            if (m.rotationQuaternion) inst.rotationQuaternion = m.rotationQuaternion.clone(); else inst.rotation.copyFrom(m.rotation);
            inst.scaling.copyFrom(m.scaling);
            inst.isPickable = false;
            if (casters.has(m)) sg.addShadowCaster(inst, false);
            const was = m.isEnabled(false);
            inst.setEnabled(was);
            m.setEnabled(false);
            keep.inst.push([m, inst, was]);
          }
          console.log("INSTANCE converted " + keep.inst.length + " meshes into instances of " + src.size + " sources");
        } else {
          for (const [m, inst, was] of keep.inst ?? []) { inst.dispose(); m.setEnabled(was); }
          keep.inst = null;
        }
      } else if (a === "fullres") {
        const e = scene.getEngine();
        if (!on) { keep.level = e.getHardwareScalingLevel(); e.setHardwareScalingLevel(1 / 0.7); } else e.setHardwareScalingLevel(keep.level ?? 1);
      } else if (a === "static") {
        for (const m of scene.meshes) {
          if (!names.includes(m.name)) continue;
          if (on) { m.unfreezeWorldMatrix(); m.doNotSyncBoundingInfo = false; }
          else { m.computeWorldMatrix(true); m.freezeWorldMatrix(); m.doNotSyncBoundingInfo = true; }
        }
      }
    }, { a, on, names: STATIC_NAMES });
  }
}

/** Same page, same fight: per round and switch, one window with it on and one with it off. */
async function abWindows(page) {
  const out = {};
  const measure = async () => {
    await page.evaluate((gpuTimer) => window.__game.perfSample(true, gpuTimer), !args["no-gpu-timer"]);
    const c0 = cpuTimes();
    await page.waitForTimeout(abWindowS * 1000);
    const sys = busyPct(c0, cpuTimes());
    const s = summarizeFrames(await page.evaluate(() => window.__game.perfSample(false)), null);
    return { sys, cpuP50: s.cpu.p50, cpuMean: s.cpu.mean, cpuP95: s.cpu.p95, gpuP50: s.gpu?.p50 ?? null, gpuMean: s.gpu?.mean ?? null, gpuP95: s.gpu?.p95 ?? null, draws: s.draws.p50, active: s.active.p50, scene: s.phases.scene.p50, rtt: s.phases.sceneRttMs.p50, evalMs: s.phases.sceneEvalMs.p50, drawMs: s.phases.sceneDrawMs.p50 };
  };
  for (const a of abList) {
    const rounds = [];
    for (let r = 0; r < abRounds; r++) {
      const on = await measure();
      await applyAblations(page, [a], false);
      await page.waitForTimeout(300);
      const off = await measure();
      await applyAblations(page, [a], true);
      await page.waitForTimeout(300);
      rounds.push({ on, off });
    }
    const clean = rounds.filter((x) => x.on.sys <= CONTENDED_PCT && x.off.sys <= CONTENDED_PCT);
    const use = clean.length ? clean : rounds;
    const med = (sel) => median(use.map(sel));
    const d = (k) => (med((x) => x.on[k]) === null ? null : round(med((x) => x.on[k] - x.off[k]), 3));
    out[a] = {
      desc: ABLATIONS[a], rounds, cleanRounds: clean.length,
      on: { cpuP50: med((x) => x.on.cpuP50), cpuP95: med((x) => x.on.cpuP95), gpuP50: med((x) => x.on.gpuP50), gpuP95: med((x) => x.on.gpuP95), draws: med((x) => x.on.draws), scene: med((x) => x.on.scene) },
      savedByOff: { cpuP50: d("cpuP50"), cpuMean: d("cpuMean"), cpuP95: d("cpuP95"), gpuP50: d("gpuP50"), gpuMean: d("gpuMean"), gpuP95: d("gpuP95"), draws: d("draws"), active: d("active"), scene: d("scene"), rtt: d("rtt"), evalMs: d("evalMs"), drawMs: d("drawMs") },
    };
    const v = out[a].savedByOff;
    log(`  ab ${a}: switching it off saves cpu p50 ${fmt(v.cpuP50)} / p95 ${fmt(v.cpuP95)} ms, gpu p50 ${fmt(v.gpuP50)} / p95 ${fmt(v.gpuP95)} ms, ${v.draws} draws (clean rounds ${clean.length}/${rounds.length})`);
  }
  return out;
}

// ---------------------------------------------------------------- spawn waves

/**
 * Main-thread block of one __game.spawn call (sim spawn + the frame it draws, where TargetRigs builds any
 * rig its pool lacks): a fresh page (empty pools: every rig is built) vs the same wave after clearEnemies
 * (pooled rigs). One plain render is timed first as the reference. Median over --runs fresh pages.
 */
/**
 * A big first wave in the running game (fresh page: only the prewarmed rig pools): the hero idles at (0, -6), the
 * loop runs, then one `__game.spawnWave` puts the crowd100 / crowd150 mix into the sim WITHOUT drawing, so the next
 * frames meet every new enemy, as with a courtyard wave. Per wave size (--wave, default 100,150): the spawn call's
 * own time, the worst frame (CPU of the rAF tick) and the worst frame interval in the 4 s after it, how many
 * intervals passed 33 ms, and how many frames until every enemy has a visible rig. Median over --runs fresh pages.
 */
async function waveRuns(base) {
  const sizes = (args.wave ?? "100,150").split(",").map((v) => int(v, 1, 150, "--wave"));
  const out = {};
  for (const size of sizes) {
    const groups = size >= 150 ? CROWD150 : size >= 100 ? CROWD100 : CROWD60;
    const list = [];
    for (let i = 0; i < runs; i++) {
      const quiet = await waitQuiet();
      const browser = await launch();
      try {
        const context = await browser.newContext({ viewport, deviceScaleFactor: dpr });
        const page = await context.newPage();
        const errors = watchErrors(page, base);
        await openGame(page, base);
        await boost(browser);
        await page.keyboard.press("z"); // a user gesture: the game unlocks its AudioContext, as for a player
        await page.evaluate(() => { const g = window.__game; g.setCamera(0, 0.3); g.placePlayer(0, -6, 0); g.setPaused(false); });
        await page.waitForTimeout(1500);
        const c0 = cpuTimes();
        await page.evaluate(() => window.__game.perfSample(true));
        await page.waitForTimeout(500);
        const spawnMs = await page.evaluate((gs) => { const t = performance.now(); window.__game.spawnWave(gs); return performance.now() - t; }, groups);
        // frames until every enemy's rig is bound and shown (rigs bound later pop in later)
        const shown = await page.evaluate(async () => {
          const g = window.__game;
          for (let f = 0; f < 600; f++) {
            await new Promise((r) => requestAnimationFrame(r));
            const s = g.rigStatus?.();
            if (!s || s.unbound === 0) return { frames: f + 1, status: s ?? null };
          }
          return { frames: -1, status: g.rigStatus?.() ?? null };
        });
        await page.waitForTimeout(3500);
        const d = await page.evaluate(() => window.__game.perfSample(false));
        const sys = busyPct(c0, cpuTimes());
        const cpu = d.cpu.slice(1), iv = d.interval.slice(1);
        const r = { spawnMs: round(spawnMs, 1), maxFrameCpuMs: round(Math.max(...cpu), 1), maxIntervalMs: round(Math.max(...iv), 1), over33: iv.filter((v) => v > 33.4).length, framesToShowAll: shown.frames, frames: cpu.length, cpuP50: stats(cpu).p50, systemBusyPct: sys, contended: sys > CONTENDED_PCT, quietWait: quiet, errors };
        if (errors.some((e) => e.startsWith("pageerror") || e.startsWith("error"))) pageErrors = true;
        list.push(r);
        log(`wave ${size} run ${i + 1}/${runs}${r.contended ? ` CONTENDED (system ${sys}% busy)` : ""}: spawn call ${r.spawnMs} ms, worst frame ${r.maxFrameCpuMs} ms, worst interval ${r.maxIntervalMs} ms, ${r.over33} intervals > 33 ms, all shown after ${r.framesToShowAll} frames`);
        await context.close();
      } finally {
        await browser.close();
      }
    }
    const med = (sel) => median(list.map(sel));
    out[size] = { spawnMs: med((r) => r.spawnMs), maxFrameCpuMs: med((r) => r.maxFrameCpuMs), maxIntervalMs: med((r) => r.maxIntervalMs), over33: med((r) => r.over33), framesToShowAll: med((r) => r.framesToShowAll), runs: list };
  }
  return out;
}

async function spawnRuns(base) {
  const WAVE = [["imp", 8], ["brute", 2], ["gunner", 2], ["wisp", 2]];
  const list = [];
  for (let i = 0; i < runs; i++) {
    const quiet = await waitQuiet();
    const browser = await launch();
    try {
      const context = await browser.newContext({ viewport, deviceScaleFactor: dpr });
      await context.addInitScript(() => {
        const L = (window.__perfLinks = []);
        for (const P of [WebGL2RenderingContext.prototype, WebGLRenderingContext.prototype]) { const l = P.linkProgram; P.linkProgram = function (p) { L.push(performance.now()); return l.call(this, p); }; }
      });
      const page = await context.newPage();
      await openGame(page, base);
      await boost(browser);
      const c0 = cpuTimes();
      const r = await page.evaluate((wave) => {
        const g = window.__game, t = (f) => { const a = performance.now(); f(); return Math.round((performance.now() - a) * 10) / 10; };
        g.placePlayer(0, -6, 0);
        g.render();
        const out = { renderMs: t(() => g.render()), cold: {}, pooled: {}, linksCold: 0 };
        const n0 = window.__perfLinks.length;
        for (const [kind, n] of wave) out.cold[kind] = t(() => g.spawn(kind, n, 0, 0));
        out.linksCold = window.__perfLinks.length - n0;
        g.clearEnemies();
        for (const [kind, n] of wave) out.pooled[kind] = t(() => g.spawn(kind, n, 0, 0));
        out.coldWaveMs = Object.values(out.cold).reduce((a, b) => a + b, 0);
        out.pooledWaveMs = Object.values(out.pooled).reduce((a, b) => a + b, 0);
        return out;
      }, WAVE);
      r.systemBusyPct = busyPct(c0, cpuTimes());
      r.quietWait = quiet;
      list.push(r);
      await context.close();
      log(`spawn run ${i + 1}/${runs}: wave of 8 imps + 2 brutes + 2 gunners + 2 wisps: cold ${r.coldWaveMs} ms, pooled ${r.pooledWaveMs} ms (one render ${r.renderMs} ms), ${r.linksCold} shader programs linked`);
    } finally {
      await browser.close();
    }
  }
  return { wave: WAVE, coldWaveMs: median(list.map((r) => r.coldWaveMs)), pooledWaveMs: median(list.map((r) => r.pooledWaveMs)), coldImp8Ms: median(list.map((r) => r.cold.imp)), pooledImp8Ms: median(list.map((r) => r.pooled.imp)), renderMs: median(list.map((r) => r.renderMs)), runs: list };
}

// ---------------------------------------------------------------- startup

async function startupRuns(base) {
  const list = [];
  for (let i = 0; i < runs; i++) {
    const quiet = await waitQuiet();
    const browser = await launch(); // fresh profile: empty HTTP cache, code cache and GPU program cache
    try {
      const context = await browser.newContext({ viewport, deviceScaleFactor: dpr });
      await context.addInitScript(STARTUP_PROBE);
      const page = await context.newPage();
      const errors = watchErrors(page, base);
      const c0 = cpuTimes();
      const cold = await loadTimed(page, base);
      const c1 = cpuTimes();
      const warm = await loadTimed(page, base);
      cold.systemBusyPct = busyPct(c0, c1);
      warm.systemBusyPct = busyPct(c1, cpuTimes());
      await rendererOf(page);
      await context.close();
      if (errors.some((e) => e.startsWith("pageerror") || e.startsWith("error"))) pageErrors = true;
      list.push({ cold, warm, errors, quietWait: quiet });
      log(`startup run ${i + 1}/${runs}: cold ${cold.readyMs} ms, warm ${warm.readyMs} ms (havok ${cold.wasmMs} ms, ${cold.programs} programs, link waits ${cold.linkWaitMs} ms)`);
    } finally {
      await browser.close();
    }
  }
  const med = (sel) => median(list.map(sel));
  return {
    cold: { readyMs: med((r) => r.cold.readyMs), heapMB: med((r) => r.cold.heapMB) },
    warm: { readyMs: med((r) => r.warm.readyMs), heapMB: med((r) => r.warm.heapMB) },
    runs: list,
  };
}

/** Init script: timestamps for the Havok wasm, shader programs and the moment __game appears (no product code). */
function STARTUP_PROBE() {
  const T = (window.__startup = { wasm: [], programs: 0, shaders: 0, linkWaitMs: 0, readyAt: null });
  for (const name of ["instantiateStreaming", "instantiate", "compileStreaming", "compile"]) {
    const f = WebAssembly[name];
    if (!f) continue;
    WebAssembly[name] = function (...a) {
      const s = performance.now();
      const p = f.apply(this, a);
      Promise.resolve(p).then(() => T.wasm.push({ fn: name, start: s, end: performance.now() }), () => undefined);
      return p;
    };
  }
  for (const P of [WebGL2RenderingContext.prototype, WebGLRenderingContext.prototype]) {
    const link = P.linkProgram, cs = P.compileShader, gpp = P.getProgramParameter, gsp = P.getShaderParameter;
    P.linkProgram = function (p) { T.programs++; return link.call(this, p); };
    P.compileShader = function (s) { T.shaders++; return cs.call(this, s); };
    P.getProgramParameter = function (p, n) { const s = performance.now(); const r = gpp.call(this, p, n); T.linkWaitMs += performance.now() - s; return r; };
    P.getShaderParameter = function (sh, n) { const s = performance.now(); const r = gsp.call(this, sh, n); T.linkWaitMs += performance.now() - s; return r; };
  }
  let g;
  Object.defineProperty(window, "__game", { configurable: true, get: () => g, set: (v) => { g = v; if (T.readyAt === null) T.readyAt = performance.now(); } });
}

async function loadTimed(page, base) {
  await page.goto(`${base}?seed=1&look=plaza`);
  await page.waitForFunction(() => window.__game?.ready === true && window.__startup?.readyAt !== null, null, { timeout: 120_000 });
  return page.evaluate(() => {
    const T = window.__startup, r2 = (v) => Math.round(v);
    const nav = performance.getEntriesByType("navigation")[0];
    const res = performance.getEntriesByType("resource");
    const fcp = performance.getEntriesByName("first-contentful-paint")[0];
    const sum = (f) => res.filter(f).reduce((a, e) => a + (e.transferSize || e.encodedBodySize || 0), 0);
    const lastEnd = (f) => r2(Math.max(0, ...res.filter(f).map((e) => e.responseEnd)));
    const wasm = T.wasm.filter((w) => w.fn.startsWith("instantiate"));
    return {
      readyMs: r2(T.readyAt),
      fcpMs: fcp ? r2(fcp.startTime) : null,
      domContentLoadedMs: nav ? r2(nav.domContentLoadedEventEnd) : null,
      jsLoadedMs: lastEnd((e) => e.name.endsWith(".js")),
      jsBytes: sum((e) => e.name.endsWith(".js")),
      wasmLoadedMs: lastEnd((e) => e.name.endsWith(".wasm")),
      wasmStartMs: wasm.length ? r2(wasm[0].start) : null,
      wasmMs: wasm.length ? r2(wasm.reduce((a, w) => a + (w.end - w.start), 0)) : null,
      programs: T.programs,
      shaders: T.shaders,
      linkWaitMs: r2(T.linkWaitMs),
      requests: res.length,
      heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null,
    };
  });
}

// ---------------------------------------------------------------- analysis

function summarizeFrames(d, warm) {
  const n = d.cpu.length;
  const idx = [...Array(n).keys()].slice(1); // the first row's interval is unknown
  const col = (k) => idx.map((i) => d[k][i]);
  const intervals = col("interval");
  const heap = d.heapMB.filter((v) => v >= 0);
  let alloc = 0, gcDrops = 0;
  for (let i = 1; i < heap.length; i++) {
    const dv = heap[i] - heap[i - 1];
    if (dv > 0) alloc += dv;
    else if (dv < -1) gcDrops++;
  }
  const seconds = intervals.reduce((a, b) => a + b, 0) / 1000;
  const steps = col("steps").reduce((a, b) => a + b, 0);
  return {
    frames: n,
    seconds: round(seconds, 2),
    fps: round((n - 1) / Math.max(seconds, 1e-3), 1),
    simHz: round(steps / Math.max(seconds, 1e-3), 1),
    cpu: stats(col("cpu")),
    gpu: d.gpu.length ? stats(d.gpu) : null,
    gpuSamples: d.gpu.length,
    interval: stats(intervals),
    dropped: intervals.filter((v) => v > DROP_MS).length,
    droppedPct: round((100 * intervals.filter((v) => v > DROP_MS).length) / Math.max(1, intervals.length), 1),
    phases: {
      stepMs: stats(col("stepMs")), stepsPerFrame: stats(col("steps")), view: stats(col("view")), audio: stats(col("audio")),
      hud: stats(col("hud")), misc: stats(col("misc")), scene: stats(col("scene")),
      sceneEvalMs: stats(col("evalMs")), sceneRttMs: stats(col("rttMs")), sceneDrawMs: stats(col("drawMs")),
    },
    draws: stats(col("draws")),
    active: stats(col("active")),
    // floor = lowest heap in each half of the window (after the GCs): a floor that keeps rising is a leak
    heap: heap.length ? { startMB: heap[0], endMB: heap.at(-1), maxMB: Math.max(...heap), floorFirstHalfMB: Math.min(...heap.slice(0, heap.length >> 1)), floorSecondHalfMB: Math.min(...heap.slice(heap.length >> 1)), allocMBps: round(alloc / Math.max(seconds, 1e-3), 2), gcDrops } : null,
    warmup: warm && warm.cpu.length > 1 ? { frames: warm.cpu.length, cpuMax: Math.max(...warm.cpu), cpuP95: stats(warm.cpu.slice(1)).p95, intervalMax: Math.max(...warm.interval.slice(1)), spikes: spikes(warm) } : null,
    truncated: d.truncated,
  };
}

/**
 * The 5 slowest frames of a sample set (first-use hitches during warmup): when they happened (ms since
 * sampling started, ~sim frame = t / 16.7 after the script start) and which phase took the time.
 */
function spikes(d) {
  let t = 0;
  const rows = d.cpu.map((cpu, i) => {
    t += i ? d.interval[i] : 0;
    return { i, tMs: Math.round(t), cpu, interval: d.interval[i], steps: d.steps[i], stepMs: d.stepMs[i], view: d.view[i], audio: d.audio[i], hud: d.hud[i], scene: d.scene[i], rttMs: d.rttMs[i], draws: d.draws[i] };
  });
  return rows.sort((x, y) => Math.max(y.cpu, y.interval) - Math.max(x.cpu, x.interval)).slice(0, 5);
}

/**
 * CPU profile -> self time per game phase and the top self / inclusive functions. Phases are assigned
 * root-first through the game's own hooks (src/game.ts step / render): World.step = sim, View.render =
 * view, drawHud = hud, playEvents / setListener / setArea = audio, Babylon Scene.render = scene; anything
 * else in the render hook = renderMisc, Babylon outside the hooks = engine (frame begin/end).
 */
function summarizeProfile(p) {
  const byId = new Map(p.nodes.map((n) => [n.id, n]));
  const parent = new Map();
  for (const n of p.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
  const self = new Map();
  const dur = [];
  let t = p.startTime;
  const stamps = [];
  for (const d of p.timeDeltas) stamps.push((t += d));
  for (let i = 0; i < p.samples.length; i++) {
    const ms = ((i + 1 < stamps.length ? stamps[i + 1] : p.endTime) - stamps[i]) / 1000;
    dur.push(ms);
    self.set(p.samples[i], (self.get(p.samples[i]) ?? 0) + ms);
  }
  const TERMINAL = new Set(["sim", "view", "hud", "audio", "scene", "gc", "idle", "program"]);
  const isLib = (u) => u.includes("/node_modules/") || u.includes("@babylonjs");
  const step = (n, up) => {
    const f = n.callFrame, u = f.url, fn = f.functionName;
    if (fn === "(garbage collector)") return "gc";
    if (fn === "(idle)") return "idle";
    if (fn === "(program)") return "program";
    if (up && TERMINAL.has(up)) return up;
    if (u.includes("/src/sim/world.ts") && fn === "step") return "sim";
    if (u.includes("/src/game.ts") && fn === "step") return "input";
    if (u.includes("/src/game.ts") && fn === "render") return "renderMisc";
    if (up === "renderMisc") {
      if (u.includes("/src/view/view.ts") && fn === "render") return "view";
      if (u.includes("/src/game.ts") && fn === "drawHud") return "hud";
      if (fn === "playEvents" || fn === "setListener" || fn === "setArea") return "audio";
      if (fn === "render" && isLib(u)) return "scene";
    }
    if (up) return up;
    return isLib(u) ? "engine" : null;
  };
  const cat = new Map();
  const catOf = (id) => {
    if (cat.has(id)) return cat.get(id);
    const c = step(byId.get(id), parent.has(id) ? catOf(parent.get(id)) : null);
    cat.set(id, c);
    return c;
  };
  const keyOf = (f) => {
    const isWasm = f.url.startsWith("wasm://") || /.wasm/.test(f.url);
    return `${f.functionName || "(anonymous)"} ${isWasm ? "[wasm]" : shortUrl(f.url)}${f.lineNumber >= 0 && !isWasm ? `:${f.lineNumber + 1}` : ""}`;
  };
  const phases = {}, fns = new Map(), incl = new Map();
  let total = 0, wasm = 0;
  for (const [id, ms] of self) {
    total += ms;
    const n = byId.get(id), c = catOf(id) ?? "other";
    phases[c] = (phases[c] ?? 0) + ms;
    const f = n.callFrame;
    if (f.url.startsWith("wasm://") || /.wasm/.test(f.url)) wasm += ms;
    const key = keyOf(f);
    fns.set(key, (fns.get(key) ?? 0) + ms);
  }
  // inclusive time: each function counted once per sample however often it recurses
  for (let i = 0; i < p.samples.length; i++) {
    const seen = new Set();
    for (let id = p.samples[i]; id !== undefined; id = parent.get(id)) {
      const n = byId.get(id);
      if (!n || n.callFrame.functionName === "(root)" || n.callFrame.functionName === "(idle)") continue;
      const k = keyOf(n.callFrame);
      if (seen.has(k)) continue;
      seen.add(k);
      incl.set(k, (incl.get(k) ?? 0) + dur[i]);
    }
  }
  const busy = total - (phases.idle ?? 0);
  const pct = (v) => round((100 * v) / Math.max(busy, 1e-6), 1);
  const rank = (m, n) => [...m].filter(([k]) => !k.startsWith("(idle)") && !k.startsWith("(root)")).sort((x, y) => y[1] - x[1]).slice(0, n).map(([k, v]) => ({ fn: k, ms: round(v, 1), pct: pct(v) }));
  return {
    totalMs: round(total, 1),
    busyMs: round(busy, 1),
    idlePct: round((100 * (phases.idle ?? 0)) / Math.max(total, 1e-6), 1),
    phasesPctOfBusy: Object.fromEntries(Object.entries(phases).filter(([k]) => k !== "idle").sort((x, y) => y[1] - x[1]).map(([k, v]) => [k, pct(v)])),
    wasmPctOfBusy: pct(wasm),
    top: rank(fns, 30),
    inclusive: rank(incl, 45),
  };
}

function shortUrl(u) {
  if (!u) return "(native)";
  const m = /node_modules\/(?:\.vite\/deps\/)?(@babylonjs\/[^/]+\/.*?)(?:\?.*)?$/.exec(u) ?? /(\/src\/.*?)(?:\?.*)?$/.exec(u);
  return m ? m[1] : u.replace(/^https?:\/\/[^/]+/, "");
}

async function distSizes(dir) {
  const files = await walk(dir);
  const out = { js: { raw: 0, gzip: 0, files: 0 }, wasm: { raw: 0, gzip: 0 }, css: { raw: 0, gzip: 0 }, fonts: { raw: 0 }, maps: { raw: 0 }, biggest: [] };
  for (const f of files) {
    const buf = await readFile(f);
    const ext = path.extname(f);
    if (ext === ".js") { out.js.raw += buf.length; out.js.gzip += gzipSync(buf).length; out.js.files++; }
    else if (ext === ".wasm") { out.wasm.raw += buf.length; out.wasm.gzip += gzipSync(buf).length; }
    else if (ext === ".css") { out.css.raw += buf.length; out.css.gzip += gzipSync(buf).length; }
    else if (ext === ".woff" || ext === ".woff2") out.fonts.raw += buf.length;
    else if (ext === ".map") out.maps.raw += buf.length;
    if (ext !== ".map") out.biggest.push([path.relative(dir, f).replaceAll("\\", "/"), buf.length]);
  }
  out.biggest = out.biggest.sort((a, b) => b[1] - a[1]).slice(0, 5);
  return out;
}

async function walk(dir) {
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...(await walk(p)));
    else out.push(p);
  }
  return out;
}

// ---------------------------------------------------------------- reporting

function printReport(r) {
  const sw = r.software ? "  !! SOFTWARE RENDERER (SwiftShader): GPU numbers are not the real GPU" : "  [hardware]";
  log(`renderer: ${r.renderer}${sw}`);
  log(`viewport ${r.viewport.width}x${r.viewport.height} @${r.dpr}x, serve ${r.serve}, warmup ${r.warmupS} s, window ${r.windowS} s, runs ${r.runs}`);
  const rows = [...Object.entries(r.scenarios), ...Object.entries(r.ablations)];
  if (rows.length) {
    log("");
    log(pad("scenario", 22) + pad("fps", 6) + pad("cpu p50/p95/p99/max ms", 26) + pad("gpu p50/p95 ms", 16) + pad("interval p50/p95", 18) + pad("drop%", 7) + pad("draws", 7) + pad("active", 8) + pad("sim/view/hud/scene p50 ms", 28) + pad("enemies", 9) + pad("setup ms", 10) + "sys cpu%");
    for (const [name, s] of rows) {
      const ph = s.phases;
      log(pad(name, 22) + pad(fmt(s.fps), 6) + pad(`${fmt(s.cpu?.p50)}/${fmt(s.cpu?.p95)}/${fmt(s.cpu?.p99)}/${fmt(s.cpu?.max)}`, 26) +
        pad(s.gpu ? `${fmt(s.gpu.p50)}/${fmt(s.gpu.p95)}` : "n/a", 16) + pad(`${fmt(s.interval?.p50)}/${fmt(s.interval?.p95)}`, 18) + pad(fmt(s.droppedPct), 7) +
        pad(String(s.draws?.p50 ?? "-"), 7) + pad(String(s.active?.p50 ?? "-"), 8) +
        pad(`${fmt(ph?.stepMs.p50)}/${fmt(ph?.view.p50)}/${fmt(ph?.hud.p50)}/${fmt(ph?.scene.p50)}`, 28) +
        pad(`${s.sim?.before?.enemiesAlive ?? "-"}->${s.sim?.after?.enemiesAlive ?? "-"}`, 9) + pad(fmt(s.setupMs), 10) + `${fmt(s.systemBusyPct)}${s.contended ? " CONTENDED" : ""}`);
    }
    for (const [name, s] of rows) {
      if (!s.profile) continue;
      log(`\nprofile ${name}: ${s.profile.file} (open in DevTools > Performance); busy ${s.profile.busyMs} ms of ${s.profile.totalMs} ms (idle ${s.profile.idlePct}%)`);
      log(`  phases % of busy: ${Object.entries(s.profile.phasesPctOfBusy).map(([k, v]) => `${k} ${v}`).join(", ")}; wasm (Havok) ${s.profile.wasmPctOfBusy}`);
      log("  top self:");
      for (const f of s.profile.top.slice(0, 12)) log(`    ${pad(fmt(f.pct) + "%", 8)}${f.fn}`);
      log("  top inclusive:");
      for (const f of s.profile.inclusive.slice(0, 20)) log(`    ${pad(fmt(f.pct) + "%", 8)}${f.fn}`);
    }
  }
  if (r.wave) {
    for (const [size, w] of Object.entries(r.wave)) {
      log(`\nwave of ${size} (median of ${w.runs.length} fresh pages): spawn call ${w.spawnMs} ms, worst frame ${w.maxFrameCpuMs} ms, worst interval ${w.maxIntervalMs} ms, ${w.over33} intervals > 33 ms, every rig shown after ${w.framesToShowAll} frames`);
    }
  }
  if (r.startup) {
    const c = r.startup.runs[0].cold, w = r.startup.runs[0].warm;
    log(`\nstartup (median of ${r.startup.runs.length}): cold ${r.startup.cold.readyMs} ms, warm ${r.startup.warm.readyMs} ms to __game.ready`);
    log(`  cold: fcp ${c.fcpMs} ms, js loaded ${c.jsLoadedMs} ms (${kb(c.jsBytes)} KB), havok wasm start ${c.wasmStartMs} ms took ${c.wasmMs} ms, ${c.programs} shader programs, sync link/compile waits ${c.linkWaitMs} ms`);
    log(`  warm: fcp ${w.fcpMs} ms, js loaded ${w.jsLoadedMs} ms, havok ${w.wasmMs} ms, ${w.programs} programs, link waits ${w.linkWaitMs} ms`);
  }
  if (r.build) {
    const s = r.build.sizes;
    log(`\nbuild ${r.build.ms} ms: js ${kb(s.js.raw)} KB (gzip ${kb(s.js.gzip)} KB, ${s.js.files} files), wasm ${kb(s.wasm.raw)} KB (gzip ${kb(s.wasm.gzip)} KB), css ${kb(s.css.raw)} KB, fonts ${kb(s.fonts.raw)} KB`);
  }
}

// ---------------------------------------------------------------- helpers

function cpuTimes() {
  let idle = 0, total = 0;
  for (const c of os.cpus()) {
    const t = c.times;
    idle += t.idle;
    total += t.user + t.nice + t.sys + t.idle + t.irq;
  }
  return { idle, total };
}
function busyPct(a, b) {
  return round(100 * (1 - (b.idle - a.idle) / Math.max(1, b.total - a.total)), 1);
}
/** Waits (up to --wait-quiet s) for 3 consecutive seconds under QUIET_PCT system CPU. */
async function waitQuiet() {
  if (waitQuietS <= 0) return null;
  const t = Date.now();
  let calm = 0, last = 0;
  while (Date.now() - t < waitQuietS * 1000) {
    const a = cpuTimes();
    await new Promise((r) => setTimeout(r, 1000));
    last = busyPct(a, cpuTimes());
    calm = last < QUIET_PCT ? calm + 1 : 0;
    if (calm >= 3) return { waitedS: round((Date.now() - t) / 1000, 1), busyPct: last };
  }
  log(`  (machine still busy after ${waitQuietS} s: ${last}% CPU; measuring anyway, result will be marked CONTENDED if it stays busy)`);
  return { waitedS: waitQuietS, busyPct: last, timedOut: true };
}

function stats(a) {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  const q = (p) => s[Math.min(s.length - 1, Math.max(0, Math.ceil(p * s.length) - 1))];
  return { n: s.length, mean: round(s.reduce((x, y) => x + y, 0) / s.length, 3), p50: round(q(0.5), 3), p95: round(q(0.95), 3), p99: round(q(0.99), 3), max: round(s.at(-1), 3) };
}

/** Median across runs of every number in the per-run results (same shape). */
function medianOfRuns(list) {
  const walkM = (vals) => {
    const v0 = vals[0];
    if (typeof v0 === "number") return median(vals);
    if (v0 && typeof v0 === "object" && !Array.isArray(v0)) {
      const o = {};
      for (const k of Object.keys(v0)) o[k] = walkM(vals.map((v) => v?.[k]));
      return o;
    }
    return v0;
  };
  const { profile: _p, errors: _e, ...rest } = walkM(list);
  return { ...rest, errors: list.flatMap((r) => r.errors) };
}

function median(a) {
  const s = a.filter((v) => typeof v === "number").sort((x, y) => x - y);
  if (!s.length) return null;
  return s.length % 2 ? s[(s.length - 1) / 2] : round((s[s.length / 2 - 1] + s[s.length / 2]) / 2, 3);
}

/** "--print crowd.cpu.p95" (or "cpu.p95" with one scenario) -> a number from the result. */
function pick(r, key) {
  const parts = key.split(".");
  if (parts[0] === "startup") return parts.slice(1).reduce((o, k) => o?.[k], r.startup);
  if (parts[0] === "spawn") return parts.slice(1).reduce((o, k) => o?.[k], r.spawn);
  if (parts[0] === "wave") return parts.slice(1).reduce((o, k) => o?.[k], r.wave);
  if (parts[0] === "build") return parts.slice(1).reduce((o, k) => o?.[k], r.build);
  const all = { ...r.scenarios, ...r.ablations };
  const scen = all[parts[0]] ? parts.shift() : Object.keys(all).length === 1 ? Object.keys(all)[0] : null;
  if (!scen) return undefined;
  return parts.reduce((o, k) => o?.[k], all[scen]);
}

function label(name, ablate) {
  return ablate.length ? `${name}-no-${ablate.join("-")}` : name;
}
function round(v, d) {
  const k = 10 ** d;
  return Math.round(v * k) / k;
}
function fmt(v) {
  return typeof v === "number" ? (Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(2)) : "-";
}
function kb(b) {
  return Math.round(b / 1024);
}
function pad(s, n) {
  return String(s).padEnd(n);
}
async function exists(f) {
  return stat(f).then(() => true, () => false);
}
function parseCli(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) fail(`unexpected argument "${a}"`);
    const k = a.slice(2);
    if (FLAGS.has(k)) out[k] = true;
    else if (i + 1 < argv.length) out[k] = argv[++i];
    else fail(`${a} needs a value`);
  }
  return out;
}
function int(v, min, max, name) {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) fail(`${name} must be an integer ${min}..${max}`);
  return n;
}
function num(v, min, max, name) {
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) fail(`${name} must be a number ${min}..${max}`);
  return n;
}
function readHelp() {
  return "see the header of tools/perf.mjs";
}
function fail(msg) {
  console.error(`perf: ${msg}`);
  process.exit(2);
}
