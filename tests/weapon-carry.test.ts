import "./helpers/viewShims";
import { Matrix, NullEngine, Vector3, type TransformNode } from "@babylonjs/core";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { SCYTHE as SCYTHE_SET } from "../src/combat/movesets";
import { DEFAULT_SETTINGS } from "../src/core/settings";
import { emptyFrame } from "../src/input/actions";
import type { World } from "../src/sim/world";
import { NO_MODELS } from "../src/view/models/modelSet";
import { SCYTHE } from "../src/view/rig/scytheMesh";
import { Stage } from "../src/view/stage";
import { View } from "../src/view/view";
import { headlessWorld } from "./helpers/headlessWorld";

/**
 * Round 11 weapon carry, geometric checks on the real View (NullEngine): the scythe on the back lies behind the
 * torso (hero space z < 0, the hero faces +z) standing still and running, head up behind the right shoulder,
 * butt low on the left, never on the floor.
 */
describe("scythe carried on the back (round 11)", () => {
  let h: Awaited<ReturnType<typeof headlessWorld>>;
  let world: World;
  let stage: Stage;
  let view: View;
  const frame = (moveY: number) => {
    const f = emptyFrame(0);
    f.moveY = moveY;
    world.step(f, 1 / 60);
    view.render(0, 1 / 60, { dx: 0, dy: 0 }, world.drainEvents());
    stage.scene.render();
  };
  beforeAll(async () => {
    h = await headlessWorld(1);
    world = h.world;
    stage = new Stage(new NullEngine() as never);
    stage.models = NO_MODELS;
    view = new View(stage, world, "plaza", { ...DEFAULT_SETTINGS });
    world.player.fighter.swap(SCYTHE_SET);
    for (let i = 0; i < 40; i++) frame(0);
  });
  afterAll(() => {
    stage.scene.dispose();
    stage.engine.dispose();
    h.dispose();
  });

  /** A point of the scythe (its own frame) in hero space: x right, y up from the feet, z forward. */
  const heroSpace = (local: Vector3): Vector3 => {
    const sc = stage.scene.getTransformNodeByName("heroScythe") as TransformNode;
    const hero = stage.scene.getTransformNodeByName("hero") as TransformNode;
    sc.computeWorldMatrix(true);
    hero.computeWorldMatrix(true);
    const inv = new Matrix();
    hero.getWorldMatrix().invertToRef(inv);
    return Vector3.TransformCoordinates(Vector3.TransformCoordinates(local, sc.getWorldMatrix()), inv);
  };

  test.each(["idle", "run"] as const)("%s: shaft, head, butt and blade are behind the torso; head high on the left, butt low on the right", (mode) => {
    for (let i = 0; i < 40; i++) frame(mode === "run" ? 1 : 0);
    if (mode === "run") expect(Math.hypot(world.player.vel.x, world.player.vel.z)).toBeGreaterThan(3);
    const sc = stage.scene.getTransformNodeByName("heroScythe") as TransformNode;
    expect(sc.isEnabled()).toBe(true);
    // nothing else in the empty right fist: the whip handle stays hidden unless the whip is the weapon
    expect(stage.scene.getTransformNodeByName("whipHandle")!.isEnabled()).toBe(false);
    expect(sc.parent?.name).toBe("heroScytheBack");
    const pts = {
      head: heroSpace(new Vector3(0, -SCYTHE.head, 0)),
      butt: heroSpace(new Vector3(0, SCYTHE.butt, 0)),
      mid: heroSpace(new Vector3(0, (SCYTHE.butt - SCYTHE.head) / 2, 0)),
      blade: heroSpace(new Vector3(SCYTHE.reach, -SCYTHE.head + SCYTHE.curl, 0)),
    };
    for (const [n, p] of Object.entries(pts)) {
      expect(p.z, `${mode} ${n} ${p.toString()}`).toBeLessThan(-0.14); // behind the back
      expect(p.z, `${mode} ${n} ${p.toString()}`).toBeGreaterThan(-0.75); // but on it, not floating away
    }
    // the shaft (radius included) never enters the chest volume (design/models/contract.json torso: 0.42 wide x
    // 0.30 deep, from the torso joint up 0.66), sampled along its whole length in the torso's own frame
    const torso = stage.scene.getTransformNodeByName("torso") as TransformNode;
    const sc2 = stage.scene.getTransformNodeByName("heroScythe") as TransformNode;
    torso.computeWorldMatrix(true);
    const inv = new Matrix();
    torso.getWorldMatrix().invertToRef(inv);
    const R = 0.035;
    for (let i = 0; i <= 40; i++) {
      const y = SCYTHE.butt - (i / 40) * (SCYTHE.butt + SCYTHE.head);
      const p = Vector3.TransformCoordinates(Vector3.TransformCoordinates(new Vector3(0, y, 0), sc2.getWorldMatrix()), inv);
      const inside = Math.abs(p.x) < 0.21 + R && p.y > 0 && p.y < 0.66 && Math.abs(p.z) < 0.15 + R;
      expect(inside, `${mode} shaft point ${i} ${p.toString()} inside the chest`).toBe(false);
    }
    expect(pts.head.y).toBeGreaterThan(1.7); // above the shoulders
    // round 11 second review: head behind the LEFT shoulder, butt at the right hip, so the shaft crosses the model's
    // harness strap (right shoulder -> left hip) in an X instead of lining up with it; the crescent curls to the right
    expect(pts.head.x).toBeLessThan(-0.1);
    expect(pts.butt.x).toBeGreaterThan(0.03);
    expect(pts.butt.x).toBeLessThan(0.2); // tucked behind the right hip, clear of the hanging right hand (it read as a baton in the fist)
    expect(pts.blade.x).toBeGreaterThan(pts.head.x + 0.4);
    expect(pts.butt.y).toBeGreaterThan(0.25); // off the floor
  });
});
