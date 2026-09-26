import { Vector3 } from "@babylonjs/core";
import { describe, expect, it } from "vitest";
import type { GameEvent } from "../src/combat/events";
import { InputHub } from "../src/input/inputHub";
import { parseScript, ScriptInput } from "../src/input/scriptInput";
import type { InputFrame } from "../src/input/actions";
import { ARENA_RADIUS } from "../src/sim/arenaColliders";
import { LEDGE, WALL_KICK } from "../src/sim/player";
import { heightAt, RUIN_WALLS, ZONES } from "../src/sim/terrain";
import type { World } from "../src/sim/world";
import { headlessWorld } from "./helpers/headlessWorld";

type H = Awaited<ReturnType<typeof headlessWorld>>;
type Snap = ReturnType<World["snapshot"]>;
type Ev = GameEvent & { at: number };

/** Script run; `tweak(i, inp, w)` may edit each frame's input (reactive tests). Same pattern as the
 *  other headless World tests (tests/mobility-world.test.ts). */
function play(h: H, frames: number, script: unknown[] = [], tweak?: (i: number, inp: InputFrame, w: World) => void) {
  const hub = new InputHub([]);
  hub.setScript(new ScriptInput(parseScript(script)));
  const snaps: Snap[] = [];
  const events: Ev[] = [];
  for (let i = 0; i < frames; i++) {
    const inp = hub.sample(0);
    tweak?.(i, inp, h.world);
    h.world.step(inp, 1 / 60);
    snaps.push(h.world.snapshot());
    for (const e of h.world.drainEvents()) events.push({ ...e, at: i });
  }
  return { snaps, events, last: snaps.at(-1)! };
}

const of = <K extends GameEvent["type"]>(r: { events: Ev[] }, type: K) => r.events.filter((e): e is Extract<GameEvent, { type: K }> & { at: number } => e.type === type);
const taps = (action: string, ...frames: number[]) => frames.map((at) => ({ at, tap: [action] }));

describe("field scene (round 9 phase 10, headless World)", () => {
  it("defaults to the arena scene, unchanged (bounds, no zones can be entered from it)", async () => {
    const h = await headlessWorld(1);
    expect(h.world.sceneKind).toBe("arena");
    expect(h.world.bounds).toBe(ARENA_RADIUS);
    expect(h.world.targets.filter((t) => t.kind === "dummy")).toHaveLength(3);
    h.dispose();
  });

  it("walking over rolling terrain keeps the hero on the ground (pos.y tracks heightAt), never floating or sinking", async () => {
    const h = await headlessWorld(3, "field");
    // a stretch of real hills (see src/sim/terrain.ts hills()); walk north across it for a few seconds
    const start = new Vector3(10, h.world.groundY(10, -20), -20);
    h.world.player.place(start, 0);
    h.idle(3);
    const r = play(h, 240, [{ at: 0, move: [0, 1] }]);
    // the path must actually cross varied elevation, or this test would not exercise the terrain follow
    const heights = r.snaps.map((s) => heightAt(s.player.pos[0]!, s.player.pos[2]!));
    expect(Math.max(...heights) - Math.min(...heights)).toBeGreaterThan(0.5);
    for (const s of r.snaps.slice(20)) {
      expect(s.player.grounded).toBe(true);
      expect(Math.abs(s.player.pos[1]! - heightAt(s.player.pos[0]!, s.player.pos[2]!))).toBeLessThan(0.35);
    }
    h.dispose();
  });

  it("wall kick-jump: a fresh Jump press near a wall kicks off it (height gained, pushed away)", async () => {
    const h = await headlessWorld(4, "field");
    // RUIN_WALLS[2]: {x:-4, z:-10, yaw:0, length:6, height:4.4, thick:0.5} -> faces at z ~ -10.25 / -9.75
    const wall = RUIN_WALLS[2]!;
    const startZ = wall.z + wall.thick / 2 + 0.55; // 0.55 m from the near face, within WALL_KICK.range
    const start = new Vector3(wall.x, h.world.groundY(wall.x, startZ), startZ);
    h.world.player.place(start, Math.PI); // facing south, toward the wall
    h.idle(2);
    const r = play(h, 40, [...taps("jump", 0, 6)]);
    const kicks = of(r, "wallKick");
    expect(kicks).toHaveLength(1);
    expect(kicks[0]!.dir.z).toBeGreaterThan(0.5); // pushed back north, away from the wall
    expect(r.snaps[6]!.player.motion).toBe("wallKick");
    expect(r.snaps[7]!.player.vel[1]).toBeGreaterThan(WALL_KICK.up - 1); // a big upward kick, ~1 frame of gravity in
    const zBefore = r.snaps[6]!.player.pos[2]!;
    expect(r.snaps[14]!.player.pos[2]!).toBeGreaterThan(zBefore + 0.3); // moved away from the wall
    const apexBeforeKick = Math.max(...r.snaps.slice(0, 6).map((s) => s.player.pos[1]!));
    const apexAfterKick = Math.max(...r.snaps.slice(6, 30).map((s) => s.player.pos[1]!));
    expect(apexAfterKick).toBeGreaterThan(apexBeforeKick + 0.4); // the kick gained real height
    h.dispose();
  });

  it("ledge grab + climb: falling or rising next to a reachable ledge top grabs it; Jump climbs up onto it", async () => {
    const h = await headlessWorld(5, "field");
    // RUIN_WALLS[4]: the dedicated low wall {x:-14, z:8, yaw:0.3, length:7, height:2.3, thick:0.6}
    const wall = RUIN_WALLS[4]!;
    const nx = Math.sin(wall.yaw), nz = Math.cos(wall.yaw); // the wall's face normal (away from the wall)
    const standoff = wall.thick / 2 + 0.75;
    const start = new Vector3(wall.x - nx * standoff, h.world.groundY(wall.x - nx * standoff, wall.z - nz * standoff), wall.z - nz * standoff);
    h.world.player.place(start, wall.yaw); // facing the wall
    h.idle(2);
    const r = play(h, 60, [...taps("jump", 0)]);
    const grabs = of(r, "ledgeGrab");
    expect(grabs.length).toBeGreaterThan(0);
    const grabAt = grabs[0]!.at;
    expect(r.snaps[grabAt]!.player.motion).toBe("hang");
    expect(r.snaps[grabAt]!.player.vel).toEqual([0, 0, 0]); // holding still on the ledge
    const wallTopY = heightAt(wall.x, wall.z) + wall.height;
    expect(r.snaps[grabAt]!.player.pos[1]!).toBeLessThan(wallTopY); // hanging below the top
    // climb up (Jump while hanging)
    const climbScript = [...taps("jump", 0), ...taps("jump", grabAt + 3)];
    const c = await headlessWorld(5, "field");
    c.world.player.place(start, wall.yaw);
    c.idle(2);
    const rc = play(c, grabAt + LEDGE.climbFrames + 20, climbScript);
    expect(of(rc, "ledgeClimb").length).toBe(1);
    const landed = of(rc, "land").filter((e) => e.at > grabAt);
    expect(landed.length).toBeGreaterThan(0);
    const end = rc.last;
    expect(end.player.grounded).toBe(true);
    expect(end.player.pos[1]!).toBeGreaterThanOrEqual(wallTopY - 0.5); // standing at (or above) the ledge top
    h.dispose();
    c.dispose();
  });

  it("encounter zones: entering spawns a mixed wave and the barrier holds the hero in; clearing it drops the barrier", async () => {
    const h = await headlessWorld(6, "field");
    const zone = ZONES[0]!;
    const startZ = zone.z - 3; // 3 m inside, south of centre
    h.world.player.place(new Vector3(zone.x, h.world.groundY(zone.x, startZ), startZ), 0);
    h.idle(1);
    const dist = (s: Snap) => Math.hypot(s.player.pos[0]! - zone.x, s.player.pos[2]! - zone.z);
    let cleared = false;
    const r = play(h, 100, [{ at: 0, move: [0, -1] }], (i, _inp, w) => {
      // walking south, away from the zone centre, the whole run
      if (!cleared && i === 40) {
        const z0 = w.zones.zones[0]!;
        expect(z0.state).toBe("active");
        expect(z0.enemyIds.length).toBeGreaterThan(0);
        for (const id of [...z0.enemyIds]) w.enemyById(id)!.kill();
        cleared = true;
      }
    });
    const zoneEvents = of(r, "zone");
    expect(zoneEvents[0]).toMatchObject({ id: zone.id, state: "active" });
    expect(zoneEvents.at(-1)).toMatchObject({ id: zone.id, state: "cleared" });
    // while active (before frame 40) the barrier kept the hero within the zone radius
    const whileActive = r.snaps.slice(5, 39);
    expect(whileActive.every((s) => dist(s) <= zone.radius + 0.15)).toBe(true);
    // once cleared, the same southward walk carries the hero well past the radius
    expect(dist(r.last)).toBeGreaterThan(zone.radius + 1);
    expect(h.world.zones.zones[0]!.state).toBe("cleared");
    h.dispose();
  });
});
