import { ACTIONS, noActions, type Action } from "./actions";
import { DEFAULT_BINDINGS, MOVE_KEYS, type Binding } from "./bindings";
import type { DeviceState, InputSource } from "./source";

const MOUSE_SENSITIVITY = 0.0022; // radians per pixel

/**
 * Keyboard + mouse. Click the canvas to capture the mouse (pointer lock) so it steers the camera.
 * Game keys have their browser default prevented while the game has focus (Space scrolling,
 * Tab focus hopping, the context menu on right click).
 */
export class KeyboardMouse implements InputSource {
  private keys = new Set<string>();
  private buttons = new Set<number>();
  private edges = noActions();
  private lookX = 0;
  private lookY = 0;
  private readonly gameCodes: Set<string>;

  constructor(private readonly canvas: HTMLCanvasElement, private readonly bindings = DEFAULT_BINDINGS) {
    this.gameCodes = new Set<string>([...Object.values(MOVE_KEYS).flat()]);
    for (const list of Object.values(bindings)) for (const b of list) if (b.kind === "key") this.gameCodes.add(b.code);
    this.attach();
  }

  get pointerLocked(): boolean {
    return document.pointerLockElement === this.canvas;
  }

  private attach(): void {
    const c = this.canvas;
    c.tabIndex = 0;
    c.addEventListener("click", () => {
      c.focus();
      if (!this.pointerLocked) {
        // Returns a promise in current browsers; a refusal (e.g. inside a sandboxed frame) is fine to ignore.
        const p = c.requestPointerLock() as unknown as Promise<void> | undefined;
        p?.catch(() => undefined);
      }
    });
    c.addEventListener("contextmenu", (e) => e.preventDefault());
    c.addEventListener("mousedown", (e) => {
      e.preventDefault();
      if (!this.buttons.has(e.button)) this.markEdges({ kind: "mouse", button: e.button });
      this.buttons.add(e.button);
    });
    window.addEventListener("mouseup", (e) => this.buttons.delete(e.button));
    window.addEventListener("mousemove", (e) => {
      if (!this.pointerLocked) return;
      // Browsers occasionally report huge spikes right after locking; clamp them.
      this.lookX += Math.max(-200, Math.min(200, e.movementX)) * MOUSE_SENSITIVITY;
      this.lookY += Math.max(-200, Math.min(200, e.movementY)) * MOUSE_SENSITIVITY;
    });
    window.addEventListener("keydown", (e) => {
      if (!this.gameHasFocus() || !this.gameCodes.has(e.code)) return;
      e.preventDefault();
      if (!e.repeat && !this.keys.has(e.code)) this.markEdges({ kind: "key", code: e.code });
      this.keys.add(e.code);
    });
    window.addEventListener("keyup", (e) => this.keys.delete(e.code));
    // Losing focus must not leave keys stuck down.
    window.addEventListener("blur", () => {
      this.keys.clear();
      this.buttons.clear();
    });
  }

  private gameHasFocus(): boolean {
    return this.pointerLocked || document.activeElement === this.canvas;
  }

  private markEdges(b: Binding): void {
    for (const a of ACTIONS) if (this.bindings[a].some((x) => sameBinding(x, b))) this.edges[a] = true;
  }

  private isHeld(action: Action): boolean {
    return this.bindings[action].some((b) => (b.kind === "key" ? this.keys.has(b.code) : this.buttons.has(b.button)));
  }

  poll(): DeviceState {
    const held = noActions();
    for (const a of ACTIONS) held[a] = this.isHeld(a);
    const pressed = this.edges;
    this.edges = noActions();
    const down = (codes: readonly string[]) => codes.some((c) => this.keys.has(c));
    let moveX = (down(MOVE_KEYS.right) ? 1 : 0) - (down(MOVE_KEYS.left) ? 1 : 0);
    let moveY = (down(MOVE_KEYS.forward) ? 1 : 0) - (down(MOVE_KEYS.back) ? 1 : 0);
    const len = Math.hypot(moveX, moveY);
    if (len > 1) { moveX /= len; moveY /= len; }
    return { held, pressed, moveX, moveY };
  }

  consumeLook(): { dx: number; dy: number } {
    const out = { dx: this.lookX, dy: this.lookY };
    this.lookX = 0;
    this.lookY = 0;
    return out;
  }
}

function sameBinding(a: Binding, b: Binding): boolean {
  return a.kind === "key" ? b.kind === "key" && a.code === b.code : b.kind === "mouse" && a.button === b.button;
}
