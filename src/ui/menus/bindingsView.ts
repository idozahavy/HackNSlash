/**
 * The read-only binding list of the Controls tab, built from src/input/bindings.ts so it can never
 * drift from what the game reads. Pure data: labels for keyboard / mouse chips and gamepad chips.
 */
import type { Action } from "../../input/actions";
import { DEFAULT_BINDINGS, MOVE_KEYS, PAD, PAD_BINDINGS, PAD_DECK_SLOTS, WHEEL_BINDINGS, type Binding } from "../../input/bindings";

/** One chip: its label and shape (key = cut chip, pad = face-button octagon, bump = shoulder / trigger). */
export interface ChipView {
  label: string;
  shape: "key" | "pad" | "bump";
  /** Face buttons: position on the pad (0 top, 1 left, 2 right, 3 bottom) for the dot map. */
  pos?: number;
  /** Bumpers / triggers: which side's shoulder is cut. */
  side?: "l" | "r";
}

export interface BindingRow {
  id: string;
  label: string;
  keys: ChipView[];
  pad: ChipView[];
  /** Chips that must be held first (the items deck key, the deck triggers). */
  keyHold?: ChipView[];
  padHold?: ChipView[];
}

const ACTION_LABELS: Record<Action, string> = {
  attack: "Attack", heavy: "Heavy attack (guard + heavy: burst escape)", lock: "Lock on / off", lockNext: "Next target (while locked)", lockPrev: "Previous target (while locked)",
  rush: "Tap: dodge / Hold: dodge into Quick Run", quickRun: "Quick Run (hold while moving)", shoot: "Shoot (hold: auto fire)", jump: "Jump", guard: "Guard",
  swapPrev: "Previous melee weapon", swapNext: "Next melee weapon", gunNext: "Next gun", surge: "Trigger Surge", reaction: "Reaction command",
  magicDeck: "Magic deck (gamepad: hold)", itemDeck: "Items deck (hold)",
  slot1: "Spell 1", slot2: "Spell 2", slot3: "Spell 3", slot4: "Spell 4", pause: "Pause",
};

/** Display order: movement first, then the order a new player needs them. */
const ORDER: readonly Action[] = ["attack", "heavy", "jump", "lock", "lockNext", "lockPrev", "rush", "quickRun", "guard", "shoot", "swapNext", "swapPrev", "gunNext", "magicDeck", "itemDeck", "slot1", "slot2", "slot3", "slot4", "reaction", "surge", "pause"];

const MOUSE: Record<number, string> = { 0: "LMB", 1: "MMB", 2: "RMB", 3: "Mouse 4", 4: "Mouse 5" };

export function keyLabel(code: string): string {
  if (code.startsWith("Key")) return code.slice(3);
  if (code.startsWith("Digit")) return code.slice(5);
  const named: Record<string, string> = {
    Space: "Space", Escape: "Esc", Tab: "Tab", ShiftLeft: "Shift", ShiftRight: "Shift",
    ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→",
  };
  return named[code] ?? code;
}

/** Wheel notches and stick flicks are not bindings of their own kind; they read as chips like keys. */
const WHEEL_LABEL: Record<1 | -1, string> = { 1: "Wheel ↓", [-1]: "Wheel ↑" };
const FLICK_LABEL: Partial<Record<Action, string>> = { lockNext: "R-stick flick →", lockPrev: "R-stick flick ←" };

function bindingChip(b: Binding): ChipView {
  return { label: b.kind === "key" ? keyLabel(b.code) : (MOUSE[b.button] ?? `Mouse ${b.button + 1}`), shape: "key" };
}

const PAD_NAMES = Object.fromEntries(Object.entries(PAD).map(([k, v]) => [v, k])) as Record<number, keyof typeof PAD>;
const FACE_POS: Partial<Record<keyof typeof PAD, number>> = { Y: 0, X: 1, B: 2, A: 3 };
const DPAD: Partial<Record<keyof typeof PAD, string>> = { UP: "D-pad ↑", DOWN: "D-pad ↓", LEFT: "D-pad ←", RIGHT: "D-pad →" };

export function padChip(button: number): ChipView {
  const name = PAD_NAMES[button];
  if (!name) return { label: `B${button}`, shape: "key" };
  const pos = FACE_POS[name];
  if (pos !== undefined) return { label: name, shape: "pad", pos };
  if (name === "LB" || name === "LT") return { label: name, shape: "bump", side: "l" };
  if (name === "RB" || name === "RT") return { label: name, shape: "bump", side: "r" };
  if (name === "START") return { label: "Start", shape: "key" };
  if (name === "BACK") return { label: "Select", shape: "key" };
  if (name === "L3" || name === "R3") return { label: name === "L3" ? "L-stick click" : "R-stick click", shape: "key" };
  return { label: DPAD[name] ?? name, shape: "key" };
}

/**
 * Every row of the list: Move and Camera first, then each action. Each deck slot gives two rows (decision 2a):
 * "Spell n" (keyboard: the number alone; gamepad: LT + face button) and "Item n" (Tab + the number; RT + face button).
 */
export function bindingRows(): BindingRow[] {
  const rows: BindingRow[] = [
    { id: "move", label: "Move", keys: [...MOVE_KEYS.forward.slice(0, 1), ...MOVE_KEYS.left.slice(0, 1), ...MOVE_KEYS.back.slice(0, 1), ...MOVE_KEYS.right.slice(0, 1)].map((c) => ({ label: keyLabel(c), shape: "key" as const })), pad: [{ label: "Left stick", shape: "key" }] },
    { id: "camera", label: "Camera", keys: [{ label: "Mouse", shape: "key" }], pad: [{ label: "Right stick", shape: "key" }] },
  ];
  const hold = (keys: readonly Binding[], pad: readonly number[] = []) => ({
    ...(keys.length ? { keyHold: keys.map(bindingChip) } : {}),
    ...(pad.length ? { padHold: pad.map(padChip) } : {}),
  });
  const spellHold = hold(DEFAULT_BINDINGS.magicDeck, PAD_BINDINGS.magicDeck);
  const itemHold = hold(DEFAULT_BINDINGS.itemDeck.slice(0, 1), PAD_BINDINGS.itemDeck);
  const itemRows: BindingRow[] = [];
  for (const a of ORDER) {
    const slot = PAD_DECK_SLOTS[a as keyof typeof PAD_DECK_SLOTS];
    // one chip per label (Shift Left and Shift Right both read "Shift")
    const keys = [...DEFAULT_BINDINGS[a].map(bindingChip), ...(WHEEL_BINDINGS[a] ? [{ label: WHEEL_LABEL[WHEEL_BINDINGS[a]], shape: "key" as const }] : [])]
      .filter((c, i, all) => all.findIndex((x) => x.label === c.label) === i);
    if (slot === undefined) {
      rows.push({ id: a, label: ACTION_LABELS[a], keys, pad: [...(PAD_BINDINGS[a] ?? []).map(padChip), ...(FLICK_LABEL[a] ? [{ label: FLICK_LABEL[a], shape: "key" as const }] : [])] });
      continue;
    }
    rows.push({ id: a, label: ACTION_LABELS[a], keys, pad: [padChip(slot)], ...spellHold });
    itemRows.push({ id: `item${a.slice(4)}`, label: `Item ${a.slice(4)}`, keys, pad: [padChip(slot)], ...itemHold });
  }
  // the item rows follow the last spell row
  const lastSpell = rows.reduce((at, r, i) => (PAD_DECK_SLOTS[r.id as keyof typeof PAD_DECK_SLOTS] !== undefined ? i : at), rows.length - 1);
  rows.splice(lastSpell + 1, 0, ...itemRows);
  return rows;
}
