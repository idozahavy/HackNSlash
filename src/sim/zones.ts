import type { EnemyKind } from "../combat/types";
import type { Rng } from "../core/rng";
import { ZONES, type ZoneDef } from "./terrain";

export type ZoneLifecycle = "idle" | "active" | "cleared";

export interface ZoneRuntime {
  readonly def: ZoneDef;
  state: ZoneLifecycle;
  /** Enemy ids spawned for the current wave (cleared once the zone is cleared). */
  enemyIds: number[];
}

export interface ZoneHost {
  readonly rng: Rng;
  spawn(kind: EnemyKind, count: number, near: { x: number; z: number }): number[];
  isAlive(id: number): boolean;
}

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
 * Encounter zones (KH ambush, field scene, decision round 9): entering an idle zone spawns a mixed wave
 * around its center; a light barrier (World.applyZoneBarrier) keeps the hero inside until every spawned
 * enemy is dead, then the zone is marked cleared and the barrier drops. Pure sim logic: deterministic
 * given the world's seeded Rng, no view or Havok here.
 */
export class ZoneSystem {
  readonly zones: ZoneRuntime[] = ZONES.map((def) => ({ def, state: "idle", enemyIds: [] }));

  /** Player position check + wave lifecycle. Call once per world step, after enemies have been stepped. */
  step(host: ZoneHost, playerX: number, playerZ: number): void {
    for (const z of this.zones) {
      const d = Math.hypot(playerX - z.def.x, playerZ - z.def.z);
      if (z.state === "idle") {
        if (d <= z.def.radius) {
          z.state = "active";
          z.enemyIds = [];
          for (const w of rollWave(host.rng)) z.enemyIds.push(...host.spawn(w.kind, w.count, { x: z.def.x, z: z.def.z }));
        }
      } else if (z.state === "active") {
        if (z.enemyIds.length > 0 && z.enemyIds.every((id) => !host.isAlive(id))) {
          z.state = "cleared";
          z.enemyIds = [];
        }
      }
    }
  }

  /** True while `pos` (x, z) sits inside an active zone's barrier (World clamps the hero back inside it). */
  clampInto(pos: { x: number; z: number }): boolean {
    for (const z of this.zones) {
      if (z.state !== "active") continue;
      const dx = pos.x - z.def.x, dz = pos.z - z.def.z;
      const d = Math.hypot(dx, dz);
      if (d > z.def.radius) {
        const k = z.def.radius / (d || 1);
        pos.x = z.def.x + dx * k;
        pos.z = z.def.z + dz * k;
        return true;
      }
    }
    return false;
  }

  /** Sandbox reset: every zone back to idle (its enemies are already gone via World.clearEnemies). */
  reset(): void {
    for (const z of this.zones) {
      z.state = "idle";
      z.enemyIds = [];
    }
  }

  snapshot(): { id: string; state: ZoneLifecycle; x: number; z: number; radius: number }[] {
    return this.zones.map((z) => ({ id: z.def.id, state: z.state, x: z.def.x, z: z.def.z, radius: z.def.radius }));
  }
}
