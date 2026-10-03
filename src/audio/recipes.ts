import type { SfxName } from "./sfx";
import { amp, drive, filter, fm, noise, ring, tone, type Voice } from "./synth";

export interface Recipe {
  /** Per-play pitch jitter, +- semitones. 0 for musical sounds that must stay in tune. */
  jitter: number;
  /** Reverb send. UI stays dry so it reads as interface, not as something in the plaza. */
  wet: number;
  /**
   * Voice gain, set from measurements (npm run sfx-check): each sound hits its loudness target while
   * one play peaks at or under -3 dBFS, so the master limiter only ever works on stacks.
   */
  level: number;
  /** A retrigger ducks older copies of the same sound so fast repeats stay punchy instead of smearing. */
  duck?: boolean;
  /** Overlapping copies allowed before the oldest is stolen (default 3). */
  maxVoices?: number;
  /** `tone` (0..1, PlayOpts.tone, default 0.5): per-play colour for recipes that vary more than pitch (footsteps). */
  play(v: Voice, rank: number, tone: number): void;
}

/** Free-bar modes: a struck blade. */
const BAR = [1, 2.76, 5.4, 8.93];
/** Inharmonic plate partials: a clang. */
const PLATE = [1, 1.59, 2.14, 2.83, 3.61];
/** rankUp climbs a major scale from D to SSS. */
const RANK_STEPS = [0, 2, 4, 5, 7, 9, 12];

/**
 * Footsteps (running sounds): soft, short, punchy, under every combat sound. A sub-kick "dum" under each
 * (the weight), a surface layer on top; `tone` (0..1, seeded per step) moves the heel-to-toe gap and the
 * brightness so no two steps are the same. Dry-ish: a little room on stone, none on grass.
 */
function stepBody(v: Voice, f: number, peak: number): void {
  tone(v, { f: [[0, f], [0.05, f * 0.5]], a: 0.0015, d: 0.06, peak });
}

const semi = (n: number): number => 2 ** (n / 12);

/** Bright pitched sparkle: short glassy FM pings scattered over `span` seconds. */
function sparkle(v: Voice, at: number, span: number, count: number, lo: number, hi: number, peak: number): void {
  for (let i = 0; i < count; i++) {
    fm(v, { at: at + v.rng.range(0, span), f: v.rng.range(lo, hi), ratio: 1.41, index: 0.4, a: 0.002, d: v.rng.range(0.12, 0.3), peak });
  }
}

export const RECIPES: Record<SfxName, Recipe> = {
  swing: {
    jitter: 1, wet: 0.06, level: 1.873, duck: true,
    play(v) {
      noise(v, { filter: "bandpass", f: [[0, 650], [0.07, 3200], [0.2, 1300]], q: 1.3, a: 0.06, d: 0.14, peak: 1 });
      noise(v, { filter: "bandpass", f: [[0, 1100], [0.07, 4200], [0.2, 2100]], q: 6, a: 0.06, d: 0.1, peak: 0.6 });
      noise(v, { filter: "highpass", f: 6000, a: 0.05, d: 0.06, peak: 0.08 });
    },
  },
  swingHeavy: {
    jitter: 1, wet: 0.08, level: 0.996, duck: true,
    play(v) {
      noise(v, { filter: "bandpass", f: [[0, 260], [0.15, 1500], [0.42, 480]], q: 1.1, a: 0.12, d: 0.3, peak: 1 });
      noise(v, { filter: "bandpass", f: [[0, 520], [0.15, 3000], [0.42, 1000]], q: 5, a: 0.12, d: 0.24, peak: 0.6 });
      noise(v, { color: "brown", filter: "lowpass", f: 220, a: 0.1, d: 0.25, peak: 0.6 });
      tone(v, { f: [[0, 70], [0.3, 48]], a: 0.12, d: 0.2, peak: 0.25 });
    },
  },
  hit: {
    jitter: 1, wet: 0.1, level: 0.544, duck: true,
    play(v) {
      noise(v, { filter: "highpass", f: 2500, a: 0.0005, d: 0.025, peak: 1 });
      noise(v, { filter: "bandpass", f: [[0, 4200], [0.08, 1600]], q: 1.2, a: 0.002, d: 0.09, peak: 1 });
      tone(v, { f: [[0, 190], [0.07, 55]], a: 0.001, d: 0.12, peak: 0.7, to: drive(v, 2.5) });
      ring(v, { at: 0.002, f: 1650, ratios: BAR.slice(0, 3), d: 0.18, peak: 0.12 });
    },
  },
  hitHeavy: {
    jitter: 1, wet: 0.14, level: 0.422, duck: true,
    play(v) {
      noise(v, { filter: "highpass", f: 1800, a: 0.0005, d: 0.04, peak: 1 });
      noise(v, { filter: "bandpass", f: [[0, 3000], [0.12, 900]], q: 1, a: 0.002, d: 0.14, peak: 0.8 });
      tone(v, { f: [[0, 150], [0.12, 48]], a: 0.001, d: 0.28, peak: 1, to: drive(v, 2.5) });
      tone(v, { at: 0.015, f: [[0, 75], [0.4, 30]], a: 0.01, d: 0.45, peak: 0.7 });
      ring(v, { at: 0.002, f: 1150, ratios: BAR, d: 0.25, peak: 0.1 });
    },
  },
  hitBlunt: {
    jitter: 1, wet: 0.1, level: 0.517, duck: true,
    play(v) {
      noise(v, { filter: "lowpass", f: 3500, a: 0.0005, d: 0.025, peak: 1 });
      noise(v, { filter: "bandpass", f: 500, q: 1.2, a: 0.001, d: 0.08, peak: 0.9 });
      tone(v, { type: "triangle", f: [[0, 150], [0.08, 55]], a: 0.001, d: 0.16, peak: 1, to: drive(v, 3) });
      ring(v, { f: 900, ratios: [1, 2.3], d: 0.06, peak: 0.08 });
    },
  },
  launch: {
    jitter: 1, wet: 0.12, level: 0.518,
    play(v) {
      tone(v, { f: [[0, 130], [0.08, 55]], a: 0.001, d: 0.16, peak: 0.9, to: drive(v, 2) });
      noise(v, { filter: "highpass", f: 2000, a: 0.0005, d: 0.02, peak: 0.6 });
      noise(v, { filter: "bandpass", f: [[0, 350], [0.35, 3500]], q: 1.8, a: 0.25, d: 0.12, peak: 1 });
      noise(v, { filter: "bandpass", f: [[0, 700], [0.35, 7000]], q: 7, a: 0.25, d: 0.1, peak: 0.5 });
    },
  },
  slam: {
    jitter: 1, wet: 0.2, level: 0.356, duck: true,
    play(v) {
      tone(v, { f: [[0, 95], [0.3, 32]], a: 0.002, d: 0.8, peak: 1 });
      tone(v, { f: [[0, 190], [0.15, 60]], a: 0.001, d: 0.25, peak: 0.6, to: drive(v, 4) });
      noise(v, { filter: "highpass", f: 1200, a: 0.0005, d: 0.05, peak: 0.9 });
      noise(v, { at: 0.02, color: "crackle", filter: "bandpass", f: 2500, q: 0.8, a: 0.02, d: 0.9, peak: 1.5 });
      noise(v, { color: "brown", filter: "lowpass", f: 400, a: 0.01, d: 0.7, peak: 0.6 });
    },
  },
  guard: {
    jitter: 1, wet: 0.14, level: 0.718, duck: true,
    play(v) {
      noise(v, { filter: "highpass", f: 3000, a: 0.001, d: 0.02, peak: 0.25 });
      ring(v, { f: 620, ratios: PLATE, d: 0.45, peak: 0.5 });
      tone(v, { f: [[0, 220], [0.04, 110]], a: 0.001, d: 0.06, peak: 0.4 });
    },
  },
  perfectGuard: {
    jitter: 0.2, wet: 0.3, level: 0.985,
    play(v) {
      tone(v, { f: [[0, 250], [0.05, 120]], a: 0.001, d: 0.08, peak: 0.35 });
      noise(v, { filter: "highpass", f: [[0, 3000], [0.15, 7000]], a: 0.01, d: 0.3, peak: 0.25 });
      ring(v, { f: 1480, ratios: BAR.slice(0, 3), d: 0.6, peak: 0.25 });
      fm(v, { at: 0.05, f: 1976, ratio: 3.5, index: 0.4, a: 0.002, d: 1, peak: 0.35 });
      fm(v, { at: 0.11, f: 2637, ratio: 3.5, index: 0.3, a: 0.002, d: 0.9, peak: 0.3 });
    },
  },
  guardBreak: {
    jitter: 1, wet: 0.16, level: 0.421,
    play(v) {
      const crunch = drive(v, 5, filter(v, "bandpass", 1400, 0.7));
      noise(v, { color: "crackle", a: 0.001, d: 0.25, peak: 1, to: crunch });
      noise(v, { filter: "lowpass", f: 3000, a: 0.001, d: 0.1, peak: 0.7, to: crunch });
      tone(v, { f: [[0, 160], [0.1, 45]], a: 0.001, d: 0.3, peak: 1, to: drive(v, 3) });
      ring(v, { f: 720, ratios: PLATE, d: 0.3, peak: 0.2, bend: 0.7 });
    },
  },
  shot: {
    jitter: 1, wet: 0.1, level: 0.555, duck: true,
    play(v) {
      noise(v, { filter: "highpass", f: 1500, a: 0.0003, d: 0.035, peak: 1 });
      noise(v, { filter: "bandpass", f: 900, q: 1, a: 0.0005, d: 0.06, peak: 0.8 });
      tone(v, { f: [[0, 300], [0.04, 80]], a: 0.0005, d: 0.07, peak: 0.8, to: drive(v, 3) });
    },
  },
  /** Shotgun: a punchy close-range boom (round 9). */
  shotgunBlast: {
    jitter: 1, wet: 0.16, level: 0.54, duck: true,
    play(v) {
      noise(v, { filter: "highpass", f: 800, a: 0.0003, d: 0.05, peak: 1 });
      noise(v, { filter: "bandpass", f: [[0, 600], [0.05, 2600]], q: 1.4, a: 0.001, d: 0.14, peak: 0.9 });
      tone(v, { f: [[0, 160], [0.12, 45]], a: 0.001, d: 0.3, peak: 1, to: drive(v, 3) });
      noise(v, { color: "brown", filter: "lowpass", f: 300, a: 0.01, d: 0.22, peak: 0.6 });
    },
  },
  /** Rocket launcher: ignition whoosh on the tap/release (round 9); rocketExplosion is the splash. */
  rocketLaunch: {
    jitter: 0.5, wet: 0.14, level: 1.05,
    play(v) {
      noise(v, { filter: "bandpass", f: [[0, 1200], [0.5, 300]], q: 1.6, a: 0.02, d: 0.5, peak: 1 });
      noise(v, { color: "pink", filter: "lowpass", f: [[0, 3000], [0.4, 700]], a: 0.005, d: 0.4, peak: 0.6 });
      tone(v, { f: [[0, 90], [0.4, 55]], a: 0.01, d: 0.45, peak: 0.5 });
      noise(v, { color: "crackle", filter: "highpass", f: 3000, a: 0.001, d: 0.15, peak: 0.4 });
    },
  },
  /** Rocket splash (round 9): a heavier, plain detonation (no magic chord) than the Explosion ability. */
  rocketExplosion: {
    jitter: 0.4, wet: 0.26, level: 0.46,
    play(v) {
      noise(v, { filter: "bandpass", f: [[0, 500], [0.1, 2800]], q: 1.1, a: 0.04, d: 0.35, peak: 1 });
      tone(v, { f: [[0, 100], [0.35, 30]], a: 0.003, d: 0.7, peak: 1, to: drive(v, 2.5) });
      noise(v, { color: "brown", filter: "lowpass", f: [[0, 350], [0.08, 2000], [0.5, 500]], a: 0.02, d: 0.55, peak: 0.9 });
      noise(v, { at: 0.05, color: "crackle", filter: "highpass", f: 4500, a: 0.08, d: 0.6, peak: 0.5 });
    },
  },
  /** Spread burst (round 9): denser than a single pistol shot, a doubled click reads as several shots. */
  spreadBurst: {
    jitter: 1, wet: 0.1, level: 0.5, duck: true,
    play(v) {
      noise(v, { filter: "highpass", f: 1200, a: 0.0003, d: 0.05, peak: 1 });
      noise(v, { filter: "bandpass", f: 1000, q: 0.9, a: 0.0005, d: 0.09, peak: 0.85 });
      tone(v, { f: [[0, 260], [0.06, 70]], a: 0.0005, d: 0.09, peak: 0.7, to: drive(v, 3) });
      tone(v, { at: 0.02, f: [[0, 240], [0.06, 65]], a: 0.0005, d: 0.08, peak: 0.5, to: drive(v, 3) });
    },
  },
  chargeReady: {
    jitter: 0.2, wet: 0.1, level: 0.819,
    play(v) {
      tone(v, { f: [[0, 1400], [0.05, 2100]], a: 0.002, d: 0.12, peak: 0.4 });
      tone(v, { f: [[0, 2800], [0.05, 4200]], a: 0.002, d: 0.08, peak: 0.1 });
    },
  },
  fire: {
    jitter: 1, wet: 0.14, level: 0.826,
    play(v) {
      noise(v, { color: "pink", filter: "lowpass", f: [[0, 300], [0.12, 2200], [0.45, 600]], q: 2, a: 0.08, d: 0.4, peak: 1 });
      noise(v, { color: "brown", filter: "lowpass", f: 250, a: 0.03, d: 0.3, peak: 0.4, to: drive(v, 2) });
      noise(v, { color: "crackle", filter: "highpass", f: 1200, a: 0.02, d: 0.5, peak: 1.6 });
    },
  },
  ice: {
    jitter: 1, wet: 0.22, level: 1.628,
    play(v) {
      noise(v, { filter: "highpass", f: 3500, a: 0.001, d: 0.06, peak: 0.3 });
      noise(v, { color: "crackle", filter: "highpass", f: 4000, a: 0.001, d: 0.25, peak: 0.6 });
      tone(v, { f: [[0, 420], [0.05, 200]], a: 0.001, d: 0.06, peak: 0.3 });
      sparkle(v, 0, 0.3, 7, 2600, 6200, 0.2);
    },
  },
  thunder: {
    jitter: 1, wet: 0.2, level: 1.022,
    play(v) {
      const zap = drive(v, 4, filter(v, "bandpass", 2200, 0.8, amp(v, 0.45)));
      tone(v, { type: "sawtooth", f: [[0, 1400], [0.12, 180]], a: 0.001, d: 0.14, peak: 0.5, to: zap });
      tone(v, { type: "square", f: [[0, 97], [0.2, 60]], a: 0.001, d: 0.2, peak: 0.3, to: zap });
      noise(v, { at: 0.02, filter: "highpass", f: 900, a: 0.002, d: 0.12, peak: 0.5 });
      noise(v, { at: 0.03, color: "brown", filter: "lowpass", f: 280, a: 0.02, d: 0.6, peak: 1.1 });
    },
  },
  heal: {
    jitter: 0, wet: 0.35, level: 0.837,
    play(v) {
      [0, 4, 7, 12, 16].forEach((n, i) => {
        fm(v, { at: i * 0.075, f: 1046.5 * semi(n), ratio: 3.5, index: 0.5, a: 0.003, d: 0.7, peak: 0.26 });
      });
      tone(v, { f: 523.25, a: 0.15, d: 1, peak: 0.12 });
      tone(v, { f: 784, a: 0.15, d: 0.9, peak: 0.08 });
      noise(v, { color: "crackle", filter: "highpass", f: 6000, a: 0.1, d: 0.8, peak: 0.5 });
    },
  },
  item: {
    jitter: 0, wet: 0.2, level: 1.039,
    play(v) {
      tone(v, { f: [[0, 280], [0.035, 900]], a: 0.001, d: 0.05, peak: 0.5 });
      fm(v, { at: 0.03, f: 1318.5, ratio: 3.5, index: 0.5, a: 0.002, d: 0.35, peak: 0.28 });
      fm(v, { at: 0.08, f: 1975.5, ratio: 3.5, index: 0.5, a: 0.002, d: 0.45, peak: 0.25 });
    },
  },
  jump: {
    jitter: 1, wet: 0.04, level: 1.45,
    play(v) {
      noise(v, { color: "pink", filter: "bandpass", f: [[0, 500], [0.12, 1600]], q: 0.9, a: 0.04, d: 0.1, peak: 0.6 });
    },
  },
  land: {
    jitter: 1, wet: 0.04, level: 0.421,
    play(v) {
      tone(v, { f: [[0, 120], [0.06, 50]], a: 0.002, d: 0.12, peak: 0.7 });
      noise(v, { color: "pink", filter: "lowpass", f: 700, a: 0.002, d: 0.08, peak: 0.5 });
    },
  },
  rankUp: {
    jitter: 0, wet: 0.3, level: 0.942,
    play(v, rank) {
      const base = 740 * semi(RANK_STEPS[rank - 1] ?? 0);
      const notes = rank >= 5 ? [0, 4, 7, 12] : [0, 4, 7];
      notes.forEach((n, i) => {
        fm(v, { at: i * 0.055, f: base * semi(n), ratio: 2, index: 0.8, a: 0.003, d: 0.5 + 0.1 * i, peak: 0.3 });
      });
      noise(v, { filter: "bandpass", f: [[0, 1500], [0.2, 7000]], q: 1.5, a: 0.15, d: 0.2, peak: 0.35 });
      if (rank >= 6) sparkle(v, 0.15, 0.3, 5, 3000, 6000, 0.08);
    },
  },
  surgeOn: {
    jitter: 0.5, wet: 0.3, level: 0.305,
    play(v) {
      const sweep = filter(v, "lowpass", [[0, 150], [0.7, 3500], [1.4, 1200]], 6);
      const grit = drive(v, 3, sweep);
      tone(v, { type: "sawtooth", f: [[0, 55], [0.7, 110]], a: 0.6, h: 0.1, d: 0.9, peak: 0.35, to: grit });
      tone(v, { type: "sawtooth", f: [[0, 55], [0.7, 110]], cents: 12, a: 0.6, h: 0.1, d: 0.9, peak: 0.35, to: grit });
      noise(v, { filter: "bandpass", f: [[0, 300], [0.7, 6000]], q: 2, a: 0.65, d: 0.15, peak: 0.8 });
      tone(v, { at: 0.7, f: [[0, 130], [0.3, 40]], a: 0.002, d: 0.6, peak: 1, to: drive(v, 2) });
      noise(v, { at: 0.7, filter: "highpass", f: 1500, a: 0.001, d: 0.08, peak: 0.4 });
      ring(v, { at: 0.7, f: 1480, ratios: BAR.slice(0, 3), d: 0.6, peak: 0.15 });
    },
  },
  surgeOff: {
    jitter: 0.5, wet: 0.2, level: 0.692,
    play(v) {
      const sweep = filter(v, "lowpass", [[0, 3000], [0.8, 180]], 3);
      tone(v, { type: "sawtooth", f: [[0, 110], [0.8, 45]], a: 0.02, h: 0.1, d: 0.8, peak: 0.35, to: sweep });
      tone(v, { type: "sawtooth", f: [[0, 110], [0.8, 45]], cents: -14, a: 0.02, h: 0.1, d: 0.8, peak: 0.35, to: sweep });
      noise(v, { color: "pink", filter: "lowpass", f: [[0, 4000], [0.6, 300]], a: 0.02, d: 0.6, peak: 0.6 });
    },
  },
  enemyDeath: {
    jitter: 1, wet: 0.3, level: 1.115,
    play(v) {
      tone(v, { f: [[0, 120], [0.1, 50]], a: 0.001, d: 0.12, peak: 0.5 });
      noise(v, { filter: "bandpass", f: [[0, 5000], [0.9, 900]], q: 3, a: 0.05, d: 0.8, peak: 0.6 });
      tone(v, { type: "triangle", f: [[0, 330], [0.6, 165]], a: 0.01, d: 0.6, peak: 0.2 });
      sparkle(v, 0, 0.5, 10, 1800, 4500, 0.1);
    },
  },
  playerHurt: {
    jitter: 1, wet: 0.1, level: 0.508,
    play(v) {
      noise(v, { filter: "lowpass", f: 900, a: 0.001, d: 0.1, peak: 0.9 });
      tone(v, { f: [[0, 140], [0.12, 55]], a: 0.001, d: 0.2, peak: 0.9, to: drive(v, 2) });
      const dull = filter(v, "lowpass", 900, 0.7);
      tone(v, { type: "triangle", f: [[0, 196], [0.3, 165]], a: 0.005, d: 0.35, peak: 0.35, to: dull });
      tone(v, { type: "triangle", f: [[0, 207], [0.3, 174]], a: 0.005, d: 0.3, peak: 0.2, to: dull });
    },
  },
  enemyTell: {
    jitter: 0.3, wet: 0.15, level: 1.177,
    play(v) {
      noise(v, { filter: "highpass", f: 6000, a: 0.001, d: 0.05, peak: 0.2 });
      fm(v, { f: 1976, ratio: 1.5, index: 0.9, a: 0.002, d: 0.3, peak: 0.5 });
      fm(v, { at: 0.075, f: 2637, ratio: 1.5, index: 0.9, a: 0.002, d: 0.35, peak: 0.45 });
    },
  },
  lockOn: {
    jitter: 0, wet: 0, level: 0.576,
    play(v) {
      tone(v, { f: 1318.5, a: 0.001, d: 0.05, peak: 0.5 });
      tone(v, { at: 0.045, f: 1975.5, a: 0.001, d: 0.07, peak: 0.5 });
    },
  },
  lockOff: {
    jitter: 0, wet: 0, level: 0.577,
    play(v) {
      tone(v, { f: 1568, a: 0.001, d: 0.05, peak: 0.5 });
      tone(v, { at: 0.045, f: 1046.5, a: 0.001, d: 0.07, peak: 0.5 });
    },
  },
  swap: {
    jitter: 0.5, wet: 0.12, level: 1.531,
    play(v) {
      tone(v, { type: "triangle", f: 420, a: 0.001, d: 0.04, peak: 0.4 });
      noise(v, { filter: "bandpass", f: [[0, 3000], [0.12, 8000]], q: 2, a: 0.01, d: 0.18, peak: 0.6 });
      ring(v, { at: 0.01, f: 2350, ratios: BAR.slice(0, 3), d: 0.35, peak: 0.12 });
    },
  },
  deckOpen: {
    jitter: 0, wet: 0, level: 0.762,
    play(v) {
      noise(v, { filter: "bandpass", f: [[0, 800], [0.1, 2500]], q: 1, a: 0.03, d: 0.08, peak: 0.4 });
      tone(v, { type: "triangle", f: 660, a: 0.004, d: 0.12, peak: 0.3 });
      tone(v, { at: 0.04, type: "triangle", f: 990, a: 0.004, d: 0.15, peak: 0.25 });
    },
  },
  deckMove: {
    jitter: 0, wet: 0, level: 0.611,
    play(v) {
      tone(v, { f: 1480, a: 0.001, d: 0.05, peak: 0.4 });
      noise(v, { filter: "highpass", f: 4000, a: 0.0005, d: 0.008, peak: 0.2 });
    },
  },
  confirm: {
    jitter: 0, wet: 0, level: 0.796,
    play(v) {
      tone(v, { type: "triangle", f: 880, a: 0.002, d: 0.08, peak: 0.35 });
      tone(v, { at: 0.06, type: "triangle", f: 1318.5, a: 0.002, d: 0.18, peak: 0.35 });
      tone(v, { at: 0.06, f: 2637, a: 0.002, d: 0.12, peak: 0.08 });
    },
  },
  deny: {
    jitter: 0, wet: 0, level: 0.331,
    play(v) {
      const soft = filter(v, "lowpass", 1200, 0.7);
      for (const at of [0, 0.1]) {
        tone(v, { at, type: "square", f: 196, a: 0.003, h: 0.05, d: 0.05, peak: 0.25, to: soft });
        tone(v, { at, type: "square", f: 207.6, a: 0.003, h: 0.05, d: 0.05, peak: 0.15, to: soft });
      }
    },
  },
  reactionPrompt: {
    jitter: 0, wet: 0.2, level: 1.038,
    play(v) {
      [0, 7, 12].forEach((n, i) => {
        fm(v, { at: i * 0.04, f: 1174.7 * semi(n), ratio: 2, index: 0.6, a: 0.003, d: 0.45, peak: 0.3 });
      });
      noise(v, { filter: "highpass", f: [[0, 3000], [0.2, 8000]], a: 0.04, d: 0.25, peak: 0.12 });
    },
  },
  /**
   * Low-HP loop, replayed every ~0.9 s: soft "lub-dub" thumps. Slow attacks and no noise keep it from
   * ticking; a lowpassed triangle adds ~150 Hz body so it still reads on laptop speakers. Dry, one voice.
   */
  heartbeat: {
    jitter: 0.2, wet: 0, level: 0.225, maxVoices: 1,
    play(v) {
      const body = filter(v, "lowpass", 320, 0.7);
      tone(v, { f: [[0, 82], [0.09, 52]], a: 0.008, d: 0.15, peak: 1 });
      tone(v, { type: "triangle", f: [[0, 150], [0.09, 95]], a: 0.008, d: 0.1, peak: 0.35, to: body });
      tone(v, { at: 0.2, f: [[0, 92], [0.08, 60]], a: 0.008, d: 0.13, peak: 0.7 });
      tone(v, { at: 0.2, type: "triangle", f: [[0, 170], [0.08, 110]], a: 0.008, d: 0.09, peak: 0.25, to: body });
    },
  },
  /** Crushing dome: a short pressure inhale, then a deep whoomp with gritty crunch and sub rumble. */
  gravity: {
    jitter: 0.5, wet: 0.2, level: 0.368,
    play(v) {
      noise(v, { color: "brown", filter: "lowpass", f: [[0, 120], [0.15, 600]], a: 0.14, d: 0.06, peak: 0.8 });
      tone(v, { type: "sawtooth", f: [[0, 45], [0.15, 60]], a: 0.14, d: 0.1, peak: 0.25, to: filter(v, "lowpass", 220, 0.7) });
      tone(v, { at: 0.15, f: [[0, 90], [0.35, 30]], a: 0.004, d: 0.75, peak: 1 });
      tone(v, { at: 0.15, type: "triangle", f: [[0, 170], [0.2, 55]], a: 0.003, d: 0.3, peak: 0.6, to: drive(v, 3) });
      noise(v, { at: 0.15, color: "crackle", filter: "bandpass", f: 900, q: 0.8, a: 0.005, d: 0.4, peak: 1 });
      noise(v, { at: 0.16, color: "brown", filter: "lowpass", f: 300, a: 0.03, d: 0.8, peak: 0.7 });
    },
  },
  /** Aero: a wind barrier snaps up around the hero — a fast air whoosh circling into a held whistle. */
  aero: {
    jitter: 0.5, wet: 0.15, level: 0.9,
    play(v) {
      noise(v, { color: "pink", filter: "bandpass", f: [[0, 400], [0.1, 2600], [0.35, 1400]], q: 1.4, a: 0.02, d: 0.45, peak: 1 });
      noise(v, { filter: "highpass", f: [[0, 3000], [0.15, 6000]], a: 0.03, d: 0.3, peak: 0.3 });
      tone(v, { type: "sine", f: [[0, 900], [0.2, 1400], [0.4, 1100]], a: 0.05, d: 0.4, peak: 0.12 });
    },
  },
  /** Magnet: a bright metallic charge-up as the orb forms and the field snaps taut. */
  magnet: {
    jitter: 0.5, wet: 0.25, level: 0.85,
    play(v) {
      const ring1 = filter(v, "bandpass", 1800, 1.2);
      tone(v, { type: "sawtooth", f: [[0, 220], [0.22, 620]], a: 0.02, d: 0.24, peak: 0.4, to: ring1 });
      ring(v, { at: 0.18, f: 1046.5, ratios: BAR.slice(0, 3), d: 0.4, peak: 0.28 });
      noise(v, { color: "crackle", filter: "highpass", f: 3500, a: 0.02, d: 0.3, peak: 0.4 });
      noise(v, { at: 0.02, color: "brown", filter: "lowpass", f: 200, a: 0.05, d: 0.3, peak: 0.35 });
    },
  },
  /** Magnet's hold tick: a small, quiet mallet thump, safe to repeat every ~0.3 s for 2.5 s. */
  magnetTick: {
    jitter: 0.8, wet: 0.1, level: 0.35, maxVoices: 2,
    play(v) {
      tone(v, { type: "triangle", f: [[0, 700], [0.05, 380]], a: 0.001, d: 0.06, peak: 0.6 });
      noise(v, { filter: "highpass", f: 3000, a: 0.001, d: 0.02, peak: 0.15 });
    },
  },
  /** Double jump: higher, airier than jump, with a soft magic pop. */
  airJump: {
    jitter: 0.5, wet: 0.12, level: 1.089,
    play(v) {
      noise(v, { filter: "bandpass", f: [[0, 900], [0.12, 3200]], q: 1.2, a: 0.03, d: 0.12, peak: 0.8 });
      tone(v, { f: [[0, 600], [0.03, 1200]], a: 0.002, d: 0.05, peak: 0.35 });
      fm(v, { at: 0.02, f: 2637, ratio: 1.41, index: 0.3, a: 0.002, d: 0.16, peak: 0.12 });
      fm(v, { at: 0.05, f: 3520, ratio: 1.41, index: 0.3, a: 0.002, d: 0.14, peak: 0.1 });
    },
  },
  /** Quick Run burst: a fast whoosh with a small low push. */
  rush: {
    jitter: 1, wet: 0.06, level: 1.247, duck: true,
    play(v) {
      noise(v, { filter: "bandpass", f: [[0, 400], [0.05, 2500], [0.2, 900]], q: 1, a: 0.02, d: 0.18, peak: 1 });
      noise(v, { filter: "highpass", f: 5000, a: 0.02, d: 0.06, peak: 0.08 });
      tone(v, { f: [[0, 110], [0.1, 70]], a: 0.004, d: 0.1, peak: 0.4 });
    },
  },
  /** Dodge roll: a short cloth-and-air swish. */
  dodge: {
    jitter: 1, wet: 0.04, level: 1.963, duck: true,
    play(v) {
      noise(v, { color: "pink", filter: "bandpass", f: [[0, 800], [0.1, 2200]], q: 1, a: 0.02, d: 0.1, peak: 1 });
      noise(v, { color: "crackle", filter: "bandpass", f: 1500, q: 0.7, a: 0.01, d: 0.12, peak: 0.4 });
    },
  },
  /**
   * Time-slow "shhhwm": an air swish, a tape-stop tone sagging down, and glassy notes that swell in
   * like a reversed shimmer (slow attack, sudden stop). Unlike perfectGuard's struck "shing" + chime.
   */
  perfectDodge: {
    jitter: 0, wet: 0.35, level: 0.677,
    play(v) {
      noise(v, { filter: "bandpass", f: [[0, 5000], [0.5, 400]], q: 1.5, a: 0.01, d: 0.5, peak: 0.7 });
      tone(v, { type: "triangle", f: [[0, 520], [0.45, 110]], a: 0.01, d: 0.45, peak: 0.4, to: filter(v, "lowpass", 1500, 0.7) });
      [1760, 2093, 2637, 3136].forEach((f, i) => {
        fm(v, { at: 0.02 * i, f, ratio: 1.41, index: 0.35, a: 0.3 - 0.02 * i, d: 0.07, peak: 0.22 });
      });
    },
  },
  /** Ricochet "tink" + falling whine. Guard reflects play it lower and louder (see eventSounds.ts). */
  reflect: {
    jitter: 0.5, wet: 0.2, level: 1.048,
    play(v) {
      noise(v, { filter: "highpass", f: 4000, a: 0.001, d: 0.02, peak: 0.3 });
      ring(v, { f: 2400, ratios: BAR.slice(0, 2), d: 0.25, peak: 0.35 });
      tone(v, { at: 0.01, f: [[0, 3200], [0.18, 1400]], a: 0.005, d: 0.18, peak: 0.25 });
    },
  },
  /** Lock moved to another target: one tick, lighter than lockOn's two. */
  lockSwitch: {
    jitter: 0, wet: 0, level: 0.58,
    play(v) {
      tone(v, { f: 1760, a: 0.001, d: 0.035, peak: 0.5 });
      noise(v, { filter: "highpass", f: 5000, a: 0.0005, d: 0.006, peak: 0.15 });
    },
  },
  /** Explosion finisher (once per swing): spin whoosh, a big bloom, a magic chord and a sparkle tail. */
  explosion: {
    jitter: 0.3, wet: 0.3, level: 0.492,
    play(v) {
      noise(v, { filter: "bandpass", f: [[0, 600], [0.12, 3000]], q: 1.2, a: 0.05, d: 0.2, peak: 0.6 });
      tone(v, { f: [[0, 110], [0.3, 35]], a: 0.003, d: 0.6, peak: 1, to: drive(v, 2) });
      noise(v, { color: "pink", filter: "lowpass", f: [[0, 300], [0.08, 3000], [0.5, 600]], a: 0.02, d: 0.5, peak: 0.8 });
      [0, 4, 7, 12].forEach((n, i) => {
        fm(v, { at: 0.02 + 0.03 * i, f: 659.3 * semi(n), ratio: 2, index: 0.7, a: 0.01, d: 0.8, peak: 0.2 });
      });
      sparkle(v, 0.1, 0.7, 12, 2000, 6000, 0.2);
      noise(v, { at: 0.1, color: "crackle", filter: "highpass", f: 5000, a: 0.1, d: 0.7, peak: 0.6 });
    },
  },
  /** Whip lash (round 9, its "swing"): a thin rising whistle, then the supersonic crack, a dry snap and a spit of crackle. */
  whipCrack: {
    jitter: 1.5, wet: 0.12, level: 0.8, duck: true, maxVoices: 4,
    play(v) {
      noise(v, { filter: "bandpass", f: [[0, 900], [0.035, 5200]], q: 2.5, a: 0.03, d: 0.012, peak: 0.45 });
      noise(v, { at: 0.035, filter: "highpass", f: 2200, a: 0.0003, d: 0.014, peak: 1 });
      noise(v, { at: 0.035, filter: "bandpass", f: 3600, q: 3, a: 0.0005, d: 0.05, peak: 0.7 });
      tone(v, { at: 0.035, f: [[0, 420], [0.03, 140]], a: 0.0005, d: 0.04, peak: 0.35, to: drive(v, 3) });
      noise(v, { at: 0.04, color: "crackle", filter: "highpass", f: 4000, a: 0.001, d: 0.08, peak: 0.25 });
    },
  },
  /** A lash landing: a sharp leather slap on a short body thud (lighter and brighter than a blade hit). */
  whipHit: {
    jitter: 1, wet: 0.1, level: 0.66, duck: true,
    play(v) {
      noise(v, { filter: "highpass", f: 3000, a: 0.0003, d: 0.02, peak: 1 });
      noise(v, { filter: "bandpass", f: [[0, 2600], [0.06, 1100]], q: 1.4, a: 0.001, d: 0.07, peak: 0.9 });
      tone(v, { f: [[0, 230], [0.06, 70]], a: 0.001, d: 0.1, peak: 0.6, to: drive(v, 2.5) });
      ring(v, { at: 0.002, f: 2100, ratios: [1, 2.4], d: 0.07, peak: 0.07 });
    },
  },
  /** The lash catching (pull / reel): a taut creak and a fast zip along the line. */
  whipReel: {
    jitter: 0.5, wet: 0.12, level: 2.0,
    play(v) {
      noise(v, { filter: "bandpass", f: [[0, 700], [0.18, 2600]], q: 4, a: 0.02, d: 0.16, peak: 0.8 });
      tone(v, { type: "sawtooth", f: [[0, 90], [0.2, 160]], a: 0.01, d: 0.18, peak: 0.18, to: filter(v, "lowpass", 900) });
      noise(v, { color: "crackle", filter: "highpass", f: 2500, a: 0.005, d: 0.2, peak: 0.3 });
    },
  },
  /** Grapple sky toss (round 9): a grunt of effort, then a whoosh climbing as the body rockets up. */
  toss: {
    jitter: 1, wet: 0.12, level: 0.9,
    play(v) {
      tone(v, { f: [[0, 120], [0.06, 70]], a: 0.004, d: 0.1, peak: 0.5, to: drive(v, 2) });
      noise(v, { color: "brown", filter: "lowpass", f: 300, a: 0.01, d: 0.12, peak: 0.5 });
      noise(v, { at: 0.03, filter: "bandpass", f: [[0, 300], [0.4, 3600]], q: 1.4, a: 0.18, d: 0.22, peak: 1 });
      noise(v, { at: 0.03, filter: "bandpass", f: [[0, 600], [0.4, 6000]], q: 6, a: 0.18, d: 0.18, peak: 0.5 });
    },
  },
  /** Grapple slam (round 9): a body driven into the floor - a deep crunching thud, stone cracking under it. */
  grappleSlam: {
    jitter: 0.8, wet: 0.22, level: 0.36, duck: true,
    play(v) {
      tone(v, { f: [[0, 80], [0.4, 26]], a: 0.002, d: 0.9, peak: 1 });
      tone(v, { f: [[0, 160], [0.12, 55]], a: 0.001, d: 0.22, peak: 0.7, to: drive(v, 5) });
      noise(v, { filter: "highpass", f: 900, a: 0.0005, d: 0.06, peak: 0.8 });
      noise(v, { at: 0.015, color: "crackle", filter: "bandpass", f: 1800, q: 0.7, a: 0.02, d: 1.1, peak: 1.6 });
      noise(v, { at: 0.03, color: "brown", filter: "lowpass", f: 320, a: 0.02, d: 0.9, peak: 0.7 });
    },
  },
  /** Burst escape (round 9): a fast pressure inhale, then a hard low boom with a metallic shockwave ring. */
  burst: {
    jitter: 0.3, wet: 0.2, level: 0.55,
    play(v) {
      noise(v, { color: "brown", filter: "lowpass", f: [[0, 100], [0.08, 500]], a: 0.06, d: 0.05, peak: 0.7 });
      tone(v, { f: [[0, 90], [0.35, 28]], a: 0.002, d: 0.7, peak: 1, to: drive(v, 2.5) });
      noise(v, { at: 0.02, filter: "highpass", f: 1500, a: 0.001, d: 0.06, peak: 0.8 });
      noise(v, { at: 0.02, color: "pink", filter: "bandpass", f: [[0, 400], [0.3, 4000]], q: 1.3, a: 0.03, d: 0.35, peak: 0.9 });
      ring(v, { at: 0.02, f: 900, ratios: BAR, d: 0.35, peak: 0.15 });
      noise(v, { at: 0.03, color: "brown", filter: "lowpass", f: 350, a: 0.02, d: 0.6, peak: 0.5 });
    },
  },
  /**
   * Scythe swing (round 9): longer and lower than the sword - a wide airy sweep that builds for most of a
   * third of a second, a thin singing edge gliding down under it, and a low body of moving air.
   */
  reapSwing: {
    jitter: 1, wet: 0.1, level: 0.95, duck: true,
    play(v) {
      noise(v, { filter: "bandpass", f: [[0, 220], [0.2, 1900], [0.45, 520]], q: 1.2, a: 0.17, d: 0.3, peak: 1 });
      noise(v, { filter: "bandpass", f: [[0, 600], [0.2, 3600], [0.45, 1200]], q: 6, a: 0.17, d: 0.24, peak: 0.45 });
      tone(v, { type: "sine", f: [[0, 2600], [0.4, 1500]], a: 0.12, d: 0.26, peak: 0.07 });
      noise(v, { color: "brown", filter: "lowpass", f: 260, a: 0.14, d: 0.28, peak: 0.55 });
    },
  },
  /** Scythe hit: a bright slicing transient, a ringing crescent of steel, and a short tearing tail. */
  reapHit: {
    jitter: 1, wet: 0.14, level: 0.5, duck: true,
    play(v) {
      noise(v, { filter: "highpass", f: 3200, a: 0.0005, d: 0.03, peak: 1 });
      noise(v, { filter: "bandpass", f: [[0, 5200], [0.1, 1800]], q: 1.4, a: 0.002, d: 0.12, peak: 0.9 });
      tone(v, { f: [[0, 170], [0.08, 50]], a: 0.001, d: 0.16, peak: 0.8, to: drive(v, 2.5) });
      ring(v, { at: 0.003, f: 1320, ratios: PLATE.slice(0, 4), d: 0.32, peak: 0.12 });
      noise(v, { at: 0.02, color: "crackle", filter: "bandpass", f: 3000, q: 0.9, a: 0.01, d: 0.16, peak: 0.6 });
    },
  },
  /** Hook yank: the blade bites (a clank), then the pull - a rattle of metal and a whoosh drawn toward the hero. */
  hookYank: {
    jitter: 0.6, wet: 0.12, level: 0.62, maxVoices: 2,
    play(v) {
      ring(v, { f: 880, ratios: PLATE.slice(0, 3), d: 0.2, peak: 0.2 });
      tone(v, { type: "triangle", f: [[0, 240], [0.06, 90]], a: 0.001, d: 0.1, peak: 0.7, to: drive(v, 2) });
      for (let i = 0; i < 4; i++) ring(v, { at: 0.05 + i * 0.045, f: 1900 + i * 230, ratios: [1, 2.4], d: 0.05, peak: 0.08 });
      noise(v, { at: 0.03, color: "crackle", filter: "bandpass", f: 2600, q: 1, a: 0.02, d: 0.2, peak: 0.6 });
      noise(v, { at: 0.02, filter: "bandpass", f: [[0, 2800], [0.25, 500]], q: 1.3, a: 0.03, d: 0.22, peak: 0.8 });
    },
  },
  /** Step on stone (arena cobbles, courtyard paving, ruin tops, the bridge): a dry heel click, then a gritty toe scuff. */
  // the mid layers (1-4 kHz: heel click, scuff, grit, grass, cloth) carry each step on laptop / phone speakers,
  // which cannot play the thump; they are what the ear hears, the thump is what the body feels
  stepStone: {
    jitter: 0, wet: 0.05, level: 0.36, maxVoices: 4,
    play(v, _rank, k) {
      stepBody(v, 105, 0.5);
      noise(v, { color: "pink", filter: "lowpass", f: 900 + 400 * k, a: 0.001, d: 0.03, peak: 0.45 });
      noise(v, { filter: "bandpass", f: 1800 + 900 * k, q: 1.2, a: 0.0006, d: 0.025, peak: 2.2 });
      noise(v, { at: 0.004, color: "crackle", filter: "bandpass", f: 2400 + 600 * k, q: 0.8, a: 0.002, d: 0.04, peak: 0.9 });
      noise(v, { at: 0.02 + 0.018 * k, filter: "bandpass", f: 2800 + 1400 * k, q: 0.9, a: 0.003, d: 0.035, peak: 1.1 });
    },
  },
  /** Step on the field's grass and dirt: a duller, padded thump, the boot scuffing soil, blades brushing it, a few grains. */
  stepEarth: {
    jitter: 0, wet: 0.02, level: 0.36, maxVoices: 4,
    play(v, _rank, k) {
      stepBody(v, 88, 0.6);
      noise(v, { color: "pink", filter: "lowpass", f: 600 + 300 * k, a: 0.002, d: 0.045, peak: 0.6 });
      noise(v, { at: 0.002, color: "pink", filter: "bandpass", f: 1300 + 500 * k, q: 1.1, a: 0.003, d: 0.045, peak: 2 });
      noise(v, { at: 0.004, filter: "bandpass", f: 3400 + 1600 * k, q: 0.8, a: 0.01, d: 0.06, peak: 0.6 });
      noise(v, { at: 0.008 + 0.016 * k, color: "crackle", filter: "bandpass", f: 2000 + 600 * k, q: 0.8, a: 0.003, d: 0.05, peak: 1.2 });
    },
  },
  /** Step on the Giant Sword's steel: the thump with a hard click and a short, damped plate ring. */
  stepMetal: {
    jitter: 0, wet: 0.08, level: 0.3, maxVoices: 4,
    play(v, _rank, k) {
      stepBody(v, 120, 0.5);
      noise(v, { filter: "highpass", f: 2500, a: 0.0005, d: 0.012, peak: 1.2 });
      ring(v, { at: 0.001, f: 430 + 80 * k, ratios: PLATE.slice(0, 3), d: 0.2, peak: 0.3 });
    },
  },
};
