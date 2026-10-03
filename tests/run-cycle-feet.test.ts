import { NullEngine, Vector3 } from "@babylonjs/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../src/core/settings";
import { emptyFrame } from "../src/input/actions";
import type { World } from "../src/sim/world";
import { NO_MODELS } from "../src/view/models/modelSet";
import { Stage } from "../src/view/stage";
import { View } from "../src/view/view";
import { headlessWorld } from "./helpers/headlessWorld";

// minimal Node stand-ins for the view's canvases and window hooks (same as tests/view-ledge-hands.test.ts)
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
 * The run cycle against the ground (review of decision #13's faster run): the hero's legs swing by the stride the
 * gait clock's cadence gives (sim/gait.ts FOOTFALL, view/rig/heroRig.ts runLayer), so a boot on the floor stays
 * put. Measured on the arena's flat floor, four render samples a sim step: the lower boot's ground speed while it
 * is on the floor (within 4 cm), as a share of the hero's speed. Before: 74 % walking, 24-27 % running.
 */
describe("run cycle: the planted boot stays put", () => {
  let h: Awaited<ReturnType<typeof headlessWorld>>;
  let world: World;
  let stage: Stage;
  let view: View;

  beforeAll(async () => {
    h = await headlessWorld(1);
    world = h.world;
    world.setAi(false);
    world.targets.forEach((t, i) => { t.pos.set(-12 + i * 2, 0, 12); t.prevPos.copyFrom(t.pos); });
    stage = new Stage(new NullEngine() as never);
    stage.models = NO_MODELS;
    view = new View(stage, world, "plaza", { ...DEFAULT_SETTINGS });
  });
  afterAll(() => {
    stage.scene.dispose();
    stage.engine.dispose();
    h.dispose();
  });

  function slide(stick: number, quick: boolean): { share: number; samples: number } {
    world.player.place(new Vector3(0, 0, 13), Math.PI);
    for (let i = 0; i < 3; i++) {
      world.step(emptyFrame(Math.PI), 1 / 60);
      view.render(0, 1 / 60, { dx: 0, dy: 0 }, world.drainEvents());
    }
    let prev: { foot: string; x: number; z: number; y: number } | null = null;
    let sum = 0, n = 0, speed = 0, frames = 0;
    for (let i = 0; i < 90; i++) {
      const inp = emptyFrame(Math.PI);
      inp.moveY = stick;
      inp.held.quickRun = quick;
      world.step(inp, 1 / 60);
      world.drainEvents();
      for (let k = 1; k <= 4; k++) {
        view.render(k / 4, 1 / 240, { dx: 0, dy: 0 }, []);
        const b = view.heroBoots();
        const low = b.R.y < b.L.y ? { foot: "R", ...b.R } : { foot: "L", ...b.L };
        if (i > 40 && prev && prev.foot === low.foot && low.y < 0.04 && prev.y < 0.04) {
          sum += Math.hypot(low.x - prev.x, low.z - prev.z) * 240;
          n++;
        }
        prev = low;
      }
      if (i > 40) {
        speed += Math.hypot(world.player.vel.x, world.player.vel.z);
        frames++;
      }
    }
    return { share: sum / n / (speed / frames), samples: n };
  }

  it("walking (3 and 4.5 m/s), running (11.25) and Quick Running (18): the boot on the floor slides under 25 / 10 % of the speed", () => {
    for (const [stick, quick, max] of [[0.27, false, 0.25], [0.4, false, 0.1], [1, false, 0.1], [1, true, 0.1]] as const) {
      const r = slide(stick, quick);
      expect(r.samples, `stick ${stick}${quick ? " Quick Run" : ""}`).toBeGreaterThan(20);
      expect(r.share, `stick ${stick}${quick ? " Quick Run" : ""}: the planted boot moves at ${Math.round(r.share * 100)} % of the speed`).toBeLessThan(max);
    }
  });
});
