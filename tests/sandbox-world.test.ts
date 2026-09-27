import { Vector3 } from "@babylonjs/core";
import { describe, expect, it } from "vitest";
import type { GameEvent } from "../src/combat/events";
import { GUARD } from "../src/combat/guard";
import { PLAYER_ID } from "../src/combat/types";
import { InputHub } from "../src/input/inputHub";
import { parseScript, ScriptInput } from "../src/input/scriptInput";
import type { DebugShapes } from "../src/sim/debugShapes";
import { MAX_HITSTOP, type World } from "../src/sim/world";
import { headlessWorld } from "./helpers/headlessWorld";

type H = Awaited<ReturnType<typeof headlessWorld>>;
type Snap = ReturnType<World["snapshot"]>;
type Ev = GameEvent & { at: number };

async function arena(at: [number, number] = [0, 0.3], yaw = 0) {
  const h = await headlessWorld(1);
  h.world.player.place(new Vector3(at[0], 0, at[1]), yaw);
  h.idle(2);
  h.world.drainEvents();
  return h;
}

/** Runs a script; `each` sees the world after every step (debug shapes are only valid until the next one). */
function play(h: H, frames: number, script: unknown[] = [], each?: (i: number, w: World) => void) {
  const hub = new InputHub([]);
  hub.setScript(new ScriptInput(parseScript(script)));
  const snaps: Snap[] = [];
  const events: Ev[] = [];
  for (let i = 0; i < frames; i++) {
    h.world.step(hub.sample(0), 1 / 60);
    snaps.push(h.world.snapshot());
    for (const e of h.world.drainEvents()) events.push({ ...e, at: i });
    each?.(i, h.world);
  }
  return { snaps, events, last: snaps.at(-1)! };
}

const copy = (d: DebugShapes | null) => (d ? structuredClone(d) : null);

describe("sandbox tools (headless World)", () => {
  it("debugShapes: null while off; while on, the hero's active arc (connected on the impact step), hurt capsules and the move's phase", async () => {
    const h = await arena();
    expect(h.world.debugShapes()).toBe(null);
    h.world.setDebugShapes(true);
    const frames: (DebugShapes | null)[] = [];
    const r = play(h, 14, [{ at: 0, tap: ["attack"] }], (_, w) => frames.push(copy(w.debugShapes())));
    const hitAt = r.events.find((e) => e.type === "hit")!.at;
    const impact = frames[hitAt]!;
    expect(impact.hits).toHaveLength(1);
    // round 11: s1 sweeps right to left, so on its first active frame the live band is the right end of its -80..70 arc
    expect(impact.hits[0]).toMatchObject({ kind: "arc", attacker: PLAYER_ID, move: "blade.s1", frame: 6, connected: true, rMax: 2.3, a0: 15, a1: 70 });
    expect(impact.hits[0]!.center.z).toBeCloseTo(r.snaps[hitAt]!.player.pos[2], 2);
    expect(frames[hitAt + 1]!.hits[0]!.connected).toBe(false); // still active, already hit
    expect(frames[hitAt + 5]!.hits).toEqual([]); // window over
    expect(impact.hurt.map((c) => [c.id, c.kind, c.team])).toEqual([[0, "hero", "player"], [1, "dummy", "enemy"], [2, "dummy", "enemy"], [3, "dummy", "enemy"]]);
    expect(impact.hurt[0]).toMatchObject({ radius: 0.4, height: 1.8, invuln: false });
    expect(frames[0]!.hero).toMatchObject({ move: "blade.s1", phase: "startup", total: 26, startup: 6, cancelFrom: 13, cancellable: false });
    expect(impact.hero?.phase).toBe("active");
    expect(frames[13]!.hero).toMatchObject({ phase: "recovery", cancellable: true });
    h.world.setDebugShapes(false);
    h.idle(1);
    expect(h.world.debugShapes()).toBe(null);
    h.dispose();
  });

  it("debugShapes: projectiles with radii, enemy hit spheres/arcs with their attacker, guard cone with the perfect window counting down", async () => {
    const s = await arena([0, -8], Math.PI); // facing the empty south side: the bullet flies for a while
    s.world.setDebugShapes(true);
    const flying: DebugShapes[] = [];
    play(s, 6, [{ at: 0, tap: ["shoot"] }], (_, w) => flying.push(copy(w.debugShapes())!));
    expect(flying[0]!.shots[0]).toMatchObject({ kind: "bullet", owner: PLAYER_ID, team: "player", r: 0.3 });
    s.dispose();
    const h = await arena([0, -8]);
    for (const t of h.world.targets) t.kill(1e9);
    const [imp] = h.world.spawn("imp", 1, { x: 0, z: -6.5 });
    h.world.setDebugShapes(true);
    const seen: DebugShapes[] = [];
    play(h, 90, [{ at: 20, press: ["guard"] }], (_, w) => seen.push(copy(w.debugShapes())!));
    const cones = seen.map((d) => d.guards.find((g) => g.owner === PLAYER_ID) ?? null);
    const firstUp = cones.findIndex((g) => g !== null);
    expect(cones[firstUp]).toMatchObject({ halfAngle: GUARD.frontHalf, held: 0, perfect: true, perfectLeft: GUARD.perfectWindow });
    expect(cones[firstUp + GUARD.perfectWindow - 1]).toMatchObject({ perfect: true, perfectLeft: 1 });
    expect(cones[firstUp + GUARD.perfectWindow]).toMatchObject({ perfect: false, perfectLeft: 0 });
    const clawFrame = seen.find((d) => d.hits.some((x) => x.attacker === imp));
    expect(clawFrame?.hits.find((x) => x.attacker === imp)).toMatchObject({ kind: "arc", move: "imp.claw" });
    h.dispose();
  });

  it("debugShapes reuse their arrays and objects (allocation-light)", async () => {
    const h = await arena();
    h.world.setDebugShapes(true);
    const a = h.world.debugShapes()!;
    const hurt0 = a.hurt[0];
    h.idle(3);
    const b = h.world.debugShapes()!;
    expect(b).toBe(a);
    expect(b.hurt[0]).toBe(hurt0);
    h.dispose();
  });

  it("the debug flag does not change the simulation", async () => {
    const script = [{ at: 0, tap: ["attack"] }, { at: 8, tap: ["attack"] }, { at: 30, tap: ["lock"] }, { at: 40, move: [0, -1], tap: ["attack"] }, { at: 42, move: [0, 0] }, { at: 70, tap: ["shoot"] }];
    const run = async (debug: boolean) => {
      const h = await arena();
      h.world.spawn("imp", 3, { x: 3, z: 3 });
      h.world.setDebugShapes(debug);
      const r = play(h, 150, script);
      h.dispose();
      return r.snaps;
    };
    expect(await run(true)).toEqual(await run(false));
  });

  it("setHitstop applies from the next hit and rejects bad values", async () => {
    const h = await arena();
    h.world.setHitstop(4);
    const r = play(h, 20, [{ at: 0, tap: ["attack"] }]);
    const hitAt = r.events.find((e) => e.type === "hit")!.at;
    expect(r.snaps.slice(hitAt, hitAt + 6).map((s) => s.player.frame)).toEqual([6, 6, 6, 6, 6, 7]);
    for (const bad of [-1, MAX_HITSTOP + 1, 1.5, Number.NaN]) expect(() => h.world.setHitstop(bad)).toThrow();
    expect(h.world.hitstopFrames).toBe(4);
    h.dispose();
  });

  it("enemyCounts counts live enemies per kind", async () => {
    const h = await arena([0, -8]);
    expect(h.world.enemyCounts()).toEqual({ imp: 0, wisp: 0, brute: 0, gunner: 0 });
    const imps = h.world.spawn("imp", 3, { x: 0, z: 4 });
    h.world.spawn("gunner", 2, { x: 5, z: 4 });
    expect(h.world.enemyCounts()).toEqual({ imp: 3, wisp: 0, brute: 0, gunner: 2 });
    const e = h.world.enemyById(imps[0]!)!;
    e.mind.cancel(h.world.tokens, 0);
    e.kill();
    expect(h.world.enemyCounts()).toEqual({ imp: 2, wisp: 0, brute: 0, gunner: 2 });
    h.dispose();
  });

  it("resetSandbox: enemies and projectiles gone, dummies back, hero reset (HP, MP, items, no move / guard / hurt), surge + style + readout zeroed", async () => {
    const h = await arena();
    const w = h.world;
    w.spawn("gunner", 2, { x: 4, z: 6 });
    w.spawn("imp", 3, { x: -3, z: 2 });
    w.giveMeter(10);
    play(h, 60, [
      { at: 0, tap: ["surge"] }, { at: 2, tap: ["attack"] }, { at: 10, tap: ["attack"] }, { at: 20, tap: ["attack"] },
      { at: 34, press: ["itemDeck"] }, { at: 36, tap: ["slot1"] }, { at: 38, release: ["itemDeck"] }, { at: 50, tap: ["shoot"] },
    ]);
    w.player.hp = 20;
    w.player.mp.value = 3;
    w.targets[0]!.hp = 1;
    const before = w.snapshot();
    expect(before.surgeActive).toBe(true);
    expect(before.readout.hits).toBeGreaterThan(0);
    expect(before.player.items.potion).toBe(4);
    w.drainEvents();
    w.resetSandbox();
    const s = w.snapshot();
    expect(w.enemies).toEqual([]);
    expect(w.enemyCounts()).toEqual({ imp: 0, wisp: 0, brute: 0, gunner: 0 });
    expect(s.projectiles).toEqual([]);
    expect(w.projectiles).toEqual([]);
    expect(s.targets.map((t) => [t.id, t.hp, t.alive])).toEqual([[1, 300, true], [2, 300, true], [3, 300, true]]);
    expect(s.player).toMatchObject({ hp: 100, mp: 100, move: null, state: "free", bladeOut: true, items: { potion: 5, ether: 3, elixir: 1, megaPotion: 2 }, surge: false, guard: { up: false }, hurt: { reaction: null } });
    expect(s).toMatchObject({ surge: 0, surgeActive: false, style: { rank: 0, points: 0 }, held: null, counter: null, reaction: { command: null } });
    expect(s.readout).toMatchObject({ hits: 0, comboDamage: 0 });
    expect(w.drainEvents().some((e) => e.type === "surge" && !e.on)).toBe(true);
    const after = play(h, 30); // the world keeps running normally
    expect(after.last.player.hp).toBe(100);
    h.dispose();
  });
});
