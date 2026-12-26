import { Vector3 } from "@babylonjs/core";
import { describe, expect, it } from "vitest";
import type { GameEvent } from "../src/combat/events";
import { Rng } from "../src/core/rng";
import type { InputFrame } from "../src/input/actions";
import { InputHub } from "../src/input/inputHub";
import { parseScript, ScriptInput } from "../src/input/scriptInput";
import { FIELD_SEALS, type SealSolid } from "../src/sim/ground";
import { COURT, insideZone, ZONES, zoneWorld } from "../src/sim/terrain";
import { castRay } from "../src/sim/wallSense";
import type { World } from "../src/sim/world";
import { MAX_ENEMIES, MAX_SPAWN } from "../src/sim/world";
import { rollWave, SEAL, WAVE } from "../src/sim/zones";
import { headlessWorld } from "./helpers/headlessWorld";

type H = Awaited<ReturnType<typeof headlessWorld>>;
type Ev = GameEvent & { at: number };

function play(h: H, frames: number, script: unknown[] = [], tweak?: (i: number, inp: InputFrame, w: World) => void) {
  const hub = new InputHub([]);
  hub.setScript(new ScriptInput(parseScript(script)));
  const events: Ev[] = [];
  for (let i = 0; i < frames; i++) {
    const inp = hub.sample(0);
    tweak?.(i, inp, h.world);
    h.world.step(inp, 1 / 60);
    for (const e of h.world.drainEvents()) events.push({ ...e, at: i });
  }
  return { events };
}
const of = <K extends GameEvent["type"]>(r: { events: Ev[] }, type: K) => r.events.filter((e): e is Extract<GameEvent, { type: K }> & { at: number } => e.type === type);

const zoneIndex = (id: string) => ZONES.findIndex((z) => z.id === id);
const P = { x: 0, z: 0 };
/** Open field spots away from every courtyard, for filling the enemy cap. */
const FILL_SPOTS = [{ x: 20, z: 15 }, { x: 10, z: 0 }, { x: 25, z: 0 }, { x: 0, z: 30 }, { x: -10, z: 22 }];
/** Spawns `count` imps in MAX_SPAWN chunks (the cap takes several spawn calls), one chunk per spot in turn. */
function spawnImps(w: World, count: number, spots: readonly { x: number; z: number }[]): void {
  for (let i = 0; count > 0; i++) {
    const n = Math.min(count, MAX_SPAWN);
    w.spawn("imp", n, spots[i % spots.length]!);
    count -= n;
  }
}
/** Puts the hero at zone-local (lx, lz) of zone `zi`, on the floor. */
function placeIn(h: H, zi: number, lx: number, lz: number, yaw = 0): void {
  const p = zoneWorld(ZONES[zi]!, lx, lz, P);
  h.world.player.place(new Vector3(p.x, h.world.groundY(p.x, p.z), p.z), yaw);
}
/** The seals of zone `zi`. */
const sealsOf = (zi: number) => FIELD_SEALS.filter((s) => s.zone === zi);
/** A level ray straight through a seal's doorway (from outside, at chest height): what it hits, if anything. */
function rayThrough(h: H, sd: SealSolid) {
  const from = new Vector3(sd.x - sd.inX * 3, sd.y0 + 1.2, sd.z - sd.inZ * 3);
  return castRay(h.world.scene, from, new Vector3(sd.inX, 0, sd.inZ), 6);
}
const killAll = (w: World, ids: readonly number[]) => {
  for (const id of ids) {
    const e = w.enemyById(id);
    if (e?.alive) e.kill();
  }
};

describe("field zones (round 11): enclosed ruin courtyards sealed during a wave", () => {
  it("there are about 8 courtyards, each with 1-3 doorways, every doorway with its own seal", () => {
    expect(ZONES.length).toBe(8);
    ZONES.forEach((z, zi) => {
      expect(z.openings.length).toBeGreaterThanOrEqual(1);
      expect(z.openings.length).toBeLessThanOrEqual(3);
      expect(sealsOf(zi)).toHaveLength(z.openings.length);
    });
  });

  it("entering closes every doorway with a real collider (Havok ray and the floor API both see it); clearing opens them", async () => {
    const h = await headlessWorld(3, "field");
    const zi = zoneIndex("highcourt"); // three doorways: two gates, one rubble
    const seals = sealsOf(zi);
    for (const sd of seals) {
      expect(rayThrough(h, sd)).toBeNull(); // open doorway before the wave
      expect(h.world.ground.blocked(sd.x, sd.y0 + 1.2, sd.z)).toBe(false);
    }
    placeIn(h, zi, 0, 0);
    const r = play(h, 3);
    expect(of(r, "zone")[0]).toMatchObject({ id: "highcourt", state: "active" });
    for (const sd of seals) {
      const hit = rayThrough(h, sd);
      expect(hit).not.toBeNull();
      expect(hit!.distance).toBeLessThan(3); // stopped at the seal, not the far wall
      expect(h.world.ground.blocked(sd.x, sd.y0 + 1.2, sd.z)).toBe(true);
    }
    // the view's shut animation runs to 1 and announces the slam once per seal
    const r2 = play(h, SEAL.closeFrames + 2);
    expect(of(r2, "seal").filter((e) => e.phase === "shut")).toHaveLength(seals.length);
    expect(h.world.zones.zones[zi]!.seals.every((s) => s.shut === 1)).toBe(true);
    // clear both parts of the wave
    const z = h.world.zones.zones[zi]!;
    const r3 = play(h, SEAL.openFrames + 8, [], (_i, _inp, w) => killAll(w, z.enemyIds));
    expect(z.state).toBe("cleared");
    expect(of(r3, "seal").filter((e) => e.phase === "open").length).toBe(seals.length);
    for (const sd of seals) {
      expect(rayThrough(h, sd)).toBeNull();
      expect(h.world.ground.blocked(sd.x, sd.y0 + 1.2, sd.z)).toBe(false);
    }
    h.dispose();
  });

  it("the hero cannot leave through a sealed doorway, jumping included; the walls hold him too", async () => {
    const h = await headlessWorld(4, "field");
    const zi = zoneIndex("wellspring");
    const zone = ZONES[zi]!;
    const gate = sealsOf(zi).find((s) => s.sealKind === "gate")!; // the east doorway
    placeIn(h, zi, 0, 0);
    h.idle(2);
    h.world.setAi(false);
    const cam = Math.atan2(-gate.inX, -gate.inZ); // looking out through the doorway
    play(h, 150, [{ at: 0, move: [0, 1] }, ...[20, 34, 60, 74, 100, 114].map((at) => ({ at, tap: ["jump"] }))], (_i, inp) => (inp.cameraYaw = cam));
    const p = h.world.player.pos;
    expect(insideZone(zone, p.x, p.z, -0.1)).toBe(true);
    expect(h.world.zones.zones[zi]!.state).toBe("active");
    h.dispose();
  });

  it("an enemy slammed into a seal stops at it (a wall slam), and stays in the courtyard", async () => {
    const h = await headlessWorld(5, "field");
    const zi = zoneIndex("wellspring");
    const zone = ZONES[zi]!;
    const gate = sealsOf(zi).find((s) => s.sealKind === "gate")!;
    placeIn(h, zi, -2, 0);
    h.idle(2);
    h.world.setAi(false);
    const z = h.world.zones.zones[zi]!;
    // fling one wave enemy hard at the doorway, from 3 m inside it
    const e = h.world.enemyById(z.enemyIds[0]!)!;
    e.pos.set(gate.x + gate.inX * 3, gate.y0, gate.z + gate.inZ * 3);
    e.body.applyHit({ damage: 0, reaction: "knockback", push: { x: -gate.inX * 22, y: 3, z: -gate.inZ * 22 }, dir: { x: -gate.inX, y: 0, z: -gate.inZ }, stun: 30, style: 0, heavy: true, blocked: false }, h.world.frame);
    const r = play(h, 40);
    const slams = of(r, "wallSlam").filter((s) => s.actor === e.id);
    expect(slams.length).toBeGreaterThanOrEqual(1);
    expect(slams[0]!.seal).toBe(true);
    expect(slams[0]!.speed).toBeGreaterThan(6);
    expect(insideZone(zone, e.pos.x, e.pos.z, -0.05)).toBe(true);
    h.dispose();
  });

  it("thrown or knocked bodies never cross the courtyard walls, however high they fly (walls are fences for bodies)", async () => {
    const h = await headlessWorld(9, "field");
    const zi = zoneIndex("moonward");
    const zone = ZONES[zi]!;
    placeIn(h, zi, 0, 0);
    h.idle(1);
    h.world.setAi(false);
    const ids = [...h.world.zones.zones[zi]!.enemyIds];
    expect(ids.length).toBeGreaterThan(0);
    for (const id of ids) {
      const b = h.world.enemyById(id)!.body;
      b.vel.x = 40; // flung hard east, and up past the wall tops
      b.vel.y = 18;
    }
    h.idle(90);
    for (const id of ids) {
      const e = h.world.enemyById(id)!;
      expect(insideZone(zone, e.pos.x, e.pos.z, -0.05)).toBe(true);
    }
    h.dispose();
  });

  it("a seal never closes on a body: it waits for the doorway, then pushes the hero in and others to their side", async () => {
    const h = await headlessWorld(6, "field");
    const zi = zoneIndex("hollow"); // one doorway
    const sd = sealsOf(zi)[0]!;
    h.world.setAi(false);
    // an imp standing in the doorway, just outside its middle
    const [imp] = h.world.spawn("imp", 1, { x: sd.x - sd.inX * 0.3, z: sd.z - sd.inZ * 0.3 });
    const e = h.world.enemyById(imp!)!;
    e.pos.set(sd.x - sd.inX * 0.3, sd.y0, sd.z - sd.inZ * 0.3);
    e.syncCollider();
    placeIn(h, zi, 0, 0);
    h.idle(2);
    const z = h.world.zones.zones[zi]!;
    expect(z.state).toBe("active");
    expect(z.seals[0]!.solid).toBe(false); // waiting: the imp is in the way
    // the hero steps into the doorway too while it waits
    h.world.player.place(new Vector3(sd.x + sd.inX * 0.2, sd.y0 + 0.15, sd.z + sd.inZ * 0.2), 0);
    h.idle(SEAL.maxWait + 3);
    expect(z.seals[0]!.solid).toBe(true);
    const g = h.world.ground as unknown as { overlaps(sd: SealSolid, x: number, y: number, z: number, r: number, hgt: number): boolean };
    const p = h.world.player;
    expect(g.overlaps(sd, p.pos.x, p.pos.y, p.pos.z, p.radius - 0.02, p.height)).toBe(false);
    expect(g.overlaps(sd, e.pos.x, e.pos.y, e.pos.z, e.radius - 0.02, e.height)).toBe(false);
    // the hero went into the courtyard, the imp (outside of centre) out of it
    expect(insideZone(ZONES[zi]!, p.pos.x, p.pos.z, 0)).toBe(true);
    expect((e.pos.x - sd.x) * sd.inX + (e.pos.z - sd.z) * sd.inZ).toBeLessThan(0);
    // and the hero is free to move (not wedged in the seal): he walks back to the centre
    const c = zoneWorld(ZONES[zi]!, 0, 0, P);
    const cam = Math.atan2(c.x - p.pos.x, c.z - p.pos.z);
    const before = Math.hypot(p.pos.x - c.x, p.pos.z - c.z);
    play(h, 40, [{ at: 0, move: [0, 1] }], (_i, inp) => (inp.cameraYaw = cam));
    expect(Math.hypot(p.pos.x - c.x, p.pos.z - c.z)).toBeLessThan(before - 2);
    h.dispose();
  });

  it("a sandbox reset inside a zone aborts the wave, opens the seals at once, and re-arms only after the hero walks out", async () => {
    const h = await headlessWorld(6, "field");
    const zi = zoneIndex("wellspring");
    placeIn(h, zi, 0, -2);
    h.idle(2);
    const z = h.world.zones.zones[zi]!;
    expect(z.state).toBe("active");
    expect(z.seals.every((s) => s.solid)).toBe(true);
    h.world.resetSandbox();
    expect(z.seals.every((s) => !s.solid && s.shut === 0)).toBe(true);
    h.idle(10);
    expect(z.state).toBe("idle");
    expect(h.world.enemies).toHaveLength(0);
    for (const sd of sealsOf(zi)) {
      expect(h.world.ground.blocked(sd.x, sd.y0 + 1.2, sd.z)).toBe(false);
      expect(rayThrough(h, sd)).toBeNull();
    }
    // out, then back in: armed again
    placeIn(h, zi, 0, -(ZONES[zi]!.hz + COURT.thick + 4));
    h.idle(2);
    placeIn(h, zi, 0, -2);
    h.idle(2);
    expect(z.state).toBe("active");
    h.dispose();
  });

  it("the spawn menu's clear mid-wave aborts back to idle and the seals open (animated); the hero walks out", async () => {
    const h = await headlessWorld(6, "field");
    const zi = zoneIndex("hollow");
    const zone = ZONES[zi]!;
    placeIn(h, zi, 0, -2);
    h.idle(2);
    const es = h.world.enemies;
    expect(es.length).toBeGreaterThanOrEqual(3);
    for (let i = 0; i < es.length; i++) for (let j = i + 1; j < es.length; j++) expect(Math.hypot(es[i]!.pos.x - es[j]!.pos.x, es[i]!.pos.z - es[j]!.pos.z)).toBeGreaterThan(0.3);
    h.world.clearEnemies();
    h.world.drainEvents();
    const z = h.world.zones.zones[zi]!;
    expect(z.state).toBe("idle");
    const out = zoneWorld(zone, 0, -(zone.hz + 8), { x: 0, z: 0 });
    const p = h.world.player.pos;
    const cam = Math.atan2(out.x - p.x, out.z - p.z);
    const r = play(h, 150, [{ at: 0, move: [0, 1] }], (_i, inp) => (inp.cameraYaw = cam));
    expect(of(r, "zone").filter((e) => e.state === "active")).toHaveLength(0);
    expect(insideZone(zone, p.x, p.z, -COURT.thick - 1)).toBe(false);
    expect(z.seals[0]!.solid).toBe(false);
    h.dispose();
  });

  it("no ambush at the enemy cap: no wave, no seals", async () => {
    const h = await headlessWorld(2, "field");
    h.world.setAi(false);
    spawnImps(h.world, MAX_ENEMIES, [{ x: 0, z: 30 }, { x: -10, z: 22 }, ...FILL_SPOTS]);
    expect(h.world.enemies.filter((e) => e.alive)).toHaveLength(MAX_ENEMIES);
    const zi = zoneIndex("wellspring");
    placeIn(h, zi, 0, 0);
    const r = play(h, 5);
    const z = h.world.zones.zones[zi]!;
    expect(z.state).toBe("idle");
    expect(of(r, "zone")).toHaveLength(0);
    expect(z.seals.every((s) => !s.solid)).toBe(true);
    h.dispose();
  });
});

describe("field zones (playtest 2): climbing out of a sealed courtyard leaves its wave running (more in court-leave.test.ts)", () => {
  it("wall kicks up the inside of a courtyard wall, a climb over the top and a drop outside change nothing; the wave goes on to part 2 and its clear", async () => {
    const h = await headlessWorld(12, "field");
    const zi = zoneIndex("hollow"); // one doorway (south): its north wall is solid
    const zone = ZONES[zi]!;
    h.world.setAi(false);
    placeIn(h, zi, 0, 0); // the wave starts
    h.idle(2);
    // then at the north wall's inner face, facing it
    placeIn(h, zi, 0, zone.hz - 0.7, zone.yaw);
    h.idle(3);
    const z = h.world.zones.zones[zi]!;
    expect(z.state).toBe("active");
    const ids = [...z.enemyIds];
    const cam = zone.yaw; // stick up = toward the north wall
    h.world.drainEvents();
    let last = -100;
    const r = play(h, 420, [{ at: 0, move: [0, 1] }, { at: 0, tap: ["jump"] }], (i, inp, w) => {
      inp.cameraYaw = cam;
      const p = w.player;
      // kick whenever the wall is in reach in the air; climb as soon as a ledge is held
      if (p.motion === "hang" && i - last > 4) {
        inp.pressed.jump = inp.held.jump = true;
        last = i;
      } else if (i > 3 && !p.grounded && p.motion !== "climb" && i - last > 12) {
        inp.pressed.jump = inp.held.jump = true;
        last = i;
      }
    });
    const kicks = of(r, "wallKick");
    expect(kicks.length).toBeGreaterThanOrEqual(2); // it really was a climb up the wall
    expect(of(r, "ledgeClimb").length).toBeGreaterThanOrEqual(1);
    const p = h.world.player.pos;
    expect(insideZone(zone, p.x, p.z, -COURT.thick)).toBe(false); // over the wall and down outside
    // no reset: the same enemies stand in there, the seal stays shut
    expect(of(r, "zone")).toHaveLength(0);
    expect(of(r, "despawn")).toHaveLength(0);
    expect(of(r, "death")).toHaveLength(0);
    expect(of(r, "seal").some((e) => e.phase === "open")).toBe(false);
    expect(z.state).toBe("active");
    expect(z.enemyIds).toEqual(ids);
    for (const id of ids) expect(h.world.enemyById(id)?.alive).toBe(true);
    expect(z.seals.every((s) => s.solid && s.shut === 1)).toBe(true);
    // back in: the same wave, no fresh one
    placeIn(h, zi, 0, 0);
    expect(of(play(h, 3), "zone")).toHaveLength(0);
    expect(z.enemyIds).toEqual(ids);
    // out again: part 2 arrives by its rule, and the clear opens the doors
    const out = zoneWorld(zone, 0, zone.hz + COURT.thick + 4, P);
    h.world.player.place(new Vector3(out.x, h.world.groundY(out.x, out.z), out.z), 0);
    killAll(h.world, ids);
    expect(of(play(h, 3), "reinforce").map((e) => e.zone)).toEqual([zone.id]);
    killAll(h.world, z.enemyIds);
    expect(of(play(h, 3), "zone").map((e) => e.state)).toEqual(["cleared"]);
    h.idle(SEAL.openFrames + 2);
    expect(z.seals.every((s) => !s.solid && s.shut === 0)).toBe(true);
    h.dispose();
  });

  it("slipping out through a doorway before he is shut in still resets the wave: its enemies are sent away, the doors open, and walking back in starts a fresh one", async () => {
    const h = await headlessWorld(12, "field");
    const zi = zoneIndex("hollow");
    const zone = ZONES[zi]!;
    const sd = sealsOf(zi)[0]!;
    h.world.setAi(false);
    const z = h.world.zones.zones[zi]!;
    // an imp at one side of the doorway holds the gate up; the hero, just in, runs back out past it
    const [holder] = h.world.spawn("imp", 1, { x: sd.x + sd.inZ * 1.2, z: sd.z - sd.inX * 1.2 });
    const d = COURT.thick / 2 + COURT.triggerInset + 0.2;
    const from = { x: sd.x + sd.inX * d - sd.inZ * 0.7, z: sd.z + sd.inZ * d + sd.inX * 0.7 };
    const cam = Math.atan2(-sd.inX, -sd.inZ);
    h.world.player.place(new Vector3(from.x, h.world.groundY(from.x, from.z), from.z), cam);
    h.idle(1);
    expect(z.state).toBe("active");
    expect(z.seals.some((s) => s.solid)).toBe(false);
    const ids = [...z.enemyIds];
    expect(ids.length).toBeGreaterThanOrEqual(3);
    h.world.drainEvents();
    const r = play(h, 30, [{ at: 0, move: [0, 1] }, { at: 0, press: ["quickRun"] }], (_i, inp) => (inp.cameraYaw = cam));
    expect(of(r, "zone").map((e) => [e.id, e.state])).toEqual([[zone.id, "reset"]]);
    expect(z.state).toBe("idle");
    // sent away (despawn, not killed)
    expect(of(r, "despawn").map((e) => e.actor).sort()).toEqual([...ids].sort());
    expect(of(r, "death")).toHaveLength(0);
    for (const id of ids) expect(h.world.enemyById(id)).toBeNull();
    expect(h.world.enemyById(holder!)?.alive).toBe(true); // not one of the wave's
    h.idle(SEAL.openFrames + 2);
    expect(z.seals.every((s) => !s.solid && s.shut === 0)).toBe(true);
    placeIn(h, zi, 0, 0);
    expect(of(play(h, 3), "zone")[0]).toMatchObject({ id: zone.id, state: "active" });
    expect(z.enemyIds.length).toBeGreaterThanOrEqual(3);
    h.dispose();
  });

  it("while the doorways close, standing in one or on a wall top is still inside; only past the outer wall face counts as out", async () => {
    const h = await headlessWorld(12, "field");
    const zi = zoneIndex("hollow");
    const zone = ZONES[zi]!;
    const sd = sealsOf(zi)[0]!;
    h.world.setAi(false);
    placeIn(h, zi, 0, 0);
    h.idle(2);
    const z = h.world.zones.zones[zi]!;
    expect(z.state).toBe("active");
    // the outer edge of the doorway (still within the wall's thickness)
    const out = COURT.thick / 2 - 0.1;
    h.world.player.place(new Vector3(sd.x - sd.inX * out, sd.y0 + 0.15, sd.z - sd.inZ * out), 0);
    h.idle(1);
    expect(z.state).toBe("active");
    // on top of the north wall
    const top = zoneWorld(zone, 0, zone.hz + COURT.thick / 2, P);
    const wallTop = h.world.floorAt(top.x, top.z, 20);
    h.world.player.place(new Vector3(top.x, wallTop, top.z), 0);
    h.idle(1);
    expect(z.state).toBe("active");
    h.dispose();
  });
});

describe("field waves (round 11): 7-10 enemies in two seeded parts", () => {
  it("every tier rolls 7-10 enemies of the tier's mix, split into two parts", () => {
    const rng = new Rng(42);
    for (const tier of [1, 2, 3] as const) {
      for (let k = 0; k < 40; k++) {
        const w = rollWave(rng, tier);
        const all = [...w.first, ...w.second];
        const n = all.reduce((a, g) => a + g.count, 0);
        expect(n).toBeGreaterThanOrEqual(7);
        expect(n).toBeLessThanOrEqual(10);
        const count = (kind: string) => all.filter((g) => g.kind === kind).reduce((a, g) => a + g.count, 0);
        expect(count("brute")).toBe(WAVE.mix[tier].brute);
        expect(count("wisp")).toBe(WAVE.mix[tier].wisp);
        expect(count("imp")).toBeGreaterThanOrEqual(3);
        const first = w.first.reduce((a, g) => a + g.count, 0);
        expect(first).toBeGreaterThanOrEqual(3);
        expect(n - first).toBeGreaterThanOrEqual(2);
      }
    }
  });

  it("part 2 arrives only when part 1 is mostly down, at the courtyard's walls, inside it", async () => {
    const h = await headlessWorld(8, "field");
    const zi = zoneIndex("crossing"); // tier 3
    const zone = ZONES[zi]!;
    placeIn(h, zi, 0, 0);
    h.idle(1);
    h.world.setAi(false);
    const z = h.world.zones.zones[zi]!;
    const first = [...z.first];
    expect(first.length).toBeGreaterThanOrEqual(4);
    expect(z.part).toBe(1);
    // kill all but two: still part 1
    killAll(h.world, first.slice(0, first.length - 2));
    const r1 = play(h, 5);
    expect(of(r1, "reinforce")).toHaveLength(0);
    expect(z.part).toBe(1);
    // one more: at most a quarter standing -> part 2
    killAll(h.world, first.slice(first.length - 2, first.length - 1));
    const r2 = play(h, 2);
    expect(of(r2, "reinforce")).toHaveLength(1);
    expect(z.part).toBe(2);
    const second = z.enemyIds.filter((id) => !first.includes(id));
    expect(second.length).toBeGreaterThanOrEqual(3);
    expect(first.length + second.length).toBeGreaterThanOrEqual(7);
    expect(first.length + second.length).toBeLessThanOrEqual(10);
    for (const id of second) {
      const e = h.world.enemyById(id)!;
      expect(insideZone(zone, e.pos.x, e.pos.z, 0)).toBe(true);
      expect(insideZone(zone, e.pos.x, e.pos.z, 3)).toBe(false); // near the walls, not in the middle
    }
    // the wave is not over while part 2 stands, even with part 1 all dead
    killAll(h.world, first);
    h.idle(3);
    expect(z.state).toBe("active");
    killAll(h.world, second);
    h.idle(2);
    expect(z.state).toBe("cleared");
    h.dispose();
  });

  it("part 2 that cannot spawn (the enemy cap) does not keep the zone sealed forever", async () => {
    const h = await headlessWorld(8, "field");
    h.world.setAi(false);
    const zi = zoneIndex("wellspring");
    placeIn(h, zi, 0, 0);
    h.idle(1);
    const z = h.world.zones.zones[zi]!;
    const first = [...z.first];
    // fill the cap elsewhere (the kills below leave corpses, which do not count)
    spawnImps(h.world, MAX_ENEMIES - first.length, [{ x: 30, z: 60 }, { x: -20, z: 60 }, ...FILL_SPOTS]);
    killAll(h.world, first);
    h.world.spawn("imp", first.length, { x: 0, z: 40 }); // back at the cap
    h.world.drainEvents();
    const r = play(h, 3);
    expect(of(r, "reinforce")).toHaveLength(1); // part 2's turn came, but nothing could spawn
    expect(z.state).toBe("cleared");
    expect(z.seals.every((s) => !s.closed)).toBe(true);
    h.dispose();
  });

  it("zones are deterministic per seed (same wave, same spots, both parts)", async () => {
    const run = async () => {
      const h = await headlessWorld(11, "field");
      h.world.setAi(false);
      const zi = zoneIndex("riverside");
      placeIn(h, zi, 0, 0);
      h.idle(2);
      const z = h.world.zones.zones[zi]!;
      killAll(h.world, z.first);
      h.idle(30);
      const out = h.world.enemies.filter((e) => e.alive).map((e) => `${e.kind}@${e.pos.x.toFixed(3)},${e.pos.y.toFixed(3)},${e.pos.z.toFixed(3)}`);
      h.dispose();
      return out;
    };
    const a = await run();
    expect(a.length).toBeGreaterThan(0);
    expect(await run()).toEqual(a);
  });
});
