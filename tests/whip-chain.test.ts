import "./helpers/viewShims";
import { NullEngine, Vector3 } from "@babylonjs/core";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { WHIP } from "../src/combat/movesets";
import type { MoveDef } from "../src/combat/types";
import { DEFAULT_SETTINGS } from "../src/core/settings";
import { emptyFrame } from "../src/input/actions";
import { InputHub } from "../src/input/inputHub";
import { parseScript, ScriptInput } from "../src/input/scriptInput";
import type { World } from "../src/sim/world";
import { NO_MODELS } from "../src/view/models/modelSet";
import { Stage } from "../src/view/stage";
import { View } from "../src/view/view";
import { headlessWorld } from "./helpers/headlessWorld";

/**
 * Round 11 chain whip, measured on the real View (NullEngine): once a move's last hit window is over, the drawn
 * chain is reeled back in: within RECOIL_FRAMES every chain point is within REST_REACH of the hand, and stays
 * there (and never under the floor) until 20 frames after the move ends. At rest likewise. Every ground whip move.
 */
const RECOIL_FRAMES = 5;
const REST_REACH = 2.4;

interface ChainProbe {
  pts: Vector3[];
  H: Vector3;
}

describe("chain whip slack (round 11)", () => {
  let h: Awaited<ReturnType<typeof headlessWorld>>;
  let world: World;
  let stage: Stage;
  let view: View;
  const step = () => {
    world.step(emptyFrame(0), 1 / 60);
    view.render(0, 1 / 60, { dx: 0, dy: 0 }, world.drainEvents());
  };
  const chain = (): ChainProbe => (view as unknown as { hero: { whip: ChainProbe } }).hero.whip;
  /** Farthest chain point from the hand (m) and the lowest point's height over the floor (m); also checks the drawn parts agree. */
  const measure = () => {
    const c = chain();
    // the chain starts at the handle's lash anchor, the links run hand to tip, the dart sits on the chain's end
    const anchor = stage.scene.getTransformNodeByName("whipLashStart")!;
    anchor.computeWorldMatrix(true);
    expect(Vector3.Distance(c.pts[0]!, anchor.absolutePosition)).toBeLessThan(0.02);
    const m = (stage.scene.getMeshByName("whipLink") as unknown as { _thinInstanceDataStorage: { matrixData: Float32Array } })._thinInstanceDataStorage.matrixData;
    const at = (o: number) => new Vector3(m[o + 12], m[o + 13], m[o + 14]);
    expect(Vector3.Distance(at(0), c.pts[0]!)).toBeLessThan(0.15);
    expect(Vector3.Distance(at(m.length - 16), c.pts[c.pts.length - 1]!)).toBeLessThan(0.15);
    const dart = stage.scene.getMeshByName("whipPopper")!;
    expect(Vector3.Distance(dart.position, c.pts[c.pts.length - 1]!)).toBeLessThan(0.1);
    let far = 0, low = Infinity;
    for (const p of c.pts) {
      far = Math.max(far, Vector3.Distance(p, c.H));
      low = Math.min(low, p.y - world.floorAt(p.x, p.z, p.y));
    }
    return { far, low };
  };
  beforeAll(async () => {
    h = await headlessWorld(1);
    world = h.world;
    stage = new Stage(new NullEngine() as never);
    stage.models = NO_MODELS;
    view = new View(stage, world, "plaza", { ...DEFAULT_SETTINGS });
    world.targets.forEach((t, i) => { t.pos.set(-14 + i * 3, 0, 14); t.prevPos.copyFrom(t.pos); });
    world.player.fighter.swap(WHIP);
    for (let i = 0; i < 30; i++) step();
  });
  afterAll(() => {
    stage.scene.dispose();
    stage.engine.dispose();
    h.dispose();
  });

  test("at rest the chain stays within reach of the hand and above the floor", () => {
    for (let i = 0; i < 30; i++) {
      step();
      const m = measure();
      expect(m.far).toBeLessThanOrEqual(REST_REACH);
      expect(m.low).toBeGreaterThan(-0.01);
    }
  });

  test("Comet Tether on a real imp: after the reel lands the chain never shoots out past the victim again (its strike reaches ~2.3 m)", () => {
    for (let i = 0; i < 40; i++) step();
    const p = world.player.pos;
    const [id] = world.spawn("imp", 1, { x: p.x, z: p.z + 7.5 });
    world.setAi(false);
    const hub = new InputHub([]);
    hub.setScript(new ScriptInput(parseScript([{ at: 0, tap: ["lock"] }, { at: 2, move: [0, 1], press: ["heavy"] }, { at: 3, move: [0, 0] }, { at: 6, release: ["heavy"] }])));
    let reeled = false, landed = -1;
    const bad: string[] = [];
    for (let i = 0; i < 70; i++) {
      world.step(hub.sample(0), 1 / 60);
      view.render(0, 1 / 60, { dx: 0, dy: 0 }, world.drainEvents());
      if (world.player.reelTarget !== null) reeled = true;
      else if (reeled && landed < 0) landed = i;
      if (landed >= 0 && i >= landed + 2) {
        const r = measure();
        if (r.far > 3) bad.push(`f${i} ${r.far.toFixed(2)} m out`);
      }
    }
    expect(reeled).toBe(true);
    expect(bad).toEqual([]);
    world.clearEnemies();
    void id;
  });

  const ground = [...WHIP.moves.values()].filter((m) => !m.air);
  // every = 1: a render per sim step (the game); every = 3: one render per 3 steps, like a capture burst
  // (`--interval 3`, FixedLoop.advance draws once with dt = 1 step): the chain must not depend on the render rate
  const cases = ground.flatMap((m) => [1, 3].map((every) => [`${m.id} (render every ${every})`, m, every] as [string, MoveDef, number]));
  test.each(cases)("%s: reeled back in after its last hit", (_id, m, every) => {
    for (let i = 0; i < 40; i++) step(); // settle
    world.player.forceMove(m, (e) => world.emit(e));
    const lastEnd = Math.max(...m.hits.map((x) => x.to));
    const bad: string[] = [];
    for (let f = 1; f <= m.frames + 20; f++) {
      world.step(emptyFrame(0), 1 / 60);
      if (f % every !== 0) continue;
      view.render(0, 1 / 60, { dx: 0, dy: 0 }, world.drainEvents());
      const r = measure();
      if (r.low < -0.01) bad.push(`f${f} under the floor ${r.low.toFixed(2)}`);
      if (f >= lastEnd + RECOIL_FRAMES && r.far > REST_REACH) bad.push(`f${f} ${r.far.toFixed(2)} m out`);
    }
    expect(bad.slice(0, 4)).toEqual([]);
  });
});
