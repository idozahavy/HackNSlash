import { Vector3 } from "@babylonjs/core";
import { describe, expect, it } from "vitest";
import type { GameEvent } from "../src/combat/events";
import type { HitResult } from "../src/combat/hits";
import { InputHub } from "../src/input/inputHub";
import { parseScript, ScriptInput } from "../src/input/scriptInput";
import { headlessWorld } from "./helpers/headlessWorld";

/**
 * Round 9 grapple (decision round 9 "Grapple"), headless World: sky toss, giant swing, human shield, bowling,
 * ground slam, air piledriver and aimed throws, each from a real grab driven by scripted input.
 */

type H = Awaited<ReturnType<typeof headlessWorld>>;
type Snap = ReturnType<H["world"]["snapshot"]>;
type Hit = Extract<GameEvent, { type: "hit" }> & { at: number };

function play(h: H, script: unknown[], frames: number) {
  const hub = new InputHub([]);
  hub.setScript(new ScriptInput(parseScript(script)));
  const snaps: Snap[] = [];
  const events: (GameEvent & { at: number })[] = [];
  const held: (number | null)[] = [];
  const yaw: number[] = [];
  for (let i = 0; i < frames; i++) {
    h.world.step(hub.sample(0), 1 / 60);
    snaps.push(h.world.snapshot());
    held.push(h.world.held?.id ?? null);
    yaw.push(h.world.player.yaw);
    for (const e of h.world.drainEvents()) events.push({ ...e, at: i });
  }
  return { snaps, events, held, yaw, last: snaps.at(-1)!, hits: events.filter((e): e is Hit => e.type === "hit") };
}
const moves = (r: ReturnType<typeof play>) => r.events.flatMap((e) => (e.type === "moveStart" && e.actor === 0 ? [e.move] : []));
const stagger: HitResult = { damage: 0, reaction: "stagger", push: { x: 0, y: 0, z: 0 }, dir: { x: 0, y: 0, z: -1 }, stun: 90, style: 0, heavy: false, blocked: false };

/**
 * Hero at the origin facing +z with the gauntlets, the three training dummies parked far away, AI off, a
 * staggered imp (lots of HP) right in front; the attack press grabs it. Returns the victim id once the Hold runs.
 */
async function grabbed(extra: { kind?: "imp" | "gunner"; x: number; z: number }[] = []) {
  const h = await headlessWorld(1);
  const w = h.world;
  w.player.place(new Vector3(0, 0, 0), 0);
  w.targets.slice(0, 3).forEach((t, i) => {
    t.pos.set(-14 + i * 2, 0, -12);
    t.prevPos.copyFrom(t.pos);
  });
  w.setAi(false);
  const [victim] = w.spawn("imp", 1, { x: 0, z: 1.3 });
  const others = extra.map((o) => w.spawn(o.kind ?? "imp", 1, { x: o.x, z: o.z })[0]!);
  for (const id of [victim!, ...others]) {
    const e = w.enemyById(id)!;
    e.hp = e.hpMax = 900;
    e.pos.set(id === victim ? 0 : extra[others.indexOf(id)]!.x, 0, id === victim ? 1.3 : extra[others.indexOf(id)]!.z);
    e.prevPos.copyFrom(e.pos);
  }
  h.idle(2);
  w.enemyById(victim!)!.body.applyHit(stagger, w.frame);
  const r = play(h, [{ at: 0, tap: ["swapNext"] }, { at: 2, tap: ["attack"] }], 16);
  expect(moves(r)).toEqual(["gauntlets.grab", "gauntlets.hold"]);
  expect(w.held?.id).toBe(victim);
  w.drainEvents();
  return { h, w, victim: victim!, others };
}

describe("grapple (round 9): throws out of a hold", () => {
  it("sky toss (away + heavy): the victim goes straight up into a juggle, holding heavy follows it, the air string connects", async () => {
    const { h, w, victim } = await grabbed();
    const r = play(h, [
      { at: 0, move: [0, -1], press: ["heavy"] },
      { at: 1, move: [0, 0] },
      { at: 34, release: ["heavy"] },
      { at: 36, tap: ["attack"] },
      { at: 52, tap: ["attack"] },
    ], 80);
    expect(moves(r)[0]).toBe("gauntlets.skyToss");
    const toss = r.hits.find((e) => e.move === "gauntlets.skyToss" && e.target === victim)!;
    expect(toss.reaction).toBe("launch");
    const apex = Math.max(...r.snaps.map((s) => s.enemies.find((e) => e.id === victim)!.pos[1]!));
    // round 11: about 4 m above the release point (released 2.4 m up)
    const rel = r.snaps[toss.at]!.enemies.find((e) => e.id === victim)!.pos[1]!;
    expect(apex - rel).toBeGreaterThan(3.6);
    expect(apex - rel).toBeLessThan(4.6);
    expect(r.events.some((e) => e.type === "jump" && e.actor === 0)).toBe(true); // followed it up
    expect(Math.max(...r.snaps.map((s) => s.player.pos[1]!))).toBeGreaterThan(4.2); // the follow still reaches it
    expect(r.hits.some((e) => e.move === "gauntlets.a1" && e.target === victim)).toBe(true); // air combo continues
    expect(w.held).toBe(null);
    h.dispose();
  });

  it("giant swing (heavy): three turns sweeping everyone around, then let go toward the stick", async () => {
    const { h, w, victim, others } = await grabbed([{ x: 1.9, z: 0.2 }, { x: -1.8, z: -0.8 }]);
    const r = play(h, [{ at: 0, tap: ["heavy"] }, { at: 60, move: [1, 0] }, { at: 75, move: [0, 0] }], 110);
    expect(moves(r)[0]).toBe("gauntlets.giantSwing");
    for (const id of others) expect(r.hits.some((e) => e.move === "gauntlets.giantSwing" && e.target === id)).toBe(true);
    // the hero really turned (sim yaw): more than two full turns
    let turned = 0;
    for (let i = 1; i < 68; i++) turned += Math.abs(Math.atan2(Math.sin(r.yaw[i]! - r.yaw[i - 1]!), Math.cos(r.yaw[i]! - r.yaw[i - 1]!)));
    expect(turned).toBeGreaterThan(Math.PI * 4);
    const rel = r.events.find((e) => e.type === "throw" && e.target === victim)!;
    expect(rel).toBeDefined();
    const v = w.enemyById(victim)!;
    expect(v.pos.x).toBeGreaterThan(4); // flew to +x (stick right, camera yaw 0)
    expect(Math.abs(v.pos.z)).toBeLessThan(v.pos.x);
    h.dispose();
  });

  it("bowling (toward + heavy): the victim slides along the ground through a line of enemies, bowling each over", async () => {
    const { h, w, victim, others } = await grabbed([{ x: 0, z: 4.5 }, { x: 0.3, z: 6.5 }, { x: -0.3, z: 8.5 }]);
    const r = play(h, [{ at: 0, move: [0, 1], press: ["heavy"] }, { at: 1, move: [0, 0], release: ["heavy"] }], 90);
    expect(moves(r)[0]).toBe("gauntlets.bowling");
    for (const id of others) {
      const hit = r.hits.find((e) => e.move === "gauntlets.bowling" && e.target === id);
      expect(hit, `pin ${id}`).toBeDefined();
      expect(hit!.reaction).toBe("knockback");
    }
    // it stayed on the floor the whole way (a ground slide, not a toss)
    const heights = r.snaps.slice(20, 50).map((s) => s.enemies.find((e) => e.id === victim)!.pos[1]!);
    expect(Math.max(...heights)).toBeLessThan(0.4);
    expect(w.enemyById(victim)!.pos.z).toBeGreaterThan(7);
    h.dispose();
  });

  it("ground slam (side + heavy): three slams on the victim while held, a shockwave on each side, then let go", async () => {
    const { h, w, victim, others } = await grabbed([{ x: 1.6, z: 0.9 }, { x: -1.7, z: 0.8 }]);
    const r = play(h, [{ at: 0, move: [1, 0], press: ["heavy"] }, { at: 1, move: [0, 0], release: ["heavy"] }], 110);
    expect(moves(r)[0]).toBe("gauntlets.groundSlam");
    const onVictim = r.hits.filter((e) => e.target === victim && e.move === "gauntlets.groundSlam");
    expect(onVictim.length).toBe(4); // 3 held slams + the final release
    expect(onVictim.every((e) => e.reaction === "slam")).toBe(true);
    const lastHeld = onVictim[2]!.at;
    expect(r.held[lastHeld + 1]).toBe(victim); // still in the grip after the third slam
    for (const id of others) expect(r.hits.some((e) => e.move === "gauntlets.groundSlam" && e.target === id)).toBe(true);
    expect(w.held).toBe(null);
    h.dispose();
  });

  it("aimed throw: Twilight Toss bends toward an enemy off to the side of the throw line and hits it", async () => {
    // the mark is ~25 degrees off the hero's facing (+z), 6 m out
    const { h, victim, others } = await grabbed([{ x: 2.6, z: 5.6 }]);
    const r = play(h, [{ at: 0, tap: ["attack"] }], 70);
    expect(moves(r)[0]).toBe("gauntlets.throw");
    expect(r.hits.some((e) => e.move === "gauntlets.throw" && e.target === others[0])).toBe(true);
    expect(r.events.some((e) => e.type === "throw" && e.target === victim && e.thrown)).toBe(true);
    h.dispose();
  });
});

describe("grapple (round 11): homing throws, lock tracking", () => {
  it("an aimed throw at a mark 11 m out, 28 degrees off the throw line, still connects (stronger homing, no friction stall)", async () => {
    const a = (28 * Math.PI) / 180;
    const { h, victim, others } = await grabbed([{ x: Math.sin(a) * 11, z: Math.cos(a) * 11 }]);
    const r = play(h, [{ at: 0, tap: ["attack"] }], 90);
    expect(moves(r)[0]).toBe("gauntlets.throw");
    expect(r.events.some((e) => e.type === "throw" && e.target === victim && e.thrown)).toBe(true);
    expect(r.hits.some((e) => e.move === "gauntlets.throw" && e.target === others[0])).toBe(true);
    h.dispose();
  });

  it("holding, the hero turns with the lock target he switched to (not the victim in hand) and the throw goes to it", async () => {
    const { h, w, victim, others } = await grabbed([{ x: 6, z: 1.5 }]);
    const side = others[0]!;
    const yaw0 = w.player.yaw;
    // lock (the victim in front), then switch to the enemy on the right on purpose
    const r = play(h, [{ at: 0, tap: ["lock"] }, { at: 2, tap: ["lockNext"] }], 30);
    expect(r.snaps[1]!.lock).toBe(victim);
    expect(r.snaps[3]!.lock).toBe(side);
    expect(w.player.grappleLock).toBe(side);
    const want = Math.atan2(6 - w.player.pos.x, 1.5 - w.player.pos.z);
    expect(Math.abs(w.player.yaw - want)).toBeLessThan(0.15); // turned to it while holding (it was ~76 degrees off)
    expect(Math.abs(yaw0 - want)).toBeGreaterThan(1);
    expect(r.held.every((id) => id === victim)).toBe(true); // still in the grip
    const t = play(h, [{ at: 0, tap: ["attack"] }], 70);
    expect(t.hits.some((e) => e.move === "gauntlets.throw" && e.target === side)).toBe(true);
    h.dispose();
  });

  it("a lock that hops by itself (its target died) is not followed: the hero keeps his facing and the throw ignores the hop", async () => {
    const { h, w, victim, others } = await grabbed([{ x: 5, z: 2 }, { x: -0.5, z: -6 }]);
    const [b, c] = others as [number, number];
    play(h, [{ at: 0, tap: ["lock"] }, { at: 2, tap: ["lockNext"] }], 20);
    expect(w.lock.target?.id).toBe(b);
    const facing = w.player.yaw;
    // b dies (not by the hero's hand): the lock hops to the nearest living target, the victim in hand or c behind
    const e = w.enemyById(b)!;
    e.hp = 0;
    e.kill();
    const r = play(h, [{ at: 6, tap: ["attack"] }], 60);
    expect(r.snaps[1]!.lock).not.toBe(b);
    expect(r.snaps[1]!.lock).not.toBe(null);
    expect(Math.abs(r.yaw[5]! - facing)).toBeLessThan(0.05); // no swing toward the hop
    expect(r.hits.some((x) => x.target === c)).toBe(false); // the throw did not fling round at c behind
    const thr = r.events.find((x) => x.type === "throw" && x.target === victim)!;
    expect(thr).toBeDefined();
    const v = w.enemyById(victim)!.pos;
    expect(v.x * Math.sin(facing) + v.z * Math.cos(facing)).toBeGreaterThan(3); // it flew the way the hero faced
    h.dispose();
  });
});

describe("grapple (round 9): human shield and air piledriver", () => {
  it("human shield (guard while holding): a gunner's shots hit the held enemy, the hero walks and takes nothing", async () => {
    // the gunner stands ~15 degrees off the facing: its shots would clip the hero past the small imp (the shield covers him too)
    const { h, w, victim, others } = await grabbed([{ kind: "gunner", x: 2.2, z: 8.5 }]);
    w.setAi(true);
    const hp0 = w.player.hp;
    const z0 = w.player.pos.z;
    const r = play(h, [{ at: 0, press: ["guard"] }, { at: 4, move: [0, 1] }, { at: 40, move: [0, 0] }], 148);
    expect(moves(r)[0]).toBe("gauntlets.shield");
    expect(r.held.slice(0, 140).every((id) => id === victim)).toBe(true);
    expect(w.player.pos.z - z0).toBeGreaterThan(1); // walked forward while shielding
    const shots = r.events.filter((e) => e.type === "shot" && e.actor === others[0]);
    expect(shots.length).toBeGreaterThan(0);
    expect(r.hits.some((e) => e.target === victim && e.move === "gauntlets.shield")).toBe(true);
    expect(w.player.hp).toBe(hp0);
    expect(r.hits.some((e) => e.target === 0)).toBe(false);
    h.dispose();
  });

  it("air piledriver (air grab + heavy): dives with the victim, slams it into the floor with a landing shockwave", async () => {
    const h = await headlessWorld(1);
    const w = h.world;
    w.player.place(new Vector3(0, 0, 0), 0);
    w.targets.slice(0, 3).forEach((t, i) => {
      t.pos.set(-14 + i * 2, 0, -12);
      t.prevPos.copyFrom(t.pos);
    });
    w.setAi(false);
    const [victim] = w.spawn("imp", 1, { x: 0, z: 1.5 });
    const [bystander] = w.spawn("imp", 1, { x: 1.8, z: 2.4 });
    for (const id of [victim!, bystander!]) w.enemyById(id)!.hp = w.enemyById(id)!.hpMax = 900;
    w.enemyById(victim!)!.pos.set(0, 0, 1.5);
    w.enemyById(bystander!)!.pos.set(1.8, 0, 2.4);
    h.idle(2);
    play(h, [{ at: 0, tap: ["swapNext"] }, { at: 1, tap: ["lock"] }], 4);
    // pop the victim up, jump after it, air grab (lock + side + attack), then heavy = piledriver
    w.enemyById(victim!)!.body.applyHit({ ...stagger, reaction: "launch", push: { x: 0, y: 11, z: 0 }, stun: 80 }, w.frame);
    w.drainEvents();
    const r = play(h, [
      { at: 0, tap: ["jump"] },
      { at: 10, move: [1, 0], press: ["attack"] },
      { at: 11, move: [0, 0], release: ["attack"] },
      { at: 17, tap: ["heavy"] },
    ], 90);
    expect(moves(r)).toContain("gauntlets.airGrab");
    expect(moves(r)).toContain("gauntlets.piledriver");
    const slam = r.hits.find((e) => e.move === "gauntlets.piledriver" && e.target === victim);
    expect(slam).toBeDefined();
    expect(slam!.reaction).toBe("slam");
    expect(r.hits.some((e) => e.move === "gauntlets.piledriver" && e.target === bystander)).toBe(true); // landing shockwave
    expect(r.snaps[slam!.at]!.player.pos[1]).toBeLessThan(0.05); // it lands with the hero
    h.dispose();
  });
});
