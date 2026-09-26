import { describe, expect, it } from "vitest";
import { CHARGE_WALK, Fighter, trackUntil, type FighterInput } from "../../src/combat/fighter";
import { COMBO_TIMING as T } from "../../src/combat/moves/blade";
import { BLADE } from "../../src/combat/movesets";
import { freshFighterView } from "../../src/combat/types";

const base = (): FighterInput => ({ attackPressed: false, attackHeld: false, grounded: true, landed: false, dir: null, far: false });
const fighter = () => new Fighter(BLADE, freshFighterView());
const tap = (f: Fighter, o: Partial<FighterInput> = {}) => f.step({ ...base(), attackPressed: true, attackHeld: true, ...o });
const idle = (f: Fighter, n: number, o: Partial<FighterInput> = {}) => { for (let i = 0; i < n; i++) f.step({ ...base(), ...o }); };
const hold = (f: Fighter, n: number, o: Partial<FighterInput> = {}) => idle(f, n, { attackHeld: true, ...o });
const events = (f: Fighter) => f.events.map((e) => e.type);

describe("Fighter: moves and the input buffer", () => {
  it("a tap starts s1 at frame 0 on the same step, then plays every frame and returns to neutral", () => {
    const f = fighter();
    tap(f);
    expect(f.move?.id).toBe("blade.s1");
    expect(f.frame).toBe(0);
    expect(events(f)).toEqual(["moveStart"]);
    idle(f, 6);
    expect(f.frame).toBe(6);
    expect(events(f)).toEqual(["swing"]); // first active frame of the hit
    idle(f, 19);
    expect(f.move?.id).toBe("blade.s1");
    idle(f, 1);
    expect(f.move).toBe(null);
    expect(f.view.state).toBe("free");
  });

  it("a press inside the buffer window chains exactly at the cancel frame", () => {
    const f = fighter();
    tap(f); // s1, cancelFrom 13
    idle(f, 3);
    tap(f); // frame 4: buffered
    expect(f.move?.id).toBe("blade.s1");
    idle(f, 8); // frame 12
    expect(f.move?.id).toBe("blade.s1");
    idle(f, 1); // frame 13
    expect(f.move?.id).toBe("blade.s2");
    expect(f.frame).toBe(0);
  });

  it("a press older than `buffer` frames when the cancel frame arrives is dropped", () => {
    const s3 = BLADE.move("blade.s3");
    const run = (pressAt: number) => {
      const f = fighter();
      tap(f); idle(f, 12); tap(f); idle(f, 12); tap(f); // s1 -> s2 -> s3, each press lands on the cancel frame
      expect(f.move?.id).toBe("blade.s3");
      idle(f, pressAt - 1);
      tap(f); // s3 frame pressAt
      idle(f, s3.cancelFrom - pressAt);
      return f.move?.id;
    };
    expect(run(s3.cancelFrom - T.buffer)).toBe("blade.s4");
    expect(run(s3.cancelFrom - T.buffer - 1)).toBe("blade.s3");
  });

  it("mashing through the finisher restarts the string only once it has ended", () => {
    const f = fighter();
    tap(f); idle(f, 12); tap(f); idle(f, 12); tap(f); idle(f, 14); tap(f); // s4 starts
    expect(f.move?.id).toBe("blade.s4");
    const s4 = BLADE.move("blade.s4");
    idle(f, s4.frames - 5);
    tap(f); // past cancel, no chain edge: waits in the buffer
    expect(f.move?.id).toBe("blade.s4");
    idle(f, 4);
    expect(f.move?.id).toBe("blade.s1");
  });

  it("pause timing picks the branch after s1 ends", () => {
    const withGap = (since: number) => {
      const f = fighter();
      tap(f);
      idle(f, 26); // s1 ends on this step
      expect(f.move).toBe(null);
      idle(f, since - 1);
      tap(f);
      return f.move?.id;
    };
    expect(withGap(T.chainGrace)).toBe("blade.s2");
    expect(withGap(T.chainGrace + 1)).toBe("blade.s1");
    expect(withGap(T.pauseMin)).toBe("blade.sweep");
    expect(withGap(T.pauseMax)).toBe("blade.sweep");
    expect(withGap(T.pauseMax + 1)).toBe("blade.s1");
  });

  it("directional and far commands are read at the press", () => {
    const f = fighter();
    tap(f, { dir: "away" });
    expect(f.move?.id).toBe("blade.launcher");
    const g = fighter();
    tap(g, { far: true });
    expect(g.move?.id).toBe("blade.lunge");
  });
});

describe("Fighter: charge stance", () => {
  const chargeTo = (frames: number) => {
    const f = fighter();
    tap(f);
    hold(f, 26); // s1 ends while held -> stance
    expect(f.charging).toBe(true);
    expect(f.view.state).toBe("charge");
    const seen: number[] = [];
    for (let i = 0; i < frames; i++) {
      hold(f, 1);
      for (const e of f.events) if (e.type === "charge") seen.push(e.level);
    }
    idle(f, 1); // release
    return { f, seen };
  };

  it("level 1 at charge1 frames, level 2 at charge2, release fires the edge", () => {
    const one = chargeTo(T.charge1);
    expect(one.seen).toEqual([1]);
    expect(one.f.move?.id).toBe("blade.charge");
    const two = chargeTo(T.charge2);
    expect(two.seen).toEqual([1, 2]);
    expect(two.f.move?.id).toBe("blade.wave");
  });

  it("releasing before level 1 just ends the stance", () => {
    const { f, seen } = chargeTo(T.charge1 - 1);
    expect(seen).toEqual([]);
    expect(f.move).toBe(null);
    expect(f.charging).toBe(false);
  });

  it("a released-and-repressed button does not charge; the stance lets the hero walk slowly", () => {
    const f = fighter();
    tap(f);
    idle(f, 2); // released
    hold(f, 24);
    expect(f.charging).toBe(false);
    const g = fighter();
    tap(g);
    hold(g, 26);
    expect(g.motion(false)).toMatchObject({ rooted: false, moveScale: CHARGE_WALK });
  });

  it("no stance in the air", () => {
    const f = fighter();
    tap(f, { grounded: false });
    expect(f.move?.id).toBe("blade.a1");
    hold(f, 24, { grounded: false });
    expect(f.charging).toBe(false);
  });
});

describe("Fighter: launcher, air and plunge", () => {
  it("launcher follow fires at follow.at only while attack is still held", () => {
    const held = fighter();
    tap(held, { dir: "away" });
    const follow: number[] = [];
    for (let i = 1; i <= 20; i++) {
      hold(held, 1);
      for (const e of held.events) if (e.type === "follow") follow.push(held.frame);
    }
    expect(follow).toEqual([BLADE.move("blade.launcher").follow!.at]);
    const tapped = fighter();
    tap(tapped, { dir: "away" });
    let any = false;
    for (let i = 0; i < 20; i++) { idle(tapped, 1); any ||= tapped.events.some((e) => e.type === "follow"); }
    expect(any).toBe(false);
  });

  it("float moves spend the budget while airborne; spent, they lose their hang; landing refills it", () => {
    const f = fighter();
    tap(f, { grounded: false });
    expect(f.motion(true).up).toBe(0.3);
    expect(f.floatLeft).toBe(T.floatBudget - 1);
    f.floatLeft = 0;
    expect(f.motion(true).up).toBe(null);
    expect(f.motion(true).gravity).toBe(1);
    f.step({ ...base(), landed: true });
    expect(f.floatLeft).toBe(T.floatBudget);
    expect(f.move).toBe(null); // air moves end on landing
  });

  it("plunge: landing opens the land hit window, then landRecovery, then neutral", () => {
    const f = fighter();
    tap(f, { grounded: false, dir: "away" });
    const p = BLADE.move("blade.plunge");
    expect(f.move).toBe(p);
    idle(f, 10, { grounded: false });
    expect(f.activeHits().map((h) => h.def)).toEqual([p.hits[0]]);
    f.step({ ...base(), landed: true });
    expect(f.landFrame).toBe(0);
    expect(events(f)).toEqual(["landHit", "swing"]);
    expect(f.activeHits()).toEqual([{ def: p.landHit, slot: p.hits.length }]);
    expect(f.motion(false).forward).toBe(0);
    idle(f, p.landHit!.to);
    expect(f.activeHits()).toEqual([]);
    expect(f.canInterrupt()).toBe(false);
    idle(f, p.landRecovery! - p.landHit!.to - 1);
    expect(f.move).toBe(p);
    idle(f, 1);
    expect(f.move).toBe(null);
  });
});

describe("Fighter: motion, interrupts, blade", () => {
  it("root motion follows the segments; stopOnHit halts it once the move connects", () => {
    const f = fighter();
    tap(f, { dir: "toward" });
    idle(f, 5);
    expect(f.motion(false).forward).toBe(26);
    f.connected = true;
    expect(f.motion(false).forward).toBe(0);
  });

  it("snaps on frame 0 and tracks until trackUntil (default: first hit)", () => {
    expect(trackUntil(BLADE.move("blade.s1"))).toBe(6);
    expect(trackUntil(BLADE.move("blade.thrust"))).toBe(16);
    expect(trackUntil(BLADE.move("blade.throw"))).toBe(9);
    const f = fighter();
    tap(f);
    expect(f.motion(false)).toMatchObject({ snap: true, track: true, rooted: true });
    idle(f, 6);
    expect(f.motion(false)).toMatchObject({ snap: false, track: false });
  });

  it("jump may interrupt only from interruptFrom (default cancelFrom)", () => {
    const f = fighter();
    tap(f);
    idle(f, 12);
    expect(f.canInterrupt()).toBe(false);
    idle(f, 1);
    expect(f.canInterrupt()).toBe(true);
    f.interrupt();
    expect(f.move).toBe(null);
  });

  it("the thrown blade is away until caught: attack presses do nothing meanwhile", () => {
    const f = fighter();
    tap(f, { dir: "side" });
    idle(f, 8);
    expect(f.bladeOut).toBe(true);
    idle(f, 1);
    expect(events(f)).toContain("spawn");
    expect(f.bladeOut).toBe(false);
    expect(f.view.bladeOut).toBe(false);
    idle(f, 40);
    tap(f);
    expect(f.move).toBe(null);
    f.catchBlade();
    tap(f);
    expect(f.move?.id).toBe("blade.s1");
  });

  it("hitstop: frozen steps buffer presses without aging them", () => {
    const f = fighter();
    tap(f);
    idle(f, 5);
    for (let i = 0; i < 20; i++) f.frozenStep({ attackPressed: i === 0, attackHeld: i === 0, dir: null, far: false });
    expect(f.frame).toBe(5);
    idle(f, 8); // frame 13: the press made during hitstop still chains
    expect(f.move?.id).toBe("blade.s2");
  });

  it("writes the FighterView every step", () => {
    const f = fighter();
    tap(f);
    idle(f, 3);
    expect(f.view).toMatchObject({ state: "move", frame: 3, charge: 0, chargeLevel: 0, bladeOut: true, land: -1, floatLeft: T.floatBudget });
    expect(f.view.move?.id).toBe("blade.s1");
  });
});

describe("Fighter: pause-branch ready stance (playtest 1)", () => {
  it("after s1 ends, the view names the branch move until pauseMax; armed from pauseMin; cleared by a new move", () => {
    const f = fighter();
    tap(f);
    idle(f, 26); // s1 is 26 frames: now neutral
    expect(f.move).toBe(null);
    expect(f.view.ready).toMatchObject({ from: { id: "blade.s1" }, to: { id: "blade.sweep" }, since: 0, armed: false });
    idle(f, T.pauseMin);
    expect(f.view.ready?.armed).toBe(true);
    idle(f, T.pauseMax - T.pauseMin + 1);
    expect(f.view.ready).toBe(null);
    const g = fighter();
    tap(g);
    idle(g, 26 + T.pauseMin);
    tap(g);
    expect(g.move?.id).toBe("blade.sweep");
    expect(g.view.ready).toBe(null);
  });

  it("no ready stance after a move without a pause branch (the finisher)", () => {
    const f = fighter();
    tap(f);
    for (let k = 0; k < 3; k++) { idle(f, 14); tap(f); }
    expect(f.move?.id).toBe("blade.s4");
    idle(f, 60);
    expect(f.view.ready).toBe(null);
  });
});
