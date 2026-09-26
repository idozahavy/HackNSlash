#!/usr/bin/env node
/**
 * Screenshots design/mockups/art-lab.html (the art-direction mockup lab) for each direction plus
 * the 2x2 comparison, using the same Vite + installed-Edge harness as tools/capture.mjs.
 *
 *   node tools/art-capture.mjs
 */
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { root, watchErrors, withBrowser } from "./lib/harness.mjs";

const outDir = path.join(root, "qa", "captures");
const dirs = ["kh", "dmc", "lowpoly", "toy", "all"];
const views = ["full", "bust"];
await mkdir(outDir, { recursive: true });

let failed = false;
await withBrowser(5198, async ({ browser, base }) => {
  const context = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
  for (const view of views) {
    for (const d of dirs) {
      const page = await context.newPage();
      const errors = watchErrors(page, base);
      const qs = view === "bust" ? `dir=${d}&view=bust` : `dir=${d}`;
      await page.goto(`${base}/design/mockups/art-lab.html?${qs}`);
      await page.waitForFunction(() => window.__artLabReady === true, null, { timeout: 60_000 });
      const name = view === "bust" ? `art-${d}-bust.png` : `art-${d}.png`;
      const file = path.join(outDir, name);
      await page.screenshot({ path: file, timeout: 60_000 });
      console.log(path.relative(root, file));
      for (const e of errors) { console.log(`[${d}/${view}] ${e}`); if (e.startsWith("pageerror") || e.startsWith("error")) failed = true; }
      await page.close();
    }
  }
  await context.close();
});
console.log(failed ? "done WITH ERRORS" : "done");
process.exit(failed ? 1 : 0);
