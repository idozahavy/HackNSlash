import { describe, expect, it } from "vitest";
import { noActions } from "../src/input/actions";
import { applyLook, InputHub, lookSettings, LOOK_SENSITIVITY_RANGE } from "../src/input/inputHub";
import { ScriptInput } from "../src/input/scriptInput";
import type { InputSource } from "../src/input/source";

/** A device that reports a fixed look delta every call. */
const device = (dx: number, dy: number): InputSource => ({
  poll: () => ({ held: noActions(), pressed: noActions(), moveX: 0, moveY: 0 }),
  consumeLook: () => ({ dx, dy }),
});

describe("look settings (settings menu: sensitivity, invert Y)", () => {
  it("sensitivity scales both axes; invert Y flips only the vertical one", () => {
    expect(applyLook({ dx: 0.1, dy: 0.2 }, { sensitivity: 2, invertY: false })).toEqual({ dx: 0.2, dy: 0.4 });
    expect(applyLook({ dx: 0.1, dy: 0.2 }, { sensitivity: 1, invertY: true })).toEqual({ dx: 0.1, dy: -0.2 });
    expect(applyLook({ dx: 0, dy: 0 }, { sensitivity: 1, invertY: true })).toEqual({ dx: 0, dy: 0 }); // no -0
  });

  it("validates: sensitivity clamped to its range (non-numbers -> 1), invertY only when strictly true", () => {
    expect(lookSettings(10, true)).toEqual({ sensitivity: LOOK_SENSITIVITY_RANGE.max, invertY: true });
    expect(lookSettings(0, false)).toEqual({ sensitivity: LOOK_SENSITIVITY_RANGE.min, invertY: false });
    expect(lookSettings(Number.NaN, "yes")).toEqual({ sensitivity: 1, invertY: false });
    expect(lookSettings("2", 1)).toEqual({ sensitivity: 1, invertY: false });
  });

  it("the hub applies them to the summed look of every device (mouse and gamepad alike)", () => {
    const hub = new InputHub([device(0.01, 0.02), device(0.03, -0.01)]);
    const raw = hub.consumeLook();
    expect(raw.dx).toBeCloseTo(0.04);
    expect(raw.dy).toBeCloseTo(0.01);
    hub.setLookSettings(1.5, true);
    expect(hub.lookSettings).toEqual({ sensitivity: 1.5, invertY: true });
    const l = hub.consumeLook();
    expect(l.dx).toBeCloseTo(0.06);
    expect(l.dy).toBeCloseTo(-0.015);
    hub.setScript(new ScriptInput([]));
    expect(hub.consumeLook()).toEqual({ dx: 0, dy: 0 }); // scripted runs keep the camera still
  });
});
