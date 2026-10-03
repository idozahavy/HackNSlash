import type { Rng } from "../core/rng";
import type { SynthLib } from "./synth";

/**
 * Continuous sounds that follow a state instead of an event (Sfx.loop): the glide's wind and cloth, and the
 * wind under Quick Run. Built from the same noise loops as the one-shots; `steer` moves their filters and
 * flutter with a drive (0..1, speed) on short time constants, so nothing ever jumps.
 */
export type LoopName = "glideWind" | "rushWind";

export interface LoopRig {
  /** Looping sources: stopped (after a fade) when the loop ends. */
  readonly sources: AudioScheduledSourceNode[];
  /** Every node of the loop (sources included), disconnected when it ends. */
  readonly nodes: AudioNode[];
  steer(drive: number, t: number): void;
}

export interface LoopRecipe {
  /** Loop gain at level 1, set from measurements (npm run sfx-check). */
  level: number;
  /** Reverb send. */
  wet: number;
  build(ctx: BaseAudioContext, lib: SynthLib, rng: Rng, out: AudioNode): LoopRig;
}

/** Parameter glide (s) for steering: a frame-to-frame speed change never steps a filter. */
const STEER = 0.08;

/** A looping noise source started at a random point (two loops never phase together). */
function source(ctx: BaseAudioContext, buf: AudioBuffer, rng: Rng, nodes: AudioNode[], sources: AudioScheduledSourceNode[]): AudioBufferSourceNode {
  const s = new AudioBufferSourceNode(ctx, { buffer: buf, loop: true });
  s.start(ctx.currentTime, rng.range(0, buf.duration));
  nodes.push(s);
  sources.push(s);
  return s;
}

function chain<T extends AudioNode>(nodes: AudioNode[], from: AudioNode, node: T): T {
  from.connect(node);
  nodes.push(node);
  return node;
}

export const LOOPS: Record<LoopName, LoopRecipe> = {
  /**
   * Glide: a broad wind (pink noise in a bandpass that opens and climbs with speed), a thin air hiss on top,
   * a low pressure rumble, and the coat flapping: a mid band whose level an LFO beats at 6-12 Hz (faster with speed).
   */
  glideWind: {
    level: 0.3, wet: 0.06,
    build(ctx, lib, rng, out) {
      const nodes: AudioNode[] = [], sources: AudioScheduledSourceNode[] = [];
      const pink = source(ctx, lib.noise.pink, rng, nodes, sources);
      const white = source(ctx, lib.noise.white, rng, nodes, sources);
      const brown = source(ctx, lib.noise.brown, rng, nodes, sources);
      const body = chain(nodes, pink, new BiquadFilterNode(ctx, { type: "bandpass", frequency: 500, Q: 0.8 }));
      const bodyG = chain(nodes, body, new GainNode(ctx, { gain: 0.9 }));
      bodyG.connect(out);
      const hiss = chain(nodes, white, new BiquadFilterNode(ctx, { type: "highpass", frequency: 3500, Q: 0.5 }));
      const hissG = chain(nodes, hiss, new GainNode(ctx, { gain: 0.05 }));
      hissG.connect(out);
      const rumble = chain(nodes, brown, new BiquadFilterNode(ctx, { type: "lowpass", frequency: 160, Q: 0.5 }));
      const rumbleG = chain(nodes, rumble, new GainNode(ctx, { gain: 0.5 }));
      rumbleG.connect(out);
      // cloth: the band's gain = 0.16 + 0.14 * lfo, so it beats between ~0.02 and 0.3
      const cloth = chain(nodes, pink, new BiquadFilterNode(ctx, { type: "bandpass", frequency: 1100, Q: 1.3 }));
      const clothG = chain(nodes, cloth, new GainNode(ctx, { gain: 0.16 }));
      clothG.connect(out);
      const lfo = new OscillatorNode(ctx, { type: "triangle", frequency: 7 });
      lfo.start(ctx.currentTime);
      nodes.push(lfo);
      sources.push(lfo);
      const depth = chain(nodes, lfo, new GainNode(ctx, { gain: 0.14 }));
      depth.connect(clothG.gain);
      return {
        sources, nodes,
        steer(d, t) {
          body.frequency.setTargetAtTime(380 + 900 * d, t, STEER);
          hissG.gain.setTargetAtTime(0.03 + 0.09 * d, t, STEER);
          hiss.frequency.setTargetAtTime(3000 + 2500 * d, t, STEER);
          cloth.frequency.setTargetAtTime(900 + 600 * d, t, STEER);
          lfo.frequency.setTargetAtTime(6 + 6 * d, t, STEER);
        },
      };
    },
  },
  /** Quick Run: a light rush of air past the ears, brighter and stronger toward full speed. */
  rushWind: {
    level: 0.5, wet: 0.03,
    build(ctx, lib, rng, out) {
      const nodes: AudioNode[] = [], sources: AudioScheduledSourceNode[] = [];
      const white = source(ctx, lib.noise.white, rng, nodes, sources);
      const pink = source(ctx, lib.noise.pink, rng, nodes, sources);
      const air = chain(nodes, white, new BiquadFilterNode(ctx, { type: "bandpass", frequency: 1400, Q: 0.6 }));
      const airG = chain(nodes, air, new GainNode(ctx, { gain: 0.3 }));
      airG.connect(out);
      const low = chain(nodes, pink, new BiquadFilterNode(ctx, { type: "lowpass", frequency: 450, Q: 0.5 }));
      const lowG = chain(nodes, low, new GainNode(ctx, { gain: 0.5 }));
      lowG.connect(out);
      return {
        sources, nodes,
        steer(d, t) {
          air.frequency.setTargetAtTime(1100 + 1600 * d, t, STEER);
          airG.gain.setTargetAtTime(0.2 + 0.25 * d, t, STEER);
        },
      };
    },
  },
};

export const LOOP_NAMES: readonly LoopName[] = Object.freeze(Object.keys(LOOPS) as LoopName[]);
