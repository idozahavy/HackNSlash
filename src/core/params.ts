import { DIFFICULTIES, isDifficulty, type Difficulty } from "../combat/difficulty";
import { LOOK_NAMES, type LookName } from "../view/looks";
import { parseScript, type ScriptStep } from "../input/scriptInput";

/** arena: the round training plaza (default). field: the free-roam terrain + ruins (round 9). */
export const SCENE_NAMES = ["arena", "field"] as const;
export type SceneName = (typeof SCENE_NAMES)[number];

/**
 * External 3D models (design/models/README.md): on = the files in public/models (default), off = the built-in
 * primitive models only, fixtures = the test fixtures in design/models/fixtures (dev server only).
 */
export const MODEL_SOURCES = ["on", "off", "fixtures"] as const;
export type ModelSource = (typeof MODEL_SOURCES)[number];

export interface LaunchOptions {
  seed: number;
  look: LookName;
  /** Start paused: tools drive the sim through window.__game instead of the render loop. */
  paused: boolean;
  debug: boolean;
  script: ScriptStep[] | null;
  scene: SceneName;
  models: ModelSource;
  /**
   * `ai=` / `damage=`: the Enemy AI and Damage difficulty for this page load (captures and tests pin them), over the
   * stored settings; null = the stored settings.
   */
  aiDifficulty: Difficulty | null;
  damageDifficulty: Difficulty | null;
}

const MAX_SCRIPT_CHARS = 64_000;

/**
 * URL parameters are untrusted input (anyone can craft a link). Every value is validated and
 * bounded; anything malformed falls back to the default and is reported in the console.
 */
export function readLaunchOptions(search: string): LaunchOptions {
  const q = new URLSearchParams(search);
  const opts: LaunchOptions = {
    seed: Math.floor(Math.random() * 1e9),
    look: "plaza",
    paused: q.get("paused") === "1",
    debug: q.get("debug") === "1",
    script: null,
    scene: "arena",
    models: "on",
    aiDifficulty: null,
    damageDifficulty: null,
  };
  const seed = q.get("seed");
  if (seed !== null) {
    if (/^\d{1,9}$/.test(seed)) opts.seed = Number(seed);
    else console.warn(`[params] ignored seed "${seed.slice(0, 20)}": expected 1-9 digits`);
  }
  const look = q.get("look");
  if (look !== null) {
    if ((LOOK_NAMES as readonly string[]).includes(look)) opts.look = look as LookName;
    else console.warn(`[params] ignored look "${look.slice(0, 20)}": expected ${LOOK_NAMES.join(", ")}`);
  }
  const scene = q.get("scene");
  if (scene !== null) {
    if ((SCENE_NAMES as readonly string[]).includes(scene)) opts.scene = scene as SceneName;
    else console.warn(`[params] ignored scene "${scene.slice(0, 20)}": expected ${SCENE_NAMES.join(", ")}`);
  }
  const models = q.get("models");
  if (models !== null) {
    if ((MODEL_SOURCES as readonly string[]).includes(models)) opts.models = models as ModelSource;
    else console.warn(`[params] ignored models "${models.slice(0, 20)}": expected ${MODEL_SOURCES.join(", ")}`);
  }
  for (const [key, field] of [["ai", "aiDifficulty"], ["damage", "damageDifficulty"]] as const) {
    const v = q.get(key);
    if (v === null) continue;
    if (isDifficulty(v)) opts[field] = v;
    else console.warn(`[params] ignored ${key} "${v.slice(0, 20)}": expected ${DIFFICULTIES.join(", ")}`);
  }
  const script = q.get("script");
  if (script !== null) {
    try {
      if (script.length > MAX_SCRIPT_CHARS) throw new Error(`longer than ${MAX_SCRIPT_CHARS} characters`);
      opts.script = parseScript(JSON.parse(script));
    } catch (e) {
      console.warn(`[params] ignored script: ${(e as Error).message}`);
    }
  }
  return opts;
}
