import { HavokPlugin, Vector3, type Scene } from "@babylonjs/core";
import { AttackTokens, type Sense } from "../combat/ai";
import { MIND } from "../combat/enemy";
import type { GameEvent } from "../combat/events";
import { contactPoint, shapeHits, shapeSource } from "../combat/geometry";
import { chipDamage, GUARD, resolveGuard } from "../combat/guard";
import { resolveHit, type HitResult } from "../combat/hits";
import { ENEMIES, ENEMY_PROJECTILES, isEnemyKind } from "../combat/moves/enemies";
import { BLADE } from "../combat/movesets";
import { Projectile } from "../combat/projectiles";
import { Readout } from "../combat/readout";
import { StyleMeter } from "../combat/style";
import { SurgeMeter } from "../combat/surge";
import { PLAYER_ID, type EnemyKind, type HitDef, type MoveDef, type ProjectileDef, type ProjectileKind, type ProjectileView, type Team, type Vec3 } from "../combat/types";
import { yawTo } from "../combat/vec";
import type { InputFrame } from "../input/actions";
import { Rng } from "../core/rng";
import { Dummy, type Target } from "./actors";
import { ARENA_RADIUS, buildArenaColliders } from "./arenaColliders";
import { CORPSE_FRAMES, Enemy } from "./enemies";
import { LockOn } from "./lockon";
import { Player } from "./player";

type HavokInstance = ConstructorParameters<typeof HavokPlugin>[1];

export const PLAYER_SPAWN = new Vector3(0, 0, -6);
/** Broken training dummies come back after ~2 s. */
export const RESPAWN_FRAMES = 120;
/** Upper bound for hitstop (settings allow 0..120 ms = 0..7 frames). */
const MAX_HITSTOP = 10;
/** Sandbox spawn limits: per call, and enemies alive at once. */
export const MAX_SPAWN = 30;
export const MAX_ENEMIES = 60;

const ENEMY_SHOTS = new Map<ProjectileKind, ProjectileDef>(ENEMY_PROJECTILES.map((p) => [p.kind, p]));

export interface WorldOptions {
  /** Frames attacker and victim freeze on a melee hit (decision: 0 ms). */
  hitstopFrames?: number;
}

/** Settings store hitstop in ms; the sim counts whole frames. */
export function hitstopFramesFromMs(ms: number): number {
  return Math.max(0, Math.min(MAX_HITSTOP, Math.round((ms * 60) / 1000)));
}

interface Shot {
  p: Projectile;
  view: ProjectileView;
  /** Move that fired it (readout, style, hit event). */
  move: MoveDef;
  /** Player shots hit targets (enemies, dummies); enemy shots hit the hero. */
  team: Team;
}

/**
 * The simulation. Advances in fixed steps from one InputFrame; owns the player, targets (training
 * dummies and enemies), lock-on, projectiles, the combat meters and the Havok world. Knows nothing
 * about rendering.
 */
export class World {
  frame = 0;
  readonly rng: Rng;
  readonly player: Player;
  /** Everything the hero can hit and lock on to: training dummies and live enemies (and corpses for a moment). */
  readonly targets: Target[] = [];
  /** Enemies, in spawn (id) order; dead ones stay CORPSE_FRAMES with state "dead", then leave both lists. */
  readonly enemies: Enemy[] = [];
  /** Melee attack tokens (at most 2 melee attackers at once). */
  readonly tokens = new AttackTokens();
  readonly lock = new LockOn(BLADE.timing.farMax);
  /** Live projectiles for the view (same objects every step until they end). */
  readonly projectiles: ProjectileView[] = [];
  readonly style = new StyleMeter();
  readonly surge = new SurgeMeter();
  readonly readout = new Readout();
  hitstopFrames: number;
  /** Enemy AI on (sandbox toggle). Off: enemies stand still but still react to hits. */
  ai = true;
  /**
   * Phase 4 hook: after a perfect guard the attacker is staggered and a Counter reaction command is
   * available ("reactionAvailable" events open / close it). `left` counts the window down.
   */
  counter: { target: number; left: number } | null = null;
  private readonly shots: Shot[] = [];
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
    for (const t of this.targets) t.prevPos.copyFrom(t.pos);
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
    this.stepEnemies(dt);
    this.stepProjectiles(dt);
    this.stepTargets(dt);
    this.stepCounter();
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

  /** Damage to the hero: event, style drops a rank, and 0 HP knocks him out (up again with full HP after ~2 s). */
  hurtPlayer(damage: number): void {
    const p = this.player;
    const dmg = Number.isFinite(damage) ? Math.max(0, damage) : 0;
    p.hp = Math.max(0, p.hp - dmg);
    this.emit({ type: "playerHurt", damage: dmg, hp: p.hp, pos: { x: p.pos.x, y: p.pos.y, z: p.pos.z } });
    const rank = this.style.rank;
    this.style.hurt();
    this.rankChanged(rank);
    if (p.hp <= 0) p.knockOut();
  }

  /** Debug / sandbox: every dummy back at its spawn point with full health. */
  resetDummies(): void {
    for (const t of this.targets) {
      if (t.enemy) continue;
      const wasDead = !t.alive;
      t.respawn();
      if (wasDead) this.emit({ type: "spawn", actor: t.id, kind: t.kind, pos: xyz(t.pos) });
    }
  }

  /**
   * Sandbox: spawn `count` enemies of `kind` in a loose ring around `near` (default: 7 m in front of the
   * hero). Returns the new ids. Clipped to MAX_SPAWN per call and MAX_ENEMIES alive.
   */
  spawn(kind: EnemyKind, count: number, near?: { x: number; z: number }): number[] {
    if (!isEnemyKind(kind)) throw new Error(`unknown enemy kind "${String(kind)}"`);
    if (!Number.isInteger(count) || count < 1) throw new Error("count must be a positive integer");
    if (near && !(Number.isFinite(near.x) && Number.isFinite(near.z))) throw new Error("near must be finite");
    const st = ENEMIES[kind];
    const alive = this.enemies.filter((e) => e.alive).length;
    const n = Math.min(count, MAX_SPAWN, MAX_ENEMIES - alive);
    const p = this.player;
    const c = near ? { x: near.x, z: near.z } : { x: p.pos.x + Math.sin(p.yaw) * 7, z: p.pos.z + Math.cos(p.yaw) * 7 };
    clampInto(c, ARENA_RADIUS - 2);
    const ring = n === 1 ? 0 : Math.max(st.radius * 2.6, (n * st.radius * 2.8) / (2 * Math.PI)) + 0.4;
    const a0 = this.rng.next() * Math.PI * 2;
    const ids: number[] = [];
    for (let i = 0; i < n; i++) {
      const a = a0 + (i / n) * Math.PI * 2;
      const at = { x: c.x + Math.sin(a) * ring, z: c.z + Math.cos(a) * ring };
      clampInto(at, ARENA_RADIUS - st.radius - 0.5);
      const pos = new Vector3(at.x, st.hover, at.z);
      const cooldown = MIND.spawnCooldown + Math.floor(this.rng.next() * MIND.spawnJitter);
      const e = new Enemy(this.nextId++, st, pos, yawTo(pos, p.pos), this.scene, cooldown);
      this.enemies.push(e);
      this.targets.push(e);
      ids.push(e.id);
      this.emit({ type: "spawn", actor: e.id, kind, pos: xyz(pos) });
    }
    return ids;
  }

  /** Sandbox: remove every enemy and enemy projectile at once (no death events). */
  clearEnemies(): void {
    for (const e of this.enemies) {
      e.dispose();
      this.targets.splice(this.targets.indexOf(e), 1);
    }
    this.enemies.length = 0;
    this.tokens.clear();
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const s = this.shots[i]!;
      if (s.team !== "enemy") continue;
      this.emit({ type: "projectileEnd", id: s.p.id, kind: s.p.def.kind, pos: xyz(s.p.pos) });
      this.removeShot(i);
    }
    this.closeCounter();
  }

  /** Sandbox AI toggle. Off: enemies drop their attacks and stand idle (they still react to hits). */
  setAi(on: boolean): void {
    this.ai = on;
  }

  enemyById(id: number): Enemy | null {
    return this.enemies.find((e) => e.id === id) ?? null;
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
        this.applyHit(m, f.useId, def, p.pos, p.yaw, shapeSource(def.shape, p.pos, p.yaw), t, true, p.pos);
      }
    }
  }

  /**
   * Damage, reaction, meters, readout, events and hitstop for one hit the hero landed. `guardFrom` is
   * where the hit comes from for a shield's front check (the hero, also for his projectiles).
   */
  private applyHit(move: MoveDef, use: number, def: HitDef, from: Vec3, fromYaw: number, source: Vec3, t: Target, melee: boolean, guardFrom: Vec3): void {
    const e = t instanceof Enemy ? t : null;
    if (e?.guarding) {
      const outcome = resolveGuard({ up: true, held: Infinity, canPerfect: false }, def, t.pos, t.yaw, guardFrom);
      if (outcome === "block") {
        const r = resolveHit(def, from, fromYaw, t.pos, { guarding: true });
        t.body.vel.x += r.push.x;
        t.body.vel.z += r.push.z;
        this.emit({ type: "guard", defender: t.id, attacker: PLAYER_ID, perfect: false, pos: contactPoint(source, t) });
        return;
      }
      if (outcome === "break") {
        e.mind.shieldDown = GUARD.shieldDown;
        this.emit({ type: "guardBreak", defender: t.id, pos: contactPoint(source, t) });
      }
    }
    const r = resolveHit(def, from, fromYaw, t.pos);
    t.hp = Math.max(0, t.hp - r.damage);
    const killed = t.hp <= 0;
    if (e?.mind.armored(def) && !killed) {
      t.hurt.lastHitFrame = this.frame; // armor: damage and flash, no reaction
    } else {
      t.body.applyHit(r, this.frame);
      t.yaw = Math.atan2(-r.dir.x, -r.dir.z); // turn to face the hit
    }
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
      if (e) {
        e.mind.cancel(this.tokens, 0);
        e.kill();
      } else {
        t.kill(RESPAWN_FRAMES);
      }
      this.emit({ type: "death", actor: t.id, kind: t.kind, pos: xyz(t.pos) });
    }
  }

  /** Enemy brains, bodies, telegraphs, melee hits on the hero and projectile releases (id order). */
  private stepEnemies(dt: number): void {
    if (this.enemies.length === 0) return;
    const p = this.player;
    const playerDown = !p.vulnerable;
    const slots = this.impSlots();
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const m = e.mind;
      m.step({
        sense: this.sense(e, playerDown, slots.get(e.id)),
        stunned: e.stunned,
        down: e.down,
        dead: false,
        ai: this.ai,
        tokens: this.tokens,
        rng: this.rng,
      });
      e.act(dt, p.pos);
      e.aimAt(p.pos);
      for (const ev of m.events) {
        switch (ev.type) {
          case "moveStart":
            this.emit({ type: "moveStart", actor: e.id, move: ev.move.id });
            break;
          case "tell":
            this.emit({ type: "enemyTell", actor: e.id, pos: xyz(e.pos), move: ev.move.id });
            break;
          case "swing":
            this.emit({ type: "swing", actor: e.id, move: ev.move.id, weapon: ev.move.weapon, heavy: ev.heavy });
            break;
          case "fire":
            this.fireEnemyShot(e, ev.kind, ev.move);
            break;
        }
      }
      this.enemyMelee(e);
    }
  }

  /** What an enemy's brain sees this step. The roll is drawn only while the AI runs (determinism: id order). */
  private sense(e: Enemy, playerDown: boolean, slot: { x: number; z: number } | undefined): Sense {
    const p = this.player;
    const dx = p.pos.x - e.pos.x;
    const dz = p.pos.z - e.pos.z;
    const dist = Math.hypot(dx, dz);
    const toPlayer = dist > 1e-4 ? { x: dx / dist, z: dz / dist } : { x: Math.sin(e.yaw), z: Math.cos(e.yaw) };
    return {
      dist,
      toPlayer,
      playerDown,
      cooldown: e.mind.cooldown,
      token: this.tokens.canTake(e.id),
      slot: slot ?? { x: -toPlayer.x, z: -toPlayer.z },
      side: e.id % 2 === 0 ? 1 : -1,
      pos: { x: e.pos.x, z: e.pos.z },
      arena: ARENA_RADIUS,
      roll: this.ai ? this.rng.next() : 0,
    };
  }

  /**
   * Surround slots for the imp swarm: evenly spaced round the hero, anchored on the first imp's current
   * side so the ring does not spin as they move.
   */
  private impSlots(): Map<number, { x: number; z: number }> {
    const out = new Map<number, { x: number; z: number }>();
    const imps = this.enemies.filter((e) => e.alive && e.kind === "imp");
    const first = imps[0];
    if (!first) return out;
    const p = this.player.pos;
    const base = Math.atan2(first.pos.x - p.x, first.pos.z - p.z);
    imps.forEach((e, k) => {
      const a = base + (k / imps.length) * Math.PI * 2;
      out.set(e.id, { x: Math.sin(a), z: Math.cos(a) });
    });
    return out;
  }

  private enemyMelee(e: Enemy): void {
    const m = e.mind;
    const move = m.attack?.move;
    const p = this.player;
    if (!move || !p.vulnerable) return;
    for (const { def, slot } of m.activeHits()) {
      if (!m.tracker.canHit(def, slot, PLAYER_ID, m.frame)) continue;
      if (!shapeHits(def.shape, e.pos, e.yaw, p)) continue;
      m.tracker.record(slot, PLAYER_ID, m.frame);
      m.connected = true;
      this.hitPlayer(e.id, move, def, e.pos, e.yaw, shapeSource(def.shape, e.pos, e.yaw), e.pos);
      if (!p.vulnerable) return;
    }
  }

  /**
   * An enemy hit (melee or projectile) reaches the hero: guard rule first (perfect / block / break),
   * otherwise damage and a hit reaction. `guardFrom` is where it comes from for the front check.
   */
  private hitPlayer(attacker: number, move: MoveDef, def: HitDef, from: Vec3, fromYaw: number, source: Vec3, guardFrom: Vec3): void {
    const p = this.player;
    const r = resolveHit(def, from, fromYaw, p.pos);
    const at = contactPoint(source, p);
    switch (resolveGuard(p.guardInput(), def, p.pos, p.yaw, guardFrom)) {
      case "perfect": {
        p.perfectGuard(this.frame);
        this.emit({ type: "guard", defender: PLAYER_ID, attacker, perfect: true, pos: at });
        const e = this.enemyById(attacker);
        if (e?.alive) this.stagger(e);
        return;
      }
      case "block": {
        p.blockPush(r.push);
        this.emit({ type: "guard", defender: PLAYER_ID, attacker, perfect: false, pos: at });
        const chip = chipDamage(def);
        if (chip > 0) this.hurtPlayer(chip);
        return;
      }
      case "break":
        p.guardBroken(this.frame, r.dir);
        this.emit({ type: "guardBreak", defender: PLAYER_ID, pos: at });
        return;
      case "none":
        p.takeHit(r, this.frame);
        this.emit({
          type: "hit", attacker, target: PLAYER_ID, move: move.id, weapon: move.weapon, damage: r.damage,
          reaction: p.hurt.reaction ?? r.reaction, pos: at, dir: r.dir, heavy: r.heavy, killed: false,
        });
        this.hurtPlayer(r.damage);
    }
  }

  /** Perfect-guard reward (decision 5b): the attacker reels, open for free hits; the Counter window opens. */
  private stagger(e: Enemy): void {
    const p = this.player.pos;
    const dx = e.pos.x - p.x;
    const dz = e.pos.z - p.z;
    const l = Math.hypot(dx, dz) || 1;
    const dir = { x: dx / l, y: 0, z: dz / l };
    const r: HitResult = { damage: 0, reaction: "stagger", push: { x: dir.x * 2, y: 0, z: dir.z * 2 }, dir, stun: GUARD.stagger, style: 0, heavy: false, blocked: false };
    e.body.applyHit(r, this.frame);
    e.yaw = Math.atan2(-dir.x, -dir.z);
    e.mind.cancel(this.tokens, MIND.interruptCooldown);
    if (e.stats.guards) e.mind.shieldDown = GUARD.shieldDown;
    const open = this.counter !== null;
    this.counter = { target: e.id, left: GUARD.stagger };
    if (!open) this.emit({ type: "reactionAvailable", command: "counter" });
  }

  private stepCounter(): void {
    const c = this.counter;
    if (!c) return;
    const e = this.enemyById(c.target);
    if (--c.left <= 0 || !e || !e.alive) this.closeCounter();
  }

  private closeCounter(): void {
    if (!this.counter) return;
    this.counter = null;
    this.emit({ type: "reactionAvailable", command: null });
  }

  private spawnProjectile(kind: ProjectileKind, move: MoveDef, use: number): void {
    const def = BLADE.projectiles.get(kind);
    if (!def) return;
    const p = this.player;
    const target = def.seek ? (this.lock.target ?? this.lock.auto) : null;
    const shot = new Projectile(this.nextShotId++, def, PLAYER_ID, move.id, use, p.pos, p.yaw, target?.id ?? null);
    this.addShot(shot, move, "player");
  }

  /** Orb / bullet from an enemy's muzzle along its aim. */
  private fireEnemyShot(e: Enemy, kind: ProjectileKind, move: MoveDef): void {
    const def = ENEMY_SHOTS.get(kind);
    if (!def) return;
    const from = e.muzzle();
    const dir = { ...e.enemy.aim };
    const shot = new Projectile(this.nextShotId++, def, e.id, move.id, e.mind.useId, e.pos, e.yaw, null, { from, dir });
    this.addShot(shot, move, "enemy");
    if (kind === "bullet") this.emit({ type: "shot", actor: e.id, charged: false, pos: xyz(from), dir });
  }

  private addShot(shot: Projectile, move: MoveDef, team: Team): void {
    const view: ProjectileView = { id: shot.id, kind: shot.def.kind, owner: shot.owner, pos: shot.pos, prevPos: shot.prevPos, yaw: shot.yaw, age: 0, phase: shot.phase };
    this.shots.push({ p: shot, view, move, team });
    this.projectiles.push(view);
    this.emit({ type: "projectile", id: shot.id, kind: shot.def.kind, owner: shot.owner, pos: xyz(shot.pos) });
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
        if (s.team === "player") {
          for (const t of this.targets) {
            if (t.alive && shot.tryHit(t.id, t)) this.applyHit(s.move, shot.use, shot.def.hit, shot.pos, shot.yaw, shot.hitCenter(), t, false, player.pos);
          }
        } else if (player.vulnerable && shot.tryHit(PLAYER_ID, player)) {
          // guard check from where the shot came from (a little back along its flight)
          const v = shot.vel;
          const l = Math.hypot(v.x, v.y, v.z) || 1;
          const back = { x: shot.pos.x - (v.x / l) * 2, y: shot.pos.y - (v.y / l) * 2, z: shot.pos.z - (v.z / l) * 2 };
          this.hitPlayer(shot.owner, s.move, shot.def.hit, back, shot.yaw, shot.hitCenter(), back);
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
    for (let i = this.shots.length - 1; i >= 0; i--) if (this.shots[i]!.p.done) this.removeShot(i);
  }

  private removeShot(i: number): void {
    const view = this.shots[i]!.view;
    this.shots.splice(i, 1);
    this.projectiles.splice(this.projectiles.indexOf(view), 1);
  }

  private stepTargets(dt: number): void {
    for (const t of this.targets) {
      if (!t.alive) {
        if (t.enemy) {
          t.body.step(dt, ARENA_RADIUS); // a corpse still falls
          continue;
        }
        if (t.respawnIn > 0 && --t.respawnIn === 0) {
          t.respawn();
          this.emit({ type: "spawn", actor: t.id, kind: t.kind, pos: xyz(t.pos) });
        }
        continue;
      }
      const land = t.body.step(dt, ARENA_RADIUS);
      if (land) this.emit({ type: "land", actor: t.id, pos: xyz(t.pos), hard: land.hard });
    }
    this.removeCorpses();
    this.separate();
    for (const t of this.targets) t.syncCollider();
  }

  private removeCorpses(): void {
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i]!;
      if (e.alive || ++e.deadFor < CORPSE_FRAMES) continue;
      e.dispose();
      this.enemies.splice(i, 1);
      this.targets.splice(this.targets.indexOf(e), 1);
    }
  }

  /**
   * Soft push so bodies never overlap: targets apart from each other, and out of the hero (he is
   * authoritative). Standing dummies already block the hero through Havok; this covers the airborne
   * ones (the hero carries a juggled dummy along with an air spin) and knockback slides. Downed
   * dummies are stepped over, so they are left alone. Heavy bodies (dummies, brutes) give way less:
   * an imp swarm flows round a dummy instead of shoving it.
   */
  private separate(): void {
    const ts = this.targets;
    const weight = (t: Target) => (t.kind === "dummy" || t.kind === "brute" ? 3 : 1);
    for (let i = 0; i < ts.length; i++) {
      const a = ts[i]!;
      if (!a.alive) continue;
      for (let j = i + 1; j < ts.length; j++) {
        const b = ts[j]!;
        if (b.alive) push(a.pos, a.height, b.pos, b.height, a.radius + b.radius, weight(a) / (weight(a) + weight(b)));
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
        bladeOut: c.bladeOut, floatLeft: p.fighter.floatLeft, hp: p.hp, hpMax: p.hpMax,
        guard: { up: p.guard.up, held: p.guard.held, lastPerfect: p.guard.lastPerfect },
        hurt: { reaction: p.hurt.reaction, down: p.hurt.down, stun: p.hurt.stun, getUp: p.hurt.getUp ?? 0, ko: p.ko, invuln: p.invuln },
      },
      lock: this.lock.target?.id ?? null,
      soft: this.lock.soft?.id ?? null,
      targets: this.targets.map((t) => ({
        id: t.id, kind: t.kind, pos: v3(t.pos), alive: t.alive, hp: t.hp,
        reaction: t.hurt.reaction, airborne: t.hurt.airborne, down: t.hurt.down, stun: t.hurt.stun,
      })),
      enemies: this.enemies.map((e) => ({
        id: e.id, kind: e.kind, hp: e.hp, alive: e.alive, state: e.enemy.state, move: e.enemy.move?.id ?? null, frame: e.enemy.frame,
        tell: e.enemy.tell, guarding: e.enemy.guarding, pos: v3(e.pos), yaw: r(e.yaw), aim: v3(e.enemy.aim),
        reaction: e.hurt.reaction, airborne: e.hurt.airborne, down: e.hurt.down, cooldown: e.mind.cooldown,
      })),
      ai: this.ai,
      tokens: this.tokens.count,
      counter: this.counter ? { ...this.counter } : null,
      projectiles: this.shots.map((s) => ({ id: s.p.id, kind: s.p.def.kind, owner: s.p.owner, pos: v3(s.p.pos), phase: s.p.phase, age: s.p.age })),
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

/** Pulls a ground point inside a circle around the arena center. */
function clampInto(v: { x: number; z: number }, max: number): void {
  const d = Math.hypot(v.x, v.z);
  if (d <= max) return;
  v.x = (v.x / d) * max;
  v.z = (v.z / d) * max;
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
