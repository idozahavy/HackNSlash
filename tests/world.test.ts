import { describe, expect, it } from "vitest";
import { ARENA_RADIUS } from "../src/sim/arenaColliders";
import { MOVE } from "../src/sim/player";
import { headlessWorld } from "./helpers/headlessWorld";

describe("World (headless, Havok in Node)", () => {
  it("spawns grounded and stays put without input", async () => {
    const h = await headlessWorld();
    const s = h.idle(60);
    expect(s.player.grounded).toBe(true);
    expect(s.player.pos[1]).toBeCloseTo(0, 1);
    h.dispose();
  });

  it("runs forward at run speed relative to the camera", async () => {
    const h = await headlessWorld();
    const s = h.run([{ at: 0, move: [0, 1] }], 60, Math.PI / 2); // camera faces +X
    expect(s.player.vel[0]).toBeCloseTo(MOVE.runSpeed, 0);
    expect(Math.abs(s.player.vel[2])).toBeLessThan(0.1);
    expect(s.player.pos[0]).toBeGreaterThan(5);
    h.dispose();
  });

  it("jumps and lands", async () => {
    const h = await headlessWorld();
    const up = h.run([{ at: 5, tap: ["jump"] }], 20);
    expect(up.player.grounded).toBe(false);
    expect(up.player.pos[1]).toBeGreaterThan(1);
    const down = h.idle(60);
    expect(down.player.grounded).toBe(true);
    h.dispose();
  });

  it("cannot leave the arena", async () => {
    const h = await headlessWorld();
    const s = h.run([{ at: 0, move: [0, -1] }], 300);
    expect(Math.hypot(s.player.pos[0], s.player.pos[2])).toBeLessThan(ARENA_RADIUS);
    h.dispose();
  });

  it("toggles lock-on and picks a soft target in front", async () => {
    const h = await headlessWorld();
    const soft = h.idle(1);
    expect(soft.soft).toBe(null); // dummies are 8 m ahead: outside soft-target range
    const locked = h.run([{ at: 0, tap: ["lock"] }], 5);
    expect(locked.lock).toBe(1); // the dummy straight ahead
    const released = h.run([{ at: 0, tap: ["lock"] }], 5);
    expect(released.lock).toBe(null);
    h.dispose();
  });

  it("is deterministic: same seed + same input = same state", async () => {
    const script = [{ at: 0, move: [0.4, 1] }, { at: 20, tap: ["jump"] }, { at: 50, move: [-1, 0] }, { at: 70, tap: ["lock"] }];
    const a = await headlessWorld(7);
    const b = await headlessWorld(7);
    expect(a.run(script, 120)).toEqual(b.run(script, 120));
    a.dispose();
    b.dispose();
  });
});
