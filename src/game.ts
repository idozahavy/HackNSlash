import HavokPhysics from "@babylonjs/havok";
import { playEvents } from "./audio/eventSounds";
import { MotionLoops, silenceLoopsWhenHidden, TriggerLog } from "./audio/footsteps";
import { Sfx } from "./audio/sfx";
import type { GameEvent } from "./combat/events";
import { PLAYER_ID } from "./combat/types";
import { FixedLoop, STEP } from "./core/loop";
import type { LaunchOptions } from "./core/params";
import { DEFAULT_SETTINGS, loadSettings, saveSettings, type Settings } from "./core/settings";
import { registerDebug } from "./debug/debugApi";
import { installDebugView, type DebugViewHook } from "./debugview/devhook";
import { FramePanel } from "./hud/framePanel";
import { Hud } from "./hud/hud";
import { buildHudState, createHudState } from "./hud/hudState";
import { HUD_PRESETS, hudPreset, isHudPreset } from "./hud/presets";
import { Gamepad } from "./input/gamepad";
import { InputHub } from "./input/inputHub";
import { KeyboardMouse } from "./input/keyboardMouse";
import { ScriptInput } from "./input/scriptInput";
import { hitstopFramesFromMs, World } from "./sim/world";
import { setArea } from "./ui/area";
import { isMenuTab, MENU_TABS, PauseMenu, type MenuHost, type MenuTab } from "./ui/menus/pauseMenu";
import { applySettings, PinnedSettings, restoreDefaults, type SettingsTargets } from "./ui/menus/settingsApply";
import { preloadModels } from "./view/models/modelSet";
import { Stage } from "./view/stage";
import { View } from "./view/view";

/** Low-HP warning threshold (fraction of max HP) and heartbeat period in seconds. */
const LOW_HP = 0.25;
const HEARTBEAT_S = 0.9;
/** Real-time speed while the sim's perfect-dodge slow-mo runs (30 sim frames last ~1.4 s). */
const PERFECT_DODGE_SLOWMO = 0.35;

/**
 * Per-frame phase timings for __game.perfSample (tools/perf.mjs). The game only calls it while a
 * sampler is attached (`Game.probe`); while it is null each hook costs one branch and no timer reads.
 */
export interface FrameProbe {
  /** One sim step (input sample + World.step, Havok included) took `ms`. */
  step(ms: number): void;
  /** One render: View.render, audio (listener + event sounds + area), HUD + frame panel, misc (hitbox overlay + menu), Babylon scene.render. */
  render(view: number, audio: number, hud: number, misc: number, scene: number): void;
  /** One whole browser frame (every sim step of the tick + the render) started at `start` and took `ms`. */
  frame(start: number, ms: number): void;
}

/** Wires input -> fixed-step world -> view, and runs the render loop. */
export class Game {
  readonly loop: FixedLoop;
  /** Perf sampler (debug API perfSample); null = off. */
  probe: FrameProbe | null = null;
  private lastRealDt = 1 / 60;
  /** Reused every render (buildHudState fills it in place). */
  private readonly hudState = createHudState();
  private hudHidden = false;
  /** Sim time (s) of the last HUD draw: the HUD's motion runs on sim time, so paused captures are deterministic. */
  private hudClock = 0;
  /** Sim time of the next low-HP heartbeat (0 = not beating). */
  private nextBeat = 0;
  /** Glide wind and Quick Run wind loops (audio/footsteps.ts), steered every render from the hero's state. */
  private readonly motionLoops = new MotionLoops();
  /** Running / gliding sound triggers with frame and run-cycle phase (?debug=1 prints them; __game.stepLog()). */
  readonly triggers: TriggerLog;
  /** Hitbox / hurtbox overlay (__game.hitboxes(true)); costs nothing while off. */
  private readonly debugView: DebugViewHook;
  /** Pause menu (Esc / Start / lost pointer lock) and the frame-data panel (sandbox tool). */
  readonly menu: PauseMenu;
  readonly framePanel = new FramePanel();
  /** Called when the menu opens or closes (main.ts hides the click-to-play hint meanwhile). */
  onMenuChange: (() => void) | null = null;
  /** Launched paused for tools (captures, input-check): never pause on our own. */
  private toolRun = false;
  /** Settings pinned for this page load (URL / console), kept out of storage. */
  pinned = new PinnedSettings({ ...DEFAULT_SETTINGS });
  private menuWasPaused = false;
  /** The menu closed while a gamepad button was still down: the sim waits for its release. */
  private resumePending = false;
  private hadLock = false;

  private constructor(
    readonly stage: Stage,
    readonly world: World,
    readonly view: View,
    readonly input: InputHub,
    readonly keyboardMouse: KeyboardMouse,
    readonly sfx: Sfx,
    readonly hud: Hud,
    debug = false,
  ) {
    this.triggers = new TriggerLog(debug, debug);
    this.loop = new FixedLoop({
      step: (dt) => {
        const pr = this.probe, t0 = pr ? performance.now() : 0;
        const frame = this.input.sample(this.view.camera.yaw);
        if (frame.pressed.pause && this.canAutoPause) this.openMenu();
        this.world.step(frame, dt);
        // Perfect dodge: the sim asks for slow-mo frames; the loop turns them into slower real time.
        this.loop.effectScale = this.world.slowMo > 0 ? PERFECT_DODGE_SLOWMO : 1;
        if (pr) pr.step(performance.now() - t0);
      },
      render: (alpha, realDt) => {
        const pr = this.probe, t0 = pr ? performance.now() : 0;
        this.lastRealDt = realDt;
        const events = this.world.drainEvents();
        this.view.render(alpha, realDt, this.input.consumeLook(), events);
        const t1 = pr ? performance.now() : 0;
        const cam = this.stage.camera.position;
        this.sfx.setListener({ x: cam.x, y: cam.y, z: cam.z }, this.view.camera.yaw);
        playEvents(this.sfx, events, (id) => this.actorPos(id));
        // glide / Quick Run winds follow the hero's state; the pause menu fades them out
        const loops = this.motionLoops.update(this.sfx, this.world.player, !this.loop.paused);
        this.triggers.add(events, loops, this.world.frame - 1, this.world.gait.cycle);
        setArea(this.stage.lookName);
        const t2 = pr ? performance.now() : 0;
        this.drawHud(events, alpha);
        const t3 = pr ? performance.now() : 0;
        this.debugView.update(alpha);
        this.menu.update();
        if (this.resumePending && !this.menu.padBusy) {
          this.resumePending = false;
          this.loop.paused = this.menuWasPaused;
        }
        const t4 = pr ? performance.now() : 0;
        this.stage.scene.render();
        if (pr) pr.render(t1 - t0, t2 - t1, t3 - t2, t4 - t3, performance.now() - t4);
      },
    });
    this.debugView = installDebugView(this);
    this.hud.mount(this.framePanel.root);
    this.menu = new PauseMenu(document.body, this.menuHost());
    document.addEventListener("pointerlockchange", () => {
      const locked = document.pointerLockElement === this.canvas;
      // Esc, alt-tab or a lost window focus while playing: pause and show the menu.
      if (!locked && this.hadLock && this.canAutoPause && !this.menu.isOpen) this.openMenu();
      this.hadLock = locked;
    });
  }

  static async create(canvas: HTMLCanvasElement, opts: LaunchOptions): Promise<Game> {
    const stage = Stage.create(canvas);
    // external models first: the View builds every rig synchronously from them (absent / refused = primitives)
    const [havok, models] = await Promise.all([HavokPhysics(), preloadModels(opts.models)]);
    stage.models = models;
    const settings = loadSettings();
    // ?ai= / ?damage= pin the difficulties for this page load only: never saved (PinnedSettings)
    const pinned = new PinnedSettings({ ...settings });
    if (opts.aiDifficulty) pinned.pin(settings, "aiDifficulty", opts.aiDifficulty);
    if (opts.damageDifficulty) pinned.pin(settings, "damageDifficulty", opts.damageDifficulty);
    const world = new World(stage.scene, havok, opts.seed, {
      hitstopFrames: hitstopFramesFromMs(settings.hitstopMs), scene: opts.scene,
      aiDifficulty: settings.aiDifficulty, damageDifficulty: settings.damageDifficulty,
    });
    const view = new View(stage, world, opts.look, settings);
    const km = new KeyboardMouse(canvas);
    const input = new InputHub([km, new Gamepad()]);
    if (opts.script) input.setScript(new ScriptInput(opts.script));
    const sfx = new Sfx();
    sfx.setVolume(settings.masterVolume, settings.sfxVolume);
    // Browsers keep audio suspended until a user gesture on the page.
    const unlock = () => sfx.unlock();
    canvas.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);
    // a hidden tab stops the render loop that steers the glide / Quick Run winds: fade them out then
    silenceLoopsWhenHidden(document, sfx);
    input.setLookSettings(settings.mouseSensitivity, settings.invertY);
    const game = new Game(stage, world, view, input, km, sfx, new Hud(document.body), opts.debug);
    game.pinned = pinned;
    registerDebug("hudDemo", (preset: unknown) => game.hudDemo(preset));
    // running / gliding sound triggers: no argument = the log; true / false = record on / off; "clear" empties it
    registerDebug("stepLog", (...args: unknown[]) => {
      const [a] = args;
      if (args.length > 1 || (a !== undefined && typeof a !== "boolean" && a !== "clear")) throw new Error('stepLog(): no argument, true / false, or "clear"');
      if (a === "clear") game.triggers.entries.length = 0;
      else if (typeof a === "boolean") game.triggers.on = a;
      return { on: game.triggers.on, entries: game.triggers.entries.map((t) => ({ ...t })) };
    });
    // boot soles as last drawn (does the planted foot touch the floor on its step?) and the audio graph's size
    registerDebug("heroBoots", (...args: unknown[]) => {
      if (args.length) throw new Error("heroBoots() takes no arguments");
      return game.view.heroBoots();
    });
    registerDebug("audioStats", (...args: unknown[]) => {
      if (args.length) throw new Error("audioStats() takes no arguments");
      return game.sfx.stats();
    });
    // which external models are in use (?models=on|off|fixtures): loaded / failed (with the reason) / absent
    registerDebug("models", (...args: unknown[]) => {
      if (args.length) throw new Error("models() takes no arguments");
      return { source: stage.models.source, models: stage.models.status.map((s) => ({ ...s })) };
    });
    registerDebug("menu", (tab: unknown, row?: unknown) => game.debugMenu(tab, row));
    // Captures / tests: opens the Abilities tab at the magic deck and opens slot 0-3's spell picker popup.
    registerDebug("spellPicker", (slot: unknown) => {
      if (typeof slot !== "number" || !Number.isInteger(slot) || slot < 0 || slot > 3) throw new Error("spellPicker(slot): slot must be an integer 0-3");
      game.openMenu("spells");
      game.menu.openSlotPicker(slot);
      game.loop.advance(0);
      return { open: game.menu.isOpen, tab: game.menu.currentTab };
    });
    registerDebug("framePanel", (on: unknown) => {
      if (typeof on !== "boolean") throw new Error("framePanel(on) takes true or false");
      game.framePanel.setEnabled(on);
      game.loop.advance(0);
      return { on };
    });
    game.toolRun = opts.paused;
    game.loop.paused = opts.paused;
    await stage.scene.whenReadyAsync();
    return game;
  }

  start(): void {
    const engine = this.stage.engine;
    engine.runRenderLoop(() => {
      const pr = this.probe;
      if (!pr) {
        this.loop.tick(engine.getDeltaTime() / 1000);
        return;
      }
      const t0 = performance.now();
      this.loop.tick(engine.getDeltaTime() / 1000);
      pr.frame(t0, performance.now() - t0);
    });
    window.addEventListener("resize", () => engine.resize());
  }

  /**
   * HUD after the view, once per render: a forced demo state, or the sim read through buildHudState.
   * Its clock is sim time (frame + interpolation alpha): smooth at any refresh rate, frozen while the
   * loop is paused, so tool captures are deterministic.
   */
  private drawHud(events: readonly GameEvent[], alpha: number): void {
    const now = (this.world.frame + alpha) * STEP;
    const dt = Math.max(0, now - this.hudClock);
    this.hudClock = now;
    this.heartbeat(now);
    if (this.hudHidden) return;
    const layout = this.view.settings.healthLayout;
    this.hud.update(this.hud.demo ?? buildHudState(this.world, { area: this.stage.lookName, layout, events }, this.hudState), dt);
    this.framePanel.update(this.world);
  }

  /**
   * Low-HP heartbeat (decision round 7), same rule as HudState.lowHp: under 25% HP and not knocked out.
   * Paced on sim time, so it stops with the pause menu and follows slow-mo.
   */
  private heartbeat(now: number): void {
    const p = this.world.player;
    if (p.ko || p.hp >= p.hpMax * LOW_HP) {
      this.nextBeat = 0;
      return;
    }
    if (now < this.nextBeat) return;
    this.sfx.play("heartbeat");
    this.nextBeat = now + HEARTBEAT_S;
  }

  /**
   * Debug (__game.hudDemo): force a HUD preset for captures ("full", "cells", ... see HUD_PRESETS),
   * "live" for sim data again, or "hidden" to drop the HUD (perf comparisons).
   */
  hudDemo(preset: unknown): { preset: string } {
    if (preset !== "live" && preset !== "hidden" && !isHudPreset(preset)) throw new Error(`hudDemo(preset): one of live, hidden, ${HUD_PRESETS.join(", ")}`);
    this.hudHidden = preset === "hidden";
    this.hud.root.hidden = this.hudHidden;
    this.hud.demo = isHudPreset(preset) ? hudPreset(preset, this.stage.lookName, this.view.settings.healthLayout) : null;
    this.hud.snap();
    this.loop.advance(0);
    return { preset };
  }

  private get canvas(): HTMLCanvasElement | null {
    return this.stage.engine.getRenderingCanvas();
  }

  /** Live play only: tool runs (paused launch, scripted input) never pause themselves. */
  private get canAutoPause(): boolean {
    return !this.toolRun && !this.input.scripted;
  }

  /** Pause the sim and show the menu (on a tab, or the last one). */
  openMenu(tab?: MenuTab): void {
    if (!this.menu.isOpen) this.menuWasPaused = this.loop.paused;
    this.loop.paused = true;
    this.resumePending = false;
    this.menu.open(tab);
    // Opened from the gamepad while the mouse was captured: free it for the menu.
    if (document.pointerLockElement === this.canvas) document.exitPointerLock();
    this.onMenuChange?.();
  }

  /** Close the menu and resume. A click or key press captures the mouse again (browsers need a gesture). */
  closeMenu(gesture: boolean): void {
    if (!this.menu.isOpen) return;
    this.menu.close();
    const c = this.canvas;
    if (c) {
      c.focus();
      if (gesture && this.canAutoPause && document.pointerLockElement !== c) {
        const p = c.requestPointerLock() as unknown as Promise<void> | undefined;
        p?.catch(() => undefined); // refused (e.g. right after Esc): the next canvas click captures it
      }
    }
    if (this.menu.padBusy) this.resumePending = true;
    else this.loop.paused = this.menuWasPaused;
    this.onMenuChange?.();
  }

  /** Debug (__game.menu): open a tab for captures, or "closed"; `row` focuses (and scrolls to) a row by its name. Validated. */
  debugMenu(tab: unknown, row?: unknown): { open: boolean; tab: MenuTab } {
    if (row !== undefined && (typeof row !== "string" || row.length === 0 || row.length > 60)) throw new Error("menu(tab, row?): row is a row name (1-60 characters)");
    if (tab === "closed") this.closeMenu(false);
    else if (isMenuTab(tab)) this.openMenu(tab);
    else throw new Error(`menu(tab, row?): one of closed, ${MENU_TABS.join(", ")}`);
    if (typeof row === "string" && !this.menu.focusRow(row)) throw new Error(`menu(tab, row?): no row named "${row}" on ${this.menu.currentTab}`);
    this.loop.advance(0);
    return { open: this.menu.isOpen, tab: this.menu.currentTab };
  }

  private menuHost(): MenuHost {
    const g = this;
    const targets: SettingsTargets = { sfx: this.sfx, world: this.world, input: this.input, hitstopFrames: hitstopFramesFromMs };
    return {
      get settings() {
        return g.view.settings;
      },
      // a key the player sets in the menu is his (no longer pinned); pinned keys keep their saved value in storage
      applySettings(change) {
        applySettings(g.view.settings, change, targets);
        saveSettings(g.pinned.toStore(g.view.settings, Object.keys(change) as (keyof Settings)[]));
      },
      restoreDefaults() {
        restoreDefaults(g.view.settings, targets);
        saveSettings(g.pinned.toStore(g.view.settings, Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]));
      },
      resume: (gesture) => this.closeMenu(gesture),
      loadout: {
        get abilities() {
          return g.world.player.abilities;
        },
        equip: (id) => g.world.equipAbility(id),
        unequip: (id) => g.world.unequipAbility(id),
        get spells() {
          return g.world.player.spellLoadout;
        },
        setSpells: (ids) => g.world.setSpellLoadout(ids),
      },
      sandbox: {
        counts: () => g.world.enemyCounts(),
        spawn: (kind, count) => void g.world.spawn(kind, count),
        clear: () => g.world.clearEnemies(),
        reset: () => g.world.resetSandbox(),
        get ai() {
          return g.world.ai;
        },
        setAi: (on) => g.world.setAi(on),
        get area() {
          return g.stage.lookName;
        },
        setArea: (area) => g.view.setLook(area),
        get scene() {
          return g.world.sceneKind;
        },
        // a scene switch rebuilds the whole physics world, so it is a reload, not an in-place change
        gotoScene: (scene) => {
          const url = new URL(location.href);
          url.searchParams.set("scene", scene);
          location.href = url.toString();
        },
        get hitboxes() {
          return g.debugView.hitboxesOn;
        },
        setHitboxes: (on) => g.debugView.setHitboxes(on),
        get frames() {
          return g.framePanel.isEnabled;
        },
        setFrames: (on) => g.framePanel.setEnabled(on),
        get slowmo() {
          return g.loop.timeScale;
        },
        setSlowmo: (scale) => {
          g.loop.timeScale = scale;
        },
      },
    };
  }

  private actorPos(id: number): { x: number; y: number; z: number } | null {
    if (id === PLAYER_ID) return this.world.player.pos;
    return this.world.targets.find((t) => t.id === id)?.pos ?? null;
  }

  get fps(): number {
    return this.stage.engine.getFps();
  }

  get frameMs(): number {
    return this.lastRealDt * 1000;
  }
}
