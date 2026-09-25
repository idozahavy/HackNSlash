#!/usr/bin/env node
/**
 * One-command visual capture of the running game.
 *
 *   npm run capture                      all screens in tools/screens.json at 1600x900 and 1280x720
 *   npm run capture -- --screen run      one screen
 *   npm run capture -- --screen jump --burst 8 --interval 3   frame burst (8 shots, 3 sim frames apart)
 *   npm run capture -- --size 1920x1080  override sizes (comma separated)
 *
 * Starts a Vite dev server, drives the installed Microsoft Edge through playwright-core (no browser
 * download), sets each named screen up deterministically (seed 1, paused, scripted input) and writes
 * PNGs to qa/captures/. Prints every path written, console errors, and a JSON state report.
 */
import { createServer } from "vite";
import { chromium } from "playwright-core";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.join(root, "qa", "captures");
const args = parseArgs(process.argv.slice(2));
const screens = JSON.parse(await readFile(path.join(root, "tools", "screens.json"), "utf8"));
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
const server = await createServer({ root, logLevel: "error", server: { port: 5199, strictPort: false } });
await server.listen();
const base = server.resolvedUrls.local[0];
const browser = await chromium.launch({
  channel: "msedge",
  headless: true,
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
});

const written = [];
const report = {};
let failed = false;
const t0 = Date.now();
try {
  for (const size of sizes) {
    const context = await browser.newContext({ viewport: size, deviceScaleFactor: 1 });
    for (const name of names) {
      const s = screens[name];
      const page = await context.newPage();
      const errors = [];
      page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") errors.push(`${m.type()}: ${m.text()}`); });
      page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
      page.on("response", (r) => { if (r.status() >= 400) errors.push(`http ${r.status()}: ${r.url().replace(base, "/")}`); });
      await page.goto(`${base}?paused=1&seed=1&look=${encodeURIComponent(s.look ?? "plaza")}`);
      await page.waitForFunction(() => window.__game?.ready === true, null, { timeout: 120_000 });
      if (s.camera) await page.evaluate(([y, p]) => window.__game.setCamera(y, p), s.camera);
      let snap = await page.evaluate(({ script, frames }) => window.__game.runScript(script, frames), { script: s.script ?? [], frames: s.frames ?? 30 });
      for (let i = 0; i < burst; i++) {
        if (i > 0) snap = await page.evaluate((n) => window.__game.advance(n), interval);
        const file = path.join(outDir, `${name}-${size.width}${burst > 1 ? `-f${String(i).padStart(2, "0")}` : ""}.png`);
        await page.screenshot({ path: file });
        written.push(path.relative(root, file));
      }
      report[`${name}@${size.width}`] = { snapshot: snap, perf: await page.evaluate(() => window.__game.perf()), errors };
      if (errors.some((e) => e.startsWith("pageerror") || e.startsWith("error"))) failed = true;
      await page.close();
    }
    await context.close();
  }
} finally {
  await browser.close();
  await server.close();
}
await writeFile(path.join(outDir, "report.json"), JSON.stringify(report, null, 2));
console.log(written.join("\n"));
console.log(`qa/captures/report.json`);
for (const [k, v] of Object.entries(report)) for (const e of v.errors) console.log(`[${k}] ${e}`);
console.log(`done in ${((Date.now() - t0) / 1000).toFixed(1)}s${failed ? " WITH ERRORS" : ""}`);
process.exit(failed ? 1 : 0);

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) fail(`unexpected argument "${a}"`);
    out[a.slice(2)] = argv[++i];
  }
  return out;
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
