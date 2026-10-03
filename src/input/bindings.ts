import type { Action } from "./actions";

/**
 * Default keyboard + mouse bindings.
 * Browser-reserved chords shape these choices: Ctrl+W / Ctrl+T / Ctrl+1-8 and Alt+F cannot be
 * blocked by a page outside fullscreen, so Ctrl and Alt are never used as hold modifiers
 * (holding Ctrl while pressing W to move would close the tab).
 */
export type Binding = { kind: "key"; code: string } | { kind: "mouse"; button: number };

const key = (code: string): Binding => ({ kind: "key", code });
const mouse = (button: number): Binding => ({ kind: "mouse", button });

export const DEFAULT_BINDINGS: Record<Action, Binding[]> = {
  attack: [mouse(0)],
  heavy: [mouse(2)],
  lock: [key("KeyG")],
  shoot: [mouse(1), key("KeyV")],
  jump: [key("Space")],
  guard: [key("KeyC"), mouse(3)],
  swapPrev: [],
  swapNext: [key("KeyQ")],
  gunNext: [key("KeyR")],
  surge: [key("KeyF")],
  reaction: [key("KeyE")],
  /** Decision 2a: no keyboard magic modifier; 1-4 alone cast the magic deck (the gamepad keeps LT). */
  magicDeck: [],
  /** Held + 1-4 = the item in that slot (mouse 4 = the forward side button). */
  itemDeck: [key("Tab"), mouse(4)],
  slot1: [key("Digit1")],
  slot2: [key("Digit2")],
  slot3: [key("Digit3")],
  slot4: [key("Digit4")],
  pause: [key("Escape")],
  lockNext: [],
  lockPrev: [],
  rush: [key("KeyX")],
  /**
   * Decision 2a: left Shift held while moving = Quick Run with no dodge roll first. Left only: with both
   * Shifts held Windows drops the first keyup (Quick Run would stick), and holding right Shift 8 s opens
   * Windows' Filter Keys prompt.
   */
  quickRun: [key("ShiftLeft")],
};

/** Mouse wheel actions (not buttons: each notch is a press). +1 = wheel down, -1 = wheel up. */
export const WHEEL_BINDINGS: Partial<Record<Action, 1 | -1>> = {
  lockNext: 1,
  lockPrev: -1,
};

/** Right-stick flick while locked: past `flick` sideways fires lockNext (right) / lockPrev (left); re-arms under `rearm`. */
export const PAD_FLICK = { flick: 0.75, rearm: 0.3 } as const;

export const MOVE_KEYS = {
  forward: ["KeyW", "ArrowUp"],
  back: ["KeyS", "ArrowDown"],
  left: ["KeyA", "ArrowLeft"],
  right: ["KeyD", "ArrowRight"],
} as const;

/** Standard-mapping gamepad buttons (https://w3c.github.io/gamepad/#remapping). */
export const PAD = {
  A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, BACK: 8, START: 9, L3: 10, R3: 11,
  UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15,
} as const;

/** Gamepad layout: face buttons become deck slots (Y, B, X, A = 1-4, KH order) while a deck trigger is held. */
export const PAD_BINDINGS: Partial<Record<Action, number[]>> = {
  attack: [PAD.X],
  jump: [PAD.A],
  shoot: [PAD.B],
  reaction: [PAD.Y],
  heavy: [PAD.RB],
  lock: [PAD.R3],
  guard: [PAD.LB],
  magicDeck: [PAD.LT],
  itemDeck: [PAD.RT],
  swapPrev: [PAD.LEFT],
  swapNext: [PAD.RIGHT],
  gunNext: [PAD.DOWN],
  surge: [PAD.UP],
  /** Left stick click (round 8); Surge moved to D-pad up only. Held = the roll into Quick Run (no separate quickRun button). */
  rush: [PAD.L3],
  pause: [PAD.START],
};

export const PAD_DECK_SLOTS: Record<"slot1" | "slot2" | "slot3" | "slot4", number> = {
  slot1: PAD.Y,
  slot2: PAD.B,
  slot3: PAD.X,
  slot4: PAD.A,
};
