#!/usr/bin/env node
/**
 * The in-page scene switch (arena <-> field, src/game.ts switchScene) in the real game: how long it takes, what it
 * leaves behind, what the hero brings along, and the real device paths (mouse in the menu, gamepad, a lost capture).
 *
 *   npm run scene-check                    ~1 min, one line per check (PASS / FAIL / SKIP)
 *   npm run scene-check -- --cycles 8      more arena <-> field rounds for the leak counts (default 3)
 *   npm run scene-check -- --only live     one part: rounds, parity or live
 *   npm run scene-check -- --shots 1       also films a switch each way: qa/captures/scene-switch-<to>-<ms>ms.png
 *
 * Writes qa/scene-check/report.json (every visit's counts and times). Exits 1 when a count grows from visit to visit,
 * an old scene cannot be collected, the carry-over or the parity with a fresh page load is off, or the console has errors.
 */
import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { openGame, parseArgs, root, watchErrors, withBrowser } from "./lib/harness.mjs";

const args = parseArgs(process.argv.slice(2), fail);
for (const k of Object.keys(args)) if (!["cycles", "shots", "only"].includes(k)) fail(`unknown option --${k}`);
const cycles = Number(args.cycles ?? "3");
if (!Number.isInteger(cycles) || cycles < 2 || cycles > 30) fail("--cycles takes an integer 2-30");
const shots = args.shots === "1";
if (args.only !== undefined && !["rounds", "parity", "live"].includes(args.only)) fail("--only takes rounds, parity or live");

/** A fight that touches the moves, the guns and the effects, so a visited scene has something to leave behind. */
const FIGHT = [
  { at: 0, move: [0, 1] }, { at: 20, tap: ["attack"] }, { at: 40, tap: ["attack"] }, { at: 60, tap: ["jump"] },
  { at: 100, tap: ["heavy"] }, { at: 130, move: [1, 0.4] }, { at: 160, press: ["shoot"] },
];

/**
 * Counts that move a little without a leak, and the most they may grow per visit on average (measured noise over 2 more
 * visits in brackets): the JS heap in MB (V8's compiled code: 1.5), listeners (one step of 10: 5), vertex arrays (made
 * when a mesh is first drawn, so they depend on what came into view; one step of 5: 2.5) and DOM nodes (0). Every other
 * count may not grow at all.
 */
const PER_VISIT = { heapMB: 2.5, domNodes: 4, listeners: 6, glVertexArray: 3 };

const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, status: ok === null ? "SKIP" : ok ? "PASS" : "FAIL", detail });
  console.log(`${results.at(-1).status}  ${name}${detail ? `  (${detail})` : ""}`);
};
const report = { visits: [], switches: [], reload: {}, camera: {} };
const t0 = Date.now();

await withBrowser(5197, async ({ browser, base }) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  for (const [name, part] of Object.entries({ rounds: cyclesPart, parity: parityPart, live: livePart, ...(shots ? { film: shotsPart } : {}) })) {
    if (args.only && name !== args.only && name !== "film") continue;
    try {
      await part(context, base);
    } catch (e) {
      check(`${name}: ran to its end`, false, String(e.stack ?? e).split("\n").slice(0, 3).join(" "));
      for (const p of context.pages()) await p.close();
    }
  }
});

const out = path.join(root, "qa", "scene-check");
await mkdir(out, { recursive: true });
await writeFile(path.join(out, "report.json"), JSON.stringify({ ...report, results }, null, 1));
for (const to of ["field", "arena"]) {
  const ms = report.switches.filter((s) => s.to === to).map((s) => Math.round(s.ms));
  if (!ms.length) continue; // --only another part
  console.log(`switch to the ${to}: first ${ms[0]} ms, then ${ms.slice(1).join(" / ")} ms${report.reload[to] ? `  (a page load of it: ${Math.round(report.reload[to])} ms)` : ""}`);
}
const bad = results.filter((r) => r.status === "FAIL").length;
console.log(`${results.length} checks, ${bad} failed, ${((Date.now() - t0) / 1000).toFixed(0)} s -> qa/scene-check/report.json`);
process.exit(bad ? 1 : 0);

/* ---------------- 1. rounds: time, leaks, carry-over ---------------- */

async function cyclesPart(context, base) {
  const { page, errors, cdp } = await open(context, base, { paused: "1", seed: "1" }, countGpuObjects);
  await page.evaluate(installProbe);
  await page.keyboard.press("KeyP"); // bound to nothing: the gesture that starts the audio, so its nodes are counted too

  // what the hero brings along, and the fight he leaves behind
  const left = await page.evaluate((fight) => {
    const g = window.__game;
    g.setSpells(["gravity", null, "aero", "fire"]);
    g.equip("explosion");
    g.weapon("scythe");
    g.setLook("golden");
    g.setTimeScale(0.5);
    g.hitboxes(true);
    g.framePanel(true);
    g.runScript([{ at: 0, tap: ["gunNext"] }], 30);
    g.spawn("imp", 6);
    g.damage("hard");
    // stand in the crowd until it has hurt him, then spend MP and build Surge and style
    for (let i = 0; i < 40 && g.snapshot().player.hp === g.snapshot().player.hpMax; i++) g.runScript([], 30);
    g.giveMeter(3);
    g.runScript([{ at: 10, press: ["magicDeck"] }, { at: 14, tap: ["slot1"] }, { at: 20, release: ["magicDeck"] },...fight.map((s) => ({ ...s, at: s.at + 60 }))], 260);
    g.setAi(false);
    return g.snapshot();
  }, FIGHT);
  const fought = left.player.hp < left.player.hpMax && left.player.mp < left.player.mpMax && left.surge > 0 && left.style.points > 0;
  check("the hero leaves a fight behind (hurt, MP, Surge and style used)", fought, `hp ${left.player.hp}/${left.player.hpMax} mp ${left.player.mp} surge ${left.surge} style ${left.style.points}`);

  await visit(page, cdp, "arena", null);
  const first = await visit(page, cdp, "field", FIGHT);
  const s = first.arrived, p = s.player;
  const kept = {
    spells: [p.spellLoadout, left.player.spellLoadout], abilities: [p.abilities, left.player.abilities], items: [p.items, left.player.items],
    weapon: [p.weapon, "scythe"], gun: [p.guns.gun, left.player.guns.gun], ai: [s.ai, false], difficulty: [s.difficulty, left.difficulty],
    look: [first.tools.look, "golden"], hitboxes: [first.tools.hitboxes, true], slowMotion: [first.tools.slowMotion, "50%"], framePanel: [first.tools.framePanel, true],
  };
  const lost = Object.entries(kept).filter(([, [got, want]]) => !isDeepStrictEqual(got, want)).map(([k, [got, want]]) => `${k}: ${JSON.stringify(got)} instead of ${JSON.stringify(want)}`);
  check("loadout, weapon, gun and sandbox toggles carry over", lost.length === 0 && p.guns.gun !== "pistols", lost.join("; ") || `gun ${p.guns.gun}, ${Object.keys(kept).join(", ")}`);
  const fresh = p.hp === p.hpMax && p.mp === p.mpMax && s.surge === 0 && s.style.points === 0 && s.frame === 0 && s.enemies.length === 0 && s.lock === null && s.projectiles.length === 0 && s.readout.hits === 0;
  check("HP, MP, Surge, style and the fight start fresh", fresh, `hp ${p.hp} mp ${p.mp} surge ${s.surge} style ${s.style.points} frame ${s.frame} readout hits ${s.readout.hits}`);

  check("the audio runs, so its nodes are counted", await page.evaluate(() => window.__sc.heard > 0), `most nodes at once: ${await page.evaluate(() => window.__sc.heard)}`);
  await page.evaluate(() => window.__game.hitboxes(false));
  for (let i = 1; i <= cycles; i++) {
    // one switch with a perf sampler running: its instrumentation must let go of the old scene
    if (i === 1) await page.evaluate(() => window.__game.perfSample(true));
    await visit(page, cdp, "arena", FIGHT);
    if (i === 1) {
      const rows = await page.evaluate(() => { const r = window.__game.perfSample(false); return r && { truncated: r.truncated }; });
      check("a perf sample ends at the switch, marked cut short", rows?.truncated === true, JSON.stringify(rows));
    }
    await visit(page, cdp, "field", FIGHT);
  }

  console.log("\nvisit   " + Object.keys(report.visits[0].counts).join("  "));
  for (const v of report.visits) console.log(`${v.scene.padEnd(6)}  ${Object.entries(v.counts).map(([k, n]) => String(n).padStart(k.length)).join("  ")}`);
  console.log("");
  // the first visit of each scene compiles its shaders and fills the caches that stay; from the second on nothing may grow
  for (const scene of ["arena", "field"]) {
    const v = report.visits.filter((x) => x.scene === scene).slice(1), a = v[0].counts, b = v.at(-1).counts;
    const grown = growth(a, b, v.length - 1);
    check(`nothing grows over ${v.length - 1} more visits of the ${scene}`, grown.length === 0, grown.join(", "));
  }
  const alive = await page.evaluate(() => window.__sc.refs.map((r, i) => (r.deref() ? i : -1)).filter((i) => i >= 0));
  check("every old scene can be garbage collected", alive.length === 0, `${report.visits.length - 1 - alive.length} of ${report.visits.length - 1} collected`);

  await failurePart(page, cdp, errors);
  noErrors("rounds", errors);
  await page.close();
}

/** Switches to `scene` (or stays when `fight` is null), plays, and records what the page then holds. */
async function visit(page, cdp, scene, fight) {
  let arrived = null, tools = null;
  if (fight) {
    const r = await page.evaluate(async (to) => {
      const g = window.__game;
      window.__sc.refs.push(new WeakRef(g.scene));
      const t = performance.now(), res = await g.gotoScene(to), total = performance.now() - t;
      const e = g.scene.getEngine();
      const pending = Object.values(e._compiledEffects).filter((x) => !x.isReady()).length;
      return {
        res, total, pending, arrived: g.snapshot(),
        tools: {
          look: document.documentElement.dataset.area, hitboxes: g.hitboxes().on, framePanel: !document.querySelector(".hud-frames").hidden,
          slowMotion: document.querySelector('[role=radiogroup][aria-label="Slow motion"] [aria-checked="true"]')?.textContent,
        },
      };
    }, scene);
    if (!r.res.switched) check(`switch to the ${scene}`, false, JSON.stringify(r.res));
    if (r.pending) check(`every shader of the ${scene} is ready when it is shown`, false, `${r.pending} still compiling`);
    report.switches.push({ to: scene, ms: r.res.ms, total: r.total });
    ({ arrived, tools } = r);
    await page.evaluate((f) => { const g = window.__game; g.spawn("imp", 4); g.runScript(f, 240); window.__sc.heard = Math.max(window.__sc.heard, g.audioStats().nodes); }, fight);
  }
  await settle(page, cdp);
  const counts = await page.evaluate(() => window.__sc.counts());
  const { nodes, jsEventListeners } = await cdp.send("Memory.getDOMCounters");
  const { usedSize } = await cdp.send("Runtime.getHeapUsage");
  Object.assign(counts, { domNodes: nodes, listeners: jsEventListeners, heapMB: Math.round(usedSize / 1e5) / 10 });
  const v = { scene, counts, arrived, tools };
  report.visits.push({ scene, counts });
  return v;
}

/** Before counting: the voices ring out, a task for Babylon's deferred observer removal, two rounds of garbage collection. */
async function settle(page, cdp) {
  await page.waitForFunction(() => window.__game.audioStats().voices === 0, null, { timeout: 10_000 });
  for (let i = 0; i < 2; i++) {
    await page.waitForTimeout(60);
    await cdp.send("HeapProfiler.collectGarbage");
  }
}

/** In the page: counts live Havok handles (made minus released since now) and what scene and engine hold. */
function installProbe() {
  const g = window.__game;
  const hk = g.scene.getPhysicsEngine().getPhysicsPlugin()._hknp;
  const live = { World: 0, Body: 0, Shape: 0, QueryCollector: 0 };
  for (const name of Object.keys(hk)) {
    const m = /^HP_(World|Body|Shape|QueryCollector)_(Create|Release)/.exec(name);
    if (!m || name === "HP_Shape_CreateDebugDisplayGeometry") continue;
    const fn = hk[name];
    hk[name] = (...a) => { live[m[1]] += m[2] === "Create" ? 1 : -1; return fn.apply(hk, a); };
  }
  const observers = (o) => Object.entries(o).reduce((n, [k, v]) => n + (/Observable$/.test(k) ? v?.observers?.length ?? 0 : 0), 0);
  window.__sc = {
    refs: [], heard: 0,
    counts() {
      const s = g.scene, e = s.getEngine();
      return {
        meshes: s.meshes.length, materials: s.materials.length, textures: s.textures.length, observers: observers(s),
        engScenes: e.scenes.length, engTextures: e.getLoadedTexturesCache().length, engObservers: observers(e), engPosts: e.postProcesses.length,
        effects: Object.keys(e._compiledEffects).length, bodies: s.getPhysicsEngine().getBodies().length,
        hkWorlds: live.World, hkBodies: live.Body, hkShapes: live.Shape, hkQueries: live.QueryCollector,
        audioNodes: g.audioStats().nodes, audioLoops: g.audioStats().loops,
        ...Object.fromEntries(Object.entries(window.__gl).map(([k, n]) => [`gl${k}`, n])),
      };
    },
  };
}

/** In the page before it loads: counts live GPU objects (made minus deleted), which no garbage collector shows. */
function countGpuObjects() {
  const n = (window.__gl = {}), gl = WebGL2RenderingContext.prototype;
  for (const kind of ["Texture", "Buffer", "Program", "Framebuffer", "Renderbuffer", "VertexArray"]) {
    const make = gl[`create${kind}`], free = gl[`delete${kind}`], live = new WeakSet();
    n[kind] = 0;
    gl[`create${kind}`] = function () { const o = make.call(this); if (o) { live.add(o); n[kind]++; } return o; };
    gl[`delete${kind}`] = function (o) { if (o && live.delete(o)) n[kind]--; free.call(this, o); };
  }
}

/* ---------------- 2. a scene that cannot be built ---------------- */

async function failurePart(page, cdp, errors) {
  // where it breaks: the Stage near the end of its constructor, or the World once it has its physics
  for (const [what, method] of [["Stage", "addTransformNode"], ["World", "enablePhysics"]]) {
    await settle(page, cdp);
    const before = await page.evaluate(() => window.__sc.counts());
    const r = await page.evaluate(async (method) => {
      const g = window.__game, proto = Object.getPrototypeOf(g.scene), real = proto[method];
      const was = g.gotoScene(), old = g.scene;
      proto[method] = function (...a) { real.apply(this, a); if (this !== old) throw new Error("scene-check: broken"); }; // the old one runs on
      const going = g.gotoScene(was === "arena" ? "field" : "arena");
      let said = null;
      for (let i = 0; i < 80 && !said; i++) {
        await new Promise((d) => setTimeout(d, 100));
        const st = document.getElementById("status");
        if (st.classList.contains("error") && getComputedStyle(st).opacity === "1") said = `${st.querySelector(".title").textContent}: ${st.querySelector(".msg").textContent}`;
      }
      proto[method] = real;
      const res = await going, f0 = g.snapshot().frame;
      g.advance(30);
      return { res, said, same: g.scene === old && g.gotoScene() === was, played: g.snapshot().frame - f0, hidden: document.getElementById("status").hidden };
    }, method);
    const logged = expected(errors, "[scene] could not switch");
    check(`a ${what} that cannot be built: the reason is shown and the old scene plays on`, !r.res.switched && r.same && r.played === 30 && r.hidden && /broken\. You are back in the/.test(r.said ?? "") && logged, `"${r.said}"`);
    await settle(page, cdp);
    const grown = growth(before, await page.evaluate(() => window.__sc.counts()));
    check(`the failed ${what} leaves nothing behind`, grown.length === 0, grown.join(", "));
  }

  // the browser refuses the new address: the player is in the new scene all the same, and the old one still goes
  const r = await page.evaluate(async () => {
    const g = window.__game, real = history.replaceState;
    window.__sc.refs = [new WeakRef(g.scene)];
    history.replaceState = () => { throw new DOMException("scene-check: refused", "SecurityError"); };
    const to = g.gotoScene() === "arena" ? "field" : "arena", res = await g.gotoScene(to);
    delete history.replaceState;
    return { res, there: g.gotoScene() === to, back: history.replaceState === real, scenes: g.scene.getEngine().scenes.length };
  });
  await settle(page, cdp);
  const gone = await page.evaluate(() => !window.__sc.refs[0].deref());
  check("a refused address change is no failed switch, and the old scene goes", r.res.switched && !r.res.error && r.there && r.back && r.scenes === 1 && gone && expected(errors, "refused"), JSON.stringify({ ...r, gone }));
}

/** Takes the one console message this check provoked out of `errors`; false when it is not there. */
function expected(errors, text) {
  const i = errors.findIndex((e) => e.includes(text));
  if (i >= 0) errors.splice(i, 1);
  return i >= 0;
}

/* ---------------- 3. parity with a fresh page ---------------- */

async function parityPart(context, base) {
  for (const to of ["field", "arena"]) {
    const from = to === "field" ? "arena" : "field";
    const a = await open(context, base, { paused: "1", seed: "1", scene: to });
    report.reload[to] = a.ms;
    const want = await a.page.evaluate((f) => ({ cam: window.__game.camera(), snap: window.__game.runScript(f, 300) }), FIGHT);
    report.camera[to] = want.cam;
    await a.page.close();
    const b = await open(context, base, { paused: "1", seed: "1", scene: from });
    const got = await b.page.evaluate(async ({ f, to }) => {
      const g = window.__game;
      g.runScript([{ at: 0, move: [0.5, 1] }, { at: 30, tap: ["jump"] }], 90);
      g.releaseScript();
      await g.gotoScene(to);
      return { cam: g.camera(), snap: g.runScript(f, 300) };
    }, { f: FIGHT, to });
    const diff = differences(got, want);
    check(`a switched ${to} plays exactly like a fresh ?scene=${to}`, diff.length === 0, diff.slice(0, 4).join("; "));
    noErrors(`parity ${to}`, [...a.errors, ...b.errors]);
    await b.page.close();
  }
}

/* ---------------- 4. live play: mouse, keyboard, gamepad ---------------- */

async function livePart(context, base) {
  const { page, errors } = await open(context, base, { seed: "1" }, fakePad);
  const g = (expr) => page.evaluate(expr);
  const state = () => page.evaluate(() => {
    const s = window.__game.snapshot(), st = document.getElementById("status");
    return {
      scene: window.__game.gotoScene(), covered: !st.hidden, url: new URLSearchParams(location.search).get("scene"), frame: s.frame,
      locked: document.pointerLockElement?.id ?? null, menu: !document.querySelector('.menu[role="dialog"]').hidden, speed: Math.hypot(s.player.vel[0], s.player.vel[2]),
      move: s.player.move, armed: s.lockArmed, ai: s.difficulty.ai,
    };
  });
  const arrived = async (scene) => {
    await page.waitForFunction((to) => window.__game.gotoScene() === to && document.getElementById("status").hidden, scene, { timeout: 30_000 });
    return state();
  };
  const pick = async (label, row = "Scene") => {
    await page.evaluate((r) => window.__game.menu("sandbox", r), row);
    await page.waitForFunction(() => !document.pointerLockElement); // no player can click a button before the mouse is free
    await page.locator(`[role=radiogroup][aria-label="${row}"] button`, { hasText: label }).click({ timeout: 8000 })
      .catch(async (e) => console.log(`note: the click on "${label}" did not return (${e.name}); the game: ${JSON.stringify(await state())}`));
  };

  if (!report.camera.field) {
    const a = await open(context, base, { paused: "1", seed: "1", scene: "field" });
    report.camera.field = await a.page.evaluate(() => window.__game.camera());
    await a.page.close();
  }
  // mouse travel (px) while the cover is up and after it began to lift
  await page.evaluate(() => {
    window.__moved = { cover: 0, late: 0 };
    document.addEventListener("mousemove", (e) => (window.__moved[document.getElementById("status").classList.contains("on") ? "cover" : "late"] += Math.abs(e.movementX) + Math.abs(e.movementY)), true);
  });
  const coverUp = () => page.waitForFunction(() => { const st = document.getElementById("status"); return !st.hidden && getComputedStyle(st).opacity === "1"; });
  /** Moves the mouse about on the cover; the events wait in the browser while the scene is built. */
  const shake = async () => {
    await page.evaluate(() => (window.__moved = { cover: 0, late: 0 }));
    await Promise.all([[760, 420], [880, 480], [1000, 520]].map(([x, y]) => page.mouse.move(x, y)));
  };
  /** The camera did not turn from `want`; null (skip) when the mouse did not move on the cover, or moved after it. */
  const still = async (name, want) => {
    const { cam, moved } = await page.evaluate(() => ({ cam: window.__game.camera(), moved: window.__moved }));
    const valid = canLock && moved.cover > 100 && moved.late === 0;
    check(name, valid ? Math.abs(cam.yaw - want.yaw) < 1e-6 && Math.abs(cam.pitch - want.pitch) < 1e-6 : null,
      `yaw ${want.yaw.toFixed(3)} -> ${cam.yaw.toFixed(3)}, pitch ${want.pitch.toFixed(3)} -> ${cam.pitch.toFixed(3)}, moved ${moved.cover} px on the cover, ${moved.late} after`);
  };

  await page.mouse.click(640, 360);
  await page.waitForTimeout(300);
  const canLock = (await state()).locked === "view";
  await pick("Field");
  // on the cover: mouse look and a tap that must not reach the field, and a key that is still held when he gets there
  await page.waitForFunction(() => !document.getElementById("status").hidden);
  await page.evaluate(() => {
    window.__pressed = [];
    for (const k of ["mousedown", "keydown"]) document.addEventListener(k, (e) => window.__pressed.push(`${e.code ?? "LMB"} ${document.getElementById("status").classList.contains("on") ? "cover" : "late"}`), true);
  });
  // all sent at once, during the fade: once the build runs, the browser answers none of them until it is over
  await Promise.all([page.mouse.down(), page.mouse.up(), page.keyboard.press("KeyG"), page.keyboard.down("KeyW"), coverUp().then(shake)]);
  const pressed = await page.evaluate(() => window.__pressed.join(", "));
  let s = await arrived("field");
  await still("mouse movement on the cover does not turn the new scene's camera", report.camera.field);
  check("picking a scene in the menu closes it and drops the player in", s.scene === "field" && !s.menu && !s.covered, JSON.stringify(s));
  check("the mouse stays captured", canLock ? s.locked === "view" : null, `pointerLockElement=${s.locked}`);
  check("the URL names the new scene", s.url === "field", `scene=${s.url}`);
  await page.waitForTimeout(500);
  const run = await state();
  check("the sim runs, a held key works, presses made on the cover do not", /late/.test(pressed) ? null : run.frame > s.frame && run.speed > 3 && !s.move && !s.armed, `frame ${s.frame} -> ${run.frame}, ${run.speed.toFixed(1)} m/s, move ${s.move}, lock armed ${s.armed}; ${pressed}`);
  await page.keyboard.up("KeyW");

  await pick("Hard", "Enemy AI difficulty");
  const shown = await page.evaluate(() => document.querySelector('[role=radiogroup][aria-label="Scene"] [aria-checked="true"]')?.textContent);
  s = await state();
  check("the menu shows the new scene, and its settings reach the new World", shown === "Field" && s.ai === "hard", `Scene row "${shown}", Enemy AI ${s.ai}`);

  // a failed switch: the old scene comes back as he left it
  const left = await page.evaluate(() => {
    const proto = Object.getPrototypeOf(window.__game.scene), real = proto.enablePhysics;
    proto.enablePhysics = function (...a) { proto.enablePhysics = real; real.apply(this, a); throw new Error("scene-check: broken"); };
    return window.__game.camera();
  });
  await pick("Arena");
  await coverUp();
  await shake();
  await page.waitForFunction(() => document.getElementById("status").classList.contains("error"));
  await page.mouse.move(700, 300);
  await arrived("field");
  await still("nor the old scene's, when the switch fails", left);
  expected(errors, "[scene] could not switch");

  // the mouse capture goes while the cover is up: the menu opens in the new scene instead of an unwatched fight
  await pick("Arena");
  await page.waitForFunction(() => !document.getElementById("status").hidden);
  await page.waitForTimeout(80);
  await g("document.exitPointerLock()");
  s = await arrived("arena");
  check("a capture lost during the switch opens the menu in the new scene", canLock ? s.menu && s.scene === "arena" : null, `menu ${s.menu}, scene ${s.scene}`);

  const two = await g(`Promise.all([window.__game.gotoScene("field"), window.__game.gotoScene("arena")])`);
  check("a second pick during a switch is ignored", two[0].switched && !two[1].switched && (await state()).scene === "field", JSON.stringify(two.map((r) => r.switched)));

  // the gamepad drives the menu from inside the render hook; the button that picked the scene is no action in it
  await g(`window.__game.menu("sandbox", "Scene")`);
  await page.waitForTimeout(100);
  await g("window.__pad[14] = 1"); // d-pad left: Field -> Arena
  s = await arrived("arena");
  await page.waitForTimeout(200);
  const held = await state();
  await g("window.__pad[14] = 0");
  await page.waitForTimeout(300);
  const freed = await state();
  check("a gamepad pick switches, and the sim waits for the button's release", !s.menu && held.frame === s.frame && freed.frame > held.frame, `frame ${s.frame} -> held ${held.frame} -> released ${freed.frame}`);
  noErrors("live play", errors);
  await page.close();
}

/* ---------------- 5. film (--shots 1) ---------------- */

async function shotsPart(context, base) {
  const dir = path.join(root, "qa", "captures");
  await mkdir(dir, { recursive: true });
  for (const f of await readdir(dir)) if (f.startsWith("scene-switch-")) await rm(path.join(dir, f));
  const { page, cdp } = await open(context, base, { seed: "1" });
  await page.waitForTimeout(500);
  for (const to of ["field", "arena"]) {
    const frames = [];
    const onFrame = ({ data, metadata, sessionId }) => {
      frames.push({ data, at: metadata.timestamp });
      void cdp.send("Page.screencastFrameAck", { sessionId });
    };
    cdp.on("Page.screencastFrame", onFrame);
    await cdp.send("Page.startScreencast", { format: "png", everyNthFrame: 2 });
    await page.waitForTimeout(150);
    await page.evaluate((x) => window.__game.gotoScene(x), to);
    await page.waitForTimeout(250);
    await cdp.send("Page.stopScreencast");
    cdp.off("Page.screencastFrame", onFrame);
    // one frame per ~100 ms, named by its time since the first
    frames.sort((a, b) => a.at - b.at);
    let last = -Infinity, n = 0;
    for (const f of frames) {
      const ms = Math.round((f.at - frames[0].at) * 1000);
      if (ms - last < 95) continue;
      last = ms;
      n++;
      await writeFile(path.join(dir, `scene-switch-${to}-${String(ms).padStart(4, "0")}ms.png`), Buffer.from(f.data, "base64"));
    }
    console.log(`film: ${n} frames of the switch to the ${to} -> qa/captures/scene-switch-${to}-<ms>ms.png`);
  }
  await page.close();
}

/* ---------------- helpers ---------------- */

/** In the page before it loads: a gamepad whose buttons are window.__pad. */
function fakePad() {
  window.__pad = new Array(17).fill(0);
  navigator.getGamepads = () => [{
    connected: true, mapping: "standard", index: 0, id: "scene-check", axes: [0, 0, 0, 0],
    buttons: window.__pad.map((v) => ({ value: v, pressed: v > 0.5, touched: v > 0 })),
  }];
}

/** A page with the game running; `ms` = navigation until it is ready; `before` runs in it before its own scripts. */
async function open(context, base, params, before = null) {
  const page = await context.newPage();
  if (before) await page.addInitScript(before);
  const errors = watchErrors(page, base);
  const cdp = await context.newCDPSession(page);
  const from = Date.now();
  await openGame(page, base, params);
  return { page, errors, cdp, ms: Date.now() - from };
}

function noErrors(part, errors) {
  check(`no console errors (${part})`, errors.length === 0, errors.slice(0, 4).join(" | "));
}

/** The counts that grew from `a` to `b`, `visits` later, by more than they may. */
function growth(a, b, visits = 1) {
  return Object.keys(a).filter((k) => b[k] > a[k] + (PER_VISIT[k] ?? 0) * visits).map((k) => `${k} ${a[k]} -> ${b[k]}`);
}

/** Paths where two JSON values differ, with both values. */
function differences(a, b, at = "", out = []) {
  if (a && b && typeof a === "object" && typeof b === "object") {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) differences(a[k], b[k], `${at}.${k}`, out);
  } else if (!Object.is(a, b)) out.push(`${at.slice(1)}: ${a} / ${b}`);
  return out;
}

function fail(msg) {
  console.error(`scene-check: ${msg}`);
  process.exit(2);
}
