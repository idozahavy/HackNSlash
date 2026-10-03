import { Vector3 } from "@babylonjs/core";
import type { Difficulty } from "../../src/combat/difficulty";
import { PLAYER_ID, type EnemyKind } from "../../src/combat/types";
import { angleDiff, yawTo } from "../../src/combat/vec";
import { InputHub } from "../../src/input/inputHub";
import { parseScript, ScriptInput } from "../../src/input/scriptInput";
import type { World } from "../../src/sim/world";
import { headlessWorld } from "./headlessWorld";

/**
 * Crowd pressure measurement (playtest 2 #11, the attack director): a mixed crowd round a hero who stands
 * or guards (locked on), run headless with a fixed seed. Shared by tests/director-world.test.ts and
 * tools/crowd-check.mjs (the full preset table), so both measure the same thing.
 *
 * The camera is emulated the way the game's CameraRig moves it: it stays put while the hero stands, and while
 * locked on it eases its yaw toward the lock target at the rig's rate (3.5 / s). "Behind the camera" is measured
 * from the hero: an attack start whose enemy is more than 90 degrees off the camera's forward.
 */

export type Mix = Partial<Record<EnemyKind, number>>;
/** stand: no input; guard: locked on, guarding; fight: locked on, mashing blade attacks (the reviewer's play-feel bot). */
export type CrowdMode = "stand" | "guard" | "fight";

/** The analysis agent's mixes (scratchpad enemies/probe.test.ts.txt), so before / after compare. */
export const CROWDS = {
  n4: { imp: 2, brute: 1, gunner: 1 },
  n6: { imp: 3, brute: 1, gunner: 1, wisp: 1 },
  n10: { imp: 5, brute: 2, gunner: 2, wisp: 1 },
} as const satisfies Record<string, Mix>;
export type CrowdName = keyof typeof CROWDS;

/** Where each kind spawns round the hero (bearing in degrees off his facing, distance m); a kind's count is spread over its spots. */
const SPOTS: Record<EnemyKind, [number, number][]> = {
  imp: [[0, 6]],
  brute: [[100, 6], [-100, 6]],
  gunner: [[150, 8], [-150, 8]],
  wisp: [[180, 7]],
};
const HERO_AT = { x: 0, z: -2 };
const DEG = 180 / Math.PI;
/** CameraRig: the lock-on eases the yaw toward the target at this rate (1 / s). */
const LOCK_EASE = 3.5;

export interface CrowdOpts {
  mix: Mix;
  mode: CrowdMode;
  seed: number;
  /** Measured frames (after `warm`). */
  frames: number;
  warm?: number;
  ai?: Difficulty;
  damage?: Difficulty;
}

export interface CrowdRun {
  seconds: number;
  /** Enemy attack starts. */
  starts: number;
  /** Most enemies in an attack (windup, active or recovery) on one frame. */
  maxAttackers: number;
  /** Fewest frames between two enemy attack starts (Infinity with fewer than two). */
  minStartGap: number;
  /** Share of attack starts from more than 90 / 110 degrees off the camera's forward (seen from the hero). */
  behind90: number;
  behind110: number;
  /** Furthest off the camera's forward (deg) any attack started. */
  maxOff: number;
  /** Attack starts in order: frame and enemy id (determinism checks). */
  log: string;
  /** Damage the hero took per second. */
  dps: number;
  /** Seconds to the first knockout, null = none in the run. */
  koS: number | null;
  /** Hits that landed on the hero (not guarded). */
  hits: number;
  /** Share of landed hits that came from behind the hero (his facing, the guard's blind side). */
  hitsFromBehind: number;
  /** Seconds measured: the whole window, or (fight) until the last enemy fell. */
  fightS: number;
  /** Enemy attack starts per 10 s of that time. */
  startsPer10s: number;
  /** Longest stretch (s) of that time without an enemy attack starting (from the window start, between starts, to its end). */
  longestGapS: number;
  /**
   * Share of the time enemies were ready to attack (free, cooldown done, not reeling, the hero up) that they spent
   * further than 100 degrees off the camera's forward (seen from the hero): out of the frame at the default orbit.
   */
  readyBehind: number;
  /** The same per kind: [ready enemy-frames, of them out of the frame]. */
  readyByKind: Partial<Record<EnemyKind, [number, number]>>;
  /** Attack starts per kind. */
  startsByKind: Partial<Record<EnemyKind, number>>;
}

/** Applies the presets through the World API (absent before the director existed: the run then measures the old rules). */
export function setDifficulty(w: World, ai?: Difficulty, damage?: Difficulty): void {
  const set = (w as unknown as { setDifficulty?: (d: { ai?: Difficulty; damage?: Difficulty }) => void }).setDifficulty;
  if (set && (ai || damage)) set.call(w, { ai, damage });
}

/** Spawns `mix` round a hero at HERO_AT facing +z (dummies broken for good). */
export function spawnCrowd(w: World, mix: Mix): void {
  for (const t of w.targets) t.kill(1e9);
  w.player.place(new Vector3(HERO_AT.x, 0, HERO_AT.z), 0);
  for (const [k, n] of Object.entries(mix) as [EnemyKind, number][]) {
    const spots = SPOTS[k];
    spots.forEach(([b, d], j) => {
      const count = Math.floor(n / spots.length) + (j < n % spots.length ? 1 : 0);
      if (count <= 0) return;
      const a = (b * Math.PI) / 180;
      w.spawn(k, count, { x: HERO_AT.x + Math.sin(a) * d, z: HERO_AT.z + Math.cos(a) * d });
    });
  }
}

/** Steps the camera like CameraRig: still without a lock, easing toward the lock target with one. */
export function cameraStep(w: World, yaw: number, dt = 1 / 60): number {
  const t = w.lock.target;
  if (!t) return yaw;
  const want = yawTo(w.player.pos, t.pos);
  return yaw + angleDiff(yaw, want) * (1 - Math.exp(-LOCK_EASE * dt));
}

export async function runCrowd(o: CrowdOpts): Promise<CrowdRun> {
  const warm = o.warm ?? 120;
  const h = await headlessWorld(o.seed);
  try {
    const w = h.world;
    setDifficulty(w, o.ai, o.damage);
    spawnCrowd(w, o.mix);
    h.idle(2);
    w.drainEvents();
    const hub = new InputHub([]);
    const mash = o.mode === "fight" ? Array.from({ length: Math.ceil((warm + o.frames) / 9) }, (_, k) => ({ at: 2 + k * 9, tap: ["attack"] })) : [];
    hub.setScript(new ScriptInput(parseScript(o.mode === "stand" ? [] : [{ at: 0, tap: ["lock"] }, ...mash])));
    const enemyIds = new Set(w.enemies.map((e) => e.id));
    const starts: { at: number; id: number; off: number }[] = [];
    const startsByKind: Partial<Record<EnemyKind, number>> = {};
    let cam = 0;
    let dmg = 0;
    let hits = 0;
    let hitsBehind = 0;
    let maxAttackers = 0;
    let ko: number | null = null;
    let ready = 0;
    let readyBehind = 0;
    const byKind: Partial<Record<EnemyKind, [number, number]>> = {};
    let end = o.frames;
    for (let i = 0; i < warm + o.frames; i++) {
      const inp = hub.sample(cam);
      if (o.mode === "guard") inp.held.guard = true;
      w.step(inp, 1 / 60);
      const seen = cam; // the camera this step's attacks started under
      cam = cameraStep(w, cam);
      const evs = w.drainEvents();
      if (i < warm) continue;
      const f = i - warm;
      const p = w.player;
      for (const e of evs) {
        if (e.type === "moveStart" && enemyIds.has(e.actor)) {
          const en = w.enemyById(e.actor)!;
          starts.push({ at: f, id: e.actor, off: Math.abs(angleDiff(seen, yawTo(p.pos, en.pos))) * DEG });
          startsByKind[en.kind] = (startsByKind[en.kind] ?? 0) + 1;
        } else if (e.type === "playerHurt") dmg += e.damage;
        else if (e.type === "hit" && e.target === PLAYER_ID) {
          hits++;
          // dir points attacker -> hero: the blow came from behind when it points along his facing
          if (e.dir.x * Math.sin(p.yaw) + e.dir.z * Math.cos(p.yaw) > 0) hitsBehind++;
        }
      }
      if (ko === null && p.ko) ko = f;
      let busy = 0;
      let alive = 0;
      for (const e of w.enemies) {
        if (!e.alive) continue;
        alive++;
        const s = e.enemy.state;
        if (s === "windup" || s === "attack" || s === "recover") busy++;
        if (!p.downed && !e.stunned && e.mind.attack === null && e.mind.cooldown <= 1) {
          ready++;
          const k = (byKind[e.kind] ??= [0, 0]);
          k[0]++;
          if (Math.abs(angleDiff(seen, yawTo(p.pos, e.pos))) * DEG > 100) {
            readyBehind++;
            k[1]++;
          }
        }
      }
      maxAttackers = Math.max(maxAttackers, busy);
      if (alive === 0) {
        end = f + 1;
        break;
      }
    }
    let minStartGap = Infinity;
    for (let k = 1; k < starts.length; k++) minStartGap = Math.min(minStartGap, starts[k]!.at - starts[k - 1]!.at);
    const seconds = o.frames / 60;
    const share = (deg: number) => (starts.length ? starts.filter((s) => s.off > deg).length / starts.length : 0);
    let longest = 0;
    let prev = 0;
    for (const s of starts) {
      longest = Math.max(longest, s.at - prev);
      prev = s.at;
    }
    longest = Math.max(longest, end - prev);
    return {
      seconds,
      starts: starts.length,
      maxAttackers,
      minStartGap,
      behind90: share(90),
      behind110: share(110),
      maxOff: starts.reduce((m, s) => Math.max(m, s.off), 0),
      log: starts.map((s) => `${s.at}:${s.id}`).join(" "),
      dps: dmg / seconds,
      koS: ko === null ? null : ko / 60,
      hits,
      hitsFromBehind: hits ? hitsBehind / hits : 0,
      fightS: end / 60,
      startsPer10s: (starts.length / end) * 600,
      longestGapS: longest / 60,
      readyBehind: ready ? readyBehind / ready : 0,
      readyByKind: byKind,
      startsByKind,
    };
  } finally {
    h.dispose();
  }
}

/** Averages several seeds (min / max for the extremes, mean for the rest; KO = earliest). */
export function mergeRuns(rs: readonly CrowdRun[]): CrowdRun {
  const mean = (k: keyof CrowdRun) => rs.reduce((s, r) => s + (r[k] as number), 0) / rs.length;
  const kos = rs.map((r) => r.koS).filter((v): v is number => v !== null);
  return {
    seconds: mean("seconds"),
    starts: mean("starts"),
    maxAttackers: Math.max(...rs.map((r) => r.maxAttackers)),
    minStartGap: Math.min(...rs.map((r) => r.minStartGap)),
    behind90: mean("behind90"),
    behind110: mean("behind110"),
    maxOff: Math.max(...rs.map((r) => r.maxOff)),
    log: "",
    dps: mean("dps"),
    koS: kos.length ? Math.min(...kos) : null,
    hits: mean("hits"),
    hitsFromBehind: mean("hitsFromBehind"),
    fightS: mean("fightS"),
    startsPer10s: mean("startsPer10s"),
    longestGapS: Math.max(...rs.map((r) => r.longestGapS)),
    readyBehind: mean("readyBehind"),
    readyByKind: sumKinds(rs),
    startsByKind: Object.fromEntries(
      [...new Set(rs.flatMap((r) => Object.keys(r.startsByKind)))].map((k) => [k, rs.reduce((t, r) => t + (r.startsByKind[k as EnemyKind] ?? 0), 0) / rs.length]),
    ),
  };
}

/** Per-kind ready / out-of-frame frame counts summed over runs. */
function sumKinds(rs: readonly CrowdRun[]): Partial<Record<EnemyKind, [number, number]>> {
  const out: Partial<Record<EnemyKind, [number, number]>> = {};
  for (const r of rs) {
    for (const [k, [a, b]] of Object.entries(r.readyByKind) as [EnemyKind, [number, number]][]) {
      const o = (out[k] ??= [0, 0]);
      o[0] += a;
      o[1] += b;
    }
  }
  return out;
}
