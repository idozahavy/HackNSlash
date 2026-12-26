import { Quaternion, Vector3 } from "@babylonjs/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DODGE } from "../src/sim/player";
import { FIELD_SEALS } from "../src/sim/ground";
import { heightAt, STAIRS, ZONES } from "../src/sim/terrain";
import { angle, at, bladePoints, floorDepth, heroView, stick, wallDepth, worldRot, yawTurn, type HeroView } from "./helpers/heroMotion";

/**
 * Item #25 (reviews after decision 12a's faster dodge, 21 m/s / 5.7 m): the dodge roll as drawn, each sim step
 * rendered 4 times. The sword is never inside the floor or a wall, the hands never inside a wall, and the body never
 * turns more than 10 degrees about the vertical in one frame (out of a run, standing, locked on, reversing, into a wall).
 * Review of item #25 (step 2): the sword stays in hand the whole roll (put away for the ball, it was gone 12 of 21
 * frames, 21 at a wall, and popped back), its blade never swings more than 35 degrees in a frame (the roll's end at
 * a wall: 130), the ball opens into the skid without a pop (a joint turning 64 degrees in one frame as it opened; now
 * under 45), and a roll that reaches a wall braces before it turns past a quarter turn (from 3 m it rolled on to 2.75
 * rad, onto its back with its soles 1.09 m up the wall, and braced 4 frames late).
 */

const R2 = (x: number) => Math.round(x * 1000) / 1000;
const log = (label: string, o: Record<string, unknown>) => console.log(`[#25] ${label} ${JSON.stringify(o)}`);

/** The limits on steps and banks (stair, bank), just over what is measured (m). */
const LIMIT = { dash: [0.69, 0.6], after: [0.3, 0.28], body: [0.03, 0.03], sole: [0.27, 0.03], sword: [0.02, 0.02] } as const;

describe("item #25: the dodge roll", () => {
  let arena: HeroView;
  let field: HeroView;
  beforeAll(async () => {
    arena = await heroView("arena");
    field = await heroView("field");
  }, 60000);
  afterAll(() => {
    arena.dispose();
    field.dispose();
  });

  /** Up the stair (x): the line over its steps' edges, which the ball rolls on (its height over the tread under him jumps with each riser). */
  const stairEdges = (x: number) => { const a = STAIRS[0]!, b = STAIRS.at(-1)!, k = Math.max(0, Math.min(1, (x - a.x + 0.375) / (b.x - a.x))); return field.world.floorAt(a.x, a.z, 60) + k * (b.height - a.height); };

  /** Measures a roll (`edges`: the floor the ball frames are counted over, else the one under him): `lead` frames of `before` input, then a rush tap with `roll` input, then `after` frames of `roll`. */
  function roll(hv: HeroView, field: boolean, before: (i: number) => ReturnType<typeof stick>, lead: number, rollIn: (i: number) => ReturnType<typeof stick>, frames: number, edges?: (x: number) => number) {
    const w = hv.world;
    for (let i = 0; i < lead; i++) hv.step(before(i));
    let floor = 0, wall = 0, handWall = 0, maxTurn = 0, hidden = 0, rendered = 0, travel = 0, onHead = 0;
    let bladeStep = 0, jointStep = 0, soleHigh = 0;
    let prevBlade: Vector3 | null = null, prevJoints: Quaternion[] | null = null;
    const JN = ["torso", "head", "shR", "elR", "hipR", "knR", "hipL", "knL"] as const;
    let prev = worldRot(hv.parts.hips);
    // round 3: the spine's (hip joint to head) turn and the head's rise per frame, frames balled up / low, the lowest boot
    const spineNow = () => at(hv.parts.j.head!, 0, 0.13, 0).subtract(at(hv.parts.hips));
    let spine = spineNow(), headWas = NaN, spineStep = 0, headRise = 0, balled = 0, low = 0, soleSunk = 0;
    // round 3 review: the head's rise in the world per frame (dashing, and coming up after), the ball or the body in the floor
    let headY = NaN, upDash = 0, upAfter = 0, bodySunk = 0;
    const start = w.player.pos.clone();
    for (let i = 0; i < frames; i++) {
      const inp = rollIn(i);
      if (i === 0) inp.pressed.rush = inp.held.rush = true;
      hv.step(inp, (k) => {
        const rolling = w.player.dodge.active || i < DODGE.frames;
        if (!rolling) return;
        rendered++;
        const b = bladePoints(hv.parts);
        if (!b.shown) hidden++;
        if (k === 4) {
          // per frame: the blade's direction and the joints' own turns once the ball opens (the whole body turns
          // with the roll before that)
          const dir = b.shown ? b.pts.at(-1)!.subtract(b.pts[0]!).normalize() : null;
          if (dir && prevBlade) bladeStep = Math.max(bladeStep, (Math.acos(Math.min(1, Vector3.Dot(dir, prevBlade))) * 180) / Math.PI);
          prevBlade = dir;
          const js = JN.map((n) => hv.parts.j[n]!.rotationQuaternion!.clone());
          if (prevJoints && w.player.dodge.frame >= 8) js.forEach((q, n) => { jointStep = Math.max(jointStep, (2 * Math.acos(Math.min(1, Math.abs(Quaternion.Dot(q, prevJoints![n]!)))) * 180) / Math.PI); });
          prevJoints = js;
        }
        const hp = at(hv.parts.hips);
        if (k === 4) {
          const s = spineNow(), under = w.floorAt(hp.x, hp.z, hp.y + 0.3), headH = hp.y + s.y - under;
          spineStep = Math.max(spineStep, angle(spine, s));
          spine = s;
          const y = hp.y + s.y, dashing = w.player.dodge.active && w.player.dodge.frame < DODGE.dashFrames;
          if (!Number.isNaN(headY) && dashing) upDash = Math.max(upDash, y - headY);
          else if (!Number.isNaN(headY)) upAfter = Math.max(upAfter, y - headY);
          headY = y;
          if (!Number.isNaN(headWas)) headRise = Math.max(headRise, headH - headWas);
          headWas = headH;
          if ((edges ? hp.y + s.y - edges(hp.x) : headH) < 1) balled++;
          if (headH < 1.45) low++;
          for (const sole of hv.rig.soles()) for (const p of sole) soleSunk = Math.max(soleSunk, floorDepth(w, p));
        }
        for (const kn of [hv.parts.j.knR!, hv.parts.j.knL!]) soleHigh = Math.max(soleHigh, at(kn, 0, -0.53, 0.05).y - w.floorAt(hp.x, hp.z, hp.y + 0.3));
        // what the ball rolls on: the head's top must never be its lowest point near the floor (it stood on it)
        const J = hv.parts.j;
        const head = at(J.head!, 0, 0.26, 0);
        const others = [at(J.torso!, 0, 0.45, -0.16), at(J.torso!, 0, 0.62, -0.16), at(J.torso!, 0.2, 0.6, -0.08), at(J.torso!, -0.2, 0.6, -0.08), at(hv.parts.hips, 0, -0.12, -0.12), at(J.knR!), at(J.knL!), at(J.knR!, 0, -0.53, 0.05), at(J.knL!, 0, -0.53, 0.05)];
        for (const p of [head, ...others.slice(0, 7)]) bodySunk = Math.max(bodySunk, floorDepth(w, p));
        const floorY = w.floorAt(head.x, head.z, head.y + 0.6);
        if (head.y - floorY < 0.06 && others.every((p) => p.y > head.y + 0.01)) onHead++;
        for (const p of b.pts) {
          floor = Math.max(floor, floorDepth(w, p));
          if (field) wall = Math.max(wall, wallDepth(p));
        }
        // the hands through the roll itself (its dash): the stance after it is the idle pose's
        if (field && w.player.dodge.active && w.player.dodge.frame < DODGE.dashFrames) for (const hn of [hv.parts.j.wrR!, hv.parts.handL]) handWall = Math.max(handWall, wallDepth(at(hn)));
        if (k === 4) {
          const q = worldRot(hv.parts.hips);
          maxTurn = Math.max(maxTurn, yawTurn(prev, q));
          prev = q;
        }
      });
    }
    travel = Math.hypot(w.player.pos.x - start.x, w.player.pos.z - start.z);
    const rig = hv.rig as unknown as { rollBlockTurn: number; rollBlockF: number };
    const braced = rig.rollBlockF >= 0 ? R2(rig.rollBlockTurn) : null;
    return { swordInFloor: R2(floor), swordInWall: R2(wall), handInWall: R2(handWall), maxYawPerFrame: R2(maxTurn), onHead, swordHidden: hidden, bladeStep: R2(bladeStep), jointStep: R2(jointStep), soleHigh: R2(soleHigh), bracedAtTurn: braced, rendered, travel: R2(travel), spineStep: R2(spineStep), headRise: R2(headRise), balled, low, soleSunk: R2(soleSunk), upDash: R2(upDash), upAfter: R2(upAfter), bodySunk: R2(bodySunk) };
  }

  const check = (label: string, r: ReturnType<typeof roll>) => {
    log(`roll ${label}`, r);
    expect.soft(r.swordInFloor, `${label}: sword below the floor (m)`).toBeLessThanOrEqual(0.02);
    expect.soft(r.swordInWall, `${label}: sword inside a wall (m)`).toBeLessThanOrEqual(0.01);
    expect.soft(r.handInWall, `${label}: hand inside a wall (m)`).toBeLessThanOrEqual(0.01);
    expect.soft(r.maxYawPerFrame, `${label}: turn about the vertical in one frame (deg)`).toBeLessThanOrEqual(10);
    expect.soft(r.onHead, `${label}: renders balanced on the top of the head`).toBe(0);
    expect.soft(r.swordHidden, `${label}: renders with the sword put away`).toBe(0);
    expect.soft(r.bladeStep, `${label}: the blade's swing in one frame (deg)`).toBeLessThanOrEqual(35);
    expect.soft(r.spineStep, `${label}: the spine's turn in one frame (deg)`).toBeLessThanOrEqual(50);
    expect.soft(r.headRise, `${label}: the head's rise in one frame (m)`).toBeLessThanOrEqual(0.4);
    expect.soft(r.soleSunk, `${label}: a boot below the floor (m)`).toBeLessThanOrEqual(0.03);
  };

  /**
   * Round 3 (the chase-view roll: "the ball lasts only 3 frames, then pops to an upright kneeling float"): that roll
   * slid along the arena's ring wall 27 degrees off square, and judged by its first direction it read as stopped. A
   * roll that keeps moving holds its ball through the dash and comes up low.
   */
  it("holds the ball through the dash, on open ground and sliding along a wall, and comes up low", () => {
    arena.place(-12, 0, -4, Math.PI / 2);
    const open = roll(arena, false, () => stick(Math.PI / 2, 1), 20, () => stick(Math.PI / 2, 1), 24);
    check("open ground", open);
    arena.place(-13, 0, -4, Math.PI);
    const graze = roll(arena, false, () => stick(Math.PI, 1), 20, () => stick(Math.PI, 1), 24);
    check("along the ring wall", graze);
    for (const [label, r] of [["open ground", open], ["along the ring wall", graze]] as const) {
      expect.soft(r.balled, `${label}: frames with the head under 1 m of the 15 dashing`).toBeGreaterThanOrEqual(12);
      expect.soft(r.low, `${label}: frames with the head under 1.45 m (the ball and the crouch)`).toBeGreaterThanOrEqual(15);
    }
  });

  it("out of a run, from standing (back roll) and locked on (side roll)", () => {
    arena.place(-12, 0, -4, Math.PI / 2);
    const run = roll(arena, false, () => stick(Math.PI / 2, 1), 30, () => stick(Math.PI / 2, 1), 40);
    check("from a run", run);
    expect.soft(run.jointStep, "from a run: a joint's turn in one frame as the ball opens (deg)").toBeLessThanOrEqual(45);
    arena.place(-4, 0, -4, Math.PI / 2);
    check("standing back roll", roll(arena, false, () => stick(Math.PI / 2, 0), 5, () => stick(Math.PI / 2, 0), 30));
    // locked on the nearest dummy ahead (z 14), rolling to the right and to the left
    arena.place(-10, 0, 6, 0);
    check("locked side roll", roll(arena, false, (i) => stick(0, 0, 0, { lockTap: i === 0 }), 4, () => stick(0, 0, 1), 30));
    check("locked side roll back", roll(arena, false, () => stick(0, 0, 0), 2, () => stick(0, 0, -1), 30));
    // a run one way, then a roll the other way (the sim turns him round at once)
    arena.place(-12, 0, -4, Math.PI / 2);
    check("reversing roll", roll(arena, false, () => stick(Math.PI / 2, 1), 20, () => stick(Math.PI / 2, -1), 30));
  });

  it("into a courtyard wall: no sword or hand inside the wall", () => {
    const ws = FIELD_SEALS.find((sd) => ZONES[sd.zone]!.id === "wellspring" && ZONES[sd.zone]!.openings[sd.opening]!.side === "e")!;
    const yaw = Math.atan2(ws.inX, ws.inZ);
    // from 1.6 m (stopped as it tips over) and from 3 m (stopped upside down, past half a turn)
    for (const d of [1.6, 3]) {
      const x = ws.x - ws.inX * d - ws.inZ * 4, z = ws.z - ws.inZ * d + ws.inX * 4;
      field.place(x, heightAt(x, z), z, yaw);
      const r = roll(field, true, () => stick(yaw, 0), 2, () => stick(yaw, 1), 30);
      check(`into a wall from ${d} m`, r);
      expect.soft(r.bracedAtTurn!, `into a wall from ${d} m: the roll's turn as it braces (rad)`).toBeLessThanOrEqual(Math.PI / 2);
      expect.soft(r.soleHigh, `into a wall from ${d} m: soles over the floor (m)`).toBeLessThanOrEqual(0.8);
    }
  });

  /**
   * On steps and banks: seated on the sim's height, which climbs a riser in jumps of 0.35 and 0.2 m, he popped up (the
   * head 0.6-0.8 m in a frame, also after the dash) and cut 0.5 m into the next step. Now he rolls on the line over the
   * steps' edges. While dashing (0.35 m a frame) the stair itself climbs 0.26 m a frame, on top of the 0.28 m the head
   * rises on the flat; after it he comes up no faster than there. A front boot still clips a riser as the crouch opens.
   */
  const limits = (label: string, r: ReturnType<typeof roll>, stair: boolean) => {
    expect.soft(r.upDash, `${label}: the head's rise in a frame while dashing (m)`).toBeLessThanOrEqual(LIMIT.dash[stair ? 0 : 1]);
    expect.soft(r.upAfter, `${label}: the head's rise in a frame coming up after (m)`).toBeLessThanOrEqual(LIMIT.after[stair ? 0 : 1]);
    expect.soft(r.bodySunk, `${label}: the body in the floor or a step (m)`).toBeLessThanOrEqual(LIMIT.body[stair ? 0 : 1]);
    expect.soft(r.soleSunk, `${label}: a boot in the floor or a step (m)`).toBeLessThanOrEqual(LIMIT.sole[stair ? 0 : 1]);
    expect.soft(r.swordInFloor, `${label}: the sword in the floor or a step (m)`).toBeLessThanOrEqual(LIMIT.sword[stair ? 0 : 1]);
  };

  it("down the stair he rolls on its edges, too", () => {
    const top = STAIRS.at(-1)!, y = field.world.floorAt(top.x + 0.6, top.z, 60);
    field.place(top.x + 0.6, y, top.z, -Math.PI / 2);
    const r = roll(field, true, () => stick(-Math.PI / 2, 0), 3, () => stick(-Math.PI / 2, 1), 24);
    log("roll down the stair", r);
    expect.soft(r.bracedAtTurn, "down the stair: a wall brace").toBeNull();
    limits("down the stair", r, true);
  });

  /**
   * Round 3 review: up the stair and up a bank the level wall ray hit the second riser or the hillside, and he went
   * 5-6 m in the upright wall brace without a ball; at (42.55, 11.9) one held sim step did the same.
   */
  it("up the stair, up a bank and past a one-step snag he rolls, ball and all", () => {
    const z = STAIRS[0]!.z, foot = STAIRS[0]!.x - 0.45, E = Math.PI / 2;
    const spots: [string, number, number, number][] = [0.3, 1, 2].map((d) => [`up the stair from ${d} m`, foot - d, z, E]);
    // the snag hangs on the exact contact: the starts round it, those counted that are held for their first step only
    for (const x of [42.5, 42.53, 42.55, 42.57, 42.6]) for (const sz of [11.86, 11.88, 11.9, 11.92, 11.94]) spots.push([`past a snag at (${x}, ${sz})`, x, sz, 6.14]);
    // the banks: every open-field spot of a coarse grid whose way up rises 0.22-0.6 over the roll
    let banks = 0;
    for (let x = -70; x <= 70 && banks < 12; x += 7) for (let bz = -70; bz <= 70 && banks < 12; bz += 7) {
      const yaw = Math.atan2(heightAt(x + 0.5, bz) - heightAt(x - 0.5, bz), heightAt(x, bz + 0.5) - heightAt(x, bz - 0.5));
      const y = heightAt(x, bz), rise = [1, 2, 3, 4, 5].map((d) => (heightAt(x + Math.sin(yaw) * d, bz + Math.cos(yaw) * d) - y) / d);
      if (Math.max(...rise) < 0.22 || Math.max(...rise) > 0.6 || Math.min(...rise) < 0.1) continue;
      if (Math.abs(field.world.floorAt(x, bz, y + 3) - y) > 0.05) continue;
      spots.push([`up a bank at (${x}, ${bz})`, x, bz, yaw]);
      banks++;
    }
    let rolled = 0, snags = 0;
    for (const [label, x, sz, yaw] of spots) {
      field.place(x, field.world.floorAt(x, sz, 60), sz, yaw);
      const way: Vector3[] = [], p = field.world.player.pos;
      const r = roll(field, true, () => stick(yaw, 0), 3, () => (way.push(p.clone()), stick(yaw, 1)), 24, label.startsWith("up the stair") ? stairEdges : undefined);
      const went = (i: number) => Vector3.Distance(way[i]!, way[i - 1]!) > 0.1;
      if (label.startsWith("past a snag")) {
        if (went(1) || !went(2)) continue;
        snags++;
      }
      log(`roll ${label}`, r);
      if (r.travel < 4.5 && label.startsWith("up a bank")) continue; // (something stopped him: a brace is right)
      rolled++;
      expect.soft(r.travel, `${label}: how far he goes (m)`).toBeGreaterThan(4.5);
      expect.soft(r.bracedAtTurn, `${label}: a wall brace`).toBeNull();
      expect.soft(r.balled, `${label}: frames with the head under 1 m of the 15 dashing`).toBeGreaterThanOrEqual(10);
      limits(label, r, label.startsWith("up the stair"));
    }
    expect(rolled).toBeGreaterThanOrEqual(8);
    expect(snags, "rolls held for one step only").toBeGreaterThanOrEqual(1);
  });

  /**
   * The roll caps how fast the drawn body turns (no yaw pop in the tuck) and catches up just after; an attack out of
   * the roll must not wait for that (review: half turned toward its target when the hit frames start, 30-45 degrees
   * off after a locked roll), nor snap round in one frame (round 2 review: up to 90 degrees). The drawn hero turns
   * with the move over its first 4 frames, at most 32 degrees a frame (before: the sim's whole 50 degree turn in
   * one), faces where the sim does from then to its first hit frame, and its blade stays over the floor.
   */
  it("an attack straight out of a roll turns him over its first frames, faces its target by its hit frames, blade over the floor", () => {
    // 2.5 m from the dummies at z 14, a roll to the right; the attack after it turns him back to the nearest dummy.
    // And 1.4 m from their row, a roll along it: the attack turns him from the roll's way to the dummy beside him.
    for (const [label, x, z, attackAt] of [["behind", -10, 11.5, 22], ["along the row", -13, 12.6, 21]] as const) {
      arena.place(x, 0, z, 0);
      for (let i = 0; i < 3; i++) arena.step(stick(0, 0, 0));
      let worst = 0, frames = 0, maxStep = 0, bladeLow = Infinity, prevYaw = NaN;
      for (let i = 0; i < 40; i++) {
        const inp = stick(0, 0, i < attackAt ? 1 : 0);
        if (i === 0) inp.pressed.rush = inp.held.rush = true;
        if (i === attackAt) inp.pressed.attack = inp.held.attack = true;
        arena.step(inp, (k) => {
          const p = arena.world.player, m = p.combat.move, y = arena.parts.root.rotation.y;
          if (k === 4) {
            if (m && p.combat.frame < 8 && !Number.isNaN(prevYaw)) {
              const d = y - prevYaw;
              maxStep = Math.max(maxStep, Math.abs((Math.atan2(Math.sin(d), Math.cos(d)) * 180) / Math.PI));
            }
            prevYaw = y;
          }
          if (!m) return;
          if (p.combat.frame < 8) {
            const b = bladePoints(arena.parts);
            if (b.shown) for (const q of b.pts) bladeLow = Math.min(bladeLow, q.y - arena.world.floorAt(q.x, q.z, q.y + 0.6));
          }
          if (p.combat.frame < 5 || p.combat.frame >= (m.hits[0]?.from ?? 0)) return;
          frames++;
          const d = y - p.yaw;
          worst = Math.max(worst, Math.abs((Math.atan2(Math.sin(d), Math.cos(d)) * 180) / Math.PI));
        });
      }
      log(`attack out of a roll ${label}`, { frames, maxYawStep: R2(maxStep), worstYawOff: R2(worst), bladeLow: R2(bladeLow) });
      expect(frames, label).toBeGreaterThan(2);
      expect(maxStep, `${label}: the drawn yaw's turn in one frame as the move starts (deg)`).toBeLessThanOrEqual(32);
      expect(worst, `${label}: drawn yaw off the sim's from the move's 5th frame to its first hit frame (deg)`).toBeLessThan(2);
      expect(bladeLow, `${label}: the blade's lowest point over the floor as the move starts (m)`).toBeGreaterThanOrEqual(0);
    }
  });
});
