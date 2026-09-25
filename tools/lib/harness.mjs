/**
 * Shared setup for the browser tools: a Vite dev server plus the installed Microsoft Edge
 * (headless, SwiftShader WebGL) through playwright-core. No browser download.
 */
import { createServer } from "vite";
import { chromium } from "playwright-core";
import { fileURLToPath } from "node:url";
import path from "node:path";

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

/** Starts the server and browser, runs fn({ browser, base }), always cleans up. */
export async function withBrowser(port, fn) {
  // No file watching and no HMR: a file saved mid-run (parallel work) must not reload the page
  // under a running capture. Each tool run serves the files as they were when it started.
  const server = await createServer({ root, logLevel: "error", server: { port, strictPort: false, hmr: false, watch: null } });
  await server.listen();
  const base = server.resolvedUrls.local[0];
  const browser = await chromium.launch({
    channel: "msedge",
    headless: true,
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
  });
  try {
    return await fn({ browser, base });
  } finally {
    await browser.close();
    await server.close();
  }
}

/** Collects console errors/warnings, page errors and HTTP >= 400 responses for a page. */
export function watchErrors(page, base) {
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") errors.push(`${m.type()}: ${m.text()}`); });
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("response", (r) => { if (r.status() >= 400) errors.push(`http ${r.status()}: ${r.url().replace(base, "/")}`); });
  return errors;
}

/** Opens the game with launch params and waits for window.__game. */
export async function openGame(page, base, params) {
  await page.goto(`${base}?${new URLSearchParams(params)}`);
  await page.waitForFunction(() => window.__game?.ready === true, null, { timeout: 120_000 });
}

export function parseArgs(argv, fail) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) fail(`unexpected argument "${a}"`);
    out[a.slice(2)] = argv[++i];
  }
  return out;
}
