import { ACTIONS, noActions } from "./actions";
import { PAD_BINDINGS, PAD_DECK_SLOTS, PAD_FLICK } from "./bindings";
import type { DeviceState, InputSource } from "./source";

const DEADZONE = 0.18;
const LOOK_SPEED = 3.2; // radians per second at full right-stick deflection

/**
 * Right-stick flick for lock-on switching (round 8): pushing the stick past `flick` sideways fires once
 * (+1 right / -1 left); it re-arms only after the stick comes back under `rearm`, so holding it does not
 * repeat. The world only acts on it while locked on.
 */
export class StickFlick {
  private armed = true;

  step(x: number): 1 | -1 | 0 {
    const a = Math.abs(x);
    if (!this.armed) {
      if (a < PAD_FLICK.rearm) this.armed = true;
      return 0;
    }
    if (a < PAD_FLICK.flick) return 0;
    this.armed = false;
    return x > 0 ? 1 : -1;
  }
}

/** First connected standard-mapping gamepad. Polled once per sim step. */
export class Gamepad implements InputSource {
  private prevHeld = noActions();
  /** Face buttons held now -> pressed as a deck slot (true) or as their own action (false). */
  private readonly asSlot = new Map<number, boolean>();
  private lastLookAt = performance.now();
  private readonly flick = new StickFlick();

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
      // face buttons pressed while a deck trigger is held are deck slots, and stay what they were until released:
      // letting go of the trigger first is no attack / jump, pulling it with a button held casts nothing
      const deck = PAD_BINDINGS.magicDeck!.some(btn) || PAD_BINDINGS.itemDeck!.some(btn);
      for (const i of Object.values(PAD_DECK_SLOTS)) {
        if (!btn(i)) this.asSlot.delete(i);
        else if (!this.asSlot.has(i)) this.asSlot.set(i, deck);
      }
      for (const a of ACTIONS) {
        const slot = PAD_DECK_SLOTS[a as keyof typeof PAD_DECK_SLOTS];
        if (slot !== undefined) held[a] = this.asSlot.get(slot) === true;
        else held[a] = (PAD_BINDINGS[a] ?? []).some((i) => btn(i) && this.asSlot.get(i) !== true);
      }
      [moveX, moveY] = stick(p.axes[0] ?? 0, -(p.axes[1] ?? 0));
    } else {
      this.asSlot.clear();
    }
    const pressed = noActions();
    for (const a of ACTIONS) pressed[a] = held[a] && !this.prevHeld[a];
    this.prevHeld = held;
    if (p) {
      const f = this.flick.step(p.axes[2] ?? 0);
      if (f > 0) pressed.lockNext = true;
      else if (f < 0) pressed.lockPrev = true;
    }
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

/** Radial deadzone with rescale so small stick drift never moves the hero. */
function stick(x: number, y: number): [number, number] {
  const len = Math.hypot(x, y);
  if (len < DEADZONE) return [0, 0];
  const k = Math.min(1, (len - DEADZONE) / (1 - DEADZONE)) / len;
  return [x * k, y * k];
}
