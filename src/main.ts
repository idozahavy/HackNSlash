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
    const syncHint = () => { hint.hidden = document.pointerLockElement === canvas || game.input.scripted || opts.paused; };
    document.addEventListener("pointerlockchange", syncHint);
    syncHint();
  } catch (e) {
    status.textContent = `Could not start: ${(e as Error).message}`;
    status.classList.add("error");
    throw e;
  }
}

void boot();
