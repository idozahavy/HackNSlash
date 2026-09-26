import { describe, expect, it } from "vitest";
import { continuation } from "../../src/combat/combo";
import { Fighter, type FighterInput } from "../../src/combat/fighter";
import { HitTracker } from "../../src/combat/hits";
import { BLADE, GAUNTLETS } from "../../src/combat/movesets";
import { freshFighterView, type HitDef } from "../../src/combat/types";

/** Opus audit of the round-9 heavies: regressions for each bug found. */

const base = (): FighterInput => ({ attackPressed: false, attackHeld: false, grounded: true, landed: false, dir: null, far: false });
const step = (f: Fighter, o: Partial<FighterInput> = {}, n = 1) => { for (let i = 0; i < n; i++) f.step({ ...base(), ...o }); };

describe("heavies audit: which press owns the hold", () => {
  it("a heavy chained while attack is still held from the light before it never enters the charge stance", () => {
    const f = new Fighter(BLADE, freshFighterView());
    step(f, { attackPressed: true, attackHeld: true }); // s1, attack held from here on
    step(f, { attackHeld: true }, 13); // frame 13 = s1's cancel frame
    step(f, { attackHeld: true, heavyPressed: true, heavyHeld: true }); // L H mix
    expect(f.move?.id).toBe("blade.lh");
    step(f, { attackHeld: true }, 40); // lh runs out while attack is STILL held (heavy released)
    expect(f.move).toBe(null);
    expect(f.view.state).toBe("free"); // was "charge": holdFromStart leaked from the attack press into the heavy
  });

  it("the heavy launcher follows on heavy held, not on an attack held since an earlier press", () => {
    const f = new Fighter(BLADE, freshFighterView());
    step(f, { attackPressed: true, attackHeld: true });
    step(f, { attackHeld: true }, 13);
    step(f, { attackHeld: true, heavyPressed: true, heavyHeld: false, dir: "away" }); // heavy tapped, not held
    expect(f.move?.id).toBe("blade.heavyLauncher");
    const follows: string[] = [];
    for (let i = 0; i < 20; i++) {
      step(f, { attackHeld: true });
      for (const e of f.events) follows.push(e.type);
    }
    expect(follows).not.toContain("follow");
  });
});

describe("heavies audit: swap continuation for heavy strings (round 8 'swap anytime')", () => {
  it("H (blade) then swap then H continues the heavy string on the new weapon's next step", () => {
    expect(continuation("blade.h1", BLADE, GAUNTLETS, false, true)?.id).toBe("gauntlets.h2");
    expect(continuation("gauntlets.h2", GAUNTLETS, BLADE, false, true)?.id).toBe("blade.h3");
    expect(continuation("blade.h3", BLADE, GAUNTLETS, false, true)).toBe(null); // the ender ends the combo
  });

  it("a light string step then swap then H takes the new weapon's mix from the same step", () => {
    expect(continuation("blade.s1", BLADE, GAUNTLETS, false, true)?.id).toBe("gauntlets.lh");
    expect(continuation("blade.s3", BLADE, GAUNTLETS, false, true)?.id).toBe("gauntlets.lllh");
    expect(continuation("gauntlets.j5", GAUNTLETS, BLADE, false, true)?.id).toBe("blade.lllh"); // clamped to the last mix
    expect(continuation("blade.h1", BLADE, GAUNTLETS, false, false)?.id).toBe("gauntlets.hl"); // H, swap, L
  });

  it("the fighter uses it: blade H1, swap to gauntlets, heavy -> gauntlets.h2", () => {
    const f = new Fighter(BLADE, freshFighterView());
    step(f, { heavyPressed: true, heavyHeld: true });
    expect(f.move?.id).toBe("blade.h1");
    f.swap(GAUNTLETS);
    step(f, {}, 23);
    step(f, { heavyPressed: true, heavyHeld: true }); // frame 24 = h1's cancel frame
    expect(f.move?.id).toBe("gauntlets.h2");
  });
});

describe("heavies audit: air heavy from the middle of an air string", () => {
  it("a1 past its cancel frame + heavy = air heavy (it was only reachable from neutral)", () => {
    for (const set of [BLADE, GAUNTLETS]) {
      const f = new Fighter(set, freshFighterView());
      step(f, { grounded: false, attackPressed: true, attackHeld: true });
      expect(f.move?.id).toBe(`${set.weapon}.a1`);
      step(f, { grounded: false }, f.move!.cancelFrom - 1);
      step(f, { grounded: false, heavyPressed: true, heavyHeld: true });
      expect(f.move?.id).toBe(`${set.weapon}.airHeavy`);
    }
  });
});

describe("heavies audit: HitTracker bookkeeping", () => {
  it("keeps slots and targets apart without string keys (big ids, shot keys)", () => {
    const tr = new HitTracker();
    const def = { every: 5 } as HitDef;
    const once = {} as HitDef;
    tr.record(1, 1_000_003, 10);
    expect(tr.canHit(once, 1, 1_000_003, 11)).toBe(false);
    expect(tr.canHit(once, 0, 1_000_003, 11)).toBe(true);
    expect(tr.canHit(once, 1, 3, 11)).toBe(true);
    tr.record(2, 7, 10);
    expect(tr.canHit(def, 2, 7, 14)).toBe(false);
    expect(tr.canHit(def, 2, 7, 15)).toBe(true);
    tr.reset();
    expect(tr.canHit(once, 1, 1_000_003, 11)).toBe(true);
  });
});
