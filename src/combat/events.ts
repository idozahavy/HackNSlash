import type { MagicId } from "./decks";
import type { GunHand, GunId } from "./guns";
import type { HitReaction, ProjectileKind, Vec3, Weapon } from "./types";

/** Why a slot press / burst was refused (castFail). */
export type CastFailReason = "mp" | "empty" | "meter" | "stunned";

/** What a foot lands on (sim/gait.ts surfaceAt): paving / cobbles / ruin tops, the field's grass and dirt, the Giant Sword's steel. */
export type Surface = "stone" | "earth" | "metal";
/** How the hero is moving when a foot lands (sim/gait.ts): a slow stick, a run, Quick Run; `hand` = a shimmy grip on a ledge. */
export type GaitKind = "walk" | "run" | "rush" | "hand";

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
  /**
   * A gun fired: `pos` = its muzzle (where the shot starts), `dir` = the shot's flight. `gun` is the hero's current gun for a
   * player shot and `hand` the gun that fired (playtest 2 #14: the twin pistols alternate R / L, the two-handed guns "R");
   * enemy shots (gunner) omit both.
   */
  | { type: "shot"; actor: number; charged: boolean; pos: Vec3; dir: Vec3; gun?: GunId; hand?: GunHand }
  | { type: "spell"; actor: number; spell: MagicId; pos: Vec3 }
  | { type: "item"; actor: number; item: string }
  /** `regain`: a rank-up back into a rank lost less than a second ago (no slam, no rank-up sound). */
  | { type: "styleRank"; rank: number; up: boolean; regain?: boolean }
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
  /**
   * The lock target or the armed state changed (armed with no target: lock-on waits for an enemy to come close);
   * `press` = a G / R3 press did it this step (not a kill or the automatic pick).
   */
  | { type: "lock"; target: number | null; armed: boolean; press: boolean }
  /** Telegraph just before an enemy attack becomes dangerous. */
  | { type: "enemyTell"; actor: number; pos: Vec3; move?: string }
  | { type: "deck"; deck: "magic" | "items"; open: boolean }
  /**
   * A deck slot could not be used: not enough MP, no items of that kind left, (round 11) an empty magic slot, or
   * (round 9) not enough Surge meter for a burst escape / (round 11) a burst pressed while staggered (HUD "deny").
   * `deck` / `index` name the slot when its id alone cannot (an empty magic slot has id "").
   */
  | { type: "castFail"; reason: CastFailReason; slot: string; deck?: "magic" | "items"; index?: number }
  /** Burst escape connected (round 9: guard + heavy): the view shows a shockwave ring + flash, audio plays a boom. */
  | { type: "burst"; actor: number; pos: Vec3 }
  /** Gauntlets: a grabbed enemy was let go (thrown = it flies and hits others); `move` = the move that let go (round 9). */
  | { type: "throw"; actor: number; target: number; thrown: boolean; pos: Vec3; move?: string }
  /** Lock-on moved to another target (wheel / flick, or a hop when the locked one died). `lock` follows too. */
  | { type: "lockSwitch"; from: number; to: number }
  /** The one air jump (double jump). */
  | { type: "airJump"; actor: number; pos: Vec3 }
  /** Quick Run starts: straight away with Shift held while moving (decision 2a), or after the dodge roll a held Rush (X / L3) flows from. */
  | { type: "rush"; actor: number; pos: Vec3 }
  /** Dodge roll starts (tap Rush on the ground); `dir` = unit roll direction. */
  | { type: "dodge"; actor: number; pos: Vec3; dir: Vec3 }
  /** An enemy hit or shot would have landed during the dodge's invulnerable frames (World.slowMo starts, style bonus). */
  | { type: "perfectDodge"; actor: number; pos: Vec3; attacker: number }
  /** An enemy shot sent back at `target` (its shooter): by a perfect guard (double damage + stagger) or a swing (bat). */
  | { type: "reflect"; id: number; kind: ProjectileKind; by: "guard" | "attack"; pos: Vec3; target: number }
  /** Gravity (round 9): the ball forms at `pos` ("pull", above the hero) and pulls the arena in, then crushes ("crush"). */
  | { type: "gravityWell"; phase: "pull" | "crush"; pos: Vec3 }
  /**
   * Magnet (round 9): the orb forms at `pos` ("pull"), ticks small damage on its held clump ("tick"), lets go
   * ("release": a re-cast or Gravity taking over); round 11: the hold ends in a small crush that knocks the clump down ("crush").
   */
  | { type: "magnetWell"; phase: "pull" | "tick" | "release" | "crush"; pos: Vec3 }
  /** Aero (round 9): the wind barrier starts around the hero at `pos`; round 11: with a shove pulse of `radius` m (the view draws its ring). */
  | { type: "aero"; pos: Vec3; radius?: number }
  /** Wall kick-jump (field scene, round 9): `dir` = the wall's normal (unit, away from the wall). */
  | { type: "wallKick"; actor: number; pos: Vec3; dir: Vec3 }
  /** Ledge grab: the hero catches a reachable ledge top and hangs. */
  | { type: "ledgeGrab"; actor: number; pos: Vec3 }
  /** Jump pressed while hanging: climbs up onto the ledge. */
  | { type: "ledgeClimb"; actor: number; pos: Vec3 }
  /** Moved away or guarded while hanging: drops off the ledge. */
  | { type: "ledgeDrop"; actor: number; pos: Vec3 }
  /**
   * Encounter zone lifecycle (field scene): entered (wave part 1 spawned, the courtyard seals), cleared (the seals open),
   * or reset (the hero slipped out through a doorway before it had closed: the wave is off).
   */
  | { type: "zone"; id: string; state: "active" | "cleared" | "reset"; pos: Vec3 }
  /** Field (round 11): an enemy sent away without dying (its courtyard's wave reset: the hero slipped out before the doorways closed). */
  | { type: "despawn"; actor: number; kind: string; pos: Vec3 }
  /** Field (round 11): part 2 of a zone's wave arrived. */
  | { type: "reinforce"; zone: string; pos: Vec3 }
  /** Field (round 11): a courtyard seal slammed shut, or starts opening; gate = a dropped portcullis, rubble = a collapsed arch. */
  | { type: "seal"; zone: string; phase: "shut" | "open"; kind: "gate" | "rubble"; pos: Vec3 }
  /** Field (round 11): a knocked or thrown body hit a wall, a cliff or a zone seal at `speed` m/s (seal = it was a seal). */
  | { type: "wallSlam"; actor: number; pos: Vec3; speed: number; seal: boolean }
  /** Whip (round 9): the lash caught `target` and drags it in ("pull") or reels the hero to it ("reel"); `pos` = the victim. */
  | { type: "lash"; kind: "pull" | "reel"; actor: number; target: number; pos: Vec3 }
  /** Scythe hook (round 9): `target` is being dragged from `pos` to `to` (the hook-and-drag yank). */
  | { type: "hook"; actor: number; target: number; pos: Vec3; to: Vec3 }
  /**
   * Running sounds: a foot touched down in the hero's run cycle (sim/gait.ts; the rig's legs follow the same
   * clock), or a hand gripped the ledge while shimmying (`foot` "hand"). `cycle` = where in the gait cycle
   * (0..1: right foot down at FOOTFALL.contact = 0.44, left half a cycle later at 0.94), `frame` = sim frame, `n` = step count; `jitter` (-1..1) and
   * `tone` (0..1) are this step's seeded variation (pitch, filter).
   */
  | { type: "footstep"; actor: number; pos: Vec3; foot: "L" | "R" | "hand"; surface: Surface; gait: GaitKind; frame: number; cycle: number; n: number; jitter: number; tone: number };

export type GameEventType = GameEvent["type"];
