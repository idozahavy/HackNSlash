import type { GameEvent, Surface } from "../combat/events";
import { FOOTFALL } from "../sim/gait";
import type { LoopName } from "./loops";
import type { PlayOpts, Sfx, SfxName } from "./sfx";
import type { Vec3 } from "./spatial";

/**
 * Running and gliding sounds (numbers: FOOTFALL in sim/gait.ts). Steps come from the sim's footstep events
 * (the gait clock the rig's legs share); the glide and Quick Run winds are loops that follow the hero's state.
 */
export const STEP_SOUNDS: Readonly<Record<Surface, SfxName>> = { stone: "stepStone", earth: "stepEarth", metal: "stepMetal" };

type StepEvent = Extract<GameEvent, { type: "footstep" }>;

/** One step's play options: the gait's level and pitch, the left foot a touch lower and softer, the seeded spread. */
export function stepOpts(e: Pick<StepEvent, "gait" | "foot" | "jitter" | "tone">, pos?: Vec3): PlayOpts {
  const g = FOOTFALL.gait[e.gait];
  const left = e.foot === "L";
  const jitter = Math.max(-1, Math.min(1, e.jitter)), tone = Math.max(0, Math.min(1, e.tone));
  const pitch = g.pitch + (left ? FOOTFALL.left.pitch : 0) + jitter * FOOTFALL.spread.pitch;
  // a brighter step (tone) lands a little harder: louder by up to spread.db
  const gain = g.gain * (left ? FOOTFALL.left.gain : 1) * 10 ** (((tone - 0.5) * 2 * FOOTFALL.spread.db) / 20);
  return { ...(pos ? { pos } : {}), pitch, gain, tone };
}

export function playStep(sfx: Sfx, e: StepEvent): void {
  sfx.play(STEP_SOUNDS[e.surface], stepOpts(e, e.pos));
}

/** What the loops read from the hero (the sim's Player). */
export interface LoopBody {
  readonly motion: string;
  readonly pos: Vec3;
  readonly vel: Vec3;
}

/** A loop turned on or off this render (the debug trigger log). */
export interface LoopChange {
  loop: LoopName;
  on: boolean;
  speed: number;
}

/** One running / gliding sound trigger: the sim frame, the sound, and where the run cycle was (0..1, R plants at FOOTFALL.contact). */
export interface Trigger {
  frame: number;
  sound: string;
  cycle: number;
  foot?: "L" | "R" | "hand";
  gait?: string;
  surface?: Surface;
  /** Loops: the hero's speed (m/s) when it turned on / off. */
  speed?: number;
}

const LOG_MAX = 2000;

/**
 * Debug trigger log for the running sounds (launch with ?debug=1, or __game.stepLog(true)): every footstep and
 * every loop start / stop with its sim frame and run-cycle phase, kept (last LOG_MAX) for tools and printed with
 * console.debug when `print` is on. Costs one branch per render while off.
 */
export class TriggerLog {
  on: boolean;
  readonly entries: Trigger[] = [];

  constructor(on: boolean, private readonly print: boolean) {
    this.on = on;
  }

  add(events: readonly GameEvent[], changes: readonly LoopChange[], frame: number, cycle: number): void {
    if (!this.on) return;
    const c = Math.round((cycle - Math.floor(cycle)) * 1000) / 1000;
    for (const e of events) {
      if (e.type === "footstep") this.push({ frame: e.frame, sound: STEP_SOUNDS[e.surface], cycle: e.cycle, foot: e.foot, gait: e.gait, surface: e.surface });
      // the hero's landing plays its own thud (eventSounds "land"); listed so the log shows where the plant is
      else if (e.type === "land" && e.actor === 0) this.push({ frame, sound: e.hard ? "land (hard)" : "land", cycle: c });
    }
    for (const ch of changes) this.push({ frame, sound: `${ch.loop} ${ch.on ? "start" : "stop"}`, cycle: c, speed: ch.speed });
  }

  private push(t: Trigger): void {
    if (this.entries.length >= LOG_MAX) this.entries.shift();
    this.entries.push(t);
    if (this.print) {
      const what = t.foot ? `${t.foot} ${t.gait} ${t.surface}` : t.speed !== undefined ? `speed ${t.speed} m/s` : "";
      console.debug(`[sound] f${t.frame} ${t.sound} ${what} cycle ${t.cycle.toFixed(3)}`);
    }
  }
}

/**
 * The glide's wind-and-cloth loop and the wind under Quick Run, steered once per render from the hero's state:
 * the glide fades in when it starts, follows the glide speed (level and filters) and fades out on landing or
 * when the glide ends; the Quick Run wind lasts while it does. `live` = false (the pause menu) fades both out.
 */
export class MotionLoops {
  private glide = false;
  private rush = false;
  /** Heard from the hero's chest. Everything below is reused: update() runs every render. */
  private readonly at: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly glideOpts = { pos: this.at, attack: FOOTFALL.glide.attack, release: FOOTFALL.glide.release };
  private readonly rushOpts = { pos: this.at, attack: FOOTFALL.rushWind.attack, release: FOOTFALL.rushWind.release };
  private readonly changes: LoopChange[] = [];

  /** Steers both loops; returns the loops that turned on / off this render (the same array every call, read it right away). */
  update(sfx: Pick<Sfx, "loop">, p: LoopBody, live: boolean): readonly LoopChange[] {
    const flat = Math.hypot(p.vel.x, p.vel.z);
    const glide = p.motion === "glide", rush = p.motion === "rush";
    const changes = this.changes;
    changes.length = 0;
    if (glide !== this.glide || rush !== this.rush) {
      const speed = Math.round(Math.hypot(flat, p.vel.y) * 100) / 100;
      if (glide !== this.glide) changes.push({ loop: "glideWind", on: glide, speed });
      if (rush !== this.rush) changes.push({ loop: "rushWind", on: rush, speed });
    }
    this.glide = glide;
    this.rush = rush;
    this.at.x = p.pos.x;
    this.at.y = p.pos.y + 1;
    this.at.z = p.pos.z;
    const G = FOOTFALL.glide, R = FOOTFALL.rushWind;
    const gd = Math.min(1, Math.hypot(flat, p.vel.y) / G.fullSpeed);
    sfx.loop("glideWind", live && glide ? G.gain * (0.55 + 0.45 * gd) : 0, gd, this.glideOpts);
    const rd = Math.max(0, Math.min(1, (flat - R.fromSpeed) / (R.fullSpeed - R.fromSpeed)));
    sfx.loop("rushWind", live && rush ? R.gain * (0.5 + 0.5 * rd) : 0, rd, this.rushOpts);
    return changes;
  }
}

/** Fade (s) of the loops when the tab is hidden. */
const HIDE_FADE = 0.1;

/**
 * The loops are steered from the render loop, which the browser stops while the tab is hidden or minimised: a
 * glide or Quick Run wind would keep blowing. Hidden fades every loop out and releases it; once visible the next
 * render starts whichever the hero still needs, with its fade-in.
 */
export function silenceLoopsWhenHidden(doc: Pick<Document, "hidden" | "addEventListener">, sfx: Pick<Sfx, "stopLoops">): void {
  doc.addEventListener("visibilitychange", () => {
    if (doc.hidden) sfx.stopLoops(HIDE_FADE);
  });
}
