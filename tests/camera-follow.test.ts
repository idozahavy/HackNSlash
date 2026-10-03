import { describe, expect, it } from "vitest";
import { RUIN_WALLS, ZONES } from "../src/sim/terrain";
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
    // open ground: no wall climb (decision 11a), the player's pitch and height
    expect(last.elev).toBeCloseTo(0.3, 3);
    expect(last.camUp).toBeCloseTo(1.5 + 6.4 * Math.sin(0.3), 2);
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

/**
 * Decision 11a: with a wall behind it the camera rises and looks down over the hero instead of closing in
 * (it used to pull in to ~1.2-1.4 m from his chest, his feet under the HP bar, and slip into the wall).
 * The wellspring courtyard: its north wall (9.2 m+) behind the camera, the hero facing away from it.
 */
describe("camera near walls (decision 11a)", () => {
  const ws = ZONES.find((d) => d.id === "wellspring")!;
  const sy = Math.sin(ws.yaw), cy = Math.cos(ws.yaw);
  /** Zone-local (across, along its yaw) to world. */
  const at = (lx: number, lz: number): [number, number] => [ws.x + lx * cy + lz * sy, ws.z - lx * sy + lz * cy];
  const toWall = { scene: "field", heroYaw: ws.yaw + Math.PI, camYaw: ws.yaw + Math.PI } as const;
  /** The HP bar's top edge is at 83.6 % of the screen height (1280x720): the feet stay over it with a margin. */
  const FEET_MAX = 0.8;
  /** His size on screen standing in the open (heroBox: a steep camera sees his depth as well as his height). */
  const idleBox = async () => (await probeCamera({ ...FIELD, script: [], frames: 30 })).at(-1)!.heroBox;

  /** How far the hero stands in front of the north wall's inner face (m). */
  const fromWall = (r: CameraRow) => ws.hz - ((r.hero.x - ws.x) * sy + (r.hero.z - ws.z) * cy);
  /** Elevation changes from one rendered frame to the next (rad). */
  const steps = (rows: CameraRow[], f: (r: CameraRow) => number) => rows.slice(1).map((r, i) => Math.abs(f(r) - f(rows[i]!)));

  for (const hz of [60, 144]) {
    for (const d of [2, 3, 4]) {
      it(`the hero ${d} m from the wall at ${hz} Hz: the camera rises, he keeps his size (15 %) and his feet stay over the HP bar`, async () => {
        const idle = await idleBox();
        const rows = await probeCamera({ ...toWall, at: at(0, ws.hz - d), script: [], frames: 40, hz });
        const last = rows.at(-1)!;
        expect(last.heroBox / idle, `size ${r2(last.heroBox / idle)}`).toBeGreaterThan(0.85);
        expect(last.heroBox / idle, `size ${r2(last.heroBox / idle)}`).toBeLessThan(1.15);
        expect(last.chest).toBeGreaterThan(4); // it does not close in on him from above either
        expect(last.footY).toBeLessThan(FEET_MAX);
        expect(last.camUp).toBeGreaterThan(4.5); // up the wall, not down at his back
        expect(last.elev).toBeGreaterThan(0.6); // looking down over him
        expect(rows.some((r) => r.inSolid || r.overWall)).toBe(false);
      });
    }

    it(`closer than 2 m at ${hz} Hz the climb stops at 69 deg: he grows (x1.4 at 1.5 m, x2.4 at 1 m; was x3.9 / x5.9), feet still over the HP bar`, async () => {
      const idle = await idleBox();
      for (const [d, most] of [[1.5, 1.5], [1, 2.5]] as const) {
        const rows = await probeCamera({ ...toWall, at: at(0, ws.hz - d), script: [], frames: 40, hz });
        const last = rows.at(-1)!;
        expect(last.heroBox / idle, `${d} m: size ${r2(last.heroBox / idle)}`).toBeLessThan(most);
        expect(last.elev).toBeLessThan(1.2 + 0.02);
        expect(last.footY).toBeLessThan(FEET_MAX);
        expect(rows.some((r) => r.inSolid || r.overWall)).toBe(false);
      }
    });

    it(`running at the camera into the wall at ${hz} Hz: his size holds (15 %) until 2 m from it, feet over the HP bar, never in the wall`, async () => {
      const idle = await idleBox();
      const rows = settled(await probeCamera({ ...toWall, heroYaw: ws.yaw, at: at(0, -3), script: TOWARD, frames: 75, speed: 7.5, hz }));
      const far = rows.filter((r) => fromWall(r) >= 2);
      expect(far.length).toBeGreaterThan(20);
      const big = max(far, (r) => r.heroBox) / idle, small = min(far, (r) => r.heroBox) / idle;
      expect(big, `largest ${r2(big)}`).toBeLessThan(1.15);
      expect(small, `smallest ${r2(small)}`).toBeGreaterThan(0.85);
      expect(max(rows, (r) => r.footY)).toBeLessThan(FEET_MAX);
      expect(rows.filter((r) => r.inSolid || r.overWall)).toHaveLength(0);
    });

    for (const turn of [3, 7, 15]) {
      it(`turning the camera into the wall 1.5 m behind him at ${turn} rad/s (${hz} Hz): the pitch tilts at most 3 rad/s, never jumps, never in the wall`, async () => {
        const turnFor = Math.PI / 2 / turn; // s: from looking along the wall to facing away from it
        const rows = await probeCamera({
          ...toWall, at: at(0, ws.hz - 1.5), camYaw: ws.yaw + Math.PI / 2, script: [], frames: Math.ceil(turnFor * 60) + 50, hz,
          look: (i, dt) => ({ dx: i / hz >= 10 / 60 && i / hz < 10 / 60 + turnFor ? turn * dt : 0, dy: 0 }),
        });
        const pitchStep = Math.max(...steps(settled(rows), (x) => x.elev));
        expect(pitchStep, `largest pitch step ${r2((pitchStep * 180) / Math.PI)} deg`).toBeLessThan((3 / hz) * 1.15);
        expect(rows.at(-1)!.elev).toBeGreaterThan(1.1); // it did climb
        expect(rows.filter((r) => r.inSolid || r.overWall)).toHaveLength(0);
      });
    }

    it(`never inside a solid or over a wall top at ${hz} Hz: a corner, the doorway (lintel 4.2 m) as its gate drops, the low wall`, async () => {
      const lw = RUIN_WALLS[4]!; // 2.3 m ledge-practice wall
      const nx = Math.sin(lw.yaw), nz = Math.cos(lw.yaw);
      const cases: Parameters<typeof probeCamera>[0][] = [
        { ...toWall, heroYaw: ws.yaw + Math.PI * 1.25, camYaw: ws.yaw + Math.PI * 1.25, at: at(ws.hx - 1.5, ws.hz - 1.5), script: [], frames: 40 },
        { scene: "field", heroYaw: ws.yaw - Math.PI / 2, camYaw: ws.yaw - Math.PI / 2, at: at(ws.hx + 5.6, 0), script: [{ at: 0, move: [0, 1] }], frames: 75, speed: 7.5 },
        { scene: "field", heroYaw: lw.yaw + Math.PI, camYaw: lw.yaw + Math.PI, at: [lw.x - nx * (lw.thick / 2 + 1.5), lw.z - nz * (lw.thick / 2 + 1.5)], script: [], frames: 40 },
      ];
      for (const p of cases) {
        const rows = await probeCamera({ ...p, hz });
        expect(rows.filter((r) => r.inSolid || r.overWall)).toHaveLength(0);
        expect(max(settled(rows), (r) => r.footY)).toBeLessThan(FEET_MAX);
      }
    });
  }

  it("locked on with the back to the wall: the target and the hero both on screen, his feet near the HP bar at worst", async () => {
    for (const d of [1.5, 3]) {
      const rows = await probeCamera({
        ...toWall, at: at(0, ws.hz - d), frames: 70,
        script: [{ at: 2, tap: ["lock"] }, { at: 30, move: [1, 0] }, { at: 50, move: [-1, 0] }],
        setup: (w) => { const [x, z] = at(0.5, ws.hz - d - 5); w.spawn("brute", 1, { x, z }); },
      });
      const locked = rows.slice(25); // the re-aim eases in over ~0.3 s
      expect(locked.every((r) => r.lockX !== null)).toBe(true);
      expect(min(locked, (r) => r.lockX!)).toBeGreaterThan(0.3);
      expect(max(locked, (r) => r.lockX!)).toBeLessThan(0.7);
      expect(min(locked, (r) => r.lockY!)).toBeGreaterThan(0.08);
      expect(max(locked, (r) => r.footY)).toBeLessThan(0.86);
      expect(rows.some((r) => r.inSolid || r.overWall)).toBe(false);
    }
  });

  for (const hz of [60, 144]) {
    it(`locking on while climbed (3 m from the wall, ${hz} Hz) turns the view no faster than in the open: under 1.5 deg a frame`, async () => {
      for (const [p, label] of [
        [{ ...toWall, at: at(0, ws.hz - 3) }, "wall"],
        [{ scene: "field", heroYaw: Math.PI, camYaw: Math.PI, at: [-5, 45] }, "open"],
      ] as const) {
        const [tx, tz] = label === "wall" ? at(0.5, ws.hz - 8) : [-4.5, 40];
        const rows = await probeCamera({ ...p, frames: 60, hz, script: [{ at: 20, tap: ["lock"] }], setup: (w) => { w.spawn("brute", 1, { x: tx, z: tz }); } });
        const step = Math.max(...steps(rows.slice(10), (r) => r.viewElev));
        expect(step, `${label}: largest view step ${r2((step * 180) / Math.PI)} deg`).toBeLessThan((1.5 * Math.PI) / 180);
      }
    });
  }

  it("a gate dropping behind the camera cuts to the climbed pose at most at 69 deg, never inside it", async () => {
    // the east doorway from 5.6 m outside: the gate drops once he is in, between him and the camera
    const rows = await probeCamera({ scene: "field", heroYaw: ws.yaw - Math.PI / 2, camYaw: ws.yaw - Math.PI / 2, at: at(ws.hx + 5.6, 0), script: [{ at: 0, move: [0, 1] }], frames: 75, speed: 7.5 });
    const jump = Math.max(...steps(rows, (r) => r.elev));
    expect(jump).toBeGreaterThan(0.3); // the cut happened (the camera was outside the sealed doorway)
    expect(max(rows, (r) => r.elev)).toBeLessThan(1.2 + 0.03);
    expect(rows.filter((r) => r.inSolid || r.overWall)).toHaveLength(0);
  });
});
