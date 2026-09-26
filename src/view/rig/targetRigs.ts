import type { EnemyKind } from "../../combat/types";
import type { Target } from "../../sim/actors";
import type { Stage } from "../stage";
import { DummyRig, type TargetRig } from "./dummyRig";
import { EnemyRig, type RigEnv } from "./enemy/base";
import { BruteRig } from "./enemy/brute";
import { GunnerRig } from "./enemy/gunner";
import { ImpRig } from "./enemy/imp";
import { WispRig } from "./enemy/wisp";

/**
 * Rigs built per kind when a look is set (behind the loading screen / look switch), so a wave of
 * spawns binds pooled rigs instead of building meshes mid-fight (perf/state.md PERF-001: a fresh
 * 14-enemy wave blocked the main thread ~160 ms). Sized for the sandbox's largest single spawn (10) and
 * the benchmark crowd (8 imps + 2 of each other kind) plus corpses that still hold their rig for
 * CORPSE_FRAMES; larger crowds still build the extra rigs on demand.
 */
export const RIG_PREWARM: Readonly<Record<EnemyKind, number>> = { imp: 12, wisp: 4, brute: 4, gunner: 4 };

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
      const r = this.build(kind);
      r.root.setEnabled(false);
      list.push(r);
    }
  }

  /** A new rig of a kind, lit by the look's character light (enemies: the enemy exposure; dummies: props). */
  private build(kind: EnemyKind | "dummy"): TargetRig {
    const r = kind === "dummy" ? new DummyRig(this.stage) : BUILD[kind](this.stage, this.env);
    this.stage.chars.tag(r.root, kind === "dummy" ? "prop" : "enemy");
    return r;
  }

  /** prewarm() every enemy kind to its RIG_PREWARM count. */
  prewarmAll(counts: Readonly<Record<EnemyKind, number>> = RIG_PREWARM): void {
    for (const kind of Object.keys(counts) as EnemyKind[]) this.prewarm(kind, counts[kind]);
  }

  /** Rigs of a kind waiting in the pool (not bound to a target). */
  pooled(kind: EnemyKind | "dummy"): number {
    return this.pool.get(kind)?.length ?? 0;
  }

  private acquire(tg: Target): TargetRig {
    const kind = tg.enemy?.kind ?? "dummy";
    const r = this.poolFor(kind).pop() ?? this.build(tg.enemy?.kind ?? "dummy");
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
