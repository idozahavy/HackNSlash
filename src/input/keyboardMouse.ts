import { ACTIONS, noActions, type Action } from "./actions";
import { DEFAULT_BINDINGS, MOVE_KEYS, WHEEL_BINDINGS, type Binding } from "./bindings";
import type { DeviceState, InputSource } from "./source";

const MOUSE_SENSITIVITY = 0.0022; // radians per pixel

/**
 * Turns wheel deltas into notches: a mouse wheel click (~100 px) is one notch; a trackpad's stream of
 * small deltas adds up to one notch per `NOTCH` px, and a pause of `IDLE_MS` forgets a partial scroll.
 */
export class WheelNotches {
  static readonly NOTCH = 50;
  static readonly IDLE_MS = 250;
  private acc = 0;
  private last = -Infinity;

  /** `deltaMode` 0 = pixels, 1 = lines, 2 = pages. Returns +1 (down), -1 (up) or 0. */
  add(deltaY: number, deltaMode: number, now: number): 1 | -1 | 0 {
    if (!Number.isFinite(deltaY) || deltaY === 0) return 0;
    if (now - this.last > WheelNotches.IDLE_MS) this.acc = 0;
    this.last = now;
    const px = deltaMode === 1 ? deltaY * 40 : deltaMode === 2 ? deltaY * 400 : deltaY;
    if (Math.sign(px) !== Math.sign(this.acc)) this.acc = 0; // direction changed: start over
    this.acc += px;
    if (Math.abs(this.acc) < WheelNotches.NOTCH) return 0;
    const dir = this.acc > 0 ? 1 : -1;
    this.acc = 0;
    return dir;
  }
}

/** PointerEvent.buttons bit -> MouseEvent.button number (left, right, middle, back, forward). */
const BUTTON_BITS: ReadonlyArray<[bit: number, button: number]> = [[1, 0], [2, 2], [4, 1], [8, 3], [16, 4]];

/**
 * Keyboard + mouse. Click the canvas to capture the mouse (pointer lock) so it steers the camera.
 *
 * Mouse buttons come from Pointer Events and the `buttons` bitmask, never from mousedown/mouseup:
 * the browser suppresses those compatibility events while a button is held if anyone cancels the
 * pointerdown, and a second button pressed during a hold arrives only as a pointermove.
 * Syncing the bitmask on every pointer event handles holds and chords the same way.
 *
 * If the browser refuses pointer lock (some embedded browsers do), the mouse still steers the camera
 * while it is over the canvas and clicks still count ("free mouse" fallback).
 */
export class KeyboardMouse implements InputSource {
  private keys = new Set<string>();
  private buttons = new Set<number>();
  private edges = noActions();
  private lookX = 0;
  private lookY = 0;
  private readonly wheel = new WheelNotches();
  private readonly gameCodes: Set<string>;
  /** Pointer lock was refused; use free-mouse look until a lock succeeds. */
  lockRefused = false;

  constructor(private readonly canvas: HTMLCanvasElement, private readonly bindings = DEFAULT_BINDINGS) {
    this.gameCodes = new Set<string>([...Object.values(MOVE_KEYS).flat()]);
    for (const list of Object.values(bindings)) for (const b of list) if (b.kind === "key") this.gameCodes.add(b.code);
    this.attach();
  }

  get pointerLocked(): boolean {
    return document.pointerLockElement === this.canvas;
  }

  /** Mouse buttons and look count only once the mouse is captured (or capture is impossible). */
  private get mouseActive(): boolean {
    return this.pointerLocked || this.lockRefused;
  }

  private attach(): void {
    const c = this.canvas;
    c.tabIndex = 0;
    c.addEventListener("click", () => {
      c.focus();
      if (!this.pointerLocked) {
        // Returns a promise in current browsers; a refusal is reported through pointerlockerror.
        const p = c.requestPointerLock() as unknown as Promise<void> | undefined;
        p?.catch(() => undefined);
      }
    });
    document.addEventListener("pointerlockchange", () => {
      if (this.pointerLocked) this.lockRefused = false;
      else this.buttons.clear(); // releasing capture (Esc) must not leave a button held
    });
    document.addEventListener("pointerlockerror", () => { this.lockRefused = true; });
    c.addEventListener("contextmenu", (e) => e.preventDefault());
    // No middle-click autoscroll or text selection from the canvas. Cancelling mousedown (not
    // pointerdown) keeps every later mouse and pointer event flowing.
    c.addEventListener("mousedown", (e) => e.preventDefault());
    // Back / forward mouse buttons are game buttons, not history navigation.
    window.addEventListener("mouseup", (e) => { if (e.button === 3 || e.button === 4) e.preventDefault(); });
    c.addEventListener("pointerdown", (e) => this.syncButtons(e));
    window.addEventListener("pointerup", (e) => { if (e.button === 3 || e.button === 4) e.preventDefault(); this.syncButtons(e); });
    window.addEventListener("pointermove", (e) => {
      this.syncButtons(e);
      const look = this.pointerLocked || (this.lockRefused && e.target === c);
      if (!look) return;
      // Browsers occasionally report huge spikes right after locking; clamp them.
      this.lookX += Math.max(-200, Math.min(200, e.movementX)) * MOUSE_SENSITIVITY;
      this.lookY += Math.max(-200, Math.min(200, e.movementY)) * MOUSE_SENSITIVITY;
    });
    // The wheel switches the lock-on target (round 8): each notch is a press of lockNext (down) / lockPrev
    // (up). Never scroll the page from the canvas; only a captured mouse drives the game.
    c.addEventListener("wheel", (e) => {
      e.preventDefault();
      if (!this.mouseActive) return;
      // Shift is Quick Run (decision 2a), and browsers turn Shift + wheel into a sideways scroll (deltaX,
      // deltaY 0): read it as the vertical wheel so the target still switches while running.
      const dy = e.deltaY !== 0 ? e.deltaY : e.shiftKey ? e.deltaX : 0;
      const dir = this.wheel.add(dy, e.deltaMode, e.timeStamp);
      if (dir === 0) return;
      for (const a of ACTIONS) if (WHEEL_BINDINGS[a] === dir) this.edges[a] = true;
    }, { passive: false });
    window.addEventListener("keydown", (e) => {
      this.syncShift(e);
      if (!this.gameHasFocus() || !this.gameCodes.has(e.code)) return;
      e.preventDefault();
      if (!e.repeat && !this.keys.has(e.code)) this.markEdges({ kind: "key", code: e.code });
      this.keys.add(e.code);
    });
    window.addEventListener("keyup", (e) => {
      this.keys.delete(e.code);
      this.syncShift(e);
    });
    // Losing focus must not leave keys stuck down.
    window.addEventListener("blur", () => {
      this.keys.clear();
      this.buttons.clear();
    });
  }

  /**
   * Quick Run is held Shift (decision 2a), and a key is released only by its own keyup, which Windows can drop
   * (both Shifts held): any key event that reports Shift up clears it, so Quick Run never sticks.
   */
  private syncShift(e: KeyboardEvent): void {
    if (e.shiftKey) return;
    this.keys.delete("ShiftLeft");
    this.keys.delete("ShiftRight");
  }

  /** Makes the held-button set match the event's bitmask; newly pressed buttons fire action edges. */
  private syncButtons(e: PointerEvent): void {
    if (e.pointerType === "touch") return;
    const active = this.mouseActive;
    for (const [bit, button] of BUTTON_BITS) {
      const down = active && (e.buttons & bit) !== 0;
      if (down && !this.buttons.has(button)) {
        this.buttons.add(button);
        this.markEdges({ kind: "mouse", button });
      } else if (!down) {
        this.buttons.delete(button);
      }
    }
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
