#!/usr/bin/env node
/**
 * Running sounds against the feet, in the running game (one command).
 *
 *   npm run step-log                       arena + field + stair
 *   npm run step-log -- --scene field      one scene (stair: up the field's rampart stair walking, back down running)
 *   npm run step-log -- --shots 0          numbers only, no screenshots
 *
 * Opens the game (seed 1, paused, ?debug=1), plays run -> Quick Run -> jump -> air jump -> glide -> land -> run
 * one sim frame at a time (side camera) and records per rendered frame the hero's motion, speed, the rendered
 * run-cycle phase and both boot soles' height above the floor under each (__game.heroBoots), plus every running / gliding
 * sound trigger (__game.stepLog: footsteps with foot, gait, surface and cycle phase; loop starts / stops).
 * Writes qa/steps/<scene>-log.txt (the triggers, each with the planted boot's height and the other boot's),
 * qa/steps/<scene>-frames.tsv (every frame) and qa/steps/<scene>-sheet.png: the frames at the first steps of
 * each gait and at the glide start / stop / landing, side by side with their log lines.
 * Boot heights are over the floor under each boot (a stair's tread), not the hero's feet.
 * FAIL when a step fires in the air, its foot is not the lower one (a walk: within TIE) or is more than PLANT_MAX m off the floor,
 * a step lands on top of a landing, the glide loop does not start and stop with the glide, or the page logs an error.
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { openGame, parseArgs, root, watchErrors, withBrowser } from "./lib/harness.mjs";

const OUT = path.join(root, "qa", "steps");
const args = parseArgs(process.argv.slice(2), (m) => { console.error(m); process.exit(2); });
const scenes = (args.scene ?? "arena,field,stair").split(",");
for (const s of scenes) if (s !== "arena" && s !== "field" && s !== "stair") { console.error(`unknown scene "${s}"`); process.exit(2); }
const shotsPerGait = Math.max(0, Math.min(12, Number(args.shots ?? 8)));
/** A planted boot's sole must be within this of the floor (m) around its step. */
const PLANT_MAX = 0.12;
/** ...and no higher than the other boot's (walking, give or take this (m): a walk's two boots are both down as one lands). */
const TIE = 0.02;
/** A boot this close to the floor under it (m) is flat on it. */
const FLAT = 0.005;
/** No step within this many frames after a landing (the landing is the plant). */
const LAND_GAP = 5;
/** Frames the view's land pose (0.12 s) and its blend out hold the boots down after a landing. */
const LAND_POSE = 10;

/**
 * The sequence, camera-relative (move [1, 0] = screen right with a side camera). Arena: along z = -4 (clear of
 * the dummies), field: down the avenue from the spawn. Run, hold Rush (roll -> Quick Run), jump, air jump, hold
 * Jump to glide with the stick let go, land, run back.
 */
const timeline = (dir, glideStick) => [
  { at: 0, move: dir }, { at: 34, press: ["rush"] }, { at: 92, release: ["rush"] },
  { at: 92, tap: ["jump"] }, { at: 112, tap: ["jump"] }, { at: 114, press: ["jump"], move: glideStick ? dir : [0, 0] }, { at: 200, release: ["jump"] },
  { at: 240, move: [-dir[0], -dir[1]] }, { at: 300, move: [0, 0] },
];
const SCRIPT = {
  // the arena is small: the stick is let go for the glide (it lands standing, then runs back)
  arena: { scene: "arena", at: [-12, -4], yaw: Math.PI / 2, camera: [0, 0.04], steps: timeline([1, 0], false), frames: 320, glide: true },
  // the field has room: it glides on down the avenue and lands running
  field: { scene: "field", at: [0, 12], yaw: Math.PI, camera: [Math.PI / 2, 0.04], steps: timeline([1, 0], true), frames: 320, glide: true },
  // item #25 review: the rampart stair (0.55 m risers), the gait clock taking a tread a step walking, two running
  // (sim/gait.ts stairStride): walked up from its foot, a stop on the wall walk, run back down
  stair: { scene: "field", at: [-35.5, 28.5], yaw: Math.PI / 2, camera: [0, 0.04], steps: [{ at: 0, move: [0.4, 0] }, { at: 125, move: [0, 0] }, { at: 140, move: [-1, 0] }, { at: 200, move: [0, 0] }], frames: 220, glide: false },
};

const f2 = (x) => (x >= 0 ? " " : "") + x.toFixed(2);
const VIEW = { width: 960, height: 540 };
const CLIP = { width: 400, height: 300 };

/**
 * Screenshot of the hero as drawn, framed on his legs: the follow camera is snapped side-on first (it lags a fast
 * Quick Run and swings after a turn), then the crop is centred 0.4 m above his boots. Returns the PNG and both
 * boot soles' positions inside it (the sheet marks them).
 */
async function heroShot(page, camera) {
  const c = await page.evaluate(([yaw, pitch]) => {
    const g = window.__game;
    g.setCamera(yaw, pitch);
    const b = g.heroBoots();
    const m = g.scene.getTransformMatrix().m;
    const r = g.scene.getEngine().getRenderingCanvas().getBoundingClientRect();
    const project = (x, y, z) => {
      const w = x * m[3] + y * m[7] + z * m[11] + m[15];
      const nx = (x * m[0] + y * m[4] + z * m[8] + m[12]) / w, ny = (x * m[1] + y * m[5] + z * m[9] + m[13]) / w;
      return { x: r.left + ((nx + 1) / 2) * r.width, y: r.top + ((1 - ny) / 2) * r.height };
    };
    return { mid: project((b.R.x + b.L.x) / 2, (b.R.y + b.L.y) / 2 + 0.4, (b.R.z + b.L.z) / 2), R: project(b.R.x, b.R.y, b.R.z), L: project(b.L.x, b.L.y, b.L.z) };
  }, camera);
  const x = Math.max(0, Math.min(VIEW.width - CLIP.width, Math.round(c.mid.x - CLIP.width / 2)));
  const y = Math.max(0, Math.min(VIEW.height - CLIP.height, Math.round(c.mid.y - CLIP.height / 2)));
  const buf = await page.screenshot({ clip: { x, y, ...CLIP } });
  return { buf, R: { x: c.R.x - x, y: c.R.y - y }, L: { x: c.L.x - x, y: c.L.y - y } };
}
let failed = false;
const summary = [];

await mkdir(OUT, { recursive: true });
const t0 = Date.now();
await withBrowser(5203, async ({ browser, base }) => {
  const context = await browser.newContext({ viewport: VIEW, deviceScaleFactor: 1 });
  for (const scene of scenes) {
    const S = SCRIPT[scene];
    const page = await context.newPage();
    const errors = watchErrors(page, base);
    await openGame(page, base, { paused: "1", seed: "1", look: "plaza", debug: "1", scene: S.scene });
    await page.evaluate(([x, z, yaw]) => window.__game.placePlayer(x, z, yaw), [S.at[0], S.at[1], S.yaw]);
    // no HUD (it covered the legs at this size), a low, close side camera on the feet
    await page.evaluate(([y, p]) => { window.__game.hudDemo("hidden"); window.__game.setCamera(y, p); window.__game.setCameraDistance(3.4); }, S.camera);
    await page.evaluate(() => { window.__game.stepLog("clear"); window.__game.stepLog(true); });
    await page.evaluate((steps) => window.__game.runScript(steps, 0), S.steps);

    const frames = [];
    const shots = new Map();
    const shotWant = new Map(); // gait -> shots taken
    let seen = 0;
    for (let i = 0; i < S.frames; i++) {
      const f = await page.evaluate(() => {
        const s = window.__game.advance(1);
        const b = window.__game.heroBoots();
        const log = window.__game.stepLog();
        return { frame: s.frame, motion: s.player.motion, grounded: s.player.grounded, pos: s.player.pos, vel: s.player.vel, yaw: s.player.yaw, cycle: s.gait.cycle, boots: b, log: log.entries.length, last: log.entries.slice(-3) };
      });
      frames.push(f);
      // a screenshot of what the player sees when a trigger sounds (the first few per gait, every loop change, landings)
      if (shotsPerGait > 0 && f.log > seen) {
        for (const t of f.last.slice(-(f.log - seen))) {
          const key = t.gait ?? t.sound;
          const n = shotWant.get(key) ?? 0;
          if (n >= (t.gait ? shotsPerGait : 2) || shots.has(f.frame)) continue;
          shotWant.set(key, n + 1);
          shots.set(f.frame, { ...(await heroShot(page, S.camera)), trig: t });
        }
      }
      seen = f.log;
    }
    const log = (await page.evaluate(() => window.__game.stepLog())).entries;
    const stats = await page.evaluate(() => window.__game.audioStats());

    // per frame: rendered at alpha 0, so the pose shows the state at the start of the last step (the previous snapshot)
    const rows = ["frame\tmotion\tgrounded\tspeed\tcycle_drawn\tR_boot_h\tL_boot_h\tR_fwd\tL_fwd"];
    const drawn = (i) => {
      const f = frames[i], p = frames[i - 1] ?? f;
      const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw);
      const h = (b) => b.y - (b.floor ?? p.pos[1]);
      const fwd = (b) => (b.x - p.pos[0]) * fx + (b.z - p.pos[2]) * fz;
      return { frame: f.frame, motion: p.motion, grounded: p.grounded, speed: Math.hypot(p.vel[0], p.vel[2]), cycle: p.cycle, R: h(f.boots.R), L: h(f.boots.L), Rf: fwd(f.boots.R), Lf: fwd(f.boots.L) };
    };
    const D = frames.map((_f, i) => drawn(i));
    for (const d of D) rows.push([d.frame, d.motion, d.grounded, d.speed.toFixed(2), d.cycle.toFixed(3), d.R.toFixed(3), d.L.toFixed(3), d.Rf.toFixed(3), d.Lf.toFixed(3)].join("\t"));
    await writeFile(path.join(OUT, `${scene}-frames.tsv`), rows.join("\n") + "\n");

    // each trigger against the feet: a step at sim frame F is drawn crossing between the renders after steps F and F + 1
    const byFrame = new Map(D.map((d) => [d.frame, d]));
    // boot heights at the render the sound plays in (alpha 0: the pose a step behind) -> the next render
    const lines = [
      `${scene}: ${log.length} triggers, audio ${JSON.stringify(stats)}`,
      "boot heights (m above the floor under each boot): at the render the sound plays in -> the next render (the plant lies between them)",
      "frame  sound            foot  gait  surface  cycle   planted boot     other boot       motion",
    ];
    const fails = [];
    for (const t of log) {
      const a = byFrame.get(t.frame + 1), b = byFrame.get(t.frame + 2) ?? a;
      if (!a) continue;
      if (t.foot && t.foot !== "hand") {
        const other = t.foot === "R" ? "L" : "R";
        const planted = Math.min(a[t.foot], b[t.foot]), free = Math.min(a[other], b[other]);
        const air = !frames.find((f) => f.frame === t.frame + 1)?.grounded;
        // (the walk has both boots down as one lands, item #25: there the landing one may tie with the other within TIE;
        // and both flat on the floor, moving off from standing, either is the planted one)
        const both = planted <= FLAT && free <= FLAT;
        const ok = planted <= PLANT_MAX && (planted < free + (t.gait === "walk" ? TIE : 0) || both) && !air;
        if (!ok) fails.push(`f${t.frame} ${t.foot}: planted ${planted.toFixed(3)} m, other ${free.toFixed(3)} m${air ? ", in the air" : ""}`);
        const pair = (s) => `${f2(a[s])} -> ${f2(b[s])}`;
        lines.push(`${String(t.frame).padStart(5)}  ${t.sound.padEnd(16)} ${t.foot.padEnd(5)} ${t.gait.padEnd(5)} ${t.surface.padEnd(8)} ${t.cycle.toFixed(3)}  ${pair(t.foot).padEnd(15)}  ${pair(other).padEnd(15)}  ${a.motion}${ok ? "" : "  <- FAIL"}`);
      } else {
        lines.push(`${String(t.frame).padStart(5)}  ${t.sound.padEnd(16)} ${"".padEnd(5)} ${"".padEnd(5)} ${"".padEnd(8)} ${t.cycle.toFixed(3)}  ${t.speed !== undefined ? `speed ${t.speed} m/s  ` : "(its own thud, no step)  "}motion ${a.motion}`);
      }
    }
    // a landing is the foot plant (its own thud): no step on top of it
    for (const t of log.filter((x) => x.sound.startsWith("land"))) {
      const next = log.find((x) => x.foot && x.frame >= t.frame);
      if (next && next.frame - t.frame < LAND_GAP) fails.push(`f${next.frame}: a step ${next.frame - t.frame} frames after the landing at f${t.frame}`);
    }
    // the glide loop starts on the first glide frame and stops on the first frame after it
    const glideOn = frames.findIndex((f) => f.motion === "glide");
    const glideOff = glideOn >= 0 ? frames.findIndex((f, i) => i > glideOn && f.motion !== "glide") : -1;
    const gs = log.find((t) => t.sound === "glideWind start"), ge = log.find((t) => t.sound === "glideWind stop");
    const glideOk = !S.glide || (glideOn >= 0 && gs?.frame === frames[glideOn].frame - 1 && ge?.frame === frames[glideOff]?.frame - 1);
    if (!glideOk) fails.push(`glide loop: glide frames ${glideOn}..${glideOff}, start ${gs?.frame}, stop ${ge?.frame}`);
    // where the boots really touch in the stride: the drawn cycle phase at which each boot first comes within 3 cm
    // of the floor. Not in the LAND_POSE frames after a landing: the land pose crouches both boots onto the floor
    // whatever the cycle (that plant is the landing thud, no step).
    const touch = { R: [], L: [] };
    let landAt = -Infinity;
    for (let i = 1; i < D.length; i++) {
      const d = D[i], p = D[i - 1];
      if (d.grounded && !p.grounded) landAt = i;
      if (!(d.motion === "run" || d.motion === "rush") || !d.grounded || d.speed < 7 || i - landAt < LAND_POSE) continue;
      for (const s of ["R", "L"]) if (d[s] < 0.03 && p[s] >= 0.03) touch[s].push(d.cycle);
    }
    const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
    const list = (xs) => xs.map((x) => x.toFixed(3)).join(" ");
    lines.push(`boots reach the floor (< 3 cm, run / Quick Run, not landing) at cycle: R ${mean(touch.R).toFixed(3)} [${list(touch.R)}], L ${mean(touch.L).toFixed(3)} [${list(touch.L)}] - the steps fire at FOOTFALL.contact 0.44 and 0.94`);
    for (const e of errors) fails.push(`page: ${e}`);
    lines.push(fails.length ? `FAIL  ${fails.length} problem(s):\n  ${fails.join("\n  ")}` : "PASS  every step planted, none in the air; the glide loop starts / stops with the glide");
    if (fails.length) failed = true;
    await writeFile(path.join(OUT, `${scene}-log.txt`), lines.join("\n") + "\n");
    summary.push(...lines.slice(-2).map((l) => `[${scene}] ${l}`));

    // contact sheet: every captured frame next to its log line
    if (shots.size) {
      const cells = [...shots.entries()].map(([frame, s]) => {
        const t = s.trig, a = byFrame.get(frame), b = byFrame.get(frame + 1) ?? a;
        const label = t.foot ? `f${t.frame} ${t.foot} ${t.gait} ${t.surface} cycle ${t.cycle.toFixed(3)}` : `f${t.frame} ${t.sound}${t.speed !== undefined ? ` (${t.speed} m/s)` : ""}`;
        const feet = a ? `boot R ${a.R.toFixed(2)} &rarr; ${b.R.toFixed(2)} m, L ${a.L.toFixed(2)} &rarr; ${b.L.toFixed(2)} m (this render &rarr; next), ${a.motion}` : "";
        // a ring on each boot sole: filled = the foot this step plants, hollow = the other one
        const mark = (side) => {
          const p = s[side], on = t.foot === side;
          return `<i class="m${on ? " on" : ""}" style="left:${p.x.toFixed(0)}px;top:${p.y.toFixed(0)}px">${side}</i>`;
        };
        return `<figure><div class="v"><img src="data:image/png;base64,${s.buf.toString("base64")}">${mark("R")}${mark("L")}</div><figcaption><b>${label}</b><br>${feet}</figcaption></figure>`;
      });
      const sheet = await context.newPage();
      await sheet.setViewportSize({ width: 16 + 4 * CLIP.width + 3 * 8, height: 400 });
      await sheet.setContent(`<!doctype html><meta charset="utf-8"><style>body{margin:0;padding:8px;background:#17131f;color:#ece6f5;font:13px/1.35 system-ui,sans-serif}h1{font-size:15px;margin:0 0 6px}
        main{display:grid;grid-template-columns:repeat(4,${CLIP.width}px);gap:8px}figure{margin:0}img{display:block;width:${CLIP.width}px}figcaption{padding:3px 2px}
        .v{position:relative;overflow:hidden}.m{position:absolute;width:14px;height:14px;margin:-7px 0 0 -7px;border:2px solid #9fe0ff;border-radius:50%;font:bold 9px/14px system-ui;color:#9fe0ff;text-align:center;font-style:normal}
        .m.on{background:#ffcf4a;border-color:#ffcf4a;color:#17131f}</style>
        <h1>${scene}: running-sound triggers at the render they sound in (side camera snapped on the hero; yellow = the boot this step plants)</h1><main>${cells.join("")}</main>`);
      await sheet.screenshot({ path: path.join(OUT, `${scene}-sheet.png`), fullPage: true });
      await sheet.close();
    }
    await page.close();
  }
  await context.close();
});
for (const l of summary) console.log(l);
console.log(`wrote ${path.relative(root, OUT)}${path.sep}<scene>-log.txt, -frames.tsv, -sheet.png  (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
process.exit(failed ? 1 : 0);
