import type { GameEvent } from "../combat/events";
import type { Vec3 } from "../combat/types";
import type { Sfx } from "./sfx";

/**
 * Turns the sim's events into sounds. The only place that decides which event makes which noise,
 * so retuning the mix never touches combat code. `posOf` resolves an actor id to its position
 * (null = unknown / gone, the sound plays centred).
 */
export function playEvents(sfx: Sfx, events: readonly GameEvent[], posOf: (actor: number) => Vec3 | null): void {
  for (const e of events) {
    switch (e.type) {
      case "swing":
        sfx.play(e.heavy ? "swingHeavy" : "swing", at(posOf(e.actor)));
        break;
      case "hit": {
        const pos = { pos: e.pos };
        if (e.weapon === "gauntlets") sfx.play("hitBlunt", pos);
        else sfx.play(e.heavy ? "hitHeavy" : "hit", pos);
        if (e.reaction === "launch") sfx.play("launch", pos);
        else if (e.reaction === "slam") sfx.play("slam", pos);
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
        break;
      case "shot":
        sfx.play(e.charged ? "shotCharged" : "shot", { pos: e.pos });
        break;
      case "spell":
        sfx.play(e.spell, { pos: e.pos });
        break;
      case "item":
        sfx.play("item");
        break;
      case "styleRank":
        if (e.up) sfx.play("rankUp", { rank: e.rank });
        else sfx.play("rankDown");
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
      case "playerHurt":
        sfx.play("playerHurt", { pos: e.pos });
        break;
      case "weaponSwap":
        sfx.play("swap");
        break;
      case "lock":
        sfx.play(e.target === null ? "lockOff" : "lockOn");
        break;
      case "enemyTell":
        sfx.play("enemyTell", { pos: e.pos });
        break;
      case "deck":
        if (e.open) sfx.play("deckOpen");
        break;
      case "moveStart":
      case "projectileEnd":
      case "spawn":
        break; // visual only
    }
  }
}

function at(pos: Vec3 | null): { pos?: Vec3 } {
  return pos ? { pos } : {};
}
