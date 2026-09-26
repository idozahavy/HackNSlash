import type { GunId } from "./guns";
import type { HitReaction, ProjectileKind, Vec3, Weapon } from "./types";

/**
 * Everything notable that happened in the sim, as plain data. The World queues events during its
 * steps; each render drains the queue once and hands the same list to the view (VFX, shake),
 * the audio (SFX) and the HUD. Consumers only read events; they never feed back into the sim.
 * Actor ids: 0 = player, targets/enemies from 1.
 */
export type GameEvent =
  | { type: "moveStart"; actor: number; move: string }
  /** First active frame of a hit window (whoosh). */
  | { type: "swing"; actor: number; move: string; weapon: Weapon; heavy: boolean }
  | {
      type: "hit";
      attacker: number;
      target: number;
      move: string;
      weapon: Weapon;
      damage: number;
      reaction: HitReaction;
      /** Contact point, world space. */
      pos: Vec3;
      /** Unit hit direction (attacker -> victim). */
      dir: Vec3;
      heavy: boolean;
      killed: boolean;
    }
  | { type: "guard"; defender: number; attacker: number; perfect: boolean; pos: Vec3 }
  | { type: "guardBreak"; defender: number; pos: Vec3 }
  | { type: "jump"; actor: number; pos: Vec3 }
  | { type: "land"; actor: number; pos: Vec3; hard: boolean }
  /** A charge level was reached while holding attack (or Shoot: `gun`). */
  | { type: "charge"; actor: number; level: 1 | 2; gun?: boolean }
  | { type: "projectile"; id: number; kind: ProjectileKind; owner: number; pos: Vec3 }
  | { type: "projectileEnd"; id: number; kind: ProjectileKind; pos: Vec3 }
  | { type: "shot"; actor: number; charged: boolean; pos: Vec3; dir: Vec3 }
  | { type: "spell"; actor: number; spell: "fire" | "ice" | "thunder" | "heal" | "gravity"; pos: Vec3 }
  | { type: "item"; actor: number; item: string }
  | { type: "styleRank"; rank: number; up: boolean }
  | { type: "surge"; on: boolean }
  /** A reaction command became available (command name) or went away (null). */
  | { type: "reactionAvailable"; command: string | null }
  | { type: "reactionUsed"; command: string }
  | { type: "death"; actor: number; kind: string; pos: Vec3 }
  | { type: "spawn"; actor: number; kind: string; pos: Vec3 }
  | { type: "playerHurt"; damage: number; hp: number; pos: Vec3 }
  | { type: "weaponSwap"; weapon: Weapon }
  /** R cycled the gun (round 9). */
  | { type: "gunSwap"; gun: GunId }
  | { type: "lock"; target: number | null }
  /** Telegraph just before an enemy attack becomes dangerous. */
  | { type: "enemyTell"; actor: number; pos: Vec3; move?: string }
  | { type: "deck"; deck: "magic" | "items"; open: boolean }
  /** A deck slot could not be used: not enough MP, or no items of that kind left (HUD "deny"). */
  | { type: "castFail"; reason: "mp" | "empty"; slot: string }
  /** Gauntlets: a grabbed enemy was let go (thrown = it flies and hits others). */
  | { type: "throw"; actor: number; target: number; thrown: boolean; pos: Vec3 }
  /** Lock-on moved to another target (wheel / flick, or a hop when the locked one died). `lock` follows too. */
  | { type: "lockSwitch"; from: number; to: number }
  /** The one air jump (double jump). */
  | { type: "airJump"; actor: number; pos: Vec3 }
  /** Quick Run starts (after the dodge roll it flows from, or straight away if Rush was already held). */
  | { type: "rush"; actor: number; pos: Vec3 }
  /** Dodge roll starts (tap Rush on the ground); `dir` = unit roll direction. */
  | { type: "dodge"; actor: number; pos: Vec3; dir: Vec3 }
  /** An enemy hit or shot would have landed during the dodge's invulnerable frames (World.slowMo starts, style bonus). */
  | { type: "perfectDodge"; actor: number; pos: Vec3; attacker: number }
  /** An enemy shot sent back at `target` (its shooter): by a perfect guard (double damage + stagger) or a swing (bat). */
  | { type: "reflect"; id: number; kind: ProjectileKind; by: "guard" | "attack"; pos: Vec3; target: number }
  /** Wall kick-jump (field scene, round 9): `dir` = the wall's normal (unit, away from the wall). */
  | { type: "wallKick"; actor: number; pos: Vec3; dir: Vec3 }
  /** Ledge grab: the hero catches a reachable ledge top and hangs. */
  | { type: "ledgeGrab"; actor: number; pos: Vec3 }
  /** Jump pressed while hanging: climbs up onto the ledge. */
  | { type: "ledgeClimb"; actor: number; pos: Vec3 }
  /** Moved away or guarded while hanging: drops off the ledge. */
  | { type: "ledgeDrop"; actor: number; pos: Vec3 }
  /** Encounter zone lifecycle (field scene): entered (wave spawned, barrier closes) or cleared (barrier drops). */
  | { type: "zone"; id: string; state: "active" | "cleared"; pos: Vec3 };

export type GameEventType = GameEvent["type"];
