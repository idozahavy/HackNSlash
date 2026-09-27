import { Vector3 } from "@babylonjs/core";
import { describe, expect, it } from "vitest";
import type { GameEvent } from "../src/combat/events";
import { HOOK } from "../src/combat/moves/scythe";
import { SCYTHE } from "../src/combat/movesets";
import { InputHub } from "../src/input/inputHub";
import { parseScript, ScriptInput } from "../src/input/scriptInput";
import { headlessWorld } from "./helpers/headlessWorld";

type H = Awaited<ReturnType<typeof headlessWorld>>;
type Snap = ReturnType<H["world"]["snapshot"]>;
type Hit = Extract<GameEvent, { type: "hit" }> & { at: number };

const DEG = Math.PI / 180;
/** Round 11: the orbit throw is the s1 s2 pause branch: s1, s2 on its cancel frame, a pause after s2 ends, attack. */
const THROW = [{ at: 0, tap: ["attack"] }, { at: 17, tap: ["attack"] }, { at: 66, tap: ["attack"] }];
const THROW_AT = 66;
/** Hero spot for the crowd tests: the training dummies (0,2), (-4,5), (4,5) are all > 7 m away. */
const HERO = { x: 0, z: -6 };

/** Hero at HERO facing +z holding the scythe; AI off so the crowd stays where it is put. */
async function setup(at: { x: number; z: number } = HERO) {
  const h = await headlessWorld(1);
  h.world.setAi(false);
  h.world.player.place(new Vector3(at.x, 0, at.z), 0);
  h.world.player.fighter.swap(SCYTHE);
  h.idle(2);
  h.world.drainEvents();
  return h;
}

/** One imp per bearing (degrees off the hero's facing, + = right) at `dist` m from HERO. */
function ring(h: H, bearings: number[], dist: number): number[] {
  return bearings.map((b) => h.world.spawn("imp", 1, { x: HERO.x + Math.sin(b * DEG) * dist, z: HERO.z + Math.cos(b * DEG) * dist })[0]!);
}

function play(h: H, script: unknown[], frames: number) {
  const hub = new InputHub([]);
  hub.setScript(new ScriptInput(parseScript(script)));
  const snaps: Snap[] = [];
  const events: (GameEvent & { at: number })[] = [];
  for (let i = 0; i < frames; i++) {
    h.world.step(hub.sample(0), 1 / 60);
    snaps.push(h.world.snapshot());
    for (const e of h.world.drainEvents()) events.push({ ...e, at: i });
  }
  const hits = events.filter((e): e is Hit => e.type === "hit");
  return { snaps, events, hits, moves: events.flatMap((e) => (e.type === "moveStart" ? [e.move] : [])) };
}

const hitIds = (hits: Hit[], move: string) => new Set(hits.filter((e) => e.move === move).map((e) => e.target));
const flat = (h: H, id: number) => {
  const e = h.world.enemyById(id)!;
  const p = h.world.player.pos;
  return Math.hypot(e.pos.x - p.x, e.pos.z - p.z);
};

describe("scythe in the World (round 9, headless)", () => {
  it("Dusk Reap's wide front arc hits a whole group spread over ~150 degrees in one swing", async () => {
    const h = await setup();
    const ids = ring(h, [-70, -30, 10, 50, 75], 2.6);
    const r = play(h, [{ at: 0, tap: ["attack"] }], 30);
    expect(r.moves).toEqual(["scythe.s1"]);
    const hit = hitIds(r.hits, "scythe.s1");
    for (const id of ids) expect(hit.has(id)).toBe(true);
    // one swing: every hit lands inside the single active window
    const at = r.hits.map((e) => e.at);
    expect(Math.max(...at) - Math.min(...at)).toBeLessThanOrEqual(5);
    h.dispose();
  });

  it("the front arc does not reach behind the hero", async () => {
    const h = await setup();
    const [front, back] = ring(h, [0, 180], 2.4);
    const r = play(h, [{ at: 0, tap: ["attack"] }], 30);
    const hit = hitIds(r.hits, "scythe.s1");
    expect(hit.has(front!)).toBe(true);
    expect(hit.has(back!)).toBe(false);
    h.dispose();
  });

  it("Eclipse Reap (s1, pause, attack) hits all the way round, twice, and knocks the ring outward", async () => {
    const h = await setup();
    const ids = ring(h, [0, 90, 180, -90], 2.4);
    // s1 at 0 (30 frames), then a tap after a pause of pauseMin..pauseMax frames past its end
    const r = play(h, [{ at: 0, tap: ["attack"] }, { at: 30 + SCYTHE.timing.pauseMin + 4, tap: ["attack"] }], 120);
    expect(r.moves).toEqual(["scythe.s1", "scythe.reap"]);
    const reapHits = r.hits.filter((e) => e.move === "scythe.reap");
    for (const id of ids) expect(reapHits.filter((e) => e.target === id).length).toBeGreaterThanOrEqual(1);
    expect(new Set(reapHits.map((e) => e.target)).size).toBe(4);
    expect(reapHits.every((e) => e.reaction === "knockback")).toBe(true);
    for (const id of ids) expect(flat(h, id)).toBeGreaterThan(2.9); // pushed out of the ring
    h.dispose();
  });

  it("Harvest Hook (lock + side + heavy) drags a spread group in front of the hero, then the cut hits the pile", async () => {
    const h = await setup();
    const ids = ring(h, [-75, -35, 0, 40, 80], 3.3);
    const start = ids.map((id) => flat(h, id));
    const r = play(h, [{ at: 0, tap: ["lock"] }, { at: 2, move: [1, 0], tap: ["heavy"] }, { at: 3, move: [0, 0] }], 70);
    expect(r.moves).toEqual(["scythe.hook"]);
    const hookHits = r.hits.filter((e) => e.move === "scythe.hook");
    const first = hookHits.filter((e) => e.reaction === "stagger");
    expect(new Set(first.map((e) => e.target))).toEqual(new Set(ids)); // the hook caught all five
    const hooks = r.events.filter((e) => e.type === "hook");
    expect(new Set(hooks.map((e) => (e as Extract<GameEvent, { type: "hook" }>).target))).toEqual(new Set(ids));
    // right after the drag (before the cut): everyone is close, in front of the hero, bunched up
    const hookAt = first[0]!.at;
    const dragged = r.snaps[hookAt + HOOK.frames + 1]!;
    const p = dragged.player.pos;
    const yaw = dragged.player.yaw;
    for (const [i, id] of ids.entries()) {
      const e = dragged.enemies.find((x) => x.id === id)!;
      const dx = e.pos[0]! - p[0]!, dz = e.pos[2]! - p[2]!;
      const d = Math.hypot(dx, dz);
      expect(d).toBeLessThan(start[i]! - 0.8); // pulled in
      expect(d).toBeLessThan(2.4);
      let rel = Math.atan2(dx, dz) - yaw;
      rel -= Math.round(rel / (Math.PI * 2)) * Math.PI * 2;
      expect(Math.abs(rel)).toBeLessThan(60 * DEG); // bunched in front
    }
    // the cut through the pile hits all five and knocks them back
    const cut = hookHits.filter((e) => e.reaction === "knockback");
    expect(new Set(cut.map((e) => e.target))).toEqual(new Set(ids));
    // ...and the knockback sticks: the cut's own splash (from a later victim) does not re-stagger the pile
    const cutAt = Math.max(...cut.map((e) => e.at));
    for (const id of ids) {
      const e = r.snaps[cutAt]!.enemies.find((x) => x.id === id)!;
      expect(e.reaction).toBe("knockback");
      expect(flat(h, id)).toBeGreaterThan(3);
    }
    h.dispose();
  });

  it("a shielded brute facing the hero blocks the hook: it is not dragged", async () => {
    const h = await setup();
    const id = h.world.spawn("brute", 1, { x: HERO.x, z: HERO.z + 3.3 })[0]!;
    h.world.drainEvents();
    const before = flat(h, id);
    const r = play(h, [{ at: 0, tap: ["lock"] }, { at: 2, move: [1, 0], tap: ["heavy"] }, { at: 3, move: [0, 0] }], 26);
    expect(r.moves).toEqual(["scythe.hook"]);
    expect(r.events.some((e) => e.type === "guard" && e.defender === id)).toBe(true);
    expect(r.events.some((e) => e.type === "hook" && e.target === id)).toBe(false);
    expect(Math.abs(flat(h, id) - before)).toBeLessThan(0.6);
    h.dispose();
  });

  it("Orbit Reaper (round 11: s1 s2 . attack), unlocked: the scythe circles the hero for ~2.5 s hitting the ring repeatedly, then comes back", async () => {
    const h = await setup();
    const ids = ring(h, [0, 90, 180, -90], 2.5);
    const r = play(h, THROW, 200 + THROW_AT);
    expect(r.moves).toEqual(["scythe.s1", "scythe.s2", "scythe.throw"]);
    const spawnEv = r.events.find((e) => e.type === "projectile" && e.kind === "scytheOrbit");
    expect(spawnEv).toBeDefined();
    const orbitHits = r.hits.filter((e) => e.move === "scythe.throw");
    for (const id of ids) expect(orbitHits.filter((e) => e.target === id).length).toBeGreaterThanOrEqual(2);
    // while it flies the scythe is away (no scythe move starts); it ends and is caught
    const midway = r.snaps[80 + THROW_AT]!;
    expect(midway.projectiles.some((p) => p.kind === "scytheOrbit")).toBe(true);
    expect(h.world.player.fighter.scytheOut).toBe(true);
    const end = r.events.find((e) => e.type === "projectileEnd" && e.kind === "scytheOrbit")!;
    expect(end.at - spawnEv!.at).toBeGreaterThan(140);
    h.dispose();
  });

  it("round 11 Orbit Reaper thrown locked on: it flies to the lock target 7.6 m away and circles it (not the hero), then comes home", async () => {
    const h = await setup();
    h.world.targets.forEach((t, i) => { t.pos.set(-14 + i * 2, 0, 12); t.prevPos.copyFrom(t.pos); }); // dummies out of the way
    const [target] = ring(h, [0], 7.6); // past the magnetism range: the string does not slide the hero in
    const [near] = ring(h, [0], 9.4); // just past the target: inside the ring round it, far from the hero
    const r = play(h, [{ at: 0, tap: ["lock"] }, ...THROW.map((k) => ({ ...k, at: k.at + 2 }))], 200 + THROW_AT);
    expect(r.snaps[1]!.lock).toBe(target);
    expect(r.moves.at(-1)).toBe("scythe.throw");
    const orbit = r.hits.filter((e) => e.move === "scythe.throw");
    expect(orbit.filter((e) => e.target === target).length).toBeGreaterThanOrEqual(2);
    expect(orbit.some((e) => e.target === near)).toBe(true);
    // mid-orbit the scythe is round the target, meters away from the hero
    const s = r.snaps[THROW_AT + 70]!;
    const sc = s.projectiles.find((p) => p.kind === "scytheOrbit")!;
    const t = s.enemies.find((e) => e.id === target)!;
    expect(Math.hypot(sc.pos[0] - t.pos[0], sc.pos[2] - t.pos[2])).toBeLessThan(3.2);
    expect(Math.hypot(sc.pos[0] - s.player.pos[0], sc.pos[2] - s.player.pos[2])).toBeGreaterThan(3.5);
    const end = r.events.find((e): e is Extract<GameEvent, { type: "projectileEnd" }> & { at: number } => e.type === "projectileEnd" && e.kind === "scytheOrbit")!;
    expect(end).toBeDefined();
    expect(Math.hypot(end.pos.x - r.snaps[end.at]!.player.pos[0], end.pos.z - r.snaps[end.at]!.player.pos[2])).toBeLessThan(2); // caught at the hero
    expect(h.world.player.fighter.scytheOut).toBe(true);
    h.dispose();
  });

  it("Twilight Reaping (H H H): the 360 ender knocks the dummy back and its splash staggers an imp it never touched", async () => {
    const h = await setup({ x: 0, z: 0.3 });
    const id = h.world.spawn("imp", 1, { x: 0, z: 6.2 })[0]!;
    const impHpMax = h.world.enemyById(id)!.hpMax;
    h.world.drainEvents();
    const r = play(h, [{ at: 0, tap: ["heavy"] }, { at: 30, tap: ["heavy"] }, { at: 62, tap: ["heavy"] }], 140);
    expect(r.moves).toEqual(["scythe.h1", "scythe.h2", "scythe.h3"]);
    const ender = r.hits.filter((e) => e.move === "scythe.h3");
    expect(ender.length).toBeGreaterThanOrEqual(2); // both spins land on the dummy
    expect(ender.every((e) => e.target === 1 && e.reaction === "knockback" && e.heavy)).toBe(true);
    const second = ender.at(-1)!;
    const imp = r.snaps[second.at]!.enemies.find((e) => e.id === id)!;
    expect(imp.reaction).toBe("stagger");
    expect(impHpMax - h.world.enemyById(id)!.hp).toBe(4); // round 11: the ender's splash damage, never a direct hit
    h.dispose();
  });

  it("is deterministic: the same hook script twice gives the same positions", async () => {
    const runOnce = async () => {
      const h = await setup();
      ring(h, [-60, 0, 60], 3.2);
      play(h, [{ at: 0, tap: ["lock"] }, { at: 2, move: [1, 0], tap: ["heavy"] }, { at: 3, move: [0, 0] }], 60);
      const s = h.world.snapshot().enemies.map((e) => e.pos.map((v) => Math.round(v * 1e6)));
      h.dispose();
      return s;
    };
    expect(await runOnce()).toEqual(await runOnce());
  });
});
