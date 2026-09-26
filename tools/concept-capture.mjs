#!/usr/bin/env node
/**
 * Screenshots design/concepts/art-directions.html (2D SVG art-direction sheets) in the installed
 * Microsoft Edge (headless, playwright-core). Loads the page from file:// (it is standalone).
 *
 *   node tools/concept-capture.mjs                      # overview + one png per sheet at 1440, full page at 820 and 1440
 *   node tools/concept-capture.mjs --zoom "#cast-kh" --frac 0,0,0.3,0.6 --scale 3 --out zoom-kh-face
 *
 * --frac x,y,w,h is a region of the element as fractions of its box. Writes qa/captures/concept-*.png
 * and prints JSON: files, page width vs scroll width per viewport (horizontal scroll check), errors.
 */
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";
import { parseArgs, root } from "./lib/harness.mjs";

const args = parseArgs(process.argv.slice(2), (m) => { console.error(m); process.exit(2); });
const outDir = path.join(root, "qa", "captures");
const url = pathToFileURL(path.join(root, "design", "concepts", "art-directions.html")).href;
await mkdir(outDir, { recursive: true });

const browser = await chromium.launch({ channel: "msedge", headless: true });
const report = { files: [], viewports: [], errors: [] };
try {
  const open = async (width, scale = 1) => {
    const page = await browser.newPage({ viewport: { width, height: 900 }, deviceScaleFactor: scale });
    page.on("pageerror", (e) => report.errors.push(`pageerror: ${e.message}`));
    page.on("console", (m) => { if (m.type() === "error") report.errors.push(`console: ${m.text()}`); });
    await page.goto(url, { waitUntil: "load" });
    await page.evaluate(() => document.fonts.ready);
    return page;
  };
  const shot = async (page, file, opts) => {
    const p = path.join(outDir, `${file}.png`);
    await page.screenshot({ path: p, ...opts });
    report.files.push(path.relative(root, p));
  };

  if (args.zoom) {
    const scale = Number(args.scale ?? 3);
    const page = await open(Number(args.width ?? 1440), scale);
    const box = await page.locator(args.zoom).first().boundingBox();
    if (!box) throw new Error(`no element ${args.zoom}`);
    const [fx, fy, fw, fh] = (args.frac ?? "0,0,1,1").split(",").map(Number);
    await shot(page, args.out ?? "concept-zoom", {
      fullPage: true,
      clip: { x: box.x + fx * box.width, y: box.y + fy * box.height, width: fw * box.width, height: fh * box.height },
    });
  } else {
    for (const width of [1440, 820]) {
      const page = await open(width);
      report.viewports.push(await page.evaluate((w) => ({
        width: w, scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth,
      }), width));
      await shot(page, `concept-full-${width}`, { fullPage: true });
      if (width === 1440) {
        for (const id of ["overview", "kh", "dmc", "lowpoly", "toy"]) {
          await page.locator(`#${id}`).screenshot({ path: path.join(outDir, `concept-${id}.png`) });
          report.files.push(`qa/captures/concept-${id}.png`);
        }
      }
      await page.close();
    }
  }
} finally {
  await browser.close();
}
const hscroll = report.viewports.filter((v) => v.scrollWidth > v.clientWidth);
console.log(JSON.stringify({ ...report, horizontalScroll: hscroll.length > 0 }, null, 1));
process.exit(report.errors.length || hscroll.length ? 1 : 0);
