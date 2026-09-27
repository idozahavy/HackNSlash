import { Color3, Color4, Vector3 } from "@babylonjs/core";
import type { GameEvent } from "../combat/events";
import type { World } from "../sim/world";
import type { Vfx } from "./fx/vfx";
import { c4 } from "./fx/vfx";
import type { HeroRig } from "./rig/heroRig";
import { hex, type Stage } from "./stage";

/** Trauma per whip crack (the hit itself adds its own on contact). */
const CRACK_SHAKE = { light: 0.04, heavy: 0.1 };

/**
 * Whip feedback (round 9), view only: where the lash is anchored while it holds a victim (a pull or a
 * reel, read from the sim), the crack at the tip of every lash (a white-hot snap, sparks, a small shock
 * ring), and the flash where the lash catches someone.
 */
export class WhipFx {
  private readonly at = new Vector3();
  private readonly v = new Vector3();
  private readonly core = new Color4(1, 1, 1, 1);
  private readonly slash: Color4;
  private readonly spark: Color4;
  private readonly edge: Color3;

  constructor(stage: Stage, private readonly world: World, private readonly vfx: Vfx, private readonly hero: HeroRig, private readonly shake: (a: number) => void) {
    const look = stage.look;
    this.slash = c4(look.slash[1], 1);
    this.spark = c4(look.spark[1], 1);
    this.edge = hex(look.slash[1]);
  }

  /**
   * Centre of the victim the whip holds (the hero's reel target, or the one victim a whip move is
   * dragging), render-interpolated, or null. A group pull (Nightfall Gather) leaves the whip free.
   */
  anchor(alpha: number): Vector3 | null {
    const p = this.world.player;
    let id = p.reelTarget;
    if (id === null && p.combat.move?.weapon === "whip" && this.world.pulls.length === 1) id = this.world.pulls[0]!.id;
    if (id === null) return null;
    const t = this.world.targetById(id);
    if (!t || !t.alive) return null;
    Vector3.LerpToRef(t.prevPos, t.pos, alpha, this.at);
    this.at.y += t.height * 0.55;
    return this.at;
  }

  /** Per frame, after the hero rig: sparks the crack the whip reported. */
  update(): void {
    const w = this.hero.whip;
    if (!w.crack) return;
    const heavy = w.crackHeavy;
    // round 11: a small snap; a crack that lands on a victim coincides with the hit's own flash, and the two
    // added up to one white-pink ball over the target (the chain's sparks and ring carry the crack)
    this.vfx.flare(w.crackAt, this.core, heavy ? 0.4 : 0.3, 0.04);
    this.vfx.flare(w.crackAt, this.slash, heavy ? 0.7 : 0.5, 0.07);
    this.vfx.embers(w.crackAt, this.spark, heavy ? 8 : 5, 0.08, 2.6, 0.8);
    this.vfx.ring(w.crackAt, { size: heavy ? 0.7 : 0.5, life: 0.12, gain: 1.4, core: Color3.White(), edge: this.edge });
    this.shake(heavy ? CRACK_SHAKE.heavy : CRACK_SHAKE.light);
  }

  /** The lash caught someone: a snap of light on the victim (pull) or a bright hook flash (reel). */
  onEvent(e: GameEvent): void {
    if (e.type !== "lash") return;
    this.v.set(e.pos.x, e.pos.y + 1, e.pos.z);
    this.vfx.flare(this.v, this.core, e.kind === "reel" ? 0.9 : 0.7, 0.08);
    this.vfx.flare(this.v, this.slash, e.kind === "reel" ? 1.6 : 1.2, 0.14);
    this.vfx.embers(this.v, this.spark, 6, 0.2, 1.5);
  }
}
