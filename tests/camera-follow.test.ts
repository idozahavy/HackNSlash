import { describe, expect, it } from "vitest";
import { ZONES } from "../src/sim/terrain";
import { probeCamera, type CameraProbe, type CameraRow } from "./helpers/cameraProbe";

/**
 * Playtest-2 #8: running straight at the camera (no lock) brought it into the hero's face. On the field its
 * obstruction ray hit the hero's own controller capsule (camera ~0.4-0.8 m from his chest); everywhere the
 * orbit centre and then the look-at point both trailed him, so he grew on screen and sank toward the HUD.
 */

const TOWARD = [{ at: 0, move: [0, -1] }];
// Quick Run held from the start (left Shift): the sustained speed, not X's roll burst into it (21 m/s since
// decision 12a; the roll has its own test below)
const TOWARD_RUSH = [{ at: 0, move: [0, -1] }, { at: 0, press: ["quickRun"] }];

const settled = (rows: CameraRow[]) => rows.slice(3);
const tail = (rows: CameraRow[], n = 20) => rows.slice(-n);
const min = (rows: CameraRow[], f: (r: CameraRow) => number) => Math.min(...rows.map(f));
const max = (rows: CameraRow[], f: (r: CameraRow) => number) => Math.max(...rows.map(f));
const avg = (rows: CameraRow[], f: (r: CameraRow) => number) => rows.reduce((a, r) => a + f(r), 0) / rows.length;
const r2 = (n: number) => Math.round(n * 100) / 100;

// open flat field ground: x = -5 from z = 45 south past z = 20, nothing solid within 4 m of the path
const FIELD = { scene: "field", at: [-5, 45], heroYaw: Math.PI, camYaw: 0, frames: 80 } as const;
// the arena has no obstruction ray, so what is left there is the follow lag; along the camera's x axis at
// z = -8: clear of the dummies, 22 m of floor
const ARENA = { scene: "arena", at: [11, -8], heroYaw: -Math.PI / 2, camYaw: Math.PI / 2, frames: 75 } as const;

describe("camera follow: running straight at the camera (playtest-2 #8)", () => {
  it("idle framing (what the numbers below compare with): 6.4 m out, the hero ~190 px tall, feet at 72 %", async () => {
    const last = (await probeCamera({ ...FIELD, script: [], frames: 30 })).at(-1)!;
    expect(last.chest).toBeCloseTo(6.4, 2);
    expect(last.heroPx).toBeGreaterThan(185);
    expect(last.heroPx).toBeLessThan(195);
    expect(last.footY).toBeGreaterThan(0.7);
    expect(last.footY).toBeLessThan(0.74);
  });

  const runs = [["run 7.5", 7.5, false], ["run 11.25", 11.25, false], ["Quick Run 12", 12, true], ["Quick Run 18", 18, true]] as const;
  for (const [label, speed, rush, hz] of runs.flatMap(([l, v, r]) => [60, 144, 240].map((z) => [l, v, r, z] as const))) {
    it(`field, ${label} m/s at ${hz} Hz: the camera keeps its distance (its ray never meets the hero's own capsule)`, async () => {
      const rows = await probeCamera({ ...FIELD, script: rush ? TOWARD_RUSH : TOWARD, speed, rush, hz });
      expect(avg(tail(rows), (r) => r.speed)).toBeGreaterThan(speed * 0.97); // the run really reached its speed
      const closest = min(settled(rows), (r) => r.chest);
      expect(closest, `closest camera-to-chest ${r2(closest)} m`).toBeGreaterThan(5.5);
    });
  }

  it("field, a dodge roll toward the camera does not pull it in either", async () => {
    const rows = await probeCamera({ ...FIELD, script: [{ at: 0, move: [0, -1] }, { at: 20, tap: ["rush"] }], frames: 60 });
    const closest = min(settled(rows), (r) => r.chest);
    expect(closest, `closest camera-to-chest ${r2(closest)} m`).toBeGreaterThan(5.5);
  });

  // per display refresh rate: the rig updates once per rendered frame with the hero interpolated between sim
  // steps, and its follow must give the same framing at 60, 144 and 240 Hz
  for (const [speed, rush, hz] of [7.5, 12, 18].flatMap((v) => [60, 144, 240].map((r) => [v, v > 8, r] as const))) {
    it(`arena, ${speed} m/s at ${hz} Hz: the hero keeps his size (within ~6 %) and his feet stay at 72-75 % of the screen height`, async () => {
      const idle = (await probeCamera({ ...ARENA, script: [], frames: 30, hz })).at(-1)!;
      const rows = await probeCamera({ ...ARENA, script: rush ? TOWARD_RUSH : TOWARD, speed, rush, hz });
      expect(avg(tail(rows), (r) => r.speed)).toBeGreaterThan(speed * 0.97);
      const grow = max(settled(rows), (r) => r.heroPx) / idle.heroPx;
      const feet = max(settled(rows), (r) => r.footY);
      expect(grow, `hero ${r2((grow - 1) * 100)} % taller than idle`).toBeLessThan(1.07);
      expect(feet, `feet at ${r2(feet * 100)} % of the screen height`).toBeLessThan(0.755);
      // the along-the-view distance stays within a few %
      expect(min(settled(rows), (r) => r.chest) / idle.chest).toBeGreaterThan(0.92);
    });
  }

  it("running away the camera does not drop far behind (the hero at least 95 % of his idle size)", async () => {
    const idle = (await probeCamera({ ...FIELD, script: [], frames: 30 })).at(-1)!;
    const rows = await probeCamera({ ...FIELD, at: [-5, 20], heroYaw: 0, script: [{ at: 0, move: [0, 1] }], frames: 90, speed: 7.5 });
    const shrink = min(settled(rows), (r) => r.heroPx) / idle.heroPx;
    expect(shrink, `hero at ${r2(shrink * 100)} % of his idle size`).toBeGreaterThan(0.95);
  });
});

describe("camera follow: what must not change", () => {
  it("strafing keeps the sideways lag (the hero ~0.47 m off the view axis at 7.5 m/s)", async () => {
    const rows = await probeCamera({ scene: "field", at: [-12, 35], heroYaw: Math.PI, camYaw: 0, script: [{ at: 0, move: [1, 0] }], frames: 90, speed: 7.5 });
    const side = avg(tail(rows), (r) => r.side);
    expect(side).toBeGreaterThan(0.42);
    expect(side).toBeLessThan(0.52);
  });

  it("a courtyard wall behind the camera still pulls it in, in front of the wall", async () => {
    // the wellspring courtyard: the hero 4 m in from its north wall's inner face, the camera on the wall side
    const z = ZONES.find((d) => d.id === "wellspring")!;
    const nx = Math.sin(z.yaw), nz = Math.cos(z.yaw);
    const rows = await probeCamera({ scene: "field", at: [z.x + nx * (z.hz - 4), z.z + nz * (z.hz - 4)], heroYaw: z.yaw + Math.PI, camYaw: z.yaw + Math.PI, script: [], frames: 40 });
    const last = rows.at(-1)!;
    expect(last.chest).toBeLessThan(4.6); // pulled in from 6.4 m: the wall is ~4.2 m away along the camera ray
    expect(last.chest).toBeGreaterThan(2.5);
  });

  it("arena: at the invisible ring wall the camera keeps its full distance (no pull-in for a wall nobody sees)", async () => {
    // the hero 1.2 m inside the ring wall (r 15-16 m), the camera behind him, well outside it
    const rows = await probeCamera({ scene: "arena", at: [0, -13.8], heroYaw: 0, camYaw: 0, script: [], frames: 30 });
    expect(rows.at(-1)!.chest).toBeCloseTo(6.4, 2);
  });

  it("lock-on framing: strafing or backing off, the target stays 43-52 % across the screen", async () => {
    for (const move of [[1, 0], [0, -1]]) {
      const rows = await probeCamera({ scene: "arena", at: [0, -1], heroYaw: 0, camYaw: 0, script: [{ at: 0, tap: ["lock"] }, { at: 20, move }], frames: 90 });
      const locked = rows.slice(30);
      expect(locked.every((r) => r.lockX !== null)).toBe(true);
      expect(min(locked, (r) => r.lockX!)).toBeGreaterThan(0.43);
      expect(max(locked, (r) => r.lockX!)).toBeLessThan(0.52);
      // and the hero stands where he does unlocked (feet ~72 %), clear of the HP bar (they sank to ~81 %)
      expect(max(locked, (r) => r.footY)).toBeLessThan(0.75);
    }
  });
});

describe("camera lock turn (review of decision #13: faster settle, no harsher swing)", () => {
  const DEG = 180 / Math.PI;
  const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
  // the hero between two imps 4 m either side, locked on the east one, then switched to the west one (180 deg)
  const SWITCH: CameraProbe = {
    scene: "arena", at: [0, -6], heroYaw: Math.PI / 2, camYaw: Math.PI / 2, frames: 90,
    setup: (w) => {
      w.spawn("imp", 1, { x: 4, z: -6 });
      w.spawn("imp", 1, { x: -4, z: -6 });
    },
    script: [{ at: 0, tap: ["lock"] }, { at: 30, tap: ["lockNext"] }],
  };

  for (const hz of [60, 144]) {
    it(`a 180 deg lock switch at ${hz} Hz eases in, peaks at 630 deg/s (945 with the plain 5.25/s ease) and keeps the hero's size and place`, async () => {
      const rows = await probeCamera({ ...SWITCH, hz });
      const start = Math.round((30 * hz) / 60);
      const rates = rows.slice(start).map((r, i) => Math.abs(wrap(r.yaw - rows[start + i - 1]!.yaw)) * hz * DEG);
      expect(Math.max(...rates)).toBeLessThan(640);
      // the first 1/20 s turns ~11 degrees, not 42-70 (no first-step snap)
      expect(Math.abs(wrap(rows[start + Math.round(hz / 20) - 1]!.yaw - rows[start - 1]!.yaw)) * DEG).toBeLessThan(15);
      expect(Math.abs(wrap(rows.at(-1)!.yaw + Math.PI / 2)) * DEG).toBeLessThan(2); // facing the west imp
      const swing = rows.slice(start, start + Math.round((40 * hz) / 60));
      expect(max(swing, (r) => r.chest) - min(swing, (r) => r.chest)).toBeLessThan(0.01);
      expect(max(swing, (r) => r.heroPx) / min(swing, (r) => r.heroPx)).toBeLessThan(1.02);
      expect(max(swing, (r) => Math.abs(r.chestX - 0.5))).toBeLessThan(0.05);
    });
  }

  it("a mouse look while locked is pulled back at the old 3.5/s, not the lock turn's 5.25/s", async () => {
    // locked on the east imp, standing still; a 0.5 rad mouse turn at update 40, then 12 updates (0.2 s)
    const rows = await probeCamera({ ...SWITCH, script: [{ at: 0, tap: ["lock"] }], frames: 53, look: (f) => ({ dx: f === 40 ? 0.5 : 0, dy: 0 }) });
    const off = (i: number) => wrap(rows[i]!.yaw - Math.PI / 2);
    expect(off(40)).toBeCloseTo(0.5 * Math.exp(-3.5 / 60), 2);
    expect(off(52)).toBeCloseTo(0.5 * Math.exp((-3.5 * 13) / 60), 2);
  });
});
