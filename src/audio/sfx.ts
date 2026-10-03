import { Rng } from "../core/rng";
import { LOOPS, type LoopName, type LoopRig } from "./loops";
import { RECIPES } from "./recipes";
import { spatialize, type Vec3 } from "./spatial";
import { SynthLib, type Voice } from "./synth";

export type SfxName =
  | "swing" | "swingHeavy" | "hit" | "hitHeavy" | "hitBlunt" | "launch" | "slam"
  | "guard" | "perfectGuard" | "guardBreak" | "shot" | "chargeReady"
  | "fire" | "ice" | "thunder" | "heal" | "item" | "jump" | "land"
  | "rankUp" | "surgeOn" | "surgeOff" | "enemyDeath" | "playerHurt" | "enemyTell"
  | "lockOn" | "lockOff" | "swap" | "deckOpen" | "deckMove" | "confirm" | "deny" | "reactionPrompt"
  | "heartbeat" | "gravity" | "airJump" | "rush" | "dodge" | "perfectDodge" | "reflect" | "lockSwitch" | "explosion" | "burst"
  | "aero" | "magnet" | "magnetTick"
  /** Round 9 guns: shotgun boom, rocket launch whoosh + splash detonation, spread burst. */
  | "shotgunBlast" | "rocketLaunch" | "rocketExplosion" | "spreadBurst"
  /** Round 9 whip: the crack of a lash (its swing), a lash landing, the line catching (pull / reel). */
  | "whipCrack" | "whipHit" | "whipReel"
  /** Round 9 grapple: a body hurled up (sky toss), a body driven into the floor (piledriver, ground slam). */
  | "toss" | "grappleSlam"
  /** Round 9 scythe: the long reaping whoosh, the slicing hit, the hook yank. */
  | "reapSwing" | "reapHit" | "hookYank"
  /** Running sounds: a footstep per surface (audio/footsteps.ts picks one per sim footstep event). */
  | "stepStone" | "stepEarth" | "stepMetal";

export interface PlayOpts {
  /** World position; omitted = centred UI sound with no distance falloff. */
  pos?: Vec3;
  /** Semitones, -24..24. */
  pitch?: number;
  /** 0..2. */
  gain?: number;
  /** rankUp only: style rank 1..7 raises the pitch. */
  rank?: number;
  /** 0..1 (default 0.5): per-play colour for recipes that use it (footsteps: brightness, heel-to-toe gap). */
  tone?: number;
}

/** RECIPES is a Record over SfxName, so the compiler keeps this list complete. */
export const SFX_NAMES: readonly SfxName[] = Object.freeze(Object.keys(RECIPES) as SfxName[]);

/** Scheduling lead so envelopes start on time instead of already in progress. */
const LOOKAHEAD = 0.004;
const MAX_PER_NAME = 3;
const MAX_VOICES = 24;
/** Level an older copy drops to when the same sound retriggers. */
const DUCK = 0.5;
/**
 * Chrome's compressors add automatic makeup gain (~+4 dB for these two). With this trim in front the
 * chain measures (200 Hz sine, static): -0.6 dB and linear up to -6 dBFS in, ~1 dB of reduction at
 * 0 dBFS in, ceiling ~-1.3 dBFS. Recipes are levelled so one sound peaks at or under -3 dBFS and
 * passes untouched; only stacks get squeezed. Fast transients overshoot; the soft clipper takes it.
 */
const TRIM = 0.6;

interface Graph {
  ctx: BaseAudioContext;
  lib: SynthLib;
  /** Sfx volume; every voice and the reverb return land here. */
  input: GainNode;
  reverb: ConvolverNode;
  master: GainNode;
}

interface Live {
  name: SfxName;
  v: Voice;
  level: number;
}

/** A running loop (Sfx.loop): its rig, output gain and pan, the target it glides to, when it stops (0 = playing). */
interface LiveLoop {
  rig: LoopRig;
  out: GainNode;
  pan: StereoPannerNode;
  target: number;
  drive: number;
  stopAt: number;
  nodes: AudioNode[];
}

/** Gain / pan / steering changes smaller than this are not rescheduled (a loop is steered every render). */
const LOOP_EPS = 0.004;
/** A faded loop stops this many of its release time constants after the fade began (~-60 dB). */
const LOOP_TAIL = 7;

function isOffline(ctx: BaseAudioContext): ctx is OfflineAudioContext {
  return "startRendering" in ctx;
}

function num(x: number | undefined, min: number, max: number, fallback: number): number {
  return x === undefined || !Number.isFinite(x) ? fallback : Math.min(max, Math.max(min, x));
}

function finiteVec(p: Vec3 | undefined): p is Vec3 {
  return p !== undefined && Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z);
}

/** The page has had a user gesture, so a new AudioContext may start without one. */
function hasUserActivation(): boolean {
  return typeof navigator !== "undefined" && navigator.userActivation?.hasBeenActive === true;
}

/**
 * Synthesised sound effects: every sound is built from oscillators, noise, filters and envelopes
 * at play time (see recipes.ts), so there are no files to load.
 *
 * Signal flow: voice -> [pan] -> sfx volume -> trim -> glue compressor -> limiter -> soft clipper ->
 * master volume, with a per-recipe send into a generated-impulse reverb that returns into the sfx volume.
 * Master volume sits after the dynamics so turning it down never changes how hits compress.
 *
 * Voices are capped per sound and in total (the oldest is faded out and stopped), and a percussive
 * sound ducks its own older copies, so a flurry of hits stays a row of distinct transients.
 */
export class Sfx {
  private graph: Graph | null = null;
  private readonly rng: Rng;
  private readonly live: Live[] = [];
  private readonly loops = new Map<LoopName, LiveLoop>();
  /** Audio nodes created by voices and loops and not yet released (stats(); a leak shows as growth). */
  private nodeCount = 0;
  private masterVol = 1;
  private sfxVol = 1;
  private ear: Vec3 = { x: 0, y: 0, z: 0 };
  private yaw = 0;
  /** Scratch for loop(): it runs every render. */
  private readonly spot = { pan: 0, gain: 1 };

  /** Without a context one is created on unlock(); an OfflineAudioContext renders deterministically. */
  constructor(ctx?: BaseAudioContext, private readonly seed = 1) {
    this.rng = new Rng(seed);
    if (ctx) this.graph = this.build(ctx);
  }

  /**
   * Call from a user gesture: browsers start audio suspended until one. Chrome's compressors also
   * attenuate their first ~0.15 s, so a sound played in the same instant as the first unlock is quieter.
   */
  unlock(): void {
    if (!this.graph) {
      if (typeof AudioContext === "undefined") return;
      this.graph = this.build(new AudioContext({ latencyHint: "interactive" }));
    }
    const ctx = this.graph.ctx;
    if (!isOffline(ctx) && ctx.state === "suspended") {
      (ctx as AudioContext).resume().catch((e: unknown) => console.warn(`[sfx] resume failed: ${String(e)}`));
    }
  }

  setVolume(master: number, sfx: number): void {
    this.masterVol = num(master, 0, 1, this.masterVol);
    this.sfxVol = num(sfx, 0, 1, this.sfxVol);
    const g = this.graph;
    if (!g) return;
    g.master.gain.setTargetAtTime(this.masterVol, g.ctx.currentTime, 0.02);
    g.input.gain.setTargetAtTime(this.sfxVol, g.ctx.currentTime, 0.02);
  }

  /** Camera position and yaw (0 = facing +z, positive = turning right). Applies to sounds started after. */
  setListener(pos: Vec3, yaw: number): void {
    if (!finiteVec(pos) || !Number.isFinite(yaw)) return;
    this.ear = { x: pos.x, y: pos.y, z: pos.z };
    this.yaw = yaw;
  }

  play(name: SfxName, opts: PlayOpts = {}): void {
    if (!Object.hasOwn(RECIPES, name)) {
      if (import.meta.env.DEV) throw new Error(`[sfx] unknown sound "${String(name)}"`);
      return;
    }
    if (!this.graph && hasUserActivation()) this.unlock();
    const g = this.graph;
    if (!g) return;
    const ctx = g.ctx;
    // A suspended live context would queue these and fire them all at once on resume.
    if (!isOffline(ctx) && ctx.state !== "running") return;
    const recipe = RECIPES[name];
    const now = ctx.currentTime;
    const t = now + LOOKAHEAD;
    this.admit(name, t, now);

    const semis = num(opts.pitch, -24, 24, 0) + this.rng.range(-recipe.jitter, recipe.jitter);
    let level = num(opts.gain, 0, 2, 1) * recipe.level;
    if (recipe.jitter > 0) level *= 10 ** (this.rng.range(-0.6, 0.6) / 20);

    const out = ctx.createGain();
    const nodes: AudioNode[] = [out];
    let tail: AudioNode = out;
    if (finiteVec(opts.pos)) {
      const s = spatialize(opts.pos, this.ear, this.yaw);
      level *= s.gain;
      const pan = ctx.createStereoPanner();
      pan.pan.value = s.pan;
      out.connect(pan);
      nodes.push(pan);
      tail = pan;
    }
    out.gain.value = level;
    tail.connect(g.input);
    if (recipe.wet > 0) {
      const send = ctx.createGain();
      send.gain.value = recipe.wet;
      tail.connect(send).connect(g.reverb);
      nodes.push(send);
    }

    if (recipe.duck) {
      for (const l of this.live) {
        if (l.name !== name) continue;
        l.level *= DUCK;
        l.v.bus.gain.setTargetAtTime(l.level, t, 0.006);
      }
    }

    const v: Voice = { ctx, lib: g.lib, rng: this.rng, t, p: 2 ** (semis / 12), bus: out, end: t, sources: [], nodes };
    recipe.play(v, Math.round(num(opts.rank, 1, 7, 1)), num(opts.tone, 0, 1, 0.5));
    this.live.push({ name, v, level });
    this.nodeCount += v.nodes.length;

    let pending = v.sources.length;
    const done = (): void => {
      if (--pending > 0) return;
      for (const n of v.nodes) n.disconnect();
      this.nodeCount -= v.nodes.length;
    };
    for (const s of v.sources) s.node.onended = done;
  }

  /**
   * A continuous sound that follows a state (glide wind, Quick Run wind; audio/loops.ts): call every render
   * with the wanted level (0..1; 0 fades it out), a drive (0..1, e.g. speed: filters and flutter) and where
   * it is. Level, pan and drive glide on time constants (`attack` rising, `release` falling, seconds), so a
   * start, a stop or a change never clicks. A loop faded to silence stops and releases all its nodes.
   */
  loop(name: LoopName, level: number, drive = 0, opts: { pos?: Vec3; attack?: number; release?: number } = {}): void {
    if (!Object.hasOwn(LOOPS, name)) {
      if (import.meta.env.DEV) throw new Error(`[sfx] unknown loop "${String(name)}"`);
      return;
    }
    const want = num(level, 0, 1, 0);
    if (!this.graph && want > 0 && hasUserActivation()) this.unlock();
    const g = this.graph;
    if (!g) return;
    const ctx = g.ctx;
    if (!isOffline(ctx) && ctx.state !== "running") return;
    const now = ctx.currentTime;
    let l = this.loops.get(name);
    if (!l) {
      if (want <= 0) return;
      l = this.startLoop(name, g);
    }
    let gain = want * LOOPS[name].level;
    let pan = 0;
    if (finiteVec(opts.pos)) {
      const s = spatialize(opts.pos, this.ear, this.yaw, this.spot);
      gain *= s.gain;
      pan = s.pan;
    }
    const d = num(drive, 0, 1, 0);
    if (Math.abs(gain - l.target) > LOOP_EPS || (gain === 0) !== (l.target === 0)) {
      const tau = gain > l.target ? num(opts.attack, 0.005, 2, 0.1) : num(opts.release, 0.005, 2, 0.15);
      l.out.gain.setTargetAtTime(gain, now, tau);
      l.target = gain;
      l.stopAt = gain > 0 ? 0 : now + tau * LOOP_TAIL;
    }
    if (Math.abs(pan - l.pan.pan.value) > 0.02) l.pan.pan.setTargetAtTime(pan, now, 0.05);
    if (Math.abs(d - l.drive) > LOOP_EPS) {
      l.rig.steer(d, now);
      l.drive = d;
    }
    if (l.stopAt > 0 && now >= l.stopAt) this.endLoop(name, l, now);
  }

  /**
   * Fades every running loop out over `fade` s and releases it. Loops are steered from the render loop, which
   * stops while the tab is hidden (silenceLoopsWhenHidden calls this); the next loop() call with a level starts
   * a fresh one with its fade-in.
   */
  stopLoops(fade = 0.1): void {
    const g = this.graph;
    if (!g) return;
    const now = g.ctx.currentTime;
    for (const [name, l] of this.loops) this.endLoop(name, l, now, num(fade, 0.005, 2, 0.1));
  }

  /** Live one-shot voices, running loops and audio nodes not yet released (debug readout, leak checks). */
  stats(): { voices: number; loops: number; nodes: number } {
    const now = this.graph?.ctx.currentTime ?? 0;
    return { voices: this.live.filter((l) => l.v.end > now).length, loops: this.loops.size, nodes: this.nodeCount };
  }

  private startLoop(name: LoopName, g: Graph): LiveLoop {
    const ctx = g.ctx, recipe = LOOPS[name];
    const out = new GainNode(ctx, { gain: 0 });
    const pan = new StereoPannerNode(ctx, { pan: 0 });
    out.connect(pan).connect(g.input);
    const nodes: AudioNode[] = [out, pan];
    if (recipe.wet > 0) {
      const send = new GainNode(ctx, { gain: recipe.wet });
      pan.connect(send).connect(g.reverb);
      nodes.push(send);
    }
    const rig = recipe.build(ctx, g.lib, this.rng, out);
    nodes.push(...rig.nodes);
    rig.steer(0, ctx.currentTime);
    const l: LiveLoop = { rig, out, pan, target: 0, drive: 0, stopAt: 0, nodes };
    this.loops.set(name, l);
    this.nodeCount += nodes.length;
    return l;
  }

  /** Ends a loop: a linear ramp to zero over `fade` s (20 ms once it is near silent), stop its sources, release every node when they end. */
  private endLoop(name: LoopName, l: LiveLoop, now: number, fade = 0.02): void {
    this.loops.delete(name);
    l.out.gain.cancelScheduledValues(now);
    l.out.gain.setValueAtTime(l.out.gain.value, now);
    l.out.gain.linearRampToValueAtTime(0, now + fade);
    let pending = l.rig.sources.length;
    const done = (): void => {
      if (--pending > 0) return;
      for (const n of l.nodes) n.disconnect();
      this.nodeCount -= l.nodes.length;
    };
    for (const s of l.rig.sources) {
      s.onended = done;
      s.stop(now + fade + 0.01);
    }
  }

  /** Drops finished voices from the live list, then steals the oldest until the new one fits. */
  private admit(name: SfxName, t: number, now: number): void {
    let n = 0;
    for (const l of this.live) if (l.v.end > now) this.live[n++] = l;
    this.live.length = n;
    const count = (only: SfxName | null): number => this.live.reduce((c, l) => c + (only === null || l.name === only ? 1 : 0), 0);
    const cap = RECIPES[name].maxVoices ?? MAX_PER_NAME;
    while (count(name) >= cap) this.steal(this.live.findIndex((l) => l.name === name), t);
    while (this.live.length >= MAX_VOICES) this.steal(0, t);
  }

  /** Fades a voice out over a few ms (no click) and stops its sources right after. */
  private steal(index: number, t: number): void {
    const [l] = this.live.splice(index, 1);
    if (!l) return;
    const gain = l.v.bus.gain;
    gain.cancelScheduledValues(t);
    gain.setTargetAtTime(0, t, 0.005);
    const stop = t + 0.04;
    for (const s of l.v.sources) {
      if (s.end <= stop) continue;
      s.node.stop(stop);
      s.end = stop;
    }
  }

  private build(ctx: BaseAudioContext): Graph {
    const lib = new SynthLib(ctx, this.seed);
    const input = new GainNode(ctx, { gain: this.sfxVol });
    const reverb = new ConvolverNode(ctx, { disableNormalization: true });
    reverb.buffer = lib.impulse;
    reverb.connect(input);
    const glue = new DynamicsCompressorNode(ctx, { threshold: -8, knee: 6, ratio: 2, attack: 0.005, release: 0.15 });
    const limiter = new DynamicsCompressorNode(ctx, { threshold: -4, knee: 0, ratio: 20, attack: 0, release: 0.06 });
    const trim = new GainNode(ctx, { gain: TRIM });
    const clipIn = new GainNode(ctx, { gain: 0.5 });
    const clip = new WaveShaperNode(ctx, { curve: lib.clip, oversample: "none" });
    const master = new GainNode(ctx, { gain: this.masterVol });
    input.connect(trim).connect(glue).connect(limiter).connect(clipIn).connect(clip).connect(master).connect(ctx.destination);
    return { ctx, lib, input, reverb, master };
  }
}
