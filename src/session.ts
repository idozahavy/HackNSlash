import type { Engine, HavokPlugin } from "@babylonjs/core";
import type { Settings } from "./core/settings";
import { installDebugView, type DebugViewHook } from "./debugview/devhook";
import { freePhysics, hitstopFramesFromMs, World, type CarryOver, type SceneKind } from "./sim/world";
import type { LookName } from "./view/looks";
import type { ModelSet } from "./view/models/modelSet";
import { Stage } from "./view/stage";
import { View } from "./view/view";

export interface SessionSpec {
  /** Kept across scenes: the engine (its canvas, compiled shaders) and the Havok wasm instance. */
  engine: Engine;
  havok: ConstructorParameters<typeof HavokPlugin>[1];
  seed: number;
  scene: SceneKind;
  look: LookName;
  /** The live settings object: the View keeps reading it, the World starts from its hitstop and difficulties. */
  settings: Settings;
  models: ModelSet;
  /** What the hero brings from the scene he leaves (World.carry); left out = a fresh start. */
  carry?: CarryOver;
}

/** A Stage whose constructor throws never reaches its caller, but its Babylon scene is on the engine already: that one goes again. */
function buildStage(engine: Engine): Stage {
  const before = [...engine.scenes];
  try {
    return new Stage(engine);
  } catch (e) {
    for (const s of [...engine.scenes]) if (!before.includes(s)) s.dispose();
    throw e;
  }
}

/**
 * Everything that belongs to one scene (arena or field) and goes with it: the Babylon scene with its rendering setup,
 * the sim world and the view, plus the sandbox debug views. The game holds one at a time; a scene switch builds the
 * next one beside it and disposes the old one once the new one can be shown (Game.switchScene).
 */
export class Session {
  readonly stage: Stage;
  readonly world: World;
  readonly view: View;
  readonly debugView: DebugViewHook;

  /** Builds the scene, all in one go (~0.3-2 s of main thread). Throws with nothing left behind when a part fails. */
  constructor(spec: SessionSpec) {
    const { settings } = spec;
    const stage = (this.stage = buildStage(spec.engine));
    let world: World | null = null;
    try {
      stage.models = spec.models;
      world = this.world = new World(stage.scene, spec.havok, spec.seed, {
        hitstopFrames: hitstopFramesFromMs(settings.hitstopMs), scene: spec.scene,
        aiDifficulty: settings.aiDifficulty, damageDifficulty: settings.damageDifficulty,
      });
      if (spec.carry) world.adopt(spec.carry);
      this.view = new View(stage, world, spec.look, settings);
      this.debugView = installDebugView(this);
    } catch (e) {
      if (world) world.dispose();
      else freePhysics(stage.scene); // the World itself failed half-way
      stage.dispose();
      throw e;
    }
  }

  get kind(): SceneKind {
    return this.world.sceneKind;
  }

  dispose(): void {
    this.world.dispose(); // before the Stage: its bodies are freed through the scene's physics engine
    this.stage.dispose();
  }
}
