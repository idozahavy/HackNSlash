import { Vector3 } from "@babylonjs/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { InputHub } from "../src/input/inputHub";
import { parseScript, ScriptInput } from "../src/input/scriptInput";
import { FIELD_SOLIDS } from "../src/sim/ground";
import { heightAt, STAIRS } from "../src/sim/terrain";
import { angle, at, bladePoints, bootContact, heroView, soleDepth, stick, worldRot, type HeroView } from "./helpers/heroMotion";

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
    const kneeAtContact: number[] = [];
    let kneeStance = 0;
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
        (["R", "L"] as const).forEach((side, k) => {
          if (stance[k]) {
            const hip = at(J[`hip${side}`]!), knee = at(J[`kn${side}`]!), ankle = at(J[`kn${side}`]!, 0, -0.53, 0);
            const bend = angle(knee.subtract(hip), ankle.subtract(knee));
            if (!wasStance[k]) kneeAtContact.push(bend);
            kneeStance = Math.max(kneeStance, bend);
          }
          wasStance[k] = !!stance[k];
        });
        const sh = at(J.shR!), el = at(J.elR!), wr = at(J.wrR!);
        elR.push(angle(el.subtract(sh), wr.subtract(el)));
        armR.push(angle(el.subtract(sh), new Vector3(0, -1, 0)));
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
        }
      });
    }
    const mm = (a: number[]) => ({ min: R2(Math.min(...a)), max: R2(Math.max(...a)) });
    return {
      speed: R2(speed / samples), air, samples, slide: R2(slide),
      kneeStanceMax: R2(kneeStance),
      kneeAtContact: kneeAtContact.length ? { avg: R2(kneeAtContact.reduce((a, b) => a + b) / kneeAtContact.length), max: R2(Math.max(...kneeAtContact)) } : null,
      elbowR: mm(elR), elbowL: mm(elL), upperArmR: mm(armR), torsoTwist: R2(Math.max(...twist) - Math.min(...twist)),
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
      expect(r.torsoTwist).toBeLessThan(25);
    }
    expect(qr.kneeAtContact!.max, "Quick Run: support knee bend at contact (deg)").toBeLessThan(35);
  }, 60000);
});
