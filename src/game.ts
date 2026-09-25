import HavokPhysics from "@babylonjs/havok";
import { FixedLoop } from "./core/loop";
import type { LaunchOptions } from "./core/params";
import { loadSettings } from "./core/settings";
import { Gamepad } from "./input/gamepad";
import { InputHub } from "./input/inputHub";
import { KeyboardMouse } from "./input/keyboardMouse";
import { ScriptInput } from "./input/scriptInput";
import { World } from "./sim/world";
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
  ) {
    this.loop = new FixedLoop({
      step: (dt) => this.world.step(this.input.sample(this.view.camera.yaw), dt),
      render: (alpha, realDt) => {
        this.lastRealDt = realDt;
        const events = this.world.drainEvents();
        this.view.render(alpha, realDt, this.input.consumeLook(), events);
        this.stage.scene.render();
      },
    });
  }

  static async create(canvas: HTMLCanvasElement, opts: LaunchOptions): Promise<Game> {
    const stage = Stage.create(canvas);
    const havok = await HavokPhysics();
    const world = new World(stage.scene, havok, opts.seed);
    const view = new View(stage, world, opts.look, loadSettings());
    const km = new KeyboardMouse(canvas);
    const input = new InputHub([km, new Gamepad()]);
    if (opts.script) input.setScript(new ScriptInput(opts.script));
    const game = new Game(stage, world, view, input, km);
    game.loop.paused = opts.paused;
    await stage.scene.whenReadyAsync();
    return game;
  }

  start(): void {
    const engine = this.stage.engine;
    engine.runRenderLoop(() => this.loop.tick(engine.getDeltaTime() / 1000));
    window.addEventListener("resize", () => engine.resize());
  }

  get fps(): number {
    return this.stage.engine.getFps();
  }

  get frameMs(): number {
    return this.lastRealDt * 1000;
  }
}
