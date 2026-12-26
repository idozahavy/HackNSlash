import "./ui/fonts";
import "./ui/tokens.css";
import "./style.css";
import { readLaunchOptions } from "./core/params";
import { installDebugApi } from "./debug/debugApi";
import { Game } from "./game";
import { HintPlacer } from "./ui/hint";
import { StatusScreen } from "./ui/status";

async function boot(): Promise<void> {
  const canvas = document.getElementById("view") as HTMLCanvasElement;
  const status = new StatusScreen(document.getElementById("status")!);
  const opts = readLaunchOptions(location.search);
  try {
    const game = await Game.create(canvas, opts, status);
    installDebugApi(game);
    game.start();
    status.hide();
    const hint = document.getElementById("hint")!;
    // A refused pointer lock means free-mouse play (see KeyboardMouse), so the hint goes away too.
    // The pause menu has its own Resume, so the hint hides while it is open.
    // The hint never covers the HUD: HintPlacer finds free space for it at every window shape.
    const placer = new HintPlacer(hint, game.hud.root);
    const syncHint = () => {
      hint.hidden = document.pointerLockElement === canvas || game.keyboardMouse.lockRefused || game.input.scripted || opts.paused || game.menu.isOpen;
      placer.update();
    };
    void document.fonts?.ready.then(() => placer.update());
    game.onMenuChange = syncHint;
    document.addEventListener("pointerlockchange", syncHint);
    document.addEventListener("pointerlockerror", () => queueMicrotask(syncHint));
    syncHint();
  } catch (e) {
    status.error("Could not start", e instanceof Error ? e.message : String(e));
    throw e;
  }
}

void boot();
