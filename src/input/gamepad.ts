import { ACTIONS, noActions, type Action } from "./actions";
import { PAD_BINDINGS, PAD_DECK_SLOTS } from "./bindings";
import type { DeviceState, InputSource } from "./source";

const DEADZONE = 0.18;
const LOOK_SPEED = 3.2; // radians per second at full right-stick deflection

/** First connected standard-mapping gamepad. Polled once per sim step. */
export class Gamepad implements InputSource {
  private prevHeld = noActions();
  private lastLookAt = performance.now();

  private pad(): globalThis.Gamepad | null {
    const pads = typeof navigator !== "undefined" && navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of pads) if (p && p.connected && p.mapping === "standard") return p;
    return null;
  }

  poll(): DeviceState {
    const held = noActions();
    const p = this.pad();
    let moveX = 0;
    let moveY = 0;
    if (p) {
      const btn = (i: number) => (p.buttons[i]?.value ?? 0) > 0.5;
      const deck = PAD_BINDINGS.magicDeck!.some(btn) || PAD_BINDINGS.itemDeck!.some(btn);
      for (const a of ACTIONS) {
        const slot = PAD_DECK_SLOTS[a as keyof typeof PAD_DECK_SLOTS];
        if (slot !== undefined) held[a] = deck && btn(slot);
        else if (deck && isFaceAction(a)) held[a] = false; // face buttons are deck slots while a deck is held
        else held[a] = (PAD_BINDINGS[a] ?? []).some(btn);
      }
      [moveX, moveY] = stick(p.axes[0] ?? 0, -(p.axes[1] ?? 0));
    }
    const pressed = noActions();
    for (const a of ACTIONS) pressed[a] = held[a] && !this.prevHeld[a];
    this.prevHeld = held;
    return { held, pressed, moveX, moveY };
  }

  consumeLook(): { dx: number; dy: number } {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.lastLookAt) / 1000);
    this.lastLookAt = now;
    const p = this.pad();
    if (!p) return { dx: 0, dy: 0 };
    const [x, y] = stick(p.axes[2] ?? 0, p.axes[3] ?? 0);
    return { dx: x * LOOK_SPEED * dt, dy: y * LOOK_SPEED * dt };
  }
}

function isFaceAction(a: Action): boolean {
  return a === "attack" || a === "jump" || a === "shoot" || a === "reaction";
}

/** Radial deadzone with rescale so small stick drift never moves the hero. */
function stick(x: number, y: number): [number, number] {
  const len = Math.hypot(x, y);
  if (len < DEADZONE) return [0, 0];
  const k = Math.min(1, (len - DEADZONE) / (1 - DEADZONE)) / len;
  return [x * k, y * k];
}
