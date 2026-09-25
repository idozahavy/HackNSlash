import HavokPhysics from "@babylonjs/havok";
import { playEvents } from "./audio/eventSounds";
import { Sfx } from "./audio/sfx";
import type { GameEvent } from "./combat/events";
import { PLAYER_ID } from "./combat/types";
import { FixedLoop, STEP } from "./core/loop";
import type { LaunchOptions } from "./core/params";
import { loadSettings } from "./core/settings";
import { registerDebug } from "./debug/debugApi";
import { installDebugView, type DebugViewHook } from "./debugview/devhook";
import { Hud } from "./hud/hud";
import { buildHudState, createHudState } from "./hud/hudState";
import { HUD_PRESETS, hudPreset, isHudPreset } from "./hud/presets";
import { Gamepad } from "./input/gamepad";
import { InputHub } from "./input/inputHub";
import { KeyboardMouse } from "./input/keyboardMouse";
import { ScriptInput } from "./input/scriptInput";
import { hitstopFramesFromMs, World } from "./sim/world";
import { setArea } from "./ui/area";
import { Stage } from "./view/stage";
import { View } from "./view/view";

/** Wires input -> fixed-step world -> view, and runs the render loop. */
export class Game {
  readonly loop: FixedLoop;
  private lastRealDt = 1 / 60;
  /** Reused every render (buildHudState fills it in place). */
  private readonly hudState = createHudState();
  private hudHidden = false;
  /** Sim time (s) of the last HUD draw: the HUD's motion runs on sim time, so paused captures are deterministic. */
  private hudClock = 0;
  /** Hitbox / hurtbox overlay (__game.hitboxes(true)); costs nothing while off. */
  private readonly debugView: DebugViewHook;

  private constructor(
    readonly stage: Stage,
    readonly world: World,
    readonly view: View,
    readonly input: InputHub,
    readonly keyboardMouse: KeyboardMouse,
    readonly sfx: Sfx,
    readonly hud: Hud,
  ) {
    this.loop = new FixedLoop({
      step: (dt) => this.world.step(this.input.sample(this.view.camera.yaw), dt),
      render: (alpha, realDt) => {
        this.lastRealDt = realDt;
        const events = this.world.drainEvents();
        this.view.render(alpha, realDt, this.input.consumeLook(), events);
        const cam = this.stage.camera.position;
        this.sfx.setListener({ x: cam.x, y: cam.y, z: cam.z }, this.view.camera.yaw);
        playEvents(this.sfx, events, (id) => this.actorPos(id));
        setArea(this.stage.lookName);
        this.drawHud(events, alpha);
        this.debugView.update(alpha);
        this.stage.scene.render();
      },
    });
    this.debugView = installDebugView(this);
  }

  static async create(canvas: HTMLCanvasElement, opts: LaunchOptions): Promise<Game> {
    const stage = Stage.create(canvas);
    const havok = await HavokPhysics();
    const settings = loadSettings();
    const world = new World(stage.scene, havok, opts.seed, { hitstopFrames: hitstopFramesFromMs(settings.hitstopMs) });
    const view = new View(stage, world, opts.look, settings);
    const km = new KeyboardMouse(canvas);
    const input = new InputHub([km, new Gamepad()]);
    if (opts.script) input.setScript(new ScriptInput(opts.script));
    const sfx = new Sfx();
    sfx.setVolume(settings.masterVolume, settings.sfxVolume);
    // Browsers keep audio suspended until a user gesture on the page.
    const unlock = () => sfx.unlock();
    canvas.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);
    const game = new Game(stage, world, view, input, km, sfx, new Hud(document.body));
    registerDebug("hudDemo", (preset: unknown) => game.hudDemo(preset));
    game.loop.paused = opts.paused;
    await stage.scene.whenReadyAsync();
    return game;
  }

  start(): void {
    const engine = this.stage.engine;
    engine.runRenderLoop(() => this.loop.tick(engine.getDeltaTime() / 1000));
    window.addEventListener("resize", () => engine.resize());
  }

  /**
   * HUD after the view, once per render: a forced demo state, or the sim read through buildHudState.
   * Its clock is sim time (frame + interpolation alpha): smooth at any refresh rate, frozen while the
   * loop is paused, so tool captures are deterministic.
   */
  private drawHud(events: readonly GameEvent[], alpha: number): void {
    const now = (this.world.frame + alpha) * STEP;
    const dt = Math.max(0, now - this.hudClock);
    this.hudClock = now;
    if (this.hudHidden) return;
    const layout = this.view.settings.healthLayout;
    this.hud.update(this.hud.demo ?? buildHudState(this.world, { area: this.stage.lookName, layout, events }, this.hudState), dt);
  }

  /**
   * Debug (__game.hudDemo): force a HUD preset for captures ("full", "cells", ... see HUD_PRESETS),
   * "live" for sim data again, or "hidden" to drop the HUD (perf comparisons).
   */
  hudDemo(preset: unknown): { preset: string } {
    if (preset !== "live" && preset !== "hidden" && !isHudPreset(preset)) throw new Error(`hudDemo(preset): one of live, hidden, ${HUD_PRESETS.join(", ")}`);
    this.hudHidden = preset === "hidden";
    this.hud.root.hidden = this.hudHidden;
    this.hud.demo = isHudPreset(preset) ? hudPreset(preset, this.stage.lookName, this.view.settings.healthLayout) : null;
    this.hud.snap();
    this.loop.advance(0);
    return { preset };
  }

  private actorPos(id: number): { x: number; y: number; z: number } | null {
    if (id === PLAYER_ID) return this.world.player.pos;
    return this.world.targets.find((t) => t.id === id)?.pos ?? null;
  }

  get fps(): number {
    return this.stage.engine.getFps();
  }

  get frameMs(): number {
    return this.lastRealDt * 1000;
  }
}
