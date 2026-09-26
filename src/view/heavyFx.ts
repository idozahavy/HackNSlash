import { Color3, Color4, Quaternion, Vector3 } from "@babylonjs/core";
import type { GameEvent } from "../combat/events";
import { MELEE } from "../combat/movesets";
import { PLAYER_ID, type MoveDef } from "../combat/types";
import type { World } from "../sim/world";
import type { CameraRig } from "./cameraRig";
import type { Vfx } from "./fx/vfx";
import { Ribbon } from "./fx/ribbon";
import { Shockwaves } from "./fx/shockwave";
import { HELD_POSE } from "./rig/grappleAnims";
import type { TargetRigs } from "./rig/targetRigs";
import { hex, type Stage } from "./stage";

const UP = new Vector3(0, 1, 0);
/** Seconds for a grabbed body to swing into its grapple pose. */
const HOLD_EASE = 0.07;
/** Held-body pivot: the hero's hands, relative to his feet (m up, m forward). */
const GRIP_UP = 1.3;
const GRIP_FWD = 0.3;
/** Giant swing smear: samples along the swung body's circle (newest first) and the sim frames they span. */
const SMEAR_SAMPLES = 16;
const SMEAR_FRAMES = 7;

/**
 * Round 9 heavies + grapple feedback, view only (reads the sim, never changes it):
 * - ground shockwaves: the burst escape, every heavy 360 ender (a ring the size of its reach), each ground
 *   slam impact, the air piledriver's landing
 * - the held victim's body aimed from the carry path (swung out at arm's length, overhead, head-first under
 *   the hero) or held upright as a human shield, eased in over HOLD_EASE
 * - the giant swing's motion smear, the sky toss's up-draft, the bowled body's dust trail, the shield's catch flash
 */
export class HeavyFx {
  private readonly waves: Shockwaves;
  private readonly smear: Ribbon;
  private readonly moves = new Map<string, MoveDef>();
  private readonly slash: Color4;
  private readonly white = new Color4(1, 1, 1, 1);
  private readonly accent: Color4;
  private readonly accent3: Color3;
  private heldId = -1;
  private holdK = 0;
  /** A bowled body leaving a dust trail: its id and seconds left. */
  private bowled = -1;
  private bowlT = 0;
  private dustAcc = 0;
  private readonly q = new Quaternion();
  private readonly v = new Vector3();
  private readonly v2 = new Vector3();
  private readonly hero = new Vector3();

  constructor(stage: Stage, private readonly world: World, private readonly vfx: Vfx, private readonly camera: CameraRig, private readonly rigs: TargetRigs) {
    const look = stage.look;
    this.waves = new Shockwaves(stage, Color3.White(), hex(look.slash[1]));
    this.smear = new Ribbon(stage, "swingSmear", SMEAR_SAMPLES, Color3.White(), hex(look.slash[1]), 2.4);
    this.slash = Color4.FromColor3(hex(look.slash[1]), 1);
    this.accent3 = hex(look.accent);
    this.accent = Color4.FromColor3(this.accent3, 1);
    for (const set of MELEE) for (const m of set.moves.values()) this.moves.set(m.id, m);
  }

  /** This render's events, then the per-frame work. Call after the target rigs updated (it overrides held poses). */
  frame(events: readonly GameEvent[], dt: number, alpha: number): void {
    const p = this.world.player;
    Vector3.LerpToRef(p.prevPos, p.pos, alpha, this.hero);
    for (const e of events) this.onEvent(e);
    this.heldPose(dt, alpha);
    this.swingSmear(dt);
    this.bowlTrail(dt);
    this.waves.update(dt);
  }

  private onEvent(e: GameEvent): void {
    const vfx = this.vfx;
    switch (e.type) {
      case "burst": {
        // the escape: a tall wall of light racing out to the shockwave's 5 m reach, dust thrown off the floor
        this.v.set(e.pos.x, e.pos.y, e.pos.z);
        this.waves.start(this.v, { radius: 5.3, life: 0.42, height: 1.5, gain: 2.8 });
        vfx.dustBurst(e.pos, 26, 1.4, 8);
        this.v.y += 1.0;
        vfx.radial(this.v, 36, 17, this.slash, 10);
        break;
      }
      case "swing": {
        if (e.actor !== PLAYER_ID || !e.heavy) break;
        const m = this.moves.get(e.move);
        const r = m ? fullCircle(m) : 0;
        if (r > 0) {
          // a heavy 360: a floor ring the size of the sweep, so the spin reads even between frames
          this.v.set(this.hero.x, this.hero.y, this.hero.z);
          this.waves.start(this.v, { radius: r + 0.3, life: 0.3, height: 0.55, gain: 2.2 });
          vfx.dustBurst(this.hero, 12, r * 0.45, 5);
        }
        break;
      }
      case "hit": {
        if (e.attacker !== PLAYER_ID) break;
        // the ground slam's blows on its victim (the three held slams and the last one that lets go)
        const onVictim = e.target === this.heldId || e.target === this.world.held?.id;
        if (e.move === "gauntlets.groundSlam" && e.reaction === "slam" && onVictim) {
          // on the floor under the slammed body (the field's slope / a ruin top), not world y = 0
          this.v.set(e.pos.x, this.vfx.floorY(e.pos.x, e.pos.z, e.pos.y), e.pos.z);
          this.waves.start(this.v, { radius: 2.4, life: 0.3, height: 0.8, gain: 2.4 });
          vfx.dustBurst(this.v, 16, 0.7, 5);
          this.camera.addTrauma(0.3);
        } else if (e.move === "gauntlets.piledriver" && e.reaction === "slam") {
          this.v.set(e.pos.x, this.vfx.floorY(e.pos.x, e.pos.z, e.pos.y), e.pos.z);
          this.waves.start(this.v, { radius: 4.1, life: 0.45, height: 1.3, gain: 2.8 });
          vfx.dustBurst(this.v, 30, 1.2, 7);
          this.v.y += 0.6;
          vfx.radial(this.v, 24, 12, this.slash, 6);
          this.camera.addTrauma(0.55);
          this.camera.punch(0.5);
        } else if (e.move === "gauntlets.shield") {
          // the shield caught it: a flat flash of the accent colour on the held body
          this.v.set(e.pos.x, e.pos.y, e.pos.z);
          vfx.flare(this.v, this.accent, 1.1, 0.12);
          vfx.ring(this.v, { size: 0.8, life: 0.16, gain: 1.8, edge: this.accent3 });
        }
        break;
      }
      case "throw": {
        if (e.actor !== PLAYER_ID) break;
        const mv = e.move ?? this.world.player.combat.move?.id;
        this.v.set(e.pos.x, e.pos.y + 0.6, e.pos.z);
        if (mv === "gauntlets.skyToss") {
          // an up-draft: streaks shooting straight up past the body, dust kicked off the hero's feet
          for (let i = 0; i < 14; i++) {
            this.v2.set(vfx.rand(-1.2, 1.2), vfx.rand(12, 20), vfx.rand(-1.2, 1.2));
            this.v.set(e.pos.x + vfx.rand(-0.4, 0.4), e.pos.y + vfx.rand(0, 1.2), e.pos.z + vfx.rand(-0.4, 0.4));
            vfx.streak(this.v, this.v2, 0.3, 0.1, 0.05, this.white);
          }
          vfx.dustBurst(this.hero, 14, 0.6, 4);
          this.camera.addTrauma(0.25);
        } else if (mv === "gauntlets.giantSwing") {
          vfx.radial(this.v, 20, 12, this.slash, 4);
          this.camera.addTrauma(0.3);
        } else if (mv === "gauntlets.bowling") {
          this.bowled = e.target;
          this.bowlT = 1.2;
          vfx.dustBurst(e.pos, 12, 0.5, 4);
        }
        break;
      }
      case "moveStart":
        if (e.actor === PLAYER_ID && e.move === "gauntlets.giantSwing") vfx.dustBurst(this.hero, 16, 0.8, 4);
        break;
    }
  }

  /** The held victim's body: aimed away from the hands along the carry path, or upright facing out (shield). */
  private heldPose(dt: number, alpha: number): void {
    const w = this.world;
    const id = w.held?.id ?? -1;
    const mode = id >= 0 ? HELD_POSE[w.player.combat.move?.id ?? ""] : undefined;
    if (id !== this.heldId) {
      this.heldId = id;
      this.holdK = 0;
    }
    if (!mode) {
      this.holdK = 0;
      return;
    }
    const t = w.targetById(id);
    const rig = t ? this.rigs.get(id) : undefined;
    if (!t || !rig?.holdPose) return;
    this.holdK = Math.min(1, this.holdK + dt / HOLD_EASE);
    const yaw = w.player.yaw;
    if (mode === "upright") {
      // held up in front facing the same way as the hero (its own facing turns inside the tilt)
      Quaternion.RotationYawPitchRollToRef(yaw - t.yaw, 0, 0, this.q);
    } else {
      Vector3.LerpToRef(t.prevPos, t.pos, alpha, this.v);
      this.v.y += t.height * 0.5;
      this.v2.set(this.hero.x + Math.sin(yaw) * GRIP_FWD, this.hero.y + GRIP_UP, this.hero.z + Math.cos(yaw) * GRIP_FWD);
      this.v.subtractInPlace(this.v2);
      if (this.v.lengthSquared() < 1e-4) return;
      this.v.normalize();
      Quaternion.FromUnitVectorsToRef(UP, this.v, this.q);
    }
    rig.holdPose(this.q, easeOut(this.holdK));
  }

  /**
   * Giant swing: a smear band along the swung body's circle (like the blade trail, re-sampled from the move's
   * turn rate at earlier frames, so it is the same whatever the frame rate), motes flying off it, dust off the
   * pivoting feet.
   */
  private swingSmear(dt: number): void {
    const p = this.world.player;
    const c = p.combat;
    const m = c.move;
    const h = this.world.held;
    const t = h ? this.world.targetById(h.id) : null;
    if (m?.id !== "gauntlets.giantSwing" || c.frame < 12 || c.frame > 66 || !t) {
      this.smear.end(0);
      return;
    }
    const yaw = p.yaw;
    let rate = 0;
    for (const seg of m.motion ?? []) if (seg.turn && c.frame >= seg.from && c.frame < seg.to) rate = (seg.turn * Math.PI) / 180 / 60;
    const r = Math.hypot(t.pos.x - p.pos.x, t.pos.z - p.pos.z);
    const y = t.pos.y + t.height * 0.5;
    this.smear.begin();
    for (let i = 0; i < SMEAR_SAMPLES; i++) {
      const a = yaw - rate * (i * SMEAR_FRAMES) / (SMEAR_SAMPLES - 1);
      const sx = Math.sin(a), sz = Math.cos(a);
      this.v.set(this.hero.x + sx * (r - 0.55), y - 0.1, this.hero.z + sz * (r - 0.55));
      this.v2.set(this.hero.x + sx * (r + 0.7), y + 0.1, this.hero.z + sz * (r + 0.7));
      this.smear.push(this.v, this.v2);
    }
    this.smear.end(1);
    // tangent of a right turn at the body: (cos yaw, 0, -sin yaw) x the turn speed at 2 m
    const s = 2.0 * (1250 * Math.PI) / 180;
    this.v2.set(Math.cos(yaw) * s * 0.4, 0.3, -Math.sin(yaw) * s * 0.4);
    for (let i = 0; i < 2; i++) {
      this.v.set(t.pos.x + this.vfx.rand(-0.3, 0.3), t.pos.y + t.height * this.vfx.rand(0.2, 0.9), t.pos.z + this.vfx.rand(-0.3, 0.3));
      this.vfx.streak(this.v, this.v2, 0.22, 0.11, 0.05, this.slash);
    }
    this.dustAcc += dt * 10;
    if (this.dustAcc >= 1) {
      this.dustAcc -= 1;
      this.vfx.dustBurst(this.hero, 3, 0.5, 2.5);
    }
  }

  /** A bowled body skids along the floor throwing dust behind it. */
  private bowlTrail(dt: number): void {
    if (this.bowled < 0) return;
    this.bowlT -= dt;
    const t = this.world.targetById(this.bowled);
    if (!t || !t.alive || this.bowlT <= 0) {
      this.bowled = -1;
      return;
    }
    if (Math.hypot(t.body.vel.x, t.body.vel.z) < 3) return;
    this.dustAcc += dt * 30;
    const n = Math.floor(this.dustAcc);
    if (n > 0) {
      this.dustAcc -= n;
      this.vfx.dustBurst(t.pos, n, 0.3, 1.5);
    }
  }
}

/** Radius of the move's heavy full-circle hit (a 360 ender), 0 if it has none. */
function fullCircle(m: MoveDef): number {
  let r = 0;
  for (const h of m.hits) if (h.heavy && h.shape.kind === "arc" && h.shape.a0 <= -179 && h.shape.a1 >= 179) r = Math.max(r, h.shape.rMax);
  return r;
}

const easeOut = (k: number) => 1 - (1 - k) * (1 - k);
