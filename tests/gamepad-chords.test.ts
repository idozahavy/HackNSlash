import { afterEach, describe, expect, it, vi } from "vitest";
import { PAD, PAD_DECK_SLOTS } from "../src/input/bindings";
import { Gamepad } from "../src/input/gamepad";
import type { Action } from "../src/input/actions";

/**
 * Deck chords (project review): a face button keeps the role it had when it went down, a deck slot or its own action,
 * until it is released. Letting go of LT / RT first read as a new press of the button's own action (cast, then an attack
 * or a jump nobody asked for), and pulling the trigger with a button held cast its slot.
 */
afterEach(() => vi.unstubAllGlobals());

/** Polls the pad through the button sets, one per sim step; per step the actions pressed and held. */
function polls(steps: readonly (readonly number[])[]) {
  const g = new Gamepad();
  return steps.map((down) => {
    const buttons = Array.from({ length: 17 }, (_, i) => ({ value: down.includes(i) ? 1 : 0, pressed: down.includes(i) }));
    vi.stubGlobal("navigator", { getGamepads: () => [{ connected: true, mapping: "standard", buttons, axes: [0, 0, 0, 0] }] });
    const s = g.poll();
    const on = (r: Record<Action, boolean>) => (Object.keys(r) as Action[]).filter((a) => r[a]).sort();
    return { pressed: on(s.pressed), held: on(s.held) };
  });
}

const FACES = [["Y", PAD.Y, "reaction", "slot1"], ["B", PAD.B, "shoot", "slot2"], ["X", PAD.X, "attack", "slot3"], ["A", PAD.A, "jump", "slot4"]] as const;
const DECKS = [["LT", PAD.LT, "magicDeck"], ["RT", PAD.RT, "itemDeck"]] as const;

describe.each(DECKS)("%s chords", (_t, trigger, deck) => {
  it.each(FACES)("%s: the trigger released first is no press of the button's own action", (_n, face, action, slot) => {
    expect(PAD_DECK_SLOTS[slot]).toBe(face);
    const r = polls([[trigger], [trigger, face], [face], [face], [], [face]]);
    expect(r[1]!.pressed).toEqual([slot]);
    expect(r[2]).toEqual({ pressed: [], held: [slot] });
    expect(r[3]).toEqual({ pressed: [], held: [slot] });
    expect(r[4]).toEqual({ pressed: [], held: [] });
    expect(r[5]).toEqual({ pressed: [action], held: [action] }); // a new press is its own action again
  });

  it.each(FACES)("%s held, then the trigger: nothing is cast, the button's own hold goes on", (_n, face, action, slot) => {
    const r = polls([[face], [face, trigger], [face, trigger], [trigger], [trigger, face]]);
    expect(r[0]!.pressed).toEqual([action]);
    expect(r[1]).toEqual({ pressed: [deck], held: [action, deck].sort() });
    expect(r[2]).toEqual({ pressed: [], held: [action, deck].sort() });
    expect(r[3]).toEqual({ pressed: [], held: [deck] });
    expect(r[4]!.pressed).toEqual([slot]);
  });
});

describe("chord details", () => {
  it("both going down in the same step is a slot; the other face buttons keep their own roles", () => {
    const r = polls([[PAD.X, PAD.LT], [PAD.X], [PAD.X, PAD.A], [PAD.A]]);
    expect(r[0]!.pressed).toEqual(["magicDeck", "slot3"]);
    expect(r[2]).toEqual({ pressed: ["jump"], held: ["jump", "slot3"] });
    expect(r[3]).toEqual({ pressed: [], held: ["jump"] });
  });

  it("an unplugged pad forgets the roles", () => {
    const g = new Gamepad();
    const pad = (down: number[]) => [{ connected: true, mapping: "standard", buttons: Array.from({ length: 17 }, (_, i) => ({ value: down.includes(i) ? 1 : 0 })), axes: [0, 0, 0, 0] }];
    vi.stubGlobal("navigator", { getGamepads: () => pad([PAD.LT, PAD.X]) });
    expect(g.poll().pressed.slot3).toBe(true);
    vi.stubGlobal("navigator", { getGamepads: () => [] });
    expect(g.poll().held.slot3).toBe(false);
    vi.stubGlobal("navigator", { getGamepads: () => pad([PAD.X]) });
    expect(g.poll().pressed.attack).toBe(true);
  });
});
