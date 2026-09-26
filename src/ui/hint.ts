/**
 * Places the click-to-play hint (M17) where it covers nothing, at any window shape. The HUD is a 16:9
 * frame letterboxed in the window, so the free space moves:
 *   1. a letterbox band below the HUD (portrait, 4:3) or beside it (ultra-wide) that fits the hint;
 *   2. otherwise the HUD's left edge, vertically centred between the top-left column and the command
 *      column; the top-left column (sandbox readout, Cells, frame data) hides while the hint shows if
 *      the two would touch, and the whole HUD hides as a last resort.
 * Runs only when the hint is shown or the window resizes (a few layout reads), never per frame.
 */
const GAP = 16;

type Box = { left: number; top: number; right: number; bottom: number };

const hits = (a: Box, b: Box): boolean => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
const empty = (b: Box): boolean => b.right - b.left <= 0 || b.bottom - b.top <= 0;

export class HintPlacer {
  constructor(private readonly hint: HTMLElement, private readonly hud: HTMLElement) {
    window.addEventListener("resize", () => this.update());
  }

  update(): void {
    const hud = this.hud.classList;
    hud.remove("hint-over", "hint-over-all");
    if (this.hint.hidden) return;
    const h = this.hint;
    delete h.dataset.place;
    const w = h.offsetWidth;
    const ht = h.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const frame = this.hud.getBoundingClientRect();
    const set = (place: string, x: number, y: number): void => {
      h.dataset.place = place;
      h.style.setProperty("--hint-x", `${Math.round(x)}px`);
      h.style.setProperty("--hint-y", `${Math.round(y)}px`);
    };
    // 1. letterbox bands
    const below = vh - frame.bottom;
    if (below >= ht + GAP * 2 && vw >= w + GAP * 2) return set("below", (vw - w) / 2, frame.bottom + (below - ht) / 2);
    const side = frame.left;
    if (side >= w + GAP * 2 && vh >= ht + GAP * 2) return set("side", (side - w) / 2, (vh - ht) / 2);
    // 2. over the HUD's left edge, between its top-left column and its command column
    const edge = frame.width * 0.028;
    const region = (sel: string): Box | null => {
      const e = this.hud.querySelector(sel);
      const r = e?.getBoundingClientRect();
      return r && !empty(r) ? r : null;
    };
    const tl = region(".tl");
    const bl = region(".bl");
    const x = frame.left + edge;
    const top = frame.top + edge;
    const bottom = (bl ? bl.top : frame.bottom - edge) - GAP;
    let y = Math.max(top, Math.min(frame.top + (frame.height - ht) / 2, bottom - ht));
    set("hud", x, y);
    let box: Box = { left: x, top: y, right: x + w, bottom: y + ht };
    if (tl && hits(box, tl)) {
      hud.add("hint-over"); // the sandbox readout comes back as soon as the mouse is captured
      y = Math.max(top, Math.min(frame.top + (frame.height - ht) / 2, bottom - ht));
      box = { left: x, top: y, right: x + w, bottom: y + ht };
    }
    const others = [".tc", ".tr", ".br", ".bl"].map(region).filter((r): r is Box => r !== null);
    if (others.some((r) => hits(box, r)) || box.bottom > frame.bottom || y + ht > vh) {
      hud.add("hint-over-all"); // too small for both: the hint alone until play starts
      set("hud", x, Math.max(GAP, (vh - ht) / 2));
    }
  }
}
