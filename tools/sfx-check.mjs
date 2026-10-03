#!/usr/bin/env node
/**
 * Offline render + loudness check of every synthesised sound effect.
 *
 *   npm run sfx-check
 *
 * Opens tools/sfx-check.html in headless Edge, renders each sound through the real master chain
 * with an OfflineAudioContext (48 kHz stereo, seed 1) and writes qa/audio/<name>.wav to listen to.
 * One line per sound: duration to the -60 dB tail, peak, RMS over that duration, "loud" (loudest
 * 50 ms window), "raw" (peak before the master dynamics), "gr" (how much the dynamics took off that
 * peak), spectral centroid and the share of power above 5 kHz (a harshness hint).
 * FAIL on: silence, peak > -0.3 dBFS, too long (3 s; surgeOn/heal 4 s), impact or UI loudness
 * outside its band, UI not clearly quieter than impacts, a single sound limited by more than 3 dB,
 * a clipping stress or stack burst, a broken API guard or any page error. Exits non-zero on any FAIL.
 * Running sounds: footsteps as the game plays them (step-<surface>-<gait>.wav) and the glide / Quick Run
 * wind loops (a 1.6 s performance, glideWind.wav / rushWind.wav) must sit 4 dB under a light slash and a
 * dodge, the loops must fade in / out without a click and release their nodes, and a 60 s run of steps and
 * glides must not grow the audio graph.
 * Also serves as a live listening page: npm run dev, then open /tools/sfx-check.html.
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { root, watchErrors, withBrowser } from "./lib/harness.mjs";

const OUT = path.join(root, "qa", "audio");
const CLIP_DB = -0.3;
/** The master soft clipper is linear up to 0.85; above this the limiter let something through. */
const KNEE_DB = 20 * Math.log10(0.85);
const LONG = { surgeOn: 4, heal: 4, glideWind: 4, rushWind: 4 };
/** Loudest-50 ms bands (dBFS). Impacts are the reference; UI sits clearly under them. */
const BANDS = {
  impact: { names: ["hit", "hitHeavy", "hitBlunt", "guard", "guardBreak", "shot", "shotgunBlast", "rocketLaunch", "rocketExplosion", "spreadBurst", "slam", "playerHurt", "launch", "explosion", "gravity", "whipHit", "grappleSlam", "reapHit"], lo: -15, hi: -8 },
  ui: { names: ["lockOn", "lockOff", "deckOpen", "deckMove", "confirm", "deny", "heartbeat", "lockSwitch"], lo: -30, hi: -19 },
  /** Footsteps as the game plays them (stepOpts): soft, under every combat sound. */
  step: { names: ["step-stone-walk", "step-stone-run", "step-stone-rush", "step-earth-walk", "step-earth-run", "step-earth-rush", "step-metal-run"], lo: -36, hi: -23 },
};
const UI_GAP_DB = 5;
/** Running sounds (steps, glide / Quick Run wind) stay at least this far under a light slash and a dodge. */
const STEP_GAP_DB = 4;
/**
 * Laptop / phone speakers play little under ~150 Hz, where a step's thump is: its 1-4 kHz layers (click, scuff,
 * grit) must come within this of a dodge's 1-4 kHz level, or the step vanishes on them.
 */
const STEP_MID_DB = 22;
/** 60 s of steps + glide loops: live audio nodes never above this (they are released as each voice ends). */
const LEAK_MAX_NODES = 120;
/** A single sound should pass the master dynamics nearly untouched; squashed transients lose their punch. */
const MAX_GR_DB = 3;

const db = (x) => (x > 0 ? 20 * Math.log10(x) : -Infinity);
const f1 = (x, w = 6) => (Number.isFinite(x) ? x.toFixed(1) : "-inf").padStart(w);
const lines = [];
let failed = false;

function wav(pcmBase64, rate) {
  const data = Buffer.from(pcmBase64, "base64");
  const h = Buffer.alloc(44);
  h.write("RIFF", 0);
  h.writeUInt32LE(36 + data.length, 4);
  h.write("WAVEfmt ", 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(2, 22);
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 4, 28);
  h.writeUInt16LE(4, 32);
  h.writeUInt16LE(16, 34);
  h.write("data", 36);
  h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

function report(label, r, limit, band) {
  const why = [];
  const peak = db(r.peak), loud = db(r.loud);
  if (peak < -60) why.push("silent");
  if (peak > CLIP_DB) why.push(`clipping (peak > ${CLIP_DB} dBFS)`);
  if (r.dur > limit) why.push(`longer than ${limit} s`);
  if (band && (loud < band.lo || loud > band.hi)) why.push(`loud outside ${band.lo}..${band.hi}`);
  if (r.gr < -MAX_GR_DB) why.push(`limited by more than ${MAX_GR_DB} dB on its own`);
  if (why.length) failed = true;
  lines.push(
    `${why.length ? "FAIL" : "PASS"}  ${label.padEnd(14)} dur ${r.dur.toFixed(2)} s  peak ${f1(peak)} dBFS  rms ${f1(rms(r))} dBFS` +
      `  loud ${f1(loud)}  A ${f1(db(r.loudA))}  1-4k ${f1(db(r.loudMid))}  raw ${f1(r.raw, 5)}  gr ${f1(r.gr, 4)}  centroid ${String(Math.round(r.centroid)).padStart(5)} Hz  hf ${String(Math.round(r.hf * 100)).padStart(2)}%` +
      (why.length ? `  <- ${why.join(", ")}` : "") +
      (peak > KNEE_DB && peak <= CLIP_DB ? "  (soft clipper engaged)" : ""),
  );
  return loud;
}

const rms = (r) => db(r.rms);

await mkdir(OUT, { recursive: true });
const t0 = Date.now();
await withBrowser(5197, async ({ browser, base }) => {
  const page = await browser.newPage();
  const errors = watchErrors(page, base);
  await page.goto(`${base}tools/sfx-check.html`);
  await page.waitForFunction(() => window.__sfxCheck?.ready === true, null, { timeout: 60_000 });
  const names = await page.evaluate(() => window.__sfxCheck.names);
  const jobs = names.map((name) => ({ label: name, name, opts: {} }));
  jobs.push({ label: "rankUp-r7", name: "rankUp", opts: { rank: 7 } });
  // running sounds as the game plays them: per gait on stone, the run on every surface; the two loops
  for (const [surface, gait] of [["stone", "walk"], ["stone", "run"], ["stone", "rush"], ["earth", "walk"], ["earth", "run"], ["earth", "rush"], ["metal", "run"]]) {
    jobs.push({ label: `step-${surface}-${gait}`, step: [surface, gait] });
  }
  for (const name of await page.evaluate(() => window.__sfxCheck.loops)) jobs.push({ label: name, loop: name });

  const g0 = await page.evaluate(() => window.__sfxCheck.chainGain());
  const loudness = {};
  const rmsOf = {};
  const loudA = {};
  const loudMid = {};
  const loopInfo = {};
  for (const job of jobs) {
    const run = (raw) =>
      job.step ? page.evaluate(([s, g, w]) => window.__sfxCheck.renderStep(s, g, w), [...job.step, raw])
        : job.loop ? page.evaluate(([n, w]) => window.__sfxCheck.renderLoop(n, w), [job.loop, raw])
          : page.evaluate(([n, o, w]) => (w ? window.__sfxCheck.render(n, o, null, 5, true) : window.__sfxCheck.render(n, o)), [job.name, job.opts, raw]);
    const r = await run(false);
    const raw = await run(true);
    r.raw = db(raw.peak);
    r.gr = db(r.peak) - r.raw - g0;
    await writeFile(path.join(OUT, `${job.label}.wav`), wav(r.pcm, r.rate));
    const band = Object.values(BANDS).find((b) => b.names.includes(job.label));
    loudness[job.label] = report(job.label, r, LONG[job.name ?? job.loop] ?? 3, band);
    rmsOf[job.label] = rms(r);
    loudA[job.label] = db(r.loudA);
    loudMid[job.label] = db(r.loudMid);
    if (job.loop) loopInfo[job.label] = r;
  }

  const loudestUi = Math.max(...BANDS.ui.names.map((n) => loudness[n]));
  const quietestImpact = Math.min(...BANDS.impact.names.map((n) => loudness[n]));
  const gapOk = quietestImpact - loudestUi >= UI_GAP_DB;
  if (!gapOk) failed = true;
  lines.push(`${gapOk ? "PASS" : "FAIL"}  UI under impacts by >= ${UI_GAP_DB} dB  (loudest UI ${f1(loudestUi, 0)}, quietest impact ${f1(quietestImpact, 0)})`);

  // running sounds sit under the combat: every step and loop at least STEP_GAP_DB under a light slash and a dodge,
  // plain and A-weighted; and every step reads on small speakers (its 1-4 kHz band within STEP_MID_DB of a dodge's)
  const under = Math.min(loudness.swing, loudness.dodge), underA = Math.min(loudA.swing, loudA.dodge);
  for (const label of [...BANDS.step.names, ...Object.keys(loopInfo)]) {
    const ok = loudness[label] <= under - STEP_GAP_DB && loudA[label] <= underA - STEP_GAP_DB;
    if (!ok) failed = true;
    lines.push(
      `${ok ? "PASS" : "FAIL"}  ${label.padEnd(17)} under slash / dodge by >= ${STEP_GAP_DB} dB  (loud ${f1(loudness[label], 0)} vs swing ${f1(loudness.swing, 0)} / dodge ${f1(loudness.dodge, 0)};` +
        ` A ${f1(loudA[label], 0)} vs ${f1(loudA.swing, 0)} / ${f1(loudA.dodge, 0)}; rms ${f1(rmsOf[label], 0)} vs ${f1(rmsOf.swing, 0)} / ${f1(rmsOf.dodge, 0)} dBFS)`,
    );
  }
  for (const label of BANDS.step.names) {
    const gap = loudMid.dodge - loudMid[label];
    const ok = gap <= STEP_MID_DB;
    if (!ok) failed = true;
    lines.push(`${ok ? "PASS" : "FAIL"}  ${label.padEnd(17)} reads on small speakers: 1-4 kHz ${f1(loudMid[label], 0)} dBFS, ${f1(gap, 0)} dB under a dodge's (<= ${STEP_MID_DB})`);
  }
  for (const [label, r] of Object.entries(loopInfo)) {
    const clickFree = r.onsetDb < -12 && r.tailPeak < 1e-3;
    const released = r.released && r.released.loops === 0 && r.released.nodes === 0;
    if (!clickFree || !released) failed = true;
    lines.push(`${clickFree ? "PASS" : "FAIL"}  ${label} fades in and out (first 10 ms ${f1(r.onsetDb, 0)} dB under steady, tail peak ${f1(db(r.tailPeak), 0)} dBFS)`);
    lines.push(`${released ? "PASS" : "FAIL"}  ${label} releases its nodes once faded  (${JSON.stringify(r.released)})`);
  }
  const dm = await page.evaluate(() => window.__sfxCheck.demo());
  await writeFile(path.join(OUT, "running-demo.wav"), wav(dm.pcm, dm.rate));
  if (db(dm.peak) > CLIP_DB) failed = true;
  lines.push(`${db(dm.peak) > CLIP_DB ? "FAIL" : "PASS"}  running demo (walk, run, Quick Run + wind, jump, air jump, glide, land, run on stone)  peak ${f1(db(dm.peak), 0)} dBFS  -> running-demo.wav`);
  const lk = await page.evaluate(() => window.__sfxCheck.leak());
  const lkOk = lk.end.nodes === 0 && lk.end.loops === 0 && lk.maxNodes <= LEAK_MAX_NODES;
  if (!lkOk) failed = true;
  const curve = lk.samples.filter((s) => s.t % 10 === 0 || s.t === lk.samples.at(-1).t).map((s) => `${s.t}s:${s.nodes}`).join(" ");
  lines.push(`${lkOk ? "PASS" : "FAIL"}  60 s run (${lk.steps} steps, glide on/off every 2 s): live nodes max ${lk.maxNodes} (<= ${LEAK_MAX_NODES}), voices max ${lk.maxVoices}, after ${JSON.stringify(lk.end)}  [${curve}]`);

  for (const [file, label, fn] of [
    ["stress", "stress: 12 hit + 12 swing in 0.4 s", "stress"],
    ["stack", "stack: 10 different big sounds in 80 ms", "stack"],
  ]) {
    const s = await page.evaluate((f) => window.__sfxCheck[f](), fn);
    await writeFile(path.join(OUT, `${file}.wav`), wav(s.pcm, s.rate));
    const sp = db(s.peak);
    if (sp > CLIP_DB) failed = true;
    lines.push(
      `${sp > CLIP_DB ? "FAIL" : "PASS"}  ${label}  peak ${f1(sp, 0)} dBFS  loud ${f1(db(s.loud), 0)}  dur ${s.dur.toFixed(2)} s` +
        (sp > KNEE_DB ? "  (soft clipper engaged)" : ""),
    );
  }

  for (const g of await page.evaluate(() => window.__sfxCheck.guards())) {
    if (!g.ok) failed = true;
    lines.push(`${g.ok ? "PASS" : "FAIL"}  ${g.name}  (${g.detail})`);
  }
  for (const e of errors) {
    failed = true;
    lines.push(`FAIL  page: ${e}`);
  }
  await page.close();
});

for (const l of lines) console.log(l);
console.log(`wrote ${path.relative(root, OUT)}${path.sep}*.wav  (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
process.exit(failed ? 1 : 0);
