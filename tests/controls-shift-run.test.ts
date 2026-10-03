/**
 * Keyboard controls change (playtest 2 #7, decision 2a): Shift = Quick Run right away (no dodge first;
 * X keeps tap = dodge, hold = dodge into Quick Run); 1-4 alone cast the magic deck; items stay on hold
 * Tab / mouse forward side button + 1-4. The gamepad (LT / RT + face buttons, L3 = Rush) is unchanged.
 */
import { Vector3 } from "@babylonjs/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Decks, ITEMS, SPELLS } from "../src/combat/decks";
import type { GameEvent } from "../src/combat/events";
import { PLAYER_ID } from "../src/combat/types";
import { buildHudState, type HudSource } from "../src/hud/hudState";
import { freshDeckView } from "../src/combat/decks";
import { freshFighterView } from "../src/combat/types";
import { Readout } from "../src/combat/readout";
import { ACTIONS, type InputFrame } from "../src/input/actions";
import { DEFAULT_BINDINGS, PAD, PAD_BINDINGS, PAD_DECK_SLOTS } from "../src/input/bindings";
import { Gamepad } from "../src/input/gamepad";
import { InputHub } from "../src/input/inputHub";
import { KeyboardMouse } from "../src/input/keyboardMouse";
import { parseScript, ScriptInput } from "../src/input/scriptInput";
import { DODGE, MOBILITY, MOVE } from "../src/sim/player";
import type { World } from "../src/sim/world";
import { headlessWorld } from "./helpers/headlessWorld";

type H = Awaited<ReturnType<typeof headlessWorld>>;
type Snap = ReturnType<World["snapshot"]>;
type Ev = GameEvent & { at: number };

const keyCodes = (a: keyof typeof DEFAULT_BINDINGS) => DEFAULT_BINDINGS[a].flatMap((b) => (b.kind === "key" ? [b.code] : []));

describe("bindings (decision 2a)", () => {
  it("left Shift is Quick Run and nothing else (right Shift unbound); X stays Rush; 1-4 are the slots; Tab / mouse 5 the items deck; no keyboard magic modifier", () => {
    expect(ACTIONS).toContain("quickRun");
    expect(DEFAULT_BINDINGS.quickRun).toEqual([{ kind: "key", code: "ShiftLeft" }]);
    expect(DEFAULT_BINDINGS.rush).toEqual([{ kind: "key", code: "KeyX" }]);
    expect(DEFAULT_BINDINGS.magicDeck).toEqual([]);
    expect(DEFAULT_BINDINGS.itemDeck).toEqual([{ kind: "key", code: "Tab" }, { kind: "mouse", button: 4 }]);
    expect([1, 2, 3, 4].map((n) => keyCodes(`slot${n}` as "slot1"))).toEqual([["Digit1"], ["Digit2"], ["Digit3"], ["Digit4"]]);
    for (const a of ACTIONS) {
      if (a === "quickRun") continue;
      expect(keyCodes(a).filter((c) => c.startsWith("Shift")), a).toEqual([]);
    }
    // never Ctrl / Alt (browser shortcuts a page cannot block)
    const all = Object.values(DEFAULT_BINDINGS).flat().flatMap((b) => (b.kind === "key" ? [b.code] : []));
    expect(all.filter((c) => /Control|Alt/.test(c))).toEqual([]);
  });

  it("the gamepad layout is unchanged: LT magic / RT items + Y B X A, L3 Rush, no Quick Run button of its own", () => {
    expect(PAD_BINDINGS.magicDeck).toEqual([PAD.LT]);
    expect(PAD_BINDINGS.itemDeck).toEqual([PAD.RT]);
    expect(PAD_BINDINGS.rush).toEqual([PAD.L3]);
    expect(PAD_BINDINGS.quickRun).toBeUndefined();
    expect(PAD_DECK_SLOTS).toEqual({ slot1: PAD.Y, slot2: PAD.B, slot3: PAD.X, slot4: PAD.A });
  });
});

describe("Decks: which deck a slot press goes to", () => {
  it("a slot with no deck held casts magic (keyboard 1-4) without opening anything; items held = item; magic held = magic (gamepad LT)", () => {
    const d = new Decks();
    expect(d.step(false, false, [true, false, false, false])).toEqual({ deck: "magic", slot: 0 });
    expect(d.open).toBe(null);
    expect(d.events).toEqual([]);
    expect(d.step(false, false, [false, false, false, false])).toBe(null);
    expect(d.step(false, true, [false, true, false, false])).toEqual({ deck: "items", slot: 1 });
    expect(d.events).toEqual([{ deck: "items", open: true }]);
    expect(d.step(false, false, [false, false, true, false])).toEqual({ deck: "magic", slot: 2 }); // released: back to magic
    expect(d.events).toEqual([{ deck: "items", open: false }]);
    expect(d.step(true, false, [false, false, false, true])).toEqual({ deck: "magic", slot: 3 });
    expect(d.events).toEqual([{ deck: "magic", open: true }]);
  });
});

/** Minimal DOM for KeyboardMouse: a canvas with focus, window / document event targets. */
function fakeDom() {
  const canvas = Object.assign(new EventTarget(), { tabIndex: -1, focus() {}, requestPointerLock: () => Promise.resolve() });
  const win = new EventTarget();
  const doc = Object.assign(new EventTarget(), { pointerLockElement: canvas as unknown, activeElement: canvas as unknown });
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", doc);
  const km = new KeyboardMouse(canvas as unknown as HTMLCanvasElement);
  // like a browser, every key event reports whether a Shift is down (`shift` overrides it: a lost keyup)
  const down = new Set<string>();
  const key = (type: "keydown" | "keyup", code: string, shift?: boolean) => {
    if (type === "keydown") down.add(code);
    else down.delete(code);
    const shiftKey = shift ?? (down.has("ShiftLeft") || down.has("ShiftRight"));
    win.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { code, repeat: false, shiftKey }));
  };
  const mouse = (buttons: number) => canvas.dispatchEvent(Object.assign(new Event("pointerdown"), { buttons, button: 4, pointerType: "mouse" }));
  return { km, key, mouse, canvas };
}

describe("KeyboardMouse mapping (decision 2a)", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("left Shift held = quickRun (never the magic deck), right Shift = nothing; 1 alone = slot 1 with no deck held -> magic; Tab + 2 -> items", () => {
    const { km, key } = fakeDom();
    key("keydown", "ShiftLeft");
    key("keydown", "KeyW");
    let s = km.poll();
    expect(s.held.quickRun).toBe(true);
    expect(s.held.magicDeck).toBe(false);
    expect(s.held.rush).toBe(false);
    expect(s.moveY).toBe(1);
    key("keyup", "ShiftLeft");
    expect(km.poll().held.quickRun).toBe(false);
    key("keydown", "ShiftRight");
    expect(km.poll().held.quickRun).toBe(false);
    key("keyup", "ShiftRight");
    key("keyup", "KeyW");
    expect(km.poll().held.quickRun).toBe(false);

    const decks = new Decks();
    const slots = (st: typeof s) => [st.pressed.slot1, st.pressed.slot2, st.pressed.slot3, st.pressed.slot4];
    key("keydown", "Digit1");
    s = km.poll();
    expect(s.pressed.slot1).toBe(true);
    expect(decks.step(s.held.magicDeck, s.held.itemDeck, slots(s))).toEqual({ deck: "magic", slot: 0 });
    key("keyup", "Digit1");
    key("keydown", "Tab");
    key("keydown", "Digit2");
    s = km.poll();
    expect(s.held.itemDeck).toBe(true);
    expect(decks.step(s.held.magicDeck, s.held.itemDeck, slots(s))).toEqual({ deck: "items", slot: 1 });
  });

  it("a lost Shift keyup (both Shifts held on Windows) cannot leave Quick Run stuck: any key event with Shift up clears it", () => {
    const { km, key } = fakeDom();
    // both held, left released first: Windows drops that keyup; the right Shift's keyup reports no Shift down
    key("keydown", "ShiftLeft");
    key("keydown", "ShiftRight");
    key("keydown", "KeyW");
    expect(km.poll().held.quickRun).toBe(true);
    key("keyup", "ShiftRight", false);
    expect(km.poll().held.quickRun).toBe(false);
    // any other key event that reports Shift up clears it too (keydown and keyup)
    key("keydown", "ShiftLeft");
    expect(km.poll().held.quickRun).toBe(true);
    key("keydown", "KeyD", false);
    expect(km.poll().held.quickRun).toBe(false);
    key("keydown", "ShiftLeft");
    expect(km.poll().held.quickRun).toBe(true);
    key("keyup", "KeyD", false);
    expect(km.poll().held.quickRun).toBe(false);
    // while Shift is really down, other keys keep it held
    key("keydown", "ShiftLeft");
    key("keydown", "KeyA");
    key("keyup", "KeyA");
    expect(km.poll().held.quickRun).toBe(true);
  });

  it("Shift + wheel (a sideways scroll in browsers: deltaX, deltaY 0) still switches the lock target", () => {
    const { km, canvas } = fakeDom();
    const wheel = (deltaX: number, deltaY: number, shiftKey: boolean) =>
      canvas.dispatchEvent(Object.assign(new Event("wheel", { cancelable: true }), { deltaX, deltaY, deltaMode: 0, shiftKey }));
    wheel(120, 0, true);
    expect(km.poll().pressed.lockNext).toBe(true);
    wheel(-120, 0, true);
    expect(km.poll().pressed.lockPrev).toBe(true);
    wheel(120, 0, false); // a real sideways scroll (tilt wheel / trackpad) without Shift does nothing
    const s = km.poll();
    expect([s.pressed.lockNext, s.pressed.lockPrev]).toEqual([false, false]);
  });

  it("the mouse forward side button holds the items deck too", () => {
    const { km, key, mouse } = fakeDom();
    mouse(16); // buttons bit 16 = button 4 (forward)
    key("keydown", "Digit3");
    const s = km.poll();
    expect(s.held.itemDeck).toBe(true);
    expect(new Decks().step(s.held.magicDeck, s.held.itemDeck, [false, false, s.pressed.slot3, false])).toEqual({ deck: "items", slot: 2 });
  });
});

describe("Gamepad deck chords (unchanged)", () => {
  afterEach(() => vi.unstubAllGlobals());

  function pad(pressed: number[]) {
    const buttons = Array.from({ length: 17 }, (_, i) => ({ value: pressed.includes(i) ? 1 : 0, pressed: pressed.includes(i) }));
    vi.stubGlobal("navigator", { getGamepads: () => [{ connected: true, mapping: "standard", buttons, axes: [0, 0, 0, 0] }] });
  }

  it("LT + Y = magic slot 1 (Y is not Reaction then); RT + B = item slot 2; Y alone = Reaction, no slot", () => {
    const g = new Gamepad();
    pad([PAD.LT, PAD.Y]);
    let s = g.poll();
    expect([s.held.magicDeck, s.pressed.slot1, s.held.reaction]).toEqual([true, true, false]);
    expect(new Decks().step(s.held.magicDeck, s.held.itemDeck, [s.pressed.slot1, false, false, false])).toEqual({ deck: "magic", slot: 0 });
    pad([]);
    g.poll();
    pad([PAD.RT, PAD.B]);
    s = g.poll();
    expect([s.held.itemDeck, s.pressed.slot2, s.held.shoot]).toEqual([true, true, false]);
    expect(new Decks().step(s.held.magicDeck, s.held.itemDeck, [false, s.pressed.slot2, false, false])).toEqual({ deck: "items", slot: 1 });
    pad([]);
    g.poll();
    pad([PAD.Y]);
    s = g.poll();
    expect([s.pressed.reaction, s.pressed.slot1, s.held.quickRun]).toEqual([true, false, false]);
  });
});

async function arena(at: [number, number] = [0, -12]) {
  const h = await headlessWorld(1);
  for (const t of h.world.targets) t.kill(1e9);
  h.world.player.place(new Vector3(at[0], 0, at[1]), 0);
  h.idle(2);
  h.world.drainEvents();
  return h;
}

function play(h: H, frames: number, script: unknown[], tweak?: (i: number, inp: InputFrame, w: World) => void) {
  const hub = new InputHub([]);
  hub.setScript(new ScriptInput(parseScript(script)));
  const snaps: Snap[] = [];
  const events: Ev[] = [];
  const vulnerable: boolean[] = [];
  for (let i = 0; i < frames; i++) {
    const inp = hub.sample(0);
    tweak?.(i, inp, h.world);
    h.world.step(inp, 1 / 60);
    snaps.push(h.world.snapshot());
    vulnerable.push(h.world.player.vulnerable);
    for (const e of h.world.drainEvents()) events.push({ ...e, at: i });
  }
  return { snaps, events, vulnerable };
}

const flat = (s: Snap) => Math.hypot(s.player.vel[0], s.player.vel[2]);
const ofType = (r: { events: Ev[] }, t: GameEvent["type"]) => r.events.filter((e) => e.type === t);

describe("Quick Run on Shift (headless World)", () => {
  it("held while moving: Quick Run from the first frame, no roll, no i-frames, full Quick Run speed within a few frames; release = normal run", async () => {
    const h = await arena();
    const r = play(h, 70, [{ at: 0, move: [0, 1], press: ["quickRun"] }, { at: 45, release: ["quickRun"] }]);
    const quick = MOVE.runSpeed * MOBILITY.rushRun;
    // from a standstill the existing Quick Run acceleration is the only ramp
    const ramp = Math.ceil((quick / MOBILITY.rushAccel) * 60) + 1;
    expect(r.snaps[0]!.player.motion).toBe("rush");
    expect(ofType(r, "rush").map((e) => e.at)).toEqual([0]);
    expect(ofType(r, "dodge")).toEqual([]);
    expect(r.snaps.every((s) => !s.player.dodge.active && s.player.motion !== "dodge")).toBe(true);
    expect(r.vulnerable.every(Boolean)).toBe(true);
    expect(flat(r.snaps[ramp]!)).toBeCloseTo(quick, 1);
    expect(r.snaps.slice(1, 45).every((s) => s.player.motion === "rush")).toBe(true);
    // faster than the X route, whose roll alone lasts DODGE.dashFrames before the run
    expect(ramp).toBeLessThan(DODGE.dashFrames + MOBILITY.rushHold + 5);
    expect(r.snaps[50]!.player.motion).toBe("run");
    expect(flat(r.snaps[69]!)).toBeCloseTo(MOVE.runSpeed, 1);
    h.dispose();
  });

  it("from a normal run Shift switches to Quick Run on the same frame", async () => {
    const h = await arena();
    const r = play(h, 50, [{ at: 0, move: [0, 1] }, { at: 30, press: ["quickRun"] }]);
    expect(r.snaps[29]!.player.motion).toBe("run");
    expect(r.snaps[30]!.player.motion).toBe("rush");
    expect(flat(r.snaps[49]!)).toBeCloseTo(MOVE.runSpeed * MOBILITY.rushRun, 1);
    expect(ofType(r, "dodge")).toEqual([]);
    h.dispose();
  });

  it("Shift standing still does nothing (no roll, no run, no event); moving with it held starts Quick Run", async () => {
    const h = await arena();
    const r = play(h, 30, [{ at: 0, press: ["quickRun"] }, { at: 20, move: [1, 0] }]);
    expect(r.snaps.slice(0, 20).every((s) => s.player.motion === "idle" && flat(s) < 0.01)).toBe(true);
    expect(ofType(r, "dodge")).toEqual([]);
    expect(ofType(r, "rush").map((e) => e.at)).toEqual([20]);
    expect(r.snaps[20]!.player.motion).toBe("rush");
    h.dispose();
  });

  it("a jump out of a Shift Quick Run keeps the Quick Run air speed (same rushAir carry as X); no Quick Run starts in the air", async () => {
    const h = await arena();
    const r = play(h, 60, [{ at: 0, move: [0, 1], press: ["quickRun"] }, { at: 25, tap: ["jump"] }]);
    const air = r.snaps.slice(27, 40).filter((s) => !s.player.grounded);
    expect(air.length).toBeGreaterThan(5);
    for (const s of air) expect(flat(s)).toBeCloseTo(MOVE.runSpeed * MOBILITY.rushRun, 1);
    const a = await arena();
    const ra = play(a, 20, [{ at: 0, tap: ["jump"] }, { at: 5, move: [0, 1], press: ["quickRun"] }]);
    expect(ofType(ra, "rush")).toEqual([]);
    expect(ra.snaps.slice(5, 15).every((s) => s.player.motion !== "rush")).toBe(true);
    h.dispose();
    a.dispose();
  });

  it("X is unchanged: a press rolls first, the held roll flows into Quick Run after the dash", async () => {
    const h = await arena();
    const r = play(h, 60, [{ at: 0, move: [0, 1] }, { at: 10, press: ["rush"] }]);
    expect(ofType(r, "dodge").map((e) => e.at)).toEqual([10]);
    expect(ofType(r, "rush").map((e) => e.at)).toEqual([10 + DODGE.dashFrames]);
    expect(r.snaps[12]!.player.motion).toBe("dodge");
    expect(r.vulnerable[12]).toBe(false);
    h.dispose();
  });
});

describe("1-4 cast directly; Tab + 1-4 use items (headless World)", () => {
  it("1 alone casts slot 1 (MP spent, the spell's move); no deck opens", async () => {
    const h = await arena();
    const r = play(h, 10, [{ at: 2, tap: ["slot1"] }]);
    expect(ofType(r, "spell")).toMatchObject([{ actor: PLAYER_ID, spell: "fire", at: 2 }]);
    expect(ofType(r, "deck")).toEqual([]);
    expect(r.snaps[2]!.player.move).toBe(SPELLS.fire.move.id);
    expect(r.snaps[2]!.player.mp).toBeCloseTo(100 - SPELLS.fire.cost, 0);
    expect(r.snaps[2]!.player.deck).toBe(null);
    h.dispose();
  });

  it("MP and the empty-slot rule still apply to a direct cast", async () => {
    const h = await arena();
    h.world.player.mp.value = 5;
    const r = play(h, 6, [{ at: 1, tap: ["slot3"] }]);
    expect(ofType(r, "spell")).toEqual([]);
    expect(ofType(r, "castFail")).toMatchObject([{ reason: "mp", slot: "thunder" }]);
    const e = await arena();
    e.world.setSpellLoadout(["fire", null, "thunder", "heal"]);
    const re = play(e, 6, [{ at: 1, tap: ["slot2"] }]);
    expect(ofType(re, "castFail")).toMatchObject([{ reason: "empty", deck: "magic", index: 1 }]);
    expect(re.snaps.at(-1)!.player.move).toBe(null);
    h.dispose();
    e.dispose();
  });

  it("Tab (itemDeck) + 2 uses the item in slot 2 and casts nothing", async () => {
    const h = await arena();
    const r = play(h, 10, [{ at: 0, press: ["itemDeck"] }, { at: 2, tap: ["slot2"] }, { at: 6, release: ["itemDeck"] }]);
    expect(ofType(r, "item")).toMatchObject([{ item: "ether", at: 2 }]);
    expect(ofType(r, "spell")).toEqual([]);
    expect(r.snaps.at(-1)!.player.items.ether).toBe(ITEMS.ether.start - 1);
    expect(r.snaps[2]!.player.move).toBe(ITEMS.ether.move.id);
    expect(r.snaps[2]!.player.mp).toBe(100);
    h.dispose();
  });

  it("the gamepad route (magicDeck held + slot) still casts", async () => {
    const h = await arena();
    const r = play(h, 8, [{ at: 0, press: ["magicDeck"] }, { at: 2, tap: ["slot2"] }, { at: 4, release: ["magicDeck"] }]);
    expect(ofType(r, "spell")).toMatchObject([{ spell: "ice", at: 2 }]);
    h.dispose();
  });
});

describe("HUD deck (decision 2a)", () => {
  const src = (open: "magic" | "items" | null): HudSource => {
    const deck = freshDeckView();
    deck.open = open;
    return {
      frame: 1,
      player: { hp: 100, hpMax: 100, mp: { value: 30, max: 100 }, deck, combat: freshFighterView(), guns: { view: { gun: "pistols", charge: 0, level: 0 } } },
      targets: [], lock: { target: null, armed: false }, style: { rank: 0, progress: 0 }, surge: { bars: 0, active: false, canActivate: false },
      readout: new Readout(), reaction: { command: null, target: null },
    };
  };
  const ctx = { area: "plaza" as const, layout: "stack" as const, events: [] };

  it("shows the magic deck by default and the items deck (magic folded) while the items key is held", () => {
    const idle = buildHudState(src(null), ctx);
    expect([idle.magic.open, idle.items.open]).toEqual([true, false]);
    const items = buildHudState(src("items"), ctx);
    expect([items.magic.open, items.items.open]).toEqual([false, true]);
    const lt = buildHudState(src("magic"), ctx);
    expect([lt.magic.open, lt.items.open]).toEqual([true, false]);
  });
});
