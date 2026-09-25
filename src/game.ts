import HavokPhysics from "@babylonjs/havok";
import { playEvents } from "./audio/eventSounds";
import { Sfx } from "./audio/sfx";
import { PLAYER_ID } from "./combat/types";
import { FixedLoop } from "./core/loop";
import type { LaunchOptions } from "./core/params";
import { loadSettings } from "./core/settings";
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

  private constructor(
    readonly stage: Stage,
    readonly world: World,
    readonly view: View,
    readonly input: InputHub,
    readonly keyboardMouse: KeyboardMouse,
    readonly sfx: Sfx,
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
        this.stage.scene.render();
      },
    });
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
    const game = new Game(stage, world, view, input, km, sfx);
    game.loop.paused = opts.paused;
    await stage.scene.whenReadyAsync();
    return game;
  }

  start(): void {
    const engine = this.stage.engine;
    engine.runRenderLoop(() => this.loop.tick(engine.getDeltaTime() / 1000));
    window.addEventListener("resize", () => engine.resize());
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
