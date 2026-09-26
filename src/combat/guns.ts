import type { GunView, HitDef, MoveDef, ProjectileDef } from "./types";

/**
 * Guns on Shoot (decision 5b, round 9): they sit beside the melee weapon: they fire in neutral, in the air,
 * or once the current move is past its cancel frame, and never cancel the move. Each gun has a trigger:
 * "auto" fires every `interval` frames while Shoot is held (twin pistols: low-damage shots whose air hits
 * keep an airborne enemy hanging); "charge" fires on the press and charges while held, and a release at
 * full charge fires the charged shot.
 */
export const GUNS = {
  /** Minimum frames between two shots (mash for rapid fire). */
  interval: 7,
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

export const GUN_PROJECTILES: readonly ProjectileDef[] = [
  /** Juggle on an airborne victim (small lift + air hang), a flinch on a standing one. */
  { kind: "bullet", speed: 40, life: 30, radius: 0.3, hit: hit(3, {}) },
  { kind: "bulletCharged", speed: 55, life: 30, radius: 0.45, pierce: true, hit: hit(18, { shape: shape(0.45), reaction: "knockback", push: { back: 6, up: 2 }, stun: 26, heavy: true, style: 12 }) },
];

const gunMove = (id: string, name: string): MoveDef => ({ id, name, weapon: "guns", anim: id, air: false, frames: 1, cancelFrom: 0, hits: [] });

/** Readout / style names for pistol hits (shots are not moves of the fighter). */
export const GUN_MOVES = {
  shot: gunMove("guns.shot", "Twin Pistols"),
  charged: gunMove("guns.charged", "Charge Shot"),
} as const;

export type GunTrigger = "auto" | "charge";

/** Guns on R (round 9). Pistols ship first; shotgun, rocket launcher and spread burst join GUN_ORDER when built. */
export type GunId = "pistols" | "shotgun" | "rocket" | "spread";

export interface GunDef {
  id: GunId;
  name: string;
  trigger: GunTrigger;
}

export const GUN_DEFS: Readonly<Record<GunId, GunDef>> = {
  pistols: { id: "pistols", name: "Twin Pistols", trigger: "auto" },
  shotgun: { id: "shotgun", name: "Shotgun", trigger: "auto" },
  rocket: { id: "rocket", name: "Rocket Launcher", trigger: "charge" },
  spread: { id: "spread", name: "Spread Burst", trigger: "auto" },
};

/** Gun cycle order (R). Only guns that are built are listed. */
export const GUN_ORDER: readonly GunId[] = ["pistols"];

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
  step(pressed: boolean, down: boolean, canFire: boolean, frame: number, trigger: GunTrigger = "auto"): void {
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
    if (trigger === "auto") {
      // hold = a steady stream; a quick tap still fires once (press buffer)
      if (!down) this.held = -1;
      else this.pressLeft = Math.max(this.pressLeft, 1);
      v.charge = 0;
      v.level = 0;
      if (canFire && this.pressLeft > 0 && this.cooldown === 0) {
        this.pressLeft = 0;
        this.fire(false, frame);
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
      this.fire(true, frame);
    } else if (this.pressLeft > 0 && this.cooldown === 0) {
      this.pressLeft = 0;
      this.fire(false, frame);
    }
  }

  reset(): void {
    this.cooldown = this.pressLeft = this.chargedLeft = 0;
    this.held = -1;
    this.view.charge = 0;
    this.view.level = 0;
  }

  private fire(charged: boolean, frame: number): void {
    this.cooldown = GUNS.interval;
    this.view.lastShot = frame;
    this.events.push({ type: "fire", charged });
  }
}
