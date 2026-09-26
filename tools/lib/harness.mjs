/**
 * Shared setup for the browser tools: a Vite dev server plus the installed Microsoft Edge
 * (headless) through playwright-core. No browser download.
 *
 * WebGL runs on the real GPU (ANGLE / D3D11) by default: SwiftShader renders on the CPU and several
 * parallel tool runs pinned the machine at 100 % CPU. `BROWSER_GPU=swiftshader` restores the old
 * software path (identical pixels on any machine). Runs are serialized machine-wide by a lock file
 * (one headless Edge at a time, parallel callers wait), so concurrent agents cannot stack up.
 */
import { createServer } from "vite";
import { chromium } from "playwright-core";
import { fileURLToPath } from "node:url";
import { mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const GPU_ARGS = {
  hw: ["--enable-gpu", "--use-angle=d3d11", "--ignore-gpu-blocklist"],
  swiftshader: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
};
const LOCK = path.join(os.tmpdir(), "hacknslash-browser.lock");
/** A lock older than this is from a crashed run and is taken over. */
const LOCK_STALE_MS = 15 * 60 * 1000;

async function acquireLock() {
  let waited = false;
  for (;;) {
    try {
      mkdirSync(LOCK);
      writeFileSync(path.join(LOCK, "owner"), `${process.pid} ${process.argv.slice(1).join(" ")}`);
      return;
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
      try {
        if (Date.now() - statSync(LOCK).mtimeMs > LOCK_STALE_MS) rmSync(LOCK, { recursive: true, force: true });
      } catch { /* released meanwhile */ }
      if (!waited) console.error(`waiting for another browser tool run (lock ${LOCK})...`);
      waited = true;
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
}

function releaseLock() {
  rmSync(LOCK, { recursive: true, force: true });
}

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

/** Starts the server and browser, runs fn({ browser, base }), always cleans up. */
export async function withBrowser(port, fn) {
  // No file watching and no HMR: a file saved mid-run (parallel work) must not reload the page
  // under a running capture. Each tool run serves the files as they were when it started.
  await acquireLock();
  process.once("exit", releaseLock);
  const gpu = process.env.BROWSER_GPU === "swiftshader" ? "swiftshader" : "hw";
  const server = await createServer({ root, logLevel: "error", server: { port, strictPort: false, hmr: false, watch: null } });
  await server.listen();
  const base = server.resolvedUrls.local[0];
  const browser = await chromium.launch({
    channel: "msedge",
    headless: true,
    args: GPU_ARGS[gpu],
  });
  try {
    return await fn({ browser, base });
  } finally {
    await browser.close();
    await server.close();
    releaseLock();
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
