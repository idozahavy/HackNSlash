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

  it("round-trips through storage", () => {
    let stored = "";
    saveSettings({ ...DEFAULT_SETTINGS, healthLayout: "cells", shake: 0.5 }, { setItem: (_k, v) => { stored = v; } });
    expect(loadSettings({ getItem: () => stored })).toEqual({ ...DEFAULT_SETTINGS, healthLayout: "cells", shake: 0.5 });
  });
});
