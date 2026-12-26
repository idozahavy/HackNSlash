import { createHash } from "node:crypto";
import { NullEngine } from "@babylonjs/core";
import { describe, expect, it } from "vitest";
import "./helpers/viewShims";
import { designHeight, HEIGHT_GRID, RIM_FAR, RIM_RISE, rimDistance } from "../src/sim/terrain";
import { buildField } from "../src/view/field";
import { Stage } from "../src/view/stage";
import { headlessWorld } from "./helpers/headlessWorld";

/**
 * The field's height grid feeds the Havok terrain, `heightAt`, every spawn and the drawn ground. Its bytes are
 * pinned: a speed-up of terrain.ts must not move one of them (the sim would diverge from recorded behaviour).
 * An intended change to the map updates the hash here together with the field captures.
 */
const GRID_SHA256 = "33aeb6fd368c5bf7113913966a7e9bfaec3db5bc07cdc86736def3a45f1f9965";

describe("height grid", () => {
  it("is byte-identical to the pinned grid", () => {
    const bytes = new Uint8Array(HEIGHT_GRID.buffer, HEIGHT_GRID.byteOffset, HEIGHT_GRID.byteLength);
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(GRID_SHA256);
  });

  it("designHeight with the rim distance passed in is the same number, and far out the distance no longer matters", () => {
    for (let x = -170; x <= 170; x += 3.7) {
      for (let z = -170; z <= 170; z += 4.1) {
        const h = designHeight(x, z), rim = rimDistance(x, z);
        expect(designHeight(x, z, rim)).toBe(h);
        if (Math.hypot(x, z) <= RIM_FAR) continue;
        expect(rim).toBeLessThan(-RIM_RISE);
        expect(designHeight(x, z, -RIM_RISE)).toBe(h);
      }
    }
  });
});

describe("the drawn terrain", () => {
  it("keeps one geometry for every look and only recolours it", async () => {
    const h = await headlessWorld(1, "field");
    const stage = new Stage(new NullEngine() as never);
    const read = (look: "plaza" | "neon") => {
      stage.applyLook(look);
      buildField(stage, h.world);
      const m = stage.scene.getMeshByName("fieldGroundVisual")!;
      return { positions: m.getVerticesData("position")!, normals: m.getVerticesData("normal")!, colors: Array.from(m.getVerticesData("color")!) };
    };
    const a = read("plaza"), sum = (v: ArrayLike<number>) => Array.from(v).reduce((s, n) => s + n, 0);
    const before = { p: sum(a.positions), n: sum(a.normals) };
    const b = read("neon"), again = read("plaza");
    expect(b.positions).toBe(a.positions); // shared, not computed again
    expect(b.colors).not.toEqual(a.colors);
    expect(again.colors).toEqual(a.colors);
    // the look change disposed the mesh that used it: the shared arrays are untouched
    expect(sum(again.positions)).toBe(before.p);
    expect(sum(again.normals)).toBe(before.n);
    stage.scene.dispose();
    stage.engine.dispose();
    h.dispose();
  }, 60_000);
});
