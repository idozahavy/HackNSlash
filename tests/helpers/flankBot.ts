import { Vector3 } from "@babylonjs/core";
import { PLAYER_ID } from "../../src/combat/types";
import { angleDiff, yawTo } from "../../src/combat/vec";
import { emptyFrame, type InputFrame } from "../../src/input/actions";
import type { World } from "../../src/sim/world";
import { headlessWorld } from "./headlessWorld";

/**
 * The flank bot (playtest 2 #9 follow-up): locked on a lone shield brute, it circles round to the brute's
 * back, plays a blade string there (s1 s2 s3, no finisher), then circles round again, until the brute dies or
 * the time runs out. Before the low-HP stagger rule a brute flanked like this never got a swing in (the
 * earlier review's bot killed one in ~9 s with 0 attacks).
 */

export interface FlankOpts {
  seed?: number;
  /** Brute HP at the start as a share of its max (0.4 = start in its last 40%). */
  hp?: number;
  /** Frames before giving up. */
  frames?: number;
  /** String taps (frames after the string starts). */
  string?: readonly number[];
  /**
   * Keeps the brute's HP at this share after every step (it cannot die): isolates the low-HP stagger rule so
   * "strings until it comes round" is not cut short by the kill.
   */
  holdHp?: number;
  /** The masher: never circles, strings again from where it stands (stepping back into reach). */
  stay?: boolean;
  /** Frames it stands still after a string before moving (a human's reaction time). */
  react?: number;
  /** Quick Run round the far side (default true). */
  rush?: boolean;
  /** Shifts the fight back to the arena centre after each string (no wall pinning). */
  recenter?: boolean;
  /** Debug: called every 4th frame with a one-line state. */
  trace?: (line: string) => void;
}

export interface FlankRun {
  /** Seconds to the kill, null = alive at the end. */
  killS: number | null;
  /** Strings played (started from behind). */
  strings: number;
  /** Brute attack starts, and strings played before the first one (null = it never attacked). */
  bruteAttacks: number;
  stringsBeforeFirstAttack: number | null;
  /** The brute's attacks that landed on the hero. */
  hitsOnHero: number;
  /** Most the brute turned (deg) from the end of a string until the bot was behind it again. */
  maxTurnBetweenStrings: number;
  /**
   * Strings after which it came round (faced the hero within its 30 degree attack cone before the next string
   * started), and strings played before the first time it did (null = never).
   */
  cameRound: number;
  stringsBeforeCameRound: number | null;
}

const DEG = 180 / Math.PI;
/** Behind = the hero is within this angle of the brute's back. */
const BACK = 30 / DEG;
const RADIUS = 2.0;

/** Stick (moveX, moveY) that walks along world direction (dx, dz) for a camera at `cy` (inverse of Player's wish). */
function stick(f: InputFrame, dx: number, dz: number): void {
  const l = Math.hypot(dx, dz);
  if (l < 1e-6) return;
  const x = dx / l;
  const z = dz / l;
  const cy = f.cameraYaw;
  f.moveX = Math.cos(cy) * x - Math.sin(cy) * z;
  f.moveY = Math.sin(cy) * x + Math.cos(cy) * z;
}

export async function runFlank(o: FlankOpts = {}): Promise<FlankRun> {
  const h = await headlessWorld(o.seed ?? 1);
  try {
    const w: World = h.world;
    for (const t of w.targets) t.kill(1e9);
    w.player.place(new Vector3(0, 0, -6), 0);
    h.idle(2);
    const [id] = w.spawn("brute", 1, { x: 0, z: -2 });
    const b = w.enemyById(id!)!;
    b.hp = Math.round(b.hpMax * (o.hp ?? 1));
    // start right behind it (its back to the hero), locked on
    b.yaw = Math.PI;
    w.player.place(new Vector3(0, 0, -2 + RADIUS + 0.4), Math.PI);
    w.drainEvents();
    const string = o.string ?? [0, 14, 28];
    const stringLen = string.at(-1)! + 30;
    const frames = o.frames ?? 60 * 40;
    let mode: "lock" | "move" | "string" = "lock";
    let stringAt = 0;
    let strings = 0;
    let attacks = 0;
    let firstAttack: number | null = null;
    let hitsOnHero = 0;
    let killS: number | null = null;
    let turnFrom: number | null = null;
    let stringEnd = -1e9;
    let roundAt = -1;
    let cameRound = 0;
    let firstRound: number | null = null;
    let maxTurn = 0;
    let prevAttack = false;
    for (let i = 0; i < frames; i++) {
      const p = w.player;
      const f = emptyFrame(yawTo(p.pos, b.pos)); // the lock-on camera looks at the brute
      const back = b.yaw + Math.PI; // the brute's back, seen from its centre
      const heroAround = Math.atan2(p.pos.x - b.pos.x, p.pos.z - b.pos.z);
      const off = angleDiff(back, heroAround); // + = hero is that way round from its back
      if (mode === "lock") {
        f.pressed.lock = f.held.lock = true;
        mode = "move";
      } else if (mode === "move") {
        // circle round at ~RADIUS + 0.6 (never through it), then step in to RADIUS behind its back
        const r = Math.hypot(p.pos.x - b.pos.x, p.pos.z - b.pos.z);
        if (turnFrom !== null) maxTurn = Math.max(maxTurn, Math.abs(angleDiff(turnFrom, b.yaw)) * DEG);
        // came round: it faced the hero (within its 30 degree attack cone) before he was behind it again
        if (turnFrom !== null && Math.abs(angleDiff(b.yaw, yawTo(b.pos, p.pos))) <= BACK && roundAt !== strings) {
          roundAt = strings;
          cameRound++;
          if (firstRound === null) firstRound = strings;
        }
        if (o.stay) {
          // the masher: no circling, it only steps back into reach and strings again from wherever it is
          // (it strings once the brute is up again: at the 11.25 m/s run of decision #13 it was back in reach
          // while a knocked-down brute still lay there, and hits on the floor kept it down for the whole run)
          if (r > RADIUS + 0.5) stick(f, b.pos.x - p.pos.x, b.pos.z - p.pos.z);
          else if (!p.hurtActive && !b.hurt.down) {
            mode = "string";
            stringAt = i;
            strings++;
          }
        } else if (i - stringEnd < (o.react ?? 0)) {
          // reaction time: still standing where the string ended
        } else if (Math.abs(off) <= BACK && Math.abs(r - RADIUS) < 0.5 && !p.hurtActive) {
          mode = "string";
          stringAt = i;
          strings++;
        } else {
          const step = Math.abs(off) > BACK ? -Math.sign(off) * Math.min(Math.abs(off), 0.9) : -off;
          const a = heroAround + step;
          const rr = Math.abs(off) > BACK ? RADIUS + 0.6 : RADIUS;
          stick(f, b.pos.x + Math.sin(a) * rr - p.pos.x, b.pos.z + Math.cos(a) * rr - p.pos.z);
          f.held.rush = (o.rush ?? true) && Math.abs(off) > 1.2; // Quick Run round the far side
        }
      }
      if (mode === "string") {
        const k = i - stringAt;
        if (string.includes(k)) f.pressed.attack = f.held.attack = true;
        if (k >= stringLen) {
          mode = "move";
          turnFrom = b.yaw;
          stringEnd = i;
          if (o.recenter) {
            // the fight moves back to the arena's middle (both shifted alike): blows push the brute along, and the
            // wall would otherwise end the measurement by pinning one of them
            const dx = -b.pos.x;
            const dz = -b.pos.z;
            b.pos.x += dx;
            b.pos.z += dz;
            b.prevPos.copyFrom(b.pos);
            p.place(new Vector3(p.pos.x + dx, p.pos.y, p.pos.z + dz), p.yaw);
          }
        }
      }
      w.step(f, 1 / 60);
      if (o.holdHp !== undefined && b.alive) b.hp = Math.round(b.hpMax * o.holdHp);
      for (const e of w.drainEvents()) {
        if (e.type === "hit" && e.target === PLAYER_ID && e.attacker === id) hitsOnHero++;
      }
      const attacking = b.mind.attack !== null;
      if (o.trace && i % 4 === 0) {
        const fe = Math.abs(angleDiff(b.yaw, yawTo(b.pos, w.player.pos))) * DEG;
        o.trace(`${i} ${mode} s${strings} hp${b.hp} off${Math.round(off * DEG)} fe${Math.round(fe)} stun${b.hurt.stun} ${b.enemy.state} r${Math.hypot(w.player.pos.x - b.pos.x, w.player.pos.z - b.pos.z).toFixed(2)} pos${b.pos.x.toFixed(1)},${b.pos.z.toFixed(1)} tok${w.tokens.holds(id!) ? 1 : 0} cd${b.mind.cooldown}`);
      }
      if (attacking && !prevAttack) {
        attacks++;
        if (firstAttack === null) firstAttack = strings;
      }
      prevAttack = attacking;
      if (!b.alive) {
        killS = (i + 1) / 60;
        break;
      }
    }
    return { killS, strings, bruteAttacks: attacks, stringsBeforeFirstAttack: firstAttack, hitsOnHero, maxTurnBetweenStrings: maxTurn, cameRound, stringsBeforeCameRound: firstRound };
  } finally {
    h.dispose();
  }
}
