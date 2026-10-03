#!/usr/bin/env node
/**
 * Real-device input check: drives the game with genuine (CDP) mouse and keyboard events instead of
 * scripted input, so browser-level problems (suppressed events, pointer lock, focus) show up.
 *
 *   npm run input-check
 *
 * Prints one line per check (PASS / FAIL / SKIP) plus raw DOM event counts, exits non-zero on a FAIL.
 */
import { openGame, watchErrors, withBrowser } from "./lib/harness.mjs";

const results = [];
const check = (name, ok, detail) => results.push({ name, status: ok === null ? "SKIP" : ok ? "PASS" : "FAIL", detail });

await withBrowser(5198, async ({ browser, base }) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const errors = watchErrors(page, base);
  await openGame(page, base, { paused: "1", seed: "1" });
  // Count what actually reaches the page. Suppressed compatibility mouse events never dispatch at all.
  await page.evaluate(() => {
    const c = { mousedown: 0, mouseup: 0, mousemove: 0, mousemoveHeld: 0, pointerdown: 0, pointerdownCancelled: 0 };
    for (const k of ["mousedown", "mouseup", "mousemove", "pointerdown"]) {
      window.addEventListener(k, (e) => { c[k]++; if (k === "mousemove" && e.buttons) c.mousemoveHeld++; }, true);
    }
    // Bubble phase: sees whether anything on the page cancelled pointerdown. Some browsers then drop
    // mousedown/mousemove/mouseup while the button is held (headless Edge does not, so assert the cause).
    window.addEventListener("pointerdown", (e) => { if (e.defaultPrevented) c.pointerdownCancelled++; });
    window.__inputCounts = c;
  });
  const g = (expr) => page.evaluate(expr);
  const step = (n = 2) => g(`window.__game.advance(${n})`);
  const cx = 640, cy = 360;

  // 1. Click: focus + pointer lock.
  await page.mouse.click(cx, cy);
  await step();
  const locked = await g("document.pointerLockElement?.id ?? null");
  check("click captures the mouse (pointer lock)", locked === "view" ? true : null, `pointerLockElement=${locked}`);

  // 2. G toggles lock-on (round 9: RMB is the heavy attack and must not lock).
  const tapKey = async (k) => { await page.keyboard.down(k); await step(1); await page.keyboard.up(k); };
  await page.mouse.click(cx, cy, { button: "right" });
  let snap = await step();
  check("RMB click does not lock on (heavy attack)", snap.lock === null, `lock=${snap.lock}`);
  check("RMB click starts a heavy move", snap.player.move === "blade.h1", `move=${snap.player.move}`);
  snap = await step(60);
  await tapKey("KeyG");
  snap = await step();
  check("G locks on", snap.lock !== null && snap.lockArmed === true, `lock=${snap.lock} armed=${snap.lockArmed}`);
  await tapKey("KeyG");
  snap = await step();
  // playtest 2: G arms the lock until pressed again; the second press disarms it (no target, nothing armed)
  check("G again releases", snap.lock === null && snap.lockArmed === false, `lock=${snap.lock} armed=${snap.lockArmed}`);

  // 3. Mouse movement while a button is held still turns the camera.
  const before = await g("window.__game.camera()");
  const heldBefore = await g("window.__inputCounts.mousemoveHeld");
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(cx + i * 20, cy);
  await step();
  const heldMoves = (await g("window.__inputCounts.mousemoveHeld")) - heldBefore;
  const after = await g("window.__game.camera()");
  check("mousemove events arrive while LMB is held", heldMoves > 0, `mousemove-with-button=${heldMoves}`);
  check("camera turns while LMB is held", locked === "view" ? Math.abs(after.yaw - before.yaw) > 0.05 : null, `yaw ${before.yaw.toFixed(3)} -> ${after.yaw.toFixed(3)}`);

  // 4. Chord: G while LMB is still held.
  await tapKey("KeyG");
  snap = await step();
  check("G while LMB held locks on", snap.lock !== null, `lock=${snap.lock}`);
  await page.mouse.up();
  await tapKey("KeyG");
  await step();

  // 4b. Mouse wheel while locked switches the lock-on target (round 8); the page must not scroll.
  await tapKey("KeyG");
  snap = await step();
  const lockedOn = snap.lock;
  const scrollBefore = await g("window.scrollY");
  await page.mouse.wheel(0, 120);
  snap = await step();
  check("wheel down while locked switches the target", lockedOn !== null && snap.lock !== null && snap.lock !== lockedOn, `lock ${lockedOn} -> ${snap.lock}`);
  await page.mouse.wheel(0, -120);
  snap = await step();
  check("wheel up switches back", snap.lock === lockedOn, `lock -> ${snap.lock}`);
  check("the wheel does not scroll the page", (await g("window.scrollY")) === scrollBefore, `scrollY ${scrollBefore}`);
  await tapKey("KeyG");
  await step();

  // 5. Keyboard movement.
  const z0 = (await step(1)).player.pos[2];
  await page.keyboard.down("KeyW");
  snap = await step(30);
  await page.keyboard.up("KeyW");
  check("W moves the hero", Math.abs(snap.player.pos[2] - z0) > 1 || Math.abs(snap.player.pos[0]) > 1, `z ${z0} -> ${snap.player.pos[2]}`);

  const counts = await g("window.__inputCounts");
  check("nothing cancels pointerdown", counts.pointerdownCancelled === 0, `cancelled=${counts.pointerdownCancelled}/${counts.pointerdown}`);
  console.log(`dom events: ${JSON.stringify(counts)}`);
  for (const e of errors) console.log(`page: ${e}`);
  if (errors.some((e) => e.startsWith("pageerror") || e.startsWith("error"))) check("no page errors", false, `${errors.length} error(s)`);
  await context.close();
});

for (const r of results) console.log(`${r.status}  ${r.name}  (${r.detail})`);
process.exit(results.some((r) => r.status === "FAIL") ? 1 : 0);
