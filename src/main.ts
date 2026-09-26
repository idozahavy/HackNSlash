import "./ui/fonts";
import "./ui/tokens.css";
import "./style.css";
import { readLaunchOptions } from "./core/params";
import { installDebugApi } from "./debug/debugApi";
import { Game } from "./game";
import { HintPlacer } from "./ui/hint";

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
    showError(status, e instanceof Error ? e.message : String(e));
    throw e;
  }
}

/** Turns the loading screen into the error screen (M16). The message goes in as text, never as HTML. */
function showError(status: HTMLElement, message: string): void {
  status.classList.add("error");
  status.setAttribute("role", "alert");
  const kicker = status.querySelector(".kicker");
  const title = status.querySelector(".title");
  const msg = status.querySelector<HTMLElement>(".msg");
  if (kicker) kicker.textContent = "Error";
  if (title) title.textContent = "Could not start";
  if (msg) {
    msg.textContent = message || "Unknown error.";
    msg.hidden = false;
  }
}

void boot();
