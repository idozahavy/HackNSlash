import { NullEngine } from "@babylonjs/core";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { DEFAULT_SETTINGS } from "../src/core/settings";
import type { World } from "../src/sim/world";
import { Stage } from "../src/view/stage";
import { View } from "../src/view/view";
import { headlessWorld } from "./helpers/headlessWorld";

// Same Node stand-ins as tests/view-rigpool.test.ts: enough to build the real View on a NullEngine.
const noop2d = new Proxy({}, {
  get: (_t, k) => {
    if (k === "measureText") return () => ({ width: 1 });
    if (k === "createLinearGradient" || k === "createRadialGradient") return () => ({ addColorStop() {} });
    if (k === "getImageData") return (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h });
    return () => undefined;
  },
  set: () => true,
});
const g = globalThis as Record<string, unknown>;
g.window ??= globalThis;
g.addEventListener ??= () => undefined;
g.removeEventListener ??= () => undefined;
g.OffscreenCanvas ??= class { constructor(readonly width: number, readonly height: number) {} getContext() { return noop2d; } };

/**
 * Blob shadows share one material per look. A look switch disposes the look root with its materials
 * (Stage.applyLook), so a material cached across looks would leave every blob built afterwards with a
 * disposed material (no contact shadows after switching the arena look).
 */
describe("blob shadows survive a look switch", () => {
  let h: Awaited<ReturnType<typeof headlessWorld>>;
  let world: World;
  let stage: Stage;
  let view: View;

  beforeAll(async () => {
    h = await headlessWorld(1);
    world = h.world;
    stage = new Stage(new NullEngine() as never);
    view = new View(stage, world, "plaza", { ...DEFAULT_SETTINGS });
    view.render(0, 1 / 60, { dx: 0, dy: 0 }, world.drainEvents());
  });
  afterAll(() => {
    stage.scene.dispose();
    stage.engine.dispose();
    h.dispose();
  });

  test("every blob mesh uses a live material after switching looks twice", () => {
    for (const look of ["neon", "golden"] as const) {
      view.setLook(look);
      view.render(0, 1 / 60, { dx: 0, dy: 0 }, world.drainEvents());
      const blobs = stage.scene.meshes.filter((m) => /Blob$/.test(m.name) && !m.isDisposed());
      expect(blobs.length, look).toBeGreaterThan(0);
      for (const b of blobs) expect(stage.scene.materials.includes(b.material!), `${look}: ${b.name}`).toBe(true);
    }
  });
});
