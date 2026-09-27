import type { GunView, HitDef, MoveDef, ProjectileDef, Vec3 } from "./types";

/** A source of uniform randoms in [0, 1) (the sim's seeded Rng). */
export interface RandomSource {
  next(): number;
}

/**
 * Guns on Shoot (decision 5b, round 9 expands the lineup): they sit beside the melee weapon: they
 * fire in neutral, in the air, or once the current move is past its cancel frame, and never cancel
 * the move. R (round 9) cycles GUN_ORDER. Each gun has a trigger and its own fire rate (`interval`):
 * "auto" fires every `interval` frames while Shoot is held (twin pistols: low-damage shots whose air
 * hits keep an airborne enemy hanging; shotgun: a close knockback cone whose pellets hit harder up close;
 * spread burst: a wide flinch spray at seeded random angles); "charge" fires on the press and charges while
 * held, release at full charge fires the
 * charged shot (rocket launcher: tap = one rocket, hold = a bigger one). The pistols' round-8 charged
 * pierce shot is gone (round 9 decision): the charge mechanic now belongs to the rocket launcher.
 * Round 11 (decision "Guns"): every gun fires ~25% faster; the shotgun's point-blank blast is gone (its damage
 * moved into the pellets, by distance); a rocket's direct victim also takes the splash; the spread is random.
 */
export const GUNS = {
  /** A press that could not fire yet (interval, busy) still fires within this many frames. */
  pressBuffer: 8,
  /** Frames Shoot must be held for the charged shot to be ready (charge counts from `chargeStart`). */
  chargeStart: 16,
  chargeFull: 55,
  /** A charged shot released while the hero is busy still fires within this many frames. */
  releaseBuffer: 12,
  /** Muzzle, hero-local (x right, y up, z forward). */
  muzzle: { x: 0.3, y: 1.3, z: 0.5 },
} as const;

const shape = (r: number) => ({ kind: "sphere" as const, at: { x: 0, y: 0, z: 0 }, r });
const hit = (damage: number, extra: Partial<HitDef>): HitDef => ({
  from: 0, to: 1, shape: shape(0.3), damage, reaction: "juggle", push: { back: 0.3, up: 1.2 }, stun: 10, style: 2, ...extra,
});

/**
 * Shotgun: a close cone of pellets (crowd control). Round 11: no separate point-blank blast; each pellet's
 * damage falls off with the distance it flew (pelletDamage): `nearDamage` up to `near` m, down to `farDamage` at
 * `range`. 7 pellets x 5 point blank = 35, about the old pellets (7 x 3) plus the blast (12).
 */
export const SHOTGUN = {
  pellets: 7,
  /** Total cone angle, degrees. */
  spreadDeg: 35,
  /** Range the pellets travel (life is derived from this and the pellet's speed). */
  range: 7,
  near: 2,
  nearDamage: 5,
  farDamage: 1.5,
};

/** A shotgun pellet's damage after flying `dist` m from the muzzle (round 11: more up close). */
export function pelletDamage(dist: number): number {
  const d = Number.isFinite(dist) ? Math.max(0, dist) : SHOTGUN.range;
  const k = Math.min(1, Math.max(0, (d - SHOTGUN.near) / (SHOTGUN.range - SHOTGUN.near)));
  return Math.round((SHOTGUN.nearDamage + (SHOTGUN.farDamage - SHOTGUN.nearDamage) * k) * 10) / 10;
}

/** Spread burst: a wide spray of shots at seeded random angles (round 11) that each flinch, interrupting several enemies at once. */
export const SPREAD = {
  shots: 5,
  /** Total fan angle, degrees. */
  spreadDeg: 70,
  range: 7.5,
};

/** Rocket launcher: splash on contact or at max range; a held charge makes a bigger, slower blast. */
export const ROCKET = {
  range: 11,
  chargedRange: 11,
  splashRadius: 3,
  chargedSplashRadius: 5,
};

export const GUN_PROJECTILES: readonly ProjectileDef[] = [
  /** Twin pistols: juggle on an airborne victim (small lift + air hang), a flinch on a standing one. */
  { kind: "bullet", speed: 40, life: 30, radius: 0.3, hit: hit(3, {}) },
  /** Shotgun pellet: short range, pushes the crowd back (not a launcher); `damage` is the point-blank value, pelletDamage scales it by distance. */
  { kind: "pellet", speed: 48, life: Math.ceil((SHOTGUN.range / 48) * 60), radius: 0.22, hit: hit(SHOTGUN.nearDamage, { reaction: "knockback", push: { back: 3.2, up: 0.3 }, stun: 10, style: 1 }) },
  /** Rocket: a modest direct hit, then a splash that hits every enemy in `burst.radius` once (round 11: the direct victim too). */
  {
    kind: "rocket", speed: 26, life: Math.ceil((ROCKET.range / 26) * 60), radius: 0.4,
    hit: hit(8, { shape: shape(0.4), reaction: "knockback", push: { back: 2, up: 0.6 }, stun: 14, style: 4, heavy: true }),
    burst: { radius: ROCKET.splashRadius, hit: hit(22, { reaction: "knockback", push: { back: 5, up: 1.6 }, stun: 20, style: 8, heavy: true }) },
  },
  /** Charged rocket: slower, bigger splash, launches instead of knocking back. */
  {
    kind: "rocketCharged", speed: 20, life: Math.ceil((ROCKET.chargedRange / 20) * 60), radius: 0.55,
    hit: hit(14, { shape: shape(0.55), reaction: "launch", push: { back: 3, up: 3.5 }, stun: 18, style: 10, heavy: true }),
    burst: { radius: ROCKET.chargedSplashRadius, hit: hit(40, { reaction: "launch", push: { back: 4, up: 6.5 }, stun: 24, style: 18, heavy: true }) },
  },
  /** Spread burst shot: light flinch, several land at once across the fan. */
  { kind: "spreadShot", speed: 46, life: Math.ceil((SPREAD.range / 46) * 60), radius: 0.22, hit: hit(4, { reaction: "flinch", push: { back: 1.6, up: 0.25 }, stun: 14, style: 1.5 }) },
];

const gunMove = (id: string, name: string): MoveDef => ({ id, name, weapon: "guns", anim: id, air: false, frames: 1, cancelFrom: 0, hits: [] });

/** Readout / style names for gun hits (shots are not moves of the fighter). */
export const GUN_MOVES = {
  shot: gunMove("guns.shot", "Twin Pistols"),
  shotgun: gunMove("guns.shotgun", "Shotgun"),
  rocket: gunMove("guns.rocket", "Rocket"),
  rocketCharged: gunMove("guns.rocketCharged", "Big Rocket"),
  spread: gunMove("guns.spread", "Spread Burst"),
} as const;

export type GunTrigger = "auto" | "charge";

/** Guns on R (round 9): pistols, shotgun, rocket launcher, spread burst. */
export type GunId = "pistols" | "shotgun" | "rocket" | "spread";

export interface GunDef {
  id: GunId;
  name: string;
  trigger: GunTrigger;
  /** Minimum frames between two shots (auto: mash/hold rate; charge: cooldown after a shot fires). */
  interval: number;
}

export const GUN_DEFS: Readonly<Record<GunId, GunDef>> = {
  // round 11: ~25% faster than round 9's 7 / 26 / 40 / 14
  pistols: { id: "pistols", name: "Twin Pistols", trigger: "auto", interval: 5 },
  shotgun: { id: "shotgun", name: "Shotgun", trigger: "auto", interval: 20 },
  rocket: { id: "rocket", name: "Rocket Launcher", trigger: "charge", interval: 30 },
  spread: { id: "spread", name: "Spread Burst", trigger: "auto", interval: 11 },
};

/** Gun cycle order (R). */
export const GUN_ORDER: readonly GunId[] = ["pistols", "shotgun", "rocket", "spread"];

export type GunEvent = { type: "fire"; charged: boolean } | { type: "charge" };

/** Gun trigger logic: auto fire, press buffer, charge and release. Pure; the sim spawns the shots. */
export class Guns {
  readonly view: GunView = { charge: 0, level: 0, lastShot: -1, aim: { x: 0, y: 0, z: 1 }, gun: "pistols" };
  readonly events: GunEvent[] = [];
  private cooldown = 0;
  /** Frames Shoot has been held (-1 = up). */
  private held = -1;
  private pressLeft = 0;
  private chargedLeft = 0;

  /** One step. `canFire` = the hero may shoot now (neutral, air, or past the move's cancel frame). */
  step(pressed: boolean, down: boolean, canFire: boolean, frame: number, def: Pick<GunDef, "trigger" | "interval"> = GUN_DEFS.pistols): void {
    this.events.length = 0;
    if (this.cooldown > 0) this.cooldown--;
    if (this.pressLeft > 0) this.pressLeft--;
    if (this.chargedLeft > 0) this.chargedLeft--;
    const v = this.view;
    if (pressed) {
      this.held = 0;
      this.pressLeft = GUNS.pressBuffer;
    } else if (down && this.held >= 0) {
      this.held++;
    }
    if (def.trigger === "auto") {
      // hold = a steady stream; a quick tap still fires once (press buffer)
      if (!down) this.held = -1;
      else this.pressLeft = Math.max(this.pressLeft, 1);
      v.charge = 0;
      v.level = 0;
      if (canFire && this.pressLeft > 0 && this.cooldown === 0) {
        this.pressLeft = 0;
        this.fire(false, frame, def.interval);
      }
      return;
    }
    if (!down && this.held >= 0) {
      // released: a ready charge becomes a charged shot (now or as soon as the hero is free)
      if (v.level === 1) this.chargedLeft = GUNS.releaseBuffer;
      this.held = -1;
      v.level = 0;
    }
    v.charge = this.held >= GUNS.chargeStart ? this.held - GUNS.chargeStart : 0;
    if (this.held === GUNS.chargeFull) {
      v.level = 1;
      this.events.push({ type: "charge" });
    }
    if (!canFire) return;
    if (this.chargedLeft > 0) {
      this.chargedLeft = 0;
      this.pressLeft = 0;
      this.fire(true, frame, def.interval);
    } else if (this.pressLeft > 0 && this.cooldown === 0) {
      this.pressLeft = 0;
      this.fire(false, frame, def.interval);
    }
  }

  reset(): void {
    this.cooldown = this.pressLeft = this.chargedLeft = 0;
    this.held = -1;
    this.view.charge = 0;
    this.view.level = 0;
  }

  private fire(charged: boolean, frame: number, interval: number): void {
    this.cooldown = interval;
    this.view.lastShot = frame;
    this.events.push({ type: "fire", charged });
  }
}

/**
 * `count` unit directions spread evenly across `spreadDeg` around `dir`, rotated about world up
 * (dir is near-horizontal, so this reads as a cone / fan). Deterministic: no RNG, so the arsenal
 * stays reproducible for the same seed and script.
 */
export function spreadDirs(dir: Vec3, spreadDeg: number, count: number): Vec3[] {
  if (count <= 1) return [dir];
  const total = (spreadDeg * Math.PI) / 180;
  const out: Vec3[] = [];
  for (let i = 0; i < count; i++) {
    const a = -total / 2 + (total * i) / (count - 1);
    const c = Math.cos(a), s = Math.sin(a);
    out.push({ x: dir.x * c + dir.z * s, y: dir.y, z: -dir.x * s + dir.z * c });
  }
  return out;
}

/**
 * Spread burst (round 11): `count` unit directions at random angles within `spreadDeg` around `dir` (rotated about
 * world up), drawn from the sim's seeded Rng so a seed + script still replays exactly. Stratified: one shot per
 * equal slice of the fan, jittered inside it, so the spray never bunches all shots on one side.
 */
export function randomSpreadDirs(dir: Vec3, spreadDeg: number, count: number, rng: RandomSource): Vec3[] {
  if (count <= 1) return [dir];
  const total = (spreadDeg * Math.PI) / 180;
  const slice = total / count;
  const out: Vec3[] = [];
  for (let i = 0; i < count; i++) {
    const a = -total / 2 + slice * (i + rng.next());
    const c = Math.cos(a), s = Math.sin(a);
    out.push({ x: dir.x * c + dir.z * s, y: dir.y, z: -dir.x * s + dir.z * c });
  }
  return out;
}
