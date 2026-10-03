#!/usr/bin/env node
/**
 * Model turntable (playtest 2, item 1): every 3D model seen from all sides, above and below, on one labelled
 * contact sheet per model and look, plus measured defects.
 *
 *   npm run model-turntable                                  every model present in public/models/, neutral + plaza
 *   npm run model-turntable -- --id hero,imp --look plaza,neon
 *   npm run model-turntable -- --id hero --focus head --look all
 *   npm run model-turntable -- --models fixtures --strict
 *
 * Views (tools/model-turntable/audit.mjs): 16 azimuths every 22.5 deg at eye level, 4 from 45 deg above, 4 from below
 * on the diagonals (-14 deg = the game camera's lowest pitch, and -30). az 0 = in front of the model, 90 = its right.
 * --look: neutral = flat neutral light, no outline, back faces drawn magenta (inside-out faces, holes, open cards);
 *         plaza | neon | golden | eclipse = the game's rendering in that look (its Stage, character light, rim, ink
 *         outline, glow, bloom; grain off); all = the five. Default neutral,plaza.
 * --focus: model (whole model), head (the hero's head close-up), parts (one sheet per root part where a file has
 *          several: blade sword / scabbard, gauntlets R / L share an origin and overlap), all (default: every one
 *          that applies).
 * --models on | fixtures (design/models/fixtures), --tile <px per view, 240-640, default 360>, --out <dir>,
 * --outline ink | babylon (babylon = Babylon's own outline as the game drew it before playtest 2: before / after).
 *
 * Writes <out>/<id>-<look>.png, hero-head-<look>.png, <id>-<part>-<look>.png and report.json: per model the load
 * status, open shells (per draw, after welding: boundary / non-manifold edges), close layers (vertices lying outside
 * another outlined draw within the outline width of it: what an outline drawn as a depth-writing hull would ink),
 * and per sheet and view the magenta pixels (neutral) and, per part, the pixels the ink outline hides (looks).
 * Every frame is drawn on an explicitly cleared canvas, and every sheet checks itself: a frame with nothing in view,
 * before the model is built and after it is hidden, must equal that mode's clean empty frame (rendered before any
 * model); a difference (views piling up, a model left over from the sheet before) is a TOOL ERROR.
 * Exit 1 on page errors, tool errors or a model that is present but fails to load (or an --id that is not there),
 * 2 on bad arguments. Defects are listed, and fail the run with --strict: back faces in a neutral view (over 30 px or 0.2% of
 * the model's pixels), an open shell, a part the ink outline hides more than 35% of over the 24 views of a
 * whole-model look sheet. --debug-ids also writes the first view's two ID renders per look sheet.
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs, root, watchErrors, withBrowser } from "./lib/harness.mjs";

const LOOKS = ["neutral", "plaza", "neon", "golden", "eclipse"];
const FOCI = ["all", "model", "head", "parts"];
/**
 * Defect: on a whole-model look sheet (the game's scale: the 14 mm outline is ~3 px) the ink outline hides more than
 * this share of a part over all 24 views. The correct outline still covers a part where another part's silhouette
 * line falls on it (about 5-25% for small parts); Babylon's old outline hid 40-100% of layered parts.
 */
const INK_MAX = 0.35;
/** ...for parts with at least this many pixels over all views (a few-pixel sliver is noise). Worst views: at least INK_VIEW_PX. */
const INK_MIN_PX = 400;
const INK_VIEW_PX = 150;
/** Back faces are a defect past this many pixels or this share of the model's pixels in a view. */
const MAGENTA_MIN_PX = 30;
const MAGENTA_SHARE = 0.002;

const argv = process.argv.slice(2);
const strict = argv.includes("--strict");
/** --debug-ids: also write the first view's two ID renders of each look sheet (<sheet>-ids-on.png / -ids-off.png). */
const debugIds = argv.includes("--debug-ids");
const args = parseArgs(argv.filter((a) => a !== "--strict" && a !== "--debug-ids"), fail);
for (const k of Object.keys(args)) if (!["id", "look", "focus", "models", "tile", "out", "outline"].includes(k)) fail(`unknown option --${k}`);
const looks = args.look === "all" ? LOOKS : list(args.look ?? "neutral,plaza", LOOKS, "--look");
const focus = args.focus ?? "all";
if (!FOCI.includes(focus)) fail(`--focus: one of ${FOCI.join(", ")}`);
const source = args.models ?? "on";
if (source !== "on" && source !== "fixtures") fail("--models: on or fixtures");
const tile = Number(args.tile ?? 360);
if (!Number.isInteger(tile) || tile < 240 || tile > 640) fail("--tile: an integer 240..640");
const out = path.resolve(root, args.out ?? path.join("qa", "turntable"));
const outline = args.outline ?? "ink";
if (outline !== "ink" && outline !== "babylon") fail("--outline: ink or babylon");
const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0).padStart(4)}s]`, ...a);

await mkdir(out, { recursive: true });
const report = { generated: new Date().toISOString(), models: source, outline, looks, focus, tile, strict, byModel: {}, defects: [], toolErrors: [], pageErrors: [] };
let failed = false;

await withBrowser(5203, async ({ browser, base }) => {
  const context = await browser.newContext({ viewport: { width: 1000, height: 800 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const errors = watchErrors(page, base);
  await page.goto(`${base}tools/model-turntable.html?models=${source}&outline=${outline}`);
  // ready, or a page error / failed request first (a module that does not load never sets the flag)
  const broken = () => errors.some((e) => e.startsWith("pageerror") || e.startsWith("http"));
  let poll;
  const ready = await Promise.race([
    page.waitForFunction(() => window.turntable?.ready === true, null, { timeout: 180_000 }).then(() => true, () => false),
    new Promise((r) => { poll = setInterval(() => broken() && r(false), 250); }),
  ]);
  clearInterval(poll);
  if (!ready) {
    console.error(`model-turntable: the page did not start:\n  ${errors.join("\n  ") || "(no error reported within 180 s)"}`);
    process.exit(1);
  }
  const status = await page.evaluate(() => window.turntable.status);
  // the clean empty frame of every mode, before any model is built: each sheet is checked against it
  await bounded(page.evaluate((t) => window.turntable.prepare(t), tile), "clean empty frames");
  const present = status.filter((s) => s.status !== "absent").map((s) => s.id);
  const ids = args.id ? list(args.id, status.map((s) => s.id), "--id") : focus === "head" ? ["hero"] : present;
  if (!ids.length) fail(`no models in ${source === "on" ? "public/models/" : "design/models/fixtures/"}`);
  for (const id of ids) {
    const st = status.find((s) => s.id === id);
    const entry = (report.byModel[id] = { status: st.status, reason: st.reason ?? null, triangles: st.triangles ?? null, sheets: [], defects: [] });
    if (st.status !== "loaded") {
      log(`${id}: ${st.status}${st.reason ? ` (${st.reason})` : ""}`);
      failed = true;
      continue;
    }
    const audit = await bounded(page.evaluate((id) => window.turntable.audit(id), id), `${id} geometry checks`);
    entry.outlineWidth = audit.width;
    entry.shells = audit.shells;
    entry.closeLayers = audit.close.filter((c) => c.close > 0);
    for (const s of audit.shells) if (!s.closed) entry.defects.push(`open shell: ${s.layer} (${s.boundary} boundary edges${s.nonManifold ? `, ${s.nonManifold} non-manifold` : ""})`);
    const close = [...entry.closeLayers].sort((p, q) => q.share - p.share).map((c) => `${c.name} ${(c.share * 100).toFixed(0)}% (${c.nearest})`);
    const more = close.length > 6 ? `, and ${close.length - 6} more (report.json)` : "";
    log(`${id}: ${audit.triangles} triangles, ${audit.shells.length} draws, open ${audit.shells.filter((s) => !s.closed).length}; vertices within ${audit.width * 1000} mm outside another outlined draw: ${close.length ? close.slice(0, 6).join(", ") + more : "none"}`);
    for (const f of sheetsFor(id, audit.shells)) {
      for (const mode of looks) {
        const name = `${id}${f === "model" ? "" : `-${f}`}-${mode}`;
        const res = await bounded(page.evaluate((job) => window.turntable.run(job), { id, mode, focus: f, tile, debug: debugIds }), name);
        const png = (url) => Buffer.from(url.slice(url.indexOf(",") + 1), "base64");
        await writeFile(path.join(out, `${name}.png`), png(res.png));
        if (res.debug?.on) await writeFile(path.join(out, `${name}-ids-on.png`), png(res.debug.on));
        if (res.debug?.off) await writeFile(path.join(out, `${name}-ids-off.png`), png(res.debug.off));
        const sheet = { file: `${name}.png`, mode, focus: f, distance: round(res.distance, 3), draws: res.meshes, outlined: res.outlined, stale: res.stale, views: res.views };
        entry.sheets.push(sheet);
        log(`${name}.png  ${summarize(sheet, entry.defects)}`);
        // the tool's own guard: a frame with nothing in view must be clean before the sheet and after it (no view
        // piled onto another, nothing left of an earlier model); its numbers would be wrong otherwise
        if (res.stale.before || res.stale.after) {
          report.toolErrors.push(`${name}: the empty frame differs from a clean one in ${res.stale.before} px before the sheet, ${res.stale.after} px after it`);
          failed = true;
          log(`TOOL ERROR ${report.toolErrors.at(-1)}`);
        }
      }
    }
  }
  const pageErrors = errors.filter((e) => e.startsWith("pageerror") || e.startsWith("error") || e.startsWith("http"));
  report.pageErrors = errors;
  if (pageErrors.length) {
    failed = true;
    log(`page errors:\n  ${pageErrors.join("\n  ")}`);
  } else if (errors.length) log(`page warnings:\n  ${errors.join("\n  ")}`);
  await context.close();
});

for (const [id, m] of Object.entries(report.byModel)) for (const d of m.defects) report.defects.push(`${id}: ${d}`);
await writeFile(path.join(out, "report.json"), JSON.stringify(report, null, 1));
log(`${report.defects.length ? `${report.defects.length} defect(s):\n  ${report.defects.join("\n  ")}` : "no defects"}`);
if (report.toolErrors.length) log(`${report.toolErrors.length} TOOL ERROR(S) (sheets not trustworthy):\n  ${report.toolErrors.join("\n  ")}`);
log(`sheets and report.json in ${path.relative(root, out) || "."}`);
process.exit(failed || (strict && report.defects.length) ? 1 : 0);

/** The sheets one model gets: its whole model, the hero's head, one per root part when the file has several. */
function sheetsFor(id, shells) {
  const roots = [...new Set(shells.map((s) => s.root))];
  const all = [];
  if (focus === "all" || focus === "model") all.push("model");
  if ((focus === "all" || focus === "head") && shells.some((s) => s.node === "head")) all.push("head");
  if ((focus === "all" || focus === "parts") && roots.length > 1) all.push(...roots);
  return all;
}

/** One line per sheet; adds the sheet's defects to `defects`. */
function summarize(sheet, defects) {
  const at = (v) => `az ${v.az} el ${v.el}`;
  if (sheet.mode === "neutral") {
    const bad = sheet.views.filter((v) => v.magenta > Math.max(MAGENTA_MIN_PX, v.coverage * MAGENTA_SHARE));
    const worst = sheet.views.reduce((a, v) => (v.magenta > (a?.magenta ?? 0) ? v : a), null);
    if (bad.length) defects.push(`back faces in ${bad.length} of ${sheet.views.length} views of ${sheet.file} (worst ${worst.magenta} px at ${at(worst)})`);
    return `back faces: ${worst ? `${bad.length} views, worst ${worst.magenta} px at ${at(worst)}` : "none"}`;
  }
  // per class: the share of its pixels the outline hides, over all views and in its worst view
  const cls = {};
  for (const v of sheet.views) {
    for (const [c, [vis, hid]] of Object.entries(v.ink ?? {})) {
      const a = (cls[c] ??= { visible: 0, hidden: 0, worst: null });
      a.visible += vis;
      a.hidden += hid;
      if (vis >= INK_VIEW_PX && (!a.worst || hid / vis > a.worst.share)) a.worst = { az: v.az, el: v.el, share: round(hid / vis, 3), px: vis };
    }
  }
  for (const a of Object.values(cls)) a.share = round(a.visible ? a.hidden / a.visible : 0, 3);
  sheet.hidden = cls;
  const pct = (x) => `${Math.round(x * 100)}%`;
  const top = Object.entries(cls).filter(([, a]) => a.visible >= INK_MIN_PX).sort((p, q) => q[1].share - p[1].share);
  // only the game-scale sheet judges: close-ups and parts magnify the 14 mm line (their numbers are in report.json)
  if (sheet.focus === "model") {
    for (const [c, a] of top) {
      if (a.share > INK_MAX) defects.push(`the ink outline hides ${pct(a.share)} of ${c} over the 24 views of ${sheet.file}${a.worst ? ` (worst ${pct(a.worst.share)} at ${at(a.worst)})` : ""}`);
    }
  }
  // the worst view is taken among the views showing at least INK_VIEW_PX of the part (it can be lower than the share
  // over all views when the part loses most where it is small)
  const worst = (a) => (a.worst ? `worst ${pct(a.worst.share)} at ${a.worst.az}/${a.worst.el}` : `no view >= ${INK_VIEW_PX} px`);
  return `outline hides, part: share of its pixels over all 24 views (worst view of >= ${INK_VIEW_PX} px): ${top.slice(0, 6).map(([c, a]) => `${c} ${pct(a.share)} (${worst(a)})`).join(", ") || "nothing"}`;
}

/**
 * A page call that hangs must not hold the machine-wide browser lock: after `ms` it throws, withBrowser closes the
 * browser and the server, and the run exits 1.
 */
function bounded(promise, what, ms = 300_000) {
  let timer;
  return Promise.race([
    promise.finally(() => clearTimeout(timer)),
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`model-turntable: ${what} took over ${ms / 1000} s`)), ms); }),
  ]);
}

function round(v, d) {
  const k = 10 ** d;
  return Math.round(v * k) / k;
}
function list(v, all, flag) {
  const l = v.split(",").map((s) => s.trim()).filter(Boolean);
  for (const x of l) if (!all.includes(x)) fail(`${flag}: unknown "${x}" (one of ${all.join(", ")})`);
  return l;
}
function fail(msg) {
  console.error(`model-turntable: ${msg}`);
  process.exit(2);
}
