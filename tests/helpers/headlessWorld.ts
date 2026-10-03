import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { NullEngine, Scene } from "@babylonjs/core";
import HavokPhysics from "@babylonjs/havok";
import { emptyFrame } from "../../src/input/actions";
import { InputHub } from "../../src/input/inputHub";
import { parseScript, ScriptInput, type ScriptStep } from "../../src/input/scriptInput";
import { World, type SceneKind } from "../../src/sim/world";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
let havokPromise: ReturnType<typeof HavokPhysics> | null = null;

/** Havok's wasm, read from node_modules (the package's exports hide it and Node has no fetch for file URLs). */
export function havok() {
  if (!havokPromise) {
    const bytes = readFileSync(path.join(root, "node_modules", "@babylonjs", "havok", "lib", "esm", "HavokPhysics.wasm"));
    const wasmBinary = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    havokPromise = HavokPhysics({ wasmBinary });
  }
  return havokPromise;
}

/** A World running on a NullEngine: the same sim code as the browser, no rendering. `scene` picks the
 *  arena (default) or the field's free-roam terrain (round 9). */
export async function headlessWorld(seed = 1, scene: SceneKind = "arena") {
  const engine = new NullEngine();
  const bScene = new Scene(engine);
  bScene.physicsEnabled = false;
  const world = new World(bScene, await havok(), seed, { scene });
  return {
    world,
    /** Run a script for n frames with a fixed camera yaw. */
    run(steps: ScriptStep[] | unknown, frames: number, cameraYaw = 0) {
      const hub = new InputHub([]);
      hub.setScript(new ScriptInput(parseScript(steps)));
      for (let i = 0; i < frames; i++) world.step(hub.sample(cameraYaw), 1 / 60);
      return world.snapshot();
    },
    idle(frames: number) {
      for (let i = 0; i < frames; i++) world.step(emptyFrame(0), 1 / 60);
      return world.snapshot();
    },
    dispose() {
      bScene.dispose();
      engine.dispose();
    },
  };
}
