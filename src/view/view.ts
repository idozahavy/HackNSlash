import { Color4, MeshBuilder, Vector3, type Mesh } from "@babylonjs/core";
import type { GameEvent } from "../combat/events";
import { BLADE_MOVES } from "../combat/moves/blade";
import { PLAYER_ID, type MoveDef, type ProjectileView } from "../combat/types";
import { STEP } from "../core/loop";
import type { Settings } from "../core/settings";
import { registerDebug } from "../debug/debugApi";
import { centerOf } from "../sim/actors";
import type { World } from "../sim/world";
import { buildArena } from "./arena";
import { CameraRig } from "./cameraRig";
import { Vfx, c4 } from "./fx/vfx";
import type { LookName } from "./looks";
import { ProjectileViews } from "./projectiles";
import { DummyRig } from "./rig/dummyRig";
import { HeroRig, type HeroAct } from "./rig/heroRig";
import { stabHit } from "./rig/moveAnims";
import { hex, type Stage } from "./stage";

/** Trauma added per feedback event (squared and scaled by settings.shake in the camera). */
const SHAKE = { light: 0.16, heavy: 0.5, launch: 0.22, slam: 0.32, kill: 0.3, land: 0.14, plunge: 0.62, charge1: 0.06, charge2: 0.16, hurt: 0.35 };

const PREVIEW_AIR_LIFT = 1.6; // m: air moves previewed on the ground float at jump height
const HIST = 32;

interface Preview {
  move: MoveDef | null;
  frame: number;
  /** world.frame when the preview was set; later sim frames play it forward (capture bursts). */
  anchor: number;
  charge: 0 | 1 | 2 | null;
}

/**
 * Draws the world. Holds every visual object and syncs it from sim state each render frame,
 * interpolating between the last two sim steps. Feedback (sparks, shake, dust, flashes) is driven
 * by the sim's events; attack poses by the player's combat state. Nothing here writes to the sim.
 */
export class View {
  readonly camera: CameraRig;
  private hero!: HeroRig;
  private dummies: DummyRig[] = [];
  private vfx!: Vfx;
  private projectiles!: ProjectileViews;
  private ambient: (t: number) => void = () => undefined;
  private lockRing!: Mesh;
  private softRing!: Mesh;
  private wasGrounded = true;
  private landT = 0;
  private time = 0;
  private lastGt = -1;
  private alpha = 0;
  private chroma = 0;
  private preview: Preview | null = null;
  private landStart = -1;
  private lastStab = -1;
  private readonly act: HeroAct = { state: "free", move: null, f: 0, landF: -1, chargeLevel: 0, bladeOut: true, surge: false };
  private readonly heroPos = new Vector3();
  private readonly hist = Array.from({ length: HIST }, () => ({ f: -1, p: new Vector3() }));
  private readonly previewProj: ProjectileView[] = [];
  private readonly previewList: ProjectileView[] = [];
  // scratch
  private readonly v = new Vector3();
  private readonly v2 = new Vector3();
  private slashC = new Color4();
  private coreC = new Color4();
  private sparkC = new Color4();

  constructor(readonly stage: Stage, private readonly world: World, look: LookName, readonly settings: Settings) {
    this.camera = new CameraRig(stage.camera, settings);
    this.setLook(look);
    this.registerPreviews();
  }

  setLook(name: LookName): void {
    this.stage.applyLook(name); // disposes the previous look's meshes (hero, dummies, VFX pools)
    this.ambient = buildArena(this.stage);
    this.hero = new HeroRig(this.stage);
    this.dummies = this.world.targets.map((t) => new DummyRig(this.stage, t));
    this.vfx = new Vfx(this.stage, this.settings);
    this.projectiles = new ProjectileViews(this.stage, this.vfx);
    const look = this.stage.look;
    this.slashC = c4(look.slash[1], 1);
    this.coreC = c4(look.slash[0], 1);
    this.sparkC = c4(look.spark[1], 1);
    this.lockRing = this.ring("lockRing", this.stage.look.accent, 1.2, 1.0, 0.11);
    this.softRing = this.ring("softRing", "#ffffff", 0.35, 0.8, 0.04);
    this.hero.snap();
    this.camera.cut();
  }

  private ring(name: string, color: string, strength: number, radius: number, thickness: number): Mesh {
    const r = MeshBuilder.CreateTorus(name, { diameter: radius * 2, thickness, tessellation: 40 }, this.stage.scene);
    r.material = this.stage.emissive(name + "M", color, strength);
    r.parent = this.stage.root;
    r.isPickable = false;
    r.setEnabled(false);
    return r;
  }

  /** `events`: everything the sim emitted since the last render (hits, swings, landings...). */
  render(alpha: number, realDt: number, look: { dx: number; dy: number }, events: readonly GameEvent[] = []): void {
    // View animation runs on game time (sim frames + alpha), not wall time: effects freeze with the
    // sim (pause, slow-mo) and the paused render loop cannot age them between debug calls, so
    // captures are deterministic.
    void realDt;
    const gt = this.world.frame + alpha;
    const dt = this.lastGt < 0 ? 0 : Math.min(0.1, Math.max(0, (gt - this.lastGt) * STEP));
    this.lastGt = gt;
    this.time += dt;
    this.alpha = alpha;
    const p = this.world.player;
    Vector3.LerpToRef(p.prevPos, p.pos, alpha, this.heroPos);
    this.record(this.world.frame - 1, p.prevPos);
    this.record(this.world.frame, p.pos);
    // a delayed preview (capture bursts) waits for its start frame; until then the live state shows
    const pv = this.preview && this.world.frame >= this.preview.anchor ? this.preview : null;
    let airborne = !p.grounded;
    if (pv) airborne = this.previewAct(alpha);
    else this.liveAct(alpha);

    const speed = Math.hypot(p.vel.x, p.vel.z);
    if (p.grounded && !this.wasGrounded) this.landT = 0.12;
    this.wasGrounded = p.grounded;
    this.landT = Math.max(0, this.landT - dt);
    // moving mostly sideways/backwards (strafing while locked on) keeps an upright stance
    const forwardness = speed > 0.1 ? (p.vel.x * Math.sin(p.yaw) + p.vel.z * Math.cos(p.yaw)) / speed : 1;
    const ground = p.motion === "run" ? (forwardness > 0.5 ? "run" : "strafe") : "idle";
    this.hero.setPose(this.landT > 0 ? "land" : p.motion === "jump" ? "jump" : p.motion === "fall" ? "fall" : ground, this.landT > 0 ? 0.05 : 0.14);

    for (const e of events) this.onEvent(e);

    const rootAt = pv ? this.previewRoot : this.liveRoot;
    this.hero.update(dt, this.time, this.heroPos, p.yaw, pv ? 0 : speed, airborne, this.act, rootAt);
    for (const d of this.dummies) d.update(dt, this.time, alpha);
    this.projectiles.update(pv ? this.previewProjectiles() : this.world.projectiles, alpha, this.time);
    this.chargeEmbers(dt);
    this.stabFx();

    const lock = this.world.lock;
    this.placeRing(this.lockRing, lock.target?.pos ?? null, this.time * 1.5);
    this.placeRing(this.softRing, lock.target ? null : lock.soft?.pos ?? null, 0);
    this.ambient(this.time);
    this.camera.update(dt, this.time, look, this.heroPos, lock.target ? centerOf(lock.target) : null);
    this.vfx.update(dt);
    // chromatic kick on heavy impacts, scaled like the shake so a 0% shake setting keeps the image clean
    this.chroma = Math.max(0, this.chroma - dt * 7);
    this.stage.pipeline.chromaticAberration.aberrationAmount = this.chroma * 14 * Math.min(1, this.settings.shake);
  }

  // ---- acting ------------------------------------------------------------------------------

  private liveAct(alpha: number): void {
    const p = this.world.player, c = p.combat, a = this.act;
    a.state = c.state;
    a.move = c.move;
    a.f = c.move ? Math.max(0, c.frame - 1 + alpha) : 0;
    a.chargeLevel = c.chargeLevel;
    a.bladeOut = c.bladeOut;
    a.surge = c.surge;
    // plunge landing: the fighter holds `frame` while its land hit plays; time it from touchdown
    if (c.move?.landHit && p.grounded) {
      if (this.landStart < 0) this.landStart = this.world.frame;
      a.landF = Math.max(0, this.world.frame - this.landStart - 1 + alpha);
    } else {
      this.landStart = -1;
      a.landF = -1;
    }
  }

  /** Root position `back` frames ago, from positions recorded per sim frame. */
  private readonly liveRoot = (back: number, out: Vector3): void => {
    const w = this.world.frame - 1 + this.alpha - back;
    const f0 = Math.floor(w);
    const a = this.hist[((f0 % HIST) + HIST) % HIST]!, b = this.hist[(((f0 + 1) % HIST) + HIST) % HIST]!;
    if (a.f === f0 && b.f === f0 + 1) Vector3.LerpToRef(a.p, b.p, w - f0, out);
    else out.copyFrom(this.heroPos);
  };

  private record(frame: number, pos: Vector3): void {
    if (frame < 0) return;
    const e = this.hist[frame % HIST]!;
    e.f = frame;
    e.p.copyFrom(pos);
  }

  // ---- feedback from sim events ----------------------------------------------------------------

  private onEvent(e: GameEvent): void {
    const vfx = this.vfx, look = this.stage.look;
    switch (e.type) {
      case "hit": {
        vfx.hit(e.pos, e.dir, e.heavy);
        let tr = e.heavy ? SHAKE.heavy : SHAKE.light;
        if (e.reaction === "launch") tr += SHAKE.launch;
        if (e.reaction === "slam") tr += SHAKE.slam;
        if (e.killed) tr += SHAKE.kill;
        this.camera.addTrauma(tr);
        if (e.heavy) this.chroma = 1;
        break;
      }
      case "land":
        if (e.actor !== PLAYER_ID) {
          // a juggled / launched target hitting the floor
          if (e.hard) {
            vfx.dustBurst(e.pos, 12, 0.6, 3);
            this.camera.addTrauma(SHAKE.land * 0.6);
          }
          break;
        }
        if (this.world.player.combat.move?.landHit) this.slamFx(e.pos);
        else if (e.hard) {
          vfx.dustBurst(e.pos, 14, 0.6, 3.5);
          this.v.set(e.pos.x, e.pos.y + 0.06, e.pos.z);
          vfx.ring(this.v, { size: 1.6, life: 0.3, ground: true, gain: 0.9, edge: hex(look.accent) });
          this.camera.addTrauma(SHAKE.land);
        }
        break;
      case "jump":
        if (e.actor === PLAYER_ID) vfx.dustBurst(e.pos, 6, 0.35, 2);
        break;
      case "moveStart": {
        if (e.actor !== PLAYER_ID) break;
        // dashes kick dust off the back foot
        if (e.move === "blade.thrust" || e.move === "blade.lunge") vfx.dustBurst(this.world.player.pos, 10, 0.4, 3);
        break;
      }
      case "charge":
        if (e.actor === PLAYER_ID) this.chargeFx(e.level);
        break;
      case "projectile": {
        this.v.set(e.pos.x, e.pos.y, e.pos.z);
        vfx.flare(this.v, this.coreC, e.kind === "wave" ? 2.2 : 1.2, 0.12);
        vfx.ring(this.v, { size: e.kind === "wave" ? 2.2 : 1.3, life: 0.25, ground: e.kind === "wave" });
        if (e.kind === "wave") { vfx.dustBurst(e.pos, 16, 0.8, 5); this.camera.addTrauma(SHAKE.heavy * 0.6); }
        break;
      }
      case "projectileEnd": {
        this.v.set(e.pos.x, e.pos.y, e.pos.z);
        vfx.ring(this.v, { size: 1.5, life: 0.22, ground: e.kind === "wave" });
        vfx.embers(this.v, this.sparkC, 10, 0.3, 3);
        if (e.kind === "wave") vfx.dustBurst(e.pos, 10, 0.8, 3);
        break;
      }
      case "guard":
        vfx.hit(e.pos, { x: 0, y: 1, z: 0 }, e.perfect);
        break;
      case "guardBreak":
        vfx.hit(e.pos, { x: 0, y: 1, z: 0 }, true);
        this.camera.addTrauma(SHAKE.heavy);
        break;
      case "death":
        vfx.dustBurst(e.pos, 18, 0.8, 4);
        break;
      case "playerHurt":
        this.camera.addTrauma(SHAKE.hurt);
        break;
      default:
        break;
    }
  }

  /** Plunge touchdown: shockwave ring, dust, sparks, a hard shake and a flash of the slash colour. */
  private slamFx(at: { x: number; y: number; z: number }): void {
    const look = this.stage.look;
    this.v.set(at.x, at.y + 0.08, at.z);
    this.vfx.ring(this.v, { size: 4.2, life: 0.45, ground: true, gain: 2.4 });
    this.vfx.ring(this.v, { size: 2.2, life: 0.25, ground: true, gain: 2, edge: hex(look.spark[1]) });
    this.vfx.dustBurst(at, 26, 1.1, 6);
    this.vfx.hit({ x: at.x, y: at.y + 0.2, z: at.z }, { x: 0, y: 1, z: 0 }, true, false); // its own two rings are enough
    this.camera.addTrauma(SHAKE.plunge);
    this.chroma = 1;
  }

  private chargeFx(level: 1 | 2): void {
    this.vfx.flare(this.hero.tipWorld, this.slashC, level === 2 ? 2.6 : 1.6, 0.16);
    this.vfx.flare(this.hero.baseWorld, this.coreC, level === 2 ? 1.4 : 0.9, 0.12);
    this.v.set(this.heroPos.x, this.heroPos.y + 0.06, this.heroPos.z);
    this.vfx.ring(this.v, { size: level === 2 ? 3 : 2, life: 0.35, ground: true, gain: level === 2 ? 2.4 : 1.6 });
    this.vfx.embers(this.hero.tipWorld, this.slashC, level === 2 ? 16 : 8, 0.3, 3);
    this.camera.addTrauma(level === 2 ? SHAKE.charge2 : SHAKE.charge1);
  }

  /** While charged, embers stream off the blade (more at level 2). */
  private chargeEmbers(dt: number): void {
    const a = this.act;
    if (a.state !== "charge" || a.chargeLevel === 0) return;
    const rate = a.chargeLevel === 2 ? 40 : 14; // per second
    const n = Math.floor(this.time * rate) - Math.floor((this.time - dt) * rate);
    if (n <= 0) return;
    Vector3.LerpToRef(this.hero.baseWorld, this.hero.tipWorld, 0.3 + ((this.time * 7.3) % 0.7), this.v);
    this.vfx.embers(this.v, this.slashC, n, 0.12, a.chargeLevel === 2 ? 2.2 : 1.2);
    // full charge: a ring pulses out from the feet, readable even when the blade is off screen
    if (a.chargeLevel === 2 && Math.floor(this.time / 0.4) !== Math.floor((this.time - dt) / 0.4)) {
      this.v.set(this.heroPos.x, this.heroPos.y + 0.05, this.heroPos.z);
      this.vfx.ring(this.v, { size: 1.3, life: 0.4, ground: true, gain: 1.4 });
    }
  }

  /** Star Flurry: each stab twinkles at the blade tip as it reaches full extension (hit or whiff). */
  private stabFx(): void {
    const a = this.act, m = a.move;
    const h = m && a.landF < 0 ? stabHit(m) : undefined;
    if (!h?.every || a.f < h.from || a.f >= h.to) {
      this.lastStab = -1;
      return;
    }
    const k = (a.f - h.from) / h.every;
    const n = Math.floor(k);
    if (k - n < 0.3 || n === this.lastStab) return;
    this.lastStab = n;
    this.vfx.flare(this.hero.tipWorld, this.coreC, 0.55, 0.07);
    this.vfx.flare(this.hero.tipWorld, this.slashC, 1.0, 0.1);
    this.vfx.embers(this.hero.tipWorld, this.sparkC, 3, 0.05, 2);
  }

  private placeRing(ring: Mesh, at: Vector3 | null, spin: number): void {
    ring.setEnabled(at !== null);
    if (!at) return;
    ring.position.set(at.x, 0.04, at.z);
    ring.rotation.y = spin;
  }

  // ---- view-only previews (debug API) ------------------------------------------------------

  /** Frames the preview has been playing (sim frames since it was set). */
  private previewFrame(alpha: number): number {
    const pv = this.preview!;
    return pv.frame + (this.world.frame - pv.anchor) + alpha;
  }

  private previewAct(alpha: number): boolean {
    const pv = this.preview!, a = this.act;
    const m = pv.move;
    a.surge = false;
    a.landF = -1;
    a.chargeLevel = pv.charge ?? 0;
    a.bladeOut = true;
    if (!m) {
      a.state = pv.charge !== null ? "charge" : "free";
      a.move = null;
      a.f = 0;
      return false;
    }
    const f = this.previewFrame(alpha);
    const land = m.landHit ? this.previewLandFrame(m) : Infinity;
    const end = m.landHit ? land + (m.landRecovery ?? 20) : m.frames;
    a.state = f < end ? "move" : "free";
    a.move = f < end ? m : null;
    a.f = Math.min(f, land);
    if (f >= land) a.landF = f - land;
    if (m.spawn?.kind === "bladeThrow") a.bladeOut = f < m.spawn.at || f >= end;
    this.previewRoot(0, this.v2);
    this.heroPos.copyFrom(this.v2);
    return m.air && f < land;
  }

  /** Preview root: the player's spot plus the move's own root motion, lifted for air moves. */
  private readonly previewRoot = (back: number, out: Vector3): void => {
    const p = this.world.player, pv = this.preview;
    out.copyFrom(p.pos);
    const m = pv?.move;
    if (!m) return;
    const f = Math.max(0, this.previewFrame(this.alpha) - back);
    let fwd = 0, up = 0;
    for (const s of m.motion ?? []) {
      const span = Math.max(0, Math.min(f, s.to) - s.from);
      fwd += ((s.forward ?? 0) * span) / 60;
      up += ((s.up ?? 0) * span) / 60;
    }
    out.x += Math.sin(p.yaw) * fwd;
    out.z += Math.cos(p.yaw) * fwd;
    if (m.air) out.y += Math.max(0, PREVIEW_AIR_LIFT + up);
  };

  /** Frame at which a previewed plunge reaches the floor from the preview lift. */
  private previewLandFrame(m: MoveDef): number {
    let y = PREVIEW_AIR_LIFT;
    for (let f = 0; f < m.frames; f++) {
      const seg = m.motion?.find((s) => f >= s.from && f < s.to);
      y += (seg?.up ?? 0) / 60;
      if (y <= 0) return f + 1;
    }
    return m.frames;
  }

  /** Stand-in projectiles for previewed throw / wave moves (never enter the sim). */
  private previewProjectiles(): readonly ProjectileView[] {
    const list = this.previewList;
    list.length = 0;
    const m = this.preview?.move;
    if (!m?.spawn) return list;
    const age = this.previewFrame(0) - m.spawn.at;
    if (age < 0) return list;
    const p = this.world.player;
    const kind = m.spawn.kind;
    const speed = kind === "wave" ? 16 : 20;
    const life = kind === "wave" ? 50 : 70;
    if (age > life) return list;
    let pr = this.previewProj[0];
    if (!pr) {
      pr = { id: -100, kind, owner: PLAYER_ID, pos: { x: 0, y: 0, z: 0 }, prevPos: { x: 0, y: 0, z: 0 }, yaw: 0, age: 0 };
      this.previewProj.push(pr);
    }
    const at = (a: number, o: { x: number; y: number; z: number }) => {
      // the thrown blade stops over the lock / first target's spot, like its seek + hover
      const d = kind === "bladeThrow" ? Math.min((speed * a) / 60, 6.5) : (speed * a) / 60;
      o.x = p.pos.x + Math.sin(p.yaw) * (1 + d);
      o.z = p.pos.z + Math.cos(p.yaw) * (1 + d);
      o.y = kind === "wave" ? 0 : 1.2;
    };
    pr.kind = kind;
    pr.yaw = p.yaw;
    pr.age = Math.floor(age);
    at(pr.age, pr.pos);
    at(Math.max(0, pr.age - 1), pr.prevPos);
    list.push(pr);
    return list;
  }

  private registerPreviews(): void {
    const byId = new Map(BLADE_MOVES.map((m) => [m.id, m]));
    // previewMove(id, frame, delay?): shows the move at `frame` and plays on as sim frames advance;
    // `delay` sim frames of live view pass before it starts. previewMove(null) returns to live state.
    registerDebug("previewMove", (id: unknown, frame: unknown, delay: unknown) => {
      if (id === null || id === undefined) {
        this.preview = null;
        return null;
      }
      const m = typeof id === "string" ? byId.get(id) : undefined;
      if (!m) throw new Error(`previewMove: unknown move ${JSON.stringify(id)}; known: ${[...byId.keys()].join(", ")}`);
      const f = frame ?? 0;
      if (typeof f !== "number" || !Number.isInteger(f) || f < 0 || f > m.frames) throw new Error(`previewMove: frame must be an integer 0..${m.frames}`);
      const wait = delay ?? 0;
      if (typeof wait !== "number" || !Number.isInteger(wait) || wait < 0 || wait > 3600) throw new Error("previewMove: delay must be an integer 0..3600 (sim frames)");
      const again = this.preview?.move === m && this.preview.frame === f;
      this.preview = { move: m, frame: f, anchor: this.world.frame + wait, charge: null };
      if (!again) this.hero.snap();
      // frame the (possibly lifted) previewed hero at once; paused renders advance no game time to follow
      if (!again && wait === 0) this.camera.cut();
      return { move: m.id, frame: f, frames: m.frames, hits: m.hits.map((h) => [h.from, h.to]) };
    });
    registerDebug("previewCharge", (level: unknown) => {
      if (level === null || level === undefined) {
        this.preview = null;
        return null;
      }
      if (level !== 0 && level !== 1 && level !== 2) throw new Error("previewCharge: level must be 0, 1 or 2 (or null to stop)");
      const again = this.preview?.charge === level;
      this.preview = { move: null, frame: 0, anchor: this.world.frame, charge: level };
      if (!again) this.hero.snap();
      return { level };
    });
    registerDebug("previewHit", (heavy: unknown, age: unknown) => {
      if (typeof heavy !== "boolean") throw new Error("previewHit: heavy must be true or false");
      const n = age ?? 0;
      if (typeof n !== "number" || !Number.isInteger(n) || n < 0 || n > 60) throw new Error("previewHit: age must be an integer 0..60 (frames)");
      const d = this.dummies[0];
      if (!d) throw new Error("previewHit: no dummy");
      const c = centerOf(d.target);
      const hero = this.world.player.pos;
      const dir = { x: c.x - hero.x, y: 0, z: c.z - hero.z };
      const len = Math.hypot(dir.x, dir.z) || 1;
      dir.x /= len;
      dir.z /= len;
      const at = { x: c.x - dir.x * 0.3, y: c.y + 0.1, z: c.z - dir.z * 0.3 };
      this.vfx.hit(at, dir, heavy);
      d.kick(dir, heavy ? "knockback" : "flinch", heavy);
      this.camera.addTrauma(heavy ? SHAKE.heavy : SHAKE.light);
      if (heavy) this.chroma = 1;
      // age the view-only effects so a capture can show the burst mid-flight
      for (let i = 0; i < n; i++) {
        this.vfx.update(1 / 60);
        d.update(1 / 60, this.time, this.alpha);
      }
      return { at, heavy, age: n };
    });
    registerDebug("viewStats", () => {
      const engine = this.stage.engine as unknown as { _drawCalls?: { current: number } };
      const before = engine._drawCalls?.current ?? 0;
      this.stage.scene.render();
      const scene = this.stage.scene;
      return {
        drawCalls: (engine._drawCalls?.current ?? 0) - before,
        meshes: scene.meshes.length,
        activeMeshes: scene.getActiveMeshes().length,
        materials: scene.materials.length,
        sparks: this.vfx.sparks.live,
        dust: this.vfx.dust.live,
      };
    });
  }
}
