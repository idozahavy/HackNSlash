/**
 * Player settings (decisions: shake 150% default, spark density adjustable, Stack or Cells health HUD,
 * 0 ms hitstop default). Persisted in localStorage; every stored value is re-validated on load because
 * storage can hold anything (older versions, hand edits).
 */
export interface Settings {
  /** Screen shake multiplier, 0..2 (1.5 = 150%). */
  shake: number;
  /** Hit spark density multiplier, 0..2. */
  sparks: number;
  /** Hitstop per hit in ms, 0..120. */
  hitstopMs: number;
  healthLayout: "stack" | "cells";
  masterVolume: number;
  sfxVolume: number;
  /** Mouse look multiplier, 0.2..3. */
  mouseSensitivity: number;
  invertY: boolean;
}

export const DEFAULT_SETTINGS: Readonly<Settings> = {
  shake: 1.5,
  sparks: 1,
  hitstopMs: 0,
  healthLayout: "stack",
  masterVolume: 0.8,
  sfxVolume: 1,
  mouseSensitivity: 1,
  invertY: false,
};

const KEY = "hacknslash.settings.v1";

type Rule = { min: number; max: number } | { oneOf: readonly string[] } | "bool";
const RULES: Record<keyof Settings, Rule> = {
  shake: { min: 0, max: 2 },
  sparks: { min: 0, max: 2 },
  hitstopMs: { min: 0, max: 120 },
  healthLayout: { oneOf: ["stack", "cells"] },
  masterVolume: { min: 0, max: 1 },
  sfxVolume: { min: 0, max: 1 },
  mouseSensitivity: { min: 0.2, max: 3 },
  invertY: "bool",
};

/** Keeps only known keys with valid values; everything else falls back to the default. */
export function sanitizeSettings(raw: unknown): Settings {
  const out: Settings = { ...DEFAULT_SETTINGS };
  if (typeof raw !== "object" || raw === null) return out;
  const src = raw as Record<string, unknown>;
  for (const key of Object.keys(RULES) as (keyof Settings)[]) {
    const v = src[key];
    const rule = RULES[key];
    if (rule === "bool") {
      if (typeof v === "boolean") (out as unknown as Record<string, unknown>)[key] = v;
    } else if ("oneOf" in rule) {
      if (typeof v === "string" && rule.oneOf.includes(v)) (out as unknown as Record<string, unknown>)[key] = v;
    } else if (typeof v === "number" && Number.isFinite(v)) {
      (out as unknown as Record<string, unknown>)[key] = Math.min(rule.max, Math.max(rule.min, v));
    }
  }
  return out;
}

export function loadSettings(storage: Pick<Storage, "getItem"> | null = safeStorage()): Settings {
  try {
    const text = storage?.getItem(KEY);
    return sanitizeSettings(text ? JSON.parse(text) : null);
  } catch {
    return { ...DEFAULT_SETTINGS }; // corrupt JSON or blocked storage: play with defaults
  }
}

export function saveSettings(s: Settings, storage: Pick<Storage, "setItem"> | null = safeStorage()): void {
  try {
    storage?.setItem(KEY, JSON.stringify(sanitizeSettings(s)));
  } catch {
    // storage full or blocked (private mode): settings stay for this session only
  }
}

function safeStorage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}
