import { HavokPlugin, Vector3, type Scene } from "@babylonjs/core";
import type { GameEvent } from "../combat/events";
import { contactPoint, shapeHits, shapeSource } from "../combat/geometry";
import { resolveHit } from "../combat/hits";
import { BLADE } from "../combat/movesets";
import { Projectile } from "../combat/projectiles";
import { Readout } from "../combat/readout";
import { StyleMeter } from "../combat/style";
import { SurgeMeter } from "../combat/surge";
import { PLAYER_ID, type HitDef, type MoveDef, type ProjectileKind, type ProjectileView, type Vec3 } from "../combat/types";
import type { InputFrame } from "../input/actions";
import { Rng } from "../core/rng";
import { Dummy, type Target } from "./actors";
import { ARENA_RADIUS, buildArenaColliders } from "./arenaColliders";
import { LockOn } from "./lockon";
import { Player } from "./player";

type HavokInstance = ConstructorParameters<typeof HavokPlugin>[1];

export const PLAYER_SPAWN = new Vector3(0, 0, -6);
/** Broken training dummies come back after ~2 s. */
export const RESPAWN_FRAMES = 120;
/** Upper bound for hitstop (settings allow 0..120 ms = 0..7 frames). */
const MAX_HITSTOP = 10;

export interface WorldOptions {
  /** Frames attacker and victim freeze on a melee hit (decision: 0 ms). */
  hitstopFrames?: number;
}

/** Settings store hitstop in ms; the sim counts whole frames. */
export function hitstopFramesFromMs(ms: number): number {
  return Math.max(0, Math.min(MAX_HITSTOP, Math.round((ms * 60) / 1000)));
}

/**
 * The simulation. Advances in fixed steps from one InputFrame; owns the player, targets, lock-on,
 * projectiles, the combat meters and the Havok world. Knows nothing about rendering.
 */
export class World {
  frame = 0;
  readonly rng: Rng;
  readonly player: Player;
  readonly targets: Target[] = [];
  readonly lock = new LockOn(BLADE.timing.farMax);
  /** Live projectiles for the view (same objects every step until they end). */
  readonly projectiles: ProjectileView[] = [];
  readonly style = new StyleMeter();
  readonly surge = new SurgeMeter();
  readonly readout = new Readout();
  hitstopFrames: number;
  private readonly shots: { p: Projectile; view: ProjectileView }[] = [];
  private nextId = 1;
  private nextShotId = 1;
  private lastLock: number | null = null;
  private events: GameEvent[] = [];

  constructor(readonly scene: Scene, havok: HavokInstance, readonly seed: number, opts: WorldOptions = {}) {
    this.rng = new Rng(seed);
    const hs = opts.hitstopFrames ?? 0;
    this.hitstopFrames = Number.isInteger(hs) ? Math.max(0, Math.min(MAX_HITSTOP, hs)) : 0;
    scene.enablePhysics(new Vector3(0, -30, 0), new HavokPlugin(false, havok));
    buildArenaColliders(scene);
    this.player = new Player(scene, PLAYER_SPAWN, 0);
    for (const [x, z] of [[0, 2], [-4, 5], [4, 5]] as const) this.targets.push(new Dummy(this.nextId++, new Vector3(x, 0, z), scene));
  }

  step(input: InputFrame, dt: number): void {
    const p = this.player;
    this.lock.step(input, p.pos, p.yaw, this.targets);
    const lockId = this.lock.target?.id ?? null;
    if (lockId !== this.lastLock) {
      this.lastLock = lockId;
      this.emit({ type: "lock", target: lockId });
    }
    p.step(input, dt, {
      lock: this.lock.target,
      targets: this.targets,
      auto: this.lock.auto,
      emit: (e) => this.emit(e),
      spawn: (kind, move, use) => this.spawnProjectile(kind, move, use),
    });
    this.playerHits();
    this.stepProjectiles(dt);
    this.stepTargets(dt);
    this.scene.getPhysicsEngine()?._step(dt); // teleports kinematic dummy colliders; dynamic bodies (debris later) advance
    const rank = this.style.rank;
    this.style.step(dt);
    this.rankChanged(rank);
    this.readout.step(this.frame);
    this.frame++;
  }

  emit(e: GameEvent): void {
    // Bounded so a paused render loop (headless tools) cannot grow the queue forever.
    if (this.events.length < 2000) this.events.push(e);
  }

  /** Events since the last drain. Called once per render; the list goes to view, audio and HUD. */
  drainEvents(): GameEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  /** Phase 3 hook: an enemy hit the player. Damage, event, and the style meter drops a rank. */
  hurtPlayer(damage: number): void {
    const p = this.player;
    const dmg = Number.isFinite(damage) ? Math.max(0, damage) : 0;
    p.hp = Math.max(0, p.hp - dmg);
    this.emit({ type: "playerHurt", damage: dmg, hp: p.hp, pos: { x: p.pos.x, y: p.pos.y, z: p.pos.z } });
    const rank = this.style.rank;
    this.style.hurt();
    this.rankChanged(rank);
  }

  /** Debug / sandbox: every dummy back at its spawn point with full health. */
  resetDummies(): void {
    for (const t of this.targets) {
      const wasDead = !t.alive;
      t.respawn();
      if (wasDead) this.emit({ type: "spawn", actor: t.id, kind: t.kind, pos: xyz(t.pos) });
    }
  }

  private playerHits(): void {
    const p = this.player;
    const f = p.fighter;
    const m = f.move;
    if (!m || p.freeze > 0) return;
    for (const { def, slot } of f.activeHits()) {
      for (const t of this.targets) {
        if (!t.alive || !f.tracker.canHit(def, slot, t.id, f.tick)) continue;
        if (!shapeHits(def.shape, p.pos, p.yaw, t)) continue;
        f.tracker.record(slot, t.id, f.tick);
        f.connected = true;
        this.applyHit(m, f.useId, def, p.pos, p.yaw, shapeSource(def.shape, p.pos, p.yaw), t, true);
      }
    }
  }

  /** Damage, reaction, meters, readout, events and hitstop for one landed hit. */
  private applyHit(move: MoveDef, use: number, def: HitDef, from: Vec3, fromYaw: number, source: Vec3, t: Target, melee: boolean): void {
    const r = resolveHit(def, from, fromYaw, t.pos);
    t.hp = Math.max(0, t.hp - r.damage);
    const killed = t.hp <= 0;
    t.body.applyHit(r, this.frame);
    t.yaw = Math.atan2(-r.dir.x, -r.dir.z); // turn to face the hit
    const rank = this.style.rank;
    const pts = this.style.addHit(move.id, use, r.style);
    this.surge.onHit(r.damage, this.style.rank);
    this.readout.onHit(this.frame, r.damage, move.name, pts);
    this.emit({
      type: "hit", attacker: PLAYER_ID, target: t.id, move: move.id, weapon: move.weapon, damage: r.damage,
      reaction: t.hurt.reaction ?? r.reaction, pos: contactPoint(source, t), dir: r.dir, heavy: r.heavy, killed,
    });
    this.rankChanged(rank);
    if (this.hitstopFrames > 0 && !killed) {
      // The attacker already moved this step; the victim has not. +1 keeps it still on the impact step
      // too, so both resume on the same step.
      t.body.freeze = Math.max(t.body.freeze, this.hitstopFrames + 1);
      if (melee) this.player.freeze = Math.max(this.player.freeze, this.hitstopFrames);
    }
    if (killed) {
      t.kill(RESPAWN_FRAMES);
      this.emit({ type: "death", actor: t.id, kind: t.kind, pos: xyz(t.pos) });
    }
  }

  private spawnProjectile(kind: ProjectileKind, move: MoveDef, use: number): void {
    const def = BLADE.projectiles.get(kind);
    if (!def) return;
    const p = this.player;
    const target = def.seek ? (this.lock.target ?? this.lock.auto) : null;
    const shot = new Projectile(this.nextShotId++, def, PLAYER_ID, move.id, use, p.pos, p.yaw, target?.id ?? null);
    const view: ProjectileView = { id: shot.id, kind, owner: PLAYER_ID, pos: shot.pos, prevPos: shot.prevPos, yaw: shot.yaw, age: 0, phase: shot.phase };
    this.shots.push({ p: shot, view });
    this.projectiles.push(view);
    this.emit({ type: "projectile", id: shot.id, kind, owner: PLAYER_ID, pos: xyz(shot.pos) });
  }

  private stepProjectiles(dt: number): void {
    if (this.shots.length === 0) return;
    const player = this.player;
    const world = {
      arenaRadius: ARENA_RADIUS,
      ownerCenter: (owner: number) => (owner === PLAYER_ID ? { x: player.pos.x, y: player.pos.y + 1.1, z: player.pos.z } : null),
      targetCenter: (id: number) => {
        const t = this.targets.find((x) => x.id === id);
        return t && t.alive ? { x: t.pos.x, y: t.pos.y + t.height * 0.55, z: t.pos.z } : null;
      },
    };
    for (const s of this.shots) {
      const shot = s.p;
      shot.step(dt, world);
      if (!shot.done) {
        const move = BLADE.move(shot.move);
        for (const t of this.targets) {
          if (t.alive && shot.tryHit(t.id, t)) this.applyHit(move, shot.use, shot.def.hit, shot.pos, shot.yaw, shot.hitCenter(), t, false);
        }
      }
      s.view.yaw = shot.yaw;
      s.view.age = shot.age;
      s.view.phase = shot.phase;
      if (shot.done) {
        this.emit({ type: "projectileEnd", id: shot.id, kind: shot.def.kind, pos: xyz(shot.pos) });
        if (shot.def.seek?.returns && shot.owner === PLAYER_ID) player.fighter.catchBlade();
      }
    }
    for (let i = this.shots.length - 1; i >= 0; i--) {
      if (!this.shots[i]!.p.done) continue;
      const view = this.shots[i]!.view;
      this.shots.splice(i, 1);
      this.projectiles.splice(this.projectiles.indexOf(view), 1);
    }
  }

  private stepTargets(dt: number): void {
    for (const t of this.targets) {
      t.prevPos.copyFrom(t.pos);
      if (!t.alive) {
        if (t.respawnIn > 0 && --t.respawnIn === 0) {
          t.respawn();
          this.emit({ type: "spawn", actor: t.id, kind: t.kind, pos: xyz(t.pos) });
        }
        continue;
      }
      const land = t.body.step(dt, ARENA_RADIUS);
      if (land) this.emit({ type: "land", actor: t.id, pos: xyz(t.pos), hard: land.hard });
    }
    this.separate();
    for (const t of this.targets) t.syncCollider();
  }

  /**
   * Soft push so bodies never overlap: targets apart from each other, and out of the hero (he is
   * authoritative). Standing dummies already block the hero through Havok; this covers the airborne
   * ones (the hero carries a juggled dummy along with an air spin) and knockback slides. Downed
   * dummies are stepped over, so they are left alone.
   */
  private separate(): void {
    const ts = this.targets;
    for (let i = 0; i < ts.length; i++) {
      const a = ts[i]!;
      if (!a.alive) continue;
      for (let j = i + 1; j < ts.length; j++) {
        const b = ts[j]!;
        if (b.alive) push(a.pos, a.height, b.pos, b.height, a.radius + b.radius, 0.5);
      }
      const p = this.player;
      if (!a.hurt.down) push(p.pos, p.height, a.pos, a.height, a.radius + p.radius, 1);
    }
    for (const t of ts) if (t.alive) t.body.keepInside(ARENA_RADIUS);
  }

  /** Plain-data view of the state for tools and tests. */
  snapshot() {
    const p = this.player;
    const c = p.combat;
    const r = (n: number) => Math.round(n * 1000) / 1000;
    const v3 = (v: Vec3): [number, number, number] => [r(v.x), r(v.y), r(v.z)];
    return {
      frame: this.frame,
      player: {
        pos: v3(p.pos), vel: v3(p.vel), yaw: r(p.yaw), grounded: p.grounded, motion: p.motion,
        state: c.state, move: c.move?.id ?? null, frame: c.frame, land: p.fighter.landFrame, charge: c.charge, chargeLevel: c.chargeLevel,
        bladeOut: c.bladeOut, floatLeft: p.fighter.floatLeft, hp: p.hp,
      },
      lock: this.lock.target?.id ?? null,
      soft: this.lock.soft?.id ?? null,
      targets: this.targets.map((t) => ({
        id: t.id, kind: t.kind, pos: v3(t.pos), alive: t.alive, hp: t.hp,
        reaction: t.hurt.reaction, airborne: t.hurt.airborne, down: t.hurt.down, stun: t.hurt.stun,
      })),
      projectiles: this.shots.map((s) => ({ id: s.p.id, kind: s.p.def.kind, pos: v3(s.p.pos), phase: s.p.phase, age: s.p.age })),
      style: { rank: this.style.rank, name: this.style.name, points: r(this.style.points) },
      surge: r(this.surge.value),
      readout: this.readout.snapshot(),
    };
  }

  private rankChanged(before: number): void {
    const now = this.style.rank;
    if (now !== before) this.emit({ type: "styleRank", rank: now, up: now > before });
  }
}

function xyz(v: Vec3): Vec3 {
  return { x: v.x, y: v.y, z: v.z };
}

/** Pushes b (and a by `share`) apart horizontally when the two vertical capsules overlap. */
function push(a: Vector3, ah: number, b: Vector3, bh: number, minDist: number, bShare: number): void {
  if (a.y > b.y + bh || b.y > a.y + ah) return;
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const d = Math.hypot(dx, dz);
  if (d >= minDist) return;
  const nx = d > 1e-4 ? dx / d : 1;
  const nz = d > 1e-4 ? dz / d : 0;
  const over = minDist - d;
  b.x += nx * over * bShare;
  b.z += nz * over * bShare;
  if (bShare < 1) {
    a.x -= nx * over * (1 - bShare);
    a.z -= nz * over * (1 - bShare);
  }
}
