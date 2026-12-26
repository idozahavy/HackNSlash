import type { EnemyKind } from "../combat/types";
import type { Rng } from "../core/rng";
import { FIELD_SEALS, FIELD_SOLIDS, type SealSolid } from "./ground";
import { COURT, insideZone, ZONES, zoneWorld, type ZoneDef } from "./terrain";

export type ZoneLifecycle = "idle" | "active" | "cleared";

/** Seal timing (frames at 60 Hz). The sim owns the collider; `shut` (0 open .. 1 closed) is what the view animates. */
export const SEAL = {
  /** The gate drops / the arch collapses into the doorway over this many frames (solid from the start). */
  closeFrames: 16,
  /** The gate winches up / the rubble is blasted clear over this many frames. */
  openFrames: 36,
  /** While opening, the collider stays until `shut` falls under this (the gate is above head height by then). */
  solidOpen: 0.45,
  /** A doorway with a body in it waits up to this many frames before the seal pushes the body out and closes. */
  maxWait: 30,
};

/** Waves (decision round 11): 7-10 enemies in two parts; part 2 comes when part 1 is mostly down. */
export const WAVE = {
  /** Part 2 arrives once at most this share of part 1 still stands (rounded down: 4-5 -> 1 left). */
  part2At: 0.25,
  /** Enemy mix per zone tier: total size range, wisps, gunner range, brutes; the rest are imps. */
  mix: {
    1: { total: [7, 8], wisp: 1, gunner: [0, 1], brute: 0 },
    2: { total: [8, 9], wisp: 1, gunner: [1, 1], brute: 1 },
    3: { total: [9, 10], wisp: 2, gunner: [1, 2], brute: 2 },
  } as Record<1 | 2 | 3, { total: [number, number]; wisp: number; gunner: [number, number]; brute: number }>,
};

export interface WaveGroup {
  kind: EnemyKind;
  count: number;
}

export interface SealRuntime {
  readonly def: SealSolid;
  /** The zone wants it closed (a wave runs). */
  closed: boolean;
  /** Its collider is in the doorway now. */
  solid: boolean;
  /** 0 open .. 1 shut (the view's gate / rubble animation). */
  shut: number;
  /** Frames waited for the doorway to clear. */
  wait: number;
}

export interface ZoneRuntime {
  readonly def: ZoneDef;
  readonly index: number;
  state: ZoneLifecycle;
  /** Every enemy id spawned for the current wave, both parts (cleared once the zone is cleared). */
  enemyIds: number[];
  /**
   * An idle zone only starts a wave once armed: the hero has to be outside it first. A sandbox reset
   * (or clear) while he stands inside would otherwise restart the wave on the very next step.
   */
  armed: boolean;
  /** Part 1's ids; part 2's groups until they arrive (null once they did, or when there is none). */
  first: number[];
  pending: WaveGroup[] | null;
  /** Which part is running: 0 none, 1, 2. */
  part: 0 | 1 | 2;
  /**
   * Every doorway closed with the hero inside: he is in the fight, and leaving over the walls changes nothing any more
   * (the wave goes on, the doors open when it is cleared). Until then slipping out through a doorway resets it.
   */
  sealed: boolean;
  readonly seals: SealRuntime[];
}

/** What the zone system may do to the world. */
export interface ZoneHost {
  readonly rng: Rng;
  spawn(kind: EnemyKind, count: number, near: { x: number; z: number }): number[];
  isAlive(id: number): boolean;
  /** A body (the hero, an enemy) stands in the doorway `seal` closes. */
  sealBlocked(seal: SealSolid): boolean;
  /** Moves every body out of the doorway (the hero into the courtyard, others to the side they stand on). */
  sealClear(seal: SealSolid): void;
  /** Removes the living enemies among `ids` (a wave reset: the hero slipped out before the doorways closed), with a despawn effect. */
  despawn(ids: readonly number[]): void;
  /** Makes seal `i`'s collider solid or not (the floor API's box and the Havok box). */
  setSeal(i: number, solid: boolean): void;
}

/** A seal event for the world to announce: `shut` = it just slammed closed, `open` = it starts opening. */
export interface SealChange {
  seal: SealRuntime;
  phase: "shut" | "open";
}

/** One wave's two parts for a zone tier. Seeded (deterministic per run), 7-10 enemies in all. */
export function rollWave(rng: Rng, tier: 1 | 2 | 3): { first: WaveGroup[]; second: WaveGroup[] } {
  const m = WAVE.mix[tier];
  const total = m.total[0] + Math.floor(rng.next() * (m.total[1] - m.total[0] + 1));
  const gunners = m.gunner[0] + Math.floor(rng.next() * (m.gunner[1] - m.gunner[0] + 1));
  const imps = total - m.wisp - gunners - m.brute;
  const firstImps = Math.ceil(imps / 2);
  const first: WaveGroup[] = [
    { kind: "imp", count: firstImps },
    { kind: "wisp", count: Math.min(1, m.wisp) },
    { kind: "brute", count: tier === 3 ? 1 : 0 },
  ];
  const second: WaveGroup[] = [
    { kind: "imp", count: imps - firstImps },
    { kind: "wisp", count: m.wisp - Math.min(1, m.wisp) },
    { kind: "gunner", count: gunners },
    { kind: "brute", count: m.brute - (tier === 3 ? 1 : 0) },
  ];
  return { first: first.filter((g) => g.count > 0), second: second.filter((g) => g.count > 0) };
}

/**
 * The hero has slipped out of a courtyard whose doorways are still closing once he is this far (m) past its outer
 * wall faces: standing in a doorway is still in.
 */
export const ESCAPE_OUT = 0.6;

/** Each courtyard's lowest wall top (world y): the hero with his feet up there may be on its walls. */
const WALL_TOP = ZONES.map((_, i) => Math.min(...FIELD_SOLIDS.filter((s) => s.zone === i && (s.kind === "court" || s.kind === "lintel")).map((s) => s.y1)));
/** Up there he stands on a wall top until his centre is this far (m) past its edge (his capsule rests on the edge). */
const TOP_EDGE = 0.35;

/** Part 1 groups spawn round the courtyard's centre at this share of its smaller half extent. */
const GROUP_RING = 0.45;
/** Part 2 comes in at the courtyard's inner corners and wall middles, this far in from the walls (m). */
const EDGE_IN = 1.8;
const SPOT = { x: 0, z: 0 };

/**
 * Encounter zones (field scene, decision round 11): each zone is an enclosed ruin courtyard. Entering an
 * armed idle courtyard spawns part 1 of a seeded wave and seals every doorway (a gate drops or the arch
 * collapses into rubble); part 2 arrives when part 1 is mostly down; when every enemy of the wave is dead
 * the zone is cleared and the seals open. The seals are real colliders (the host toggles them); nothing
 * clamps anyone's position. Once he is shut in, climbing out over the walls leaves the wave running (user
 * decision, playtest 2): he may walk off, start another courtyard's wave, and climb back in to finish this one.
 * A seal never closes on a body: it waits for its doorway to clear, then pushes whatever is still in it out.
 * Pure sim logic: deterministic given the world's seeded Rng.
 */
export class ZoneSystem {
  readonly zones: ZoneRuntime[] = ZONES.map((def, index) => ({
    def, index, state: "idle", enemyIds: [], armed: true, first: [], pending: null, part: 0, sealed: false,
    seals: FIELD_SEALS.filter((s) => s.zone === index).map((s) => ({ def: s, closed: false, solid: false, shut: 0, wait: 0 })),
  }));
  /** Zones whose state changed in the last `step` / `abort` (same array every step: read it, do not keep it). */
  readonly changed: ZoneRuntime[] = [];
  /** Zones whose part 2 arrived in the last step. */
  readonly reinforced: ZoneRuntime[] = [];
  /** Seals that slammed shut or started opening in the last step. */
  readonly sealChanges: SealChange[] = [];
  /** Zones whose wave was reset in the last step because the hero slipped out before the doorways had closed. */
  readonly slipped: ZoneRuntime[] = [];

  constructor(private readonly host: ZoneHost | null = null) {}

  /** Player position check, wave parts, seals. Call once per world step, after the hero moved. */
  step(host: ZoneHost, playerX: number, playerZ: number): void {
    this.changed.length = 0;
    this.reinforced.length = 0;
    this.sealChanges.length = 0;
    this.slipped.length = 0;
    for (const z of this.zones) {
      if (z.state === "active" && !z.sealed && insideZone(z.def, playerX, playerZ) && z.seals.every((s) => s.solid)) z.sealed = true;
      if (z.state === "idle") {
        if (!insideZone(z.def, playerX, playerZ, -COURT.thick)) z.armed = true;
        else if (z.armed && insideZone(z.def, playerX, playerZ, COURT.triggerInset)) this.startWave(host, z);
      } else if (z.state === "active" && !z.sealed && !insideZone(z.def, playerX, playerZ, -(COURT.thick + ESCAPE_OUT))) {
        // out through a doorway before he was shut in: the wave resets (else he is locked out of a fight he never got into)
        this.slipOut(host, z);
      } else if (z.state === "active") {
        if (z.pending) {
          let standing = 0;
          for (const id of z.first) if (host.isAlive(id)) standing++;
          if (standing <= Math.floor(z.first.length * WAVE.part2At)) this.reinforce(host, z);
        }
        if (!z.pending && z.enemyIds.every((id) => !host.isAlive(id))) {
          z.state = "cleared";
          z.enemyIds = [];
          z.first = [];
          z.part = 0;
          z.sealed = false;
          this.openSeals(z);
          this.changed.push(z);
        }
      }
      this.stepSeals(host, z);
    }
  }

  /** Some courtyard's sealed wave runs (walledOff may be true). */
  get anySealed(): boolean {
    for (const z of this.zones) if (z.sealed) return true;
    return false;
  }

  /**
   * The walls of a sealed courtyard stand between the hero at `hero` and a body at `at`: one is inside, the other is
   * not. Up on the walls he is out of the reach of both sides (`onWalls` true: who can get at him), and looks down on
   * both (false: whom he sees and can hit). Without `hero.y` it is a body on the ground.
   */
  walledOff(hero: { x: number; y?: number; z: number }, at: { x: number; z: number }, onWalls: boolean): boolean {
    for (const z of this.zones) {
      if (!z.sealed) continue;
      const edge = hero.y !== undefined && hero.y > WALL_TOP[z.index]! - 0.1 ? TOP_EDGE : 0;
      const inside = insideZone(z.def, hero.x, hero.z, edge);
      if (!inside && insideZone(z.def, hero.x, hero.z, -(COURT.thick + edge))) {
        if (onWalls) return true;
        continue;
      }
      if (inside !== insideZone(z.def, at.x, at.z, -COURT.thick / 2)) return true;
    }
    return false;
  }

  /**
   * Sandbox reset / clear: every zone back to idle, its enemies already removed by the world, every seal
   * open at once. A zone the hero stands in stays disarmed until he walks out (no instant re-ambush).
   */
  reset(playerX: number, playerZ: number): void {
    for (const z of this.zones) {
      z.state = "idle";
      z.enemyIds = [];
      z.first = [];
      z.pending = null;
      z.part = 0;
      z.sealed = false;
      z.armed = !insideZone(z.def, playerX, playerZ, -COURT.thick);
      for (const s of z.seals) {
        s.closed = false;
        s.shut = 0;
        s.wait = 0;
        if (s.solid) {
          s.solid = false;
          this.host?.setSeal(s.def.seal, false);
        }
      }
    }
  }

  /** Every running wave goes back to idle, disarmed (its enemies were removed, not beaten); its seals open. */
  abort(): void {
    for (const z of this.zones) {
      if (z.state !== "active") continue;
      z.state = "idle";
      z.enemyIds = [];
      z.first = [];
      z.pending = null;
      z.part = 0;
      z.sealed = false;
      z.armed = false;
      this.openSeals(z);
      this.changed.push(z);
    }
  }

  /**
   * The hero went back out through a doorway before the courtyard had shut him in: the wave is aborted like a
   * sandbox clear inside it (idle, seals open), and its living enemies are sent away (the host despawns them with
   * an effect). The zone re-arms at once (he is outside), so walking back in starts a fresh wave.
   */
  private slipOut(host: ZoneHost, z: ZoneRuntime): void {
    host.despawn(z.enemyIds);
    z.state = "idle";
    z.enemyIds = [];
    z.first = [];
    z.pending = null;
    z.part = 0;
    z.armed = true;
    this.openSeals(z);
    this.changed.push(z);
    this.slipped.push(z);
  }

  snapshot(): { id: string; state: ZoneLifecycle; x: number; z: number; hx: number; hz: number; yaw: number; part: number; seals: number[] }[] {
    return this.zones.map((z) => ({ id: z.def.id, state: z.state, x: z.def.x, z: z.def.z, hx: z.def.hx, hz: z.def.hz, yaw: z.def.yaw, part: z.part, seals: z.seals.map((s) => Math.round(s.shut * 100) / 100) }));
  }

  private startWave(host: ZoneHost, z: ZoneRuntime): void {
    const wave = rollWave(host.rng, z.def.tier);
    const a0 = host.rng.next() * Math.PI * 2;
    const r = Math.min(z.def.hx, z.def.hz) * GROUP_RING;
    const ids: number[] = [];
    wave.first.forEach((g, k) => {
      // each group at its own spot round the centre (not all stacked on it)
      const a = a0 + (k / wave.first.length) * Math.PI * 2;
      zoneWorld(z.def, Math.sin(a) * r, Math.cos(a) * r, SPOT);
      ids.push(...host.spawn(g.kind, g.count, SPOT));
    });
    z.armed = false;
    if (ids.length === 0) return; // enemy cap reached: no ambush (and no seals with nothing to fight)
    z.state = "active";
    z.enemyIds = ids;
    z.first = ids.slice();
    z.pending = wave.second.length > 0 ? wave.second : null;
    z.part = 1;
    for (const s of z.seals) {
      s.closed = true;
      s.wait = 0;
    }
    this.changed.push(z);
  }

  /** Part 2: in at the courtyard's inner corners / wall middles (a seeded pick), as far from the hero as the spots allow. */
  private reinforce(host: ZoneHost, z: ZoneRuntime): void {
    const groups = z.pending!;
    z.pending = null;
    z.part = 2;
    const ex = z.def.hx - EDGE_IN, ez = z.def.hz - EDGE_IN;
    const spots: [number, number][] = [[-ex, ez], [ex, ez], [ex, -ez], [-ex, -ez], [0, ez], [ex, 0], [0, -ez], [-ex, 0]];
    const k0 = Math.floor(host.rng.next() * 4);
    groups.forEach((g, k) => {
      const [lx, lz] = spots[(k0 + k * 2 + (k >= 2 ? 1 : 0)) % spots.length]!;
      zoneWorld(z.def, lx, lz, SPOT);
      z.enemyIds.push(...host.spawn(g.kind, g.count, SPOT));
    });
    this.reinforced.push(z);
  }

  private openSeals(z: ZoneRuntime): void {
    for (const s of z.seals) {
      if (!s.closed) continue;
      s.closed = false;
      s.wait = 0;
      if (s.solid) this.sealChanges.push({ seal: s, phase: "open" });
    }
  }

  private stepSeals(host: ZoneHost, z: ZoneRuntime): void {
    for (const s of z.seals) {
      if (s.closed && !s.solid) {
        // never close on a body: wait for the doorway to clear, then push out whatever is still in it
        if (host.sealBlocked(s.def)) {
          if (++s.wait <= SEAL.maxWait) continue;
          host.sealClear(s.def);
        }
        s.solid = true;
        s.shut = 0;
        host.setSeal(s.def.seal, true);
      }
      if (s.closed) {
        if (s.shut < 1) {
          s.shut = Math.min(1, s.shut + 1 / SEAL.closeFrames);
          if (s.shut >= 1) this.sealChanges.push({ seal: s, phase: "shut" });
        }
      } else if (s.shut > 0) {
        s.shut = Math.max(0, s.shut - 1 / SEAL.openFrames);
        if (s.solid && s.shut < SEAL.solidOpen) {
          s.solid = false;
          host.setSeal(s.def.seal, false);
        }
      } else if (s.solid) {
        s.solid = false;
        host.setSeal(s.def.seal, false);
      }
    }
  }
}
