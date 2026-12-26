import { type TransformNode, Vector3 } from "@babylonjs/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { InputHub } from "../src/input/inputHub";
import { parseScript, ScriptInput } from "../src/input/scriptInput";
import { FIELD_SOLIDS } from "../src/sim/ground";
import { heightAt, STAIRS } from "../src/sim/terrain";
import { angle, at, bladePoints, bootContact, floorDepth, heroView, soleDepth, stick, worldRot, type HeroView } from "./helpers/heroMotion";

/**
 * Item #25 (reviews after decision #13's faster run): the hero's legs as drawn, against the floor and the stairs. Each
 * sim step is rendered 4 times and every render measured.
 * - stairs (the rampart stair, 0.55 m risers, 0.75 m treads), up and down, walking and running: a boot on the floor
 *   never has more than 3 cm of its sole over a lower tread (a heel hanging off a nosing; before: up to the whole
 *   sole, 21-63 renders a run), no sole point is inside a step (a toe in a riser; before: up to 0.35 m), and a boot in
 *   its stance stands on its tread (before: lifted a riser in 12-18 renders going up);
 * - the walk (3 m/s) always has a boot on the floor (before: both in the air in 134 of 340 renders) and its landing
 *   heel does not skid along the floor (within 3 cm of it, it moves at most 3 cm).
 * The roll is tests/hero-roll.test.ts.
 */

const R2 = (x: number) => Math.round(x * 1000) / 1000;
const log = (label: string, o: Record<string, unknown>) => console.log(`[#25] ${label} ${JSON.stringify(o)}`);

describe("item #25: feet on the rampart stair", () => {
  let hv: HeroView | null = null;
  afterAll(() => hv?.dispose());

  /** Up (+x) or down (-x) the stair at stick `s` for `frames` (a fresh view): per render, the boots against the steps. */
  async function stairRun(dir: 1 | -1, s: number, frames: number) {
    hv?.dispose();
    const v = (hv = await heroView("field"));
    const w = v.world, z = STAIRS[0]!.z;
    const walk = FIELD_SOLIDS.find((sd) => sd.kind === "walk")!;
    const yaw = dir > 0 ? Math.PI / 2 : -Math.PI / 2;
    if (dir > 0) v.place(-35.5, heightAt(-35.5, z), z, yaw);
    else v.place(-25.6, walk.y1, z, yaw); // on the wall walk, 1.3 m back from the stair's top
    const x0 = STAIRS[0]!.x - 1.0, x1 = STAIRS.at(-1)!.x + 0.2;
    let samples = 0, hang = 0, maxHang = 0, deep = 0, maxDeep = 0, lifted = 0, stances = 0, maxLift = 0, hipJump = 0;
    let prevHip: number | null = null, jumpAt = "";
    for (let i = 0; i < frames; i++) {
      v.step(stick(yaw, s), (k) => {
        const p = w.player.pos;
        v.parts.j.hipR!.computeWorldMatrix(true);
        const hip = v.parts.j.hipR!.absolutePosition.y;
        const onStair = p.x > x0 && p.x < x1;
        if (onStair && prevHip !== null && Math.abs(hip - prevHip) > hipJump) {
          hipJump = Math.abs(hip - prevHip);
          jumpAt = `${i}.${k} x=${p.x.toFixed(2)} y=${p.y.toFixed(2)} ${prevHip.toFixed(2)}->${hip.toFixed(2)}`;
        }
        prevHip = onStair ? hip : null;
        // the stair's gait, not the blend in from standing (the legs part pose, part cycle)
        if (!onStair || !w.player.grounded || v.rig.legWeight() < 0.95) return;
        samples++;
        const soles = v.rig.soles();
        const stance = v.rig.stance();
        soles.forEach((sole, k) => {
          const c = bootContact(w, sole);
          if (c.on) {
            maxHang = Math.max(maxHang, c.overhang);
            if (c.overhang > 0.03) hang++;
          }
          const d = soleDepth(w, sole);
          maxDeep = Math.max(maxDeep, d);
          if (d > 0.02) deep++;
          if (stance[k]) {
            stances++;
            const lift = c.low.y - c.support;
            maxLift = Math.max(maxLift, lift);
            if (lift > 0.05) lifted++;
          }
        });
      });
    }
    return { samples, hang, maxHang: R2(maxHang), deep, maxDeep: R2(maxDeep), stances, lifted, maxLift: R2(maxLift), hipJump: R2(hipJump), jumpAt, endX: R2(w.player.pos.x) };
  }

  for (const [name, dir, s, frames] of [["run up", 1, 1, 60], ["walk up", 1, 0.4, 150], ["run down", -1, 1, 60], ["walk down", -1, 0.4, 150]] as const) {
    it(`${name}: soles on one tread each, never in a riser, planted boots on their tread`, async () => {
      const r = await stairRun(dir, s, frames);
      log(`stair ${name}`, r);
      expect(r.samples).toBeGreaterThan(40);
      expect(r.maxHang, "sole hanging over a nosing (m)").toBeLessThanOrEqual(0.03);
      expect(r.maxDeep, "sole inside a step (m)").toBeLessThanOrEqual(0.02);
      expect(r.lifted, "stance renders with the boot lifted off its tread").toBe(0);
    }, 60000);
  }
});

/**
 * Review of item #25 (stairs, the an-stair-* screens' scripts: up the rampart stair from its foot, or up, a stop on
 * the wall walk, a turn and back down; measured on the stair once the turn is done). Before: running down, the hips
 * rode 0.85 m up and down against the stair's slope (1.3 m walking: level over a tread, then half a metre down in
 * two frames, both boots in the air for 64 renders in a row: "walks on air, then drops"); walking down, a standing
 * sole half over a nosing (0.24 m) and stance boots lifted off their tread (49 renders); going up, a standing knee and
 * shin 0.32-0.35 m into the next riser. Now the steps are a tread long walking (two running: sim/gait.ts stairStride),
 * the hips ride the stair's slope, the boots go to the back of a tread below a riser, the swinging shin clears it.
 */
describe("item #25 review: the stair as the screens play it", () => {
  const SCREENS = {
    "up-run": [{ at: 0, move: [1, 0] }],
    "up-walk": [{ at: 0, move: [0.4, 0] }],
    "down-run": [{ at: 0, move: [1, 0] }, { at: 47, move: [0, 0] }, { at: 62, move: [-1, 0] }],
    "down-walk": [{ at: 0, move: [1, 0] }, { at: 47, move: [0, 0] }, { at: 62, move: [-0.4, 0] }],
  } as const;
  for (const [name, script] of Object.entries(SCREENS)) {
    const down = name.startsWith("down"), walk = name.endsWith("walk");
    it(`${name}: the hips on the stair's slope, no sole over a nosing or in a step, no shin in a riser${walk ? ", always a boot down" : ""}`, async () => {
      const v = await heroView("field");
      const w = v.world, z = STAIRS[0]!.z, J = v.parts.j;
      v.place(-35.5, heightAt(-35.5, z), z, Math.PI / 2);
      const hub = new InputHub([]);
      hub.setScript(new ScriptInput(parseScript(script as never)));
      const x0 = STAIRS[0]!.x - 0.6, x1 = STAIRS.at(-1)!.x + 0.6;
      // the stair's slope: its floor averaged over a tread (0.75 m) around a point
      const ramp = (x: number) => {
        let s = 0;
        for (let i = 0; i <= 30; i++) s += w.floorAt(x - 0.375 + i * 0.025, z, 20);
        return s / 31;
      };
      let hang = 0, deep = 0, shin = 0, lifted = 0, airRun = 0, maxAirRun = 0, lo = Infinity, hi = -Infinity;
      for (let i = 0; i < 160; i++) {
        v.step(hub.sample(0), () => {
          const p = w.player.pos;
          if ((down && i < 75) || !(p.x > x0 && p.x < x1) || !w.player.grounded || v.rig.legWeight() < 0.95) return;
          const hip = at(J.hipR!);
          if (hip.x > STAIRS[1]!.x - 0.3 && hip.x < STAIRS[7]!.x) {
            lo = Math.min(lo, hip.y - ramp(hip.x));
            hi = Math.max(hi, hip.y - ramp(hip.x));
          }
          const stance = v.rig.stance();
          let anyOn = false;
          v.rig.soles().forEach((sole, n) => {
            const c = bootContact(w, sole);
            if (c.on) {
              anyOn = true;
              hang = Math.max(hang, c.overhang);
            }
            deep = Math.max(deep, soleDepth(w, sole));
            if (stance[n] && c.low.y - c.support > 0.05) lifted++;
            const kn = J[n === 0 ? "knR" : "knL"]!;
            for (let y = 0; y >= -0.45; y -= 0.05) for (const sz of [0.06, -0.06]) shin = Math.max(shin, floorDepth(w, at(kn, 0, y, sz)));
          });
          airRun = anyOn ? 0 : airRun + 1;
          maxAirRun = Math.max(maxAirRun, airRun);
        });
      }
      v.dispose();
      const bob = hi - lo;
      log(`stair screen ${name}`, { hang: R2(hang), deep: R2(deep), shin: R2(shin), lifted, maxAirRun, bob: R2(bob) });
      expect(hang, "the low part of a sole over a nosing (m)").toBeLessThanOrEqual(0.03);
      expect(deep, "sole inside a step (m)").toBeLessThanOrEqual(0.02);
      expect(shin, "shin inside a step (m)").toBeLessThanOrEqual(0.06);
      expect(lifted, "stance renders with the boot lifted off its tread").toBe(0);
      if (walk) expect(maxAirRun, "renders in a row with no boot on the floor").toBeLessThanOrEqual(4);
      if (down) expect(bob, "the hips' rise and fall against the stair's slope (m)").toBeLessThanOrEqual(0.3);
    }, 60000);
  }
});

/**
 * Item #25 round 3, the stair as it reads at the game camera. Before: walking down the boots landed with the toe 4-10 cm
 * from a tread's front edge on a knee bent 75-102 degrees (a crouched scramble) and one step had no boot down for 4
 * frames; running up, the first step onto the stair went three treads and the boots stood 4 cm from the back edge, the
 * hips jumping 0.3 m in a quarter frame; the camera's height changed speed by up to 5 cm a frame each riser. The gait
 * clock now brings each boot down mid-tread (sim/gait.ts FOOTFALL.treads).
 * The limits that stay, swept over 12 arrival phases (looser than off a standing start): running, one step of the climb
 * can still take three treads (2 phases of 12 up, 2 down: the clock runs at most `pull` faster, too little to split it;
 * preferring the nearer tread only moved it to mid-stair); walking down, the first landing can be 3 cm from the riser
 * behind or on a knee bent 77 degrees.
 */
describe("item #25 round 3: boots mid-tread, a tread or two a step, a level camera", () => {
  const z = STAIRS[0]!.z;
  /** The stair once up or down from `lead` m before it at stick `s`: each landing on a tread, the camera's height. */
  function climb(v: HeroView, down: boolean, s: number, lead: number, phase: number) {
    const w = v.world, J = v.parts.j;
    const walkY = FIELD_SOLIDS.find((sd) => sd.kind === "walk")!.y1, yaw = down ? -Math.PI / 2 : Math.PI / 2;
    if (down) v.place(-26.8 + lead / 2, walkY, z, yaw); // (the wall walk is 1.5 m wide)
    else v.place(-33.2 - lead, heightAt(-33.2 - lead, z), z, yaw);
    Object.assign(w.gait, { stair: 0, pull: 1 }); // (a placement keeps the last run's stair)
    if (phase >= 0) Object.assign(w.gait, { cycle: phase, prevCycle: phase, still: 0 }); // (moving off keeps it: no restart)
    v.view.camera.cut();
    const x0 = STAIRS[0]!.x - 0.45, x1 = STAIRS.at(-1)!.x + 0.3;
    const lands: { tread: number; heel: number; toe: number; knee: number }[] = [], camY: number[] = [], was = [true, true];
    for (let i = 0; i < (s < 0.9 ? 130 : 70); i++) {
      v.step(stick(yaw, s), (k) => {
        const st = v.rig.stance(), p = w.player.pos;
        if (k === 4 && p.x > x0 && p.x < x1) camY.push(v.camera.position.y);
        v.rig.soles().forEach((sole, n) => {
          const [heel, mid, toe] = sole as [Vector3, Vector3, Vector3];
          // the tread it lands on, its edges read off the floor (a tread proper: not the ground, not the wall walk)
          const y = w.floorAt(mid.x, z, mid.y + 0.2), dir = down ? -1 : 1;
          const edge = (way: number) => {
            let d = 0;
            while (d < 1 && Math.abs(w.floorAt(mid.x + way * d, z, y + 0.1) - y) < 0.03) d += 0.01;
            return mid.x + way * d;
          };
          const back = edge(-dir), front = edge(dir), tread = Math.round((y - w.floorAt(x0 + 0.5, z, 20)) / 0.55);
          if (st[n] && !was[n] && v.rig.legWeight() > 0.95 && Math.abs(front - back) < 0.9 && Math.abs(front - back) > 0.6) {
            const side = n === 0 ? "R" : "L", hip = at(J[`hip${side}`]!), knee = at(J[`kn${side}`]!), ankle = at(J[`kn${side}`]!, 0, -0.53, 0);
            lands.push({ tread, heel: R2((heel.x - back) * dir), toe: R2((front - toe.x) * dir), knee: R2(angle(knee.subtract(hip), ankle.subtract(knee))) });
          }
          was[n] = st[n]!;
        });
      });
    }
    const steps = lands.slice(1).map((l, i) => Math.abs(l.tread - lands[i]!.tread));
    const jolt = Math.max(...camY.slice(2).map((y, i) => Math.abs(y - 2 * camY[i + 1]! + camY[i]!)));
    return { lands, steps, jolt: R2(jolt), minHeel: Math.min(...lands.map((l) => l.heel)), minToe: Math.min(...lands.map((l) => l.toe)), maxKnee: Math.max(...lands.map((l) => l.knee)) };
  }

  for (const [name, down, s] of [["run up", false, 1], ["walk up", false, 0.4], ["run down", true, 1], ["walk down", true, 0.4]] as const) {
    it(`${name}`, async () => {
      const runs: [string, number, number][] = [1.2, 1.5, 1.8].map((lead) => [`${name}, off ${lead} m before the stair`, lead, -1]);
      // ...and arriving in any phase of the cycle (a step is half of it)
      for (let i = 0; i < 12; i++) runs.push([`${name}, cycle ${i}/24 off`, 1.5, i / 24]);
      let long = 0;
      const v = await heroView("field");
      for (const [at0, lead, phase] of runs) {
        const r = climb(v, down, s, lead, phase);
        log(`mid-tread ${at0}`, { n: r.lands.length, steps: r.steps.join(""), minHeel: r.minHeel, minToe: r.minToe, maxKnee: r.maxKnee, jolt: r.jolt });
        expect(r.lands.length, at0).toBeGreaterThanOrEqual(s < 0.9 ? 6 : 3);
        const swept = phase >= 0, most = s < 0.9 ? 1 : 2;
        const over = r.steps.filter((n) => n > most).length;
        if (over) long++;
        expect.soft(over, `${at0}: steps over ${most} treads (${r.steps.join("")})`).toBeLessThanOrEqual(swept && s > 0.9 ? 1 : 0);
        expect.soft(Math.max(...r.steps), `${at0}: treads a step`).toBeLessThanOrEqual(swept && s > 0.9 ? 3 : most);
        expect.soft(r.minHeel, `${at0}: the heel from its tread's back edge as it lands (m)`).toBeGreaterThanOrEqual(name === "walk up" ? 0.04 : !swept ? 0.1 : name === "run up" ? 0.07 : name === "walk down" ? 0.03 : 0.1);
        expect.soft(r.minToe, `${at0}: the toe from its tread's front edge as it lands (m)`).toBeGreaterThanOrEqual(0.15);
        if (down) expect.soft(r.maxKnee, `${at0}: the landing knee's bend (deg)`).toBeLessThanOrEqual(!swept ? 60 : s < 0.9 ? 80 : 65);
        expect.soft(r.jolt, `${at0}: the camera's change of vertical speed in a frame (m / frame)`).toBeLessThanOrEqual(0.012);
      }
      v.dispose();
      expect(long, `${name}: runs with a step of three treads`).toBeLessThanOrEqual(s < 0.9 ? 0 : 2);
    }, 90000);
  }
});

describe("item #25: turning round at the stair's top", () => {
  /**
   * Up the stair, a stop on the wall walk, a turn and a run back down (the an-stair-down-run screen): the run line
   * turned across the 0.9 m wide stair ran off its side and planned the boots on the ground 5 m below, and the hips
   * sank into the stair, out of sight. The hips stay within reach of the feet's floor the whole way.
   */
  it("the hips never leave the floor's reach, the soles never enter a step", async () => {
    const v = await heroView("field");
    const w = v.world, z = STAIRS[0]!.z;
    v.place(-35.5, heightAt(-35.5, z), z, Math.PI / 2);
    const hub = new InputHub([]);
    hub.setScript(new ScriptInput(parseScript([{ at: 0, move: [1, 0] }, { at: 47, move: [0, 0] }, { at: 62, move: [-1, 0] }])));
    let lowHip = Infinity, highHip = -Infinity, deep = 0;
    for (let i = 0; i < 110; i++) {
      v.step(hub.sample(0), () => {
        if (!w.player.grounded) return;
        v.parts.j.hipR!.computeWorldMatrix(true);
        const over = v.parts.j.hipR!.absolutePosition.y - w.floorAt(w.player.pos.x, w.player.pos.z, w.player.pos.y + 0.05);
        lowHip = Math.min(lowHip, over);
        highHip = Math.max(highHip, over);
        if (v.rig.legWeight() > 0.95) for (const sole of v.rig.soles()) deep = Math.max(deep, soleDepth(w, sole));
      });
    }
    v.dispose();
    log("stair turn round", { lowHip: R2(lowHip), highHip: R2(highHip), deep: R2(deep) });
    expect(lowHip, "hip joint over the floor under him (m)").toBeGreaterThan(0.25);
    expect(highHip).toBeLessThan(1.6);
    expect(deep, "sole inside a step (m)").toBeLessThanOrEqual(0.02);
  }, 60000);
});

describe("item #25: the walk and the run on flat ground", () => {
  let hv: HeroView;
  beforeAll(async () => { hv = await heroView("arena"); }, 60000);
  afterAll(() => hv.dispose());

  /** Straight along -z from z 13 at stick `s` (Quick Run when `quick`), measured from frame `from` on. */
  function flat(s: number, quick: boolean, frames: number, from: number) {
    const w = hv.world;
    hv.place(0, 0, 13, Math.PI);
    let samples = 0, air = 0, speed = 0;
    let slide = 0;
    const touched: Record<string, Vector3 | null> = {};
    const kneeAtContact: number[] = [], kneeMid: number[] = [], hipContact: number[] = [], hipMid: number[] = [], headMid: number[] = [], headAir: number[] = [];
    let kneeStance = 0;
    const armFwd: number[] = [], bladeUp: number[] = [], bladeOverHip: number[] = [];
    const wasStance = [false, false];
    const elR: number[] = [], elL: number[] = [], armR: number[] = [], twist: number[] = [], tipH: number[] = [], tipBack: number[] = [];
    for (let i = 0; i < frames; i++) {
      hv.step(stick(Math.PI, s, 0, { quick }), () => {
        if (i < from) return;
        samples++;
        speed += Math.hypot(w.player.vel.x, w.player.vel.z);
        const soles = hv.rig.soles();
        const lows = soles.map((sl) => Math.min(...sl.map((p) => p.y)));
        if (lows.every((y) => y > 0.02)) air++;
        soles.forEach((sl, k) => {
          const heel = sl[0]!, key = "h" + k;
          if (heel.y < 0.03) {
            touched[key] ??= heel.clone();
            slide = Math.max(slide, Math.hypot(heel.x - touched[key]!.x, heel.z - touched[key]!.z));
          } else touched[key] = null;
        });
        const J = hv.parts.j;
        const stance = hv.rig.stance();
        const head = at(J.head!, 0, 0.26, 0).y;
        if (!stance[0] && !stance[1]) headAir.push(head);
        (["R", "L"] as const).forEach((side, k) => {
          if (stance[k]) {
            const hip = at(J[`hip${side}`]!), knee = at(J[`kn${side}`]!), ankle = at(J[`kn${side}`]!, 0, -0.53, 0);
            const bend = angle(knee.subtract(hip), ankle.subtract(knee));
            // (a touch-down seen, not a stance already under way as the sampling starts: that one read as a 64-75
            // degree "contact" when the file ran filtered, the cycle's phase differing)
            if (!wasStance[k] && samples > 1) {
              kneeAtContact.push(bend);
              hipContact.push(hip.y);
            }
            kneeStance = Math.max(kneeStance, bend);
            // mid-stance: the sole's middle under the hip joint (facing -z)
            if (Math.abs((soles[k]![1]!.z - hip.z)) < 0.05) {
              kneeMid.push(bend);
              hipMid.push(hip.y);
              headMid.push(head);
            }
          }
          wasStance[k] = !!stance[k];
        });
        const sh = at(J.shR!), el = at(J.elR!), wr = at(J.wrR!);
        elR.push(angle(el.subtract(sh), wr.subtract(el)));
        armR.push(angle(el.subtract(sh), new Vector3(0, -1, 0)));
        const ua = el.subtract(sh).normalize();
        armFwd.push((Math.asin(Math.max(-1, Math.min(1, -ua.z))) * 180) / Math.PI); // facing -z: forward is -z
        const shl = at(J.shL!), ell = at(J.elL!), hl = at(hv.parts.handL);
        elL.push(angle(ell.subtract(shl), hl.subtract(ell)));
        const fwdYaw = (n: typeof J.torso) => {
          const f = Vector3.Forward().rotateByQuaternionToRef(worldRot(n!), new Vector3());
          return Math.atan2(f.x, f.z);
        };
        let tw = fwdYaw(J.torso) - fwdYaw(hv.parts.hips);
        tw = Math.atan2(Math.sin(tw), Math.cos(tw));
        twist.push((tw * 180) / Math.PI);
        const b = bladePoints(hv.parts);
        if (b.shown) {
          const tip = b.pts.at(-1)!, grip = b.pts[0]!;
          tipH.push(tip.y);
          // facing -z: back is +z
          tipBack.push((tip.z - grip.z) / Vector3.Distance(tip, grip));
          bladeUp.push((Math.asin((tip.y - grip.y) / Vector3.Distance(tip, grip)) * 180) / Math.PI);
          // the blade behind the hips over the hip joints (under them it crossed the thighs)
          const hipR = at(J.hipR!), hipY = Math.min(hipR.y, at(J.hipL!).y);
          for (const p of b.pts) if (p.z > hipR.z) bladeOverHip.push(p.y - hipY);
        }
      });
    }
    const mm = (a: number[]) => ({ min: R2(Math.min(...a)), max: R2(Math.max(...a)) });
    const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
    return {
      speed: R2(speed / samples), air, samples, slide: R2(slide),
      kneeStanceMax: R2(kneeStance),
      kneeAtContact: kneeAtContact.length ? { avg: R2(kneeAtContact.reduce((a, b) => a + b) / kneeAtContact.length), max: R2(Math.max(...kneeAtContact)) } : null,
      kneeMid: kneeMid.length ? mm(kneeMid) : null,
      pelvisDip: hipMid.length && hipContact.length ? R2(avg(hipContact) - avg(hipMid)) : null,
      headMidVsAir: headMid.length && headAir.length ? R2(avg(headAir) - avg(headMid)) : null,
      elbowR: mm(elR), elbowL: mm(elL), upperArmR: mm(armR), swordArmSwing: R2(Math.max(...armFwd) - Math.min(...armFwd)),
      torsoTwist: R2(Math.max(...twist) - Math.min(...twist)), twistMin: R2(Math.min(...twist)), twistMax: R2(Math.max(...twist)),
      bladeUp: bladeUp.length ? mm(bladeUp) : null, bladeOverHip: bladeOverHip.length ? R2(Math.min(...bladeOverHip)) : null,
      bladeTipY: tipH.length ? mm(tipH) : null, bladeBack: tipBack.length ? mm(tipBack) : null,
    };
  }

  it("walking (3 m/s): a boot is on the floor in every render, the landing heel does not skid", () => {
    const r = flat(0.27, false, 130, 45);
    log("walk", r);
    expect(r.speed).toBeCloseTo(3, 0);
    expect(r.air, "renders with both boots off the floor").toBe(0);
    expect(r.slide, "a heel within 3 cm of the floor moving along it (m)").toBeLessThanOrEqual(0.03);
  }, 30000);

  /**
   * The upper body (before: the sword arm held straight back at shoulder height, 92 degrees off hanging, the elbow
   * fixed at 20; the free arm's elbow opening to 52 at the walk; the shoulders turning 7 degrees): bent elbows, the
   * sword arm low with its blade trailing over the floor, the shoulders turning against the hips; the Quick Run's
   * support knee not crouched at contact.
   */
  it("running (11.25 m/s) and Quick Running (18 m/s): bent elbows, the sword carried low, the blade clear of the floor", () => {
    const walk = flat(0.27, false, 100, 45);
    const run = flat(1, false, 90, 45);
    log("run", run);
    const qr = flat(1, true, 76, 45);
    log("quick run", qr);
    expect(run.speed).toBeGreaterThan(11);
    expect(qr.speed).toBeGreaterThan(17.5);
    for (const [name, r] of [["walk", walk], ["run", run], ["quick run", qr]] as const) {
      expect(r.upperArmR.max, `${name}: sword arm off hanging (deg)`).toBeLessThan(75);
      expect(r.elbowR.min, `${name}: sword elbow bent (deg)`).toBeGreaterThan(20);
      expect(r.elbowL.min, `${name}: free elbow bent (deg)`).toBeGreaterThan(name === "walk" ? 15 : 45);
      expect(r.bladeTipY!.min, `${name}: blade tip over the floor (m)`).toBeGreaterThan(0.15);
      expect(r.torsoTwist, `${name}: shoulders turning against the hips (deg, both ways)`).toBeGreaterThan(6);
      // (up to +-15 degrees: the item #25 review asked for that even turn at the run)
      expect(r.torsoTwist).toBeLessThan(32);
    }
    expect(qr.kneeAtContact!.max, "Quick Run: support knee bend at contact (deg)").toBeLessThan(35);
  }, 60000);

  /**
   * Review of item #25 (run): the stance leg was straight at mid-stance and the head highest at contact (an inverted
   * bob: the hips rose through the stance, 0.4 cm under contact at mid-stance, 0.8 cm under it in flight); the torso
   * turned one way only; the sword arm was locked and its blade (5-13 degrees tip-down) crossed both thighs. Now:
   * the pelvis a few cm lower at mid-stance than at contact and the head lower there than in flight, the knee bent
   * at contact and bending on through the stance, the shoulders turning evenly both ways, the sword arm swinging,
   * its blade trailing tip-up over the hips. (The boot is rigid with the shin, no ankle joint in the model contract:
   * with the sole's middle under the hip the heel is up and the knee bends 60-85 degrees, never the 30-40 of a
   * runner's flat foot; the 30-40 degree knee shows at the flat-boot landing.)
   */
  it("running: the pelvis low at mid-stance, the knee bending through the stance, an even shoulder turn, the sword arm swinging, the blade tip-up", () => {
    const run = flat(1, false, 90, 45);
    log("run body", { kneeAtContact: run.kneeAtContact, kneeMid: run.kneeMid, pelvisDip: run.pelvisDip, headMidVsAir: run.headMidVsAir, twist: [run.twistMin, run.twistMax], swordArmSwing: run.swordArmSwing, bladeUp: run.bladeUp, bladeOverHip: run.bladeOverHip });
    expect(run.kneeAtContact!.avg, "knee bend at contact (deg)").toBeGreaterThan(15);
    expect(run.kneeAtContact!.max).toBeLessThan(45);
    expect(run.kneeMid!.min, "knee bend at mid-stance (deg)").toBeGreaterThan(run.kneeAtContact!.max + 20);
    expect(run.kneeMid!.max).toBeLessThan(85);
    expect(run.pelvisDip!, "pelvis lower at mid-stance than at contact (m)").toBeGreaterThan(0.025);
    expect(run.headMidVsAir!, "head lower at mid-stance than in flight (m)").toBeGreaterThan(0.04);
    expect(Math.abs(run.twistMin + run.twistMax), "shoulder turn even both ways (deg)").toBeLessThan(5);
    expect(run.twistMax).toBeGreaterThan(8);
    expect(run.twistMax).toBeLessThan(18);
    expect(run.swordArmSwing, "sword arm swing (deg)").toBeGreaterThan(14);
    expect(run.bladeUp!.min, "blade trailing tip-up (deg over level)").toBeGreaterThan(10);
    expect(run.bladeOverHip!, "blade behind the hips over the hip joints (m)").toBeGreaterThan(-0.05);
  }, 60000);
});

describe("item #25 round 3: the coat tails and the trailing details of the run", () => {
  let hv: HeroView;
  beforeAll(async () => { hv = await heroView("arena"); }, 60000);
  afterAll(() => hv.dispose());

  /** Straight along -z: the tails against the trailing blade, the head's nod, the far elbow, the push-off leg. */
  function trail(quick: boolean) {
    const J = hv.parts.j, tails = (hv.rig as unknown as { tails: Record<"R" | "L", TransformNode> }).tails;
    hv.place(0, 0, 13, Math.PI);
    let over = -Infinity, flare = 0, least = Infinity, jump = 0, elbow = 0, push = Infinity;
    const nod: number[] = [], was: Record<string, number> = {};
    for (let i = 0; i < (quick ? 75 : 95); i++) {
      hv.step(stick(Math.PI, 1, 0, { quick }), () => {
        if (i < 35) return;
        const { pts } = bladePoints(hv.parts, 2), grip = pts[0]!, tip = pts[1]!;
        for (const side of ["R", "L"] as const) {
          const top = at(tails[side]), end = at(tails[side], side === "R" ? 0.23 : -0.23, -0.7, -0.34); // (its hem's middle)
          const turn = (Math.atan2(end.z - top.z, top.y - end.y) * 180) / Math.PI;
          flare = Math.max(flare, turn);
          least = Math.min(least, turn);
          if (was[side] !== undefined) jump = Math.max(jump, Math.abs(turn - was[side]!));
          was[side] = turn;
          for (let k = 3; k <= 10; k++) {
            const p = Vector3.Lerp(top, end, k / 10), s = (p.z - grip.z) / (tip.z - grip.z);
            if (s > 0 && s < 1) over = Math.max(over, p.y - (grip.y + s * (tip.y - grip.y)));
          }
          const hip = at(J[`hip${side}`]!), knee = at(J[`kn${side}`]!), ankle = at(J[`kn${side}`]!, 0, -0.53, 0);
          if (ankle.z - hip.z > 0.25) push = Math.min(push, angle(knee.subtract(hip), ankle.subtract(knee)));
        }
        const f = Vector3.Forward().rotateByQuaternionToRef(worldRot(J.head!), new Vector3());
        nod.push((Math.asin(f.y) * 180) / Math.PI);
        elbow = Math.max(elbow, Math.abs(at(J.elL!).x - at(J.shL!).x));
      });
    }
    return { over: R2(over), flare: R2(flare), sway: R2(flare - least), jump: R2(jump), nod: R2(Math.max(...nod) - Math.min(...nod)), elbow: R2(elbow), push: R2(push) };
  }

  for (const [name, quick] of [["running", false], ["Quick Running", true]] as const) {
    it(`${name}: the tails hang under the trailing blade`, () => {
      const r = trail(quick);
      log(`trail ${name}`, r);
      expect.soft(r.over, `${name}: the tails over the blade's line, seen from the side (m)`).toBeLessThanOrEqual(0);
      expect.soft(r.flare, `${name}: a tail's hem out behind him (deg from hanging)`).toBeLessThanOrEqual(55);
      expect.soft(r.sway, `${name}: the tails sway (deg)`).toBeGreaterThanOrEqual(6);
      expect.soft(r.jump, `${name}: a tail turned in a quarter frame (deg)`).toBeLessThanOrEqual(1.5);
    });
  }
});
