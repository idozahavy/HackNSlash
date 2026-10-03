/**
 * Everything the player can do, independent of device. Keyboard/mouse, gamepad and
 * scripted test input all produce the same InputFrame once per simulation step.
 */
export const ACTIONS = [
  "attack",
  /** Heavy attack (round 9): its own strings and light/heavy mixes; guard + heavy = burst escape. */
  "heavy",
  "lock",
  "jump",
  "shoot",
  "guard",
  /** Melee weapon cycle (Q). swapPrev is the reverse cycle (gamepad d-pad left). */
  "swapNext",
  "swapPrev",
  /** Gun cycle (R, round 9). */
  "gunNext",
  "surge",
  "reaction",
  /**
   * Deck modifiers, held. Magic: gamepad LT only (decision 2a: on the keyboard 1-4 alone cast the magic
   * deck). Items: Tab / mouse forward side button / RT; a slot pressed with it held uses the item.
   */
  "magicDeck",
  "itemDeck",
  "slot1",
  "slot2",
  "slot3",
  "slot4",
  "pause",
  /** Lock-on switching (mouse wheel down / up, right-stick flick right / left); only acts while locked. */
  "lockNext",
  "lockPrev",
  /** Rush (X / L3): tap = dodge roll; hold while moving on the ground = the roll flows into Quick Run. */
  "rush",
  /** Quick Run (keyboard: left Shift, decision 2a): held while moving on the ground = Quick Run at once, no roll first. */
  "quickRun",
] as const;

export type Action = (typeof ACTIONS)[number];

export type ActionFlags = Record<Action, boolean>;

export function noActions(): ActionFlags {
  return Object.fromEntries(ACTIONS.map((a) => [a, false])) as ActionFlags;
}

export interface InputFrame {
  /** Movement stick, x = right, y = forward, length <= 1. Relative to the camera. */
  moveX: number;
  moveY: number;
  /** Camera yaw in radians at sampling time; movement is interpreted relative to it. */
  cameraYaw: number;
  /** Actions currently held down. */
  held: ActionFlags;
  /** Actions that went down since the previous step (edge), so quick taps are never lost. */
  pressed: ActionFlags;
}

export function emptyFrame(cameraYaw = 0): InputFrame {
  return { moveX: 0, moveY: 0, cameraYaw, held: noActions(), pressed: noActions() };
}
