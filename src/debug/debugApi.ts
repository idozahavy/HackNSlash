import type { Game } from "../game";
import { parseScript, ScriptInput } from "../input/scriptInput";
import { LOOK_NAMES, type LookName } from "../view/looks";

const MAX_ADVANCE = 60 * 60 * 5; // 5 minutes of sim per call

type DebugFn = (...args: unknown[]) => unknown;
const extras: Record<string, DebugFn> = {};

/**
 * Lets a module add its own `window.__game.<name>(...)` tool (e.g. a view-only move preview)
 * without editing this file. Functions must validate their own arguments: they are callable
 * from the console and from capture screens.
 */
export function registerDebug(name: string, fn: DebugFn): void {
  if (!/^[a-zA-Z][a-zA-Z0-9]*$/.test(name)) throw new Error(`bad debug name "${name}"`);
  extras[name] = fn;
  const g = (window as unknown as { __game?: Record<string, unknown> }).__game;
  if (g) g[name] = fn;
}

/**
 * window.__game: the handle tools/tests use to drive the running game deterministically
 * (tools/capture.mjs, playtests). Every argument is validated; it is reachable from the console.
 */
export function installDebugApi(game: Game): void {
  const frames = (n: unknown): number => {
    if (typeof n !== "number" || !Number.isInteger(n) || n < 0 || n > MAX_ADVANCE) throw new Error(`frames must be an integer 0..${MAX_ADVANCE}`);
    return n;
  };
  // Render every one of the last few frames so pose blends, camera smoothing and particles look
  // exactly as they would live; earlier frames only simulate.
  const SETTLE = 20;
  const run = (total: number) => {
    const settle = Math.min(total, SETTLE);
    game.loop.advance(total - settle, false);
    for (let i = 0; i < settle; i++) game.loop.advance(1, true);
  };
  const api = {
    ready: true,
    /** The Babylon scene, for console inspection (e.g. __game.scene.getMeshByName("floor")). */
    get scene() { return game.stage.scene; },
    snapshot: () => game.world.snapshot(),
    /** Pause the realtime loop and advance exactly n sim frames. */
    advance(n: unknown) {
      game.loop.paused = true;
      run(frames(n));
      return game.world.snapshot();
    },
    /** Run a scripted input timeline for n frames (default: until the script ends + 1 s). */
    runScript(steps: unknown, n?: unknown) {
      const parsed = parseScript(steps);
      const script = new ScriptInput(parsed);
      game.input.setScript(script);
      game.loop.paused = true;
      run(n === undefined ? (parsed.at(-1)?.at ?? 0) + 60 : frames(n));
      return game.world.snapshot();
    },
    /** Hand control back to live devices. */
    releaseScript() {
      game.input.setScript(null);
    },
    setPaused(paused: unknown) {
      game.loop.paused = paused === true;
    },
    setLook(name: unknown) {
      if (!(LOOK_NAMES as readonly unknown[]).includes(name)) throw new Error(`look must be one of ${LOOK_NAMES.join(", ")}`);
      game.view.setLook(name as LookName);
      game.loop.advance(0);
    },
    setCamera(yaw: unknown, pitch: unknown) {
      if (typeof yaw !== "number" || typeof pitch !== "number" || !Number.isFinite(yaw) || !Number.isFinite(pitch)) throw new Error("yaw and pitch must be numbers (radians)");
      game.view.camera.yaw = yaw;
      game.view.camera.pitch = pitch;
      game.view.camera.cut();
      game.loop.advance(0);
    },
    camera: () => ({ yaw: game.view.camera.yaw, pitch: game.view.camera.pitch }),
    /** Draw one frame without advancing the sim (after view-only debug changes). */
    render() {
      game.loop.advance(0);
    },
    perf: () => ({ fps: Math.round(game.fps), frameMs: Math.round(game.frameMs * 10) / 10, drawCalls: game.stage.engine._drawCalls?.current ?? null, meshes: game.stage.scene.meshes.length }),
  };
  (window as unknown as { __game: typeof api }).__game = Object.assign(api, extras);
}
