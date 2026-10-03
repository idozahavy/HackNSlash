import { describe, expect, test } from "vitest";
import {
  GAME_LOWEST_PITCH, cameraPosition, classify, closeLayers, closestOnTriangle, countCoverage, countDiff, countMagenta, fitDistance,
  hiddenByOutline, idPalette, isMagenta, sheetLayout, shellCheck, silhouetteInk, viewLabel, views,
} from "../tools/model-turntable/audit.mjs";

/** An axis-aligned box as the GLB files have it: 4 vertices per face (split normals), 12 triangles. */
function box(min: number[], max: number[], skipFace = -1): { positions: number[]; normals: number[]; indices: number[] } {
  const positions: number[] = [], normals: number[] = [], indices: number[] = [];
  const faces: [number, number][] = [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1], [2, -1]];
  faces.forEach(([axis, sign], f) => {
    if (f === skipFace) return;
    const u = (axis + 1) % 3, v = (axis + 2) % 3;
    const base = positions.length / 3;
    for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 1]] as const) {
      const p = [0, 0, 0];
      p[axis] = sign > 0 ? max[axis]! : min[axis]!;
      p[u] = a ? max[u]! : min[u]!;
      p[v] = b ? max[v]! : min[v]!;
      positions.push(...p);
      const n = [0, 0, 0];
      n[axis] = sign;
      normals.push(...n);
    }
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  });
  return { positions, normals, indices };
}

describe("views and layout", () => {
  test("24 views: 16 around at eye level, 4 from above, 4 from below at the game's lowest pitch and -30", () => {
    const v = views();
    expect(v).toHaveLength(24);
    const eye = v.filter((x) => x.el === 0);
    expect(eye.map((x) => x.az)).toEqual(Array.from({ length: 16 }, (_, i) => i * 22.5));
    expect(v.filter((x) => x.el === 45).map((x) => x.az)).toEqual([0, 90, 180, 270]);
    const below = v.filter((x) => x.el < 0);
    expect(below).toHaveLength(4);
    expect(below.filter((x) => x.el === GAME_LOWEST_PITCH)).toHaveLength(2);
    expect(below.filter((x) => x.el === -30)).toHaveLength(2);
    expect(new Set(below.map((x) => x.az)).size).toBe(4);
    // src/view/cameraRig.ts PITCH_MIN = -0.25 rad
    expect(GAME_LOWEST_PITCH).toBe(Math.round((-0.25 * 180) / Math.PI));
  });

  test("az 0 stands in front of the model (+z), az 90 at its right (+x), el 90 above it", () => {
    const close = (a: number[], b: number[]) => a.forEach((x, k) => expect(x).toBeCloseTo(b[k]!, 9));
    close(cameraPosition([0, 1, 0], 2, { az: 0, el: 0 }), [0, 1, 2]);
    close(cameraPosition([0, 1, 0], 2, { az: 90, el: 0 }), [2, 1, 0]);
    close(cameraPosition([0, 1, 0], 2, { az: 180, el: 0 }), [0, 1, -2]);
    close(cameraPosition([0, 0, 0], 2, { az: 0, el: 90 }), [0, 2, 0]);
    close(cameraPosition([0, 0, 0], 2, { az: 0, el: -30 }), [0, -1, Math.sqrt(3)]);
  });

  test("fit distance, labels and the sheet grid", () => {
    expect(fitDistance(1, 0.9, 1)).toBeCloseTo(1 / Math.sin(0.45), 9);
    expect(() => fitDistance(0, 0.9)).toThrow();
    expect(viewLabel({ az: 22.5, el: 0 })).toBe("az 22.5  el 0");
    expect(viewLabel({ az: 90, el: 45 })).toBe("az 90  el +45");
    expect(viewLabel({ az: 135, el: -30 })).toBe("az 135  el -30");
    const l = sheetLayout(24, 100, 8, 4, 40);
    expect(l.width).toBe(8 * 100 + 7 * 4);
    expect(l.height).toBe(40 + 3 * 100 + 2 * 4);
    expect(l.tiles[0]).toEqual({ x: 0, y: 40 });
    expect(l.tiles[9]).toEqual({ x: 104, y: 144 });
  });
});

describe("pixel counting", () => {
  test("magenta back faces and coverage", () => {
    const px = new Uint8Array([255, 0, 255, 255, 250, 30, 240, 255, 200, 120, 200, 255, 43, 46, 54, 255, 120, 120, 120, 255]);
    expect(isMagenta(255, 0, 255)).toBe(true);
    expect(isMagenta(200, 120, 200)).toBe(false); // a blend with grey is not counted
    expect(countMagenta(px)).toBe(2);
    expect(countCoverage(px, [43, 46, 54])).toBe(4);
  });

  test("silhouette ink: a 4x4 model with a 1 px ring outside and one inked edge pixel inside", () => {
    const w = 8, h = 8, off = new Int16Array(w * h).fill(-1), on = new Int16Array(w * h).fill(-1);
    for (let y = 2; y < 6; y++) for (let x = 2; x < 6; x++) { off[y * w + x] = 0; on[y * w + x] = 0; }
    for (let y = 1; y < 7; y++) for (let x = 1; x < 7; x++) if (off[y * w + x]! < 0) on[y * w + x] = -2;
    on[2 * w + 3] = -2; // edge pixel inked (distance 1)
    on[3 * w + 3] = -2; // one step in (distance 2)
    const r = silhouetteInk(off, on, w, h, 4);
    expect(r.perimeter).toBe(12);
    expect(r.outer).toBe(36 - 16);
    expect(r.inner).toEqual([1, 1, 0, 0]);
  });

  test("stale pixels: a frame equal to the clean one within the tolerance counts 0, a left-over pixel counts", () => {
    const clean = new Uint8Array([43, 46, 54, 255, 43, 46, 54, 255, 43, 46, 54, 255]);
    expect(countDiff(clean, new Uint8Array([44, 45, 56, 255, 43, 46, 54, 255, 43, 46, 54, 255]))).toBe(0);
    expect(countDiff(clean, new Uint8Array([43, 46, 54, 255, 120, 60, 200, 255, 43, 46, 54, 255]))).toBe(1);
    expect(() => countDiff(clean, new Uint8Array(4))).toThrow();
  });

  test("ID palette: distinct colours away from the backgrounds, magenta and the ink", () => {
    const ink = [28, 13, 48];
    const p = idPalette(40, [ink]);
    expect(new Set(p.map((c) => c.join())).size).toBe(40);
    for (const c of p) {
      expect(c.join()).not.toBe("0,0,0");
      expect(c.join()).not.toBe("255,255,255");
      expect(c.join()).not.toBe("255,0,255");
      expect(Math.max(...c.map((x, k) => Math.abs(x - ink[k]!)))).toBeGreaterThan(30);
    }
    expect(() => idPalette(64)).toThrow();
  });

  test("classify and what the outline hides", () => {
    const pal = idPalette(3, [[28, 13, 48]]);
    const px = (cs: number[][]) => new Uint8Array(cs.flatMap((c) => [...c, 255]));
    const off = classify(px([pal[0]!, pal[0]!, pal[1]!, pal[2]!, [255, 255, 255], [20, 200, 90]]), pal, [28, 13, 48]);
    expect([...off]).toEqual([0, 0, 1, 2, -1, -1]);
    // with the outline: one pixel of part 0 inked, part 1 replaced by part 2 (it hid behind a hull), part 2 kept
    const on = classify(px([[28, 13, 48], pal[0]!, pal[2]!, pal[2]!, [28, 13, 48], [20, 200, 90]]), pal, [28, 13, 48]);
    expect([...on]).toEqual([-2, 0, 2, 2, -2, -1]);
    expect(hiddenByOutline(off, on, 3)).toEqual({ visible: [2, 1, 1], hidden: [1, 1, 0] });
  });
});

describe("geometry checks", () => {
  test("a closed box with split normals is closed; a box without its lid is open", () => {
    const b = box([0, 0, 0], [1, 1, 1]);
    expect(shellCheck(b.positions, b.indices)).toMatchObject({ triangles: 12, vertices: 8, boundary: 0, nonManifold: 0, closed: true });
    const open = box([0, 0, 0], [1, 1, 1], 2);
    expect(shellCheck(open.positions, open.indices)).toMatchObject({ boundary: 4, closed: false });
  });

  test("closest point on a triangle", () => {
    const a = [0, 0, 0], b = [1, 0, 0], c = [0, 1, 0];
    closestOnTriangle([0.2, 0.2, 5], a, b, c).forEach((x, k) => expect(x).toBeCloseTo([0.2, 0.2, 0][k]!, 12));
    expect(closestOnTriangle([-1, -1, 0], a, b, c)).toEqual([0, 0, 0]);
    expect(closestOnTriangle([2, 0, 1], a, b, c)).toEqual([1, 0, 0]);
  });

  test("close layers: a shell within the outline width outside an outlined one counts, one inside or farther does not", () => {
    const skull = { name: "skull", outlined: true, ...box([-0.1, -0.1, -0.1], [0.1, 0.1, 0.1]) };
    // a cap 5 mm above the top face, one 30 mm above, one sunk inside the skull
    const near = { name: "near", outlined: true, ...box([-0.05, 0.105, -0.05], [0.05, 0.12, 0.05]) };
    const far = { name: "far", outlined: true, ...box([-0.05, 0.13, -0.05], [0.05, 0.15, 0.05]) };
    const inside = { name: "inside", outlined: false, ...box([-0.05, 0.02, -0.05], [0.05, 0.095, 0.05]) };
    const r = closeLayers([skull, near, far, inside], 0.014);
    const by = Object.fromEntries(r.map((x) => [x.name, x]));
    expect(by.near!.close).toBeGreaterThan(0);
    expect(by.near!.nearest).toBe("skull");
    expect(by.far!.close).toBe(0);
    // 5 mm under the skull's top: nearer the skull (inside it) than the cap above, so not a visible close surface
    expect(by.inside!.close).toBe(0);
    // the skull's own corners are 70 mm from the small cap
    expect(by.skull!.close).toBe(0);
    expect(() => closeLayers([skull], 0)).toThrow();
  });
});
