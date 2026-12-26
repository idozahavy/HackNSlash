/**
 * Combat HUD renderer (Twilight Stack 1.1.0, design/references/chosen.html). The DOM is built once;
 * `update` writes only what changed: text nodes when their value changes, bars through transform
 * scaleX, classes through cached toggles. No layout reads per frame (the rank cut is measured only
 * when the rank changes). One-shot motion (damage trail, shake, rank-up, deck open, refused slot)
 * is timed with the dt the caller passes (sim time in the game), so paused tool captures stay deterministic.
 */
import "./hud.css";
import { spellIcon } from "../ui/spellIcons";
import type { CastFailReason } from "../combat/events";
import { CELL_COUNT, GUN_NAMES, READOUT_MOVE_ROWS, SURGE_CELLS, WEAPON_NAMES, type DeckName, type HudDeck, type HudState } from "./hudState";

type Tag = keyof HTMLElementTagNameMap;

function el<K extends Tag>(tag: K, cls: string, parent?: Element): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  parent?.appendChild(e);
  return e;
}

function text(parent: Element, value = ""): Text {
  const t = document.createTextNode(value);
  parent.appendChild(t);
  return t;
}

function key(label: string, cls = "", parent?: Element): HTMLElement {
  const k = el("kbd", `key${cls ? ` ${cls}` : ""}`, parent);
  el("span", "", k).textContent = label;
  return k;
}

/** Static inline SVG (constant markup, no data). Colours come from hud.css. */
function svg(markup: string, parent: Element): void {
  parent.insertAdjacentHTML("beforeend", markup);
}

const ICONS: Record<string, string> = {
  blade: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 4l-9 9M20 4l-1 4-8 8M20 4l-4 1-8 8M6 14l4 4M4 20l3-3"/></svg>',
  gauntlets: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 11V6a2 2 0 0 1 4 0v4M10 9V5a2 2 0 0 1 4 0v5M14 9.5V6a2 2 0 0 1 4 0v7c0 4-3 7-7 7s-6-2-6-5v-3a2 2 0 0 1 3-1"/></svg>',
  /** Round 9: a long shaft with a crescent blade curling back from its head. */
  scythe: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 21L17 4M17 4c-4-1-9 0-13 4 4-1.5 8-1.5 11.5 0"/></svg>',
  guns: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9h15l2 2v2H9l-1 5H5l1-5H3z"/></svg>',
  /** Whip (round 9): a handle and a lash curling into a loop. */
  whip: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 21l4-4M7 17c1.5-3 5-4 8-2.5s2.5 5.5-.5 5.5-3.5-4 0-7 6-4.5 6.5-9"/></svg>',
};

/** Gun icons (round 9): pistols reuses the weapon hex's gun silhouette. */
const GUN_ICONS: Record<string, string> = {
  pistols: ICONS.guns!,
  shotgun: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12h14l4-2.5v5L16 12H9l-1 6H5l1-6H2z"/></svg>',
  rocket: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2c3 3 4 6.5 4 10 0 2-1 4-4 8-3-4-4-6-4-8 0-3.5 1-7 4-10z"/><circle cx="12" cy="10" r="1.6"/><path d="M9 14l-3 3v3l3-1.5M15 14l3 3v3l-3-1.5"/></svg>',
  /** Burst / starburst: reads as a wide spread of shots, distinct from a gun silhouette. */
  spread: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2v20M3.5 6.5l17 11M20.5 6.5l-17 11M2 12h20"/></svg>',
};
const LOCK_ICON = '<svg class="lock" viewBox="0 0 20 20" aria-hidden="true"><path class="ring" d="M10 1.5L18.5 10 10 18.5 1.5 10z"/><path class="core" d="M10 6.5l3.5 3.5-3.5 3.5-3.5-3.5z"/></svg>';

/** 1234567 -> "1,234,567" without toLocaleString (called only when a value changes). */
function commas(n: number): string {
  const s = String(Math.abs(Math.round(n)));
  let out = "";
  for (let i = 0; i < s.length; i++) {
    if (i > 0 && (s.length - i) % 3 === 0) out += ",";
    out += s[i];
  }
  return n < 0 ? `-${out}` : out;
}
const fmtInt = (n: number): string => commas(n);
const fmt1 = (n: number): string => {
  const r = Math.round(n * 10) / 10;
  return `${commas(Math.trunc(r))}.${Math.round(Math.abs(r) * 10) % 10}`;
};

/* ---------------- change-only writers ---------------- */
class Txt {
  private last: string | number | null = null;
  constructor(private readonly node: Text) {}
  str(v: string): void {
    if (v === this.last) return;
    this.last = v;
    this.node.data = v;
  }
  num(v: number, f: (n: number) => string = fmtInt): void {
    if (v === this.last) return;
    this.last = v;
    this.node.data = f(v);
  }
}

class ScaleX {
  private last = Number.NaN;
  constructor(private readonly e: HTMLElement) {}
  set(v: number): void {
    const q = Math.round(Math.min(1, Math.max(0, v)) * 2000) / 2000;
    if (q === this.last) return;
    this.last = q;
    this.e.style.transform = `scaleX(${q})`;
  }
}

class Opacity {
  private last = Number.NaN;
  constructor(private readonly e: HTMLElement) {}
  set(v: number): void {
    const q = Math.round(v * 100) / 100;
    if (q === this.last) return;
    this.last = q;
    this.e.style.opacity = String(q);
  }
}

class Flag {
  private last: boolean | null = null;
  constructor(private readonly e: Element, private readonly cls: string) {}
  set(on: boolean): void {
    if (on === this.last) return;
    this.last = on;
    this.e.classList.toggle(this.cls, on);
  }
}

class Show {
  private last: boolean | null = null;
  constructor(private readonly e: HTMLElement | SVGElement) {}
  get on(): boolean {
    return this.last === true;
  }
  set(on: boolean): void {
    if (on === this.last) return;
    this.last = on;
    if (this.e instanceof HTMLElement) this.e.hidden = !on;
    else this.e.style.display = on ? "" : "none";
  }
}

/* ---------------- motion tokens (read once from src/ui/tokens.css) ---------------- */
interface Motion {
  hold: number;
  drain: number;
  flash: number;
  fast: number;
  pulse: number;
  base: number;
  split: number;
  slow: number;
  join: number;
  strike: number;
  wipe: number;
  quick: number;
  enter: number;
  /** --space-hud-1 in cqw (motion offsets are multiples of it). */
  hud1: number;
  slamScale: number;
  deckScale: number;
  deckOpacity: number;
  cutDeg: number;
  easeSnap: string;
  easeSlam: string;
  easeWipe: string;
  easeSplit: string;
  easeJoin: string;
}

function readMotion(): Motion {
  const cs = getComputedStyle(document.documentElement);
  const v = (name: string, fallback: number): number => {
    const n = parseFloat(cs.getPropertyValue(name));
    return Number.isFinite(n) ? n : fallback;
  };
  const s = (name: string, fallback: string): string => cs.getPropertyValue(name).trim() || fallback;
  return {
    hold: v("--duration-hold", 700), drain: v("--motion-drain", 0.4), flash: v("--duration-flash", 1000), fast: v("--duration-fast", 120),
    pulse: v("--duration-pulse", 300), base: v("--duration-base", 260), split: v("--duration-split", 380), slow: v("--duration-slow", 420),
    join: v("--duration-join", 170), strike: v("--duration-strike", 110), wipe: v("--duration-wipe", 340), quick: v("--duration-quick", 160),
    enter: v("--duration-enter", 200), hud1: v("--space-hud-1", 0.3),
    slamScale: v("--motion-slam-scale", 1.7), deckScale: v("--motion-deck-scale", 0.82), deckOpacity: v("--motion-deck-opacity", 0.62),
    cutDeg: v("--shape-skew-cut", 10),
    easeSnap: s("--easing-snap", "ease-out"), easeSlam: s("--easing-slam", "ease-out"), easeWipe: s("--easing-wipe", "ease-out"),
    easeSplit: s("--easing-split", "ease-out"), easeJoin: s("--easing-join", "ease-out"),
  };
}

/** Damage trail: holds `hold` ms after a drop, then drains at `drain` of the bar per second (fades in place with reduced motion). */
class Trail {
  value = 1;
  trail = 1;
  fade = 1;
  private hold = 0;
  reset(v: number): void {
    this.value = this.trail = v;
    this.hold = 0;
    this.fade = 1;
  }
  step(v: number, dt: number, m: Motion, reduced: boolean): void {
    if (v < this.value - 1e-6) {
      if (this.trail < this.value) this.trail = this.value;
      this.hold = m.hold / 1000;
      this.fade = 1;
    }
    this.value = v;
    if (v >= this.trail) {
      this.trail = v;
      this.fade = 1;
      return;
    }
    if (this.hold > 0) {
      this.hold -= dt;
      return;
    }
    if (reduced) {
      this.fade = Math.max(0, this.fade - dt / (m.pulse / 1000));
      if (this.fade === 0) {
        this.trail = v;
        this.fade = 1;
      }
    } else {
      this.trail = Math.max(v, this.trail - m.drain * dt);
    }
  }
}

/**
 * One-shot animations clocked by the dt passed to Hud.update (sim time in the game) instead of wall
 * time: deterministic in paused tool captures and in step with the game live.
 */
class Motions {
  private readonly list: { a: Animation; t: number; end: number; group: number }[] = [];
  play(e: Element, k: Keyframe[], o: KeyframeAnimationOptions, group = 0): void {
    const a = e.animate(k, o);
    a.pause();
    a.currentTime = 0;
    this.list.push({ a, t: 0, end: Number(a.effect?.getComputedTiming().endTime ?? 0), group });
  }
  cancel(group: number): void {
    for (let i = this.list.length - 1; i >= 0; i--) {
      if (this.list[i]!.group !== group) continue;
      this.list[i]!.a.cancel();
      this.list.splice(i, 1);
    }
  }
  step(ms: number): void {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const m = this.list[i]!;
      m.t += ms;
      if (m.t >= m.end) {
        m.a.cancel(); // no forwards fill anywhere: past the end the base style is the end state
        this.list.splice(i, 1);
      } else {
        m.a.currentTime = m.t;
      }
    }
  }
}
const RANK_UP = 1;
/** Seconds between two draws beyond which the HUD skips its one-shot motion (the live loop draws at least every 0.1 s). */
const JUMP_S = 0.25;

interface Letter {
  root: HTMLElement;
  glyphs: Text[];
}

interface SlotEls {
  root: HTMLElement;
  key: HTMLElement;
  /** Magic slots: the spell glyph (Gravity in its own violet), redrawn when the loadout changes. */
  icon: HTMLElement | null;
  iconId: string;
  name: Txt;
  cost: Txt;
  casting: Flag;
  unaffordable: Flag;
  empty: Flag;
  denied: Flag;
}

interface DeckEls {
  root: HTMLElement;
  collapsed: Flag;
  /** The modifier key chip's held state; null = no modifier (magic, decision 2a: 1-4 cast it directly). */
  held: Flag | null;
  now: Txt;
  nowZero: Flag;
  warn: Show;
  warnText: Txt;
  pips: Flag[];
  slots: SlotEls[];
}

export class Hud {
  readonly root: HTMLElement;
  /** Forced state for captures (hudDemo); null = live data. */
  demo: HudState | null = null;

  private readonly m: Motion;
  private readonly reducedQuery: MediaQueryList | null;
  private readonly surging: Flag;
  private readonly low: Flag;
  private readonly lowEdge: Show;
  private layout: "stack" | "cells" | null = null;

  // regions
  private readonly tl: HTMLElement;
  private readonly br: HTMLElement;

  // vitals
  private readonly vit: HTMLElement;
  private readonly vitCells: Flag;
  private readonly hpBar: HTMLElement;
  private readonly hpHilt: HTMLElement;
  private readonly hpNum: HTMLElement;
  private readonly hpRow: HTMLElement;
  private readonly cellsRow: HTMLElement;
  private readonly hpFill: ScaleX;
  private readonly hpTrailBar: ScaleX;
  private readonly hpTrailOpacity: Opacity;
  private readonly hpFlash: HTMLElement;
  private readonly hpText: Txt;
  private readonly hpMaxText: Txt;
  private readonly cellFill: ScaleX[] = [];
  private readonly cellTrail: ScaleX[] = [];
  private readonly cellTrailOpacity: Opacity[] = [];
  private readonly hpTrail = new Trail();
  private hpFrac = -1;
  private readonly mpFill: ScaleX;
  private readonly mpZero: Flag;
  private readonly mpNumZero: Flag;
  private readonly mpText: Txt;
  private readonly mpMaxText: Txt;
  private readonly surgeCells: { on: Flag; fill: ScaleX }[] = [];
  private readonly fkey: HTMLElement;
  private readonly fkeyText: Txt;
  private fkeyState = "";

  // weapon
  private readonly weaponIcon: HTMLElement;
  private readonly weaponName: Txt;
  private readonly nextName: Txt;
  private weapon = "";

  // gun (round 9: current gun + the next one on R, next to the weapon hex)
  private readonly gunChip: HTMLElement;
  private readonly gunIcon: HTMLElement;
  private readonly gunName: Txt;
  private readonly gunNextName: Txt;
  private gun = "";
  private gunState = "";

  // enemy
  private readonly enemy: Show;
  private readonly enemyName: Txt;
  private readonly enemyPct: Txt;
  private readonly enemyLock: Show;
  /** Lock armed but not on the enemy shown (or on none): the mark is drawn hollow, without its core. */
  private readonly enemyLockArmed: Flag;
  /** Armed with no target: the enemy bar folds into the dashed "lock on / searching" line. */
  private readonly enemyNone: Flag;
  private readonly enemyFill: ScaleX;
  private readonly enemyTrailBar: ScaleX;
  private readonly enemyTrailOpacity: Opacity;
  private readonly enemyTag: Show;
  private readonly enemyTagText: Txt;
  private readonly enemyTrail = new Trail();
  private enemyId = -1;

  // style
  private readonly style: HTMLElement;
  private readonly styleShow: Show;
  private readonly rankShow: Show;
  private readonly side: HTMLElement;
  private readonly rankCur: Letter;
  private readonly rankPrev: Letter;
  private readonly wordCur: HTMLElement;
  private readonly wordOld: HTMLElement;
  private readonly wordCurText: Txt;
  private readonly wordOldText: Txt;
  private readonly gauge: ScaleX;
  private readonly comboRows: Show;
  private readonly hitsEl: HTMLElement;
  private readonly hits: Txt;
  private readonly comboDmg: Txt;
  private readonly comboPts: Txt;
  private rank = -1;
  private rankLen = 0;
  private cutVars = "";
  private lastHits = 0;
  private readonly motions = new Motions();

  // commands
  private readonly react: Show;
  private readonly reactVerb: Txt;
  private readonly decks: Record<DeckName, DeckEls>;
  private readonly deckOpen: Record<DeckName, boolean> = { magic: false, items: false };
  private deniedSerial = 0;
  private deniedLeft = 0;
  private deniedDeck: DeckName = "magic";
  private deniedSlot = -1;
  private deniedReason: CastFailReason = "mp";

  // readout
  private readonly readoutEmpty: Flag;
  private readonly roMsg: Show;
  private readonly ro: { hits: Txt; combo: Txt; last: Txt; lastMove: Txt; dps: Txt; rate: Txt; rank: Txt };
  private readonly roSep: Show;
  private readonly roRows: { show: Show; last: Flag; name: Txt; pts: Txt }[] = [];

  constructor(parent: HTMLElement) {
    this.m = readMotion();
    this.reducedQuery = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null;
    const root = (this.root = el("div", "hud"));
    root.setAttribute("aria-hidden", "true");
    this.surging = new Flag(root, "surging");
    this.low = new Flag(root, "low");
    // Low-HP red edges: first child, so every panel draws over it; hidden (no cost) until needed.
    this.lowEdge = new Show(el("i", "low-edge", root));

    this.tl = el("div", "tl", root);
    const tc = el("div", "tc", root);
    const tr = el("div", "tr", root);
    const bl = el("div", "bl", root);
    this.br = el("div", "br", root);

    /* ---- readout (top-left) ---- */
    const readout = el("section", "hud-readout", this.tl);
    this.readoutEmpty = new Flag(readout, "empty");
    const hd = el("div", "hd", readout);
    text(hd, "Readout");
    el("small", "tag", hd).textContent = "Sandbox";
    const dl = el("dl", "", readout);
    const row = (label: string): Text => {
      el("dt", "", dl).textContent = label;
      return text(el("dd", "", dl));
    };
    const hitsT = row("Hits");
    const comboT = row("Combo dmg");
    el("dt", "", dl).textContent = "Last hit";
    const lastDd = el("dd", "", dl);
    const lastMoveT = text(el("em", "mvname", lastDd));
    const lastT = text(lastDd);
    const dpsT = row("DPS");
    el("dt", "", dl).textContent = "Surge fill";
    const rateDd = el("dd", "", dl);
    const rateT = text(rateDd);
    const rankT = text(el("em", "", rateDd));
    this.ro = { hits: new Txt(hitsT), combo: new Txt(comboT), last: new Txt(lastT), lastMove: new Txt(lastMoveT), dps: new Txt(dpsT), rate: new Txt(rateT), rank: new Txt(rankT) };
    // Style points per move: the combo's top earners, name in display type, points in tabular figures.
    const sp = el("div", "sp", dl);
    el("span", "lbl", sp).textContent = "Style";
    const tops = el("ol", "tops", sp);
    this.roSep = new Show(sp);
    for (let i = 0; i < READOUT_MOVE_ROWS; i++) {
      const mv = el("li", "", tops);
      const b = el("b", "", mv);
      const pts = el("i", "", mv);
      this.roRows.push({ show: new Show(mv), last: new Flag(mv, "last"), name: new Txt(text(b)), pts: new Txt(text(pts)) });
    }
    const msg = el("p", "msg", dl);
    msg.textContent = "No hits yet. Hit a dummy to start the readout.";
    this.roMsg = new Show(msg);

    /* ---- enemy bar (top centre) ---- */
    const enemy = el("div", "hud-enemy", tc);
    this.enemy = new Show(enemy);
    this.enemyNone = new Flag(enemy, "none");
    const nmrow = el("div", "nmrow", enemy);
    svg(LOCK_ICON, nmrow);
    const lockMark = nmrow.lastElementChild as SVGElement;
    this.enemyLock = new Show(lockMark);
    this.enemyLockArmed = new Flag(lockMark, "armed");
    this.enemyName = new Txt(text(el("span", "nm", nmrow)));
    this.enemyPct = new Txt(text(el("span", "pct", nmrow)));
    // lock armed with no target (playtest 2): the bar folds into this one dashed line
    const seek = el("span", "seek", nmrow);
    el("b", "", seek).textContent = "Lock on";
    el("em", "", seek).textContent = "searching";
    const ebar = el("div", "hud-bar enemy", enemy);
    const etrail = el("i", "trail", ebar);
    this.enemyTrailBar = new ScaleX(etrail);
    this.enemyTrailOpacity = new Opacity(etrail);
    this.enemyFill = new ScaleX(el("i", "fill", ebar));
    const tags = el("div", "tags", enemy);
    const tag = el("em", "tag", tags);
    this.enemyTag = new Show(tag);
    this.enemyTagText = new Txt(text(tag));

    /* ---- style section (top-right) ---- */
    const style = (this.style = el("div", "hud-style", tr));
    this.styleShow = new Show(style);
    const rtop = el("div", "rtop", style);
    this.rankShow = new Show(rtop);
    const side = (this.side = el("div", "rside", rtop));
    const wordbox = el("div", "wordbox", side);
    this.wordOld = el("span", "word old", wordbox);
    this.wordCur = el("span", "word", wordbox);
    this.wordOldText = new Txt(text(this.wordOld));
    this.wordCurText = new Txt(text(this.wordCur));
    const gauge = el("div", "gauge", side);
    this.gauge = new ScaleX(el("i", "", gauge));
    const rankbox = el("div", "rankbox", rtop);
    const letter = (cls: string): Letter => {
      const r = el("div", `rankL ${cls}`, rankbox);
      const glyphs = [text(el("span", "sz", r)), text(el("span", "h top", r)), text(el("span", "h bot", r))];
      el("i", "", el("i", "cut", r));
      return { root: r, glyphs };
    };
    this.rankPrev = letter("prev");
    this.rankCur = letter("cur");
    const rows = el("div", "rows", style);
    this.comboRows = new Show(rows);
    const combo = el("div", "combo", rows);
    this.hitsEl = el("b", "", combo);
    this.hits = new Txt(text(this.hitsEl));
    el("span", "", combo).textContent = "Hits";
    const c2 = (label: string): Txt => {
      const r = el("div", "combo2", rows);
      const t = new Txt(text(el("b", "", r)));
      el("span", "", r).textContent = label;
      return t;
    };
    this.comboDmg = c2("Combo dmg");
    this.comboPts = c2("Style pts");

    /* ---- commands (bottom-left) ---- */
    const reactEl = el("span", "hud-react", bl);
    key("E", "", reactEl);
    this.reactVerb = new Txt(text(el("b", "", reactEl)));
    this.react = new Show(reactEl);
    this.decks = { magic: this.buildDeck(bl, "magic", null, "Magic"), items: this.buildDeck(bl, "items", "Tab", "Items") };

    /* ---- vitals + weapon (bottom-right) ---- */
    const vit = (this.vit = el("div", "hud-vit", this.br));
    this.vitCells = new Flag(vit, "cells");
    this.hpBar = el("div", "hud-bar hp");
    const htrail = el("i", "trail", this.hpBar);
    this.hpTrailBar = new ScaleX(htrail);
    this.hpTrailOpacity = new Opacity(htrail);
    const hpFillEl = el("i", "fill", this.hpBar);
    el("b", "warn", hpFillEl);
    this.hpFill = new ScaleX(hpFillEl);
    this.hpFlash = el("i", "flash", this.hpBar);
    this.hpHilt = el("i", "hud-hilt");
    this.hpNum = el("div", "hud-num hp");
    this.hpText = new Txt(text(el("b", "", this.hpNum)));
    const hpUnits = el("span", "", this.hpNum);
    el("small", "", hpUnits).textContent = "HP";
    this.hpMaxText = new Txt(text(el("small", "", hpUnits)));
    this.hpRow = el("div", "hprow");
    this.cellsRow = el("div", "hud-cells");
    for (let i = 0; i < CELL_COUNT; i++) {
      const c = el("i", "", this.cellsRow);
      const tr2 = el("b", "trail", c);
      this.cellTrail.push(new ScaleX(tr2));
      this.cellTrailOpacity.push(new Opacity(tr2));
      this.cellFill.push(new ScaleX(el("b", "fill", c)));
    }
    const mpBar = el("div", "hud-bar mp");
    this.mpFill = new ScaleX(el("i", "fill", mpBar));
    this.mpZero = new Flag(mpBar, "zero");
    const mpHilt = el("i", "hud-hilt sm");
    const mpNum = el("div", "hud-num mp");
    this.mpNumZero = new Flag(mpNum, "zero");
    this.mpText = new Txt(text(el("b", "", mpNum)));
    const mpUnits = el("span", "", mpNum);
    el("small", "", mpUnits).textContent = "MP";
    this.mpMaxText = new Txt(text(el("small", "", mpUnits)));
    const surge = el("div", "hud-surge");
    for (let i = 0; i < SURGE_CELLS; i++) {
      const c = el("i", "", surge);
      this.surgeCells.push({ on: new Flag(c, "on"), fill: new ScaleX(el("b", "", c)) });
    }
    const surgeHilt = el("i", "hud-hilt sm");
    this.fkey = el("div", "hud-fkey charging");
    key("F", "", this.fkey);
    this.fkeyText = new Txt(text(el("span", "", this.fkey)));
    this.vitTail = [mpBar, mpHilt, mpNum, surge, surgeHilt, this.fkey];

    const weap = el("div", "hud-weapon", this.br);
    const next = el("span", "next", weap);
    el("em", "", next).textContent = "Next";
    this.nextName = new Txt(text(el("span", "", next)));
    const hex = el("div", "hex", weap);
    const hexIn = el("div", "hex-in", hex);
    this.weaponIcon = el("span", "icon", hexIn);
    this.weaponName = new Txt(text(el("b", "", hexIn)));
    key("Q", "q", weap);

    // gun chip (round 9): current gun + the next one on R, beside the melee weapon hex; the rocket
    // launcher's charge glows the hex the same way the old pistol charge did.
    const gunEl = (this.gunChip = el("div", "hud-weapon hud-gun", this.br));
    const gnext = el("span", "next", gunEl);
    el("em", "", gnext).textContent = "Next";
    this.gunNextName = new Txt(text(el("span", "", gnext)));
    const ghex = el("div", "hex", gunEl);
    const ghexIn = el("div", "hex-in", ghex);
    this.gunIcon = el("span", "icon", ghexIn);
    this.gunName = new Txt(text(el("b", "", ghexIn)));
    key("R", "r", gunEl);

    parent.appendChild(root);
    this.setLayout("stack");
    this.hpTrail.reset(1);
    // Web fonts change the rank letter's metrics: re-cut once they are in.
    void document.fonts?.ready.then(() => {
      if (this.rank > 0) this.cutRank();
    });
  }

  private readonly vitTail: HTMLElement[];
  private snapNext = true;

  private get reduced(): boolean {
    return this.reducedQuery?.matches === true;
  }

  /** `modKey` = the chip of the key held to open it (items: Tab); null = none (magic is open by default). */
  private buildDeck(parent: HTMLElement, name: DeckName, modKey: string | null, label: string): DeckEls {
    const root = el("div", `hud-deck ${name} collapsed`, parent);
    const lbl = el("span", "lbl", root);
    const mod = modKey === null ? null : key(modKey, "", lbl);
    text(lbl, label);
    const now = el("span", "now", lbl);
    const nowT = new Txt(text(now));
    const warn = el("em", "warn", lbl);
    const pipsEl = el("span", "pips", lbl);
    const pips: Flag[] = [];
    for (let i = 0; i < 4; i++) pips.push(new Flag(el("i", "", pipsEl), "off"));
    const slotsEl = el("div", "slots", root);
    const slots: SlotEls[] = [];
    for (let i = 0; i < 4; i++) {
      const s = el("div", "hud-slot empty", slotsEl);
      const k = key(String(i + 1), "", s);
      const icon = name === "magic" ? el("span", "glyph", s) : null;
      const nm = el("span", "name", s);
      const cost = el("span", "cost", s);
      slots.push({
        root: s, key: k, icon, iconId: "", name: new Txt(text(nm)), cost: new Txt(text(cost)),
        casting: new Flag(s, "casting"), unaffordable: new Flag(s, "unaffordable"), empty: new Flag(s, "empty"), denied: new Flag(s, "denied"),
      });
    }
    return {
      root, collapsed: new Flag(root, "collapsed"), held: mod && new Flag(mod, "held"), now: nowT, nowZero: new Flag(now, "zero"),
      warn: new Show(warn), warnText: new Txt(text(warn)), pips, slots,
    };
  }

  /** Stack: the vitals sit bottom-right beside the weapon. Cells: top-left above the readout (scheme keep list). */
  private setLayout(layout: "stack" | "cells"): void {
    if (layout === this.layout) return;
    this.layout = layout;
    this.vitCells.set(layout === "cells");
    const v = this.vit;
    v.replaceChildren();
    if (layout === "cells") {
      this.hpRow.replaceChildren(this.hpHilt, this.hpNum);
      v.append(this.hpRow, this.cellsRow, ...this.vitTail);
      this.tl.prepend(v);
    } else {
      v.append(this.hpBar, this.hpHilt, this.hpNum, ...this.vitTail);
      this.br.prepend(v);
    }
  }

  /** Sandbox panels (frame data) join the top-left column, under the readout. */
  mount(panel: HTMLElement): void {
    this.tl.appendChild(panel);
  }

  /** The next update jumps straight to its state: no one-shot motion, trails reset (demo presets, captures). */
  snap(): void {
    this.snapNext = true;
  }

  /** Another scene's World from here on: ends the one-shot motion and the refused-slot flash still running from the old one. */
  reset(): void {
    this.motions.step(Number.POSITIVE_INFINITY);
    this.deniedLeft = 0;
    this.snap();
  }

  /** Draw a state. Call once per render with the time since the last call (seconds; the game passes sim time). */
  update(s: HudState, dt: number): void {
    const step = Math.min(Math.max(dt, 0), 0.1);
    const rm = this.reduced;
    // A jump longer than the loop ever takes live (tools advancing many frames unrendered) lands directly.
    const instant = this.snapNext || dt > JUMP_S;
    this.snapNext = false;
    this.motions.step(step * 1000);
    if (this.cutPending && this.rank > 0) this.cutRank();
    this.setLayout(s.layout);
    this.updateVitals(s, step, rm, instant);
    this.updateWeapon(s);
    this.updateEnemy(s, step, rm, instant);
    this.updateStyle(s, rm, instant);
    this.updateCommands(s, step, rm, instant);
    this.updateReadout(s);
  }

  /* ---------------- vitals ---------------- */
  private updateVitals(s: HudState, dt: number, rm: boolean, instant: boolean): void {
    const frac = s.hp / s.hpMax;
    const t = this.hpTrail;
    if (instant) t.reset(frac);
    else if (this.hpFrac >= 0 && frac < this.hpFrac - 1e-6) this.onHurt(rm);
    this.hpFrac = frac;
    t.step(frac, dt, this.m, rm);
    const trail = s.hpTrail ?? t.trail;
    const fade = s.hpTrail !== null ? 1 : t.fade;
    if (this.layout === "cells") {
      for (let i = 0; i < CELL_COUNT; i++) {
        this.cellFill[i]!.set(frac * CELL_COUNT - i);
        this.cellTrail[i]!.set(trail * CELL_COUNT - i);
        this.cellTrailOpacity[i]!.set(fade);
      }
    } else {
      this.hpFill.set(frac);
      this.hpTrailBar.set(trail);
      this.hpTrailOpacity.set(fade);
    }
    this.low.set(s.lowHp);
    this.lowEdge.set(s.lowHp);
    this.hpText.num(Math.ceil(s.hp));
    this.hpMaxText.num(s.hpMax, (n) => `/${fmtInt(n)}`);

    const mp = Math.floor(s.mp);
    this.mpFill.set(s.mp / s.mpMax);
    this.mpZero.set(mp === 0);
    this.mpNumZero.set(mp === 0);
    this.mpText.num(mp);
    this.mpMaxText.num(s.mpMax, (n) => `/${fmtInt(n)}`);

    for (let i = 0; i < SURGE_CELLS; i++) {
      const f = Math.min(1, Math.max(0, s.surgeBars - i));
      const c = this.surgeCells[i]!;
      c.fill.set(f);
      c.on.set(f >= 1);
    }
    if (s.surge !== this.fkeyState) {
      this.fkey.classList.remove(this.fkeyState || "charging");
      this.fkey.classList.add(s.surge);
      this.fkeyState = s.surge;
    }
    this.fkeyText.str(s.surge === "surging" ? "Surging" : "Surge");
    this.surging.set(s.surge === "surging");
  }

  /** HP dropped: the stack shakes and the bar flashes (reduced motion: nothing moves, the trail still shows). */
  private onHurt(rm: boolean): void {
    if (rm) return;
    const m = this.m;
    this.motions.play(this.vit,
      [{ translate: "0 0" }, { translate: "-0.45cqw 0.15cqw" }, { translate: "0.4cqw -0.1cqw" }, { translate: "-0.25cqw 0" }, { translate: "0.12cqw 0" }, { translate: "0 0" }],
      { duration: m.pulse, easing: "linear" },
    );
    if (this.layout === "stack") this.motions.play(this.hpFlash, [{ opacity: 1 }, { opacity: 0 }], { duration: m.pulse, easing: "linear" });
  }

  /* ---------------- weapon ---------------- */
  private updateWeapon(s: HudState): void {
    if (s.weapon !== this.weapon) {
      this.weapon = s.weapon;
      this.weaponIcon.innerHTML = ICONS[s.weapon] ?? ICONS.blade!;
    }
    this.weaponName.str(WEAPON_NAMES[s.weapon]);
    this.nextName.str(WEAPON_NAMES[s.nextWeapon]);

    if (s.gun !== this.gun) {
      this.gun = s.gun;
      this.gunIcon.innerHTML = GUN_ICONS[s.gun] ?? GUN_ICONS.pistols!;
    }
    this.gunName.str(GUN_NAMES[s.gun]);
    this.gunNextName.str(GUN_NAMES[s.nextGun]);
    // rocket launcher charge: the same charging/ready language as the F key (Trigger Surge)
    const gs = s.gunReady ? "ready" : s.gunCharge > 0 ? "charging" : "";
    if (gs !== this.gunState) {
      if (this.gunState) this.gunChip.classList.remove(this.gunState);
      if (gs) this.gunChip.classList.add(gs);
      this.gunState = gs;
    }
  }

  /* ---------------- enemy ---------------- */
  private updateEnemy(s: HudState, dt: number, rm: boolean, instant: boolean): void {
    const armedLine = !s.enemyShow && s.lockArmed;
    this.enemy.set(s.enemyShow || armedLine);
    this.enemyNone.set(armedLine);
    this.enemyLock.set(s.enemyLocked || s.lockArmed);
    this.enemyLockArmed.set(!s.enemyLocked || !s.enemyShow);
    if (!s.enemyShow) {
      this.enemyId = -1;
      return;
    }
    const frac = s.enemyHp / s.enemyHpMax;
    if (s.enemyId !== this.enemyId || instant) {
      this.enemyId = s.enemyId;
      this.enemyTrail.reset(frac);
    }
    this.enemyTrail.step(frac, dt, this.m, rm);
    this.enemyName.str(s.enemyName);
    this.enemyPct.num(Math.ceil(frac * 100), (n) => `${n}%`);
    this.enemyFill.set(frac);
    this.enemyTrailBar.set(s.enemyTrail ?? this.enemyTrail.trail);
    this.enemyTrailOpacity.set(s.enemyTrail !== null ? 1 : this.enemyTrail.fade);
    this.enemyTag.set(s.enemyTag !== "");
    this.enemyTagText.str(s.enemyTag);
  }

  /* ---------------- style section ---------------- */
  private updateStyle(s: HudState, rm: boolean, instant: boolean): void {
    this.styleShow.set(s.rank > 0 || s.comboShow);
    this.rankShow.set(s.rank > 0);
    if (s.rank !== this.rank) {
      const up = s.rank > this.rank && this.rank >= 0;
      const from = this.rank;
      const fromLetter = this.rankCur.glyphs[0]!.data;
      const fromWord = this.wordCur.textContent ?? "";
      this.rank = s.rank;
      if (s.rank > 0) {
        this.setLetter(s.rankLetter, s.rankWord);
        if (instant || !up) this.stopRankUp();
        // back into a rank lost under a second ago: the quiet crossfade, not the full slam again
        else this.rankUp(from > 0 ? fromLetter : "", from > 0 ? fromWord : "", rm || s.rankRegain);
      }
    }
    this.gauge.set(s.rankProgress);
    this.comboRows.set(s.comboShow);
    if (s.comboHits !== this.lastHits) {
      if (s.comboHits > this.lastHits && s.comboShow && !rm && !instant) {
        this.motions.play(this.hitsEl, [{ transform: "scale(1.4)" }, { transform: "none" }], { duration: this.m.base, easing: this.m.easeSlam });
      }
      this.lastHits = s.comboHits;
    }
    this.hits.num(s.comboHits);
    this.comboDmg.num(s.comboDamage);
    this.comboPts.num(s.comboPoints, (n) => `+${fmtInt(n)}`);
  }

  private setLetter(letter: string, word: string): void {
    const len = Math.min(3, Math.max(1, letter.length));
    if (len !== this.rankLen) {
      this.style.classList.remove(`r${this.rankLen}`);
      this.style.classList.add(`r${len}`);
      this.rankLen = len;
    }
    for (const g of this.rankCur.glyphs) g.data = letter;
    this.wordCurText.str(word);
    this.cutRank();
  }

  /**
   * B's cut: a fixed 10 degree line through 54% of the letter height, with an accent slash that runs
   * out over the word. Measured in px (one forced layout, only when the rank changes) and stored as
   * percentages of the letter box, so it stays right when the HUD scales.
   */
  private cutRank(): void {
    const L = this.rankCur.root;
    const W = L.offsetWidth;
    const H = L.offsetHeight;
    this.cutPending = !W || !H; // hidden (e.g. hudDemo("hidden")): cut on a later draw
    if (this.cutPending) return;
    const cq = this.root.offsetWidth / 100;
    const ext = this.side.offsetWidth + 1.6 * cq;
    const rad = (this.m.cutDeg * Math.PI) / 180;
    const tan = Math.tan(rad);
    const y0 = H * 0.54 - (W / 2) * tan;
    const y = (x: number): number => y0 + x * tan;
    const xl = -W * 2;
    const xr = W * 3;
    const px = (x: number): string => `${((x / W) * 100).toFixed(2)}%`;
    const py = (v: number): string => `${((v / H) * 100).toFixed(2)}%`;
    const poly = (pts: [number, number][]): string => `polygon(${pts.map(([a, b]) => `${px(a)} ${py(b)}`).join(",")})`;
    const th = H * 0.05;
    const x1 = -ext;
    const x2 = W + 0.9 * cq;
    const vars =
      `--clip-top:${poly([[xl, -H], [xr, -H], [xr, y(xr)], [xl, y(xl)]])};` +
      `--clip-bot:${poly([[xl, y(xl)], [xr, y(xr)], [xr, 2 * H], [xl, 2 * H]])};` +
      `--cut-l:${px(x1)};--cut-t:${py(y(x1) - th / 2)};--cut-w:${px((x2 - x1) / Math.cos(rad))};--cut-h:${py(th)}`;
    this.rankCur.root.style.cssText = vars;
    if (vars !== this.cutVars) this.prevVars = this.cutVars;
    this.cutVars = vars;
  }

  private stopRankUp(): void {
    this.motions.cancel(RANK_UP);
    this.wordOldText.str("");
  }

  /** Rank-up (MO, approved): old letter splits, new one slams in, slash strikes, word wipes in. Reduced motion: crossfades. */
  private rankUp(fromLetter: string, fromWord: string, rm: boolean): void {
    this.stopRankUp();
    const m = this.m;
    const run = (e: Element, k: Keyframe[], o: KeyframeAnimationOptions): void => {
      this.motions.play(e, k, { fill: "backwards", ...o }, RANK_UP);
    };
    const [, curTop, curBot] = this.rankCur.root.children;
    const curCut = this.rankCur.root.querySelector(".cut") as HTMLElement;
    const hasPrev = fromLetter !== "";
    if (hasPrev) {
      for (const g of this.rankPrev.glyphs) g.data = fromLetter;
      this.rankPrev.root.style.cssText = this.prevVars;
      this.wordOldText.str(fromWord);
    } else {
      this.wordOldText.str("");
    }
    if (rm) {
      if (hasPrev) {
        run(this.rankPrev.root, [{ opacity: 1 }, { opacity: 0 }], { duration: 150 });
        run(this.wordOld, [{ opacity: 1 }, { opacity: 0 }], { duration: 150 });
      }
      run(this.rankCur.root, [{ opacity: 0 }, { opacity: 1 }], { duration: 150, delay: 120 });
      run(this.wordCur, [{ opacity: 0 }, { opacity: 1 }], { duration: 150, delay: 120 });
      return;
    }
    const q = (v: number): string => `${(v * m.hud1).toFixed(3)}cqw`;
    if (hasPrev) {
      const [, prevTop, prevBot] = this.rankPrev.root.children;
      const prevCut = this.rankPrev.root.querySelector(".cut > i") as HTMLElement;
      run(this.rankPrev.root, [{ opacity: 1 }, { opacity: 1, offset: 0.55 }, { opacity: 0 }], { duration: m.slow, easing: "linear" });
      run(prevTop!, [{ transform: `translate(${q(-1.3)}, ${q(-1)})` }, { transform: `translate(${q(-16.3)}, ${q(-4.2)})` }], { duration: m.split, easing: m.easeSplit, delay: 70 });
      run(prevBot!, [{ transform: `translate(${q(0.4)}, ${q(0.6)})` }, { transform: `translate(${q(15)}, ${q(3.3)})` }], { duration: m.split, easing: m.easeSplit, delay: 70 });
      run(prevCut, [{ filter: "brightness(4)" }, { filter: "brightness(4)", offset: 0.4 }, { filter: "none" }], { duration: m.enter, easing: "linear" });
      run(this.wordOld, [{ opacity: 1 }, { opacity: 0 }], { duration: m.fast, easing: "linear" });
    }
    run(this.rankCur.root, [
      { opacity: 0, transform: `scale(${m.slamScale}) rotate(-6deg)`, filter: "brightness(2)" },
      { opacity: 1, offset: 0.35 },
      { opacity: 1, transform: "none", filter: "none" },
    ], { duration: m.base, easing: m.easeSlam, delay: 200 });
    run(curTop!, [{ transform: `translate(${q(-9.7)}, ${q(-2.5)})` }, { transform: `translate(${q(-1.3)}, ${q(-1)})` }], { duration: m.join, easing: m.easeJoin, delay: 230 });
    run(curBot!, [{ transform: `translate(${q(9.2)}, ${q(2.3)})` }, { transform: `translate(${q(0.4)}, ${q(0.6)})` }], { duration: m.join, easing: m.easeJoin, delay: 230 });
    run(curCut, [{ transform: `rotate(${m.cutDeg}deg) scaleX(0)` }, { transform: `rotate(${m.cutDeg}deg) scaleX(1)` }], { duration: m.strike, easing: m.easeJoin, delay: 380 });
    run(curCut.firstElementChild!, [{ filter: "brightness(4)" }, { filter: "brightness(4)", offset: 0.4 }, { filter: "none" }], { duration: m.pulse, easing: "linear", delay: 380 });
    run(this.wordCur, [
      { clipPath: "inset(-30% 100% -30% 0)" },
      { clipPath: "inset(-30% -8% -30% -8%)" },
    ], { duration: m.wipe, easing: m.easeWipe, delay: 430 });
  }

  private prevVars = "";
  private cutPending = false;

  /* ---------------- commands ---------------- */
  private updateCommands(s: HudState, dt: number, rm: boolean, instant: boolean): void {
    this.react.set(s.reaction !== "");
    this.reactVerb.str(s.reaction);

    if (s.deniedSerial !== this.deniedSerial) {
      this.deniedSerial = s.deniedSerial;
      this.deniedLeft = this.m.flash / 1000;
      this.deniedDeck = s.deniedDeck;
      this.deniedSlot = s.deniedSlot;
      this.deniedReason = s.deniedReason;
      const slot = this.decks[s.deniedDeck].slots[s.deniedSlot];
      if (slot && !rm && !instant) {
        this.motions.play(slot.root,
          [
            { translate: "0 0", filter: "brightness(1.8)" },
            { translate: `-${this.m.hud1}cqw 0`, offset: 0.06 },
            { translate: `${this.m.hud1}cqw 0`, offset: 0.12 },
            { translate: "0 0", filter: "none", offset: 0.18 },
            { translate: "0 0", filter: "none" },
          ],
          { duration: this.m.flash, easing: "linear" },
        );
      }
    } else if (this.deniedLeft > 0) {
      this.deniedLeft = Math.max(0, this.deniedLeft - dt);
    }
    this.updateDeck(this.decks.magic, s.magic, "magic", s, rm || instant);
    this.updateDeck(this.decks.items, s.items, "items", s, rm || instant);
  }

  private updateDeck(d: DeckEls, deck: HudDeck, name: DeckName, s: HudState, still: boolean): void {
    const open = deck.open;
    if (open !== this.deckOpen[name]) {
      this.deckOpen[name] = open;
      d.collapsed.set(!open);
      d.held?.set(open);
      if (open && !still) {
        const from: Keyframe = this.reduced ? { opacity: this.m.deckOpacity } : { opacity: this.m.deckOpacity, transform: `scale(${this.m.deckScale})` };
        this.motions.play(d.root, [from, { opacity: 1, transform: "none" }], { duration: this.m.fast, easing: this.m.easeSnap });
      }
    } else {
      d.collapsed.set(!open);
      d.held?.set(open);
    }
    if (name === "magic") {
      const mp = Math.floor(s.mp);
      d.now.num(mp, (n) => `MP ${n}`);
      d.nowZero.set(mp === 0);
    } else {
      let left = 0;
      for (const sl of deck.slots) if (!sl.empty) left += sl.value;
      d.now.num(left, (n) => `${n} left`);
      d.nowZero.set(left === 0);
    }
    const denied = this.deniedLeft > 0 && this.deniedDeck === name;
    d.warn.set(denied);
    d.warnText.str(this.deniedReason === "mp" ? "Not enough MP" : this.deniedReason === "meter" ? "Not enough Surge" : name === "magic" ? "Empty slot" : "None left");
    for (let i = 0; i < d.slots.length; i++) {
      const v = deck.slots[i]!;
      const e = d.slots[i]!;
      d.pips[i]!.set(v.empty || !v.usable);
      e.empty.set(v.empty);
      if (e.icon && e.iconId !== v.id) {
        e.iconId = v.id;
        e.icon.innerHTML = v.empty ? "" : spellIcon(v.id);
      }
      e.name.str(v.empty ? "Empty" : v.name);
      e.cost.num(v.value);
      const isDenied = denied && this.deniedSlot === i;
      e.denied.set(isDenied);
      e.casting.set(v.casting && !isDenied);
      e.unaffordable.set(!v.empty && !v.usable && !v.casting && !isDenied);
    }
  }

  /* ---------------- readout ---------------- */
  private updateReadout(s: HudState): void {
    const r = s.readout;
    this.readoutEmpty.set(r.empty);
    this.roMsg.set(r.empty);
    this.roSep.set(!r.empty && r.moveCount > 0);
    if (r.empty) {
      this.ro.hits.str("—");
      this.ro.combo.str("—");
      this.ro.last.str("—");
      this.ro.lastMove.str("");
      this.ro.dps.str("—");
    } else {
      this.ro.hits.num(r.hits);
      this.ro.combo.num(r.comboDamage);
      this.ro.last.num(r.lastHit);
      this.ro.lastMove.str(r.lastMove);
      this.ro.dps.num(r.dps, fmt1);
    }
    this.ro.rate.num(r.surgeRate, (n) => `×${n.toFixed(2).replace(/0$/, "")}`);
    this.ro.rank.str(r.rankLetter ? `Rank ${r.rankLetter}` : "No rank");
    for (let i = 0; i < READOUT_MOVE_ROWS; i++) {
      const row = this.roRows[i]!;
      const show = !r.empty && i < r.moveCount;
      row.show.set(show);
      if (!show) continue;
      const mv = r.moves[i]!;
      row.name.str(mv.name);
      row.pts.num(mv.points, (n) => `+${fmtInt(n)}`);
      row.last.set(mv.name === r.lastMove);
    }
  }
}
