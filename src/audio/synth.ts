import { Rng } from "../core/rng";

export type NoiseColor = "white" | "pink" | "brown" | "crackle";

/** [seconds after the element starts, value][]; ramps between points are exponential (values > 0). */
export type Path = readonly (readonly [number, number])[];

/** Linear attack to `peak`, optional hold, then an exponential fall to -60 dB over `d` seconds. */
export interface Env {
  /** Delay after the voice starts, seconds. */
  at?: number;
  a: number;
  h?: number;
  d: number;
  peak: number;
}

export interface Source {
  node: AudioScheduledSourceNode;
  end: number;
}

/** One playing sound. Recipes add sources and nodes that all end up in `bus`. */
export interface Voice {
  readonly ctx: BaseAudioContext;
  readonly lib: SynthLib;
  readonly rng: Rng;
  /** Start time on the context clock. */
  readonly t: number;
  /** Frequency ratio: the pitch option plus per-play jitter. Scales oscillators and filters alike. */
  readonly p: number;
  readonly bus: GainNode;
  end: number;
  readonly sources: Source[];
  readonly nodes: AudioNode[];
}

const NOISE_SECONDS = 2;
const NOISE_RMS = 0.35;
const REVERB_SECONDS = 1.6;
/** Decay to -60 dB: a stone plaza at dusk, open above, walls around. */
const REVERB_RT60 = 1.25;

/** Material built once per context: noise loops, distortion curves, the reverb impulse, the clipper. */
export class SynthLib {
  readonly noise: Readonly<Record<NoiseColor, AudioBuffer>>;
  readonly impulse: AudioBuffer;
  readonly clip = clipCurve();
  private readonly curves = new Map<number, Float32Array<ArrayBuffer>>();

  constructor(ctx: BaseAudioContext, seed: number) {
    const rng = new Rng(seed ^ 0x5f3759df);
    const sr = ctx.sampleRate;
    this.noise = {
      white: loopBuffer(ctx, (o) => { for (let i = 0; i < o.length; i++) o[i] = rng.range(-1, 1); }),
      pink: loopBuffer(ctx, (o) => pink(o, rng)),
      brown: loopBuffer(ctx, (o) => brown(o, rng)),
      crackle: loopBuffer(ctx, (o) => crackle(o, sr, rng), "peak"),
    };
    this.impulse = impulse(ctx, rng);
  }

  /** tanh saturation with drive k, normalised so full scale in stays full scale out. */
  curve(k: number): Float32Array<ArrayBuffer> {
    let c = this.curves.get(k);
    if (!c) {
      c = new Float32Array(1025);
      const norm = Math.tanh(k);
      for (let i = 0; i < c.length; i++) c[i] = Math.tanh(k * ((i / 512) - 1)) / norm;
      this.curves.set(k, c);
    }
    return c;
  }
}

function nyquistCap(v: Voice): number {
  return v.ctx.sampleRate * 0.45;
}

function setPath(param: AudioParam, t0: number, f: number | Path, scale: number, cap: number): void {
  if (typeof f === "number") {
    param.setValueAtTime(Math.min(f * scale, cap), t0);
    return;
  }
  for (const [i, [dt, x]] of f.entries()) {
    const value = Math.min(x * scale, cap);
    if (i === 0) param.setValueAtTime(value, t0 + dt);
    else param.exponentialRampToValueAtTime(value, t0 + dt);
  }
}

function applyEnv(v: Voice, g: AudioParam, e: Env): { t0: number; end: number } {
  const t0 = v.t + (e.at ?? 0);
  const top = t0 + Math.max(e.a, 0.0005);
  const fall = top + (e.h ?? 0);
  const end = fall + e.d;
  g.setValueAtTime(0, t0);
  g.linearRampToValueAtTime(e.peak, top);
  if (e.h) g.setValueAtTime(e.peak, fall);
  g.exponentialRampToValueAtTime(e.peak * 1e-3, end);
  g.linearRampToValueAtTime(0, end + 0.005);
  return { t0, end: end + 0.005 };
}

function run(v: Voice, node: AudioScheduledSourceNode, t0: number, end: number, offset?: number): void {
  if (offset === undefined) node.start(t0);
  else (node as AudioBufferSourceNode).start(t0, offset);
  node.stop(end);
  v.sources.push({ node, end });
  v.nodes.push(node);
  if (end > v.end) v.end = end;
}

export interface ToneSpec extends Env {
  type?: OscillatorType;
  f: number | Path;
  cents?: number;
  to?: AudioNode;
}

export function tone(v: Voice, s: ToneSpec): void {
  const o = v.ctx.createOscillator();
  o.type = s.type ?? "sine";
  if (s.cents) o.detune.value = s.cents;
  const g = v.ctx.createGain();
  const { t0, end } = applyEnv(v, g.gain, s);
  setPath(o.frequency, t0, s.f, v.p, nyquistCap(v));
  o.connect(g).connect(s.to ?? v.bus);
  v.nodes.push(g);
  run(v, o, t0, end);
}

export interface NoiseSpec extends Env {
  color?: NoiseColor;
  filter?: BiquadFilterType;
  f?: number | Path;
  /** Bandpass: quality factor. Lowpass/highpass: resonance in dB (Web Audio's convention). */
  q?: number;
  to?: AudioNode;
}

export function noise(v: Voice, s: NoiseSpec): void {
  const src = v.ctx.createBufferSource();
  const buf = v.lib.noise[s.color ?? "white"];
  src.buffer = buf;
  src.loop = true;
  const g = v.ctx.createGain();
  const { t0, end } = applyEnv(v, g.gain, s);
  if (s.filter) {
    const f = v.ctx.createBiquadFilter();
    f.type = s.filter;
    if (s.q !== undefined) f.Q.value = s.q;
    setPath(f.frequency, t0, s.f ?? 1000, v.p, nyquistCap(v));
    src.connect(f).connect(g);
    v.nodes.push(f);
  } else {
    src.connect(g);
  }
  g.connect(s.to ?? v.bus);
  v.nodes.push(g);
  run(v, src, t0, end, v.rng.range(0, buf.duration));
}

export interface RingSpec {
  at?: number;
  f: number;
  /** Partial frequency ratios. Inharmonic sets read as metal; higher partials die faster. */
  ratios: readonly number[];
  d: number;
  peak: number;
  /** Frequency ratio reached at the end of the decay (bent or breaking metal). */
  bend?: number;
  to?: AudioNode;
}

/** Partials start 0.7 ms apart: inaudible, but in-phase starts would stack every peak on the attack. */
export function ring(v: Voice, s: RingSpec): void {
  s.ratios.forEach((r, i) => {
    const f = s.f * r;
    tone(v, {
      at: (s.at ?? 0) + i * 0.0007,
      f: s.bend ? [[0, f], [s.d, f * s.bend]] : f,
      a: 0.0008,
      d: s.d / (1 + 0.6 * i),
      peak: s.peak / (1 + 0.5 * i),
      to: s.to,
    });
  });
}

export interface FmSpec extends Env {
  f: number;
  /** Modulator frequency / carrier frequency. Integer ratios sound tonal, 3.5 or 1.41 glassy. */
  ratio: number;
  /** Modulation index at the attack; it falls to a tenth over the decay so notes mellow out. */
  index: number;
  to?: AudioNode;
}

export function fm(v: Voice, s: FmSpec): void {
  const car = v.ctx.createOscillator();
  const mod = v.ctx.createOscillator();
  const depth = v.ctx.createGain();
  const g = v.ctx.createGain();
  const { t0, end } = applyEnv(v, g.gain, s);
  const fc = Math.min(s.f * v.p, nyquistCap(v));
  const fmod = Math.min(fc * s.ratio, nyquistCap(v));
  car.frequency.setValueAtTime(fc, t0);
  mod.frequency.setValueAtTime(fmod, t0);
  depth.gain.setValueAtTime(s.index * fmod, t0);
  depth.gain.exponentialRampToValueAtTime(s.index * fmod * 0.1, end);
  mod.connect(depth).connect(car.frequency);
  car.connect(g).connect(s.to ?? v.bus);
  v.nodes.push(depth, g);
  run(v, car, t0, end);
  run(v, mod, t0, end);
}

/** Saturation stage feeding `to`; connect sources into the returned node. */
export function drive(v: Voice, k: number, to: AudioNode = v.bus): WaveShaperNode {
  const s = v.ctx.createWaveShaper();
  s.curve = v.lib.curve(k);
  s.oversample = "2x";
  s.connect(to);
  v.nodes.push(s);
  return s;
}

/** Fixed gain stage feeding `to`: scales a layer after saturation, which pins its level. */
export function amp(v: Voice, gain: number, to: AudioNode = v.bus): GainNode {
  const g = v.ctx.createGain();
  g.gain.value = gain;
  g.connect(to);
  v.nodes.push(g);
  return g;
}

/** Filter stage feeding `to`; its frequency path starts with the voice. */
export function filter(v: Voice, type: BiquadFilterType, f: number | Path, q = 1, to: AudioNode = v.bus): BiquadFilterNode {
  const n = v.ctx.createBiquadFilter();
  n.type = type;
  n.Q.value = q;
  setPath(n.frequency, v.t, f, v.p, nyquistCap(v));
  n.connect(to);
  v.nodes.push(n);
  return n;
}

/**
 * Mono loop of NOISE_SECONDS. The generator writes 50 ms extra that is crossfaded into the head,
 * so looping (random start offsets wrap around) never clicks. Steady noises share one RMS; sparse
 * pops are peak-normalised instead, or their crest factor would put single pops far above the rest.
 */
function loopBuffer(ctx: BaseAudioContext, fill: (out: Float32Array<ArrayBuffer>) => void, norm: "rms" | "peak" = "rms"): AudioBuffer {
  const sr = ctx.sampleRate;
  const n = Math.round(sr * NOISE_SECONDS);
  const x = Math.round(sr * 0.05);
  const raw = new Float32Array(n + x);
  fill(raw);
  for (let i = 0; i < x; i++) {
    const w = i / x;
    raw[i] = raw[i]! * w + raw[n + i]! * (1 - w);
  }
  let ss = 0;
  let peak = 0;
  for (let i = 0; i < n; i++) {
    ss += raw[i]! ** 2;
    peak = Math.max(peak, Math.abs(raw[i]!));
  }
  const scale = norm === "rms" ? NOISE_RMS / Math.sqrt(ss / n || 1) : 1 / (peak || 1);
  const buf = ctx.createBuffer(1, n, sr);
  const out = buf.getChannelData(0);
  for (let i = 0; i < n; i++) out[i] = raw[i]! * scale;
  return buf;
}

/** Paul Kellet's refined pink filter: -3 dB/octave, softer and fuller than white. */
function pink(o: Float32Array, rng: Rng): void {
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = 0; i < o.length; i++) {
    const w = rng.range(-1, 1);
    b0 = 0.99886 * b0 + w * 0.0555179;
    b1 = 0.99332 * b1 + w * 0.0750759;
    b2 = 0.969 * b2 + w * 0.153852;
    b3 = 0.8665 * b3 + w * 0.3104856;
    b4 = 0.55 * b4 + w * 0.5329522;
    b5 = -0.7616 * b5 - w * 0.016898;
    o[i] = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362;
    b6 = w * 0.115926;
  }
}

/** Leaky-integrated white: rumble and body. */
function brown(o: Float32Array, rng: Rng): void {
  let y = 0;
  for (let i = 0; i < o.length; i++) {
    y = (y + 0.02 * rng.range(-1, 1)) / 1.02;
    o[i] = y;
  }
}

/** Sparse random pops (~180/s): fire crackle, debris, shards. */
function crackle(o: Float32Array, sr: number, rng: Rng): void {
  const chance = 180 / sr;
  for (let i = 0; i < o.length; i++) {
    if (rng.next() >= chance) continue;
    const amp = rng.range(0.3, 1) * (rng.next() < 0.5 ? -1 : 1);
    const len = Math.round(sr * rng.range(0.0004, 0.003));
    for (let j = 0; j < len && i + j < o.length; j++) {
      o[i + j] = o[i + j]! + amp * Math.exp((-4 * j) / len) * rng.range(-1, 1);
    }
  }
}

/**
 * Stereo reverb impulse: a few early reflections, then decaying noise whose one-pole lowpass
 * closes over time so the tail darkens like air and stone do. Each channel is normalised to unit
 * energy, so the send level alone sets how wet a sound is.
 */
function impulse(ctx: BaseAudioContext, rng: Rng): AudioBuffer {
  const sr = ctx.sampleRate;
  const len = Math.round(sr * REVERB_SECONDS);
  const pre = Math.round(sr * 0.012);
  const buf = ctx.createBuffer(2, len, sr);
  for (let c = 0; c < 2; c++) {
    const h = buf.getChannelData(c);
    let y = 0;
    for (let i = pre; i < len; i++) {
      const t = (i - pre) / sr;
      const a = 0.55 - 0.47 * Math.min(1, t / 1.2);
      y += a * (rng.range(-1, 1) - y);
      h[i] = y * Math.exp((-6.9 * t) / REVERB_RT60);
    }
    for (let k = 0; k < 6; k++) {
      const i = pre + Math.round(sr * rng.range(0.004, 0.06));
      h[i] = h[i]! + rng.range(0.4, 0.9) * (rng.next() < 0.5 ? -1 : 1);
    }
    let ss = 0;
    for (let i = 0; i < len; i++) ss += h[i]! ** 2;
    const scale = 1 / Math.sqrt(ss || 1);
    for (let i = 0; i < len; i++) h[i] = h[i]! * scale;
  }
  return buf;
}

/**
 * Master safety clipper, fed through a 0.5 pre-gain so the curve spans -2..2. Exactly linear up to
 * 0.85 (-1.4 dBFS, just over the limiter's ceiling), then a tanh knee that never passes 0.95
 * (-0.45 dBFS). It only catches limiter overshoot on fast stacked transients.
 */
function clipCurve(): Float32Array<ArrayBuffer> {
  const n = 8193;
  const c = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const u = ((i / (n - 1)) * 2 - 1) * 2;
    const a = Math.abs(u);
    const y = a <= 0.85 ? a : 0.85 + 0.1 * Math.tanh((a - 0.85) / 0.1);
    c[i] = Math.sign(u) * y;
  }
  return c;
}
