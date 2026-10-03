import { EXPLOSION_MOVE } from "../combat/abilities";
import type { GameEvent } from "../combat/events";
import type { Vec3 } from "../combat/types";
import { playStep } from "./footsteps";
import type { Sfx } from "./sfx";

/**
 * Turns the sim's events into sounds. The only place that decides which event makes which noise,
 * so retuning the mix never touches combat code. `posOf` resolves an actor id to its position
 * (null = unknown / gone, the sound plays centred).
 */
/** Round 9 grapple moves whose slam is a body driven into the floor (a heavier crunch than a plain slam hit). */
const GRAPPLE_SLAMS = new Set(["gauntlets.piledriver", "gauntlets.groundSlam", "gauntlets.suplex"]);
/** Lock-on armed with nothing in range (playtest 2): the lock-on chirp, softer and a fourth lower. */
const LOCK_ARM = { gain: 0.55, pitch: -5 } as const;

export function playEvents(sfx: Sfx, events: readonly GameEvent[], posOf: (actor: number) => Vec3 | null): void {
  // A lock switch also emits `lock` in the same step; the switch tick replaces the lock-on chirp.
  const switched = events.some((e) => e.type === "lockSwitch");
  for (const e of events) {
    switch (e.type) {
      case "swing":
        // Explosion's burst sounds on its one swing (hit window), so it plays once however many it hits.
        if (e.move === EXPLOSION_MOVE.id) sfx.play("explosion", at(posOf(e.actor)));
        else if (e.weapon === "whip") sfx.play("whipCrack", { ...at(posOf(e.actor)), pitch: e.heavy ? -3 : 0, gain: e.heavy ? 1.2 : 1 });
        else if (e.weapon === "scythe") sfx.play("reapSwing", { ...at(posOf(e.actor)), pitch: e.heavy ? -3 : 0, gain: e.heavy ? 1.2 : 1 });
        else sfx.play(e.heavy ? "swingHeavy" : "swing", at(posOf(e.actor)));
        break;
      case "hit": {
        const pos = { pos: e.pos };
        if (e.weapon === "gauntlets") sfx.play("hitBlunt", pos);
        else if (e.weapon === "whip" && !e.heavy) sfx.play("whipHit", pos);
        else if (e.weapon === "scythe") {
          // a slicing reap; heavy reaps keep the heavy hit's weight underneath
          sfx.play("reapHit", pos);
          if (e.heavy) sfx.play("hitHeavy", { pos: e.pos, gain: 0.6 });
        } else sfx.play(e.heavy ? "hitHeavy" : "hit", pos);
        if (e.reaction === "launch") sfx.play("launch", pos);
        else if (e.reaction === "slam") sfx.play(GRAPPLE_SLAMS.has(e.move) ? "grappleSlam" : "slam", pos);
        break;
      }
      case "guard":
        sfx.play(e.perfect ? "perfectGuard" : "guard", { pos: e.pos });
        break;
      case "guardBreak":
        sfx.play("guardBreak", { pos: e.pos });
        break;
      case "jump":
        sfx.play("jump", { pos: e.pos });
        break;
      case "land":
        sfx.play("land", { pos: e.pos, gain: e.hard ? 1.4 : 0.8 });
        break;
      case "charge":
        sfx.play("chargeReady", { pitch: e.level === 2 ? 5 : 0 });
        break;
      case "projectile":
        if (e.kind === "bladeThrow") sfx.play("swing", { pos: e.pos, pitch: 3 });
        else if (e.kind === "wave") sfx.play("swingHeavy", { pos: e.pos, pitch: -3 });
        else if (e.kind === "scytheOrbit") sfx.play("reapSwing", { pos: e.pos, pitch: 3 });
        break;
      case "shot":
        switch (e.gun) {
          case "shotgun":
            sfx.play("shotgunBlast", { pos: e.pos });
            break;
          case "rocket":
            sfx.play("rocketLaunch", { pos: e.pos, pitch: e.charged ? -3 : 0, gain: e.charged ? 1.2 : 1 });
            break;
          case "spread":
            sfx.play("spreadBurst", { pos: e.pos });
            break;
          default:
            sfx.play("shot", { pos: e.pos });
        }
        break;
      case "spell":
        sfx.play(e.spell, { pos: e.pos });
        break;
      case "item":
        sfx.play("item");
        break;
      case "styleRank":
        // a rank drop is silent (user decision: no sound on lowering style rank); the HUD still shows it
        // a quiet regain (back into a rank lost under a second ago) has no slam on the HUD and no sound either
        if (e.up && !e.regain) sfx.play("rankUp", { rank: e.rank });
        break;
      case "surge":
        sfx.play(e.on ? "surgeOn" : "surgeOff");
        break;
      case "reactionAvailable":
        if (e.command) sfx.play("reactionPrompt");
        break;
      case "reactionUsed":
        sfx.play("confirm");
        break;
      case "death":
        sfx.play("enemyDeath", { pos: e.pos });
        break;
      case "despawn":
        sfx.play("enemyDeath", { pos: e.pos, pitch: 6, gain: 0.35 });
        break;
      case "playerHurt":
        sfx.play("playerHurt", { pos: e.pos });
        break;
      case "weaponSwap":
        sfx.play("swap");
        break;
      case "lock":
        // armed with no target: G / R3 with nothing in range gets a softer, lower lock-on chirp (the press is heard);
        // the fight just ending stays silent; lock-off plays only when the lock is switched off
        if (e.target === null) {
          if (!e.armed) sfx.play("lockOff");
          else if (e.press) sfx.play("lockOn", LOCK_ARM);
        } else if (!switched) sfx.play("lockOn");
        break;
      case "lockSwitch":
        sfx.play("lockSwitch");
        break;
      case "airJump":
        sfx.play("airJump", { pos: e.pos });
        break;
      case "rush":
        sfx.play("rush", { pos: e.pos });
        break;
      case "dodge":
        sfx.play("dodge", { pos: e.pos });
        break;
      case "perfectDodge":
        sfx.play("perfectDodge", { pos: e.pos });
        break;
      case "reflect":
        // A perfect-guard reflect sends it back with double damage: lower and heavier than a bat-back.
        sfx.play("reflect", e.by === "guard" ? { pos: e.pos, pitch: -4, gain: 1.3 } : { pos: e.pos, pitch: 2, gain: 0.85 });
        break;
      case "castFail":
        sfx.play("deny");
        break;
      case "burst":
        sfx.play("burst", { pos: e.pos });
        break;
      case "throw":
        if (e.thrown) sfx.play("swingHeavy", { pos: e.pos, pitch: -2 });
        else if (e.move === "gauntlets.skyToss") sfx.play("toss", { pos: e.pos });
        break;
      case "enemyTell":
        sfx.play("enemyTell", { pos: e.pos });
        break;
      case "deck":
        if (e.open) sfx.play("deckOpen");
        break;
      case "gravityWell":
        // the ball forming plays through the "spell" event's cast sound; the crush gets gravity's thud again
        if (e.phase === "crush") sfx.play("gravity", { pos: e.pos, pitch: -2, gain: 1.2 });
        break;
      case "magnetWell":
        if (e.phase === "tick") sfx.play("magnetTick", { pos: e.pos });
        else if (e.phase === "release") sfx.play("magnetTick", { pos: e.pos, pitch: -7, gain: 0.8 }); // the orb lets go: a lower, softer snap
        else if (e.phase === "crush") sfx.play("gravity", { pos: e.pos, pitch: 3, gain: 0.9 }); // round 11: the end crush, a lighter Gravity thud
        break;
      case "aero":
        sfx.play("aero", { pos: e.pos });
        break;
      // Field scene (round 9): reuse existing sounds rather than adding new recipes (audio/recipes.ts
      // is shared with other lanes) — a wall kick is a snappy jump, a grab/climb a soft/firm landing,
      // a drop a quick slip, a zone barrier a Surge-style shimmer opening or closing.
      case "wallKick":
        sfx.play("jump", { pos: e.pos, pitch: 5, gain: 1.1 });
        break;
      case "ledgeGrab":
        sfx.play("land", { pos: e.pos, gain: 0.4 });
        break;
      case "ledgeClimb":
        sfx.play("land", { pos: e.pos, gain: 0.9 });
        break;
      case "ledgeDrop":
        sfx.play("dodge", { pos: e.pos, pitch: -3, gain: 0.7 });
        break;
      case "zone":
        sfx.play(e.state === "active" ? "surgeOn" : "surgeOff", { pos: e.pos });
        break;
      // Round 11 courtyards: a portcullis clangs down (a deep guard break), an arch caves in (a low
      // blast), a seal opens (the barrier's old shimmer); part 2 arrives with a low tell; a body hits a wall
      case "seal":
        if (e.phase === "open") sfx.play("surgeOff", { pos: e.pos, pitch: -3, gain: 0.8 });
        else if (e.kind === "gate") sfx.play("guardBreak", { pos: e.pos, pitch: -7 });
        else sfx.play("rocketExplosion", { pos: e.pos, pitch: -8, gain: 0.7 });
        break;
      case "reinforce":
        sfx.play("enemyTell", { pos: e.pos, pitch: -5, gain: 1.2 });
        break;
      case "wallSlam":
        sfx.play("hitBlunt", { pos: e.pos, pitch: -5, gain: Math.min(1.2, e.speed / 12) });
        break;
      case "hook":
        sfx.play("hookYank", { pos: e.pos });
        break;
      case "projectileEnd":
        // rocket splash: contact or max range, same sound either way
        if (e.kind === "rocket" || e.kind === "rocketCharged") sfx.play("rocketExplosion", { pos: e.pos, pitch: e.kind === "rocketCharged" ? -3 : 0, gain: e.kind === "rocketCharged" ? 1.15 : 1 });
        break;
      case "lash":
        sfx.play("whipReel", { pos: e.pos, pitch: e.kind === "reel" ? -2 : 0 });
        break;
      case "footstep":
        playStep(sfx, e);
        break;
      case "moveStart":
      case "spawn":
        break; // visual only
    }
  }
}

function at(pos: Vec3 | null): { pos?: Vec3 } {
  return pos ? { pos } : {};
}
