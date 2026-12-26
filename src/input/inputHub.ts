import { ACTIONS, emptyFrame, type InputFrame } from "./actions";
import type { InputSource } from "./source";

/** Player look settings (settings menu): one sensitivity for mouse and right stick, and invert Y. */
export interface LookSettings {
  /** Multiplier on the devices' base look speed, 0.2..3. */
  sensitivity: number;
  invertY: boolean;
}

export const LOOK_SENSITIVITY_RANGE = { min: 0.2, max: 3 } as const;

/** Validated look settings: sensitivity clamped to its range (non-finite -> 1), invertY strictly boolean. */
export function lookSettings(sensitivity: unknown, invertY: unknown): LookSettings {
  const s = typeof sensitivity === "number" && Number.isFinite(sensitivity) ? sensitivity : 1;
  return { sensitivity: Math.min(LOOK_SENSITIVITY_RANGE.max, Math.max(LOOK_SENSITIVITY_RANGE.min, s)), invertY: invertY === true };
}

/** Applies sensitivity and invert Y to a raw look delta (radians). */
export function applyLook(d: { dx: number; dy: number }, s: LookSettings): { dx: number; dy: number } {
  return { dx: d.dx * s.sensitivity || 0, dy: d.dy * s.sensitivity * (s.invertY ? -1 : 1) || 0 }; // `|| 0`: no -0
}

/**
 * Merges all active devices into one InputFrame per sim step. When a script is attached
 * (tests, captures), live devices are ignored so runs stay reproducible.
 */
export class InputHub {
  private script: InputSource | null = null;
  private look: LookSettings = { sensitivity: 1, invertY: false };

  constructor(private readonly devices: InputSource[]) {}

  /** Settings menu: look sensitivity (mouse and right stick) and invert Y; applies from the next frame. */
  setLookSettings(sensitivity: number, invertY: boolean): void {
    this.look = lookSettings(sensitivity, invertY);
  }

  get lookSettings(): Readonly<LookSettings> {
    return this.look;
  }

  setScript(source: InputSource | null): void {
    this.script = source;
  }

  get scripted(): boolean {
    return this.script !== null;
  }

  /**
   * Forgets what the live devices collected since the last sample: presses and mouse look made while the game was
   * not looking (a scene switch). Keys and buttons still held stay held; a running script is not touched.
   */
  flush(): void {
    for (const src of this.devices) {
      src.poll();
      src.consumeLook();
    }
  }

  sample(cameraYaw: number): InputFrame {
    const frame = emptyFrame(cameraYaw);
    const sources = this.script ? [this.script] : this.devices;
    for (const src of sources) {
      const s = src.poll();
      for (const a of ACTIONS) {
        frame.held[a] ||= s.held[a];
        frame.pressed[a] ||= s.pressed[a];
      }
      // Largest stick wins so keyboard and gamepad don't add up to super-speed.
      if (Math.hypot(s.moveX, s.moveY) > Math.hypot(frame.moveX, frame.moveY)) {
        frame.moveX = s.moveX;
        frame.moveY = s.moveY;
      }
    }
    const len = Math.hypot(frame.moveX, frame.moveY);
    if (len > 1) { frame.moveX /= len; frame.moveY /= len; }
    return frame;
  }

  /** Camera look deltas (view only), after sensitivity / invert Y. Scripted runs keep the camera where the script put it. */
  consumeLook(): { dx: number; dy: number } {
    let dx = 0;
    let dy = 0;
    for (const src of this.devices) {
      const l = src.consumeLook();
      if (!this.script) { dx += l.dx; dy += l.dy; }
    }
    return applyLook({ dx, dy }, this.look);
  }
}
