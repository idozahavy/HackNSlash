/**
 * Finding and running Blender for npm run model-convert (Blender 4.2+ in the background: `blender -b`).
 * Lookup order: the BLENDER environment variable, `blender` on PATH, then the default install folders
 * (Windows: Program Files\Blender Foundation\Blender <newest>; macOS: /Applications/Blender.app; Linux:
 * /usr/bin, /snap/bin). Scripts get their arguments after `--`; their stdout lines that start with `[` are the
 * tool's own and are passed through, Blender's banner and noise are dropped.
 */
import { spawn } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";

function onPath(name) {
  const dirs = (process.env.PATH ?? "").split(path.delimiter).filter(Boolean);
  const exts = process.platform === "win32" ? [".exe", ""] : [""];
  for (const d of dirs) for (const e of exts) {
    const p = path.join(d, name + e);
    if (existsSync(p)) return p;
  }
  return null;
}

/** Newest "Blender x.y" folder under a Blender Foundation directory. */
function newestInstall(root) {
  if (!existsSync(root)) return null;
  const vers = readdirSync(root)
    .map((d) => ({ d, v: /^Blender\s+(\d+)\.(\d+)/i.exec(d) }))
    .filter((x) => x.v)
    .sort((a, b) => Number(b.v[1]) - Number(a.v[1]) || Number(b.v[2]) - Number(a.v[2]));
  for (const { d } of vers) {
    const exe = path.join(root, d, "blender.exe");
    if (existsSync(exe)) return exe;
  }
  return null;
}

export function findBlender() {
  const env = process.env.BLENDER;
  if (env) {
    if (!existsSync(env)) throw new Error(`BLENDER=${env} does not exist`);
    return env;
  }
  const found = onPath("blender");
  if (found) return found;
  const candidates = [];
  if (process.platform === "win32") {
    for (const base of [process.env.ProgramFiles, process.env["ProgramFiles(x86)"], "C:\\Program Files"]) {
      if (base) candidates.push(newestInstall(path.join(base, "Blender Foundation")));
    }
  } else if (process.platform === "darwin") {
    candidates.push("/Applications/Blender.app/Contents/MacOS/Blender");
  } else {
    candidates.push("/usr/bin/blender", "/snap/bin/blender", "/usr/local/bin/blender");
  }
  const hit = candidates.find((c) => c && existsSync(c));
  if (hit) return hit;
  throw new Error("Blender not found: install Blender 4.2 or newer (blender.org), or set BLENDER to its executable");
}

/**
 * Runs `blender -b --factory-startup -P script -- ...args`. Resolves with the exit code; the tool's own
 * lines are printed as they come (onLine can collect them), the last 40 lines of everything else are kept
 * for the error message.
 */
export function runBlender(exe, script, args, { quiet = false, onLine } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(exe, ["-b", "--factory-startup", "-noaudio", "-P", script, "--", ...args], { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    const tail = [];
    let buf = "";
    const feed = (chunk) => {
      buf += chunk.toString("utf8");
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i).replace(/\r$/, "");
        buf = buf.slice(i + 1);
        tail.push(line);
        if (tail.length > 40) tail.shift();
        if (line.startsWith("[")) {
          onLine?.(line);
          if (!quiet) console.log(line);
        }
      }
    };
    child.stdout.on("data", feed);
    child.stderr.on("data", feed);
    child.on("error", reject);
    child.on("close", (code) => resolve({ code: code ?? 1, tail }));
  });
}
