import { Color3, Color4, ColorCurves, MeshBuilder, Vector3, type Mesh, type StandardMaterial } from "@babylonjs/core";
import { Beam } from "./fx/beam";
import type { GameEvent } from "../combat/events";
import { ENEMY_ATTACKS } from "../combat/moves/enemies";
import { SHOTGUN, SPREAD, type GunHand, type GunId } from "../combat/guns";
import { PLAYER_ID, type Vec3 } from "../combat/types";
import type { Settings } from "../core/settings";
import type { World } from "../sim/world";
import type { CameraRig } from "./cameraRig";
import type { Vfx } from "./fx/vfx";
import type { Look } from "./looks";
import { EnemyRig } from "./rig/enemy/base";
import { GunnerRig } from "./rig/enemy/gunner";
import type { HeroRig } from "./rig/heroRig";
import type { TargetRigs } from "./rig/targetRigs";
import { castColor, gunColor } from "./rig/heroGear";
import { hex, type Stage } from "./stage";

/** Projectile parry (round 8). */
type ReflectEvent = Extract<GameEvent, { type: "reflect" }>;

/** Frames (of game time) a hero muzzle flash lasts, redrawn on the live muzzle each frame (Feedback.heroShots). */
export const HERO_FLASH_FRAMES = 4;

/** Trauma added per feedback event (squared and scaled by settings.shake in the camera). */
export const SHAKE = {
  light: 0.16, heavy: 0.5, launch: 0.22, slam: 0.32, kill: 0.3, land: 0.14, plunge: 0.5, charge1: 0.06, charge2: 0.16,
  hurt: 0.3, block: 0.12, perfect: 0.22, guardBreak: 0.45, shieldBlock: 0.08, shieldBreak: 0.4, shot: 0.05, surge: 0.5,
  /** Round 9 guns. */
  shotgun: 0.24, spread: 0.1, rocket: 0.14, rocketCharged: 0.26, rocketBlast: 0.42, rocketBlastCharged: 0.62,
  /** Round 9 scythe: per hooked victim (a group of five adds up to a solid jolt). */
  hook: 0.06,
};

/**
 * Turns the sim's events into view feedback: sparks, rings, dust, shake, hero flashes, enemy rig
 * reactions (telegraph glints, shield sparks) and the perfect-guard "pop" (a short exposure flash,
 * FOV punch and slowed effects: visual only, the sim never slows). Rebuilt with the view's look.
 */
export class Feedback {
  /** Chromatic aberration kick (heavy impacts), decays in the view. */
  chroma = 0;
  /** Perfect-guard pop 0..1 (exposure flash, FOV punch, effect slow-down). */
  pop = 0;
  /** Perfect-dodge pulse 0..1 (desaturated, cool tint). */
  dodgePop = 0;
  private curves: ColorCurves | null = null;
  private readonly look: Look;
  private readonly v = new Vector3();
  private readonly v2 = new Vector3();
  /**
   * The hero's shots this render (playtest 2 #14): their flashes wait for the rig's pose (heroShots, after HeroRig.update),
   * so they sit on the muzzle of the hand that fired as it is drawn on the shot's frame, not on last frame's lowered hand.
   */
  private readonly heroShotQ: { gun: GunId; hand: GunHand; dir: Vec3; charged: boolean; age: number; drawn: boolean }[] = [];
  /** Each gun's accent (round 9, heroGear.gunColor). */
  private readonly gunTint: Record<GunId, Color3>;
  private readonly smokeV = new Vector3();
  private readonly v3 = new Vector3();
  private readonly smoke0 = new Color4(0.22, 0.2, 0.21, 0.72);
  private readonly smoke1 = new Color4(0.4, 0.37, 0.38, 0);
  /** Hits of one move within this render's events (reset in update): the first is full, the rest lighter. */
  private batchMove = "";
  private batchN = 0;
  private readonly c = new Color4();
  private readonly white = new Color4(1, 1, 1, 1);
  private readonly slash: Color4;
  private readonly steel = new Color4(0.85, 0.9, 1, 1);
  private readonly frost = new Color4(0.75, 0.95, 1, 1);
  private readonly ink: Color4;
  private readonly inkGlow: Color4;
  private readonly straw = new Color4(0.8, 0.66, 0.42, 1);
  private readonly accent: Color3;
  private readonly shield: Mesh;
  private readonly shieldMat: StandardMaterial;
  private shieldT = -1;
  private readonly slashLine: Beam;
  private readonly lineA = new Vector3();
  private readonly lineB = new Vector3();
  /** Scythe reap ring colour (built on first use). */
  private reapEdge: Color3 | null = null;
  private lineT = -1;

  constructor(private readonly stage: Stage, private readonly world: World, private readonly vfx: Vfx, private readonly camera: CameraRig, private readonly hero: HeroRig, private readonly rigs: TargetRigs, private readonly settings: Settings) {
    const look = (this.look = stage.look);
    this.gunTint = { pistols: hex(gunColor(look, "pistols")), shotgun: hex(gunColor(look, "shotgun")), rocket: hex(gunColor(look, "rocket")), spread: hex(gunColor(look, "spread")) };
    this.slash = c4(look.slash[1]);
    this.ink = Color4.FromColor3(hex(look.enemy.body).scale(1.8), 1);
    this.inkGlow = c4(look.enemy.eye);
    this.accent = hex(look.accent);
    // guard parry: a hexagonal shield of light (the accent colour) facing the shot
    this.shield = MeshBuilder.CreateDisc("parryShield", { radius: 0.8, tessellation: 6 }, stage.scene);
    this.shield.parent = stage.root;
    this.shield.isPickable = false;
    this.shieldMat = stage.emissive("parryShieldM", look.accent, 1.1);
    this.shieldMat.backFaceCulling = false;
    this.shieldMat.alpha = 0.8;
    this.shield.material = this.shieldMat;
    stage.noGlow(this.shield);
    this.shield.setEnabled(false);
    this.slashLine = new Beam(stage, "parryLine", Color3.White(), Color3.White());
    this.slashLine.mat.setFloat("falloff", 0.05);
    this.slashLine.mat.setFloat("gain", 3);
  }

  onEvent(e: GameEvent): void {
    const vfx = this.vfx;
    switch (e.type) {
      case "hit": {
        if (e.target === PLAYER_ID) {
          // the hero was struck: fewer sparks (the red rim and the shake from playerHurt carry it)
          vfx.hit(e.pos, e.dir, false, false);
          break;
        }
        const react = e.move.startsWith("react.");
        // Several hits of one move in the same frame (shotgun pellets, a spread fan, a Magnet tick or
        // Gravity's crush over a whole clump): each after the first throws fewer sparks and adds little
        // shake, so the burst reads as many impacts, not one white blob and a camera seizure
        if (e.move === this.batchMove) this.batchN++;
        else { this.batchMove = e.move; this.batchN = 0; }
        const extra = this.batchN > 0;
        const amount = extra ? 0.35 : 1;
        // Blizzard shards pierce and land several hits at once: frost puffs instead of a ring each
        // (stacked rings read as a bubble over the victim)
        // spells land in their own colour, without the generic impact rings: frost puffs (ice),
        // flame (fire), crackling motes (thunder)
        const ice = e.move === "magic.ice", spell = e.move.startsWith("magic.");
        vfx.hit(e.pos, e.dir, e.heavy && !spell, !react && !spell && !extra, amount);
        if (react) this.reactionStrikeFx(e.pos);
        // Gravity presses its victims flat for a moment
        if (e.move === "magic.gravity") this.rigs.get(e.target)?.press();
        if (spell) {
          this.pos(e.pos);
          if (ice) vfx.embers(this.v, this.frost, 8, 0.3, 1.2);
          else {
            const col = hex(castColor(this.look, e.move.slice(6)));
            vfx.embers(this.v, this.c.set(col.r, col.g, col.b, 1), extra ? 6 : 18, 0.35, 2.5, 1.6);
          }
        }
        if (e.weapon === "scythe" && !spell && !react) this.reapFx(e);
        // Gravity's crush and Magnet's ticks shake once from their own effect (spellFx), not per victim
        if (e.move === "magic.gravity" || e.move === "magic.magnet") {
          if (e.killed) this.camera.addTrauma(SHAKE.kill * 0.5);
          if (e.move === "magic.gravity" && !extra) this.chroma = 1;
          break;
        }
        let tr = e.heavy ? SHAKE.heavy : SHAKE.light;
        if (e.reaction === "launch") tr += SHAKE.launch;
        if (e.reaction === "slam") tr += SHAKE.slam;
        if (e.killed) tr += SHAKE.kill;
        this.camera.addTrauma(extra ? tr * 0.2 : tr);
        if (e.heavy) this.chroma = 1;
        break;
      }
      case "playerHurt":
        this.hero.hurtFlash(0.55 + e.damage / 20);
        this.camera.addTrauma(Math.min(0.5, SHAKE.hurt * (0.5 + e.damage / 16)));
        this.chroma = Math.max(this.chroma, 0.4);
        break;
      case "guard":
        if (e.defender === PLAYER_ID) {
          if (e.perfect) this.perfectFx(e.pos, e.attacker);
          else this.blockFx(e.pos, e.attacker);
        } else {
          // a hit bounced off an enemy's guard (brute shield): steel sparks back at the hero
          this.dirFrom(e.pos, this.world.player.pos);
          vfx.hit(e.pos, this.v.negateInPlace(), false, false);
          this.v.set(e.pos.x, e.pos.y, e.pos.z);
          vfx.ring(this.v, { size: 0.9, life: 0.16, gain: 1.8, core: Color3.White(), edge: hex(this.look.enemy.horn) });
          this.enemy(e.defender)?.onBlocked(e.pos, false);
          this.camera.addTrauma(SHAKE.shieldBlock);
        }
        break;
      case "guardBreak":
        if (e.defender === PLAYER_ID) this.guardBreakFx(e.pos);
        else {
          this.enemy(e.defender)?.onBlocked(e.pos, true);
          vfx.hit(e.pos, { x: 0, y: 1, z: 0 }, true);
          this.camera.addTrauma(SHAKE.shieldBreak);
          this.chroma = 1;
        }
        break;
      case "enemyTell": {
        const att = e.move ? ENEMY_ATTACKS.get(e.move) : undefined;
        if (att) this.enemy(e.actor)?.onTell(att.move);
        break;
      }
      case "shot": {
        if (e.actor === PLAYER_ID) {
          // the sim's hand fired: that gun kicks (from the next frame: the shot's frame shows it on the aim line, where
          // the shot left) and the rig raises the guns at once; the flash follows the pose (heroShots)
          const gun = e.gun ?? "pistols", hand = e.hand ?? "R";
          this.hero.recoil(gun, hand);
          this.heroShotQ.push({ gun, hand, dir: e.dir, charged: e.charged, age: 0, drawn: false });
          break;
        }
        // enemy shot: the flash sits on the drawn gun's muzzle (the sim's shot origin is mid-arm)
        const r = this.enemy(e.actor);
        if (r instanceof GunnerRig) {
          r.fired();
          r.muzzle(this.v2);
          this.muzzleFlash(this.v2, e.dir, false, hex(this.look.enemy.eye));
        } else this.muzzleFlash(e.pos, e.dir, false);
        break;
      }
      case "weaponSwap": {
        // the new weapon arrives in a flash at the hands; mid-swing it is only a quick glint (the swing
        // finishes with the old weapon, the next attack draws the new one)
        const col = e.weapon === "gauntlets" ? hex(this.look.hero.trim) : hex(this.look.slash[1]);
        const mid = this.world.player.combat.move !== null;
        for (const side of ["R", "L"] as const) {
          this.hero.muzzle("pistols", side, this.v);
          this.vfx.flare(this.v, this.c.set(col.r, col.g, col.b, 1), mid ? 0.6 : 0.9, mid ? 0.1 : 0.14);
        }
        if (mid) break;
        this.v.set(this.world.player.pos.x, this.world.player.pos.y + 1.1, this.world.player.pos.z);
        this.vfx.embers(this.v, this.c.set(col.r, col.g, col.b, 1), 10, 0.3, 2);
        // flat at the feet: a camera-facing ring this size wrapped the hero in a bubble
        this.v.y = this.world.player.pos.y + 0.05;
        this.vfx.ring(this.v, { size: 1.2, life: 0.25, ground: true, gain: 1.8, core: Color3.White(), edge: col });
        // the scythe arrives wide: a second, larger ring (the reach the hero now has)
        if (e.weapon === "scythe") this.vfx.ring(this.v, { size: 3, life: 0.4, ground: true, gain: 1.2, edge: col });
        break;
      }
      case "spell": {
        // a circle under the caster in the spell's colour
        const col = hex(castColor(this.look, e.spell));
        this.v.set(e.pos.x, e.pos.y + 0.05, e.pos.z);
        this.vfx.ring(this.v, { size: 1.8, life: 0.45, ground: true, gain: 1.6, core: Color3.White(), edge: col });
        break;
      }
      case "surge": {
        const col = hex(this.look.magic.surge);
        const p = this.world.player.pos;
        this.v.set(p.x, p.y + 1.1, p.z);
        if (e.on) {
          // Trigger Surge: an eruption of the surge colour, a wide ground ring, a hard pop
          this.vfx.flare(this.v, this.c.set(col.r, col.g, col.b, 1), 3.4, 0.3);
          this.vfx.flare(this.v, this.white, 1.6, 0.2);
          this.vfx.embers(this.v, this.c, 40, 0.6, 5);
          this.v.y = p.y + 0.05;
          this.vfx.ring(this.v, { size: 5, life: 0.55, ground: true, gain: 2.6, core: Color3.White(), edge: col });
          this.vfx.ring(this.v, { size: 2.6, life: 0.35, ground: true, gain: 2, core: Color3.White(), edge: col });
          this.camera.addTrauma(SHAKE.surge);
          this.camera.punch(0.6);
          this.chroma = 1;
        } else {
          this.vfx.embers(this.v, this.c.set(col.r, col.g, col.b, 1), 16, 0.5, 2);
          this.v.y = p.y + 0.05;
          this.vfx.ring(this.v, { size: 2, life: 0.35, ground: true, gain: 1.2, edge: col });
        }
        break;
      }
      case "reflect":
        this.reflectFx(e);
        break;
      case "hook":
        this.hookFx(e);
        break;
      case "burst": {
        // guard + heavy escape: a hard white flash and a wide shockwave ring racing out along the floor
        this.v.set(e.pos.x, e.pos.y + 1.1, e.pos.z);
        this.vfx.flare(this.v, this.white, 2, 0.2);
        this.vfx.embers(this.v, this.white, 20, 0.4, 4);
        this.v.y = e.pos.y + 0.05;
        this.vfx.ring(this.v, { size: 5, life: 0.5, ground: true, gain: 2.4, core: Color3.White(), edge: this.accent });
        this.vfx.ring(this.v, { size: 2.4, life: 0.3, ground: true, gain: 1.6, core: Color3.White(), edge: this.accent });
        this.camera.addTrauma(SHAKE.surge);
        this.camera.punch(0.7);
        this.chroma = 1;
        break;
      }
      case "perfectDodge":
        if (e.actor === PLAYER_ID) this.perfectDodgeFx();
        break;
      case "reactionUsed": {
        // the prompt fires: a white flash at the hero before the warp / strike, a flat ring at his
        // feet (a camera-facing one would balloon over him and the strike that follows)
        const p = this.world.player.pos;
        this.v.set(p.x, p.y + 1.1, p.z);
        this.vfx.flare(this.v, this.white, 1.0, 0.1);
        this.v.y = p.y + 0.05;
        this.vfx.ring(this.v, { size: 1.8, life: 0.3, ground: true, gain: 1.8, core: Color3.White(), edge: this.accent });
        break;
      }
      case "throw": {
        const r = this.rigs.get(e.target);
        if (e.thrown && r instanceof EnemyRig) r.throwAsMissile();
        this.v.set(e.pos.x, e.pos.y + 0.8, e.pos.z);
        this.vfx.flare(this.v, this.white, 0.9, 0.1);
        this.camera.addTrauma(SHAKE.block);
        break;
      }
      case "spawn": {
        const t = this.world.targets.find((x) => x.id === e.actor);
        this.v.set(e.pos.x, e.pos.y + 0.05, e.pos.z);
        if (t?.enemy) {
          // summoned out of the ink: a ground ring and a puff of motes
          vfx.ring(this.v, { size: 1.6, life: 0.4, ground: true, gain: 1.8, edge: hex(this.look.enemy.eye) });
          this.v.y += 0.5;
          vfx.embers(this.v, this.ink, 14, 0.4, 2.5);
          vfx.embers(this.v, this.inkGlow, 6, 0.3, 3);
        } else vfx.dustBurst(e.pos, 8, 0.4, 2);
        break;
      }
      case "despawn": {
        // field (round 11): a wave reset (the hero slipped out before the doorways closed) sends its enemies away:
        // an ink puff rising off the ground and a ring, no death burst
        this.v.set(e.pos.x, e.pos.y + 0.05, e.pos.z);
        vfx.ring(this.v, { size: 1.3, life: 0.45, ground: true, gain: 1.2, edge: hex(this.look.enemy.eye) });
        this.v.y += 0.7;
        vfx.embers(this.v, this.inkGlow, 12, 0.4, 2);
        break;
      }
      case "death": {
        this.v.set(e.pos.x, e.pos.y + 0.8, e.pos.z);
        if (e.kind === "dummy") {
          vfx.embers(this.v, this.straw, 26, 0.35, 4);
          vfx.dustBurst(e.pos, 14, 0.7, 3.5);
        } else {
          vfx.embers(this.v, this.ink, 30, 0.45, 4.5);
          vfx.embers(this.v, this.inkGlow, 10, 0.35, 3);
          vfx.flare(this.v, this.inkGlow, 1.4, 0.14);
          this.v.y = e.pos.y + 0.06;
          vfx.ring(this.v, { size: 2, life: 0.35, ground: true, gain: 1.6, edge: hex(this.look.enemy.eye) });
        }
        break;
      }
      default:
        break;
    }
  }

  /** Decays timers; returns the effect time scale (the perfect-guard pop slows effects briefly). */
  update(dt: number): number {
    this.batchMove = "";
    this.batchN = 0;
    // parry flashes: the guard's shield of light pops and fades, the slash line thins out
    if (this.shieldT >= 0) {
      this.shieldT += dt;
      const k = this.shieldT / 0.24;
      if (k >= 1) { this.shieldT = -1; this.shield.setEnabled(false); }
      else {
        this.shield.scaling.setAll(0.7 + 0.45 * (1 - (1 - k) * (1 - k)));
        this.shieldMat.alpha = 0.85 * (1 - k);
      }
    }
    if (this.lineT >= 0) {
      this.lineT += dt;
      const k = this.lineT / 0.14;
      if (k >= 1) { this.lineT = -1; this.slashLine.hide(); }
      else this.slashLine.set(this.lineA, this.lineB, 0.07 * (1 - k) + 0.015, 2 * (1 - k), this.vfx.cam);
    }
    this.chroma = Math.max(0, this.chroma - dt * 7);
    this.pop = Math.max(0, this.pop - dt / 0.35);
    const ip = this.stage.pipeline.imageProcessing;
    ip.exposure = this.look.post.exposure * (1 + this.pop * this.pop * 0.35);
    // perfect dodge: colour drains and cools, then flows back (curves are only on while it runs)
    this.dodgePop = Math.max(0, this.dodgePop - dt / 0.6);
    const dk = this.dodgePop > 0.7 ? 1 : this.dodgePop / 0.7;
    if (dk > 0) {
      const c = (this.curves ??= new ColorCurves());
      c.globalSaturation = -55 * dk;
      c.globalHue = 200;
      c.globalDensity = 50 * dk;
      c.globalExposure = -10 * dk;
      ip.colorCurves = c;
      ip.colorCurvesEnabled = true;
    } else if (ip.colorCurvesEnabled) ip.colorCurvesEnabled = false;
    this.stage.pipeline.chromaticAberration.aberrationAmount = this.chroma * 14 * Math.min(1, this.settings.shake);
    return this.pop > 0.3 ? 0.3 : 1;
  }

  /** Plain block: steel sparks off the blade back toward the attacker, a small ring, a shove. */
  private blockFx(at: Vec3, attacker: number): void {
    this.towardAttacker(at, attacker);
    this.vfx.hit(at, this.v.negateInPlace(), false, false);
    this.pos(at);
    this.vfx.flare(this.v, this.steel, 0.7, 0.08);
    this.vfx.ring(this.v, { size: 0.8, life: 0.15, gain: 1.8, core: Color3.White(), edge: new Color3(0.6, 0.8, 1) });
    this.hero.blockKick(0.7);
    this.camera.addTrauma(SHAKE.block);
  }

  /** Perfect guard: a white-hot flash, a wide double ring, the blade flares, the moment "pops". */
  private perfectFx(at: Vec3, attacker: number): void {
    this.towardAttacker(at, attacker);
    this.vfx.hit(at, this.v.negateInPlace(), true, false);
    this.pos(at);
    this.vfx.flare(this.v, this.white, 1.1, 0.14);
    this.vfx.flare(this.v, this.slash, 1.5, 0.18); // big enough to pop, small enough to keep the attacker in view
    this.vfx.ring(this.v, { size: 1.6, life: 0.35, gain: 2.4, core: Color3.White(), edge: this.accent });
    this.vfx.ring(this.v, { size: 2.6, life: 0.5, gain: 1.1, core: Color3.White(), edge: hex(this.look.slash[1]) });
    this.v.set(this.world.player.pos.x, this.world.player.pos.y + 0.05, this.world.player.pos.z);
    this.vfx.ring(this.v, { size: 2.6, life: 0.45, ground: true, gain: 1.8, core: Color3.White(), edge: this.accent });
    this.hero.perfectFlash();
    this.hero.blockKick(0.4);
    this.camera.addTrauma(SHAKE.perfect);
    this.camera.punch(1);
    this.pop = 1;
    this.chroma = 1;
  }

  /**
   * A reaction command lands: a slash-coloured flash and a spray of motes on the victim (pulled
   * toward the camera so its body cannot hide them), a flat ring on the floor under it (a snared
   * wisp hovers: the ring still marks the floor it is dragged to) and a punch-in. Placed at
   * the contact point, not the blade: the blade can be overhead or at the floor at the effect frame.
   */
  private reactionStrikeFx(at: Vec3): void {
    const F = this.vfx.cam.fwd;
    this.v.set(at.x - F.x * 0.5, at.y - F.y * 0.5, at.z - F.z * 0.5);
    this.vfx.flare(this.v, this.slash, 1.3, 0.16);
    this.vfx.flare(this.v, this.white, 0.7, 0.1);
    this.vfx.embers(this.v, this.slash, 18, 0.3, 3.5);
    this.v.set(at.x, at.y, at.z);
    this.vfx.ring(this.v, { size: 2.4, life: 0.35, ground: true, floor: true, gain: 2, core: Color3.White(), edge: this.accent });
    this.camera.punch(0.7);
    this.chroma = 1;
  }

  /**
   * Perfect dodge: the opposite of the perfect guard's white-hot pop. The world drains of colour and
   * goes cool for a moment (the lead's slow-mo runs meanwhile), a cyan afterimage of the hero stays
   * behind where the blow would have landed, and a cyan ring spreads on the floor. No FOV punch.
   */
  perfectDodgeFx(): void {
    const p = this.world.player.pos;
    this.hero.ghost.show();
    this.v.set(p.x, p.y + 0.05, p.z);
    const cyan = new Color3(0.55, 0.9, 1);
    this.vfx.ring(this.v, { size: 2.2, life: 0.4, ground: true, gain: 2, core: Color3.White(), edge: cyan });
    this.vfx.ring(this.v, { size: 3.6, life: 0.7, ground: true, gain: 1.1, edge: cyan });
    this.v.y = p.y + 1.1;
    this.vfx.embers(this.v, this.c.set(0.6, 0.9, 1, 1), 16, 0.5, 1.2, 1.6);
    this.camera.addTrauma(0.1);
    this.dodgePop = 1;
  }

  /**
   * Scythe hit (round 9): on top of the usual sparks, a reap slice - needle streaks through the contact along
   * the blade's swing and a spray of slash-coloured motes thrown the way the crescent was travelling. Heavy
   * reaps also mark the victim's feet with a flat ring (reads across a whole group hit by one sweep).
   */
  private reapFx(e: Extract<GameEvent, { type: "hit" }>): void {
    const vfx = this.vfx;
    const tv = this.hero.tipVel;
    if (tv.lengthSquared() > 1) this.v2.copyFrom(tv).normalize();
    else this.v2.set(e.dir.z, 0, -e.dir.x); // no swing speed (thrown scythe): across the hit
    this.pos(e.pos);
    const n = e.heavy ? 6 : 4;
    for (let i = 0; i < n; i++) {
      const s = 9 + i * 2.5;
      this.lineA.set(this.v2.x * s + vfx.rand(-1, 1), this.v2.y * s + vfx.rand(-0.5, 1.5), this.v2.z * s + vfx.rand(-1, 1));
      vfx.streak(this.v, this.lineA, 0.12 + i * 0.015, 0.07, 0.09, i % 2 ? this.white : this.slash);
    }
    vfx.embers(this.v, this.slash, e.heavy ? 10 : 5, 0.25, 1.4);
    if (e.heavy) {
      this.v.y = Math.max(vfx.floorY(e.pos.x, e.pos.z, e.pos.y) + 0.05, e.pos.y - 0.9);
      vfx.ring(this.v, { size: 1.1, life: 0.22, ground: true, gain: 1.4, edge: (this.reapEdge ??= hex(this.look.slash[1])) });
    }
  }

  /** Scythe hook (round 9): the victim is yanked toward the hero - a streak and floor dust along the drag, a jolt at the victim. */
  private hookFx(e: Extract<GameEvent, { type: "hook" }>): void {
    const vfx = this.vfx;
    const dx = e.to.x - e.pos.x, dz = e.to.z - e.pos.z;
    const l = Math.hypot(dx, dz) || 1;
    this.v.set(e.pos.x, e.pos.y + 0.9, e.pos.z);
    vfx.flare(this.v, this.slash, 0.7, 0.1);
    for (let i = 0; i < 3; i++) {
      this.lineA.set((dx / l) * (14 + i * 3), vfx.rand(-0.3, 0.3), (dz / l) * (14 + i * 3));
      this.v.set(e.pos.x + vfx.rand(-0.2, 0.2), e.pos.y + 0.4 + i * 0.35, e.pos.z + vfx.rand(-0.2, 0.2));
      vfx.streak(this.v, this.lineA, 0.16, 0.08, 0.12, i === 1 ? this.white : this.slash);
    }
    vfx.dustBurst(e.pos, 5, 0.4, 2.5);
    this.camera.addTrauma(SHAKE.hook);
  }

  /**
   * A projectile sent back. Guard reflect: the perfect-guard family (white-hot flash, blade flare, a
   * ring, a shove), a little smaller. Slash reflect: a crisp "tink", a white glint and a line of
   * streaks along the blade. The projectile itself turns to the hero's colours (ProjectileViews).
   */
  reflectFx(e: ReflectEvent): void {
    const vfx = this.vfx;
    const p = this.world.player.pos;
    this.dirFrom(p, e.pos); // this.v = hero -> contact, flat
    if (e.by === "guard") {
      vfx.hit(e.pos, this.v2.set(-this.v.x, 0, -this.v.z), true, false);
      // a shield of light in the accent colour stands between the hero and the shot
      this.shield.position.set(p.x + this.v.x * 0.75, e.pos.y, p.z + this.v.z * 0.75);
      this.v2.set(this.shield.position.x + this.v.x, this.shield.position.y, this.shield.position.z + this.v.z);
      this.shield.lookAt(this.v2);
      this.shieldT = 0;
      this.shield.setEnabled(true);
      this.pos(e.pos);
      vfx.flare(this.v, this.white, 0.5, 0.08);
      vfx.flare(this.v, this.slash, 0.8, 0.12);
      this.v.set(p.x, p.y + 0.05, p.z);
      vfx.ring(this.v, { size: 1.8, life: 0.35, ground: true, gain: 1.6, core: Color3.White(), edge: this.accent });
      this.hero.perfectFlash();
      this.hero.blockKick(0.5);
      this.camera.addTrauma(SHAKE.perfect * 0.8);
      this.chroma = Math.max(this.chroma, 0.6);
    } else {
      // the tink: a thin white slash line through the contact along the swing, a pin-point glint
      this.pos(e.pos);
      vfx.flare(this.v, this.white, 0.45, 0.06);
      const tv = this.hero.tipVel;
      if (tv.lengthSquared() > 1) this.v2.copyFrom(tv).normalize();
      else this.v2.copyFrom(this.hero.tipWorld).subtractInPlace(this.hero.baseWorld).normalize();
      this.lineA.copyFrom(this.v).subtractInPlace(this.v2.scale(1.1));
      this.lineB.copyFrom(this.v).addInPlace(this.v2.scale(1.1));
      this.lineT = 0;
      // a few needle streaks shooting both ways along the line (v2 is still the unit swing direction)
      const ux = this.v2.x, uy = this.v2.y, uz = this.v2.z;
      for (let i = 0; i < 6; i++) {
        const s = (i % 2 ? 1 : -1) * (10 + i * 2);
        this.v2.set(ux * s, uy * s, uz * s);
        vfx.streak(this.v, this.v2, 0.1, 0.03, 0.04, this.white);
      }
      this.camera.addTrauma(SHAKE.light);
    }
  }

  /** The guard shattered: a burst of accent shards and a hard shake. */
  private guardBreakFx(at: Vec3): void {
    this.vfx.hit(at, { x: 0, y: 1, z: 0 }, true);
    this.pos(at);
    this.c.copyFrom(this.slash);
    this.vfx.embers(this.v, this.c, 24, 0.3, 5);
    this.vfx.ring(this.v, { size: 2, life: 0.3, gain: 2.2, edge: this.accent });
    this.hero.hurtFlash(0.6);
    this.camera.addTrauma(SHAKE.guardBreak);
    this.chroma = 1;
  }

  /**
   * The hero's shots, each flashed for HERO_FLASH_FRAMES frames of game time on the muzzle (and the rocket's breech) as
   * the rig draws it in that frame (View: right after HeroRig.update): the flash rides the gun as it kicks up and as the
   * hero runs or jumps, shrinking (review of playtest 2 #14: a world-space flash hung under the kicked barrel and was
   * left behind at the chest). The sparks, smoke, rings and streaks leave once, on the shot's first frame.
   * `dt` = this frame's game time (0 = the same frame drawn again: last frame's flash still shows).
   */
  heroShots(dt: number): void {
    const effectDt = dt * (this.pop > 0.3 ? 0.3 : 1); // the effects' own clock (Feedback.update's slow-down)
    const inHand = this.world.player.guns.view.gun;
    for (let i = this.heroShotQ.length - 1; i >= 0; i--) {
      const s = this.heroShotQ[i]!;
      // swapped to another gun meanwhile: the rest of this flash would sit on the hidden gun
      if (s.gun !== inHand) {
        this.heroShotQ.splice(i, 1);
        continue;
      }
      if (!s.drawn) this.gunShotOnce(s.gun, s.hand, s.dir, s.charged);
      else if (dt <= 0) continue;
      const j = Math.floor(s.age * 60 + 1e-6);
      if (j >= HERO_FLASH_FRAMES) {
        this.heroShotQ.splice(i, 1);
        continue;
      }
      this.liveFlash(this.hero.muzzle(s.gun, s.gun === "pistols" ? s.hand : "R", this.v), s.gun, s.dir, s.charged, j, effectDt);
      s.drawn = true;
      s.age += dt;
    }
  }

  /**
   * One frame of a hero shot's flash at `at` (the live muzzle), frame `j` of HERO_FLASH_FRAMES (shrinking and fading):
   * a white core in the gun's accent; shotgun / rocket bigger (and the shotgun's wide bloom), the spread burst a small
   * flash per barrel fanned across its arc, the rocket's backblast glow at the tube's live back end.
   */
  private liveFlash(at: Vector3, gun: GunId, dir: Vec3, charged: boolean, j: number, dt: number): void {
    const vfx = this.vfx;
    const fade = 1 - j / HERO_FLASH_FRAMES;
    const size = 0.55 + 0.45 * fade;
    const tint = this.gunTint[gun];
    const k = gun === "shotgun" || gun === "rocket" ? 1.8 : 1;
    this.c.set(fade, fade, fade, fade);
    vfx.flareFrame(at, this.c, 0.6 * k * size, dt);
    this.c.set(tint.r * fade, tint.g * fade, tint.b * fade, fade);
    vfx.flareFrame(at, this.c, 1.1 * k * size, dt);
    if (gun === "shotgun") vfx.flareFrame(at, this.c, 2.2 * size, dt);
    if (gun === "spread") {
      for (let i = 0; i < SPREAD.shots; i++) {
        const a = ((i / (SPREAD.shots - 1)) * 2 - 1) * ((SPREAD.spreadDeg * Math.PI) / 360) * 0.4;
        const c = Math.cos(a), sn = Math.sin(a);
        this.v2.set(at.x + (dir.x * c + dir.z * sn) * 0.12, at.y, at.z + (-dir.x * sn + dir.z * c) * 0.12);
        vfx.flareFrame(this.v2, this.c, 0.7 * size, dt);
      }
    }
    if (gun === "rocket") vfx.flareFrame(this.hero.breech(this.v2), this.c, (charged ? 1.9 : 1.3) * size, dt);
  }

  /**
   * The hero fired (round 9, per gun, in the gun's own accent; the kick was started on the event; the flash itself is
   * liveFlash): sparks off the muzzle of the gun that fired (the sim's `hand`: the pistols alternate, playtest 2 #14);
   * shotgun: a cone of burning pellet streaks with a puff of smoke; spread burst: its fan of streaks; rocket: a ring at
   * the mouth and the backblast (flame and smoke) out of the tube's back end behind the shoulder, bigger charged.
   */
  private gunShotOnce(gun: GunId, hand: GunHand, dir: Vec3, charged: boolean): void {
    const vfx = this.vfx;
    const tint = this.gunTint[gun];
    const at = this.hero.muzzle(gun, gun === "pistols" ? hand : "R", this.v);
    this.c.set(tint.r, tint.g, tint.b, 1);
    // vfx.hit sprays back against its direction: pass the reverse so sparks leave the barrel forward
    vfx.hit(at, { x: -dir.x, y: -dir.y, z: -dir.z }, gun === "shotgun" || gun === "rocket", false);
    this.camera.addTrauma(SHAKE.shot);
    if (gun === "pistols") return;
    if (gun === "shotgun") {
      this.fan(at, dir, SHOTGUN.spreadDeg, SHOTGUN.pellets, 26, 0.12, 0.07);
      this.puffs(at, dir, 4, 0.35);
      this.camera.addTrauma(SHAKE.shotgun);
      return;
    }
    if (gun === "spread") {
      this.fan(at, dir, SPREAD.spreadDeg, SPREAD.shots, 22, 0.1, 0.06);
      this.camera.addTrauma(SHAKE.spread);
      return;
    }
    // rocket
    const big = charged;
    vfx.ring(at, { size: big ? 0.8 : 0.55, life: 0.16, gain: 2.2, core: Color3.White(), edge: tint });
    this.puffs(at, dir, big ? 5 : 3, 0.3);
    const back = this.hero.breech(this.v2);
    this.smokeV.set(-dir.x * 7, 0.6, -dir.z * 7);
    for (let i = 0; i < (big ? 14 : 9); i++) {
      this.v3.set(this.smokeV.x + vfx.rand(-1.6, 1.6), this.smokeV.y + vfx.rand(-0.4, 1.2), this.smokeV.z + vfx.rand(-1.6, 1.6));
      vfx.streak(back, this.v3, 0.18, 0.07, 0.05, this.c);
    }
    this.puffs(back, this.v3.set(-dir.x, 0, -dir.z), big ? 7 : 5, 0.45);
    this.camera.addTrauma(big ? SHAKE.rocketCharged : SHAKE.rocket);
  }

  /** `n` burning streaks fanned evenly over `deg` round `dir` (pellets, the spread fan). */
  private fan(at: Vector3, dir: Vec3, deg: number, n: number, speed: number, life: number, size: number): void {
    const total = (deg * Math.PI) / 180;
    for (let i = 0; i < n; i++) {
      const a = -total / 2 + (total * i) / Math.max(1, n - 1) + this.vfx.rand(-0.03, 0.03);
      const c = Math.cos(a), sn = Math.sin(a);
      this.v3.set((dir.x * c + dir.z * sn) * speed, dir.y * speed + this.vfx.rand(-0.6, 0.6), (-dir.x * sn + dir.z * c) * speed);
      this.vfx.streak(at, this.v3, life, size, 0.05, this.c);
    }
  }

  /** A few smoke puffs thrown out along `dir` (m/s scale `spread`) from `at`: gunsmoke that lingers a beat. */
  private puffs(at: Vector3, dir: Vec3, n: number, spread: number): void {
    const vfx = this.vfx;
    for (let i = 0; i < n; i++) {
      this.smokeV.set(dir.x * vfx.rand(1, 3) + vfx.rand(-spread, spread), vfx.rand(0.3, 1), dir.z * vfx.rand(1, 3) + vfx.rand(-spread, spread));
      vfx.puff(at, this.smokeV, vfx.rand(0.5, 0.9), vfx.rand(0.18, 0.3), 2.4, this.smoke0, this.smoke1);
    }
  }

  /** @param tint flash colour (default: the hero's gun colour; enemy shots pass the enemy colour) */
  private muzzleFlash(at: Vec3, dir: Vec3, big: boolean, tint?: Color3): void {
    const k = big ? 1.8 : 1;
    this.v2.set(at.x, at.y, at.z);
    this.vfx.flare(this.v2, this.white, 0.6 * k, 0.06);
    if (tint) this.c.set(tint.r, tint.g, tint.b, 1);
    else c4(this.look.magic.gun, this.c);
    this.vfx.flare(this.v2, this.c, 1.1 * k, 0.08);
    // vfx.hit sprays back against its direction: pass the reverse so sparks leave the barrel forward
    this.vfx.hit(at, { x: -dir.x, y: -dir.y, z: -dir.z }, big, false);
    this.camera.addTrauma(SHAKE.shot);
  }

  private enemy(id: number): EnemyRig | null {
    const r = this.rigs.get(id);
    return r instanceof EnemyRig ? r : null;
  }

  private pos(at: Vec3): void {
    this.v.set(at.x, at.y, at.z);
  }

  /** this.v = unit direction from `at` toward the attacker. */
  private towardAttacker(at: Vec3, attacker: number): void {
    const t = this.world.targets.find((x) => x.id === attacker);
    if (t) this.dirFrom(at, t.pos);
    else this.v.set(0, 1, 0);
  }

  private dirFrom(at: Vec3, to: Vec3): void {
    this.v.set(to.x - at.x, 0, to.z - at.z);
    if (this.v.lengthSquared() < 1e-6) this.v.set(0, 0, 1);
    this.v.normalize();
  }
}

function c4(h: string, out = new Color4()): Color4 {
  const c = hex(h);
  return out.set(c.r, c.g, c.b, 1);
}
