import { ACTIONS, emptyFrame, type InputFrame } from "./actions";
import type { InputSource } from "./source";

/**
 * Merges all active devices into one InputFrame per sim step. When a script is attached
 * (tests, captures), live devices are ignored so runs stay reproducible.
 */
export class InputHub {
  private script: InputSource | null = null;

  constructor(private readonly devices: InputSource[]) {}

  setScript(source: InputSource | null): void {
    this.script = source;
  }

  get scripted(): boolean {
    return this.script !== null;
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

  /** Camera look deltas (view only). Scripted runs keep the camera where the script put it. */
  consumeLook(): { dx: number; dy: number } {
    let dx = 0;
    let dy = 0;
    for (const src of this.devices) {
      const l = src.consumeLook();
      if (!this.script) { dx += l.dx; dy += l.dy; }
    }
    return { dx, dy };
  }
}
