#!/usr/bin/env node
/**
 * Character light check (round 10, per-look character light): how the characters' materials come out on screen in
 * every arena look, measured, not eyeballed.
 *
 *   npm run charlight-check                                   all cl-* subjects in all four looks
 *   npm run charlight-check -- --look plaza --subject hero-front,hero-back
 *   npm run charlight-check -- --look neon --subject hero-front --ablate   + what each light adds (linear)
 *   npm run charlight-check -- --json qa/captures/charlight-after.json      also writes the numbers
 *
 * Uses the cl-<subject>-<look> screens of tools/screens/charlight.json (same framing as `npm run capture`), with the
 * HUD hidden. Per screen: a pick grid tells which character material covers each pixel (hero / weapons / enemy skin
 * part by file material / dummy; eroded so edges, outlines and FXAA seams do not count), then two shots:
 *   display  exactly what the player sees (bloom, tone mapping, contrast, grain on)
 *   linear   the same frame with the post chain neutralised (no tone mapping / bloom / glow / grain / vignette,
 *            exposure 1/4 so values up to 4 survive 8 bits): the scene's linear HDR colour = (v/255)^2.2 * 4
 * and prints per material: the displayed median colour (and its CIE76 distance to the designed colour when the
 * material has one), the linear median and luminance, and the share of its pixels over the look's bloom threshold
 * (linear luminance x exposure >= threshold: those pixels feed the bloom halo).
 * --ablate adds, per light that touches the subject, the linear colour it contributes (frame with it minus without).
 * --save <dir> keeps both shots per screen. Exits 1 on page errors or when a lit character material (glow parts
 * excepted) has more than 2% of its pixels over the bloom threshold: the character light's bloom guard failed.
 */
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { openGame, parseArgs, root, watchErrors, withBrowser } from "./lib/harness.mjs";
import { decodePng } from "./lib/png.mjs";

const LOOKS = ["plaza", "neon", "golden", "eclipse"];
const SUBJECTS = ["hero-front", "hero-back", "enemies-front", "enemies-back", "dummy-front", "dummy-back"];
const argv = process.argv.slice(2);
const ablate = argv.includes("--ablate");
const args = parseArgs(argv.filter((a) => a !== "--ablate"), fail);
const looks = list(args.look, LOOKS, "--look");
const subjects = list(args.subject, SUBJECTS, "--subject");
/** Pick grid spacing in pixels (--step 2 catches thin parts: trim, collar lining; slower). */
const STEP = Number(args.step ?? 4);
if (!Number.isInteger(STEP) || STEP < 2 || STEP > 8) fail("--step must be an integer 2..8");
const LIN_EXPOSURE = 0.25;

const screens = JSON.parse(await readFile(path.join(root, "tools", "screens", "charlight.json"), "utf8"));
const contract = JSON.parse(await readFile(path.join(root, "design", "models", "contract.json"), "utf8"));
/** Designed colour per game material name: "<prefix>_<contract material>" (hero_heroCoat, sword_metal, dummy_straw ...). */
const designed = new Map();
const PREFIX = { hero: ["hero"], blade: ["sword", "scabbard"], gauntlets: ["gauntlets"], whip: ["whip"], scythe: ["scythe", "scytheThrow"], pistol: ["pistol"], shotgun: ["shotgun"], rocket: ["rocket"], spread: ["spread"], dummy: ["dummy"] };
for (const m of contract.models) for (const p of PREFIX[m.id] ?? []) for (const mat of m.materials) designed.set(`${p}_${mat.name}`, mat.color);

const out = {};
let failed = false;
await withBrowser(5198, async ({ browser, base }) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  for (const look of looks) {
    for (const subject of subjects) {
      const name = `cl-${subject}-${look}`, s = screens[name];
      if (!s) fail(`no screen ${name} in tools/screens/charlight.json`);
      const page = await context.newPage();
      const errors = watchErrors(page, base);
      await openGame(page, base, { paused: "1", seed: "1", look: s.look, ...(s.models ? { models: s.models } : {}) });
      await page.evaluate(([y, p]) => window.__game.setCamera(y, p), s.camera);
      for (const c of s.setup ?? []) await page.evaluate(({ call, args }) => window.__game[call](...args), c);
      await page.evaluate(({ script, frames }) => window.__game.runScript(script, frames), { script: s.script ?? [], frames: s.frames ?? 30 });
      await page.evaluate(() => { window.__game.hudDemo("hidden"); window.__game.render(); });
      const grid = await page.evaluate(pickGrid, STEP);
      const post = await page.evaluate(() => {
        const pp = window.__game.scene.postProcessRenderPipelineManager.supportedPipelines[0];
        return { exposure: pp.imageProcessing.exposure, threshold: pp.bloomThreshold };
      });
      const shot = await page.screenshot();
      const display = decodePng(shot);
      await page.evaluate(linearPass, LIN_EXPOSURE);
      await settle(page);
      const linShot = await page.screenshot();
      const linear = decodePng(linShot);
      if (args.save) {
        await writeFile(path.resolve(root, args.save, `${name}-display.png`), shot);
        await writeFile(path.resolve(root, args.save, `${name}-linear.png`), linShot);
      }
      const rows = aggregate(grid, display, linear, post);
      const lights = {};
      if (ablate) {
        const names = await page.evaluate(() => window.__game.scene.lights.filter((l) => l.isEnabled()).map((l) => l.name));
        for (const [i, ln] of names.entries()) {
          await page.evaluate((i) => { window.__game.scene.lights.filter((l) => l.isEnabled())[i].setEnabled(false); }, i);
          await settle(page);
          const without = aggregate(grid, display, decodePng(await page.screenshot()), post);
          await page.evaluate((ln) => { window.__game.scene.lights.find((l) => l.name === ln && !l.isEnabled()).setEnabled(true); }, ln);
          for (const r of rows) {
            const w = without.find((x) => x.cls === r.cls);
            if (!w) continue;
            const d = r.lin.map((v, k) => v - w.lin[k]);
            if (Math.max(...d.map(Math.abs)) >= 0.01) (lights[r.cls] ??= []).push([`${ln}#${i}`, d]);
          }
        }
        await settle(page);
      }
      out[name] = { post, rows, lights, errors };
      if (errors.some((e) => e.startsWith("pageerror") || e.startsWith("error"))) failed = true;
      print(name, post, rows, lights, errors);
      await page.close();
    }
  }
  await context.close();
});
if (args.json) await writeFile(path.resolve(root, args.json), JSON.stringify(out, null, 2));
// the bloom guard's promise: no lit character material feeds the bloom (glow parts are meant to)
const blooming = Object.entries(out).flatMap(([name, o]) => o.rows.filter((r) => r.lit && r.n >= 30 && r.overPct > 2).map((r) => `${name} ${r.cls} ${r.overPct}%`));
if (blooming.length) {
  console.log(`\nFAIL: lit character materials over the bloom threshold:\n  ${blooming.join("\n  ")}`);
  failed = true;
} else console.log("\nOK: no lit character material over its look's bloom threshold");
process.exit(failed ? 1 : 0);

/** In page: which character material covers each STEP x STEP cell centre (-1 = environment / sky). */
function pickGrid(step) {
  const scene = window.__game.scene, eng = scene.getEngine();
  const W = eng.getRenderWidth(), H = eng.getRenderHeight();
  const OWNERS = new Set(["hero", "imp", "wisp", "brute", "gunner", "dummy"]);
  const ownerOf = (m) => { for (let n = m; n; n = n.parent) if (OWNERS.has(n.name)) return n.name; return null; };
  const pickable = scene.meshes.map((m) => m.isPickable);
  for (const m of scene.meshes) m.isPickable = true;
  const cand = new Set(scene.meshes.filter((m) => m.isEnabled() && m.isVisible && m.visibility > 0));
  const names = [], lit = [], ids = new Map();
  const id = (k, m) => {
    let i = ids.get(k);
    if (i === undefined) {
      i = names.length;
      ids.set(k, i);
      names.push(k);
      lit.push(!!m.material && !m.material.disableLighting); // glow parts (eyes, emblems, edges) are unlit emissive
    }
    return i;
  };
  const matName = (m, face) => {
    const src = m.sourceMesh ?? m;
    const parts = src.metadata?.parts;
    if (parts && face >= 0) {
      const v = src.getIndices()?.[face * 3];
      const r = parts.find((p) => v >= p.v0 && v < p.v1);
      if (r) return "skin:" + r.material;
    }
    return m.material?.name ?? "none";
  };
  // only pick inside the characters' screen rectangle (their world bounding boxes projected): picking the whole
  // screen took most of the run
  const vp = scene.getTransformMatrix().m;
  let rx0 = W, ry0 = H, rx1 = 0, ry1 = 0;
  for (const m of scene.meshes) {
    if (!m.isEnabled() || !m.isVisible || !ownerOf(m) || !m.getTotalVertices()) continue;
    for (const v of m.getBoundingInfo().boundingBox.vectorsWorld) {
      const w = v.x * vp[3] + v.y * vp[7] + v.z * vp[11] + vp[15];
      if (w <= 1e-4) { rx0 = 0; ry0 = 0; rx1 = W; ry1 = H; continue; }
      const sx = ((v.x * vp[0] + v.y * vp[4] + v.z * vp[8] + vp[12]) / w + 1) * 0.5 * W;
      const sy = (1 - (v.x * vp[1] + v.y * vp[5] + v.z * vp[9] + vp[13]) / w) * 0.5 * H;
      rx0 = Math.min(rx0, sx); ry0 = Math.min(ry0, sy); rx1 = Math.max(rx1, sx); ry1 = Math.max(ry1, sy);
    }
  }
  const gw = Math.floor(W / step), gh = Math.floor(H / step), cells = new Array(gw * gh).fill(-1);
  const gx0 = Math.max(0, Math.floor(rx0 / step) - 1), gx1 = Math.min(gw, Math.ceil(rx1 / step) + 1);
  const gy0 = Math.max(0, Math.floor(ry0 / step) - 1), gy1 = Math.min(gh, Math.ceil(ry1 / step) + 1);
  for (let gy = gy0; gy < gy1; gy++) {
    for (let gx = gx0; gx < gx1; gx++) {
      const pi = scene.pick(gx * step + step / 2, gy * step + step / 2, (m) => cand.has(m));
      if (!pi?.hit || !pi.pickedMesh) continue;
      const o = ownerOf(pi.pickedMesh);
      if (o) cells[gy * gw + gx] = id(`${o}:${matName(pi.pickedMesh, pi.faceId)}`, pi.pickedMesh);
    }
  }
  scene.meshes.forEach((m, i) => { m.isPickable = pickable[i]; });
  // the ink outline is drawn over thin parts: those pixels show the outline colour (unlit), not the material
  const ink = scene.meshes.find((m) => m.renderOutline)?.outlineColor;
  return { step, gw, gh, cells, names, lit, ink: ink ? [ink.r, ink.g, ink.b] : null };
}

/** In page: neutral post chain so the screenshot holds the scene's linear colour (see the header). */
function linearPass(exposure) {
  const scene = window.__game.scene;
  const pp = scene.postProcessRenderPipelineManager.supportedPipelines[0];
  pp.bloomEnabled = false;
  pp.grainEnabled = false;
  pp.fxaaEnabled = false;
  const ip = pp.imageProcessing;
  ip.toneMappingEnabled = false;
  ip.contrast = 1;
  ip.vignetteEnabled = false;
  // the view writes the look's exposure every frame (feedback.ts: the perfect-guard pop): override it after that
  const cfg = scene.imageProcessingConfiguration;
  cfg.exposure = exposure;
  scene.onBeforeRenderObservable.add(() => { if (cfg.exposure !== exposure) cfg.exposure = exposure; });
  for (const l of scene.effectLayers) l.isEnabled = false;
}

async function settle(page) {
  for (let i = 0; i < 4; i++) await page.evaluate(() => new Promise((r) => { window.__game.render(); requestAnimationFrame(() => r()); }));
  await page.evaluate(() => window.__game.scene.whenReadyAsync());
  await page.evaluate(() => window.__game.render());
}

function aggregate(grid, display, linear, post) {
  const { step, gw, gh, cells, names, ink } = grid;
  const acc = names.map(() => ({ d: [[], [], []], l: [[], [], []], lum: [], over: 0 }));
  for (let gy = 1; gy < gh - 1; gy++) {
    for (let gx = 1; gx < gw - 1; gx++) {
      const c = cells[gy * gw + gx];
      if (c < 0 || cells[gy * gw + gx - 1] !== c || cells[gy * gw + gx + 1] !== c || cells[(gy - 1) * gw + gx] !== c || cells[(gy + 1) * gw + gx] !== c) continue;
      const x = gx * step + (step >> 1), y = gy * step + (step >> 1);
      const a = acc[c], di = (y * display.width + x) * display.channels, li = (y * linear.width + x) * linear.channels;
      const lin = [0, 1, 2].map((k) => Math.pow(linear.data[li + k] / 255, 2.2) / LIN_EXPOSURE);
      if (ink && lin.every((v, k) => Math.abs(v - ink[k]) < 0.015)) continue;
      for (let k = 0; k < 3; k++) { a.d[k].push(display.data[di + k]); a.l[k].push(lin[k]); }
      const lum = 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
      a.lum.push(lum);
      if (lum * post.exposure >= post.threshold) a.over++;
    }
  }
  const rows = [];
  names.forEach((cls, i) => {
    const a = acc[i], n = a.lum.length;
    if (n < 12) return;
    const disp = a.d.map(median), lin = a.l.map(median);
    const mat = cls.slice(cls.indexOf(":") + 1);
    const want = designed.get(mat) ?? null;
    rows.push({ cls, lit: grid.lit[i], n, display: hex(disp), designed: want, dE: want ? Math.round(deltaE(disp, rgbOf(want))) : null, lin: lin.map((v) => round3(v)), lum: round3(median(a.lum)), lumP90: round3(pct(a.lum, 0.9)), overPct: Math.round((a.over / n) * 100) });
  });
  return rows.sort((p, q) => q.n - p.n);
}

function print(name, post, rows, lights, errors) {
  console.log(`\n${name}  (bloom threshold ${post.threshold} at exposure ${post.exposure})`);
  console.log("  material                      px   display  designed  dE   linear rgb            lum   p90   >bloom");
  for (const r of rows) {
    const cls = r.lit ? r.cls : `${r.cls} (glow)`;
    console.log(`  ${cls.padEnd(28)} ${String(r.n).padStart(5)}  ${r.display}  ${(r.designed ?? "").padEnd(8)} ${r.dE === null ? "   " : String(r.dE).padStart(3)}  ${r.lin.map((v) => v.toFixed(2)).join(" ").padEnd(20)} ${r.lum.toFixed(2)}  ${r.lumP90.toFixed(2)}  ${String(r.overPct).padStart(3)}%`);
    for (const [ln, d] of lights[r.cls] ?? []) console.log(`      + ${ln.padEnd(22)} ${d.map((v) => v.toFixed(2)).join(" ")}`);
  }
  for (const e of errors) console.log(`  ! ${e}`);
}

function median(a) {
  return pct(a, 0.5);
}
function pct(a, q) {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))];
}
function round3(v) {
  return Math.round(v * 1000) / 1000;
}
function hex(c) {
  return "#" + c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
}
function rgbOf(h) {
  return [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
}
function lab(c) {
  const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
  const X = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047, Y = 0.2126 * r + 0.7152 * g + 0.0722 * b, Z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883;
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  return [116 * f(Y) - 16, 500 * (f(X) - f(Y)), 200 * (f(Y) - f(Z))];
}
function deltaE(a, b) {
  const p = lab(a), q = lab(b);
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}
function list(v, all, flag) {
  if (!v) return all;
  const l = v.split(",");
  for (const x of l) if (!all.includes(x)) fail(`${flag}: unknown "${x}" (one of ${all.join(", ")})`);
  return l;
}
function fail(msg) {
  console.error(`charlight-check: ${msg}`);
  process.exit(2);
}
