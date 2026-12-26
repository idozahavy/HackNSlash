import { EngineInstrumentation, SceneInstrumentation, Vector3 } from "@babylonjs/core";
import { ABILITY_IDS } from "../combat/abilities";
import { DIFFICULTIES, isDifficulty } from "../combat/difficulty";
import { findFrameData, frameData, frameTables } from "../combat/framedata";
import { ENEMY_ATTACKS, ENEMY_KINDS, isEnemyKind } from "../combat/moves/enemies";
import { MELEE } from "../combat/movesets";
import type { FrameProbe, Game } from "../game";
import { parseScript, ScriptInput } from "../input/scriptInput";
import { MAX_HITSTOP, MAX_SPAWN, type SceneKind } from "../sim/world";
import { LOOK_NAMES, type LookName } from "../view/looks";

const SCENE_KINDS: readonly SceneKind[] = ["arena", "field"];

const MAX_ADVANCE = 60 * 60 * 5; // 5 minutes of sim per call

function noArgs(name: string, args: unknown[]): void {
  if (args.length > 0) throw new Error(`${name}() takes no arguments`);
}

type DebugFn = (...args: unknown[]) => unknown;
const extras: Record<string, DebugFn> = {};

/**
 * Lets a module add its own `window.__game.<name>(...)` tool (e.g. a view-only move preview)
 * without editing this file. Functions must validate their own arguments: they are callable
 * from the console and from capture screens.
 */
export function registerDebug(name: string, fn: DebugFn): void {
  if (!/^[a-zA-Z][a-zA-Z0-9]*$/.test(name)) throw new Error(`bad debug name "${name}"`);
  extras[name] = fn;
  const g = (window as unknown as { __game?: Record<string, unknown> }).__game;
  if (g) g[name] = fn;
}

/** The tools modules have registered so far; `restoreDebug` puts them back after a new scene's modules took their names and then failed to build. */
export function savedDebug(): Readonly<Record<string, DebugFn>> {
  return { ...extras };
}

export function restoreDebug(saved: Readonly<Record<string, DebugFn>>): void {
  for (const [name, fn] of Object.entries(saved)) if (extras[name] !== fn) registerDebug(name, fn);
}

/**
 * window.__game: the handle tools/tests use to drive the running game deterministically
 * (tools/capture.mjs, playtests). Every argument is validated; it is reachable from the console.
 */
export function installDebugApi(game: Game): void {
  const frames = (n: unknown): number => {
    if (typeof n !== "number" || !Number.isInteger(n) || n < 0 || n > MAX_ADVANCE) throw new Error(`frames must be an integer 0..${MAX_ADVANCE}`);
    return n;
  };
  // Render every one of the last few frames so pose blends, camera smoothing and particles look
  // exactly as they would live; earlier frames only simulate.
  const SETTLE = 20;
  const run = (total: number) => {
    const settle = Math.min(total, SETTLE);
    game.loop.advance(total - settle, false);
    for (let i = 0; i < settle; i++) game.loop.advance(1, true);
  };
  const api = {
    ready: true,
    /** The Babylon scene, for console inspection (e.g. __game.scene.getMeshByName("floor")). */
    get scene() { return game.stage.scene; },
    snapshot: () => game.world.snapshot(),
    /** Pause the realtime loop and advance exactly n sim frames. */
    advance(n: unknown) {
      game.loop.paused = true;
      run(frames(n));
      return game.world.snapshot();
    },
    /** Run a scripted input timeline for n frames (default: until the script ends + 1 s). */
    runScript(steps: unknown, n?: unknown) {
      const parsed = parseScript(steps);
      const script = new ScriptInput(parsed);
      game.input.setScript(script);
      game.loop.paused = true;
      run(n === undefined ? (parsed.at(-1)?.at ?? 0) + 60 : frames(n));
      return game.world.snapshot();
    },
    /** Hand control back to live devices. */
    releaseScript() {
      game.input.setScript(null);
    },
    setPaused(paused: unknown) {
      game.loop.paused = paused === true;
    },
    setLook(name: unknown) {
      if (!(LOOK_NAMES as readonly unknown[]).includes(name)) throw new Error(`look must be one of ${LOOK_NAMES.join(", ")}`);
      game.view.setLook(name as LookName);
      game.loop.advance(0);
    },
    setCamera(yaw: unknown, pitch: unknown) {
      if (typeof yaw !== "number" || typeof pitch !== "number" || !Number.isFinite(yaw) || !Number.isFinite(pitch)) throw new Error("yaw and pitch must be numbers (radians)");
      game.view.camera.yaw = yaw;
      game.view.camera.pitch = pitch;
      game.view.camera.cut();
      game.loop.advance(0);
    },
    camera: () => ({ yaw: game.view.camera.yaw, pitch: game.view.camera.pitch, distance: game.view.camera.distance }),
    /** Orbit distance from the hero (m); captures use this for wider establishing shots (e.g. the field). */
    setCameraDistance(m: unknown) {
      if (typeof m !== "number" || !Number.isFinite(m) || m < 1 || m > 120) throw new Error("setCameraDistance(m) takes a number 1..120");
      game.view.camera.distance = m;
      game.view.camera.cut();
      game.loop.advance(0);
    },
    /** Draw one frame without advancing the sim (after view-only debug changes). */
    /** Slow-mo / fast-forward for inspecting moves live (0.05..2, 1 = normal). */
    setTimeScale(scale: unknown) {
      if (typeof scale !== "number" || !Number.isFinite(scale) || scale < 0.05 || scale > 2) throw new Error("setTimeScale(scale) takes a number 0.05..2");
      game.loop.timeScale = scale;
    },
    render() {
      game.loop.advance(0);
    },
    /**
     * The ink outline's drawing (src/view/inkOutline.ts): "ink" = the game's inverted hull, "babylon" = Babylon's
     * own outline as drawn before playtest 2 (it inked layered parts), for before / after comparisons (`npm run perf
     * -- --ab inkhull`). Applies from the next frame (paused: `render()`). No argument: the current one.
     */
    outline(mode?: unknown) {
      if (mode === undefined) return game.stage.ink.mode;
      if (mode !== "ink" && mode !== "babylon") throw new Error('outline(mode?) takes "ink" or "babylon"');
      game.stage.ink.mode = mode;
      return mode;
    },
    /**
     * fps, last frame time, and the draw calls / active meshes of ONE frame: Babylon's draw counter only
     * resets when something calls fetchNewFrame, so it is reset here and one frame is drawn (sim and view
     * state untouched) instead of reading a total that grows since startup.
     */
    perf: () => {
      const scene = game.stage.scene, dc = game.stage.engine._drawCalls;
      dc?.fetchNewFrame();
      scene.render();
      return { fps: Math.round(game.fps), frameMs: Math.round(game.frameMs * 10) / 10, drawCalls: dc?.current ?? null, activeMeshes: scene.getActiveMeshes().length, meshes: scene.meshes.length };
    },
    /**
     * Perf sampling for tools/perf.mjs: perfSample(true) starts recording per-frame timings of the live
     * loop (CPU per phase, frame interval, draw calls, active meshes, GPU frame time when the timer
     * query exists, JS heap); perfSample(false) stops and returns them. Costs nothing while off.
     */
    perfSample(on: unknown, gpuTimer: unknown = true) {
      if (typeof on !== "boolean" || typeof gpuTimer !== "boolean") throw new Error("perfSample(on, gpuTimer?) takes true or false");
      if (on) {
        sampler?.stop();
        sampler = new PerfSampler(game, gpuTimer);
        return { on: true, gpuTimer: sampler.gpuTimer };
      }
      const s = sampler;
      sampler = null;
      return s ? s.stop() : null;
    },
    /** Combo + damage readout (hits, combo damage, last hit, DPS, style points per move). */
    readout(...args: unknown[]) {
      noArgs("readout", args);
      return game.world.readout.snapshot();
    },
    /** Style meter: rank 0..7 (D Dusk .. SSS Sunset Sky Shatter), points, Surge meter. */
    style(...args: unknown[]) {
      noArgs("style", args);
      const s = game.world.style;
      return { rank: s.rank, name: s.name, points: Math.round(s.points * 10) / 10, progress: Math.round(s.progress * 100) / 100, surge: Math.round(game.world.surge.value * 10) / 10 };
    },
    /** Every dummy back at its spawn point with full health, standing. */
    resetDummies(...args: unknown[]) {
      noArgs("resetDummies", args);
      game.world.resetDummies();
      game.loop.advance(0);
      return game.world.snapshot();
    },
    /**
     * Spawn enemies: kind imp | wisp | brute | gunner, count 1..30, optionally around (x, z) (default: 7 m
     * in front of the hero). Returns the snapshot.
     */
    spawn(kind: unknown, count: unknown, x?: unknown, z?: unknown) {
      if (!isEnemyKind(kind)) throw new Error(`kind must be one of ${ENEMY_KINDS.join(", ")}`);
      if (typeof count !== "number" || !Number.isInteger(count) || count < 1 || count > MAX_SPAWN) throw new Error(`count must be an integer 1..${MAX_SPAWN}`);
      let near: { x: number; z: number } | undefined;
      if (x !== undefined || z !== undefined) {
        if (typeof x !== "number" || typeof z !== "number" || !Number.isFinite(x) || !Number.isFinite(z)) throw new Error("spawn(kind, count, x?, z?): x and z must be finite numbers");
        const b = game.world.bounds;
        if (Math.hypot(x, z) > b - 1) throw new Error(`position must be within ${b - 1} m of the scene center`);
        near = { x, z };
      }
      game.world.spawn(kind, count, near);
      game.view.flushRigs(); // tools draw this one frame: every new rig shows at once (live waves build a few per frame)
      game.loop.advance(0);
      return game.world.snapshot();
    },
    /**
     * A whole wave in one go, like a courtyard wave: [[kind, count 1..30, x, z], ...] (at most 10 groups), spawned
     * in the sim WITHOUT drawing a frame, so the next frame of the running loop meets every new enemy at once
     * (tools/perf.mjs --scenario wave measures that frame). Returns the number spawned.
     */
    spawnWave(groups: unknown) {
      if (!Array.isArray(groups) || groups.length < 1 || groups.length > 10) throw new Error("spawnWave([[kind, count, x, z], ...]): 1..10 groups");
      const b = game.world.bounds;
      const checked = groups.map((g) => {
        if (!Array.isArray(g) || g.length !== 4) throw new Error("each group is [kind, count, x, z]");
        const [kind, count, x, z] = g as unknown[];
        if (!isEnemyKind(kind)) throw new Error(`kind must be one of ${ENEMY_KINDS.join(", ")}`);
        if (typeof count !== "number" || !Number.isInteger(count) || count < 1 || count > MAX_SPAWN) throw new Error(`count must be an integer 1..${MAX_SPAWN}`);
        if (typeof x !== "number" || typeof z !== "number" || !Number.isFinite(x) || !Number.isFinite(z) || Math.hypot(x, z) > b - 1) throw new Error(`x, z must be finite and within ${b - 1} m of the scene center`);
        return { kind, count, near: { x, z } };
      });
      let n = 0;
      for (const g of checked) n += game.world.spawn(g.kind, g.count, g.near).length;
      return n;
    },
    /** Enemy rigs: bound to targets, targets still waiting for one (built a few per frame), built for this look. */
    rigStatus(...args: unknown[]) {
      noArgs("rigStatus", args);
      return game.view.rigStatus();
    },
    /** Remove every enemy (and enemy projectile). */
    clearEnemies(...args: unknown[]) {
      noArgs("clearEnemies", args);
      game.world.clearEnemies();
      game.loop.advance(0);
      return game.world.snapshot();
    },
    /** Sandbox reset: dummies back, hero at full HP / MP, item counts refilled. */
    resetSandbox(...args: unknown[]) {
      noArgs("resetSandbox", args);
      game.world.resetSandbox();
      game.loop.advance(0);
      return game.world.snapshot();
    },
    /** Add Trigger Surge meter: bars 1..10 (3 bars are needed to trigger it with F). */
    giveMeter(bars: unknown) {
      if (typeof bars !== "number" || !Number.isInteger(bars) || bars < 1 || bars > 10) throw new Error("giveMeter(bars) takes an integer 1..10");
      game.world.giveMeter(bars);
      return game.world.snapshot();
    },
    /** Equip an ability (AP budget applies), e.g. equip("explosion"). Returns the abilities view. */
    equip(id: unknown) {
      const r = game.world.equipAbility(id);
      if (!r.ok) throw new Error(`equip(${JSON.stringify(id)}): ${r.reason} (known: ${ABILITY_IDS.join(", ")})`);
      return { ...game.world.player.abilities, equipped: [...game.world.player.abilities.equipped] };
    },
    unequip(id: unknown) {
      const r = game.world.unequipAbility(id);
      if (!r.ok) throw new Error(`unequip(${JSON.stringify(id)}): ${r.reason}`);
      return { ...game.world.player.abilities, equipped: [...game.world.player.abilities.equipped] };
    },
    /** Magic deck loadout: 4 slots (slots 1-4 in order), each a unique spell (fire, ice, thunder, heal, gravity, aero, magnet) or null for an empty slot. */
    setSpells(ids: unknown) {
      game.world.setSpellLoadout(ids);
      return [...game.world.player.spellLoadout];
    },
    /** Live enemies per kind (spawn menu). */
    enemyCounts(...args: unknown[]) {
      noArgs("enemyCounts", args);
      return game.world.enemyCounts();
    },
    /** Hitbox view: debugShapes(true / false) switches it; with no argument returns the last step's shapes (null while off). */
    debugShapes(on?: unknown) {
      if (on !== undefined) {
        if (typeof on !== "boolean") throw new Error("debugShapes(on?) takes true or false");
        game.world.setDebugShapes(on);
      }
      return structuredClone(game.world.debugShapes());
    },
    /**
     * Frame data: every table (blade, gauntlets, spells, items, reactions, enemies), or one move by id. An enemy
     * attack also comes as the current Enemy AI difficulty runs it (`asRun`: windup stretched, its telegraph).
     */
    frameData(moveId?: unknown) {
      if (moveId === undefined) return frameTables();
      if (typeof moveId !== "string" || moveId.length > 64) throw new Error("frameData(moveId?) takes a move id string");
      const fd = findFrameData(moveId);
      if (!fd) throw new Error(`unknown move "${moveId}"`);
      const att = ENEMY_ATTACKS.get(moveId);
      if (!att) return fd;
      const run = game.world.tokens.variant(att);
      return { ...fd, tell: att.tell, asRun: { difficulty: game.world.difficulty.ai, ...frameData(run.move), tell: run.tell } };
    },
    /** Hitstop in whole frames 0..MAX_HITSTOP (the settings menu stores ms; see hitstopFramesFromMs). */
    setHitstop(frames: unknown) {
      if (typeof frames !== "number" || !Number.isInteger(frames) || frames < 0 || frames > MAX_HITSTOP) throw new Error(`setHitstop(frames) takes an integer 0..${MAX_HITSTOP}`);
      game.world.setHitstop(frames);
    },
    /**
     * Enemy AI difficulty (the attack director's preset): enemyAi("easy" | "normal" | "hard") sets it for this page
     * (the pause menu shows it; not saved), enemyAi() returns it.
     */
    enemyAi(level?: unknown) {
      if (level !== undefined) {
        if (!isDifficulty(level)) throw new Error(`enemyAi(level?): one of ${DIFFICULTIES.join(", ")}`);
        game.world.setDifficulty({ ai: level });
        game.pinned.pin(game.view.settings, "aiDifficulty", level); // this page only: never saved
      }
      return game.world.difficulty.ai;
    },
    /** Damage difficulty (damage the hero takes): damage("easy" | "normal" | "hard") sets it for this page, damage() returns it. */
    damage(level?: unknown) {
      if (level !== undefined) {
        if (!isDifficulty(level)) throw new Error(`damage(level?): one of ${DIFFICULTIES.join(", ")}`);
        game.world.setDifficulty({ damage: level });
        game.pinned.pin(game.view.settings, "damageDifficulty", level);
      }
      return game.world.difficulty.damage;
    },
    /** Enemy AI on / off (off: they stand still but still react to hits). */
    setAi(on: unknown) {
      if (typeof on !== "boolean") throw new Error("setAi(on) takes true or false");
      game.world.setAi(on);
      return game.world.snapshot();
    },
    /** Melee weapon in hand (screens / console): weapon("blade" | "gauntlets" | "scythe" ...), like pressing Q until it comes up. */
    weapon(w: unknown) {
      const set = MELEE.find((s) => s.weapon === w);
      if (!set) throw new Error(`weapon(w): one of ${MELEE.map((s) => s.weapon).join(", ")}`);
      if (game.world.player.fighter.swap(set)) game.world.emit({ type: "weaponSwap", weapon: set.weapon });
      game.loop.advance(0);
      return { weapon: set.weapon };
    },
    /** Teleport the hero (feet on the floor) for deterministic setups: x, z inside the arena, yaw in radians. */
    /** Melee weapon in hand (blade / gauntlets / whip ...), as a Q swap would (the running move plays on). */
    setWeapon(w: unknown) {
      const set = MELEE.find((m) => m.weapon === w);
      if (!set) throw new Error(`setWeapon: one of ${MELEE.map((m) => m.weapon).join(", ")}`);
      game.world.player.fighter.swap(set);
      return { weapon: set.weapon };
    },
    /** Field (round 11): every courtyard's state, wave part and seal shut values (0 open .. 1 shut). */
    zones: () => game.world.zones.snapshot(),
    /**
     * Knocks enemy `id` away at (vx, vy, vz) m/s, as a knockback hit (no damage): captures use it to slam a
     * body into a wall or a zone seal. Speeds are clamped to +-40 m/s.
     */
    knock(id: unknown, vx: unknown, vy: unknown, vz: unknown) {
      if (typeof id !== "number" || ![vx, vy, vz].every((v) => typeof v === "number" && Number.isFinite(v))) throw new Error("knock(id, vx, vy, vz) takes an enemy id and finite speeds");
      const e = game.world.enemyById(id);
      if (!e || !e.alive) throw new Error(`no living enemy ${id}`);
      const c = (v: unknown) => Math.max(-40, Math.min(40, v as number));
      const push = { x: c(vx), y: c(vy), z: c(vz) };
      const l = Math.hypot(push.x, push.z) || 1;
      e.body.applyHit({ damage: 0, reaction: "knockback", push, dir: { x: push.x / l, y: 0, z: push.z / l }, stun: 40, style: 0, heavy: true, blocked: false }, game.world.frame);
      game.loop.advance(0);
      return game.world.snapshot();
    },
    placePlayer(x: unknown, z: unknown, yaw: unknown = 0) {
      if (typeof x !== "number" || typeof z !== "number" || typeof yaw !== "number" || ![x, z, yaw].every(Number.isFinite)) throw new Error("placePlayer(x, z, yaw?) takes finite numbers");
      const b = game.world.bounds;
      if (Math.hypot(x, z) > b - 1) throw new Error(`position must be within ${b - 1} m of the scene center`);
      game.world.player.place(new Vector3(x, game.world.groundY(x, z), z), yaw);
      game.view.camera.cut();
      game.loop.advance(0);
      return game.world.snapshot();
    },
    /**
     * Switches to another scene (arena | field) in the page, like the pause menu's Scene row: a promise of
     * { scene, switched, ms, error? } that settles once the new scene is in view. With no argument, returns the
     * current scene kind (see also `__game.scene` for the live Babylon Scene object).
     */
    gotoScene(name?: unknown) {
      if (name === undefined) return game.world.sceneKind;
      if (!(SCENE_KINDS as readonly unknown[]).includes(name)) throw new Error(`gotoScene(name?) takes one of ${SCENE_KINDS.join(", ")}`);
      return game.switchScene(name as SceneKind);
    },
  };
  (window as unknown as { __game: typeof api }).__game = Object.assign(api, extras);
}

let sampler: PerfSampler | null = null;

/** At most 2 minutes of 60 Hz samples per run: a forgotten sampler cannot grow without bound. */
const MAX_SAMPLES = 60 * 120;
const SAMPLE_KEYS = ["cpu", "interval", "steps", "stepMs", "view", "audio", "hud", "misc", "scene", "draws", "active", "evalMs", "rttMs", "drawMs", "heapMB"] as const;
type SampleKey = (typeof SAMPLE_KEYS)[number];

/**
 * Records one row per browser frame while attached as `game.probe`. Babylon's own instrumentation
 * (render-target time, active-mesh evaluation, GPU timer query) is created on start and disposed on stop.
 */
class PerfSampler implements FrameProbe {
  private readonly rows: Record<SampleKey, number[]>;
  private readonly gpu: number[] = [];
  private readonly sceneInst: SceneInstrumentation;
  private readonly engineInst: EngineInstrumentation | null;
  private lastGpuCount = 0;
  private lastStart = -1;
  private steps = 0;
  private stepMs = 0;
  private phases = [0, 0, 0, 0, 0];
  private truncated = false;
  readonly gpuTimer: boolean;

  constructor(private readonly game: Game, gpuTimer: boolean) {
    this.rows = Object.fromEntries(SAMPLE_KEYS.map((k) => [k, [] as number[]])) as Record<SampleKey, number[]>;
    const scene = game.stage.scene, engine = game.stage.engine;
    this.sceneInst = new SceneInstrumentation(scene);
    this.sceneInst.captureActiveMeshesEvaluationTime = true;
    this.sceneInst.captureRenderTargetsRenderTime = true;
    this.sceneInst.captureRenderTime = true;
    this.gpuTimer = gpuTimer && !!engine.getCaps().timerQuery;
    this.engineInst = this.gpuTimer ? new EngineInstrumentation(engine) : null;
    if (this.engineInst) {
      this.engineInst.captureGPUFrameTime = true;
      this.lastGpuCount = this.engineInst.gpuFrameTimeCounter.count;
    }
    engine._drawCalls?.fetchNewFrame();
    game.probe = this;
  }

  step(ms: number): void {
    this.steps++;
    this.stepMs += ms;
  }

  render(view: number, audio: number, hud: number, misc: number, scene: number): void {
    const p = this.phases;
    p[0] = view; p[1] = audio; p[2] = hud; p[3] = misc; p[4] = scene;
  }

  frame(start: number, ms: number): void {
    const r = this.rows, engine = this.game.stage.engine, dc = engine._drawCalls;
    if (r.cpu.length >= MAX_SAMPLES) {
      this.truncated = true;
      return;
    }
    const round = (v: number) => Math.round(v * 1000) / 1000;
    const p = this.phases;
    r.cpu.push(round(ms));
    r.interval.push(this.lastStart < 0 ? 0 : round(start - this.lastStart));
    r.steps.push(this.steps);
    r.stepMs.push(round(this.stepMs));
    r.view.push(round(p[0]!)); r.audio.push(round(p[1]!)); r.hud.push(round(p[2]!)); r.misc.push(round(p[3]!)); r.scene.push(round(p[4]!));
    r.draws.push(dc?.current ?? -1);
    r.active.push(this.game.stage.scene.getActiveMeshes().length);
    const si = this.sceneInst;
    r.evalMs.push(round(si.activeMeshesEvaluationTimeCounter.current));
    r.rttMs.push(round(si.renderTargetsRenderTimeCounter.current));
    r.drawMs.push(round(si.renderTimeCounter.current));
    const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
    r.heapMB.push(mem ? round(mem.usedJSHeapSize / 1048576) : -1);
    const g = this.engineInst?.gpuFrameTimeCounter;
    if (g && g.count !== this.lastGpuCount) {
      this.lastGpuCount = g.count;
      this.gpu.push(round(g.current * 1e-6)); // ns -> ms
    }
    dc?.fetchNewFrame();
    this.lastStart = start;
    this.steps = 0;
    this.stepMs = 0;
    p.fill(0);
  }

  /** Stops recording and lets go of the scene (its instrumentation would hold a disposed scene); the rows so far stay. */
  detach(): void {
    if (this.game.probe !== this) return;
    this.game.probe = null;
    this.sceneInst.dispose();
    if (this.engineInst) {
      this.engineInst.captureGPUFrameTime = false;
      this.engineInst.dispose();
    }
  }

  /** The scene goes away under the sampler (scene switch): what it has is all there will be. */
  sceneGone(): void {
    this.truncated = true;
    this.detach();
  }

  stop(): Record<string, unknown> {
    this.detach();
    return { ...this.rows, gpu: this.gpu, gpuTimer: this.gpuTimer, truncated: this.truncated };
  }
}
