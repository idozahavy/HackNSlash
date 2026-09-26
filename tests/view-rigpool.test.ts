import { NullEngine } from "@babylonjs/core";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { ENEMY_KINDS } from "../src/combat/moves/enemies";
import { DEFAULT_SETTINGS } from "../src/core/settings";
import type { World } from "../src/sim/world";
import { RIG_PREWARM, type TargetRigs } from "../src/view/rig/targetRigs";
import { Stage } from "../src/view/stage";
import { View } from "../src/view/view";
import { headlessWorld } from "./helpers/headlessWorld";

// The view draws its textures on canvases (DynamicTexture) and registers debug tools on `window`:
// minimal Node stand-ins, enough to build the real View on a NullEngine.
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
 * PERF-001 regression guard (perf/state.md): a look builds RIG_PREWARM rigs per enemy kind up front, so a
 * spawn wave within those counts binds pooled rigs and builds no meshes in the frame it appears.
 */
describe("enemy rig pools are prewarmed", () => {
  let h: Awaited<ReturnType<typeof headlessWorld>>;
  let world: World;
  let stage: Stage;
  let view: View;
  const rigs = () => view["rigs"] as TargetRigs;
  const draw = () => view.render(0, 1 / 60, { dx: 0, dy: 0 }, world.drainEvents());

  beforeAll(async () => {
    h = await headlessWorld(1);
    world = h.world;
    stage = new Stage(new NullEngine() as never);
    view = new View(stage, world, "plaza", { ...DEFAULT_SETTINGS });
    draw();
  });
  afterAll(() => {
    stage.scene.dispose();
    stage.engine.dispose();
    h.dispose();
  });

  test("every enemy kind has RIG_PREWARM rigs waiting after the look is built", () => {
    for (const kind of ENEMY_KINDS) {
      expect(RIG_PREWARM[kind]).toBeGreaterThan(0);
      expect(rigs().pooled(kind), kind).toBe(RIG_PREWARM[kind]);
    }
  });

  test("a wave within the prewarmed counts builds no meshes", () => {
    const meshes = stage.scene.meshes.length;
    for (const kind of ENEMY_KINDS) world.spawn(kind, RIG_PREWARM[kind], { x: 0, z: 2 });
    draw();
    expect(stage.scene.meshes.length).toBe(meshes);
    for (const kind of ENEMY_KINDS) expect(rigs().pooled(kind), kind).toBe(0);
    world.clearEnemies();
    draw();
  });

  test("a look switch prewarms the new look's pools", () => {
    view.setLook("neon");
    for (const kind of ENEMY_KINDS) expect(rigs().pooled(kind), kind).toBe(RIG_PREWARM[kind]);
  });
});
