/**
 * Pause menu (Twilight Stack 1.0.0; reference design/references/chosen.html M5): tabs Controls, Video,
 * Audio, HUD and Sandbox over an ink scrim. Console-style navigation: rows take the focus, up / down move,
 * left / right change the focused row, Enter / A activates, Esc / B backs out, Q / E or LB / RB switch
 * tabs. Mouse works on every control too. The menu only draws and calls its host; pausing the sim,
 * pointer lock and persistence are the host's job (game.ts).
 */
import "./menu.css";
import type { Settings } from "../../core/settings";
import type { Difficulty } from "../../combat/difficulty";
import type { EnemyKind } from "../../combat/types";
import type { LookName } from "../../view/looks";
import { ABILITIES, ABILITY_IDS, type AbilityDef } from "../../combat/abilities";
import { SPELLS, type LoadoutSlot } from "../../combat/decks";
import { spellIcon } from "../spellIcons";
import { bindingRows, type ChipView } from "./bindingsView";
import { equipMessage, setSlot, spareSpells, type EquipOutcome } from "./loadout";
import { SLIDERS, sliderFraction, snapSlider, stepSlider, type SliderSpec } from "./settingsApply";

/** The tab row. */
export const MENU_PAGES = ["controls", "video", "audio", "hud", "abilities", "sandbox"] as const;
export type MenuPage = (typeof MENU_PAGES)[number];
/** What open() / __game.menu() accept: every page, plus "spells" (the Abilities page at its magic deck). */
export const MENU_TABS = [...MENU_PAGES, "spells"] as const;
export type MenuTab = (typeof MENU_TABS)[number];
const TAB_LABELS: Record<MenuPage, string> = { controls: "Controls", video: "Video", audio: "Audio", hud: "HUD", abilities: "Abilities", sandbox: "Sandbox" };

export function isMenuTab(v: unknown): v is MenuTab {
  return (MENU_TABS as readonly unknown[]).includes(v);
}

/** What the menu reads and calls. */
export interface MenuHost {
  /** The live settings object (read only here; changes go through applySettings). */
  readonly settings: Readonly<Settings>;
  applySettings(change: Partial<Settings>): void;
  restoreDefaults(): void;
  /** Close the menu. `gesture`: a click or key press, so the mouse can be captured again. */
  resume(gesture: boolean): void;
  /** Abilities (AP budget) and the magic deck's 4 spells (decision round 8). */
  loadout: {
    readonly abilities: { readonly ap: number; readonly apMax: number; readonly equipped: readonly string[] };
    equip(id: string): EquipOutcome;
    unequip(id: string): EquipOutcome;
    readonly spells: readonly LoadoutSlot[];
    setSpells(ids: LoadoutSlot[]): void;
  };
  sandbox: {
    counts(): Record<EnemyKind, number>;
    spawn(kind: EnemyKind, count: number): void;
    clear(): void;
    reset(): void;
    readonly ai: boolean;
    setAi(on: boolean): void;
    readonly area: LookName;
    setArea(area: LookName): void;
    /** arena | field (round 9): switching reloads the page (a scene change rebuilds the physics world). */
    readonly scene: "arena" | "field";
    gotoScene(scene: "arena" | "field"): void;
    readonly hitboxes: boolean;
    setHitboxes(on: boolean): void;
    readonly frames: boolean;
    setFrames(on: boolean): void;
    readonly slowmo: number;
    setSlowmo(scale: number): void;
  };
}

interface NavItem {
  el: HTMLElement;
  adjust?(dir: -1 | 1): void;
  activate?(gesture: boolean): void;
  sync?(): void;
}

const SPAWN_MAX = 10;
const ENEMY_ROWS: { kind: EnemyKind; name: string; desc: string; icon: string }[] = [
  { kind: "imp", name: "Imp swarm", desc: "Fast melee. Surrounds you.", icon: '<path d="M5 4l3.5 5h7L19 4M7 9.5c0 6 2.2 10.5 5 10.5s5-4.5 5-10.5"/><path d="M10 13.5h.01M14 13.5h.01"/>' },
  { kind: "wisp", name: "Wisp flyer", desc: "Airborne caster. Slow orbs.", icon: '<path d="M12 3c3 4 6 6 6 10a6 6 0 0 1-12 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3 0-6 2-9z"/>' },
  { kind: "brute", name: "Shield brute", desc: "Blocks frontal hits. Launch it or flank it.", icon: '<path d="M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z"/><path d="M12 7v10"/>' },
  { kind: "gunner", name: "Gunner", desc: "Ranged pressure from the edge.", icon: '<circle cx="12" cy="12" r="7"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/>' },
];
const AREAS: { value: LookName; label: string }[] = [
  { value: "plaza", label: "Plaza" }, { value: "neon", label: "Neon Dusk" }, { value: "golden", label: "Golden Hour" }, { value: "eclipse", label: "Eclipse" },
];
const SCENES: { value: "arena" | "field"; label: string }[] = [
  { value: "arena", label: "Arena" }, { value: "field", label: "Field" },
];
const LEVELS: { value: Difficulty; label: string }[] = [
  { value: "easy", label: "Easy" }, { value: "normal", label: "Normal" }, { value: "hard", label: "Hard" },
];
const STACK_ICON = '<svg viewBox="0 0 22 16" aria-hidden="true"><path d="M5 2h16l-2 4H3zM8 8h13l-1.5 3H6.5zM11 13h10l-1 2H10z" fill="currentColor"/></svg>';
const CELLS_ICON = '<svg viewBox="0 0 22 16" aria-hidden="true"><path d="M2 12l2-8h4l-2 8zM8 12l2-8h4l-2 8zM14 12l2-8h4l-2 8z" fill="currentColor"/></svg>';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent?: Element, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  parent?.appendChild(e);
  return e;
}

/** A key chip; gamepad face buttons get their position dot map. */
function chip(c: ChipView, parent: Element): void {
  const k = el("kbd", c.shape === "key" ? "key" : c.shape === "pad" ? "key pad" : `key bump ${c.side ?? "l"}`, parent);
  el("span", "", k, c.label);
  if (c.shape === "pad" && c.pos !== undefined) {
    const on = (i: number) => (i === c.pos ? ' class="on"' : "");
    parent.insertAdjacentHTML("beforeend", `<svg class="pos" viewBox="0 0 14 14" aria-hidden="true"><circle${on(0)} cx="7" cy="2.5" r="2"/><circle${on(1)} cx="2.5" cy="7" r="2"/><circle${on(2)} cx="11.5" cy="7" r="2"/><circle${on(3)} cx="7" cy="11.5" r="2"/></svg>`);
  }
}

const FACE_POS: Record<string, number> = { Y: 0, X: 1, B: 2, A: 3 };

function keyChip(label: string, parent: Element, kind: "key" | "pad" | "pad-plain" | "bump l" | "bump r" = "key"): void {
  if (kind === "pad") chip({ label, shape: "pad", pos: FACE_POS[label] ?? 3 }, parent);
  else if (kind === "pad-plain") chip({ label, shape: "pad" }, parent);
  else if (kind === "key") chip({ label, shape: "key" }, parent);
  else chip({ label, shape: "bump", side: kind === "bump r" ? "r" : "l" }, parent);
}

export class PauseMenu {
  readonly root: HTMLElement;
  private tab: MenuPage = "controls";
  private readonly tabs = {} as Record<MenuPage, HTMLButtonElement>;
  private readonly pages = {} as Record<MenuPage, HTMLElement>;
  private readonly items = {} as Record<MenuPage, NavItem[]>;
  /** Abilities tab: the AP meter and the inline refusal / swap messages. */
  private apCells: HTMLElement[] = [];
  private apText!: HTMLElement;
  private abilityNote!: HTMLElement;
  private spellNote!: HTMLElement;
  private spareLine!: HTMLElement;
  private firstSlot = 0;
  /** Spell picker popup (round 9): a small listbox beside the activated slot. */
  private pickerRoot!: HTMLElement;
  private pickerTitle!: HTMLElement;
  private pickerList!: HTMLElement;
  private pickerOptions: { id: LoadoutSlot; el: HTMLElement }[] = [];
  private pickerIndex = 0;
  /** -1 = closed, else the slot (0-3) the popup is open for. */
  private pickerSlot = -1;
  private pickerFocusEl: HTMLElement | null = null;
  /** The element the popup sits beside (repositioned on scroll / resize while open). */
  private pickerAnchor: HTMLElement | null = null;
  /**
   * Slot whose popup a pointer-down outside it just closed (-1 = none): the click that follows on that
   * same slot's button must not open it again, so clicking the slot toggles its popup.
   */
  private pickerClosedBy = -1;
  /** Slot rows built by spellSlotRow, for openSlotPicker (captures / tests: __game.spellPicker). */
  private readonly slotRows: { row: HTMLElement; val: HTMLElement }[] = [];
  private readonly foot: NavItem[] = [];
  private readonly title: HTMLElement;
  private readonly body: HTMLElement;
  private index = 0;
  /** Keyboard / gamepad focus shows the brackets; pointer focus does not. */
  private keysMode = true;
  private openedAt = 0;
  private padPrev: boolean[] = [];
  private readonly repeat = { dir: "", next: 0 };
  private readonly spawnCounts: Record<EnemyKind, number> = { imp: 3, wisp: 1, brute: 1, gunner: 1 };
  private readonly liveLabels: { kind: EnemyKind; el: HTMLElement }[] = [];

  constructor(parent: HTMLElement, private readonly host: MenuHost) {
    const root = (this.root = el("div", "menu"));
    root.hidden = true;
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-modal", "true");
    root.setAttribute("aria-label", "Pause menu");
    const panel = el("section", "panel", root);
    const head = el("header", "head", panel);
    const titles = el("div", "", head);
    el("div", "kicker", titles, "Paused · Sandbox");
    this.title = el("h2", "title", titles, "Controls");
    const hints = el("div", "hints", head);
    const back = el("span", "", hints);
    keyChip("Esc", back);
    keyChip("B", back, "pad");
    back.append("Back");

    const tabs = el("div", "tabs", panel);
    tabs.setAttribute("role", "tablist");
    tabs.setAttribute("aria-label", "Menu sections");
    keyChip("LB", tabs, "bump l");
    for (const t of MENU_PAGES) {
      const b = el("button", "tab focusable", tabs);
      b.type = "button";
      b.setAttribute("role", "tab");
      b.tabIndex = -1;
      el("span", "", b, TAB_LABELS[t]);
      b.addEventListener("click", () => this.showTab(t, false));
      this.tabs[t] = b;
    }
    keyChip("RB", tabs, "bump r");

    this.body = el("div", "body", panel);
    for (const t of MENU_PAGES) {
      const page = el("div", "page", this.body);
      page.setAttribute("role", "tabpanel");
      page.hidden = true;
      this.pages[t] = page;
      this.items[t] = [];
    }
    this.buildControls();
    this.buildVideo();
    this.buildAudio();
    this.buildHud();
    this.buildAbilities();
    this.buildSandbox();

    const foot = el("footer", "foot", panel);
    const resume = this.footButton(foot, "Resume", "primary", (g) => this.host.resume(g));
    const defaults = this.footButton(foot, "Restore defaults", "secondary", () => {
      this.host.restoreDefaults();
      this.syncAll();
    });
    this.foot.push(resume, defaults);
    const legend = el("div", "legend", foot);
    const sel = el("span", "", legend);
    keyChip("A", sel, "pad-plain");
    sel.append("Select");
    const def = el("span", "", legend);
    keyChip("Y", def, "pad-plain");
    def.append("Defaults");
    const tb = el("span", "", legend);
    keyChip("LB", tb, "bump l");
    keyChip("RB", tb, "bump r");
    tb.append("Tabs");

    // Keys are read at the window (capture) while open, so a click on the scrim cannot strand them.
    window.addEventListener("keydown", (e) => { if (this.isOpen) this.onKey(e); }, true);
    root.addEventListener("pointerdown", (e) => {
      this.pickerClosedBy = -1;
      if (this.pickerSlot >= 0 && !this.pickerRoot.contains(e.target as Node)) {
        this.pickerClosedBy = this.pickerSlot;
        this.closePicker(false);
      }
      this.setKeysMode(false);
      if (e.target === root) e.preventDefault(); // a click on the scrim keeps the focus in the menu
      e.stopPropagation(); // menu clicks are not game input (free-mouse mode reads window pointer events)
    });
    root.addEventListener("pointermove", (e) => e.stopPropagation());
    root.addEventListener("mousedown", (e) => { if (e.target === root) e.preventDefault(); });
    root.addEventListener("focusin", (e) => this.onFocusIn(e));
    // the popup is fixed-position: keep it beside its slot when the page scrolls or the window resizes
    root.addEventListener("scroll", () => this.repositionPicker(), true);
    window.addEventListener("resize", () => this.repositionPicker());
    this.buildPicker();
    parent.appendChild(root);
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  get currentTab(): MenuPage {
    return this.tab;
  }

  /** Open on a tab (keeps the last one by default), focus its first row. "spells" opens Abilities at the magic deck. */
  open(tab: MenuTab = this.tab): void {
    this.root.hidden = false;
    this.openedAt = performance.now();
    this.padPrev = this.padButtons();
    this.keysMode = true;
    this.abilityNote.hidden = true;
    this.spellNote.hidden = true;
    this.closePicker(false);
    this.syncAll();
    // The first focus of an opening menu lands without the lock-in motion (it only marks moves).
    this.root.classList.add("opening");
    if (tab === "spells") {
      this.showTab("abilities", true);
      this.focusAt(1 + this.firstSlot);
    } else {
      this.showTab(tab, true);
    }
  }

  close(): void {
    this.root.hidden = true;
    this.closePicker(false);
    this.clearFocusMark();
  }

  /** Any gamepad button still down (the host waits for release before the game sees input again). */
  get padBusy(): boolean {
    return this.padButtons().some(Boolean);
  }

  /** Once per render while open: gamepad navigation (real time, the sim is paused). */
  update(now = performance.now()): void {
    if (!this.isOpen) return;
    const pad = this.pad();
    if (!pad) return;
    const btn = this.padButtons(pad);
    const prev = this.padPrev;
    const edge = (i: number) => btn[i] === true && prev[i] !== true;
    const ax = pad.axes[0] ?? 0;
    const ay = pad.axes[1] ?? 0;
    const dir = btn[12] || ay < -0.6 ? "up" : btn[13] || ay > 0.6 ? "down" : btn[14] || ax < -0.6 ? "left" : btn[15] || ax > 0.6 ? "right" : "";
    this.padPrev = btn;
    if (this.pickerSlot >= 0) {
      // the popup owns the pad while open: up / down move its own list, A picks, B / Start closes it only
      if (dir && (dir !== this.repeat.dir || now >= this.repeat.next)) {
        this.repeat.next = now + (dir !== this.repeat.dir ? 350 : 110);
        this.repeat.dir = dir;
        if (dir === "up") this.focusPickerOption(this.pickerIndex - 1);
        else if (dir === "down") this.focusPickerOption(this.pickerIndex + 1);
      } else if (!dir) {
        this.repeat.dir = "";
      }
      if (edge(0)) this.pickSpell(this.pickerOptions[this.pickerIndex]!.id);
      if (edge(1) || edge(9)) this.closePicker(true);
      return;
    }
    if (dir && (dir !== this.repeat.dir || now >= this.repeat.next)) {
      this.repeat.next = now + (dir !== this.repeat.dir ? 350 : 110);
      this.repeat.dir = dir;
      this.setKeysMode(true);
      if (dir === "up") this.move(-1);
      else if (dir === "down") this.move(1);
      else this.adjust(dir === "left" ? -1 : 1);
    } else if (!dir) {
      this.repeat.dir = "";
    }
    if (edge(0)) this.activate(false);
    if (edge(1) || edge(9)) this.host.resume(false);
    if (edge(3)) {
      this.host.restoreDefaults();
      this.syncAll();
    }
    if (edge(4)) this.cycleTab(-1);
    if (edge(5)) this.cycleTab(1);
  }

  /** Re-read everything shown (after defaults, sandbox actions, or state changed elsewhere). */
  syncAll(): void {
    for (const t of MENU_PAGES) for (const it of this.items[t]) it.sync?.();
    this.syncAbilities();
    const counts = this.host.sandbox.counts();
    for (const l of this.liveLabels) {
      const n = counts[l.kind];
      l.el.textContent = n > 0 ? `${n} in arena` : "None";
      l.el.classList.toggle("on", n > 0);
    }
  }

  /* ---------------- navigation ---------------- */
  private nav(): NavItem[] {
    const bar: NavItem = { el: this.tabs[this.tab], adjust: (d) => this.cycleTab(d, false) };
    return [bar, ...this.items[this.tab], ...this.foot];
  }

  showTab(tab: MenuPage, focusFirstRow: boolean): void {
    this.tab = tab;
    for (const t of MENU_PAGES) {
      const on = t === tab;
      this.pages[t].hidden = !on;
      this.tabs[t].setAttribute("aria-selected", String(on));
    }
    this.title.textContent = TAB_LABELS[tab];
    this.body.scrollTop = 0;
    this.focusAt(focusFirstRow ? 1 : 0);
  }

  /** Left / right on the tab row keeps the focus there; Q / E and LB / RB jump into the new tab's first row. */
  private cycleTab(dir: number, intoRows = true): void {
    this.root.classList.remove("opening");
    const i = MENU_PAGES.indexOf(this.tab);
    const next = MENU_PAGES[(i + dir + MENU_PAGES.length) % MENU_PAGES.length]!;
    this.showTab(next, intoRows);
  }

  /**
   * Captures / tests (__game.menu(tab, row)): focus the open tab's row named `name` (case-insensitive) and scroll it
   * into view. Returns whether a row matched.
   */
  focusRow(name: string): boolean {
    const want = name.trim().toLowerCase();
    const list = this.nav();
    const i = list.findIndex((it) => it.el.querySelector(".row-name")?.textContent?.trim().toLowerCase() === want);
    if (i < 0) return false;
    this.setKeysMode(true);
    this.focusAt(i);
    return true;
  }

  private focusAt(i: number): void {
    const list = this.nav();
    this.index = Math.max(0, Math.min(list.length - 1, i));
    const item = list[this.index]!;
    this.clearFocusMark();
    item.el.focus({ preventScroll: true });
    if (this.keysMode) item.el.classList.add("is-focus");
    item.el.scrollIntoView({ block: "nearest" });
  }

  private move(d: number): void {
    this.root.classList.remove("opening");
    this.focusAt(this.index + d);
  }

  private adjust(d: -1 | 1): void {
    const it = this.nav()[this.index];
    if (!it) return;
    if (this.foot.includes(it)) {
      const fi = this.foot.indexOf(it) + d;
      if (fi >= 0 && fi < this.foot.length) this.focusAt(this.nav().length - this.foot.length + fi);
      return;
    }
    it.adjust?.(d);
  }

  private activate(gesture: boolean): void {
    this.nav()[this.index]?.activate?.(gesture);
  }

  private clearFocusMark(): void {
    for (const e of this.root.querySelectorAll(".is-focus")) e.classList.remove("is-focus");
  }

  private setKeysMode(on: boolean): void {
    if (on === this.keysMode) return;
    this.keysMode = on;
    if (!on) this.clearFocusMark();
    else this.nav()[this.index]?.el.classList.add("is-focus");
  }

  private onFocusIn(e: FocusEvent): void {
    const list = this.nav();
    const i = list.findIndex((it) => it.el === e.target || it.el.contains(e.target as Node));
    if (i < 0 || i === this.index) return;
    this.index = i;
    this.clearFocusMark();
    if (this.keysMode) list[i]!.el.classList.add("is-focus");
  }

  private onKey(e: KeyboardEvent): void {
    const k = e.key;
    const handled = (): void => {
      e.preventDefault();
      e.stopPropagation();
    };
    if (this.pickerSlot >= 0) {
      // the popup owns keys while open: arrows move its own list, Enter picks, Esc closes it only
      if (k === "Escape") return handled(), this.closePicker(true);
      if (k === "ArrowUp") return handled(), this.focusPickerOption(this.pickerIndex - 1);
      if (k === "ArrowDown") return handled(), this.focusPickerOption(this.pickerIndex + 1);
      if (k === "Home") return handled(), this.focusPickerOption(0);
      if (k === "End") return handled(), this.focusPickerOption(this.pickerOptions.length - 1);
      if (k === "Enter" || k === " ") return handled(), this.pickSpell(this.pickerOptions[this.pickerIndex]!.id);
      if (k === "Tab") return handled();
      return;
    }
    if (k === "Escape") {
      // The Esc that released pointer lock can arrive right after the menu opened: ignore it.
      if (!e.repeat && performance.now() - this.openedAt > 250) this.host.resume(false);
      return handled();
    }
    if (k === "Tab") {
      // The dialog keeps the focus (the canvas behind it would take game keys); Esc / B always leave.
      this.setKeysMode(true);
      handled();
      return this.move(e.shiftKey ? -1 : 1);
    }
    this.setKeysMode(true);
    if (k === "ArrowUp") return handled(), this.move(-1);
    if (k === "ArrowDown") return handled(), this.move(1);
    if (k === "ArrowLeft") return handled(), this.adjust(-1);
    if (k === "ArrowRight") return handled(), this.adjust(1);
    if (k === "q" || k === "Q" || k === "PageUp") return handled(), this.cycleTab(-1);
    if (k === "e" || k === "E" || k === "PageDown") return handled(), this.cycleTab(1);
    if (k === "Enter" || k === " ") {
      if (e.target instanceof HTMLButtonElement) return; // native buttons click themselves
      handled();
      this.activate(true);
    }
  }

  /* ---------------- row builders ---------------- */
  private row(tab: MenuPage, name: string, desc: string, cls = ""): { row: HTMLElement; ctl: HTMLElement } {
    const row = el("div", `row focusable${cls ? ` ${cls}` : ""}`, this.pages[tab]);
    row.tabIndex = 0;
    el("span", "row-name", row, name);
    if (desc) el("p", "row-desc", row, desc);
    const ctl = el("div", "ctl", row);
    return { row, ctl };
  }

  private add(tab: MenuPage, it: NavItem): NavItem {
    this.items[tab].push(it);
    it.el.addEventListener("pointerdown", () => {
      const i = this.nav().indexOf(it);
      if (i >= 0) this.index = i;
    });
    return it;
  }

  private sliderRow(tab: MenuPage, spec: SliderSpec): void {
    const { row, ctl } = this.row(tab, spec.label, spec.help);
    const s = el("div", "slider", ctl);
    s.setAttribute("role", "slider");
    s.setAttribute("aria-label", spec.label);
    s.setAttribute("aria-valuemin", String(spec.min));
    s.setAttribute("aria-valuemax", String(spec.max));
    el("span", "chev", s, "‹");
    const track = el("span", "track", s);
    el("span", "fill", track);
    if (spec.ref !== null) {
      const ref = el("span", "ref", track);
      ref.style.setProperty("--r", `${sliderFraction(spec, spec.ref) * 100}%`);
    }
    el("span", "thumb", track);
    el("span", "chev", s, "›");
    const val = el("span", "val", s);
    const set = (v: number): void => this.host.applySettings({ [spec.key]: snapSlider(spec, v) });
    const sync = (): void => {
      const v = this.host.settings[spec.key];
      s.style.setProperty("--v", `${sliderFraction(spec, v) * 100}%`);
      s.setAttribute("aria-valuenow", String(v));
      val.textContent = spec.format(v);
    };
    const fromPointer = (e: PointerEvent): void => {
      const r = track.getBoundingClientRect();
      set(spec.min + ((e.clientX - r.left) / r.width) * (spec.max - spec.min));
      sync();
    };
    track.addEventListener("pointerdown", (e) => {
      track.setPointerCapture(e.pointerId);
      s.classList.add("is-pressed");
      fromPointer(e);
    });
    track.addEventListener("pointermove", (e) => {
      if (track.hasPointerCapture(e.pointerId)) fromPointer(e);
    });
    track.addEventListener("pointerup", () => s.classList.remove("is-pressed"));
    this.add(tab, {
      el: row,
      sync,
      adjust: (d) => {
        set(stepSlider(spec, this.host.settings[spec.key], d));
        sync();
      },
    });
  }

  private toggleRow(tab: MenuPage, name: string, desc: string, get: () => boolean, set: (on: boolean) => void): void {
    const { row, ctl } = this.row(tab, name, desc);
    const b = el("button", "toggle", ctl);
    b.type = "button";
    b.tabIndex = -1;
    b.setAttribute("role", "switch");
    b.setAttribute("aria-label", name);
    el("span", "knob", el("span", "trk", b));
    const st = el("span", "st", b);
    const sync = (): void => {
      const on = get();
      b.setAttribute("aria-checked", String(on));
      st.textContent = on ? "On" : "Off";
    };
    const flip = (): void => {
      set(!get());
      sync();
    };
    b.addEventListener("click", flip);
    this.add(tab, { el: row, sync, activate: flip, adjust: (d) => { if (get() !== d > 0) flip(); } });
  }

  private segRow<T extends string | number>(tab: MenuPage, name: string, desc: string, opts: { value: T; label: string; icon?: string }[], get: () => T, set: (v: T) => void, cls = ""): void {
    const { row, ctl } = this.row(tab, name, desc, cls);
    const g = el("div", "seg", ctl);
    g.setAttribute("role", "radiogroup");
    g.setAttribute("aria-label", name);
    const buttons = opts.map((o) => {
      const b = el("button", "", g);
      b.type = "button";
      b.tabIndex = -1;
      b.setAttribute("role", "radio");
      const span = el("span", "", b);
      if (o.icon) span.insertAdjacentHTML("beforeend", o.icon);
      span.append(o.label);
      b.addEventListener("click", () => {
        set(o.value);
        sync();
      });
      return b;
    });
    const sync = (): void => {
      const v = get();
      opts.forEach((o, i) => buttons[i]!.setAttribute("aria-checked", String(o.value === v)));
    };
    const step = (d: number): void => {
      const i = opts.findIndex((o) => o.value === get());
      const n = Math.max(0, Math.min(opts.length - 1, (i < 0 ? 0 : i) + d));
      set(opts[n]!.value);
      sync();
    };
    this.add(tab, {
      el: row,
      sync,
      adjust: (d) => step(d),
      activate: () => {
        const i = opts.findIndex((o) => o.value === get());
        set(opts[(i + 1) % opts.length]!.value);
        sync();
      },
    });
  }

  private actionRow(tab: MenuPage, name: string, desc: string, label: string, variant: "secondary" | "danger", run: () => void): void {
    const { row, ctl } = this.row(tab, name, desc);
    const b = el("button", `btn sm ${variant}`, ctl);
    b.type = "button";
    b.tabIndex = -1;
    el("span", "", b, label);
    const go = (): void => {
      run();
      this.syncAll();
    };
    b.addEventListener("click", go);
    this.add(tab, { el: row, activate: go });
  }

  private footButton(parent: HTMLElement, label: string, variant: "primary" | "secondary", run: (gesture: boolean) => void): NavItem {
    const b = el("button", `btn ${variant} focusable`, parent);
    b.type = "button";
    b.tabIndex = 0;
    el("span", "", b, label);
    // detail 0 = keyboard Enter / Space; both are user gestures that may capture the mouse again
    b.addEventListener("click", () => run(true));
    return { el: b, activate: (g) => run(g) };
  }

  /* ---------------- pages ---------------- */
  private buildControls(): void {
    this.sliderRow("controls", SLIDERS.mouseSensitivity);
    this.toggleRow("controls", "Invert Y", "Push the mouse or stick up to look down.", () => this.host.settings.invertY, (on) => this.host.applySettings({ invertY: on }));
    el("div", "sub", this.pages.controls, "Bindings");
    const list = el("div", "binds", this.pages.controls);
    for (const h of ["Action", "Keyboard + mouse", "Gamepad"]) el("span", "hd", list, h);
    for (const r of bindingRows()) {
      const row = el("div", "bind focusable", list);
      row.tabIndex = 0;
      el("span", "name", row, r.label);
      const keys = el("span", "", row);
      if (r.keyHold) {
        r.keyHold.forEach((c, i) => {
          if (i > 0) el("span", "plus", keys, "/");
          chip(c, keys);
        });
        el("span", "plus", keys, "+");
      }
      r.keys.forEach((c) => chip(c, keys));
      const pad = el("span", "", row);
      if (r.padHold) {
        r.padHold.forEach((c, i) => {
          if (i > 0) el("span", "plus", pad, "/");
          chip(c, pad);
        });
        el("span", "plus", pad, "+");
      }
      r.pad.forEach((c) => chip(c, pad));
      this.add("controls", { el: row });
    }
  }

  private buildVideo(): void {
    this.sliderRow("video", SLIDERS.shake);
    this.sliderRow("video", SLIDERS.sparks);
    this.sliderRow("video", SLIDERS.hitstopMs);
  }

  private buildAudio(): void {
    this.sliderRow("audio", SLIDERS.masterVolume);
    this.sliderRow("audio", SLIDERS.sfxVolume);
  }

  private buildHud(): void {
    this.segRow("hud", "Health layout", "Stack: bars in the bottom-right corner. Cells: twelve cells in the top-left.", [
      { value: "stack", label: "Stack", icon: STACK_ICON }, { value: "cells", label: "Cells", icon: CELLS_ICON },
    ], () => this.host.settings.healthLayout, (v) => this.host.applySettings({ healthLayout: v }));
  }

  /* ---------------- abilities + magic deck (decision round 8) ---------------- */
  private buildAbilities(): void {
    const page = this.pages.abilities;
    const head = el("div", "budget", page);
    el("span", "lbl", head, "Ability points");
    const cells = el("span", "cells", head);
    this.apText = el("span", "val", head);
    const max = Math.max(1, Math.round(this.host.loadout.abilities.apMax));
    this.apCells = Array.from({ length: max }, () => el("i", "", cells));
    this.abilityNote = el("p", "notice", page);
    this.abilityNote.setAttribute("role", "status");
    for (const id of ABILITY_IDS) this.abilityRow(ABILITIES[id]);

    el("div", "sub", page, "Magic deck · 1 to 4 / LT + face button");
    this.firstSlot = this.items.abilities.length;
    for (let slot = 0; slot < 4; slot++) this.spellSlotRow(slot);
    this.spareLine = el("p", "spare", page);
    this.spellNote = el("p", "notice info", page);
    this.spellNote.setAttribute("role", "status");
  }

  private syncAbilities(): void {
    const a = this.host.loadout.abilities;
    this.apCells.forEach((c, i) => c.classList.toggle("on", i < a.ap));
    this.apText.textContent = `AP ${a.ap} / ${a.apMax}`;
    const spare = spareSpells(this.host.loadout.spells);
    this.spareLine.replaceChildren();
    if (spare.length) {
      el("span", "", this.spareLine, "Not in the deck:");
      for (const id of spare) {
        const s = el("span", "chip", this.spareLine);
        s.insertAdjacentHTML("beforeend", spellIcon(id));
        s.append(SPELLS[id].name);
      }
    }
  }

  private note(el2: HTMLElement, text: string): void {
    el2.textContent = text;
    el2.hidden = text === "";
  }

  private abilityRow(def: AbilityDef): void {
    const { row, ctl } = this.row("abilities", def.name, def.description, "ability");
    const cost = el("span", "ap", ctl);
    for (let i = 0; i < def.ap; i++) el("i", "", cost);
    el("b", "", cost, `${def.ap} AP`);
    const b = el("button", "toggle", ctl);
    b.type = "button";
    b.tabIndex = -1;
    b.setAttribute("role", "switch");
    b.setAttribute("aria-label", `Equip ${def.name}`);
    el("span", "knob", el("span", "trk", b));
    const st = el("span", "st", b);
    const lo = this.host.loadout;
    const on = (): boolean => lo.abilities.equipped.includes(def.id);
    const sync = (): void => {
      b.setAttribute("aria-checked", String(on()));
      st.textContent = on() ? "On" : "Off";
    };
    const set = (want: boolean): void => {
      if (want === on()) return;
      const r = want ? lo.equip(def.id) : lo.unequip(def.id);
      this.note(this.abilityNote, equipMessage(def.id, r, lo.abilities));
      row.classList.toggle("refused", !r.ok);
      sync();
      this.syncAbilities();
    };
    b.addEventListener("click", () => set(!on()));
    this.add("abilities", { el: row, sync, activate: () => set(!on()), adjust: (d) => set(d > 0) });
  }

  /**
   * A magic deck slot (round 9): activating it (click / Enter / gamepad A) opens a small popup beside
   * it listing only the spells not already in the deck, plus "None"; picking one replaces just this
   * slot (the other three never move). "None" empties the slot.
   */
  private spellSlotRow(slot: number): void {
    const row = el("div", "row focusable slot", this.pages.abilities);
    row.tabIndex = 0;
    row.setAttribute("aria-haspopup", "listbox");
    const name = el("span", "row-name", row);
    keyChip(String(slot + 1), name);
    name.append(`Slot ${slot + 1}`);
    const ctl = el("div", "ctl", row);
    const val = el("button", "spell-btn", ctl);
    val.type = "button";
    val.tabIndex = -1;
    val.setAttribute("aria-label", `Change the spell in slot ${slot + 1}`);
    const valInner = el("span", "spell", val);
    const lo = this.host.loadout;
    const sync = (): void => {
      const id = lo.spells[slot] ?? null;
      valInner.replaceChildren();
      valInner.classList.toggle("gravity", id === "gravity");
      if (!id) {
        el("b", "", valInner, "Empty");
        return;
      }
      valInner.insertAdjacentHTML("beforeend", spellIcon(id));
      el("b", "", valInner, SPELLS[id].name);
      el("span", "mp", valInner, `${SPELLS[id].cost} MP`);
    };
    const open = (): void => this.openPicker(slot, row, val);
    // a click on the slot whose popup that very press just closed only closes it (toggle)
    val.addEventListener("click", () => {
      if (this.pickerClosedBy === slot) this.pickerClosedBy = -1;
      else open();
    });
    row.setAttribute("aria-expanded", "false");
    this.slotRows[slot] = { row, val };
    this.add("abilities", { el: row, sync, activate: open });
  }

  /** Debug / capture: opens the Abilities tab at the magic deck and opens `slot`'s (0-3) popup. */
  openSlotPicker(slot: number): void {
    const s = this.slotRows[slot];
    if (!s) return;
    this.open("spells");
    // the slot row takes the focus first, as it would have to be activated by hand
    const i = this.nav().findIndex((it) => it.el === s.row);
    if (i >= 0) this.focusAt(i);
    this.openPicker(slot, s.row, s.val);
  }

  /* ---------------- spell picker popup (round 9) ---------------- */

  private buildPicker(): void {
    const pop = el("div", "popup listbox", this.root);
    pop.hidden = true;
    pop.id = "spellPicker";
    pop.tabIndex = -1; // holds the focus while open; the options are marked through aria-activedescendant
    pop.setAttribute("role", "listbox");
    pop.addEventListener("pointerdown", (e) => e.stopPropagation());
    this.pickerTitle = el("div", "popup-title", pop);
    this.pickerTitle.id = "spellPickerTitle";
    pop.setAttribute("aria-labelledby", this.pickerTitle.id);
    this.pickerList = el("div", "popup-list", pop);
    this.pickerRoot = pop;
  }

  private openPicker(slot: number, focusEl: HTMLElement, posEl: HTMLElement): void {
    const lo = this.host.loadout;
    const opts: LoadoutSlot[] = [null, ...spareSpells(lo.spells)];
    if (this.pickerSlot >= 0) this.closePicker(false);
    this.pickerSlot = slot;
    this.pickerFocusEl = focusEl;
    this.pickerAnchor = posEl;
    focusEl.setAttribute("aria-expanded", "true");
    focusEl.setAttribute("aria-controls", this.pickerRoot.id);
    this.pickerTitle.textContent = `Slot ${slot + 1}`;
    this.pickerList.replaceChildren();
    this.pickerOptions = opts.map((id, i) => {
      const o = el("div", "popup-opt", this.pickerList);
      o.setAttribute("role", "option");
      o.id = `spellPickerOpt${i}`;
      o.tabIndex = -1;
      if (id) {
        o.insertAdjacentHTML("beforeend", spellIcon(id));
        el("b", "", o, SPELLS[id].name);
        el("span", "mp", o, `${SPELLS[id].cost} MP`);
        o.classList.toggle("gravity", id === "gravity");
      } else {
        el("b", "", o, "None");
      }
      o.addEventListener("pointerenter", () => this.focusPickerOption(i));
      o.addEventListener("click", () => this.pickSpell(id));
      return { id, el: o };
    });
    // shown (hidden from view) before it is measured: a hidden popup measures 0 x 0
    const root = this.pickerRoot;
    root.style.visibility = "hidden";
    root.hidden = false;
    this.positionPicker(posEl);
    root.style.visibility = "";
    this.focusPickerOption(0);
    root.focus({ preventScroll: true });
  }

  private repositionPicker(): void {
    if (this.pickerSlot >= 0 && this.pickerAnchor) this.positionPicker(this.pickerAnchor);
  }

  private positionPicker(anchor: HTMLElement): void {
    const r = anchor.getBoundingClientRect();
    const root = this.pickerRoot;
    root.style.left = "0px";
    root.style.top = "0px";
    const w = root.offsetWidth || 260;
    const h = root.offsetHeight || 200;
    let left = r.right + 10;
    if (left + w > window.innerWidth - 8) left = r.left - w - 10;
    if (left < 8) left = Math.min(Math.max(8, r.left), Math.max(8, window.innerWidth - w - 8));
    let top = r.top;
    if (top + h > window.innerHeight - 8) top = window.innerHeight - h - 8;
    if (top < 8) top = 8;
    root.style.left = `${left}px`;
    root.style.top = `${top}px`;
  }

  private focusPickerOption(i: number): void {
    const n = this.pickerOptions.length;
    if (n === 0) return;
    this.pickerIndex = ((i % n) + n) % n;
    this.pickerOptions.forEach((o, k) => {
      o.el.classList.toggle("is-focus", k === this.pickerIndex);
      o.el.setAttribute("aria-selected", k === this.pickerIndex ? "true" : "false");
    });
    const cur = this.pickerOptions[this.pickerIndex]!.el;
    this.pickerRoot.setAttribute("aria-activedescendant", cur.id);
    cur.scrollIntoView({ block: "nearest" });
  }

  private pickSpell(id: LoadoutSlot): void {
    if (this.pickerSlot < 0) return;
    const lo = this.host.loadout;
    const c = setSlot(lo.spells, this.pickerSlot, id);
    lo.setSpells(c.loadout);
    this.note(this.spellNote, c.message);
    for (const it of this.items.abilities) it.sync?.();
    this.syncAbilities();
    this.closePicker(true);
  }

  private closePicker(returnFocus: boolean): void {
    if (this.pickerSlot < 0) return;
    this.pickerSlot = -1;
    // the popup held the focus: hand it back to the slot even when closing by a click elsewhere (that
    // click then moves it on if it lands on something focusable), never leave it on a hidden element
    const hadFocus = this.pickerRoot.contains(document.activeElement);
    this.pickerRoot.hidden = true;
    this.pickerRoot.removeAttribute("aria-activedescendant");
    this.pickerAnchor = null;
    const focusEl = this.pickerFocusEl;
    this.pickerFocusEl = null;
    focusEl?.setAttribute("aria-expanded", "false");
    if ((returnFocus || hadFocus) && focusEl) focusEl.focus({ preventScroll: true });
  }

  private buildSandbox(): void {
    const sb = this.host.sandbox;
    // round 12 (playtest 2 #11): two separate difficulty settings, saved with the other settings; they apply in
    // every scene, so they head the page instead of sitting in the Arena group
    el("div", "sub", this.pages.sandbox, "Difficulty");
    this.segRow("sandbox", "Enemy AI difficulty", "Easy: one attacker, in view. Normal: two, in view. Hard: two up close plus every shooter, from anywhere.",
      LEVELS, () => this.host.settings.aiDifficulty, (v) => this.host.applySettings({ aiDifficulty: v }));
    this.segRow("sandbox", "Damage difficulty", "How much enemy hits hurt: Easy 60%, Normal 80%, Hard 100%.",
      LEVELS, () => this.host.settings.damageDifficulty, (v) => this.host.applySettings({ damageDifficulty: v }));
    el("div", "sub", this.pages.sandbox, "Spawn");
    for (const e of ENEMY_ROWS) this.spawnRow(e);
    el("div", "sub", this.pages.sandbox, "Arena");
    this.actionRow("sandbox", "Clear enemies", "Every enemy and enemy shot leaves the arena.", "Clear", "danger", () => sb.clear());
    this.actionRow("sandbox", "Reset sandbox", "Enemies gone, dummies back, full HP, MP and items, Surge, style and readout zeroed.", "Reset", "secondary", () => sb.reset());
    this.toggleRow("sandbox", "Enemy AI", "Off: enemies stand idle but still react to hits.", () => sb.ai, (on) => sb.setAi(on));
    this.segRow("sandbox", "Area", "Lighting and HUD accent.", AREAS, () => sb.area, (v) => sb.setArea(v), "wide");
    this.segRow("sandbox", "Scene", "Arena: the round training plaza. Field: the free-roam terrain and ruins (reloads the page).", SCENES, () => sb.scene, (v) => sb.gotoScene(v));
    this.segRow("sandbox", "Slow motion", "Sim speed while you play.", [{ value: 1, label: "100%" }, { value: 0.5, label: "50%" }, { value: 0.25, label: "25%" }], () => sb.slowmo, (v) => sb.setSlowmo(v));
    el("div", "sub", this.pages.sandbox, "Debug views");
    this.toggleRow("sandbox", "Hitbox view", "Hit, hurt and guard shapes in the arena.", () => sb.hitboxes, (on) => sb.setHitboxes(on));
    this.toggleRow("sandbox", "Frame data", "Startup, active and recovery of your current move, top-left.", () => sb.frames, (on) => sb.setFrames(on));
  }

  private spawnRow(e: (typeof ENEMY_ROWS)[number]): void {
    const { row, ctl } = this.row("sandbox", e.name, e.desc, "spawn");
    const ico = el("span", "row-ico");
    ico.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${e.icon}</svg>`;
    row.prepend(ico);
    const live = el("span", "live", ctl);
    this.liveLabels.push({ kind: e.kind, el: live });
    const st = el("div", "stepper", ctl);
    const minus = el("button", "", st, "–");
    const out = el("output", "", st);
    const plus = el("button", "", st, "+");
    for (const b of [minus, plus]) {
      b.type = "button";
      b.tabIndex = -1;
    }
    minus.setAttribute("aria-label", `Fewer ${e.name}`);
    plus.setAttribute("aria-label", `More ${e.name}`);
    const spawn = el("button", "btn sm secondary", ctl);
    spawn.type = "button";
    spawn.tabIndex = -1;
    const label = el("span", "", spawn, "Spawn");
    const sync = (): void => {
      const n = this.spawnCounts[e.kind];
      out.textContent = String(n);
      minus.disabled = n <= 1;
      plus.disabled = n >= SPAWN_MAX;
      label.textContent = "Spawn";
    };
    const change = (d: number): void => {
      this.spawnCounts[e.kind] = Math.max(1, Math.min(SPAWN_MAX, this.spawnCounts[e.kind] + d));
      sync();
    };
    const go = (): void => {
      this.host.sandbox.spawn(e.kind, this.spawnCounts[e.kind]);
      this.syncAll();
    };
    minus.addEventListener("click", () => change(-1));
    plus.addEventListener("click", () => change(1));
    spawn.addEventListener("click", go);
    this.add("sandbox", { el: row, sync, adjust: (d) => change(d), activate: go });
  }

  /* ---------------- gamepad ---------------- */
  private pad(): globalThis.Gamepad | null {
    const pads = typeof navigator !== "undefined" && navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of pads) if (p && p.connected && p.mapping === "standard") return p;
    return null;
  }

  private padButtons(pad = this.pad()): boolean[] {
    return pad ? pad.buttons.map((b) => b.value > 0.5) : [];
  }
}
