import type { GaitKind, GameEvent, Surface } from "../combat/events";
import { PLAYER_ID, type Vec3 } from "../combat/types";
import { Rng } from "../core/rng";
import { FieldGround, type Ground, type Solid, type SolidKind } from "./ground";
import { insideZone, ZONES } from "./terrain";

/**
 * Running and gliding sounds (user request "add running and gliding sounds"; defaults the user can retune):
 * every number of the feature in one table. The gait clock below reads the cadence / gait / contact rows; the
 * audio (audio/footsteps.ts) reads the rest. Recipe synthesis (filters, envelopes) stays in audio/recipes.ts.
 */
export const FOOTFALL = {
  /**
   * Steps per second by ground speed (m/s), linear between the points (held past the ends), for the decision #13
   * speeds: a walk at 3 m/s 2.4 steps/s (1.25 m a step), the run at 11.25 m/s 5 (2.25 m), Quick Run at 18 m/s 6
   * (3 m). The rig's legs follow this clock and swing by the stride (speed / cadence: heroRig runLayer), so the
   * sound and the feet stay together and the planted boot stays put.
   */
  cadence: [[0.5, 1.4], [3, 2.4], [11.25, 5], [18, 6]] as readonly (readonly [number, number])[],
  /** Below this ground speed (m/s) the legs stop (the rig's run layer fades out under 0.5 m/s too). */
  minSpeed: 0.5,
  /** Below this ground speed (m/s) a step is a walk: quieter and softer (a part-tilted stick: 60 % of the run). */
  walkBelow: 6.75,
  /**
   * Where in the cycle (0..1) the right foot plants; the left plants half a cycle later. The rig's leg swing
   * is sin(2 pi cycle): the right leg is straight under the hips (on the floor) at 0.5, and its boot first
   * reaches the floor a little before that (measured with `npm run step-log`).
   */
  contact: 0.44,
  /** Moving off after a stop: the cycle restarts this far (cycles) before a plant, so the first step comes quickly. */
  restartLead: 0.22,
  /** Stopped, acting or airborne this many frames: the next move-off restarts the cycle. */
  restartFrames: 12,
  /** In the air at least this many frames: the landing is a foot plant (its own land thud, no step on top). */
  landPlantFrames: 8,
  /** Shimmy: one hand grip per this many metres along the ledge (the view's hand-over-hand cycle). */
  shimmyGrip: 0.3,
  /** Per gait: gain multiplier and pitch (semitones). Walk soft and light, Quick Run heavier (lower, louder). */
  gait: {
    walk: { gain: 0.5, pitch: 1 },
    run: { gain: 0.8, pitch: 0 },
    rush: { gain: 1, pitch: -2 },
    hand: { gain: 0.3, pitch: 5 },
  } satisfies Record<GaitKind, { gain: number; pitch: number }>,
  /** The left foot vs the right: a touch lower and softer, so a run reads "da-dum", not a machine gun. */
  left: { gain: 0.88, pitch: -0.7 },
  /** Per-step seeded spread: +- semitones and +- dB (the recipe's filter / heel-toe spread comes from `tone`). */
  spread: { pitch: 0.6, db: 1.5 },
  /** Glide wind + cloth loop: level, fade-in / fade-out time constants (s), the glide speed (m/s) where it is fullest. */
  glide: { gain: 1, attack: 0.12, release: 0.16, fullSpeed: 14.6 },
  /** Quick Run wind under the steps: level, fades (s), drive from `fromSpeed` to `fullSpeed` (m/s; decision #13 speeds). */
  rushWind: { gain: 0.8, attack: 0.08, release: 0.22, fromSpeed: 9, fullSpeed: 18 },
};

/** What the gait reads from the hero (the sim's Player has all of it). */
export interface GaitBody {
  readonly pos: Vec3;
  /** Feet at the start of the step: a body held by hitstop or a wall does not step. */
  readonly prevPos: Vec3;
  readonly vel: Vec3;
  readonly grounded: boolean;
  readonly motion: string;
  readonly freeze: number;
  readonly hurtActive: boolean;
  readonly ko: boolean;
  readonly combat: { readonly state: string; readonly move: { readonly walk?: number } | null };
  readonly shimmy: { readonly dist: number };
  readonly ledge: { readonly on: boolean; readonly top: number; readonly nx: number; readonly nz: number };
}

const FEET = ["R", "L"] as const;

/** Steps per second at a ground speed (FOOTFALL.cadence, linear, held past its ends). */
export function cadenceAt(speed: number): number {
  const c = FOOTFALL.cadence;
  if (speed <= c[0]![0]) return c[0]![1];
  for (let i = 1; i < c.length; i++) {
    const [s1, r1] = c[i]!, [s0, r0] = c[i - 1]!;
    if (speed <= s1) return r0 + ((r1 - r0) * (speed - s0)) / (s1 - s0);
  }
  return c[c.length - 1]![1];
}

/**
 * The hero's run cycle as sim state (decision: footsteps sync to the run animation's foot contacts): a clock
 * that advances with ground speed while the legs run, and a footstep event each time a foot plants. The rig's
 * leg swing reads `at(alpha)` (render-interpolated), so the sound and the feet share one clock; stepped at
 * 60 Hz with the world, deterministic for a seed (its own Rng stream: the AI's rolls never shift).
 *
 * Steps only in locomotion: on the ground, free (no move but a walking hold, no charge / guard / hit reaction /
 * hitstop / knockout). A dodge roll keeps the legs cycling without steps; airborne, hanging, climbing and
 * gliding are silent (a shimmy grips with the hands instead).
 */
export class Gait {
  /** Run-cycle position in cycles (one cycle = a right and a left step); the rig's swing is sin(2 pi cycle). */
  cycle = 0;
  /** `cycle` at the start of the last step (render interpolation). */
  prevCycle = 0;
  /** Footsteps (and hand grips) so far: the step index in the events. */
  steps = 0;
  private still = FOOTFALL.restartFrames;
  private air = 0;
  private grip = -1;
  private readonly rng: Rng;

  constructor(seed: number, private readonly surface: (x: number, z: number, y: number) => Surface = () => "stone") {
    this.rng = new Rng((seed ^ 0x57e9f007) >>> 0);
  }

  /** The cycle at render time (alpha = interpolation between the last two steps). */
  at(alpha: number): number {
    return this.prevCycle + (this.cycle - this.prevCycle) * alpha;
  }

  step(b: GaitBody, frame: number, dt: number, emit: (e: GameEvent) => void): void {
    this.prevCycle = this.cycle;
    this.hands(b, frame, emit);
    if (!b.grounded) {
      this.air++;
      this.still++;
      return;
    }
    const airFrames = this.air;
    this.air = 0;
    const moved = dt > 0 ? Math.hypot(b.pos.x - b.prevPos.x, b.pos.z - b.prevPos.z) / dt : 0;
    const speed = Math.min(Math.hypot(b.vel.x, b.vel.z), moved);
    const walking = this.locomotion(b);
    if ((!walking && b.motion !== "dodge") || speed < FOOTFALL.minSpeed) {
      this.still++;
      return;
    }
    if (airFrames >= FOOTFALL.landPlantFrames) this.plant();
    else if (this.still >= FOOTFALL.restartFrames) this.restart();
    this.still = 0;
    const from = this.cycle;
    this.cycle += (cadenceAt(speed) / 2) * dt;
    if (!walking) return; // the roll: legs cycle, no steps
    const gait: GaitKind = b.motion === "rush" ? "rush" : speed < FOOTFALL.walkBelow ? "walk" : "run";
    for (const foot of FEET) {
      const at = FOOTFALL.contact + (foot === "L" ? 0.5 : 0);
      if (Math.floor(from - at) < Math.floor(this.cycle - at)) this.emitStep(b, foot, gait, this.surface(b.pos.x, b.pos.z, b.pos.y), frame, emit);
    }
  }

  /** On the ground and free to move its legs: no move (a walking hold is fine), charge, guard, hit reaction, hitstop or KO. */
  private locomotion(b: GaitBody): boolean {
    if (b.freeze > 0 || b.hurtActive || b.ko) return false;
    if (b.motion !== "run" && b.motion !== "rush" && b.motion !== "idle") return false;
    const c = b.combat;
    if (c.move) return c.move.walk !== undefined;
    return c.state !== "charge" && c.state !== "guard" && c.state !== "hurt";
  }

  /** Shimmy (round 11): a quiet hand grip each FOOTFALL.shimmyGrip m along the ledge. */
  private hands(b: GaitBody, frame: number, emit: (e: GameEvent) => void): void {
    if (b.motion !== "shimmy" && b.motion !== "hang") {
      this.grip = -1;
      return;
    }
    const k = Math.floor(b.shimmy.dist / FOOTFALL.shimmyGrip);
    if (b.motion === "shimmy" && this.grip >= 0 && k !== this.grip) {
      const l = b.ledge;
      // the hands are on the ledge top, a little into the wall from the hanging body
      const surface = l.on ? this.surface(b.pos.x - l.nx * 0.6, b.pos.z - l.nz * 0.6, l.top) : "stone";
      this.emitStep(b, "hand", "hand", surface, frame, emit);
    }
    this.grip = k;
  }

  /** A landing is a foot plant: the cycle jumps to the nearest plant (silent: the land thud plays), the next step comes half a cycle on. */
  private plant(): void {
    const d = (((this.cycle - FOOTFALL.contact) % 0.5) + 0.5) % 0.5;
    // a hair past the plant, so rounding can never count it as a crossing this step
    this.cycle += (d < 0.25 ? -d : 0.5 - d) + 1e-6;
    this.prevCycle = this.cycle;
  }

  /** Moving off from a stop: the first plant comes FOOTFALL.restartLead cycles in (the legs were faded out, no pop). */
  private restart(): void {
    const base = Math.ceil(this.cycle - FOOTFALL.contact + FOOTFALL.restartLead);
    this.cycle = base + FOOTFALL.contact - FOOTFALL.restartLead;
    this.prevCycle = this.cycle;
  }

  private emitStep(b: GaitBody, foot: "L" | "R" | "hand", gait: GaitKind, surface: Surface, frame: number, emit: (e: GameEvent) => void): void {
    const jitter = this.rng.range(-1, 1), tone = this.rng.next();
    const cycle = Math.round((this.cycle - Math.floor(this.cycle)) * 1000) / 1000;
    emit({ type: "footstep", actor: PLAYER_ID, pos: { x: b.pos.x, y: b.pos.y, z: b.pos.z }, foot, surface, gait, frame, cycle, n: this.steps++, jitter, tone });
  }
}

/** The Giant Sword's parts ring like steel underfoot; every other solid is masonry. */
const METAL: ReadonlySet<SolidKind> = new Set(["blade", "guard", "grip", "pommel"]);

function contains(sd: Solid, x: number, z: number): boolean {
  const dx = x - sd.x, dz = z - sd.z;
  if (dx * dx + dz * dz > sd.r * sd.r) return false;
  return Math.abs(dx * sd.c - dz * sd.s) <= sd.hx && Math.abs(dx * sd.s + dz * sd.c) <= sd.hz;
}

/**
 * What the floor under feet at (x, y, z) is made of, from the level data the floor API already has (no physics
 * query): the arena's cobbles are stone; on the field, a solid's top (ruin walls, wall walk, stairs, tower,
 * bridge deck, Moon Gate) is stone, the Giant Sword is metal, a courtyard's paved floor is stone, and the open
 * terrain (grass, dirt paths, the dry riverbed) is earth. Called once per step, not per frame.
 */
export function surfaceAt(ground: Ground, x: number, z: number, y: number): Surface {
  if (!(ground instanceof FieldGround)) return "stone";
  const floor = ground.floorAt(x, z, y);
  if (floor > ground.terrainAt(x, z) + 1e-6) {
    for (const sd of ground.near(x, z)) {
      if (sd.y1 === floor && ground.on(sd) && contains(sd, x, z)) return METAL.has(sd.kind) ? "metal" : "stone";
    }
    return "stone";
  }
  for (const zn of ZONES) if (insideZone(zn, x, z)) return "stone";
  return "earth";
}
