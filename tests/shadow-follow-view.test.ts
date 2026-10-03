import { NullEngine, Vector3 } from "@babylonjs/core";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { DEFAULT_SETTINGS } from "../src/core/settings";
import { heightAt, rimDistance } from "../src/sim/terrain";
import type { World } from "../src/sim/world";
import { LOOKS } from "../src/view/looks";
import { NO_MODELS } from "../src/view/models/modelSet";
import { Stage } from "../src/view/stage";
import { View } from "../src/view/view";
import { headlessWorld } from "./helpers/headlessWorld";

// minimal Node stand-ins for the view's canvases and window hooks (same as tests/view-rigpool.test.ts)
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
 * Playtest 2 #10 ("some shadows are cut off on the left side"): in the field the sun's shadow map must cover
 * the floor round the hero wherever he stands. The old map was fit to the whole map with a fixed depth slab:
 * whole courtyards fell in front of its near plane (hollow: no shadows at all) or past its far plane
 * (towerfoot: shadows cut on a straight line). Checked through the real View and Babylon's shadow matrix.
 */
describe("field: the sun's shadow map covers the floor round the hero", () => {
  let h: Awaited<ReturnType<typeof headlessWorld>>;
  let world: World;
  let stage: Stage;
  let view: View;
  const draw = () => view.render(0, 1 / 60, { dx: 0, dy: 0 }, world.drainEvents());

  beforeAll(async () => {
    h = await headlessWorld(1, "field");
    world = h.world;
    stage = new Stage(new NullEngine() as never);
    stage.models = NO_MODELS;
    view = new View(stage, world, "plaza", { ...DEFAULT_SETTINGS });
    draw();
  });
  afterAll(() => {
    stage.scene.dispose();
    stage.engine.dispose();
    h.dispose();
  });

  /** Floor samples (terrain inside the rim, 1 m grid) within 25 m of the hero that get no full-strength shadow from the map. */
  const uncovered = (x: number, z: number): { bad: number; n: number; first: string } => {
    world.player.place(new Vector3(x, world.groundY(x, z), z), 0);
    draw();
    stage.scene.incrementRenderId(); // the generator caches its matrix per render id
    const t = stage.shadows.getTransformMatrix();
    const full = 1 - stage.shadows.frustumEdgeFalloff; // clip-space radius^2 where the edge fade starts
    const p = new Vector3(), c = new Vector3();
    let bad = 0, n = 0, first = "";
    for (let dx = -25; dx <= 25; dx++) {
      for (let dz = -25; dz <= 25; dz++) {
        if (dx * dx + dz * dz > 25 * 25 || rimDistance(x + dx, z + dz) < 0) continue; // past the rim: cliffs, no floor
        p.set(x + dx, heightAt(x + dx, z + dz), z + dz);
        Vector3.TransformCoordinatesToRef(p, t, c);
        n++;
        // outside the depth range Babylon's PCF returns "lit"; outside the falloff circle the shadow fades
        if (c.z < -1 || c.z > 1 || c.x * c.x + c.y * c.y > full) {
          if (!bad) first = `(${p.x.toFixed(1)}, ${p.z.toFixed(1)}) -> clip ${c.x.toFixed(2)}, ${c.y.toFixed(2)}, ${c.z.toFixed(2)}`;
          bad++;
        }
      }
    }
    return { bad, n, first };
  };

  test.each([
    ["towerfoot, the playtest screenshot", 64.86, -19.45],
    ["hollow (no character shadows at all)", -48, 40],
    ["riverside", -68, -6],
    ["spawn", 0, 12],
    ["crossing", 0, -72],
    ["highcourt", 50, 44],
    ["the east rim", 82, 0],
  ] as const)("%s", (_name, x, z) => {
    const r = uncovered(x, z);
    expect(r.n).toBeGreaterThan(1300);
    expect(r.bad, `${r.bad} of ${r.n} floor samples without shadow, first ${r.first}`).toBe(0);
  });

  test("after a look switch the box still follows the hero", () => {
    view.setLook("eclipse");
    const r = uncovered(64.86, -19.45);
    expect(r.bad, `${r.bad} of ${r.n}, first ${r.first}`).toBe(0);
    const r2 = uncovered(-48, 40);
    expect(r2.bad, `${r2.bad} of ${r2.n}, first ${r2.first}`).toBe(0);
  }, 30_000); // rebuilds the whole field
});

describe("arena: the sun's shadow map keeps its fit to the whole arena", () => {
  let h: Awaited<ReturnType<typeof headlessWorld>>;
  let stage: Stage;
  let view: View;

  beforeAll(async () => {
    h = await headlessWorld(1);
    stage = new Stage(new NullEngine() as never);
    stage.models = NO_MODELS;
    view = new View(stage, h.world, "golden", { ...DEFAULT_SETTINGS });
  });
  afterAll(() => {
    stage.scene.dispose();
    stage.engine.dispose();
    h.dispose();
  });

  test("auto-fit to every caster, the sun 34 m up-sun of the centre, depth 1-90 m, no edge fade", () => {
    h.world.player.place(new Vector3(9, 0, 9), 2);
    view.render(0, 1 / 60, { dx: 0, dy: 0 }, h.world.drainEvents());
    const sun = stage.sun;
    expect(sun.autoUpdateExtends).toBe(true);
    expect(sun.shadowFrustumSize).toBe(0);
    expect(sun.shadowMinZ).toBe(1);
    expect(sun.shadowMaxZ).toBe(90);
    expect(stage.shadows.bias).toBe(0.0015);
    expect(stage.shadows.frustumEdgeFalloff).toBe(0);
    const d = new Vector3(...LOOKS.golden.sun.dir).normalize().scale(-34);
    expect(Vector3.Distance(sun.position, d)).toBeLessThan(1e-9);
  });
});
