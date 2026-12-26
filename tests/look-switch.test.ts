import { NullEngine, type Material } from "@babylonjs/core";
import { describe, expect, it } from "vitest";
import "./helpers/viewShims";
import { DEFAULT_SETTINGS } from "../src/core/settings";
import type { SceneKind } from "../src/sim/world";
import type { LookName } from "../src/view/looks";
import { Stage } from "../src/view/stage";
import { View } from "../src/view/view";
import { headlessWorld } from "./helpers/headlessWorld";

/**
 * Switching the Area (project review): the previous look's meshes go, what the looks share stays, and nothing piles up.
 * `Stage.dot` (the soft particle dot) is made once; the weather's disposal took it with it, so rain and embers never
 * showed again. Every brute rig left its unused floor decal material behind.
 */
const TOUR: readonly LookName[] = ["neon", "eclipse", "golden", "plaza"];

const byName = (ms: readonly Material[]) => {
  const out: Record<string, number> = {};
  for (const m of ms) out[m.name] = (out[m.name] ?? 0) + 1;
  return out;
};

describe.each(["arena", "field"] as const)("switching the look back and forth (%s)", (kind: SceneKind) => {
  it("the shared dot texture survives the weather it is used by, and no materials or textures pile up", async () => {
    const h = await headlessWorld(1, kind);
    const stage = new Stage(new NullEngine() as never);
    const scene = stage.scene;
    const view = new View(stage, h.world, "plaza", { ...DEFAULT_SETTINGS });
    const draw = () => view.render(0, 1 / 60, { dx: 0, dy: 0 }, h.world.drainEvents());
    const weather = () => scene.particleSystems.map((p) => p.name);
    draw();
    let first: { materials: Record<string, number>; textures: number } | null = null;
    for (let round = 0; round < 2; round++) {
      for (const look of kind === "field" ? TOUR.slice(0, 2) : TOUR) { // a field look takes seconds to build here
        view.setLook(look);
        draw();
        expect(weather(), look).toEqual(look === "neon" ? ["rain"] : look === "eclipse" ? ["embers"] : []);
        for (const p of scene.particleSystems) {
          expect(p.particleTexture, `${look}, round ${round}`).toBe(stage.dot);
          expect(stage.dot.getInternalTexture(), `${look}, round ${round}: the dot is still on the GPU`).not.toBeNull();
        }
        expect(scene.textures.includes(stage.dot), `after ${look}, round ${round}`).toBe(true);
      }
      const now = { materials: byName(scene.materials), textures: scene.textures.length };
      if (first) expect(now).toEqual(first);
      first ??= now;
    }
    scene.dispose();
    stage.engine.dispose();
    h.dispose();
  });
});
