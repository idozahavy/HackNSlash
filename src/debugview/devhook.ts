import type { Scene } from "@babylonjs/core";
import { installHitboxOverlay, type HitboxWorld } from "./hitboxOverlay";

/** The render-time half of the sandbox debug views; the game calls update(alpha) once per render. */
export interface DebugViewHook {
  update(alpha: number): void;
  /** Hitbox view on / off (what __game.hitboxes(on) does), for the pause menu's Sandbox tab. */
  setHitboxes(on: boolean): void;
  readonly hitboxesOn: boolean;
}

/**
 * One entry point for src/debugview so the game loop is wired once: creates the debug views
 * (currently the 3D hitbox overlay, `__game.hitboxes(true)`) and returns their per-render hook.
 * Everything starts off; nothing is drawn or collected until a debug call switches it on.
 */
export function installDebugView(game: { stage: { scene: Scene }; world: HitboxWorld }): DebugViewHook {
  const hitboxes = installHitboxOverlay(game);
  return {
    update(alpha) {
      hitboxes.update(alpha);
    },
    setHitboxes(on) {
      game.world.setDebugShapes(on);
      hitboxes.overlay.setEnabled(on);
    },
    get hitboxesOn() {
      return hitboxes.overlay.isEnabled;
    },
  };
}
