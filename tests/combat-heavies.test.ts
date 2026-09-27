import { Vector3 } from "@babylonjs/core";
import { describe, expect, it } from "vitest";
import type { GameEvent } from "../src/combat/events";
import { BURST } from "../src/combat/burst";
import { InputHub } from "../src/input/inputHub";
import { parseScript, ScriptInput } from "../src/input/scriptInput";
import { headlessWorld } from "./helpers/headlessWorld";

type H = Awaited<ReturnType<typeof headlessWorld>>;
type Snap = ReturnType<H["world"]["snapshot"]>;

async function setup(opts: { at?: [number, number]; seed?: number } = {}) {
  const h = await headlessWorld(opts.seed ?? 1);
  const [x, z] = opts.at ?? [0, 0.3];
  h.world.player.place(new Vector3(x, 0, z), 0);
  h.idle(2);
  h.world.drainEvents();
  return h;
}

/** Runs a script frame by frame; returns every snapshot and every event (with its frame). */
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
  return { snaps, events, last: snaps.at(-1)!, hits: events.filter((e): e is Extract<GameEvent, { type: "hit" }> & { at: number } => e.type === "hit") };
}

const moves = (r: ReturnType<typeof play>) => r.events.flatMap((e) => (e.type === "moveStart" ? [e.move] : []));
const taps = (...frames: number[]) => frames.map((at) => ({ at, tap: ["heavy"] }));
const dummy = (s: Snap, id = 1) => s.targets.find((t) => t.id === id)!;

describe("heavy strings, crowd splash and burst escape (round 9, headless World)", () => {
  it("the H H H heavy string ends in a 360 sweep that hits several dummies around the hero", async () => {
    const h = await setup();
    // dummy 1 is at (0,0,2) ahead of the default player spawn; put a second dummy close on the other side too
    h.world.targets[1]!.pos.set(-1.5, 0, 0.3);
    h.world.targets[1]!.prevPos.set(-1.5, 0, 0.3);
    const r = play(h, taps(0, 40, 82), 160);
    expect(moves(r)).toEqual(["blade.h1", "blade.h2", "blade.h3"]);
    const ender = r.hits.filter((e) => e.move === "blade.h3");
    const hitTargets = new Set(ender.map((e) => e.target));
    expect(hitTargets.has(1)).toBe(true); // the dummy ahead
    expect(hitTargets.has(2)).toBe(true); // the one placed beside the hero
    expect(ender.every((e) => e.reaction === "knockback" && e.heavy)).toBe(true);
    h.dispose();
  });

  it("splash: a landed hit with splash staggers a second imp near the victim without hitting it directly, and (round 11) deals it the small splash damage", async () => {
    const h = await setup();
    h.world.setAi(false); // keep the imp put at its spawn point (no wandering toward the hero) so the distances below hold
    const id = h.world.spawn("imp", 1, { x: 0, z: 5 })[0]!; // well past the dummy at (0,0,2): outside blade.s4's own reach
    const impHpMax = h.world.enemyById(id)!.hpMax;
    h.world.drainEvents();
    const strikes = play(h, [{ at: 0, tap: ["attack"] }, { at: 8, tap: ["attack"] }, { at: 22, tap: ["attack"] }, { at: 36, tap: ["attack"] }], 110);
    const finisherHits = strikes.hits.filter((e) => e.move === "blade.s4");
    expect(finisherHits).toHaveLength(1);
    expect(finisherHits[0]!.target).toBe(1); // only the dummy was hit directly
    const hitFrame = finisherHits[0]!.at;
    const impRightAfter = strikes.snaps[hitFrame]!.enemies.find((e) => e.id === id)!;
    expect(impRightAfter.reaction).toBe("stagger"); // splash staggered it the same step
    const imp = strikes.last.enemies.find((e) => e.id === id)!;
    expect(impHpMax - imp.hp).toBe(3); // round 11: the finisher's splash damage (no hit event, no style)
    h.dispose();
  });

  it("burst escape (guard + heavy): pushes a ring of imps away, costs one Trigger Surge bar, refused without meter", async () => {
    // refused: no meter at all
    const denied = await setup();
    const dr = play(denied, [{ at: 0, press: ["guard"] }, { at: 3, tap: ["heavy"] }], 20);
    expect(moves(dr)).not.toContain("burst.escape");
    expect(dr.events.some((e) => e.type === "castFail" && e.reason === "meter" && e.slot === "burst")).toBe(true);
    expect(dr.last.player.guard.up).toBe(true); // guard held through, unspent
    denied.dispose();

    // granted: exactly one bar (BURST.cost)
    const h = await setup();
    h.world.setAi(false); // the imps stay put so the pre/post distances below are only from the shockwave
    const ids = h.world.spawn("imp", 4, { x: h.world.player.pos.x, z: h.world.player.pos.z });
    const startDist = ids.map((id) => {
      const e = h.world.enemyById(id)!;
      return Math.hypot(e.pos.x - h.world.player.pos.x, e.pos.z - h.world.player.pos.z);
    });
    h.world.giveMeter(1);
    expect(h.world.surge.value).toBeCloseTo(BURST.cost, 5);
    h.world.drainEvents();
    const r = play(h, [{ at: 0, press: ["guard"] }, { at: 3, tap: ["heavy"] }], 30);
    expect(moves(r)).toContain("burst.escape");
    const burstEvent = r.events.find((e) => e.type === "burst" && e.actor === 0);
    expect(burstEvent).toBeDefined();
    // the bar is spent the instant the move starts, before its shockwave lands and starts refilling the meter
    expect(r.snaps[burstEvent!.at]!.surge).toBeCloseTo(0, 5);
    ids.forEach((id, i) => {
      const e = h.world.enemyById(id)!;
      const d = Math.hypot(e.pos.x - h.world.player.pos.x, e.pos.z - h.world.player.pos.z);
      expect(d).toBeGreaterThan(startDist[i]!); // knocked outward
      expect(e.hp).toBeLessThan(e.hpMax); // small damage
    });
    h.dispose();
  });

  it("the heavy launcher (lock + away + heavy) launches the dummy, and holding heavy makes the hero follow", async () => {
    const h = await headlessWorld(1);
    h.world.player.place(new Vector3(0, 0, 0.3), 0);
    h.idle(2);
    h.world.drainEvents();
    // lock onto dummy 1 (default position (0,0,2))
    const lockScript = [{ at: 0, tap: ["lock"] }];
    play(h, lockScript, 2);
    const r = play(h, [
      { at: 0, move: [0, -1], press: ["heavy"] },
      { at: 1, move: [0, 0] },
      { at: 30, release: ["heavy"] },
    ], 90);
    expect(moves(r)).toEqual(["blade.heavyLauncher"]);
    expect(r.hits[0]).toMatchObject({ move: "blade.heavyLauncher", reaction: "launch" });
    const dApex = Math.max(...r.snaps.map((s) => dummy(s).pos[1]));
    const hApex = Math.max(...r.snaps.map((s) => s.player.pos[1]));
    expect(dApex).toBeGreaterThan(2.5);
    expect(hApex).toBeGreaterThan(2.5); // the hero followed the victim up
    expect(r.events.some((e) => e.type === "jump" && e.actor === 0)).toBe(true);
    h.dispose();
  });
});

describe("round 11: magnetism for the lock-on heavies, splash damage can finish an enemy", () => {
  it("lock + away + heavy at a dummy 5.5 m away: the hero slides into reach (magnetism) and the heavy launcher connects", async () => {
    const h = await setup({ at: [0, -3.5] }); // dummy 1 stands at (0, 0, 2)
    const r = play(h, [{ at: 0, tap: ["lock"] }, { at: 2, move: [0, -1], tap: ["heavy"] }, { at: 3, move: [0, 0] }], 50);
    expect(moves(r)).toEqual(["blade.heavyLauncher"]);
    expect(r.snaps.some((s) => s.player.magnet)).toBe(true);
    expect(r.hits.some((e) => e.move === "blade.heavyLauncher" && e.target === 1)).toBe(true);
    h.dispose();
  });

  it("an enemy with less HP than the splash damage dies from the splash alone (death event, no direct hit)", async () => {
    const h = await setup();
    h.world.setAi(false);
    const id = h.world.spawn("imp", 1, { x: 0, z: 5 })[0]!;
    h.world.enemyById(id)!.hp = 2;
    h.world.drainEvents();
    const r = play(h, [{ at: 0, tap: ["attack"] }, { at: 8, tap: ["attack"] }, { at: 22, tap: ["attack"] }, { at: 36, tap: ["attack"] }], 110);
    expect(r.hits.some((e) => e.target === id)).toBe(false);
    expect(r.events.some((e) => e.type === "death" && e.actor === id)).toBe(true);
    h.dispose();
  });
});
