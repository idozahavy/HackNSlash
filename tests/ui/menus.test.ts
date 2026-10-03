import { describe, expect, it } from "vitest";
import { findFrameData } from "../../src/combat/framedata";
import { DEFAULT_SETTINGS, type Settings } from "../../src/core/settings";
import { ACTIONS } from "../../src/input/actions";
import { frameTimeline, moveTimeline, signed } from "../../src/hud/frameTimeline";
import { hitstopFramesFromMs } from "../../src/sim/world";
import { bindingRows, keyLabel, padChip } from "../../src/ui/menus/bindingsView";
import { applySettings, PinnedSettings, restoreDefaults, SLIDERS, sliderFraction, snapSlider, stepSlider, type SettingsTargets } from "../../src/ui/menus/settingsApply";

function spies() {
  const calls: string[] = [];
  const t: SettingsTargets = {
    sfx: { setVolume: (m, s) => calls.push(`vol ${m} ${s}`) },
    world: { setHitstop: (f) => calls.push(`hitstop ${f}`), setDifficulty: (d) => calls.push(`difficulty ${String(d.ai)} ${String(d.damage)}`) },
    input: { setLookSettings: (s, inv) => calls.push(`look ${s} ${inv}`) },
    hitstopFrames: hitstopFramesFromMs,
  };
  return { t, calls };
}

describe("applySettings", () => {
  it("writes the change into the live object and pushes every system", () => {
    const live: Settings = { ...DEFAULT_SETTINGS };
    const { t, calls } = spies();
    const out = applySettings(live, { shake: 0.5, hitstopMs: 50, masterVolume: 0.3, mouseSensitivity: 2, invertY: true, healthLayout: "cells" }, t);
    expect(out).toBe(live);
    expect(live).toMatchObject({ shake: 0.5, hitstopMs: 50, masterVolume: 0.3, mouseSensitivity: 2, invertY: true, healthLayout: "cells" });
    expect(calls).toEqual([`vol 0.3 ${DEFAULT_SETTINGS.sfxVolume}`, "hitstop 3", "difficulty normal normal", "look 2 true"]);
  });

  it("the Enemy AI and Damage difficulties reach the sim, validated (round 12)", () => {
    const live: Settings = { ...DEFAULT_SETTINGS };
    const { t, calls } = spies();
    applySettings(live, { aiDifficulty: "easy", damageDifficulty: "hard" }, t);
    expect(live).toMatchObject({ aiDifficulty: "easy", damageDifficulty: "hard" });
    expect(calls).toContain("difficulty easy hard");
    calls.length = 0;
    applySettings(live, { aiDifficulty: "nightmare" as "hard", damageDifficulty: 3 as unknown as "easy" }, t);
    expect(live).toMatchObject({ aiDifficulty: "normal", damageDifficulty: "normal" }); // bad values fall back to the default
    expect(calls).toContain("difficulty normal normal");
  });

  it("?ai= / ?damage= / console overrides play for the page but never reach storage, until the player picks that row", () => {
    const saved: Settings = { ...DEFAULT_SETTINGS, aiDifficulty: "easy" };
    const live: Settings = { ...saved };
    const pins = new PinnedSettings({ ...saved });
    pins.pin(live, "aiDifficulty", "hard");
    pins.pin(live, "damageDifficulty", "hard");
    expect(live).toMatchObject({ aiDifficulty: "hard", damageDifficulty: "hard" });
    const { t } = spies();
    applySettings(live, { shake: 0.5 }, t);
    expect(pins.toStore(live, ["shake"])).toMatchObject({ shake: 0.5, aiDifficulty: "easy", damageDifficulty: "normal" });
    expect(live.aiDifficulty).toBe("hard"); // still playing the override
    applySettings(live, { damageDifficulty: "hard" }, t); // the player chose Hard damage in the menu: his now
    expect(pins.toStore(live, ["damageDifficulty"])).toMatchObject({ shake: 0.5, aiDifficulty: "easy", damageDifficulty: "hard" });
    expect(pins.has("aiDifficulty")).toBe(true);
    expect(pins.toStore(live, Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[])).toMatchObject({ aiDifficulty: "hard" }); // Restore defaults etc.
    expect(pins.has("aiDifficulty")).toBe(false);
  });

  it("clamps and rejects bad values instead of passing them on", () => {
    const live: Settings = { ...DEFAULT_SETTINGS };
    const { t, calls } = spies();
    applySettings(live, { shake: 99, masterVolume: -1, healthLayout: "rings" as "stack", mouseSensitivity: Number.NaN, invertY: "yes" as unknown as boolean }, t);
    expect(live.shake).toBe(2);
    expect(live.masterVolume).toBe(0);
    expect(live.healthLayout).toBe("stack");
    expect(live.mouseSensitivity).toBe(DEFAULT_SETTINGS.mouseSensitivity);
    expect(live.invertY).toBe(false);
    expect(Object.keys(live).sort()).toEqual(Object.keys(DEFAULT_SETTINGS).sort());
    expect(calls).toHaveLength(4);
  });

  it("restores the defaults (shake 150%) through the same path", () => {
    const live: Settings = { ...DEFAULT_SETTINGS, shake: 0, invertY: true };
    const { t } = spies();
    restoreDefaults(live, t);
    expect(live).toEqual(DEFAULT_SETTINGS);
    expect(live.shake).toBe(1.5);
  });
});

describe("slider scales", () => {
  it("step and snap stay on the grid and inside the range", () => {
    const s = SLIDERS.shake;
    expect(stepSlider(s, 1.5, 1)).toBe(1.6);
    expect(stepSlider(s, 2, 1)).toBe(2);
    expect(stepSlider(s, 0, -1)).toBe(0);
    expect(snapSlider(s, 1.234)).toBe(1.2);
    expect(snapSlider(s, Number.NaN)).toBe(0);
    expect(sliderFraction(s, 1)).toBe(0.5);
  });

  it("hitstop steps whole frames and stays within what the sim accepts", () => {
    const h = SLIDERS.hitstopMs;
    let v = 0;
    const frames: number[] = [];
    for (let i = 0; i < 10; i++) {
      frames.push(hitstopFramesFromMs(v));
      v = stepSlider(h, v, 1);
    }
    expect(frames).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 7, 7]);
    expect(h.max).toBeLessThanOrEqual(120);
    expect(h.format(0)).toBe("Off");
  });
});

describe("binding list", () => {
  it("covers every action, reading the real bindings", () => {
    const rows = bindingRows();
    for (const a of ACTIONS) expect(rows.some((r) => r.id === a)).toBe(true);
    expect(rows[0]!.id).toBe("move");
    const pause = rows.find((r) => r.id === "pause")!;
    expect(pause.keys.map((c) => c.label)).toEqual(["Esc"]);
    expect(pause.pad.map((c) => c.label)).toEqual(["Start"]);
    // decision 2a: 1 alone casts spell 1 (gamepad LT + Y); Tab + 1 uses item 1 (RT + Y); left Shift = Quick Run
    const slot1 = rows.find((r) => r.id === "slot1")!;
    expect(slot1.label).toBe("Spell 1");
    expect(slot1.keyHold).toBeUndefined();
    expect(slot1.keys.map((c) => c.label)).toEqual(["1"]);
    expect(slot1.padHold?.map((c) => c.label)).toEqual(["LT"]);
    expect(slot1.pad[0]).toEqual({ label: "Y", shape: "pad", pos: 0 });
    const item1 = rows.find((r) => r.id === "item1")!;
    expect([item1.label, item1.keyHold?.map((c) => c.label), item1.keys.map((c) => c.label), item1.padHold?.map((c) => c.label)]).toEqual(["Item 1", ["Tab"], ["1"], ["RT"]]);
    expect(rows.map((r) => r.id).slice(rows.findIndex((r) => r.id === "slot1"), rows.findIndex((r) => r.id === "item4") + 1)).toEqual(["slot1", "slot2", "slot3", "slot4", "item1", "item2", "item3", "item4"]);
    expect(rows.find((r) => r.id === "quickRun")!.keys.map((c) => c.label)).toEqual(["Left Shift"]);
    expect(rows.find((r) => r.id === "magicDeck")!.keys).toEqual([]);
    expect(rows.flatMap((r) => [...r.keys, ...(r.keyHold ?? [])]).filter((c) => c.label.endsWith("Shift"))).toHaveLength(1);
  });

  it("labels keys and pad buttons for chips", () => {
    expect(keyLabel("KeyW")).toBe("W");
    expect(keyLabel("Digit3")).toBe("3");
    expect(keyLabel("ShiftLeft")).toBe("Left Shift");
    expect(padChip(0)).toEqual({ label: "A", shape: "pad", pos: 3 });
    expect(padChip(4)).toEqual({ label: "LB", shape: "bump", side: "l" });
    expect(padChip(7)).toEqual({ label: "RT", shape: "bump", side: "r" });
  });
});

describe("frame timeline", () => {
  it("tiles the move: startup, active, recovery cover [0, total) without overlap, then the after-windows", () => {
    const tl = moveTimeline("blade.s1");
    expect(tl).not.toBeNull();
    const fd = findFrameData("blade.s1")!;
    const inMove = tl!.segs.filter((s) => s.to <= tl!.total);
    let at = 0;
    for (const s of inMove) {
      expect(s.from).toBe(at);
      expect(s.to).toBeGreaterThan(s.from);
      at = s.to;
    }
    expect(at).toBe(fd.total);
    expect(tl!.segs[0]!.kind).toBe("startup");
    expect(tl!.startup).toBe(fd.startup);
    expect(tl!.segs.some((s) => s.kind === "chain")).toBe(true);
    expect(tl!.span).toBeGreaterThan(tl!.total);
    expect(tl!.table).toBe("Blade");
  });

  it("counts active frames, keeps no after-windows without combo timing, and signs advantage", () => {
    const fd = findFrameData("blade.s1")!;
    const tl = frameTimeline(fd);
    expect(tl.span).toBe(fd.total);
    expect(tl.bufferFrom).toBeNull();
    expect(tl.active).toBeGreaterThan(0);
    expect(tl.active + (tl.startup ?? 0) + tl.segs.filter((s) => s.kind === "gap" || s.kind === "recovery").reduce((a, s) => a + s.to - s.from, 0)).toBe(fd.total);
    expect(signed(3)).toBe("+3");
    expect(signed(-2)).toBe("-2");
    expect(moveTimeline("nope")).toBeNull();
  });
});
