import type { EnemyKind } from "../combat/types";
import type { Rng } from "../core/rng";
import { ZONES, type ZoneDef } from "./terrain";

export type ZoneLifecycle = "idle" | "active" | "cleared";

export interface ZoneRuntime {
  readonly def: ZoneDef;
  state: ZoneLifecycle;
  /** Enemy ids spawned for the current wave (cleared once the zone is cleared). */
  enemyIds: number[];
  /**
   * An idle zone only starts a wave once armed: the hero has to be outside it first. A sandbox reset
   * (or clear) while he stands inside would otherwise restart the wave on the very next step.
   */
  armed: boolean;
}

export interface ZoneHost {
  readonly rng: Rng;
  spawn(kind: EnemyKind, count: number, near: { x: number; z: number }): number[];
  isAlive(id: number): boolean;
}

/** Wave groups spawn this far out from the zone centre (share of its radius), evenly spread round it. */
const GROUP_RING = 0.5;

/** One wave's mix: always some imps, a wisp and a brute, a coin-flip gunner. Seeded (deterministic per run). */
function rollWave(rng: Rng): { kind: EnemyKind; count: number }[] {
  return [
    { kind: "imp" as const, count: 2 + Math.floor(rng.next() * 2) },
    { kind: "wisp" as const, count: 1 },
    { kind: "brute" as const, count: 1 },
    { kind: "gunner" as const, count: rng.next() < 0.6 ? 1 : 0 },
  ].filter((w) => w.count > 0);
}

/**
 * Encounter zones (KH ambush, field scene, decision round 9): entering an armed idle zone spawns a mixed
 * wave around its center; a light barrier keeps the hero (and the wave's enemies: a knocked-away gunner
 * must not end up out of reach) inside until every spawned enemy is dead, then the zone is marked cleared
 * and the barrier drops. Pure sim logic: deterministic given the world's seeded Rng, no view or Havok.
 */
export class ZoneSystem {
  readonly zones: ZoneRuntime[] = ZONES.map((def) => ({ def, state: "idle", enemyIds: [], armed: true }));
  /** Zones whose state changed in the last `step` (same array every step: read it, do not keep it). */
  readonly changed: ZoneRuntime[] = [];

  /** Player position check + wave lifecycle. Call once per world step, after the hero moved. */
  step(host: ZoneHost, playerX: number, playerZ: number): void {
    this.changed.length = 0;
    for (const z of this.zones) {
      const inside = Math.hypot(playerX - z.def.x, playerZ - z.def.z) <= z.def.radius;
      if (z.state === "idle") {
        if (!inside) z.armed = true;
        else if (z.armed) this.startWave(host, z);
      } else if (z.state === "active") {
        if (z.enemyIds.every((id) => !host.isAlive(id))) {
          z.state = "cleared";
          z.enemyIds = [];
          this.changed.push(z);
        }
      }
    }
  }

  /** The zone whose wave is running (at most one: the hero is held inside it), or null. */
  active(): ZoneRuntime | null {
    for (const z of this.zones) if (z.state === "active") return z;
    return null;
  }

  /**
   * Pulls `pos` (x, z) back inside the active zone's barrier, `margin` m short of its edge (a body's
   * radius). Returns whether it moved.
   */
  clampInto(pos: { x: number; z: number }, margin = 0): boolean {
    const z = this.active();
    if (!z) return false;
    const dx = pos.x - z.def.x, dz = pos.z - z.def.z;
    const d = Math.hypot(dx, dz);
    const max = Math.max(0, z.def.radius - margin);
    if (d <= max) return false;
    const k = max / (d || 1);
    pos.x = z.def.x + dx * k;
    pos.z = z.def.z + dz * k;
    return true;
  }

  /**
   * Sandbox reset / clear: every zone back to idle, its enemies already removed by the world. A zone the
   * hero stands in stays disarmed until he walks out (no instant re-ambush).
   */
  reset(playerX: number, playerZ: number): void {
    for (const z of this.zones) {
      z.state = "idle";
      z.enemyIds = [];
      z.armed = Math.hypot(playerX - z.def.x, playerZ - z.def.z) > z.def.radius;
    }
  }

  /** Only the running wave (if any) goes back to idle, disarmed (its enemies were removed, not beaten). */
  abort(): void {
    const z = this.active();
    if (!z) return;
    z.state = "idle";
    z.enemyIds = [];
    z.armed = false;
    this.changed.push(z);
  }

  snapshot(): { id: string; state: ZoneLifecycle; x: number; z: number; radius: number }[] {
    return this.zones.map((z) => ({ id: z.def.id, state: z.state, x: z.def.x, z: z.def.z, radius: z.def.radius }));
  }

  private startWave(host: ZoneHost, z: ZoneRuntime): void {
    const wave = rollWave(host.rng);
    const a0 = host.rng.next() * Math.PI * 2;
    const ids: number[] = [];
    wave.forEach((w, k) => {
      // each group at its own spot round the centre (not all stacked on it)
      const a = a0 + (k / wave.length) * Math.PI * 2;
      const r = z.def.radius * GROUP_RING;
      ids.push(...host.spawn(w.kind, w.count, { x: z.def.x + Math.sin(a) * r, z: z.def.z + Math.cos(a) * r }));
    });
    z.armed = false;
    if (ids.length === 0) return; // enemy cap reached: no ambush (and no barrier with nothing to fight)
    z.state = "active";
    z.enemyIds = ids;
    this.changed.push(z);
  }
}
