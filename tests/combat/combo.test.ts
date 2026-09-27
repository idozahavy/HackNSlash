import { describe, expect, it } from "vitest";
import { directionCommand, Moveset, type ComboContext } from "../../src/combat/combo";
import { COMBO_TIMING as T } from "../../src/combat/moves/blade";
import { BLADE, GAUNTLETS, SCYTHE, WHIP } from "../../src/combat/movesets";

const ctx = (o: Partial<ComboContext> = {}): ComboContext => ({ air: false, current: null, cancellable: true, last: null, dir: null, far: false, ...o });
const next = (o: Partial<ComboContext> = {}) => BLADE.resolve(ctx(o))?.move.id ?? null;
const m = (id: string) => BLADE.move(id);
const after = (id: string, since: number) => next({ last: { id, since } });

describe("directionCommand (lock-on stick vs target direction)", () => {
  const target = { x: 0, z: 1 };
  const deg = (a: number, len = 1) => ({ x: Math.sin((a * Math.PI) / 180) * len, z: Math.cos((a * Math.PI) / 180) * len });

  it("a stick at or under 0.3 is neutral", () => {
    expect(directionCommand(deg(0, 0.3), target)).toBe(null);
    expect(directionCommand(deg(0, 0.31), target)).toBe("toward");
  });

  it("dot > 0.5 is toward, < -0.5 away, otherwise side", () => {
    expect(directionCommand(deg(59), target)).toBe("toward");
    expect(directionCommand(deg(61), target)).toBe("side");
    expect(directionCommand(deg(-90), target)).toBe("side");
    expect(directionCommand(deg(119), target)).toBe("side");
    expect(directionCommand(deg(121), target)).toBe("away");
    expect(directionCommand(deg(180), target)).toBe("away");
  });

  it("works for any target direction", () => {
    expect(directionCommand({ x: -1, z: 0 }, { x: -3, z: 0.2 })).toBe("toward");
    expect(directionCommand({ x: 1, z: 0 }, { x: -3, z: 0.2 })).toBe("away");
  });
});

describe("combo graph: blade", () => {
  it("attack from neutral starts the ground string, or the air string in the air", () => {
    expect(next()).toBe("blade.s1");
    expect(next({ air: true })).toBe("blade.a1");
  });

  it("attack chains the strings from a move past its cancel frame", () => {
    expect(next({ current: m("blade.s1") })).toBe("blade.s2");
    expect(next({ current: m("blade.s2") })).toBe("blade.s3");
    expect(next({ current: m("blade.s3") })).toBe("blade.s4");
    expect(next({ current: m("blade.lunge") })).toBe("blade.s2");
    expect(next({ current: m("blade.thrust") })).toBe("blade.s2");
    expect(next({ current: m("blade.a1"), air: true })).toBe("blade.a2");
    expect(next({ current: m("blade.a2"), air: true })).toBe("blade.a3");
  });

  it("nothing before the cancel frame", () => {
    expect(next({ current: m("blade.s1"), cancellable: false })).toBe(null);
    expect(next({ current: m("blade.s1"), cancellable: false, dir: "toward" })).toBe(null);
  });

  it("a finisher's recovery is not cut short by restarting the string (from: null is neutral only)", () => {
    expect(next({ current: m("blade.s4") })).toBe(null);
    expect(next({ current: m("blade.a3"), air: true })).toBe(null);
  });

  it("chain grace: a tap within chainGrace frames after the move ended continues the string", () => {
    expect(after("blade.s1", 0)).toBe("blade.s2");
    expect(after("blade.s1", T.chainGrace)).toBe("blade.s2");
    expect(after("blade.s1", T.chainGrace + 1)).toBe("blade.s1");
    expect(after("blade.s3", 2)).toBe("blade.s4");
  });

  it("pause branches: s1 . attack = sweep, s1 s2 . attack = flurry, only inside pauseMin..pauseMax", () => {
    expect(after("blade.s1", T.pauseMin - 1)).toBe("blade.s1");
    expect(after("blade.s1", T.pauseMin)).toBe("blade.sweep");
    expect(after("blade.s1", T.pauseMax)).toBe("blade.sweep");
    expect(after("blade.s1", T.pauseMax + 1)).toBe("blade.s1");
    expect(after("blade.s2", T.pauseMin)).toBe("blade.flurry");
    expect(after("blade.s2", T.pauseMax)).toBe("blade.flurry");
    expect(after("blade.s3", 20)).toBe("blade.s1"); // no pause branch from s3
  });

  it("lock-on directions from neutral or any move past its cancel frame", () => {
    expect(next({ dir: "toward" })).toBe("blade.thrust");
    expect(next({ dir: "away" })).toBe("blade.launcher");
    expect(next({ dir: "side" })).toBe("blade.throw");
    expect(next({ dir: "toward", current: m("blade.s2") })).toBe("blade.thrust");
    expect(next({ dir: "away", current: m("blade.s4") })).toBe("blade.launcher");
    expect(next({ dir: "away", last: { id: "blade.s1", since: T.pauseMin } })).toBe("blade.launcher"); // beats the pause branch
  });

  it("air directions: toward = spin, away = plunge, side falls back to the air string", () => {
    expect(next({ air: true, dir: "toward" })).toBe("blade.airSpin");
    expect(next({ air: true, dir: "away" })).toBe("blade.plunge");
    expect(next({ air: true, dir: "away", current: m("blade.a2") })).toBe("blade.plunge");
    expect(next({ air: true, dir: "side" })).toBe("blade.a1");
    expect(next({ air: true, dir: "side", current: m("blade.a1") })).toBe("blade.a2");
  });

  it("far gap-closer only from neutral; mid-string it falls back to the chain", () => {
    expect(next({ far: true })).toBe("blade.lunge");
    expect(next({ far: true, current: m("blade.s1") })).toBe("blade.s2");
    expect(next({ far: true, last: { id: "blade.s1", since: 3 } })).toBe("blade.lunge");
    expect(next({ far: true, air: true })).toBe("blade.a1");
  });

  it("priority: directional > far > chain", () => {
    const r = BLADE.resolve(ctx({ dir: "toward", far: true, current: m("blade.s1") }));
    expect(r?.command).toBe("toward");
    expect(BLADE.resolve(ctx({ far: true }))?.command).toBe("far");
  });

  it("charge releases map level 1 / 2 to the charged overhead / shockwave (ground only)", () => {
    expect(BLADE.charge(1, false)?.id).toBe("blade.charge");
    expect(BLADE.charge(2, false)?.id).toBe("blade.wave");
    expect(BLADE.charge(1, true)).toBe(null);
  });

  it("rejects a graph that points at unknown moves", () => {
    expect(() => new Moveset([m("blade.s1")], [{ from: null, on: "attack", to: "nope", air: false }], [], T)).toThrow(/unknown move/);
    expect(() => new Moveset([m("blade.s1")], [{ from: "ghost", on: "attack", to: "blade.s1", air: false }], [], T)).toThrow(/unknown move/);
  });

  it("every move is reachable from the graph", () => {
    const reachable = new Set(BLADE.edges.map((e) => e.to));
    for (const id of BLADE.moves.keys()) expect(reachable.has(id), id).toBe(true);
  });
});

describe("combo graph: heavy presses (round 9 contract)", () => {
  const mv = (id: string, air = false) => ({ id, name: id, weapon: "blade" as const, anim: id, air, frames: 30, cancelFrom: 15, hits: [] });
  const set = new Moveset(
    [mv("x.l1"), mv("x.l2"), mv("x.h1"), mv("x.h2"), mv("x.lh"), mv("x.hl"), mv("x.hLaunch"), mv("x.hAir", true)],
    [
      { from: null, on: "attack", to: "x.l1", air: false },
      { from: "x.l1", on: "attack", to: "x.l2", air: false },
      { from: null, on: "heavy", to: "x.h1", air: false },
      { from: "x.h1", on: "heavy", to: "x.h2", air: false },
      { from: "x.l1", on: "heavy", to: "x.lh", air: false },
      { from: "x.h1", on: "attack", to: "x.hl", air: false },
      { from: "*", on: "heavyAway", to: "x.hLaunch", air: false },
      { from: null, on: "heavy", to: "x.hAir", air: true },
    ],
    [],
    T,
  );
  const r = (o: Partial<ComboContext>) => set.resolve(ctx(o))?.move.id ?? null;
  const cur = (id: string) => set.move(id);

  it("neutral heavy, heavy string (H H), mixes both ways (L H, H L), air heavy", () => {
    expect(r({ heavy: true })).toBe("x.h1");
    expect(r({ heavy: true, current: cur("x.h1") })).toBe("x.h2");
    expect(r({ heavy: true, current: cur("x.l1") })).toBe("x.lh");
    expect(r({ current: cur("x.h1") })).toBe("x.hl");
    expect(r({ heavy: true, air: true })).toBe("x.hAir");
  });

  it("chain grace works for heavies; a heavy never takes light edges; lock + away = heavy launcher", () => {
    expect(r({ heavy: true, last: { id: "x.l1", since: T.chainGrace } })).toBe("x.lh");
    expect(r({ heavy: true, last: { id: "x.l1", since: T.chainGrace + 1 } })).toBe("x.h1");
    expect(r({ heavy: true, current: cur("x.l2") })).toBe(null); // no heavy edge from l2: nothing (not l-chain)
    expect(r({ heavy: true, dir: "away", current: cur("x.l1") })).toBe("x.hLaunch");
    expect(r({ heavy: true, dir: "toward" })).toBe("x.h1"); // no heavyToward edge: falls through to the neutral heavy
  });
});

describe("combo graph: blade heavy string, mixes and heavy commands (round 9)", () => {
  it("H H H: neutral heavy chains into the 360 ender", () => {
    expect(next({ heavy: true })).toBe("blade.h1");
    expect(next({ heavy: true, current: m("blade.h1") })).toBe("blade.h2");
    expect(next({ heavy: true, current: m("blade.h2") })).toBe("blade.h3");
  });

  it("light/heavy mixes: L H, L L H, L L L H, H L are each a distinct move", () => {
    expect(next({ heavy: true, current: m("blade.s1") })).toBe("blade.lh");
    expect(next({ heavy: true, current: m("blade.s2") })).toBe("blade.llh");
    expect(next({ heavy: true, current: m("blade.s3") })).toBe("blade.lllh");
    expect(next({ current: m("blade.h1") })).toBe("blade.hl");
    // the chain grace window works after a light move has already ended too, not just mid-swing
    expect(next({ heavy: true, last: { id: "blade.s1", since: T.chainGrace } })).toBe("blade.lh");
    expect(new Set(["blade.lh", "blade.llh", "blade.lllh", "blade.hl", "blade.h1", "blade.h2", "blade.h3"]).size).toBe(7); // all distinct ids
  });

  it("round 11: a heavy branches off every light step (finisher, pause branches, the gap-closers) and H L H continues the heavy string", () => {
    const h = (id: string) => next({ heavy: true, current: m(id) });
    expect(h("blade.s4")).toBe("blade.h3");
    expect(h("blade.sweep")).toBe("blade.llh");
    expect(h("blade.flurry")).toBe("blade.lllh");
    expect(h("blade.lunge")).toBe("blade.lh");
    expect(h("blade.thrust")).toBe("blade.lh");
    expect(h("blade.hl")).toBe("blade.h2");
    expect(next({ heavy: true, air: true, current: m("blade.a2") })).toBe("blade.airHeavy");
    // every ground string step and pause branch of every weapon has a heavy edge
    for (const set of [BLADE, GAUNTLETS, WHIP, SCYTHE]) {
      const lights = [...set.strings.ground, ...set.edges.filter((e) => e.on === "pause").map((e) => e.to)].filter((id) => !set.move(id).spawn);
      for (const id of lights) expect(set.edges.some((e) => e.from === id && e.on === "heavy" && !e.air), id).toBe(true);
    }
  });

  it("round 11: magnetism also slides the hero in for the lock-on heavies (never for a grab hold or a whip reel)", () => {
    for (const id of ["blade.heavyToward", "blade.heavyLauncher", "gauntlets.heavyToward", "gauntlets.heavyLauncher", "scythe.hook", "scythe.heavyLauncher", "whip.heavyLauncher"]) {
      expect([BLADE, GAUNTLETS, WHIP, SCYTHE].some((s) => s.magnet.has(id)), id).toBe(true);
    }
    for (const id of ["gauntlets.bowling", "gauntlets.skyToss", "gauntlets.groundSlam", "whip.zip", "whip.airZip"]) {
      expect([BLADE, GAUNTLETS, WHIP, SCYTHE].some((s) => s.magnet.has(id)), id).toBe(false);
    }
  });

  it("lock + toward/away + heavy: a charging strike and a bigger launcher than the light one", () => {
    expect(next({ heavy: true, dir: "toward" })).toBe("blade.heavyToward");
    expect(next({ heavy: true, dir: "away" })).toBe("blade.heavyLauncher");
    expect(m("blade.heavyLauncher").follow!.up).toBeGreaterThan(m("blade.launcher").follow!.up); // bigger than the light launcher
  });

  it("heavy in the air is a distinct downward move", () => {
    expect(next({ heavy: true, air: true })).toBe("blade.airHeavy");
    expect(m("blade.airHeavy").air).toBe(true);
  });

  it("the 360 ender and the charge / finisher moves carry crowd-control splash", () => {
    expect(m("blade.h3").hits[1]!.splash).toMatchObject({ radius: 4.5 });
    expect(m("blade.s4").hits[0]!.splash).toBeDefined();
    expect(m("blade.sweep").hits[1]!.splash).toBeDefined();
    expect(m("blade.charge").hits[0]!.splash).toBeDefined();
    expect(m("blade.heavyLauncher").hits[0]!.splash).toBeDefined();
  });
});

describe("combo graph: gauntlets heavy string, mixes and heavy commands (round 9)", () => {
  const nextG = (o: Partial<ComboContext> = {}) => GAUNTLETS.resolve(ctx(o))?.move.id ?? null;
  const mg = (id: string) => GAUNTLETS.move(id);

  it("H H H: neutral heavy chains into the 360 ender", () => {
    expect(nextG({ heavy: true })).toBe("gauntlets.h1");
    expect(nextG({ heavy: true, current: mg("gauntlets.h1") })).toBe("gauntlets.h2");
    expect(nextG({ heavy: true, current: mg("gauntlets.h2") })).toBe("gauntlets.h3");
  });

  it("light/heavy mixes: L H, L L H, L L L H, H L are each a distinct move", () => {
    expect(nextG({ heavy: true, current: mg("gauntlets.j1") })).toBe("gauntlets.lh");
    expect(nextG({ heavy: true, current: mg("gauntlets.j2") })).toBe("gauntlets.llh");
    expect(nextG({ heavy: true, current: mg("gauntlets.j3") })).toBe("gauntlets.lllh");
    expect(nextG({ current: mg("gauntlets.h1") })).toBe("gauntlets.hl");
    // round 11: the rest of the jab string, its finisher, the pause branches and the gap-closer branch too
    for (const [from, to] of [["gauntlets.j4", "gauntlets.lllh"], ["gauntlets.j5", "gauntlets.lllh"], ["gauntlets.j6", "gauntlets.h3"], ["gauntlets.hundred", "gauntlets.llh"], ["gauntlets.backfist", "gauntlets.lllh"], ["gauntlets.straight", "gauntlets.lh"], ["gauntlets.hl", "gauntlets.h2"]] as const) {
      expect(nextG({ heavy: true, current: mg(from) }), from).toBe(to);
    }
  });

  it("lock + toward/away + heavy: a charging straight and a bigger launcher than Rising Sun", () => {
    expect(nextG({ heavy: true, dir: "toward" })).toBe("gauntlets.heavyToward");
    expect(nextG({ heavy: true, dir: "away" })).toBe("gauntlets.heavyLauncher");
    expect(mg("gauntlets.heavyLauncher").follow!.up).toBeGreaterThan(mg("gauntlets.uppercut").follow!.up);
  });

  it("heavy in the air is a distinct two-fisted move", () => {
    expect(nextG({ heavy: true, air: true })).toBe("gauntlets.airHeavy");
    expect(mg("gauntlets.airHeavy").air).toBe(true);
  });

  it("the 360 ender, the string finisher and the charge moves carry crowd-control splash", () => {
    expect(mg("gauntlets.h3").hits[1]!.splash).toMatchObject({ radius: 4.5 });
    expect(mg("gauntlets.j6").hits[0]!.splash).toBeDefined();
    expect(mg("gauntlets.haymaker").hits[0]!.splash).toBeDefined();
    expect(mg("gauntlets.haymaker2").hits[0]!.splash).toBeDefined();
    expect(mg("gauntlets.heavyLauncher").hits[0]!.splash).toBeDefined();
  });
});
