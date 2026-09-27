import { describe, expect, it } from "vitest";
import { continuation, type ComboContext } from "../../src/combat/combo";
import { findFrameData } from "../../src/combat/framedata";
import { PULL_ANCHORED, WHIP_MOVES, WHIP_TIMING } from "../../src/combat/moves/whip";
import { BLADE, GAUNTLETS, MELEE, WHIP } from "../../src/combat/movesets";

const ctx = (o: Partial<ComboContext> = {}): ComboContext => ({ air: false, current: null, cancellable: true, last: null, dir: null, far: false, ...o });
const next = (o: Partial<ComboContext> = {}) => WHIP.resolve(ctx(o))?.move.id ?? null;
const m = (id: string) => WHIP.move(id);
const from = (id: string, o: Partial<ComboContext> = {}) => next({ current: m(id), ...o });
const after = (id: string, since: number, o: Partial<ComboContext> = {}) => next({ last: { id, since }, ...o });

describe("combo graph: whip (round 9)", () => {
  it("is the third melee weapon on Q", () => {
    expect(MELEE.map((s) => s.weapon)).toEqual(["blade", "gauntlets", "whip", "scythe"]);
    expect(WHIP.weapon).toBe("whip");
    for (const mv of WHIP_MOVES) {
      expect(mv.weapon).toBe("whip");
      expect(mv.id.startsWith("whip.")).toBe(true);
    }
  });

  it("attack x5 is the ground string, attack x3 the air string", () => {
    expect(next()).toBe("whip.l1");
    expect(from("whip.l1")).toBe("whip.l2");
    expect(from("whip.l2")).toBe("whip.l3");
    expect(from("whip.l3")).toBe("whip.l4");
    expect(from("whip.l4")).toBe("whip.l5");
    expect(from("whip.l5")).toBe(null); // the finisher ends the string
    expect(next({ air: true })).toBe("whip.a1");
    expect(from("whip.a1", { air: true })).toBe("whip.a2");
    expect(from("whip.a2", { air: true })).toBe("whip.a3");
  });

  it("pause branches: l1 . attack = Orbit Lash (360), l1 l2 . attack = Nightfall Gather (group snap)", () => {
    expect(after("whip.l1", WHIP_TIMING.pauseMin)).toBe("whip.spin");
    expect(after("whip.l2", WHIP_TIMING.pauseMax)).toBe("whip.gather");
    expect(after("whip.l1", 3)).toBe("whip.l2"); // inside the chain grace it is the string
    expect(after("whip.l1", WHIP_TIMING.pauseMax + 1)).toBe("whip.l1"); // too late: fresh string
  });

  it("round 11 lock-on lights are blade-style strikes: toward = Comet Lash (dash), side = Horizon Lash (sweep), away = Moonrise Lash; far = Comet Lash", () => {
    expect(next({ dir: "toward" })).toBe("whip.lunge");
    expect(next({ dir: "side" })).toBe("whip.sweep");
    expect(next({ dir: "away" })).toBe("whip.launcher");
    expect(next({ far: true })).toBe("whip.lunge");
    expect(from("whip.l3", { dir: "side" })).toBe("whip.sweep"); // "*" edges cut any whip move past its cancel frame
    for (const id of ["whip.lunge", "whip.sweep", "whip.zip", "whip.snatch"]) expect(from(id)).toBe("whip.l2");
    // the lunge dashes and stops on contact; the sweep is wide and progressive
    const lunge = m("whip.lunge");
    expect(lunge.motion?.some((s) => (s.forward ?? 0) > 10 && s.stopOnHit)).toBe(true);
    const sw = m("whip.sweep").hits[0]!;
    expect(sw.shape.kind === "arc" && sw.shape.a1 - sw.shape.a0).toBeGreaterThanOrEqual(200);
    expect(sw.sweep).toBe("rl");
    // in the air the light lock commands spin; the reel / pull are heavies there too
    expect(next({ air: true, dir: "toward" })).toBe("whip.airSpin");
    expect(next({ air: true, dir: "away" })).toBe("whip.airSpin");
    expect(next({ air: true, dir: "side" })).toBe("whip.a1"); // no side edge in the air: the air string
    expect(from("whip.airZip", { air: true })).toBe("whip.a2");
  });

  it("round 11: the reel and the pull are lock + direction + heavy (toward = Comet Tether, side = Dusk Snare), the heavy dash is gone", () => {
    const h = (o: Partial<ComboContext> = {}) => next({ heavy: true, ...o });
    expect(h({ dir: "toward" })).toBe("whip.zip");
    expect(h({ dir: "side" })).toBe("whip.snatch");
    expect(h({ dir: "away" })).toBe("whip.heavyLauncher");
    expect(h({ air: true, dir: "toward" })).toBe("whip.airZip");
    expect(h({ air: true, dir: "side" })).toBe("whip.airSnatch");
    expect(h({ air: true, dir: "away" })).toBe("whip.airHeavy");
    expect(WHIP.moves.has("whip.heavyToward")).toBe(false);
    expect(findFrameData("whip.heavyToward")).toBe(null);
  });

  it("the gap-closer starts past the lash's own reach (6 m, the blade's is 3.5 m)", () => {
    expect(WHIP.timing.farMin).toBe(6);
    expect(BLADE.timing.farMin).toBe(3.5);
    const reach = Math.max(...m("whip.l1").hits.map((h) => (h.shape.kind === "arc" ? h.shape.rMax : 0)));
    expect(reach).toBeLessThan(WHIP.timing.farMin);
  });

  it("charge release: level 1 = Eclipse Crack, level 2 = Eclipse Tempest", () => {
    expect(WHIP.charge(1, false)?.id).toBe("whip.charge");
    expect(WHIP.charge(2, false)?.id).toBe("whip.charge2");
  });

  it("heavy: H H H ends in Twilight Cyclone; L H / L L H / L L L H / H L mixes; lock-on heavies; air heavy", () => {
    const h = (o: Partial<ComboContext> = {}) => next({ heavy: true, ...o });
    expect(h()).toBe("whip.h1");
    expect(h({ current: m("whip.h1") })).toBe("whip.h2");
    expect(h({ current: m("whip.h2") })).toBe("whip.h3");
    expect(h({ current: m("whip.l1") })).toBe("whip.lh");
    expect(h({ current: m("whip.l2") })).toBe("whip.llh");
    expect(h({ current: m("whip.l3") })).toBe("whip.lllh");
    expect(from("whip.h1")).toBe("whip.hl");
    expect(h({ current: m("whip.hl") })).toBe("whip.h2"); // H L H: back into the heavy string
    // round 11: a heavy off every light step
    expect(h({ current: m("whip.l4") })).toBe("whip.lllh");
    expect(h({ current: m("whip.l5") })).toBe("whip.h3");
    expect(h({ current: m("whip.spin") })).toBe("whip.llh");
    expect(h({ current: m("whip.gather") })).toBe("whip.lllh");
    expect(h({ current: m("whip.lunge") })).toBe("whip.lh");
    expect(h({ current: m("whip.sweep") })).toBe("whip.lh");
    expect(h({ dir: "away" })).toBe("whip.heavyLauncher");
    expect(h({ air: true })).toBe("whip.airHeavy");
    expect(h({ air: true, current: m("whip.a2") })).toBe("whip.airHeavy"); // the air string ends in the air heavy
    // the ender sweeps all round and staggers the crowd
    const ender = m("whip.h3").hits;
    expect(ender.every((x) => x.shape.kind === "arc" && x.shape.a1 - x.shape.a0 >= 360)).toBe(true);
    expect(ender.at(-1)!.splash?.radius).toBeGreaterThanOrEqual(4);
  });

  it("swap continuation: blade s2 -> whip l3, whip l2 -> gauntlets j3, whip a1 -> blade a2; the finisher does not continue", () => {
    expect(continuation("blade.s2", BLADE, WHIP, false)?.id).toBe("whip.l3");
    expect(continuation("whip.l2", WHIP, GAUNTLETS, false)?.id).toBe("gauntlets.j3");
    expect(continuation("whip.a1", WHIP, BLADE, true)?.id).toBe("blade.a2");
    expect(continuation("whip.l5", WHIP, BLADE, false)).toBe(null);
  });

  it("magnetism covers the lash strings and (round 11) the lock-on heavies, never a reel (it flies the hero itself)", () => {
    expect(WHIP.magnet.has("whip.l1")).toBe(true);
    expect(WHIP.magnet.has("whip.h3")).toBe(true);
    expect(WHIP.magnet.has("whip.heavyLauncher")).toBe(true);
    expect(WHIP.magnet.has("whip.snatch")).toBe(true);
    expect(WHIP.magnet.has("whip.zip")).toBe(false);
    expect(WHIP.magnet.has("whip.airZip")).toBe(false);
    expect(WHIP.magnet.has("whip.lunge")).toBe(false); // a light lock command keeps its own reach (it is a dash)
  });
});

describe("whip data sanity", () => {
  it("a pulled victim stays stunned for the whole drag, and a reel's arrival strike comes after the latch", () => {
    for (const mv of WHIP_MOVES) {
      for (const h of mv.hits) {
        if (h.pull) expect(h.stun, mv.id).toBeGreaterThan(h.pull.frames + 10);
        if (h.pull) expect(h.push.back, mv.id).toBe(0); // no knockback fighting the drag
        if (h.reel) {
          expect(mv.hits.some((o) => o !== h && o.from >= h.to), mv.id).toBe(true);
          expect(h.stun, mv.id).toBeGreaterThan(h.reel.frames);
        }
      }
    }
    expect(PULL_ANCHORED.has("brute")).toBe(true);
    expect(PULL_ANCHORED.has("imp")).toBe(false);
  });

  it("long reach: every ground lash of the string reaches at least 5 m (the blade's cuts reach ~2.4 m)", () => {
    for (const id of WHIP.strings.ground) {
      const r = Math.max(...m(id).hits.map((h) => (h.shape.kind === "arc" ? h.shape.rMax : 0)));
      expect(r, id).toBeGreaterThanOrEqual(5);
    }
  });

  it("the frame-data registry has a whip table", () => {
    const fd = findFrameData("whip.l1");
    expect(fd).toMatchObject({ weapon: "whip", startup: 8, total: 28, cancelFrom: 15 });
    expect(findFrameData("whip.h3")?.active).toHaveLength(2);
  });
});
