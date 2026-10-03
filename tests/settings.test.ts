import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, loadSettings, sanitizeSettings, saveSettings } from "../src/core/settings";

describe("settings", () => {
  it("defaults match the decisions (150% shake, 0 ms hitstop, stack HUD)", () => {
    expect(DEFAULT_SETTINGS.shake).toBe(1.5);
    expect(DEFAULT_SETTINGS.hitstopMs).toBe(0);
    expect(DEFAULT_SETTINGS.healthLayout).toBe("stack");
  });

  it("drops unknown keys, wrong types and bad enum values; clamps numbers", () => {
    const s = sanitizeSettings({ shake: 99, sparks: "lots", healthLayout: "pie", invertY: 1, evil: "x", masterVolume: -3, mouseSensitivity: Number.NaN });
    expect(s).toEqual({ ...DEFAULT_SETTINGS, shake: 2, masterVolume: 0 });
    expect("evil" in s).toBe(false);
  });

  it("survives corrupt or missing storage", () => {
    expect(loadSettings({ getItem: () => "{not json" })).toEqual(DEFAULT_SETTINGS);
    expect(loadSettings({ getItem: () => null })).toEqual(DEFAULT_SETTINGS);
    expect(loadSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(loadSettings({ getItem: () => { throw new Error("blocked"); } })).toEqual(DEFAULT_SETTINGS);
  });

  it("Enemy AI and Damage difficulty: Normal by default, easy / normal / hard only (round 12)", () => {
    expect(DEFAULT_SETTINGS).toMatchObject({ aiDifficulty: "normal", damageDifficulty: "normal" });
    expect(sanitizeSettings({ aiDifficulty: "easy", damageDifficulty: "hard" })).toMatchObject({ aiDifficulty: "easy", damageDifficulty: "hard" });
    for (const bad of ["Easy", "insane", "", 1, null, true, {}]) {
      expect(sanitizeSettings({ aiDifficulty: bad, damageDifficulty: bad })).toMatchObject({ aiDifficulty: "normal", damageDifficulty: "normal" });
    }
    let stored = "";
    saveSettings({ ...DEFAULT_SETTINGS, aiDifficulty: "hard", damageDifficulty: "easy" }, { setItem: (_k, v) => { stored = v; } });
    expect(loadSettings({ getItem: () => stored })).toMatchObject({ aiDifficulty: "hard", damageDifficulty: "easy" });
    // an older save without the keys plays on Normal / Normal
    expect(loadSettings({ getItem: () => JSON.stringify({ shake: 1 }) })).toMatchObject({ shake: 1, aiDifficulty: "normal", damageDifficulty: "normal" });
  });

  it("round-trips through storage", () => {
    let stored = "";
    saveSettings({ ...DEFAULT_SETTINGS, healthLayout: "cells", shake: 0.5 }, { setItem: (_k, v) => { stored = v; } });
    expect(loadSettings({ getItem: () => stored })).toEqual({ ...DEFAULT_SETTINGS, healthLayout: "cells", shake: 0.5 });
  });
});
