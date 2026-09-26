import { Rng } from "../core/rng";
import { RECIPES } from "./recipes";
import { spatialize, type Vec3 } from "./spatial";
import { SynthLib, type Voice } from "./synth";

export type SfxName =
  | "swing" | "swingHeavy" | "hit" | "hitHeavy" | "hitBlunt" | "launch" | "slam"
  | "guard" | "perfectGuard" | "guardBreak" | "shot" | "chargeReady"
  | "fire" | "ice" | "thunder" | "heal" | "item" | "jump" | "land"
  | "rankUp" | "rankDown" | "surgeOn" | "surgeOff" | "enemyDeath" | "playerHurt" | "enemyTell"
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
  | "reapSwing" | "reapHit" | "hookYank";

export interface PlayOpts {
  /** World position; omitted = centred UI sound with no distance falloff. */
  pos?: Vec3;
  /** Semitones, -24..24. */
  pitch?: number;
  /** 0..2. */
  gain?: number;
  /** rankUp only: style rank 1..7 raises the pitch. */
  rank?: number;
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
  private masterVol = 1;
  private sfxVol = 1;
  private ear: Vec3 = { x: 0, y: 0, z: 0 };
  private yaw = 0;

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
    recipe.play(v, Math.round(num(opts.rank, 1, 7, 1)));
    this.live.push({ name, v, level });

    let pending = v.sources.length;
    const done = (): void => {
      if (--pending > 0) return;
      for (const n of v.nodes) n.disconnect();
    };
    for (const s of v.sources) s.node.onended = done;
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
