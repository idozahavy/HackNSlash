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
  // Shift is Quick Run (decision 2a); browsers send Shift + wheel as a sideways scroll (deltaX), CDP does not
  // convert it, so send what the browser would: deltaX with Shift held.
  await page.keyboard.down("ShiftLeft");
  await page.mouse.wheel(120, 0);
  snap = await step();
  await page.keyboard.up("ShiftLeft");
  check("Shift + wheel (sideways scroll) still switches the target", snap.lock !== null && snap.lock !== lockedOn, `lock ${lockedOn} -> ${snap.lock}`);
  await tapKey("KeyG");
  await step();

  // 5. Keyboard movement.
  const z0 = (await step(1)).player.pos[2];
  await page.keyboard.down("KeyW");
  snap = await step(30);
  await page.keyboard.up("KeyW");
  check("W moves the hero", Math.abs(snap.player.pos[2] - z0) > 1 || Math.abs(snap.player.pos[0]) > 1, `z ${z0} -> ${snap.player.pos[2]}`);
  const runSpeed = Math.hypot(snap.player.vel[0], snap.player.vel[2]);

  // 6. Decision 2a: Shift held while moving = Quick Run at once (no dodge roll first); X still rolls.
  const speed = (s) => Math.hypot(s.player.vel[0], s.player.vel[2]);
  await step(60);
  await page.keyboard.down("ShiftLeft");
  await page.keyboard.down("KeyW");
  const motions = [];
  let rolled = false;
  for (let i = 0; i < 20; i++) {
    snap = await step(1);
    motions.push(snap.player.motion);
    if (snap.player.dodge.active || snap.player.motion === "dodge") rolled = true;
  }
  await page.keyboard.up("KeyW");
  await page.keyboard.up("ShiftLeft");
  check("Shift + W = Quick Run at once, no dodge", motions.every((m) => m === "rush") && !rolled && speed(snap) > runSpeed * 1.3,
    `motion ${[...new Set(motions)].join("/")} from frame 1, dodge=${rolled}, ${runSpeed.toFixed(1)} -> ${speed(snap).toFixed(1)} m/s`);
  await step(60);
  await page.keyboard.down("ShiftRight");
  await page.keyboard.down("KeyW");
  snap = await step(10);
  await page.keyboard.up("KeyW");
  await page.keyboard.up("ShiftRight");
  check("right Shift + W is a normal run (Quick Run is left Shift only)", snap.player.motion === "run", `motion=${snap.player.motion}`);
  await step(60);
  await page.keyboard.down("KeyW");
  await step(5);
  await tapKey("KeyX");
  snap = await step(1);
  await page.keyboard.up("KeyW");
  check("X while moving still rolls (dodge)", snap.player.motion === "dodge" && snap.player.dodge.active, `motion=${snap.player.motion}`);

  // 7. Decision 2a: 1-4 alone cast the magic deck; Tab (items deck) + 1-4 use items. The HUD shows magic, items while Tab is held.
  const decks = () => g(`[...document.querySelectorAll(".hud-deck")].map((d) => (d.classList.contains("magic") ? "magic " : "items ") + (d.classList.contains("collapsed") ? "folded" : "open")).join(", ")`);
  snap = await step(60);
  const mp0 = snap.player.mp;
  const hudIdle = await decks();
  await tapKey("Digit1");
  snap = await step(1);
  check("tap 1 casts spell 1 (no modifier)", snap.player.move === "magic.fire" && snap.player.mp < mp0 - 5, `move=${snap.player.move}, MP ${mp0} -> ${snap.player.mp}`);
  snap = await step(60);
  const mp1 = snap.player.mp;
  const ether0 = snap.player.items.ether;
  await page.keyboard.down("Tab");
  await step(2);
  const hudTab = await decks();
  await tapKey("Digit2");
  snap = await step(1);
  await page.keyboard.up("Tab");
  check("hold Tab + 2 uses item 2, casts nothing", snap.player.move === "item.ether" && snap.player.items.ether === ether0 - 1 && snap.player.mp >= mp1,
    `move=${snap.player.move}, ether ${ether0} -> ${snap.player.items.ether}, MP ${mp1} -> ${snap.player.mp}`);
  check("HUD: magic deck open by default, items open while Tab is held", hudIdle === "magic open, items folded" && hudTab === "magic folded, items open", `idle [${hudIdle}], Tab [${hudTab}]`);

  const counts = await g("window.__inputCounts");
  check("nothing cancels pointerdown", counts.pointerdownCancelled === 0, `cancelled=${counts.pointerdownCancelled}/${counts.pointerdown}`);
  console.log(`dom events: ${JSON.stringify(counts)}`);
  for (const e of errors) console.log(`page: ${e}`);
  if (errors.some((e) => e.startsWith("pageerror") || e.startsWith("error"))) check("no page errors", false, `${errors.length} error(s)`);
  await context.close();
});

for (const r of results) console.log(`${r.status}  ${r.name}  (${r.detail})`);
process.exit(results.some((r) => r.status === "FAIL") ? 1 : 0);
