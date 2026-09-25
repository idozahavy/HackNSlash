import "./ui/fonts";
import "./ui/tokens.css";
import "./style.css";
import { readLaunchOptions } from "./core/params";
import { installDebugApi } from "./debug/debugApi";
import { Game } from "./game";

async function boot(): Promise<void> {
  const canvas = document.getElementById("view") as HTMLCanvasElement;
  const status = document.getElementById("status")!;
  const opts = readLaunchOptions(location.search);
  try {
    const game = await Game.create(canvas, opts);
    installDebugApi(game);
    game.start();
    status.hidden = true;
    const hint = document.getElementById("hint")!;
    // A refused pointer lock means free-mouse play (see KeyboardMouse), so the hint goes away too.
    const syncHint = () => { hint.hidden = document.pointerLockElement === canvas || game.keyboardMouse.lockRefused || game.input.scripted || opts.paused; };
    document.addEventListener("pointerlockchange", syncHint);
    document.addEventListener("pointerlockerror", () => queueMicrotask(syncHint));
    syncHint();
  } catch (e) {
    status.textContent = `Could not start: ${(e as Error).message}`;
    status.classList.add("error");
    throw e;
  }
}

void boot();
