import { NullEngine, Vector3, type TransformNode } from "@babylonjs/core";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { DEFAULT_SETTINGS } from "../src/core/settings";
import { InputHub } from "../src/input/inputHub";
import { parseScript, ScriptInput } from "../src/input/scriptInput";
import { RUIN_WALLS } from "../src/sim/terrain";
import type { World } from "../src/sim/world";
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
 * Field (round 11 review): hanging from a ledge (and shimmying along it) the hero's hands grip its lip:
 * both hand joints within a few cm of the ledge top, over the wall, and no gun in hand.
 */
describe("ledge hang: the hands are on the lip", () => {
  let h: Awaited<ReturnType<typeof headlessWorld>>;
  let world: World;
  let stage: Stage;
  let view: View;
  const draw = () => view.render(0, 1 / 60, { dx: 0, dy: 0 }, world.drainEvents());

  beforeAll(async () => {
    h = await headlessWorld(5, "field");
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

  test("hanging and shimmying on the low practice wall", () => {
    const wall = RUIN_WALLS[4]!;
    const nx = Math.sin(wall.yaw), nz = Math.cos(wall.yaw);
    const sx = wall.x - nx * (wall.thick / 2 + 0.75), sz = wall.z - nz * (wall.thick / 2 + 0.75);
    world.player.place(new Vector3(sx, world.groundY(sx, sz), sz), wall.yaw);
    // a shot first, so the guns would be "out" (they must be stowed while hanging)
    const hub = new InputHub([]);
    hub.setScript(new ScriptInput(parseScript([{ at: 0, tap: ["shoot"] }, { at: 4, tap: ["jump"] }, { at: 40, move: [1, 0] }])));
    const rig = view["hero"] as unknown as { j: Record<string, TransformNode>; handL: TransformNode; gear: { pistols: { isEnabled(): boolean }[] } };
    const check = (label: string) => {
      const l = world.player.ledge;
      expect(l.on, label).toBe(true);
      for (const hand of [rig.j.wrR!, rig.handL]) {
        hand.computeWorldMatrix(true);
        const p = hand.absolutePosition;
        expect(Math.abs(p.y - (l.top + 0.05)), `${label} hand height`).toBeLessThan(0.08);
        // over the wall (past its face), not out in the air in front of it
        const face = (p.x - world.player.pos.x) * -l.nx + (p.z - world.player.pos.z) * -l.nz;
        expect(face, `${label} hand reach`).toBeGreaterThan(0.35);
      }
      for (const pistol of rig.gear.pistols) expect(pistol.isEnabled(), `${label} pistol stowed`).toBe(false);
    };
    for (let i = 0; i < 70; i++) {
      world.step(hub.sample(wall.yaw), 1 / 60);
      draw();
      if (i === 30) check("hang");
    }
    expect(world.player.motion).toBe("shimmy");
    check("shimmy");
  });
});
