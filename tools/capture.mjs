#!/usr/bin/env node
/**
 * One-command visual capture of the running game.
 *
 *   npm run capture                      all screens at 1600x900 and 1280x720
 *   npm run capture -- --screen run      one screen (comma-separate several)
 *   npm run capture -- --screen jump --burst 8 --interval 3   frame burst (8 shots, 3 sim frames apart)
 *   npm run capture -- --size 1920x1080  override sizes (comma separated)
 *
 * Screens come from tools/screens.json plus every tools/screens/*.json (one file per area, so
 * parallel work never edits the same file). A screen:
 *   { "look": "plaza", "scene": "field", "camera": [yaw, pitch], "script": [...], "frames": 30,
 *     "setup": [{ "call": "name", "args": [] }],   // __game.<name>(...args) before the script
 *     "after": [{ "call": "name", "args": [] }] }  // after the script, before each shot
 * "scene" is a launch URL param (arena | field, default arena, see src/core/params.ts); it is set once
 * at page load, unlike "setup" calls which run against the already-loaded scene. "models" likewise
 * (on | off | fixtures: the external 3D models, design/models/README.md); the report then lists which
 * model files loaded.
 * Starts a Vite dev server, drives the installed Microsoft Edge (headless) through playwright-core,
 * sets each screen up deterministically (seed 1, paused, scripted input) and writes PNGs to
 * qa/captures/. Prints every path written, console errors, and a JSON state report.
 */
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { openGame, parseArgs, root, watchErrors, withBrowser } from "./lib/harness.mjs";

const outDir = path.join(root, "qa", "captures");
const args = parseArgs(process.argv.slice(2), fail);
const screens = await loadScreens();
const names = args.screen ? args.screen.split(",") : Object.keys(screens);
for (const n of names) if (!screens[n]) fail(`unknown screen "${n}". Known: ${Object.keys(screens).join(", ")}`);
const sizes = (args.size ?? "1600x900,1280x720").split(",").map((s) => {
  const m = /^(\d{3,4})x(\d{3,4})$/.exec(s);
  if (!m) fail(`bad --size "${s}", expected WIDTHxHEIGHT`);
  return { width: Number(m[1]), height: Number(m[2]) };
});
const burst = clampInt(args.burst ?? "1", 1, 60, "--burst");
const interval = clampInt(args.interval ?? "3", 1, 600, "--interval");

await mkdir(outDir, { recursive: true });
const written = [];
const report = {};
let failed = false;
const t0 = Date.now();
await withBrowser(5199, async ({ browser, base }) => {
  for (const size of sizes) {
    const context = await browser.newContext({ viewport: size, deviceScaleFactor: 1 });
    for (const name of names) {
      const s = screens[name];
      const page = await context.newPage();
      const errors = watchErrors(page, base);
      await openGame(page, base, { paused: "1", seed: "1", look: s.look ?? "plaza", ...(s.scene ? { scene: s.scene } : {}), ...(s.models ? { models: s.models } : {}) });
      if (s.camera) await page.evaluate(([y, p]) => window.__game.setCamera(y, p), s.camera);
      await calls(page, s.setup);
      let snap = await page.evaluate(({ script, frames }) => window.__game.runScript(script, frames), { script: s.script ?? [], frames: s.frames ?? 30 });
      for (let i = 0; i < burst; i++) {
        if (i > 0) snap = await page.evaluate((n) => window.__game.advance(n), interval);
        if (s.after) { await calls(page, s.after); await page.evaluate(() => window.__game.render()); }
        const file = path.join(outDir, `${name}-${size.width}${burst > 1 ? `-f${String(i).padStart(2, "0")}` : ""}.png`);
        // SwiftShader needs ~6 s per 1080p frame; the 30 s default fails on busy scenes.
        await page.screenshot({ path: file, timeout: 180_000 });
        written.push(path.relative(root, file));
      }
      const models = s.models ? await page.evaluate(() => window.__game.models()) : undefined;
      // a fixture screen that fell back to a primitive model shows the wrong thing: fail it
      if (s.models === "fixtures") for (const m of models.models) if (m.status !== "loaded") errors.push(`error: fixture model ${m.id} ${m.status}${m.reason ? `: ${m.reason}` : ""}`);
      report[`${name}@${size.width}`] = { snapshot: snap, perf: await page.evaluate(() => window.__game.perf()), ...(models ? { models } : {}), errors };
      if (errors.some((e) => e.startsWith("pageerror") || e.startsWith("error"))) failed = true;
      await page.close();
    }
    await context.close();
  }
});
await writeFile(path.join(outDir, "report.json"), JSON.stringify(report, null, 2));
console.log(written.join("\n"));
console.log(`qa/captures/report.json`);
for (const [k, v] of Object.entries(report)) for (const e of v.errors) console.log(`[${k}] ${e}`);
console.log(`done in ${((Date.now() - t0) / 1000).toFixed(1)}s${failed ? " WITH ERRORS" : ""}`);
process.exit(failed ? 1 : 0);

async function loadScreens() {
  const all = JSON.parse(await readFile(path.join(root, "tools", "screens.json"), "utf8"));
  const dir = path.join(root, "tools", "screens");
  const files = (await readdir(dir).catch(() => [])).filter((f) => f.endsWith(".json")).sort();
  for (const f of files) {
    const more = JSON.parse(await readFile(path.join(dir, f), "utf8"));
    for (const k of Object.keys(more)) if (all[k]) fail(`screen "${k}" defined twice (tools/screens/${f})`);
    Object.assign(all, more);
  }
  return all;
}

/** Runs [{ call, args }] against window.__game; only names that exist there can be called. */
async function calls(page, list = []) {
  for (const c of list) {
    await page.evaluate(({ call, args }) => {
      const fn = window.__game[call];
      if (typeof fn !== "function") throw new Error(`__game.${call} is not a function`);
      return fn.apply(window.__game, args);
    }, { call: String(c.call), args: Array.isArray(c.args) ? c.args : [] });
  }
}

function clampInt(v, min, max, name) {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) fail(`${name} must be an integer ${min}..${max}`);
  return n;
}
function fail(msg) {
  console.error(`capture: ${msg}`);
  process.exit(2);
}
