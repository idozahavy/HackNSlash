import { describe, expect, it } from "vitest";
import { READOUT, Readout } from "../../src/combat/readout";
import { rankFor, STYLE, STYLE_RANKS, StyleMeter } from "../../src/combat/style";
import { SURGE_DT_CLASSIC, SURGE_MAX, SURGE_RANK_MUL, surgeGain, SurgeMeter } from "../../src/combat/surge";

const DT = 1 / 60;

describe("style meter", () => {
  it("ranks are D Dusk .. SSS Sunset Sky Shatter", () => {
    expect(STYLE_RANKS.slice(1).map((r) => `${r.letter} ${r.word}`)).toEqual([
      "D Dusk", "C Crescent", "B Blazing", "A Aurora", "S Starfall", "SS Supernova", "SSS Sunset Sky Shatter",
    ]);
  });

  it("rank thresholds", () => {
    expect(rankFor(0)).toBe(0);
    for (let r = 1; r < STYLE.rankAt.length; r++) {
      expect(rankFor(STYLE.rankAt[r]!)).toBe(r);
      expect(rankFor(STYLE.rankAt[r]! - 0.01)).toBe(r - 1);
    }
  });

  it("variety: reusing a move pays less; hits of one use (multi-hit) are not penalised", () => {
    const s = new StyleMeter();
    expect(s.addHit("a", 1, 10)).toBe(10);
    expect(s.addHit("a", 1, 10)).toBe(10); // same use: flurry ticks
    expect(s.addHit("a", 2, 10)).toBe(7);
    expect(s.addHit("a", 3, 10)).toBe(4.5);
    expect(s.addHit("b", 4, 10)).toBe(10);
  });

  it("variety memory is bounded: a move comes back to full value after enough other moves", () => {
    const s = new StyleMeter();
    s.addHit("a", 1, 10);
    for (let i = 0; i < STYLE.history; i++) s.addHit(`m${i}`, 10 + i, 10);
    expect(s.addHit("a", 99, 10)).toBe(10);
  });

  it("climbs ranks, decays after the grace delay, and a hurt drops one rank", () => {
    const s = new StyleMeter();
    let use = 0;
    while (s.rank < 4) s.addHit(`m${use}`, use++, 25);
    expect(s.name).toBe("A Aurora");
    const pts = s.points;
    for (let i = 0; i < STYLE.decayDelay; i++) s.step(DT);
    expect(s.points).toBe(pts);
    s.step(DT);
    expect(s.points).toBeLessThan(pts);
    const before = s.rank;
    s.hurt();
    expect(s.rank).toBe(before - 1);
    expect(s.points).toBe(STYLE.rankAt[before - 1]);
    for (let i = 0; i < 60 * 60; i++) s.step(DT);
    expect(s.rank).toBe(0);
    expect(s.points).toBe(0);
  });

  it("points cap at max; progress is 0..1 inside the rank", () => {
    const s = new StyleMeter();
    for (let i = 0; i < 200; i++) s.addHit(`m${i}`, i, 30);
    expect(s.points).toBe(STYLE.max);
    expect(s.rank).toBe(7);
    expect(s.progress).toBe(1);
  });
});

describe("surge meter (DT classic data)", () => {
  it("SurgeDef: x1.4 damage, x1.15 speed, regen, light hits do not interrupt", () => {
    expect(SURGE_DT_CLASSIC).toMatchObject({ damageMul: 1.4, attackSpeed: 1.15, superArmor: "light" });
    expect(SURGE_DT_CLASSIC.regenPerSec).toBeGreaterThan(0);
  });

  it("higher style rank fills it faster: D 1.0 .. SSS 2.5, never slower with rank", () => {
    expect(SURGE_RANK_MUL[1]).toBe(1);
    expect(SURGE_RANK_MUL[7]).toBe(2.5);
    for (let r = 1; r < SURGE_RANK_MUL.length; r++) expect(surgeGain(10, r)).toBeGreaterThanOrEqual(surgeGain(10, r - 1));
    expect(surgeGain(10, 7) / surgeGain(10, 1)).toBeCloseTo(2.5);
    expect(surgeGain(10, 99)).toBe(surgeGain(10, 7));
  });

  it("caps at max and gains nothing while active", () => {
    const m = new SurgeMeter();
    for (let i = 0; i < 1000; i++) m.onHit(20, 7);
    expect(m.value).toBe(SURGE_MAX);
    m.value = 10;
    m.active = true;
    expect(m.onHit(20, 7)).toBe(0);
    expect(m.value).toBe(10);
  });
});

describe("combo readout", () => {
  it("counts hits and damage per combo, last hit, last move, style per move", () => {
    const r = new Readout();
    r.onHit(0, 10, "Dusk Cut", 10);
    r.onHit(10, 12, "Return Cut", 10);
    r.onHit(20, 12, "Return Cut", 7);
    const s = r.snapshot();
    expect(s).toMatchObject({ active: true, hits: 3, comboDamage: 34, lastHitDamage: 12, lastMove: "Return Cut" });
    expect(s.styleByMove).toEqual([{ move: "Dusk Cut", points: 10, hits: 1 }, { move: "Return Cut", points: 17, hits: 2 }]);
  });

  it("the combo ends comboGap frames after the last hit; the next hit starts a new one; best is kept", () => {
    const r = new Readout();
    r.onHit(0, 10, "a", 1);
    r.onHit(5, 10, "a", 1);
    r.step(5 + READOUT.comboGap - 1);
    expect(r.snapshot().active).toBe(true);
    r.step(5 + READOUT.comboGap);
    expect(r.snapshot()).toMatchObject({ active: false, hits: 2 }); // still readable after it ended
    r.onHit(500, 4, "b", 1);
    expect(r.snapshot()).toMatchObject({ hits: 1, comboDamage: 4, best: { hits: 2, damage: 20 } });
  });

  it("DPS is damage over the last 3 s", () => {
    const r = new Readout();
    r.onHit(0, 30, "a", 1);
    r.onHit(100, 30, "a", 1);
    r.step(100);
    expect(r.snapshot().dps).toBe(20);
    r.step(READOUT.dpsWindow);
    expect(r.snapshot().dps).toBe(10);
    r.step(100 + READOUT.dpsWindow);
    expect(r.snapshot().dps).toBe(0);
  });
});
