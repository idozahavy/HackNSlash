import { describe, expect, test } from "vitest";
import { heightAt, MOON_GATE, rimDistance, SWORD, TOWER } from "../src/sim/terrain";
import { LOOK_NAMES, LOOKS, type LookName } from "../src/view/looks";
import { FIELD_SHADOW_BOX, lightAxes, SHADOW_MAP_SIZE, shadowBoxEye, shadowTexel, toLight, type Vec3 } from "../src/view/shadowBox";

/**
 * Playtest 2 #10 ("some shadows are cut off on the left side"): in the field the sun's shadow map is a
 * fixed-size box that follows the hero (src/view/shadowBox.ts), instead of one fit to the whole map with a
 * fixed depth slab that whole courtyards fell outside of. Plain math, checked against the real field
 * terrain and every look's sun.
 */
const box = FIELD_SHADOW_BOX;
const texel = shadowTexel(box);
const sunOf = (look: LookName): Vec3 => {
  const [x, y, z] = LOOKS[look].sun.dir;
  return { x, y, z };
};
const vec = (): Vec3 => ({ x: 0, y: 0, z: 0 });
/** Deterministic pseudo-random numbers. */
function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
}

describe("shadow box: texel snapping (no shimmering edges while the hero moves)", () => {
  test("the map spans 2 x half m in SHADOW_MAP_SIZE texels, sharper than the old whole-map fit", () => {
    expect(texel).toBeCloseTo((2 * box.half) / SHADOW_MAP_SIZE, 12);
    expect(texel).toBeLessThan(0.05); // the old field fit stretched 2048 texels over ~260 m (12.7 cm)
  });

  test.each(LOOK_NAMES)("%s: a fixed world point keeps its place in the texel grid", (look) => {
    const a = lightAxes(sunOf(look));
    const rand = lcg(7);
    const eye = vec(), l = vec();
    const hero = { x: 12.3, y: 1.1, z: -40.7 };
    const p = { x: 20.25, y: 2.5, z: -31.6 }; // a caster's corner near the hero
    toLight(a, shadowBoxEye(a, hero, box, eye), p, l);
    const u0 = l.x / texel, v0 = l.y / texel;
    for (let i = 0; i < 3000; i++) {
      // sub-texel steps in every direction, now and then a jump of a few metres
      const step = i % 500 === 499 ? 3 : 0.4 * texel;
      hero.x += (rand() * 2 - 1) * step;
      hero.y += (rand() * 2 - 1) * step * 0.3;
      hero.z += (rand() * 2 - 1) * step;
      toLight(a, shadowBoxEye(a, hero, box, eye), p, l);
      const du = l.x / texel - u0, dv = l.y / texel - v0;
      // whole texels only: the point's coverage of its texel (what PCF filters) never changes
      expect(Math.abs(du - Math.round(du)), `step ${i}: u moved ${du} texels`).toBeLessThan(1e-6);
      expect(Math.abs(dv - Math.round(dv)), `step ${i}: v moved ${dv} texels`).toBeLessThan(1e-6);
    }
  });

  test.each(LOOK_NAMES)("%s: a sub-texel move shifts the box by nothing or one whole texel, and it stays centred", (look) => {
    const a = lightAxes(sunOf(look));
    const rand = lcg(11);
    const eye = vec(), prev = vec(), l = vec();
    const hero = { x: -48, y: 0.2, z: 40 };
    shadowBoxEye(a, hero, box, prev);
    const shifts = new Set<string>();
    for (let i = 0; i < 2000; i++) {
      const ang = rand() * Math.PI * 2, len = rand() * 0.99 * texel;
      hero.x += Math.cos(ang) * len;
      hero.z += Math.sin(ang) * len;
      shadowBoxEye(a, hero, box, eye);
      const d = { x: eye.x - prev.x, y: eye.y - prev.y, z: eye.z - prev.z };
      const sx = (d.x * a.x.x + d.y * a.x.y + d.z * a.x.z) / texel;
      const sy = (d.x * a.y.x + d.y * a.y.y + d.z * a.y.z) / texel;
      for (const s of [sx, sy]) {
        expect(Math.abs(s - Math.round(s)), `step ${i}`).toBeLessThan(1e-6);
        expect(Math.abs(Math.round(s)), `step ${i}`).toBeLessThanOrEqual(1);
      }
      shifts.add(`${Math.round(sx)},${Math.round(sy)}`);
      // centred on the hero (within half a texel across the sun), `back` m up-sun of him
      toLight(a, eye, hero, l);
      expect(Math.abs(l.x)).toBeLessThanOrEqual(texel / 2 + 1e-9);
      expect(Math.abs(l.y)).toBeLessThanOrEqual(texel / 2 + 1e-9);
      expect(l.z).toBeCloseTo(box.back, 9);
      Object.assign(prev, eye);
    }
    expect(shifts.size, "the walk crossed texel borders on both axes").toBeGreaterThanOrEqual(5);
  });
});

/** Hero spots: a 6 m grid over the play area (feet on the terrain) and the highest places he climbs to. */
const HEROES: Vec3[] = [];
for (let x = -88; x <= 88; x += 6) for (let z = -88; z <= 88; z += 6) if (rimDistance(x, z) > 2) HEROES.push({ x, y: heightAt(x, z), z });
HEROES.push(
  { x: TOWER.x, y: heightAt(TOWER.x, TOWER.z) + TOWER.height + TOWER.topThick, z: TOWER.z }, // the tower's roof
  { x: SWORD.x, y: heightAt(SWORD.x, SWORD.z) + SWORD.blade.h + SWORD.guard.h, z: SWORD.z }, // the Giant Sword's crossguard
  { x: MOON_GATE.x, y: heightAt(MOON_GATE.x, MOON_GATE.z) + MOON_GATE.lift + MOON_GATE.R + MOON_GATE.tube, z: MOON_GATE.z }, // the Moon Gate's keystone
);
/** The play area's floor (terrain) on a 2 m grid. */
const FLOOR: Vec3[] = [];
for (let x = -92; x <= 92; x += 2) for (let z = -92; z <= 92; z += 2) if (rimDistance(x, z) > 0) FLOOR.push({ x, y: heightAt(x, z), z });
/** The tallest casters reach ~18.4 m over their base (the tower's roof; the sword ~17 m, the Moon Gate ~14 m). */
const CASTER_TOP = 20;

describe("shadow box: what it covers in the field", () => {
  // 40 m: what the 6.4 m camera shows ahead of the hero (a tree ~30 m ahead lost its shadow in a 35 m box, review of 6fa93eb)
  test.each(LOOK_NAMES)("%s: the floor within 40 m of the hero gets full-strength shadows", (look) => {
    const a = lightAxes(sunOf(look));
    const eye = vec(), l = vec();
    const full = (1 - box.falloff) * box.half * box.half; // the frustum-edge fade starts at this light-space radius^2
    let n = 0;
    const bad: string[] = [];
    for (const hero of HEROES) {
      shadowBoxEye(a, hero, box, eye);
      for (const f of FLOOR) {
        const dx = f.x - hero.x, dy = f.y - hero.y, dz = f.z - hero.z;
        if (dx * dx + dy * dy + dz * dz > 40 * 40) continue;
        toLight(a, eye, f, l);
        n++;
        if (l.x * l.x + l.y * l.y > full || l.z < 0 || l.z > box.depth) bad.push(`hero (${hero.x}, ${hero.z}) floor (${f.x}, ${f.z}): light space ${l.x.toFixed(1)}, ${l.y.toFixed(1)}, ${l.z.toFixed(1)}`);
      }
    }
    expect(n).toBeGreaterThan(100_000);
    expect(bad.slice(0, 5), `${bad.length} of ${n} floor samples`).toEqual([]);
  });

  test.each(LOOK_NAMES)("%s: every receiver and caster up to the tallest one that shades the box lies in its depth range", (look) => {
    // a caster whose shadow lands in the box projects inside it (the projection runs along the sun), so the
    // box's whole column, floor to CASTER_TOP m above it, must sit between the near and far planes: a caster
    // past them is clipped from the map and a receiver past them reads lit (the playtest's straight cut)
    const a = lightAxes(sunOf(look));
    const eye = vec(), l = vec();
    const r2 = box.half * box.half;
    let n = 0, front = Infinity, behind = -Infinity;
    for (const hero of HEROES) {
      shadowBoxEye(a, hero, box, eye);
      for (const f of FLOOR) {
        toLight(a, eye, f, l);
        // straight up from the floor point: light space moves by h * (x.y, y.y, d.y)
        for (let h = 0; h <= CASTER_TOP; h += 5) {
          const lx = l.x + h * a.x.y, ly = l.y + h * a.y.y, lz = l.z + h * a.d.y;
          if (lx * lx + ly * ly > r2) continue; // past the falloff circle: shadows there are faded out
          n++;
          if (lz < front) front = lz;
          if (lz > behind) behind = lz;
        }
      }
    }
    expect(n).toBeGreaterThan(1_000_000);
    expect(front, "nearest point's depth (m), must not be in front of the near plane").toBeGreaterThanOrEqual(0);
    expect(behind, "farthest point's depth (m), must not be past the far plane").toBeLessThanOrEqual(box.depth);
  });
});
