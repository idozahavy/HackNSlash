import type { EnemyKind } from "../../combat/types";
import type { Target } from "../../sim/actors";
import type { Stage } from "../stage";
import { DummyRig, type TargetRig } from "./dummyRig";
import { EnemyRig, type RigEnv } from "./enemy/base";
import { BruteRig } from "./enemy/brute";
import { GunnerRig } from "./enemy/gunner";
import { ImpRig } from "./enemy/imp";
import { WispRig } from "./enemy/wisp";

const BUILD: Record<EnemyKind, (stage: Stage, env: RigEnv) => EnemyRig> = {
  imp: (s, e) => new ImpRig(s, e),
  wisp: (s, e) => new WispRig(s, e),
  brute: (s, e) => new BruteRig(s, e),
  gunner: (s, e) => new GunnerRig(s, e),
};

/**
 * Keeps one rig per live target, matched by target id every frame: enemies spawn and are removed at
 * runtime (sandbox spawns, corpse removal, clear), so rigs are acquired on first sight and released
 * when their target leaves `world.targets`. Released rigs are hidden and pooled per kind, so a wave
 * of spawns after warm-up allocates no meshes or materials. A look change disposes everything (the
 * stage root goes) and the registry starts empty.
 */
export class TargetRigs {
  private readonly byId = new Map<number, TargetRig>();
  private readonly pool = new Map<string, TargetRig[]>();
  private stamp = 0;

  constructor(private readonly stage: Stage, private readonly env: RigEnv) {}

  /** Binds / releases rigs to match `targets`, then updates every bound rig. */
  sync(targets: readonly Target[], dt: number, t: number, alpha: number, frame: number): void {
    const s = ++this.stamp;
    for (const tg of targets) {
      let r = this.byId.get(tg.id);
      if (r && r.target !== tg) { this.release(r); r = undefined; }
      if (!r) {
        r = this.acquire(tg);
        this.byId.set(tg.id, r);
      }
      r.stamp = s;
      if (r instanceof EnemyRig) r.stampFrame = frame;
      r.update(dt, t, alpha);
    }
    for (const [id, r] of this.byId) {
      if (r.stamp === s) continue;
      this.byId.delete(id);
      this.release(r);
    }
  }

  get(id: number): TargetRig | undefined {
    return this.byId.get(id);
  }

  /** Every bound rig (debug previews). */
  all(): IterableIterator<TargetRig> {
    return this.byId.values();
  }

  /** Warm the pool so the first spawns of a kind do not build meshes mid-fight. */
  prewarm(kind: EnemyKind, n: number): void {
    const list = this.poolFor(kind);
    while (list.length < n) {
      const r = BUILD[kind](this.stage, this.env);
      r.root.setEnabled(false);
      list.push(r);
    }
  }

  private acquire(tg: Target): TargetRig {
    const kind = tg.enemy?.kind ?? "dummy";
    const r = this.poolFor(kind).pop() ?? (tg.enemy ? BUILD[tg.enemy.kind](this.stage, this.env) : new DummyRig(this.stage));
    r.bind(tg);
    return r;
  }

  private release(r: TargetRig): void {
    r.target = null;
    r.unbind?.();
    r.root.setEnabled(false);
    this.poolFor(r.kind).push(r);
  }

  private poolFor(kind: string): TargetRig[] {
    let l = this.pool.get(kind);
    if (!l) this.pool.set(kind, (l = []));
    return l;
  }
}
