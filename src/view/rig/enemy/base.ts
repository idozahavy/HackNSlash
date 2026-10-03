import { Color3, Color4, TransformNode, Vector3, type Mesh, type Quaternion, type StandardMaterial } from "@babylonjs/core";
import { ENEMY_ATTACKS, activeEnd, dangerFrame } from "../../../combat/moves/enemies";
import type { EnemyKind, EnemyView, HitReaction, MoveDef, Vec3 } from "../../../combat/types";
import { angleDiff } from "../../../combat/vec";
import { STEP } from "../../../core/loop";
import type { Target } from "../../../sim/actors";
import type { Vfx } from "../../fx/vfx";
import type { Look } from "../../looks";
import { makeBlob, placeBlob } from "../../fx/blobShadow";
import { hex, type Stage } from "../../stage";
import type { TargetRig } from "../dummyRig";
import { HitReact } from "../hitReact";
import { approach, beginRig, movePhase, sharedSkin, type RigSkin } from "./kit";

/** What enemy rigs may do to the world around them: effects and camera shake only. */
export interface RigEnv {
  vfx: Vfx;
  shake(amount: number): void;
}

/** One frame of acting, from the sim's EnemyView or a view-only preview. */
export interface Act {
  view: EnemyView;
  /** Fractional frames into `view.move` (render-interpolated). */
  f: number;
  /** Move phase 0..3 (windup / active / recover), -1 when not attacking. */
  p: number;
  /** 0..1 telegraph progress (0 = just started, 1 = strike now), -1 = no telegraph. */
  tell: number;
  /** Ground speed (m/s) for walk cycles. */
  speed: number;
  /**
   * Turning on its feet (rad/s, + = yaw growing; smoothed from the sim's yaw): free on the ground only (idle,
   * guard, move), 0 otherwise. Rigs with legs step round with it, so a pivot on the spot reads as a turn.
   */
  turn: number;
  /** Seconds since death (-1 alive). */
  dead: number;
}

const DISSOLVE_AT = 0.45; // s after death the body starts to come apart
/**
 * A sim step that changes the yaw faster than this (rad/s; the fastest turner, the imp, turns at 14) is a jump, not a
 * turn (a yaw set outright, e.g. by a debug tool): that step reads as no turning, so it never drives steps.
 */
const TURN_CAP = 16;
/** Blob shadow radius on the floor per kind (m). */
const BLOB: Record<EnemyKind, number> = { imp: 0.5, wisp: 0.55, brute: 1.1, gunner: 0.5 };
const DISSOLVE_FOR = 0.75;

/**
 * Base for the primitive enemy rigs. Node layout: root (feet, interpolated sim position) -> tilt
 * (hit reactions) -> squash -> facing (yaw, spawn-in and dissolve scale) -> the kind's body parts.
 * Subclasses build parts and implement `pose` from `Act`. Pure presentation: reads the Target and
 * its EnemyView, never writes them.
 */
export abstract class EnemyRig implements TargetRig {
  readonly root: TransformNode;
  protected readonly tilt: TransformNode;
  protected readonly squash: TransformNode;
  protected readonly facing: TransformNode;
  /** The kind's shared lit vertex-colour material (parts built with it are instances; see kit.part). */
  protected readonly skin: StandardMaterial;
  /** This rig's skin parts (thin instances, kit.ts): the hit flash and tint are written into them every frame. */
  private readonly skinParts: RigSkin;
  /** Emissive eyes / glow parts; telegraphs brighten it. */
  protected readonly glow: StandardMaterial;
  protected readonly react: HitReact;
  protected readonly look: Look;
  private readonly glowBase: Color3;
  target: Target | null = null;
  stamp = 0;
  /** View-only preview: act out this move at this frame instead of the sim state. */
  preview: { move: MoveDef; frame: number; anchor: number } | null = null;
  /** Next update shows its pose at once (debug previews render once with no elapsed time). */
  snapNext = false;
  private snapping = false;
  protected readonly act: Act;
  private readonly pvView: EnemyView;
  private deadT = -1;
  private spawnT = 1;
  private readonly lastPos = new Vector3();
  private walkSpeed = 0;
  private lastYaw = 0;
  /** Sim frame `lastYaw` was read on (-1 = none yet): the turn is measured per sim step, not per drawn frame. */
  private yawFrame = -1;
  /** The sim's yaw rate over its last step(s) (rad/s of game time), and its smoothed value. */
  private turnWant = 0;
  private turnRate = 0;
  private tellKick = 0;
  /** Seconds left of flying as a thrown missile (gauntlets throw): spin and a mote trail. */
  private missileT = 0;
  private missileAcc = 0;
  protected readonly tmp = new Vector3();
  protected readonly tmpC = new Color4();
  private readonly missileColor: Color4;
  private readonly frost = new Color4(0.75, 0.95, 1, 1);
  /** Well hold (caught()): strength for the next frame and the spell's colour. */
  private caughtK = 0;
  private readonly caughtC = new Color3();
  /** Altitude cue: a soft dark disc on the floor under the body. */
  private readonly blob: Mesh;
  private frostAcc = 0;

  constructor(protected readonly stage: Stage, protected readonly env: RigEnv, readonly kind: EnemyKind, center: number, lieLift: number) {
    const scene = stage.scene;
    this.look = stage.look;
    this.root = new TransformNode(kind, scene);
    this.root.parent = stage.root;
    this.tilt = new TransformNode(kind + "Tilt", scene);
    this.tilt.parent = this.root;
    this.squash = new TransformNode(kind + "Squash", scene);
    this.squash.parent = this.tilt;
    this.facing = new TransformNode(kind + "Facing", scene);
    this.facing.parent = this.squash;
    // Twilight rim light on the silhouette: dark ink bodies must still read against the dusk floor
    const rim = hex(this.look.rim.color).scale(this.look.character.rim);
    this.skin = sharedSkin(stage, kind, rim);
    this.skinParts = beginRig(stage, kind, this.skin, this.root);
    this.glowBase = hex(this.look.enemy.eye).scale(this.look.enemy.eyeGlow);
    this.glow = stage.emissive(kind + "Glow", this.look.enemy.eye, this.look.enemy.eyeGlow);
    // flash / tint go per instance (setFlash below), not into the shared material
    this.react = new HitReact(this.tilt, this.squash, center, lieLift, [], rim);
    this.pvView = { kind, state: "idle", move: null, frame: 0, tell: 0, guarding: false, aim: { x: 0, y: 0, z: 1 } };
    this.missileColor = Color4.FromColor3(hex(this.look.slash[1]), 1);
    this.act = { view: this.pvView, f: 0, p: -1, tell: -1, speed: 0, turn: 0, dead: -1 };
    this.blob = makeBlob(stage, kind + "Blob");
    this.blob.setEnabled(false);
  }

  bind(target: Target): void {
    this.target = target;
    this.preview = null;
    this.react.reset(target.hurt.lastHitFrame);
    this.deadT = target.alive ? -1 : 0.2;
    this.spawnT = 0;
    this.walkSpeed = 0;
    this.lastYaw = target.yaw;
    this.yawFrame = -1;
    this.turnWant = this.turnRate = 0;
    this.tellKick = 0;
    this.missileT = 0;
    this.lastPos.copyFrom(target.pos);
    this.root.position.copyFrom(target.pos);
    this.root.setEnabled(true);
    this.reset();
  }

  unbind(): void {
    this.preview = null;
    this.blob.setEnabled(false);
    this.reset();
  }

  kick(dir: Vec3, reaction: HitReaction, heavy: boolean): void {
    this.react.kick(dir, reaction, heavy);
  }

  press(): void {
    this.react.press();
  }

  /** Round 9 grapple: the held body is turned toward world rotation `q` by `k` (after update). */
  holdPose(q: Quaternion, k: number): void {
    this.react.holdPose(q, k);
  }

  center(out: Vector3): Vector3 {
    const t = this.target;
    return t ? out.set(this.root.position.x, this.root.position.y + t.height * 0.55, this.root.position.z) : out.copyFrom(this.root.position);
  }

  /** The telegraph just started (enemyTell): a glint at the eyes; kinds add their own warning. */
  onTell(_move: MoveDef): void {
    this.tellKick = 1;
    this.eyes(this.tmp);
    this.env.vfx.flare(this.tmp, this.tmpC.set(1, 1, 1, 1), 0.7, 0.12);
    this.env.vfx.flare(this.tmp, Color4.FromColor3(this.glowBase, 1), 1.3, 0.16);
  }

  /** Thrown by the hero: it cartwheels through the air trailing motes until it lands. */
  throwAsMissile(): void {
    this.missileT = 0.9;
    this.react.spin(14);
  }

  /** A hit bounced off this enemy's guard (brute shield). */
  onBlocked(_at: Vec3, _broken: boolean): void {}

  /**
   * Held in a Gravity / Magnet well (round 9, called each frame after update): the next frame tints
   * the body in the spell's colour and keeps it tumbling, so every victim in the clump reads as its
   * own helpless body instead of melting into one dark mass.
   */
  caught(k: number, color: Color3): void {
    this.caughtK = k;
    this.caughtC.copyFrom(color);
  }

  update(dt: number, t: number, alpha: number): void {
    const tg = this.target;
    if (!tg) return;
    const ev = tg.enemy;
    if (!ev) return;
    Vector3.LerpToRef(tg.prevPos, tg.pos, alpha, this.root.position);
    this.facing.rotation.y = tg.yaw;
    // walk speed from the rendered motion (smoothed), so cycles match what the sim did
    if (dt > 0) {
      const v = Math.hypot(this.root.position.x - this.lastPos.x, this.root.position.z - this.lastPos.z) / dt;
      this.walkSpeed += (Math.min(v, 12) - this.walkSpeed) * (1 - Math.exp(-10 * dt));
    }
    this.lastPos.copyFrom(this.root.position);
    // and the yaw rate: a pivot on the spot has no ground speed, but its legs must still step round. The yaw is not
    // interpolated (it changes once per sim step; the frames drawn between two steps see the same value), so it is
    // measured over sim time, not per drawn frame: the same reading at 60, 144 or 240 Hz
    const frame = this.stampFrame;
    if (frame !== this.yawFrame) {
      if (this.yawFrame >= 0 && frame > this.yawFrame) {
        const w = angleDiff(this.lastYaw, tg.yaw) / ((frame - this.yawFrame) * STEP);
        this.turnWant = Math.abs(w) > TURN_CAP ? 0 : w;
      }
      this.lastYaw = tg.yaw;
      this.yawFrame = frame;
    }
    if (dt > 0) this.turnRate += (this.turnWant - this.turnRate) * (1 - Math.exp(-12 * dt));

    const a = this.act;
    a.view = ev;
    const pv = this.preview;
    if (pv) {
      this.previewView(pv.move, pv.frame + Math.max(0, (this.stampFrame - pv.anchor)));
      a.view = this.pvView;
    }
    const v = a.view;
    const m = v.move;
    a.f = m ? Math.max(0, v.frame - 1 + alpha) : 0;
    a.p = m && (v.state === "windup" || v.state === "attack" || v.state === "recover") ? movePhase(m, a.f) : -1;
    const maxTell = m ? (v.tellLen ?? ENEMY_ATTACKS.get(m.id)?.tell ?? 0) : 0;
    a.tell = v.tell > 0 && maxTell > 0 ? 1 - Math.max(0, v.tell - alpha) / maxTell : -1;
    a.speed = v.state === "move" ? this.walkSpeed : this.walkSpeed * 0.3;
    a.turn = (v.state === "idle" || v.state === "guard" || v.state === "move") && !tg.hurt.airborne ? this.turnRate : 0;
    if (v.state === "dead" || !tg.alive) this.deadT = this.deadT < 0 ? 0 : this.deadT + dt;
    a.dead = this.deadT;

    this.snapping = this.snapNext;
    this.snapNext = false;
    this.pose(dt, t);
    this.snapping = false;
    this.react.forceLie = a.dead >= 0 ? Math.min(1, a.dead / 0.25) * this.lieOnDeath : 0;
    this.react.update(dt, t, tg.hurt);
    if (this.missileT > 0) this.missileTrail(dt, tg.hurt.airborne);
    if (this.caughtK > 0) {
      const c = this.caughtC, k = this.caughtK * 0.45;
      this.react.tint(c.r * k, c.g * k, c.b * k);
      this.react.drift(2.2);
      this.caughtK = 0;
    }

    // Ice slow: a frosty tint on top of the hit flash and frost motes drifting off the body
    if ((a.view.slow ?? 0) > 0 && a.dead < 0) {
      this.react.tint(0.05, 0.16, 0.24);
      this.frostAcc += dt * 14;
      const n = Math.floor(this.frostAcc);
      if (n > 0) {
        this.frostAcc -= n;
        this.center(this.tmp);
        this.env.vfx.embers(this.tmp, this.frost, n, 0.35, 0.5);
      }
    }

    const re = this.react;
    this.skinParts.setFlash(re.flashK, re.tintR, re.tintG, re.tintB);

    // telegraph: the eyes flare up as the strike approaches, with a flicker in the last frames
    this.tellKick = Math.max(0, this.tellKick - dt * 4);
    let k = 1;
    if (a.tell >= 0) k = 1.6 + a.tell * 2.4 + (a.tell > 0.7 ? Math.sin(t * 60) * 0.6 : 0);
    else if (v.state === "attack") k = 1.8;
    k += this.tellKick * 1.5;
    if (a.dead >= 0) k *= Math.max(0, 1 - a.dead / 0.4);
    this.glowBase.scaleToRef(k, this.glow.emissiveColor);

    // spawn-in pop and the death dissolve share the facing scale
    this.spawnT = Math.min(1, this.spawnT + dt / 0.35);
    let s = backOut(this.spawnT);
    let fade = 1;
    if (a.dead >= DISSOLVE_AT) {
      const d = Math.min(1, (a.dead - DISSOLVE_AT) / DISSOLVE_FOR);
      s *= 1 - d * d;
      fade = 1 - d;
      if (d < 1) this.dissolveMotes(dt);
      if (d >= 1) this.root.setEnabled(false);
    }
    this.facing.scaling.setAll(Math.max(0.001, s));
    const r = this.root.position;
    placeBlob(this.blob, r.x, r.z, r.y, BLOB[this.kind], fade * Math.min(1, this.spawnT * 2));
  }

  /** Smoothed approach toward a pose value; jumps straight there on a snap frame. */
  protected ap(cur: number, want: number, rate: number, dt: number): number {
    return this.snapping ? want : approach(cur, want, rate, dt);
  }

  /** Sim frame counter for previews (set by the view each frame). */
  stampFrame = 0;

  /** How far death lays the body flat (fliers drop; the wisp overrides this). */
  protected lieOnDeath = 1;

  /** Kind-specific state reset on bind (pool reuse). */
  protected abstract reset(): void;
  /** Poses the kind's nodes for this frame from `this.act`. */
  protected abstract pose(dt: number, t: number): void;
  /** Eye point in world space (telegraph glints). */
  protected abstract eyes(out: Vector3): Vector3;

  private missileTrail(dt: number, airborne: boolean): void {
    this.missileT = airborne ? this.missileT - dt : 0;
    this.missileAcc += dt * 50;
    const n = Math.floor(this.missileAcc);
    if (n <= 0) return;
    this.missileAcc -= n;
    this.center(this.tmp);
    this.env.vfx.embers(this.tmp, this.tmpC.copyFrom(this.missileColor), n, 0.25, 0.4);
  }

  private dissolveMotes(dt: number): void {
    const vfx = this.env.vfx;
    this.center(this.tmp);
    const n = Math.max(1, Math.round(60 * dt));
    this.tmpC.copyFrom(Color4.FromColor3(hex(this.look.enemy.body).scale(1.6), 1));
    vfx.embers(this.tmp, this.tmpC, n, 0.35, 1.8);
    this.tmpC.copyFrom(Color4.FromColor3(this.glowBase, 1));
    vfx.embers(this.tmp, this.tmpC, 1, 0.3, 2.4);
  }

  /** Fills the preview EnemyView like the sim's EnemyMind would for `move` at frame `f`. */
  private previewView(move: MoveDef, f: number): void {
    const v = this.pvView;
    const frame = Math.min(Math.floor(f), move.frames - 1);
    const danger = dangerFrame(move);
    const tell = ENEMY_ATTACKS.get(move.id)?.tell ?? 0;
    v.move = move;
    v.frame = frame;
    v.state = frame < danger ? "windup" : frame < activeEnd(move) ? "attack" : "recover";
    v.tell = frame >= danger - tell && frame < danger ? danger - frame : 0;
    v.guarding = false;
    const ev = this.target?.enemy;
    if (ev) { v.aim.x = ev.aim.x; v.aim.y = ev.aim.y; v.aim.z = ev.aim.z; }
  }
}

function backOut(t: number): number {
  const c = 1.7;
  return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2);
}
