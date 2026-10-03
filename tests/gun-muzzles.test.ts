import "./helpers/viewShims";
import { NullEngine, Vector3, VertexBuffer, type Mesh, type TransformNode } from "@babylonjs/core";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import type { GameEvent } from "../src/combat/events";
import { GUN_ORDER, GUN_PROJECTILES, gunBarrel, GUNS, spreadDirs, SHOTGUN, type GunId } from "../src/combat/guns";
import { ENEMY_PROJECTILES } from "../src/combat/moves/enemies";
import { Projectile } from "../src/combat/projectiles";
import { PLAYER_ID, type ProjectileView, type Vec3 } from "../src/combat/types";
import { localToWorld } from "../src/combat/vec";
import { DEFAULT_SETTINGS } from "../src/core/settings";
import { emptyFrame, type InputFrame } from "../src/input/actions";
import type { World } from "../src/sim/world";
import { NO_MODELS, type ModelSet } from "../src/view/models/modelSet";
import { Stage } from "../src/view/stage";
import { HERO_FLASH_FRAMES } from "../src/view/feedback";
import { View } from "../src/view/view";
import { fixtureModels } from "./helpers/fixtureModels";
import { headlessWorld } from "./helpers/headlessWorld";

/**
 * Playtest 2 #14 ("guns projectiles come out of only one side"): every gun shot starts on the muzzle the view draws for
 * the hand that fired (the twin pistols alternate R / L in the sim), its flash sits on that muzzle, the gun is up on the
 * shot's own frame, and no tracer tail reaches back behind the muzzle. Real World + View on a NullEngine, with the
 * primitive rigs and with the model fixtures. Plus the barrel: a body against the hero is still hit, a wall across the
 * barrel stops the shot, and the ranges still count from the old muzzle point (GUNS.rangeFrom).
 */

type Shot = Extract<GameEvent, { type: "shot" }>;
type Flash = { at: Vector3; frame: number };

const TOL = 0.15;
const dist = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** World position of a node with its whole parent chain recomputed (the pose changes joints mid-frame). */
function nodeWorld(n: TransformNode): Vector3 {
  const chain: TransformNode[] = [];
  for (let x: TransformNode | null = n; x; x = x.parent as TransformNode | null) chain.unshift(x);
  for (const x of chain) x.computeWorldMatrix(true);
  return n.absolutePosition.clone();
}

/** Solves the n x n system A x = b (Gauss-Jordan, partial pivoting). */
function solve(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((r, i) => [...r, b[i]!]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r]![c]!) > Math.abs(M[p]![c]!)) p = r;
    [M[c], M[p]] = [M[p]!, M[c]!];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r]![c]! / M[c]![c]!;
      for (let k = c; k <= n; k++) M[r]![k]! -= f * M[c]![k]!;
    }
  }
  return M.map((r, i) => r[n]! / r[i]!);
}

/**
 * Least-squares GunBarrel through drawn muzzles (hero-local) for unit aims (hero-local): m = pivot + reach * aim +
 * up * (world up made square to the aim), the model combat/guns.ts barrelMuzzle evaluates. Returns it and its worst miss.
 */
function fitBarrel(samples: { aim: number[]; m: number[] }[]): { pivot: Vec3; reach: number; up: number; worst: number } {
  const A = Array.from({ length: 5 }, () => [0, 0, 0, 0, 0]);
  const b = [0, 0, 0, 0, 0];
  const upOf = (a: number[]) => {
    const u = [-a[1]! * a[0]!, 1 - a[1]! * a[1]!, -a[1]! * a[2]!];
    const l = Math.hypot(u[0]!, u[1]!, u[2]!);
    return u.map((v) => v / l);
  };
  for (const s of samples) {
    const u = upOf(s.aim);
    for (let k = 0; k < 3; k++) {
      const row = [k === 0 ? 1 : 0, k === 1 ? 1 : 0, k === 2 ? 1 : 0, s.aim[k]!, u[k]!];
      for (let i = 0; i < 5; i++) {
        for (let j = 0; j < 5; j++) A[i]![j]! += row[i]! * row[j]!;
        b[i]! += row[i]! * s.m[k]!;
      }
    }
  }
  const x = solve(A, b);
  let worst = 0;
  for (const s of samples) {
    const u = upOf(s.aim);
    worst = Math.max(worst, Math.hypot(...[0, 1, 2].map((k) => x[k]! + x[3]! * s.aim[k]! + x[4]! * u[k]! - s.m[k]!)));
  }
  return { pivot: { x: x[0]!, y: x[1]!, z: x[2]! }, reach: x[3]!, up: x[4]!, worst };
}

/** A held frame: Shoot held (and pressed on `press`), the stick at `moveY`. */
function shootFrame(press: boolean, moveY = 0): InputFrame {
  const f = emptyFrame(0);
  f.held.shoot = true;
  f.pressed.shoot = press;
  f.moveY = moveY;
  return f;
}

for (const [label, makeModels] of [["models off", () => NO_MODELS], ["fixtures", fixtureModels]] as const) {
  describe(`gun shots leave the drawn barrels (playtest 2 #14), ${label}`, () => {
    let h: Awaited<ReturnType<typeof headlessWorld>>;
    let world: World;
    let stage: Stage;
    let view: View;
    let flashes: Flash[] = [];
    let frameNo = 0;
    const node = (name: string): TransformNode => {
      const list = stage.scene.transformNodes.filter((n) => n.name === name);
      expect(list.length, name).toBe(1);
      return list[0]!;
    };
    const muzzleNode = (gun: GunId, hand: "R" | "L") => node(gun === "pistols" ? `muzzle${hand}` : gun === "shotgun" ? "muzzleShotgun" : gun === "rocket" ? "muzzleRocket" : "muzzleSpread");
    /**
     * One sim step and its render (alpha 0: the hero drawn where he was when the step began, which is where the sim
     * fires from: a shot is taken before the step's movement); returns the step's events.
     */
    const frame = (input: InputFrame = emptyFrame(0)): GameEvent[] => {
      world.step(input, 1 / 60);
      const ev = world.drainEvents();
      frameNo++;
      view.render(0, 1 / 60, { dx: 0, dy: 0 }, ev);
      return ev;
    };
    const reset = (x = 0, z = -8, yaw = 0) => {
      world.clearEnemies();
      world.player.guns.reset();
      world.player.guns.view.gun = "pistols";
      world.player.place(new Vector3(x, 0, z), yaw);
      for (let i = 0; i < 50; i++) frame();
    };
    /** Visuals of the projectiles the view draws, by sim id. */
    const visual = (id: number) => (view as unknown as { projectiles: { byId: Map<number, { beam: { mesh: Mesh } | null }> } }).projectiles.byId.get(id);
    /** The tracer's tail end (the beam's b end) of projectile `id` as drawn now. */
    const tail = (id: number): Vector3 | null => {
      const m = visual(id)?.beam?.mesh;
      if (!m || !m.isEnabled()) return null;
      const p = m.getVerticesData(VertexBuffer.PositionKind)!;
      return new Vector3((p[6]! + p[9]!) / 2, (p[7]! + p[10]!) / 2, (p[8]! + p[11]!) / 2);
    };

    beforeAll(async () => {
      h = await headlessWorld(1);
      world = h.world;
      for (const t of world.targets) t.kill(1e9);
      stage = new Stage(new NullEngine() as never);
      stage.models = (makeModels as () => ModelSet)();
      view = new View(stage, world, "plaza", { ...DEFAULT_SETTINGS });
      // every hero muzzle flash, where it is drawn (Feedback.liveFlash's first argument, once per frame of each flash)
      const fb = (view as unknown as { feedback: Record<string, (...a: unknown[]) => void> }).feedback;
      const orig = fb.liveFlash!.bind(fb);
      fb.liveFlash = (at: unknown, ...rest: unknown[]) => {
        const v = at as Vec3;
        flashes.push({ at: new Vector3(v.x, v.y, v.z), frame: frameNo });
        orig(at, ...rest);
      };
      world.setAi(false);
      frame();
    });
    afterAll(() => {
      stage.scene.dispose();
      stage.engine.dispose();
      h.dispose();
    });

    /** Holds Shoot for `frames` and checks every hero shot against the muzzle nodes as drawn on its frame. */
    const holdAndCheck = (frames: number, moveY = 0) => {
      const shots: (Shot & { off: number; other: number; flash: number | null; otherFlash: number | null })[] = [];
      for (let i = 0; i < frames; i++) {
        flashes = [];
        const ev = frame(shootFrame(i === 0, moveY));
        for (const e of ev) {
          if (e.type !== "shot" || e.actor !== PLAYER_ID) continue;
          const gun = e.gun ?? "pistols";
          const hand = e.hand ?? "?";
          const mine = muzzleNode(gun, hand === "L" ? "L" : "R");
          const at = nodeWorld(mine);
          const other = gun === "pistols" ? nodeWorld(muzzleNode(gun, hand === "L" ? "R" : "L")) : null;
          const f = flashes[0]?.at ?? null;
          shots.push({
            ...e,
            off: dist(e.pos, at),
            other: other ? dist(e.pos, other) : Infinity,
            flash: f ? dist(f, at) : null,
            otherFlash: f && other ? dist(f, other) : null,
          });
        }
      }
      return shots;
    };

    test("GUN_BARRELS / PISTOL_BARRELS are the rig's muzzles in its gun stance for any aim (a failure prints the re-measured numbers)", () => {
      reset();
      const p = world.player, g = p.guns.view;
      const local = (w: Vector3) => {
        const dx = w.x - p.pos.x, dz = w.z - p.pos.z, s = Math.sin(p.yaw), c = Math.cos(p.yaw);
        return [dx * c - dz * s, w.y - p.pos.y, dx * s + dz * c];
      };
      /** Guns out along the hero-local aim `a` (no shot fired: the view raises them for a recent lastShot). */
      const aimed = (a: number[]) => {
        const s = Math.sin(p.yaw), c = Math.cos(p.yaw);
        g.aim.x = a[0]! * c + a[2]! * s;
        g.aim.y = a[1]!;
        g.aim.z = -a[0]! * s + a[2]! * c;
        g.lastShot = world.frame;
        frame();
      };
      const aims: number[][] = [];
      for (const yaw of [-30, 0, 30]) for (const pitch of [-25, 0, 30]) {
        const y = (yaw * Math.PI) / 180, q = (pitch * Math.PI) / 180;
        aims.push([Math.sin(y) * Math.cos(q), Math.sin(q), Math.cos(y) * Math.cos(q)]);
      }
      const bad: string[] = [];
      const n3 = (v: number) => +v.toFixed(3);
      for (const gun of GUN_ORDER) {
        g.gun = gun;
        for (const hand of gun === "pistols" ? (["R", "L"] as const) : (["R"] as const)) {
          const samples = aims.map((a) => {
            for (let i = 0; i < 10; i++) aimed(a);
            return { aim: a, m: local(nodeWorld(muzzleNode(gun, hand))) };
          });
          const f = fitBarrel(samples);
          const want = gunBarrel(gun, hand);
          const off = Math.max(dist(f.pivot, want.pivot), Math.abs(f.reach - want.reach), Math.abs(f.up - want.up));
          if (off > 0.02 || f.worst > 0.05) {
            bad.push(`${gun} ${hand}: { pivot: { x: ${n3(f.pivot.x)}, y: ${n3(f.pivot.y)}, z: ${n3(f.pivot.z)} }, reach: ${n3(f.reach)}, up: ${n3(f.up)} } (off by ${n3(off)}, worst fit miss ${n3(f.worst)})`);
          }
        }
      }
      g.lastShot = -1;
      g.gun = "pistols";
      expect(bad, "re-measured barrels: paste them into combat/guns.ts").toEqual([]);
    });

    test("12 held pistol shots alternate R / L, each starting on its own muzzle with its flash there; the first one too (raised on its frame)", () => {
      reset();
      world.spawn("imp", 1, { x: 0, z: -2 }); // 6 m ahead: the auto target
      for (let i = 0; i < 5; i++) frame();
      const shots = holdAndCheck(60);
      expect(shots.length).toBe(12);
      expect(shots.map((s) => s.hand)).toEqual(["R", "L", "R", "L", "R", "L", "R", "L", "R", "L", "R", "L"]);
      for (const [i, s] of shots.entries()) {
        expect(s.off, `shot ${i} (${s.hand}) starts ${s.off.toFixed(3)} m from its muzzle`).toBeLessThan(TOL);
        expect(s.other, `shot ${i} is nearer its own gun than the other one`).toBeGreaterThan(s.off + 0.3);
        expect(s.flash, `shot ${i}: flash on the hand that fired`).not.toBeNull();
        expect(s.flash!, `shot ${i}: flash ${s.flash?.toFixed(3)} m from its muzzle`).toBeLessThan(0.05);
        expect(s.otherFlash!).toBeGreaterThan(0.3);
      }
    });

    test("the kick waits a sim frame: every render of the shot's own frame shows the gun on the aim line, the next frame kicks it up", () => {
      reset();
      world.spawn("imp", 1, { x: 0, z: -2 });
      for (let i = 0; i < 5; i++) frame();
      let checked = 0;
      for (let i = 0; i < 22; i++) {
        const ev = frame(shootFrame(i === 0));
        const e = ev.find((x): x is Shot => x.type === "shot" && x.actor === PLAYER_ID);
        if (!e) continue;
        const n = muzzleNode("pistols", e.hand === "L" ? "L" : "R");
        const first = nodeWorld(n);
        // a paused capture / a fast screen draws the same sim frame again (no step, no events)
        view.render(0, 1 / 60, { dx: 0, dy: 0 }, []);
        view.render(0, 1 / 60, { dx: 0, dy: 0 }, []);
        const again = nodeWorld(n);
        expect(dist(first, again), `${e.hand} muzzle moved on a re-render of its shot frame`).toBeLessThan(0.01);
        expect(dist(e.pos, again)).toBeLessThan(TOL);
        // the next sim frame: the gun that fired kicks up
        frame(shootFrame(false));
        expect(nodeWorld(n).y - again.y, `${e.hand} kicks up the frame after`).toBeGreaterThan(0.08);
        i++;
        checked++;
      }
      expect(checked).toBeGreaterThanOrEqual(3);
    });

    /** Flash particles alive after this render (Vfx.flareFrame: no motion, no growth), i.e. the ones drawn this frame. */
    const flashParticles = (): Vector3[] => {
      const pf = (view as unknown as { vfx: { sparks: { n: number; f: Record<string, Float32Array> } } }).vfx.sparks;
      const f = pf.f, out: Vector3[] = [];
      for (let i = 0; i < pf.n; i++) {
        if (f.vx![i] === 0 && f.vy![i] === 0 && f.vz![i] === 0 && f.grow![i] === 0 && f.age![i]! < f.life![i]!) out.push(new Vector3(f.px![i]!, f.py![i]!, f.pz![i]!));
      }
      return out;
    };

    test.each([
      ["pistols", "standing"], ["pistols", "running"], ["pistols", "airborne"], ["shotgun", "standing"], ["rocket", "standing"], ["spread", "standing"],
    ] as const)("%s %s: the flash rides the firing muzzle on every frame it shows (HERO_FLASH_FRAMES), then is gone", (gun, mode) => {
      reset(0, -13, 0);
      if (mode === "standing") world.spawn("imp", 1, { x: 0, z: -7 });
      world.player.guns.view.gun = gun;
      const move = mode === "running" ? 1 : 0;
      for (let i = 0; i < 20; i++) frame({ ...emptyFrame(0), moveY: move });
      if (mode === "airborne") {
        const j = emptyFrame(0);
        j.pressed.jump = j.held.jump = true;
        frame(j);
        for (let i = 0; i < 4; i++) frame();
      }
      let last: { hand: "R" | "L"; at: number } | null = null;
      let checked = 0, shots = 0;
      for (let i = 0; i < 26; i++) {
        const f = shootFrame(i === 0, move);
        const ev = frame(f);
        const shot = ev.find((x): x is Shot => x.type === "shot" && x.actor === PLAYER_ID);
        if (shot) {
          last = { hand: shot.hand === "L" ? "L" : "R", at: i };
          shots++;
        }
        if (mode === "airborne") expect(world.player.grounded, "still in the air").toBe(false);
        const parts = flashParticles();
        if (!last || i - last.at >= HERO_FLASH_FRAMES) {
          expect(parts, `${gun} frame ${i}: no flash left over`).toEqual([]);
          continue;
        }
        expect(parts.length, `${gun} frame ${i - last.at} of its flash`).toBeGreaterThan(0);
        const muzzle = nodeWorld(muzzleNode(gun, last.hand));
        const breech = gun === "rocket" ? nodeWorld(node("rocketBreech")) : null;
        for (const p of parts) {
          const d = Math.min(dist(p, muzzle), breech ? dist(p, breech) : Infinity);
          // the spread's small flashes fan 0.12 m round its muzzle
          expect(d, `${gun} ${mode} frame ${i - last.at}: a flash ${d.toFixed(3)} m from the muzzle`).toBeLessThan(gun === "spread" ? 0.15 : 0.03);
        }
        checked++;
      }
      expect(shots).toBeGreaterThanOrEqual(gun === "rocket" ? 1 : 2);
      expect(checked).toBeGreaterThanOrEqual(HERO_FLASH_FRAMES);
    });

    test("a gun swap while a flash shows: the rest of the flash is dropped (it would sit on the hidden pistol)", () => {
      reset();
      frame(shootFrame(true));
      expect(flashParticles().length, "the shot's flash").toBeGreaterThan(0);
      const swap = emptyFrame(0);
      swap.pressed.gunNext = swap.held.gunNext = true;
      frame(swap);
      expect(world.player.guns.view.gun).toBe("shotgun");
      for (let i = 0; i < HERO_FLASH_FRAMES; i++) {
        expect(flashParticles(), `frame ${i + 1} after the swap`).toEqual([]);
        frame();
      }
    });

    test("an air jump while firing: no somersault (the body stays upright, the guns point along the shots); without guns it flips", () => {
      const hipsUp = (): number => {
        const hips = (view as unknown as { hero: { hips: TransformNode } }).hero.hips;
        nodeWorld(hips);
        return Vector3.TransformNormal(Vector3.Up(), hips.getWorldMatrix()).normalize().y;
      };
      const airJump = (shooting: boolean) => {
        reset(0, -13, 0);
        const j = emptyFrame(0);
        j.pressed.jump = j.held.jump = true;
        frame(j);
        for (let i = 0; i < 8; i++) frame();
        let lowest = 1;
        const offs: number[] = [];
        for (let i = 0; i < 24; i++) {
          const f = shooting ? shootFrame(i === 0) : emptyFrame(0);
          if (i === 0) f.pressed.jump = f.held.jump = true; // the air jump
          const ev = frame(f);
          lowest = Math.min(lowest, hipsUp());
          for (const e of ev) if (e.type === "shot" && e.actor === PLAYER_ID) offs.push(dist(e.pos, nodeWorld(muzzleNode("pistols", e.hand === "L" ? "L" : "R"))));
        }
        return { lowest, offs };
      };
      const bare = airJump(false);
      expect(bare.lowest, "the air jump somersaults without guns").toBeLessThan(0);
      const firing = airJump(true);
      expect(firing.offs.length).toBeGreaterThanOrEqual(4);
      expect(firing.lowest, "upright while firing").toBeGreaterThan(0.95);
      for (const o of firing.offs) expect(o, `shot ${o.toFixed(3)} m from its muzzle during the air jump`).toBeLessThan(TOL);
    });

    test("guns going away mid air jump: the somersault the guns called off does not come back (no catch-up spin, no snap)", () => {
      const hipsUp = (): number => {
        const hips = (view as unknown as { hero: { hips: TransformNode } }).hero.hips;
        nodeWorld(hips);
        return Vector3.TransformNormal(Vector3.Up(), hips.getWorldMatrix()).normalize().y;
      };
      reset(0, -13, 0);
      // one shot, then jump and air jump so the somersault spans the frame the guns go away (36 frames after the shot)
      frame(shootFrame(true));
      for (let i = 1; i < 22; i++) frame();
      const j = emptyFrame(0);
      j.pressed.jump = j.held.jump = true;
      frame(j);
      for (let i = 0; i < 6; i++) frame();
      frame(j); // the air jump, 29 frames after the shot
      let lowest = 1;
      for (let i = 0; i < 26; i++) {
        frame();
        lowest = Math.min(lowest, hipsUp());
      }
      expect(world.player.guns.view.lastShot).toBeGreaterThanOrEqual(0);
      expect(lowest, "upright all through the air jump").toBeGreaterThan(0.95);
    });

    test("shots at a hovering wisp (aim pitched up) and on the run still leave their muzzles", () => {
      reset();
      world.spawn("wisp", 1, { x: 0, z: -3 });
      for (let i = 0; i < 40; i++) frame(); // the wisp rises to its hover height
      const up = holdAndCheck(30);
      expect(up.length).toBeGreaterThanOrEqual(5);
      expect(up[0]!.dir.y).toBeGreaterThan(0.2);
      for (const s of up) expect(s.off, `pitched ${s.hand} ${s.off.toFixed(3)}`).toBeLessThan(TOL);
      reset(0, -14, 0);
      for (let i = 0; i < 20; i++) frame({ ...emptyFrame(0), moveY: 1 });
      const run = holdAndCheck(30, 1);
      expect(run.length).toBeGreaterThanOrEqual(5);
      expect(Math.hypot(world.player.vel.x, world.player.vel.z)).toBeGreaterThan(5); // still running
      // the upper body holds the standing gun stance while the legs run: the same muzzles
      for (const s of run) expect(s.off, `running ${s.hand} ${s.off.toFixed(3)}`).toBeLessThan(0.1);
      // and in the air
      reset();
      const jump = emptyFrame(0);
      jump.pressed.jump = jump.held.jump = true;
      frame(jump);
      for (let i = 0; i < 6; i++) frame();
      expect(world.player.grounded).toBe(false);
      const air = holdAndCheck(16);
      expect(world.player.grounded).toBe(false);
      expect(air.length).toBeGreaterThanOrEqual(3);
      for (const s of air) expect(s.off, `airborne ${s.hand} ${s.off.toFixed(3)}`).toBeLessThan(0.1);
    });

    test("a shot fired in a sword move's recovery raises the guns over the move (bullet and flash on the drawn muzzle)", () => {
      reset();
      world.spawn("imp", 1, { x: 0, z: -2 });
      for (let i = 0; i < 5; i++) frame();
      const atk = emptyFrame(0);
      atk.pressed.attack = atk.held.attack = true;
      frame(atk);
      let shot: (Shot & { off: number; flash: number | null }) | null = null;
      for (let i = 0; i < 60 && !shot; i++) {
        flashes = [];
        const ev = frame(shootFrame(i === 0));
        const e = ev.find((x): x is Shot => x.type === "shot" && x.actor === PLAYER_ID);
        if (!e) continue;
        expect(world.player.fighter.move, "fired during the move").not.toBeNull();
        const at = nodeWorld(muzzleNode("pistols", e.hand === "L" ? "L" : "R"));
        shot = { ...e, off: dist(e.pos, at), flash: flashes[0] ? dist(flashes[0].at, at) : null };
      }
      expect(shot, "a shot in the recovery").not.toBeNull();
      expect(shot!.off, `in-move shot ${shot!.off.toFixed(3)} m from its muzzle`).toBeLessThan(TOL);
      expect(shot!.flash!).toBeLessThan(0.05);
    });

    test.each(["shotgun", "rocket", "spread"] as const)("%s: the shot starts on the gun's muzzle, the flash is there", (gun) => {
      reset();
      world.player.guns.view.gun = gun;
      world.spawn("imp", 1, { x: 0, z: -2 });
      for (let i = 0; i < 5; i++) frame();
      const shots = holdAndCheck(gun === "rocket" ? 3 : 25);
      expect(shots.length).toBeGreaterThanOrEqual(1);
      for (const s of shots) {
        expect(s.hand).toBe("R");
        expect(s.off, `${gun} starts ${s.off.toFixed(3)} m from its muzzle`).toBeLessThan(TOL);
        expect(s.flash!, `${gun} flash ${s.flash?.toFixed(3)} m from its muzzle`).toBeLessThan(0.05);
      }
    });

    test.each(["pistols", "shotgun", "rocket", "spread"] as const)("%s: no tracer tail reaches back behind the muzzle on the first 3 frames", (gun) => {
      reset();
      world.player.guns.view.gun = gun;
      world.spawn("imp", 1, { x: 0, z: 2 }); // 10 m ahead: the shots fly a while
      for (let i = 0; i < 5; i++) frame();
      const born = new Map<number, { from: Vec3; seen: number }>();
      let checked = 0;
      for (let i = 0; i < 12; i++) {
        const ev = frame(shootFrame(i === 0));
        for (const e of ev) if (e.type === "projectile" && e.owner === PLAYER_ID) born.set(e.id, { from: e.pos, seen: 0 });
        for (const pr of world.projectiles as ProjectileView[]) {
          const b = born.get(pr.id);
          if (!b || b.seen >= 3) continue;
          b.seen++;
          const t = tail(pr.id);
          if (!t) continue;
          const d = { x: pr.pos.x - pr.prevPos.x, y: pr.pos.y - pr.prevPos.y, z: pr.pos.z - pr.prevPos.z };
          const l = Math.hypot(d.x, d.y, d.z) || 1;
          const behind = ((t.x - b.from.x) * d.x + (t.y - b.from.y) * d.y + (t.z - b.from.z) * d.z) / l;
          expect(behind, `${gun} shot ${pr.id}, frame ${b.seen}: tail ${behind.toFixed(3)} m past its muzzle`).toBeGreaterThan(-0.02);
          checked++;
        }
      }
      expect(checked).toBeGreaterThan(0);
    });

    test("the gunner's bullet leaves its drawn gun, and its tracer never reaches back behind it", () => {
      reset();
      world.setAi(true);
      const [gid] = world.spawn("gunner", 1, { x: 0, z: 0 });
      let shot: Shot | null = null;
      let muzzle: Vector3 | null = null;
      let id = -1;
      let seen = 0;
      for (let i = 0; i < 600 && seen < 3; i++) {
        const ev = frame();
        if (!shot) {
          const s = ev.find((e): e is Shot => e.type === "shot" && e.actor === gid);
          if (s) {
            shot = s;
            const rig = (view as unknown as { rigs: { get(id: number): { muzzleN: TransformNode } } }).rigs.get(gid!)!;
            muzzle = nodeWorld(rig.muzzleN);
            const p = ev.find((e) => e.type === "projectile" && e.owner === gid);
            id = p && p.type === "projectile" ? p.id : -1;
          }
        }
        if (shot && id >= 0) {
          const pr = (world.projectiles as ProjectileView[]).find((x) => x.id === id);
          const t = tail(id);
          if (!pr || !t) break;
          seen++;
          const d = { x: pr.pos.x - pr.prevPos.x, y: pr.pos.y - pr.prevPos.y, z: pr.pos.z - pr.prevPos.z };
          const l = Math.hypot(d.x, d.y, d.z) || 1;
          const behind = ((t.x - shot.pos.x) * d.x + (t.y - shot.pos.y) * d.y + (t.z - shot.pos.z) * d.z) / l;
          expect(behind, `gunner tracer frame ${seen}: ${behind.toFixed(3)}`).toBeGreaterThan(-0.02);
        }
      }
      world.setAi(false);
      expect(shot, "the gunner fired").not.toBeNull();
      expect(dist(shot!.pos, muzzle!), `gunner shot starts ${dist(shot!.pos, muzzle!).toFixed(3)} m from its gun's muzzle`).toBeLessThan(TOL);
      expect(seen).toBeGreaterThan(0);
    });
  });
}

describe("the barrel (playtest 2 #14): point blank, walls, ranges", () => {
  type H = Awaited<ReturnType<typeof headlessWorld>>;
  const hits = (ev: GameEvent[], target: number) => ev.filter((e) => e.type === "hit" && e.target === target && e.attacker === PLAYER_ID);
  const run = (h: H, frames: number, input: (i: number) => InputFrame) => {
    const ev: GameEvent[] = [];
    for (let i = 0; i < frames; i++) {
      h.world.step(input(i), 1 / 60);
      ev.push(...h.world.drainEvents());
    }
    return ev;
  };
  const tapShoot = (i: number) => {
    const f = emptyFrame(0);
    f.pressed.shoot = f.held.shoot = i === 0;
    return f;
  };

  test.each(["pistols", "shotgun", "rocket", "spread"] as const)("%s: an imp 0.8 m in front of the hero still takes the hit", async (gun) => {
    const h = await headlessWorld(1);
    for (const t of h.world.targets) t.kill(1e9);
    h.world.player.place(new Vector3(0, 0, -8), 0);
    h.idle(5);
    h.world.player.guns.view.gun = gun;
    const [imp] = h.world.spawn("imp", 1, { x: 0, z: -7.2 });
    h.world.setAi(false);
    h.world.enemyById(imp!)!.hp = 999;
    h.world.drainEvents();
    const ev = run(h, 4, tapShoot);
    expect(hits(ev, imp!).length, `${gun}: hits on the hugging imp`).toBeGreaterThan(0);
    h.dispose();
  });

  /** RUIN_WALLS[0] (0.5 m thick, near the field spawn): its faces along x at z = 6, probed from the ground API. */
  const wallFaces = (w: World) => {
    let west = NaN, east = NaN;
    for (let x = 4.5; x <= 7.5; x += 0.005) {
      const b = w.ground.blocked(x, 1.5, 6);
      if (b && Number.isNaN(west)) west = x;
      if (b) east = x;
    }
    return { west, east };
  };

  // the hero in the wall-kick corridor, right against RUIN_WALLS[0]'s east face; the imp 3.5 m beyond its west face
  // (out of a rocket's splash from the wall); lock on to it through the wall
  test.each([["facing the wall", -Math.PI / 2], ["back to the wall (turns to the lock target behind it)", Math.PI / 2]] as const)(
    "a shot fired right against a wall does not come out the other side (%s)",
    async (_name, yaw) => {
      const h = await headlessWorld(1, "field");
      const w = h.world;
      const { west, east } = wallFaces(w);
      expect(east - west).toBeGreaterThan(0.4);
      expect(east - west).toBeLessThan(0.7);
      const hx = east + w.player.radius + 0.05;
      w.player.place(new Vector3(hx, w.floorAt(hx, 6), 6), yaw);
      h.idle(10);
      const [imp] = w.spawn("imp", 1, { x: west - 3.5, z: 6 });
      w.setAi(false);
      const e = w.enemyById(imp!)!;
      e.hp = 999;
      w.lock.target = e;
      h.idle(2);
      w.drainEvents();
      for (const gun of ["pistols", "shotgun", "rocket", "spread"] as const) {
        w.player.guns.reset();
        w.player.guns.view.gun = gun;
        const ev = run(h, 30, tapShoot);
        expect(ev.some((x) => x.type === "shot" && x.actor === PLAYER_ID), `${gun} fired`).toBe(true);
        expect(hits(ev, imp!).map((x) => x.type === "hit" && x.move), `${gun} through the wall`).toEqual([]);
        // every shot ended on the hero's side of the wall
        const ends = ev.filter((x) => x.type === "projectileEnd");
        expect(ends.length, gun).toBeGreaterThan(0);
        for (const x of ends) if (x.type === "projectileEnd") expect(x.pos.x, `${gun} ended at x ${x.pos.x.toFixed(2)}`).toBeGreaterThanOrEqual(east - 0.05);
        h.idle(40);
      }
      h.dispose();
    },
  );

  // from the open west side of RUIN_WALLS[0] (its east side is the 2.1 m wall-kick corridor) at the imp in the corridor
  test("no shot skips a thin wall in flight: fired at RUIN_WALLS[0] (0.5 m) from 1.2 to 6 m, none reaches the imp behind it", async () => {
    const h = await headlessWorld(1, "field");
    const w = h.world;
    const { west, east } = wallFaces(w);
    const through: string[] = [];
    let shots = 0;
    for (const gun of ["pistols", "shotgun", "rocket", "spread"] as const) {
      for (let d = 1.2; d <= 6.01; d += 0.3) {
        const hx = west - d;
        w.clearEnemies();
        w.player.place(new Vector3(hx, w.floorAt(hx, 6), 6), Math.PI / 2);
        h.idle(3);
        const [imp] = w.spawn("imp", 1, { x: east + 1, z: 6 });
        w.setAi(false);
        const e = w.enemyById(imp!)!;
        e.hp = 999;
        w.lock.target = e;
        w.player.guns.reset();
        w.player.guns.view.gun = gun;
        w.drainEvents();
        const ev = run(h, 30, tapShoot);
        expect(ev.some((x) => x.type === "shot" && x.actor === PLAYER_ID), `${gun} at ${d.toFixed(1)} m fired`).toBe(true);
        shots++;
        if (hits(ev, imp!).length > 0) through.push(`${gun} from ${d.toFixed(1)} m`);
        // a shot that ends in front of the wall's span ends on the hero's side of it (a wide one may pass its ends)
        for (const x of ev) if (x.type === "projectileEnd" && Math.abs(x.pos.z - 6) < 3) expect(x.pos.x, `${gun} from ${d.toFixed(1)} m ended beyond the wall`).toBeLessThanOrEqual(west + 0.05);
      }
    }
    expect(shots).toBe(4 * 17);
    expect(through).toEqual([]);
    h.dispose();
  });

  test("a blast does not go through a wall: a rocket bursting on RUIN_WALLS[0] splashes the imp beside it, not the one behind; the Fire spell's burst the same", async () => {
    const h = await headlessWorld(1, "field");
    const w = h.world;
    const { west, east } = wallFaces(w);
    // the hero on the wall's open west side facing it; "behind" is in the 2.1 m wall-kick corridor east of it
    const setup = (hx: number) => {
      w.clearEnemies();
      w.player.place(new Vector3(hx, w.floorAt(hx, 6), 6), Math.PI / 2);
      h.idle(5);
      w.player.guns.reset();
      w.player.refill();
    };
    const imps = (spots: [number, number][]) => {
      const ids = spots.map(([x, z]) => w.spawn("imp", 1, { x, z })[0]!);
      w.setAi(false);
      for (const id of ids) w.enemyById(id)!.hp = 1e6;
      return ids;
    };
    // rocket: aimed at the imp behind the wall, it bursts on the wall's near face
    setup(west - 3);
    const [behind, beside] = imps([[east + 1, 6], [west - 1, 7.5]]);
    w.lock.target = w.enemyById(behind!)!;
    w.player.guns.view.gun = "rocket";
    h.idle(2);
    w.drainEvents();
    const ev = run(h, 40, tapShoot);
    expect(hits(ev, behind!).map((e) => e.type === "hit" && e.damage), "behind the wall").toEqual([]);
    expect(hits(ev, beside!).map((e) => e.type === "hit" && e.damage), "beside the blast, this side").toEqual([22]);
    // Fire: the orb homes on an imp against the wall's near face and bursts there
    setup(west - 4);
    const [front, behind2, beside2] = imps([[west - 0.6, 6], [east + 0.8, 6], [west - 0.6, 7.6]]);
    w.lock.target = w.enemyById(front!)!;
    h.idle(2);
    w.drainEvents();
    const fire = run(h, 120, (i) => {
      const f = emptyFrame(0);
      f.held.magicDeck = i < 6;
      f.pressed.magicDeck = i === 0;
      f.pressed.slot1 = f.held.slot1 = i === 2;
      return f;
    });
    expect(fire.some((e) => e.type === "spell" && e.spell === "fire"), "Fire cast").toBe(true);
    expect(hits(fire, front!).length, "the orb's target").toBeGreaterThan(0);
    expect(hits(fire, beside2!).length, "beside the burst, this side").toBeGreaterThan(0);
    expect(hits(fire, behind2!), "behind the wall").toEqual([]);
    h.dispose();
  });

  test("no target (past the 9 m auto-aim): pistol shots still hit an imp straight ahead at 10.5 / 12 / 15 m, a rocket hits one at 10 m directly", async () => {
    const h = await headlessWorld(1);
    const w = h.world;
    for (const t of w.targets) t.kill(1e9);
    const shoot = (gun: GunId, d: number, frames: number) => {
      w.clearEnemies();
      w.player.place(new Vector3(0, 0, -13.5), 0);
      h.idle(5);
      w.player.guns.reset();
      w.player.guns.view.gun = gun;
      const [imp] = w.spawn("imp", 1, { x: 0, z: -13.5 + d });
      w.setAi(false);
      w.enemyById(imp!)!.hp = 1e6;
      w.drainEvents();
      const ev = run(h, frames, (i) => {
        const f = emptyFrame(0);
        f.pressed.shoot = i === 0;
        f.held.shoot = i < 6; // pistols: one shot from each gun (R at 0, L at 5)
        return f;
      });
      expect(w.lock.target ?? w.lock.auto, "nothing to aim at").toBeNull();
      return { shots: ev.filter((e) => e.type === "shot" && e.actor === PLAYER_ID).length, hits: hits(ev, imp!) as Extract<GameEvent, { type: "hit" }>[] };
    };
    for (const d of [10.5, 12, 15]) {
      const r = shoot("pistols", d, 50);
      expect(r.shots, `${d} m`).toBe(2);
      expect(r.hits.length, `pistol shots (R and L) hitting the imp ${d} m ahead`).toBe(2);
    }
    const rk = shoot("rocket", 10, 60);
    expect(rk.hits.map((e) => e.damage), "rocket at 10 m: the direct hit, then the splash").toEqual([8, 22]);
    h.dispose();
  });

  test("ranges still count from the old muzzle point: every shot ends (life - 1) moves out from GUNS.rangeFrom", async () => {
    const h = await headlessWorld(1);
    for (const t of h.world.targets) t.kill(1e9);
    const p = h.world.player;
    for (const gun of ["pistols", "shotgun", "rocket", "spread"] as const) {
      p.place(new Vector3(0, 0, -13.5), 0);
      h.idle(30);
      p.guns.reset();
      p.guns.view.gun = gun;
      h.world.drainEvents();
      const ev = run(h, 60, tapShoot);
      const ref = localToWorld(p.pos, p.yaw, GUNS.rangeFrom);
      const born = new Map(ev.filter((e) => e.type === "projectile" && e.owner === PLAYER_ID).map((e) => [e.type === "projectile" ? e.id : -1, e]));
      const ends = ev.filter((e) => e.type === "projectileEnd" && born.has(e.id));
      expect(ends.length, gun).toBe(born.size);
      for (const e of ends) {
        if (e.type !== "projectileEnd") continue;
        const def = GUN_PROJECTILES.find((d) => d.kind === e.kind)!;
        const reach = ((def.life - 1) * def.speed) / 60;
        // along the hero's facing (+z): pellets and the spread fan out, so their reach is along their own flight
        const d = Math.hypot(e.pos.x - ref.x, e.pos.z - ref.z);
        expect(d, `${gun} ${e.kind} ended ${d.toFixed(3)} m from the range point (reach ${reach.toFixed(3)})`).toBeGreaterThan(reach - 0.06);
        expect(d).toBeLessThan(reach + 0.06);
      }
    }
    h.dispose();
  });

  test("a pellet's falloff distance counts from the range point: credit at the muzzle, then metres flown; it ends at the same reach", () => {
    const def = GUN_PROJECTILES.find((d) => d.kind === "pellet")!;
    const dir = spreadDirs({ x: 0, y: 0, z: 1 }, SHOTGUN.spreadDeg, SHOTGUN.pellets)[2]!;
    const from = { x: 0.2, y: 1.6, z: 1.1 };
    const credit = 0.6;
    const pr = new Projectile(1, def, PLAYER_ID, "guns.shotgun", 1, { x: 0, y: 0, z: 0 }, 0, null, { from, dir, travelled: credit });
    const w = { arenaRadius: 99, ownerCenter: () => null, targetCenter: () => null };
    expect(pr.distance).toBeCloseTo(credit, 9);
    const reach = ((def.life - 1) * def.speed) / 60;
    let last = { ...pr.pos };
    for (let i = 0; i < def.life + 2 && !pr.done; i++) {
      pr.step(1 / 60, w);
      if (!pr.done) last = { ...pr.pos };
      expect(pr.distance).toBeCloseTo(credit + dist(pr.pos, from), 6);
    }
    expect(pr.done).toBe(true);
    expect(credit + dist(last, from)).toBeCloseTo(reach, 6);
    // a plain aimed shot (no credit, e.g. a wisp orb) still lives exactly `life` frames
    const orbDef = ENEMY_PROJECTILES.find((d) => d.kind === "orb")!;
    const orb = new Projectile(2, orbDef, 5, "wisp.cast", 1, { x: 0, y: 0, z: 0 }, 0, null, { from, dir });
    let n = 0;
    while (!orb.done && n < 1000) {
      orb.step(1 / 60, w);
      n++;
    }
    expect(n).toBe(orbDef.life);
  });
});
