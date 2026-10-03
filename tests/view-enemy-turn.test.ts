import { NullEngine, Vector3 } from "@babylonjs/core";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { angleDiff, yawTo } from "../src/combat/vec";
import { STEP } from "../src/core/loop";
import { DEFAULT_SETTINGS } from "../src/core/settings";
import { InputHub } from "../src/input/inputHub";
import { parseScript, ScriptInput } from "../src/input/scriptInput";
import type { Enemy } from "../src/sim/enemies";
import type { World } from "../src/sim/world";
import { NO_MODELS } from "../src/view/models/modelSet";
import type { TargetRigs } from "../src/view/rig/targetRigs";
import { Stage } from "../src/view/stage";
import { View } from "../src/view/view";
import { fixtureModels } from "./helpers/fixtureModels";
import { headlessWorld } from "./helpers/headlessWorld";

// The view draws its textures on canvases (DynamicTexture) and registers debug tools on `window`:
// minimal Node stand-ins, enough to build the real View on a NullEngine (as in view-rigpool.test.ts).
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

type Node = { rotation: Vector3; getAbsolutePosition(): Vector3; computeWorldMatrix(force: boolean): unknown };

/**
 * Playtest 2 #9, the view side: a brute hit in the back keeps its facing (the sim no longer snaps it round), so
 * its hit reaction must read as a blow from behind (it lurches forward), and the slow turn back to the hero that
 * follows must look like a turn: it stomps round on the spot instead of sliding round on still legs.
 */
describe.each([["primitive rigs", () => NO_MODELS], ["fixture models", fixtureModels]] as const)("a brute flanked from behind (%s)", (_name, models) => {
  let h: Awaited<ReturnType<typeof headlessWorld>>;
  let world: World;
  let stage: Stage;
  let view: View;
  const draw = () => view.render(0, 1 / 60, { dx: 0, dy: 0 }, world.drainEvents());
  const hub = new InputHub([]);
  const step = () => {
    world.step(hub.sample(0), 1 / 60);
    draw();
  };
  /** The hero 1.8 m behind a brute that faces away from him; it never attacks here (it only turns). */
  const flanked = (): { e: Enemy; part: (name: string) => Node; root: Node } => {
    world.clearEnemies();
    world.player.place(new Vector3(0, 0, -2), 0);
    const [id] = world.spawn("brute", 1, { x: 0, z: -0.2 });
    const e = world.enemyById(id!)!;
    e.yaw = 0; // facing +z, away from the hero
    e.mind.cooldown = 10_000;
    hub.setScript(new ScriptInput(parseScript([])));
    draw();
    const rig = (view["rigs"] as TargetRigs).get(id!)!;
    return { e, part: (name) => (rig as unknown as Record<string, Node>)[name]!, root: rig.root as unknown as Node };
  };

  beforeAll(async () => {
    h = await headlessWorld(1);
    world = h.world;
    for (const t of world.targets) t.kill(1e9);
    stage = new Stage(new NullEngine() as never);
    stage.models = models();
    view = new View(stage, world, "plaza", { ...DEFAULT_SETTINGS });
    draw();
  });
  afterAll(() => {
    stage.scene.dispose();
    stage.engine.dispose();
    h.dispose();
  });

  test("hit in the back it lurches forward, along its own facing (not back toward the hero)", () => {
    const { e, part, root } = flanked();
    const head = part("head");
    const fwd = () => {
      head.computeWorldMatrix(true);
      const p = head.getAbsolutePosition();
      const r = root.getAbsolutePosition();
      return (p.x - r.x) * Math.sin(e.yaw) + (p.z - r.z) * Math.cos(e.yaw);
    };
    const rest = fwd();
    hub.setScript(new ScriptInput(parseScript([{ at: 0, tap: ["attack"] }])));
    let hitAt = -1;
    const lean: number[] = [];
    for (let i = 0; i < 24; i++) {
      step();
      if (hitAt < 0 && e.hurt.lastHitFrame >= 0) hitAt = i;
      if (hitAt >= 0) lean.push(fwd() - rest);
    }
    expect(hitAt).toBeGreaterThanOrEqual(0);
    expect(Math.abs(angleDiff(e.yaw, 0))).toBeLessThan(0.3); // still facing away: no snap
    expect(Math.max(...lean.slice(0, 10))).toBeGreaterThan(0.08); // the head is thrown forward
    expect(Math.min(...lean.slice(0, 10))).toBeGreaterThan(-0.05); // never back toward the hit
  });

  test("turning back to the hero on the spot its legs stomp round and its head leads; facing him it stands still", () => {
    const { e, part } = flanked();
    const legR = part("legR");
    const head = part("head");
    const legs: number[] = [];
    const heads: number[] = [];
    const start = { x: e.pos.x, z: e.pos.z };
    for (let i = 0; i < 170; i++) {
      step();
      legs.push(legR.rotation.x);
      heads.push(head.rotation.y);
    }
    expect(Math.hypot(e.pos.x - start.x, e.pos.z - start.z)).toBeLessThan(0.05); // on the spot
    expect(Math.abs(angleDiff(e.yaw, yawTo(e.pos, world.player.pos)))).toBeLessThan(0.05); // came round
    // while it turns (~1.4 s for the half turn) both legs lift and swing, and the head looks ahead into the turn
    const during = legs.slice(10, 75);
    expect(Math.max(...during)).toBeGreaterThan(0.15);
    expect(Math.min(...during)).toBeLessThan(-0.15);
    expect(Math.max(...heads.slice(10, 75).map(Math.abs))).toBeGreaterThan(0.15);
    // facing him it stands planted
    expect(Math.abs(legs.at(-1)!)).toBeLessThan(0.02);
    expect(Math.abs(heads.at(-1)!)).toBeLessThan(0.02);
  });

  test("imps and gunners step round a turn on the spot too; the hovering wisp swings its tail out behind it instead", () => {
    world.clearEnemies();
    world.setAi(false); // the sim leaves their facing alone: the test turns them, each at its own turn rate
    world.player.place(new Vector3(0, 0, -8), 0);
    const at = { imp: [-2.5, 0], gunner: [2.5, 0], wisp: [0, 4] } as const;
    const es = (Object.keys(at) as (keyof typeof at)[]).map((kind) => world.enemyById(world.spawn(kind, 1, { x: at[kind][0], z: at[kind][1] })[0]!)!);
    draw();
    const rig = (e: Enemy) => (view["rigs"] as TargetRigs).get(e.id) as unknown as Record<string, Node & number>;
    const [imp, gunner, wisp] = es as [Enemy, Enemy, Enemy];
    const swing = { imp: 0, gunner: 0 };
    for (let i = 0; i < 40; i++) {
      world.step(hub.sample(0), 1 / 60);
      for (const e of es) e.yaw += e.stats.turnRate / 60;
      draw();
      if (i < 5) continue;
      swing.imp = Math.max(swing.imp, Math.abs(rig(imp)["legR"]!.rotation.x));
      swing.gunner = Math.max(swing.gunner, Math.abs(rig(gunner)["hipR"]!.rotation.x));
    }
    expect(swing.imp).toBeGreaterThan(0.15);
    expect(swing.gunner).toBeGreaterThan(0.15);
    expect(rig(wisp)["drag"]).toBeLessThan(-0.15); // turning one way, its tail trails the other
    world.setAi(true);
  });

  /**
   * Draws `seconds` of game time at `hz` the way FixedLoop does: fixed 1/60 s sim steps (`onStep` after each), one
   * render per display frame with its interpolation alpha, `each(simSeconds)` after every render.
   */
  const runAt = (hz: number, seconds: number, onStep: () => void, each: (simT: number) => void) => {
    let steps = 0;
    for (let i = 1; i <= Math.round(seconds * hz); i++) {
      const due = (i * 60) / hz;
      while (steps + 1 <= due + 1e-9) {
        world.step(hub.sample(0), STEP);
        onStep();
        steps++;
      }
      view.render(due - steps, 1 / hz, { dx: 0, dy: 0 }, world.drainEvents());
      each(steps * STEP);
    }
  };
  type Reading = { turn: number; swing: number };
  const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;

  test("the turn reading and its stepping are the same drawn at 60, 144 or 240 Hz", () => {
    const rates = [60, 144, 240] as const;
    // an imp turned at its full 14 rad/s every sim step (AI off: only the test turns it)
    const imp = new Map<number, Reading>();
    for (const hz of rates) {
      world.clearEnemies();
      world.setAi(false);
      world.player.place(new Vector3(0, 0, -8), 0);
      const e = world.enemyById(world.spawn("imp", 1, { x: 0, z: 2 })[0]!)!;
      draw();
      const rig = (view["rigs"] as TargetRigs).get(e.id) as unknown as { act: { turn: number }; legR: Node };
      const turns: number[] = [];
      let swing = 0;
      runAt(hz, 0.8, () => (e.yaw += e.stats.turnRate * STEP), (simT) => {
        if (simT < 0.25) return; // past the reading's smoothing
        turns.push(rig.act.turn);
        swing = Math.max(swing, Math.abs(rig.legR.rotation.x));
      });
      imp.set(hz, { turn: mean(turns), swing });
    }
    world.setAi(true);
    // the brute turning round on its own (2.2 rad/s), flanked as above
    const brute = new Map<number, Reading>();
    for (const hz of rates) {
      const { part } = flanked();
      const rig = (view["rigs"] as TargetRigs).get(world.enemies[0]!.id) as unknown as { act: { turn: number } };
      const legR = part("legR");
      const turns: number[] = [];
      let swing = 0;
      runAt(hz, 1.1, () => undefined, (simT) => {
        if (simT < 0.3) return;
        turns.push(Math.abs(rig.act.turn));
        swing = Math.max(swing, Math.abs(legR.rotation.x));
      });
      brute.set(hz, { turn: mean(turns), swing });
    }
    for (const hz of rates) {
      expect(imp.get(hz)!.turn, `imp turn @${hz} Hz`).toBeCloseTo(14, 0);
      expect(brute.get(hz)!.turn, `brute turn @${hz} Hz`).toBeCloseTo(2.2, 1);
      expect(Math.abs(imp.get(hz)!.swing / imp.get(60)!.swing - 1), `imp steps @${hz} Hz`).toBeLessThan(0.1);
      expect(Math.abs(brute.get(hz)!.swing / brute.get(60)!.swing - 1), `brute steps @${hz} Hz`).toBeLessThan(0.1);
    }
  });
});
