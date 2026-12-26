/**
 * Frame-data panel (sandbox tool, decision round 4b): the hero's current or last move on a timeline
 * (startup / active windows / recovery, cancel- and interrupt-from markers, the chain and pause windows
 * after it ends) with a live cursor, its numbers, and the last enemy attack's telegraph. Sits in the HUD's
 * top-left column under the readout, never over the centre. Reads state only; rebuilds its segments
 * when the move changes and otherwise moves one transform per frame.
 */
import "./framePanel.css";
import { findFrameData } from "../combat/framedata";
import type { EnemyView, FighterView } from "../combat/types";
import { moveTimeline, signed, type FrameTimeline } from "./frameTimeline";

export interface FrameSource {
  readonly frame: number;
  readonly player: { readonly combat: FighterView };
  readonly targets: readonly { readonly alive: boolean; readonly enemy?: EnemyView }[];
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent?: Element, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  parent?.appendChild(e);
  return e;
}

const pct = (n: number, span: number): string => `${((n / span) * 100).toFixed(3)}%`;

export class FramePanel {
  readonly root: HTMLElement;
  private enabled = false;
  private readonly table: HTMLElement;
  private readonly name: HTMLElement;
  private readonly track: HTMLElement;
  private readonly segs: HTMLElement;
  private readonly marks: HTMLElement;
  private readonly cursor: HTMLElement;
  private readonly after: HTMLElement;
  private readonly stats: Record<"startup" | "active" | "recovery" | "total" | "onhit" | "damage", HTMLElement>;
  private readonly note: HTMLElement;
  private readonly enemy: HTMLElement;
  private readonly empty: HTMLElement;
  private tl: FrameTimeline | null = null;
  private moveId = "";
  private running = false;
  private endFrame = 0;
  private cursorAt = Number.NaN;
  private enemyText = "";

  constructor() {
    const r = (this.root = el("section", "hud-frames"));
    r.hidden = true;
    const hd = el("div", "hd", r);
    el("span", "", hd, "Frame data");
    this.table = el("small", "tag", hd);
    this.name = el("div", "move", r);
    this.empty = el("p", "msg", r, "Attack to see a move's frames.");
    this.track = el("div", "track", r);
    this.segs = el("div", "segs", this.track);
    this.marks = el("div", "marks", this.track);
    const cur = (this.cursor = el("i", "cursor", this.track));
    el("b", "", cur);
    this.after = el("div", "after", r);
    const grid = el("dl", "stats", r);
    const stat = (label: string): HTMLElement => {
      const d = el("div", "", grid);
      el("dt", "", d, label);
      return el("dd", "", d, "—");
    };
    this.stats = { startup: stat("Startup"), active: stat("Active"), recovery: stat("Recovery"), total: stat("Total"), onhit: stat("On hit"), damage: stat("Damage") };
    this.note = el("p", "note", r);
    this.enemy = el("p", "enemy", r);
    this.track.hidden = true;
    this.after.hidden = true;
  }

  get isEnabled(): boolean {
    return this.enabled;
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    this.root.hidden = !on;
  }

  /** Another scene's World from here on: empty until the hero's next move there. */
  reset(): void {
    this.tl = null;
    this.moveId = "";
    this.running = false;
    this.endFrame = 0;
    this.setCursor(Number.NaN);
    this.enemyText = "";
    this.name.textContent = this.table.textContent = this.note.textContent = this.enemy.textContent = "";
    for (const e of Object.values(this.stats)) e.textContent = "—";
    this.empty.hidden = false;
    this.track.hidden = this.after.hidden = true;
  }

  /** Once per render. */
  update(src: FrameSource): void {
    if (!this.enabled) return;
    const c = src.player.combat;
    const id = c.move?.id ?? "";
    if (id) {
      if (id !== this.moveId) this.show(id);
      this.running = true;
      this.setCursor(c.frame);
    } else if (this.running) {
      this.running = false;
      this.endFrame = src.frame;
    }
    if (!this.running && this.tl) {
      const t = this.tl.total + (src.frame - this.endFrame);
      this.setCursor(t <= this.tl.span ? t : Number.NaN);
    }
    this.updateEnemy(src);
  }

  private setCursor(f: number): void {
    if (f === this.cursorAt || (Number.isNaN(f) && Number.isNaN(this.cursorAt))) return;
    this.cursorAt = f;
    if (Number.isNaN(f) || !this.tl) {
      this.cursor.hidden = true;
      return;
    }
    this.cursor.hidden = false;
    this.cursor.style.transform = `translateX(${pct(Math.min(f, this.tl.span), this.tl.span)})`;
  }

  private show(id: string): void {
    this.moveId = id;
    const tl = (this.tl = moveTimeline(id));
    this.empty.hidden = tl !== null;
    this.track.hidden = tl === null;
    this.after.hidden = tl === null;
    if (!tl) {
      this.name.textContent = id;
      return;
    }
    this.name.textContent = tl.name;
    this.table.textContent = tl.table || "Move";
    this.segs.replaceChildren();
    for (const s of tl.segs) {
      const i = el("i", `seg ${s.kind}`, this.segs);
      i.style.setProperty("--a", pct(s.from, tl.span));
      i.style.setProperty("--w", pct(s.to - s.from, tl.span));
    }
    this.marks.replaceChildren();
    const mark = (at: number, cls: string, label: string): void => {
      const m = el("i", `mark ${cls}`, this.marks);
      m.style.setProperty("--a", pct(at, tl.span));
      el("b", "", m, label);
    };
    if (tl.bufferFrom !== null && tl.bufferFrom < tl.cancelFrom) {
      const b = el("i", "buffer", this.marks);
      b.style.setProperty("--a", pct(tl.bufferFrom, tl.span));
      b.style.setProperty("--w", pct(tl.cancelFrom - tl.bufferFrom, tl.span));
    }
    mark(tl.cancelFrom, "cancel", "C");
    if (tl.interruptFrom !== tl.cancelFrom) mark(tl.interruptFrom, "interrupt", "I");
    mark(tl.total, "end", "");
    this.after.replaceChildren();
    const legend = (cls: string, text: string): void => {
      const s = el("span", "", this.after);
      el("i", `sw ${cls}`, s);
      s.append(text);
    };
    legend("startup", "Startup");
    legend("active", "Active");
    legend("recovery", "Recovery");
    if (tl.span > tl.total) {
      legend("chain", "Chain");
      legend("pause", "Pause");
    }
    const f = (n: number | null): string => (n === null ? "—" : `${n}f`);
    this.stats.startup.textContent = f(tl.startup);
    this.stats.active.textContent = f(tl.active);
    this.stats.recovery.textContent = f(tl.recovery);
    this.stats.total.textContent = f(tl.total);
    this.stats.onhit.textContent = tl.onHit !== null ? signed(tl.onHit) : tl.knockdown ? "KD" : "—";
    this.stats.damage.textContent = tl.damage > 0 ? String(Math.round(tl.damage)) : "—";
    const notes = [`C cancel ${tl.cancelFrom}f`];
    if (tl.interruptFrom !== tl.cancelFrom) notes.push(`I interrupt ${tl.interruptFrom}f`);
    if (tl.landing) notes.push(tl.landing);
    if (tl.note) notes.push(tl.note);
    this.note.textContent = notes.join(" · ");
    this.cursorAt = Number.NaN;
  }

  /** The newest enemy attack: name, telegraph, startup (one line; changes only when the attack does). */
  private updateEnemy(src: FrameSource): void {
    let best: EnemyView | null = null;
    for (const t of src.targets) {
      const e = t.enemy;
      if (!t.alive || !e?.move) continue;
      if (!best || e.frame < best.frame) best = e;
    }
    if (!best?.move) return;
    const key = best.move.id;
    if (key === this.enemyText) return;
    this.enemyText = key;
    const fd = findFrameData(key);
    const parts = [`Enemy ${best.move.name}`];
    if (fd?.tell !== undefined) parts.push(`tell ${fd.tell}f`);
    if (fd?.startup !== null && fd?.startup !== undefined) parts.push(`startup ${fd.startup}f`);
    if (fd) parts.push(`total ${fd.total}f`);
    this.enemy.textContent = parts.join(" · ");
  }
}
