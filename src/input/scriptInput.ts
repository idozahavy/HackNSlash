import { ACTIONS, noActions, type Action } from "./actions";
import type { DeviceState, InputSource } from "./source";

/**
 * Scripted input for tests, captures and playtests. A script is a list of steps applied at
 * sim frames, e.g. [{ at: 0, move: [0, 1] }, { at: 30, press: ["attack"] }, { at: 32, release: ["attack"] }].
 * `tap` presses for exactly one frame.
 */
export interface ScriptStep {
  at: number;
  press?: Action[];
  release?: Action[];
  tap?: Action[];
  move?: [number, number];
}

const MAX_STEPS = 10_000;
const MAX_FRAME = 60 * 60 * 30; // 30 minutes of sim

/** Validates untrusted script JSON (it can come from a URL parameter or the debug console). */
export function parseScript(raw: unknown): ScriptStep[] {
  if (!Array.isArray(raw)) throw new Error("script must be an array of steps");
  if (raw.length > MAX_STEPS) throw new Error(`script too long (max ${MAX_STEPS} steps)`);
  const valid = new Set<string>(ACTIONS);
  const actions = (v: unknown, field: string): Action[] | undefined => {
    if (v === undefined) return undefined;
    if (!Array.isArray(v) || !v.every((a) => typeof a === "string" && valid.has(a))) throw new Error(`${field}: unknown action in ${JSON.stringify(v)}`);
    return v as Action[];
  };
  return raw.map((s, i) => {
    if (typeof s !== "object" || s === null) throw new Error(`step ${i} is not an object`);
    const o = s as Record<string, unknown>;
    const at = o.at;
    if (typeof at !== "number" || !Number.isInteger(at) || at < 0 || at > MAX_FRAME) throw new Error(`step ${i}: "at" must be a frame number 0..${MAX_FRAME}`);
    let move: [number, number] | undefined;
    if (o.move !== undefined) {
      const m = o.move;
      if (!Array.isArray(m) || m.length !== 2 || !m.every((n) => typeof n === "number" && Number.isFinite(n))) throw new Error(`step ${i}: move must be [x, y]`);
      move = [Math.max(-1, Math.min(1, m[0] as number)), Math.max(-1, Math.min(1, m[1] as number))];
    }
    return { at, press: actions(o.press, "press"), release: actions(o.release, "release"), tap: actions(o.tap, "tap"), move };
  }).sort((a, b) => a.at - b.at);
}

export class ScriptInput implements InputSource {
  private frame = 0;
  private cursor = 0;
  private held = noActions();
  private tapped: Action[] = [];
  private move: [number, number] = [0, 0];

  constructor(private readonly steps: ScriptStep[]) {}

  get done(): boolean {
    return this.cursor >= this.steps.length && this.tapped.length === 0;
  }

  poll(): DeviceState {
    for (const a of this.tapped) this.held[a] = false;
    this.tapped = [];
    const pressed = noActions();
    while (this.cursor < this.steps.length && this.steps[this.cursor]!.at <= this.frame) {
      const s = this.steps[this.cursor++]!;
      for (const a of s.press ?? []) { if (!this.held[a]) pressed[a] = true; this.held[a] = true; }
      for (const a of s.release ?? []) this.held[a] = false;
      for (const a of s.tap ?? []) { pressed[a] = true; this.held[a] = true; this.tapped.push(a); }
      if (s.move) this.move = s.move;
    }
    this.frame++;
    return { held: { ...this.held }, pressed, moveX: this.move[0], moveY: this.move[1] };
  }

  consumeLook(): { dx: number; dy: number } {
    return { dx: 0, dy: 0 };
  }
}
