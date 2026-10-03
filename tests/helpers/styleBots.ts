/**
 * Style-meter bots (playtest 2 #2): scripted players driving the real headless World for a minute or more,
 * recording every style hit, the rank per frame, Surge gain and rank events. Used by the style budget test
 * and by `npm run style-table` (the full bot table). The bots only press buttons; nothing reads the meter.
 */
import { Vector3 } from "@babylonjs/core";
import { STYLE_RANKS } from "../../src/combat/style";
import { PLAYER_ID } from "../../src/combat/types";
import { Rng } from "../../src/core/rng";
import type { EnemyKind } from "../../src/combat/types";
import { noActions, type Action, type ActionFlags, type InputFrame } from "../../src/input/actions";
import type { Target } from "../../src/sim/actors";
import type { World } from "../../src/sim/world";
import { headlessWorld } from "./headlessWorld";

const DT = 1 / 60;
export const LETTERS: string[] = STYLE_RANKS.map((r) => r.letter || "-");

interface Out {
  tap?: Action[];
  hold?: Action[];
  /** World-space stick (x, z). */
  stick?: [number, number];
}
export type Driver = (f: number, w: World) => Out;

export interface Setup {
  at?: [number, number];
  yaw?: number;
  /** Group size: a new group spawns in front of the hero whenever the last one is dead. */
  imps?: number;
  kind?: EnemyKind | "mixed";
  ai?: boolean;
  noDummies?: boolean;
}

export interface StyleHit { f: number; move: string; use: number; base: number; target: number; kill: boolean; pts: number }

export interface BotRun {
  name: string;
  frames: number;
  rank: Int8Array;
  points: Float32Array;
  /** The HUD gauge (StyleMeter.progress) per frame. */
  progress: Float32Array;
  hits: StyleHit[];
  hurts: number[];
  /** Total Trigger Surge gained (sum of every gain, not capped by the meter). */
  surge: number;
  rankEvents: { f: number; rank: number; up: boolean; regain: boolean }[];
  /** The hero's move starts (which move each press produced). */
  starts: { f: number; move: string }[];
  /** Frame of the injected hit (hurtAtTop), -1 if none. */
  hurtAt: number;
}

export interface RunOptions {
  /** Inject one hit on the hero this many seconds after the meter first reaches `rank` (at a frame at that rank). */
  hurtAtTop?: { rank: number; after: number };
}

/** Five imps in a group, the hero facing them, AI off (they stand and take it), no dummies. */
export const IMPS5: Setup = { at: [0, -6], yaw: Math.PI, noDummies: true, imps: 5 };
/** The arena's training dummies only. */
export const DUMMIES: Setup = {};

export async function runBot(name: string, setup: Setup, driver: Driver, frames: number, opt: RunOptions = {}): Promise<BotRun> {
  const h = await headlessWorld(1);
  const w = h.world;
  const [x, z] = setup.at ?? [0, 0.3];
  w.player.place(new Vector3(x, 0, z), setup.yaw ?? 0);
  if (setup.noDummies) for (let i = w.targets.length - 1; i >= 0; i--) if (w.targets[i]!.kind === "dummy") w.targets.splice(i, 1);
  w.setAi(setup.ai ?? false);
  for (let i = 0; i < 2; i++) w.step(frameOf({}, noActions(), noActions()), DT);
  w.drainEvents();

  let frame = 0;
  const hits: StyleHit[] = [];
  const hurts: number[] = [];
  const rankEvents: BotRun["rankEvents"] = [];
  const starts: BotRun["starts"] = [];
  let surge = 0;
  const style = w.style;
  const addHit = style.addHit.bind(style);
  style.addHit = (move: string, use: number, base: number, target = -1, kill = false) => {
    const pts = addHit(move, use, base, target, kill);
    hits.push({ f: frame, move, use, base, target, kill, pts });
    return pts;
  };
  const onHit = w.surge.onHit.bind(w.surge);
  w.surge.onHit = (damage: number, rank: number) => {
    const g = onHit(damage, rank);
    surge += g;
    return g;
  };

  const rank = new Int8Array(frames);
  const points = new Float32Array(frames);
  const progress = new Float32Array(frames);
  let prevHeld = noActions();
  let cam = setup.yaw ?? 0;
  let firstTop = -1;
  let hurtAt = -1;
  for (frame = 0; frame < frames; frame++) {
    if (setup.imps && !w.enemies.some((e) => e.alive)) {
      const p = w.player;
      const at = { x: p.pos.x + Math.sin(p.yaw) * 4.5, z: p.pos.z + Math.cos(p.yaw) * 4.5 };
      if (setup.kind === "mixed") {
        // a courtyard-like wave: imps, a shield brute, a gunner, a wisp
        w.spawn("imp", 3, at);
        w.spawn("brute", 1, { x: at.x + 1.5, z: at.z + 1.5 });
        w.spawn("gunner", 1, { x: at.x - 2, z: at.z + 2 });
        w.spawn("wisp", 1, { x: at.x, z: at.z + 2.5 });
      } else w.spawn(setup.kind ?? "imp", setup.imps, at);
    }
    const top = opt.hurtAtTop;
    if (top && hurtAt < 0 && firstTop >= 0 && frame >= firstTop + top.after * 60 && w.style.rank >= top.rank) {
      hurtAt = frame;
      w.hurtPlayer(0);
    }
    // the camera keeps the fight in view: it looks from the hero toward the lock target, else the nearest target
    const ct = w.lock.target ?? nearest(w);
    if (ct) cam = Math.atan2(ct.pos.x - w.player.pos.x, ct.pos.z - w.player.pos.z);
    const o = driver(frame, w);
    const held = noActions();
    const pressed = noActions();
    for (const a of o.hold ?? []) {
      held[a] = true;
      if (!prevHeld[a]) pressed[a] = true;
    }
    for (const a of o.tap ?? []) held[a] = pressed[a] = true;
    prevHeld = held;
    w.step(frameOf(o, held, pressed, cam), DT);
    for (const e of w.drainEvents()) {
      if (e.type === "styleRank") rankEvents.push({ f: frame, rank: e.rank, up: e.up, regain: (e as { regain?: boolean }).regain === true });
      else if (e.type === "playerHurt") hurts.push(frame);
      else if (e.type === "moveStart" && e.actor === PLAYER_ID) starts.push({ f: frame, move: e.move });
    }
    rank[frame] = w.style.rank;
    points[frame] = w.style.points;
    progress[frame] = w.style.progress;
    if (top && firstTop < 0 && w.style.rank >= top.rank) firstTop = frame;
  }
  h.dispose();
  return { name, frames, rank, points, progress, hits, hurts, surge, rankEvents, starts, hurtAt };
}

/** Drivers give world-space sticks (x, z); the frame carries them in camera space for camera yaw `cy`. */
function frameOf(o: Out, held: ActionFlags, pressed: ActionFlags, cy = 0): InputFrame {
  const dx = o.stick?.[0] ?? 0;
  const dz = o.stick?.[1] ?? 0;
  return { moveX: Math.cos(cy) * dx - Math.sin(cy) * dz, moveY: Math.sin(cy) * dx + Math.cos(cy) * dz, cameraYaw: cy, held, pressed };
}

// ------------------------------------------------------------------ summary

export interface BotStats {
  name: string;
  /** Seconds to first reach each rank D..SSS (null = never). */
  first: (number | null)[];
  /** Share of the time at SSS after first reaching it, %. */
  sssShare: number;
  /** The rank held at least half the time over the last 60 s, and the highest rank reached. */
  median: string;
  max: string;
  /** Style points awarded per second, and Surge gained per minute. */
  ptsPerS: number;
  surgePerMin: number;
  /** Letter changes per minute (any rank change). */
  changesPerMin: number;
  /** Rank-ups re-entering a rank lost less than 1 s before, and how many of them replay the full slam (no quiet flag). */
  regains: number;
  slams: number;
  /** Frames showing a rank with an empty gauge (rank > 0, progress <= 0). */
  emptyGauge: number;
  /** Letters shown for less than half a second before the next change (flicker), per minute. */
  blinksPerMin: number;
  /** Full rank-up slams (not quiet regains) undone by a drop before the 0.77 s animation finished. */
  cutSlams: number;
  /** Injected hit: rank before -> after, seconds to get back. */
  hurt: { before: string; after: string; back: number | null } | null;
}

export function stats(r: BotRun): BotStats {
  const first: (number | null)[] = [];
  for (let k = 1; k <= 7; k++) {
    const i = r.rank.findIndex((v) => v >= k);
    first.push(i < 0 ? null : Math.round((i / 60) * 10) / 10);
  }
  const fs = r.rank.findIndex((v) => v === 7);
  let sss = 0;
  if (fs >= 0) for (let i = fs; i < r.frames; i++) if (r.rank[i] === 7) sss++;
  const tail = Array.from(r.rank.slice(Math.max(0, r.frames - 3600))).sort((a, b) => a - b);
  let changes = 0;
  let blinks = 0;
  let since = 0;
  for (let i = 1; i < r.frames; i++) {
    if (r.rank[i] === r.rank[i - 1]) continue;
    changes++;
    if (r.rank[i - 1]! > 0 && i - since < 30) blinks++;
    since = i;
  }
  let regains = 0;
  let slams = 0;
  const lostAt = new Map<number, number>(); // rank -> frame it was last lost
  let shown = 0;
  let cutSlams = 0;
  let slamAt = -Infinity;
  for (const e of r.rankEvents) {
    if (e.up && !e.regain) slamAt = e.f;
    if (!e.up && e.f - slamAt < 46) cutSlams++;
    if (!e.up) for (let k = e.rank + 1; k <= shown; k++) lostAt.set(k, e.f);
    else if (e.f - (lostAt.get(e.rank) ?? -Infinity) < 60) {
      regains++;
      if (!e.regain) slams++;
    }
    shown = e.rank;
  }
  let emptyGauge = 0;
  for (let i = 0; i < r.frames; i++) if (r.rank[i]! > 0 && r.progress[i]! <= 0) emptyGauge++;
  let hurt: BotStats["hurt"] = null;
  if (r.hurtAt >= 0) {
    const before = r.rank[r.hurtAt - 1]!;
    let back: number | null = null;
    for (let f = r.hurtAt + 1; f < r.frames; f++) {
      if (r.rank[f]! >= before) {
        back = Math.round(((f - r.hurtAt) / 60) * 10) / 10;
        break;
      }
    }
    hurt = { before: LETTERS[before]!, after: LETTERS[r.rank[r.hurtAt]!]!, back };
  }
  return {
    name: r.name,
    first,
    sssShare: fs < 0 ? 0 : Math.round((sss / (r.frames - fs)) * 100),
    median: LETTERS[tail[Math.floor(tail.length / 2)]!]!,
    max: LETTERS[Math.max(...r.rank)]!,
    ptsPerS: Math.round((r.hits.reduce((s, h) => s + h.pts, 0) / (r.frames / 60)) * 10) / 10,
    surgePerMin: Math.round((r.surge / (r.frames / 3600)) * 10) / 10,
    changesPerMin: Math.round((changes / (r.frames / 3600)) * 10) / 10,
    blinksPerMin: Math.round((blinks / (r.frames / 3600)) * 10) / 10,
    cutSlams,
    regains,
    slams,
    emptyGauge,
    hurt,
  };
}

// ------------------------------------------------------------------ drivers

function nearest(w: World): Target | null {
  const p = w.player;
  let best: Target | null = null;
  let bd = Infinity;
  for (const t of w.targets) {
    if (!t.alive) continue;
    const d = Math.hypot(t.pos.x - p.pos.x, t.pos.z - p.pos.z);
    if (d < bd) {
      bd = d;
      best = t;
    }
  }
  return best;
}

/** Stick toward the nearest live target while it is farther than `near` (a player walking back in). */
function approach(w: World, near: number, t: Target | null = nearest(w)): [number, number] | undefined {
  if (!t) return undefined;
  const p = w.player;
  const dx = t.pos.x - p.pos.x;
  const dz = t.pos.z - p.pos.z;
  const l = Math.hypot(dx, dz);
  return l > near ? [dx / l, dz / l] : undefined;
}

function dirStick(w: World, d: "toward" | "away" | "side"): [number, number] {
  const p = w.player;
  const tg = w.lock.target;
  if (!tg) return [0, 0];
  const l = Math.hypot(tg.pos.x - p.pos.x, tg.pos.z - p.pos.z) || 1;
  const dx = (tg.pos.x - p.pos.x) / l;
  const dz = (tg.pos.z - p.pos.z) / l;
  if (d === "toward") return [dx, dz];
  if (d === "away") return [-dx, -dz];
  return [dz, -dx];
}

/** Mashes `act` every `every` frames, walking back in when the nearest target is out of reach. */
export const mash = (act: Action, every: number, start = 0, extra?: (f: number) => Out): Driver => (f, w) => {
  const o: Out = extra?.(f) ?? {};
  o.stick ??= approach(w, 2.5);
  if (f >= start && (f - start) % every === 0) o.tap = [...(o.tap ?? []), act];
  return o;
};

type Step =
  | { p: Action; dir?: "toward" | "away" | "side"; hold?: number }
  | { swap: Action }
  | { shoot: number }
  | { charge: number }
  | { land: true }
  | { wait: number };

/** Reactive bot: presses each step when the current move reaches its cancel window, waits for the move to start. */
export function seqBot(steps: Step[]): Driver {
  let i = 0;
  let phase: "idle" | "start" | "hold" | "shoot" | "charge" | "wait" = "idle";
  let t0 = 0;
  let use0 = 0;
  let left = 0;
  let lastPress = 0;
  return (f, w) => {
    const p = w.player;
    const fi = p.fighter;
    const step = steps[i % steps.length]!;
    const out: Out = {};
    if (!w.lock.target) {
      if (f % 12 === 0) out.tap = ["lock"];
      if (phase === "idle") return out;
    }
    const ready = () => !fi.charging && (!fi.move || fi.frame >= fi.move.cancelFrom - 6);
    const next = () => {
      i++;
      phase = "idle";
    };
    switch (phase) {
      case "idle":
        if ("p" in step) {
          if (!ready()) return out;
          // too far for magnetism: walk in first (stick released on the press frame, so no lock command)
          if (!step.dir && !fi.move && p.grounded) {
            const walk = approach(w, 5.5, w.lock.target);
            if (walk) {
              out.stick = walk;
              return out;
            }
          }
          // a launcher / side command has no gap-closer: a player steps back into reach first (the target was
          // knocked away by the finisher before it), instead of swinging at the air
          if ((step.dir === "away" || step.dir === "side") && p.grounded && approach(w, 2.6, w.lock.target)) {
            if (fi.move) return out;
            out.stick = approach(w, 2.6, w.lock.target);
            return out;
          }
          out.tap = [...(out.tap ?? []), step.p];
          if (step.dir) out.stick = dirStick(w, step.dir);
          use0 = fi.useId;
          t0 = lastPress = f;
          left = step.hold ?? 0;
          phase = "start";
        } else if ("swap" in step) {
          out.tap = [...(out.tap ?? []), step.swap];
          next();
        } else if ("shoot" in step) {
          if (fi.move || fi.charging) return out;
          left = step.shoot;
          out.hold = ["shoot"];
          phase = "shoot";
        } else if ("charge" in step) {
          if (fi.move || !p.grounded) return out;
          left = step.charge;
          out.hold = ["attack"];
          phase = "charge";
        } else if ("land" in step) {
          if (p.grounded && !fi.move) next();
        } else {
          left = step.wait;
          phase = "wait";
        }
        return out;
      case "start": {
        const s = step as { p: Action; dir?: "toward" | "away" | "side" };
        if (s.dir) out.stick = dirStick(w, s.dir);
        if (left > 0) {
          out.hold = [s.p];
          left--;
        }
        if (fi.useId !== use0) {
          if (left > 0) phase = "hold";
          else next();
        } else if (f - t0 > 70) next(); // the press did not start a move: skip the step
        else if (f - lastPress >= 10 && ready()) {
          out.tap = [...(out.tap ?? []), s.p];
          lastPress = f;
        }
        return out;
      }
      case "hold": {
        const s = step as { p: Action; dir?: "toward" | "away" | "side" };
        if (s.dir) out.stick = dirStick(w, s.dir);
        out.hold = [s.p];
        if (--left <= 0) next();
        return out;
      }
      case "shoot":
        out.hold = ["shoot"];
        if (--left <= 0) next();
        return out;
      case "charge":
        out.hold = ["attack"];
        if (--left <= 0) next(); // release next frame
        return out;
      case "wait":
        if (--left <= 0) next();
        return out;
    }
    return out;
  };
}

const L: Step = { p: "attack" };
const H: Step = { p: "heavy" };
const LAUNCH_AIR: Step[] = [{ p: "attack", dir: "away", hold: 18 }, L, L, L, { land: true }];

/** A casual player: mostly the light string, now and then L L L H or a launcher + air string. */
export const CASUAL: Step[] = [L, L, L, L, L, L, L, L, L, L, L, H, L, L, L, L, ...LAUNCH_AIR];
/** One weapon (blade) used well: strings, L/H mixes, H string, launcher + air string, thrust, charge. */
export const BLADE_GOOD: Step[] = [
  L, L, L, L,
  L, L, L, H,
  ...LAUNCH_AIR,
  H, H, H,
  { p: "attack", dir: "toward" }, L, L, H,
  { charge: 66 }, { wait: 4 },
  L, L, H,
];
/** Two weapons used well (blade + gauntlets), no guns. */
export const TWO_GOOD: Step[] = [
  L, L, L, H,
  ...LAUNCH_AIR,
  H, H, H,
  { swap: "swapNext" }, L, L, L, L, L, L,
  { p: "attack", dir: "toward" }, L, L, H,
  H, H, H,
  { swap: "swapPrev" }, { p: "attack", dir: "toward" }, L, L, L,
  { charge: 66 }, { wait: 4 },
];
/** Everything: four melee weapons, heavies, launches, air, all guns. */
export const ALL_GOOD: Step[] = [
  L, L, L, H,
  ...LAUNCH_AIR,
  { swap: "swapNext" }, L, L, L, L, L, L, // gauntlets
  H, H, H,
  { shoot: 22 },
  { swap: "swapNext" }, L, L, L, L, L, // whip
  { swap: "swapNext" }, L, L, L, L, // scythe
  { swap: "swapNext" }, { p: "attack", dir: "toward" }, L, L, L, // blade: thrust s2 s3 s4
  { swap: "gunNext" }, { shoot: 24 }, { swap: "gunNext" }, { shoot: 6 }, { wait: 30 }, { swap: "gunNext" }, { shoot: 24 }, { swap: "gunNext" },
  { charge: 66 }, { wait: 4 },
];

/** Idle: nothing pressed. */
export const idle: Driver = () => ({});

/**
 * Random button mashing (review of playtest 2 #2): every `every` frames one press picked at random (seeded)
 * from `acts`, walking back in when the nearest target is out of reach. `shoot` is a tap (one shot).
 */
export function randomMash(acts: Action[], every: number, seed: number, start: Action[] = []): Driver {
  const rng = new Rng(seed);
  return (f, w) => {
    const o: Out = { stick: approach(w, 2.5) };
    if (f < start.length * 4) {
      if (f % 4 === 0) o.tap = [start[f / 4]!]; // setup presses (a weapon swap), 4 frames apart
    } else if (f % every === 0) o.tap = [acts[Math.min(acts.length - 1, Math.floor(rng.next() * acts.length))]!];
    return o;
  };
}

/**
 * Locked random mashing (second review of playtest 2 #2): lock on, then every `every` frames a random press from
 * `acts` with a random stick (none / toward / away / either side of the lock target), held until the next press,
 * so the command moves (lunge, launcher, hook, ...) come out at random too.
 */
export function randomLockMash(acts: Action[], every: number, seed: number): Driver {
  const rng = new Rng(seed);
  let dir = 0; // 0 none, 1 toward, 2 away, 3 side, 4 the other side
  return (f, w) => {
    if (!w.lock.target) return f % 12 === 0 ? { tap: ["lock"], stick: approach(w, 2.5) } : { stick: approach(w, 2.5) };
    const o: Out = {};
    if (f % every === 0) {
      dir = Math.min(4, Math.floor(rng.next() * 5));
      o.tap = [acts[Math.min(acts.length - 1, Math.floor(rng.next() * acts.length))]!];
    }
    if (dir === 0) o.stick = approach(w, 2.5);
    else {
      const s = dirStick(w, dir === 1 ? "toward" : dir === 2 ? "away" : "side");
      o.stick = dir === 4 ? [-s[0], -s[1]] : s;
    }
    return o;
  };
}

/** Mashes attack, every `nth` press is a melee swap (Q) instead (design question from the review). */
export function mashSwap(every: number, nth: number): Driver {
  let n = 0;
  return (f, w) => {
    const o: Out = { stick: approach(w, 2.5) };
    if (f % every === 0) o.tap = [++n % nth === 0 ? "swapNext" : "attack"];
    return o;
  };
}
