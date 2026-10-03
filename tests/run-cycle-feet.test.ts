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
 * The run cycle against the ground (review of decision #13's faster run, and of the gait pass): the legs are solved
 * against the floor by the stride (sim/gait.ts FOOTFALL, view/rig/heroRig.ts runLayer). A planted boot rocks heel ->
 * toe on its footprint, the swinging one clears the floor. Measured on the arena's flat floor at four render
 * samples a sim step, the hero running straight:
 * - contact slide: how far a heel or toe moves while on the floor (within 2 cm) from where it touched down;
 * - swing clearance: the swinging boot's lowest point as its sole passes under the hip;
 * - the walk's swing heel: how high the heel of the boot in the air gets.
 * Before (the boot swung by a straight-leg arc): contact slide 0.67 m walking, 0.02 running, 0.80 at Quick Run (the
 * toe dragged on); the swinging boot passed under the hip within 3 cm of the floor; the walk's heel kicked to 0.56 m.
 */
describe("run cycle: planted boots stay put, swinging ones clear the floor", () => {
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

  function measure(stick: number, quick: boolean) {
    world.player.place(new Vector3(0, 0, 13), Math.PI);
    for (let i = 0; i < 3; i++) {
      world.step(emptyFrame(Math.PI), 1 / 60);
      view.render(0, 1 / 60, { dx: 0, dy: 0 }, world.drainEvents());
    }
    const clear: number[] = [];
    let slide = 0, swingHeel = 0, speed = 0, n = 0;
    const touched: Record<string, { x: number; z: number } | null> = {};
    // frames 45-75: at full speed, short of the ring wall (18 m/s from z 13)
    for (let i = 0; i < 76; i++) {
      const inp = emptyFrame(Math.PI);
      inp.moveY = stick;
      inp.held.quickRun = quick;
      world.step(inp, 1 / 60);
      world.drainEvents();
      for (let k = 1; k <= 4; k++) {
        view.render(k / 4, 1 / 240, { dx: 0, dy: 0 }, []);
        if (i < 45) continue;
        const p = world.player;
        const heroZ = p.prevPos.z + (p.pos.z - p.prevPos.z) * (k / 4);
        speed += Math.hypot(p.vel.x, p.vel.z);
        n++;
        const soles = view.heroSoles();
        for (const side of ["R", "L"] as const) {
          const [heel, mid, toe] = soles[side] as [Vector3, Vector3, Vector3];
          const low = Math.min(heel.y, mid.y, toe.y);
          if (low > 0.03) {
            swingHeel = Math.max(swingHeel, heel.y);
            if (Math.abs(mid.z - heroZ) < 0.1) clear.push(low);
          }
          for (const [name, v] of [["heel", heel], ["toe", toe]] as const) {
            const key = side + name;
            if (v.y < 0.02) {
              touched[key] ??= { x: v.x, z: v.z };
              slide = Math.max(slide, Math.hypot(v.x - touched[key]!.x, v.z - touched[key]!.z));
            } else touched[key] = null;
          }
        }
      }
    }
    return { slide, clear: Math.min(...clear), samples: clear.length, swingHeel, speed: speed / n };
  }

  it("walking (3 m/s): the heel / toe on the floor stays within 3 cm, the swing clears 5 cm, its heel stays under 0.3 m", () => {
    const r = measure(0.27, false);
    expect(r.speed).toBeCloseTo(3, 0);
    expect(r.slide).toBeLessThan(0.03);
    expect(r.samples).toBeGreaterThan(4);
    expect(r.clear).toBeGreaterThan(0.05);
    expect(r.swingHeel).toBeLessThan(0.3);
  });

  it("running (11.25 m/s): planted within 3 cm, the swinging boot passes under the hip 0.25 m up", () => {
    const r = measure(1, false);
    expect(r.speed).toBeGreaterThan(11);
    expect(r.slide).toBeLessThan(0.03);
    expect(r.samples).toBeGreaterThan(4);
    expect(r.clear).toBeGreaterThan(0.25);
  });

  it("Quick Running (18 m/s): planted within 3 cm, the swinging boot passes under the hip 0.38 m up", () => {
    const r = measure(1, true);
    expect(r.speed).toBeGreaterThan(17.5);
    expect(r.slide).toBeLessThan(0.03);
    expect(r.samples).toBeGreaterThan(4);
    expect(r.clear).toBeGreaterThan(0.38);
  });
});
