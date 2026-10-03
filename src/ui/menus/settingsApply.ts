/**
 * Settings menu logic as plain functions (no DOM, no Babylon): the slider scales shown to the player,
 * and `applySettings`, which validates a change, writes it into the live Settings object the view reads
 * (shake, sparks, health layout) and pushes the rest into audio, the sim (hitstop, the two difficulties) and input.
 */
import { DEFAULT_SETTINGS, sanitizeSettings, type Settings } from "../../core/settings";

/** Everything a settings change reaches. The game passes the real objects; tests pass spies. */
export interface SettingsTargets {
  sfx: { setVolume(master: number, sfx: number): void };
  world: { setHitstop(frames: number): void; setDifficulty(d: { ai?: unknown; damage?: unknown }): void };
  input: { setLookSettings(sensitivity: number, invertY: boolean): void };
  /** Hitstop ms -> whole sim frames (the sim's own conversion, sim/world hitstopFramesFromMs). */
  hitstopFrames(ms: number): number;
}

/**
 * Merges `change` into `live` (the object the view keeps reading), re-validated, then applies every
 * setting to its system. Returns `live`. Unknown keys and out-of-range values never get through.
 */
export function applySettings(live: Settings, change: Partial<Settings>, t: SettingsTargets): Settings {
  const next = sanitizeSettings({ ...live, ...change });
  Object.assign(live, next);
  t.sfx.setVolume(next.masterVolume, next.sfxVolume);
  t.world.setHitstop(t.hitstopFrames(next.hitstopMs));
  t.world.setDifficulty({ ai: next.aiDifficulty, damage: next.damageDifficulty });
  t.input.setLookSettings(next.mouseSensitivity, next.invertY);
  return live;
}

/**
 * Settings pinned for this page load only (`?ai=` / `?damage=`, `__game.enemyAi()` / `__game.damage()`): the live
 * value plays, the saved one stays in storage until the player picks a value for that key in the menu.
 */
export class PinnedSettings {
  private readonly keys = new Set<keyof Settings>();

  constructor(private saved: Settings) {}

  /** Plays `value` for `key` this page load without saving it (writes it into `live`). */
  pin<K extends keyof Settings>(live: Settings, key: K, value: Settings[K]): void {
    live[key] = value;
    this.keys.add(key);
  }

  has(key: keyof Settings): boolean {
    return this.keys.has(key);
  }

  /**
   * After the player changed `changed` keys (menu / Restore defaults): those are his now, no longer pinned. Returns
   * what goes to storage: the live settings with every still-pinned key at its saved value.
   */
  toStore(live: Settings, changed: readonly (keyof Settings)[]): Settings {
    for (const k of changed) this.keys.delete(k);
    const out: Settings = { ...live };
    for (const k of this.keys) (out as unknown as Record<string, unknown>)[k] = this.saved[k];
    this.saved = sanitizeSettings(out);
    return this.saved;
  }
}

/** Back to the defaults (Restore defaults), applied like any other change. */
export function restoreDefaults(live: Settings, t: SettingsTargets): Settings {
  return applySettings(live, { ...DEFAULT_SETTINGS }, t);
}

/** A numeric setting as a slider: the stored value, its steps and how it reads. */
export interface SliderSpec {
  key: "shake" | "sparks" | "hitstopMs" | "masterVolume" | "sfxVolume" | "mouseSensitivity";
  label: string;
  help: string;
  min: number;
  max: number;
  step: number;
  /** Reference value drawn as a tick (the "normal" feel), or null. */
  ref: number | null;
  format(v: number): string;
}

const pct = (v: number): string => `${Math.round(v * 100)}%`;
const FRAME_MS = 1000 / 60;

export const SLIDERS: Record<SliderSpec["key"], SliderSpec> = {
  mouseSensitivity: { key: "mouseSensitivity", label: "Mouse sensitivity", help: "Camera speed for the mouse and the right stick.", min: 0.2, max: 3, step: 0.1, ref: 1, format: (v) => `${v.toFixed(1)}×` },
  shake: { key: "shake", label: "Screen shake", help: "Camera shake on heavy hits. 100% is the reference feel; 0% turns it off.", min: 0, max: 2, step: 0.1, ref: 1, format: pct },
  sparks: { key: "sparks", label: "Hit sparks", help: "How many sparks and streaks a hit throws.", min: 0, max: 2, step: 0.1, ref: 1, format: pct },
  hitstopMs: {
    key: "hitstopMs", label: "Hitstop", help: "Freeze on every hit. 0 keeps combos flowing; a few frames add weight.",
    min: 0, max: 7 * FRAME_MS, step: FRAME_MS, ref: null,
    format: (v) => {
      const f = Math.round(v / FRAME_MS);
      return f === 0 ? "Off" : `${Math.round(v)} ms`;
    },
  },
  masterVolume: { key: "masterVolume", label: "Master volume", help: "Everything the game plays.", min: 0, max: 1, step: 0.05, ref: null, format: pct },
  sfxVolume: { key: "sfxVolume", label: "Sound effects", help: "Hits, swings, spells and footsteps.", min: 0, max: 1, step: 0.05, ref: null, format: pct },
};

/** One slider step up or down, snapped to the step grid and clamped. */
export function stepSlider(spec: SliderSpec, value: number, dir: number): number {
  const n = Math.round((value - spec.min) / spec.step) + Math.sign(dir);
  return snapSlider(spec, spec.min + n * spec.step);
}

/** Snaps any value onto the step grid inside [min, max] (pointer drags, stored values). */
export function snapSlider(spec: SliderSpec, value: number): number {
  const v = Number.isFinite(value) ? value : spec.min;
  const n = Math.round((Math.min(spec.max, Math.max(spec.min, v)) - spec.min) / spec.step);
  return Math.round((spec.min + n * spec.step) * 1000) / 1000;
}

/** 0..1 position of a value on the slider track. */
export function sliderFraction(spec: SliderSpec, value: number): number {
  return Math.min(1, Math.max(0, (value - spec.min) / (spec.max - spec.min)));
}
