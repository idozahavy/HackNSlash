import HavokPhysics from "@babylonjs/havok";
import { playEvents } from "./audio/eventSounds";
import { MotionLoops, silenceLoopsWhenHidden, TriggerLog } from "./audio/footsteps";
import { Sfx } from "./audio/sfx";
import type { GameEvent } from "./combat/events";
import { PLAYER_ID } from "./combat/types";
import { FixedLoop, STEP } from "./core/loop";
import type { LaunchOptions } from "./core/params";
import { DEFAULT_SETTINGS, loadSettings, saveSettings, type Settings } from "./core/settings";
import { registerDebug, restoreDebug, savedDebug } from "./debug/debugApi";
import { FramePanel } from "./hud/framePanel";
import { Hud } from "./hud/hud";
import { buildHudState, createHudState } from "./hud/hudState";
import { HUD_PRESETS, hudPreset, isHudPreset } from "./hud/presets";
import { Gamepad } from "./input/gamepad";
import { InputHub } from "./input/inputHub";
import { KeyboardMouse } from "./input/keyboardMouse";
import { ScriptInput } from "./input/scriptInput";
import { Session } from "./session";
import { hitstopFramesFromMs, type SceneKind, type World } from "./sim/world";
import { setArea } from "./ui/area";
import { isMenuTab, MENU_TABS, PauseMenu, type MenuHost, type MenuTab } from "./ui/menus/pauseMenu";
import { applySettings, PinnedSettings, restoreDefaults, type SettingsTargets } from "./ui/menus/settingsApply";
import { painted, type StatusScreen } from "./ui/status";
import { preloadModels } from "./view/models/modelSet";
import { Stage } from "./view/stage";
import type { View } from "./view/view";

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
  /** The Babylon scene it samples is about to be disposed (scene switch). */
  sceneGone(): void;
}

/** How a scene switch went (Game.switchScene): `scene` = the one shown now, `ms` = from the pick until the player has control there. */
export interface SwitchResult {
  scene: SceneKind;
  switched: boolean;
  ms: number;
  /** The new scene could not be built: the player is back in the old one. */
  error?: string;
}

/** A scene whose build takes longer than this (ms) gets the loading card on the cover, a quicker one only the fade. */
const CARD_AFTER = 500;
/** Build times (ms) assumed until this page has measured its own: a mid-range desktop, first visit. */
const BUILD_GUESS: Readonly<Record<SceneKind, number>> = { arena: 400, field: 1500 };
/** Frames a new scene may take to compile its shaders before the switch counts as failed (frames: a hidden tab waits). */
const READY_FRAMES = 1800;
/** How long the cover shows why a switch failed before the old scene comes back (ms). */
const ERROR_HOLD = 3200;
/** Mouse look of a frame in which the player has no control. */
const NO_LOOK = { dx: 0, dy: 0 } as const;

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
  private motionLoops = new MotionLoops();
  /** Running / gliding sound triggers with frame and run-cycle phase (?debug=1 prints them; __game.stepLog()). */
  readonly triggers: TriggerLog;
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
  /** A scene switch is running (switchScene): the sim holds still, the menu stays shut, a second pick is ignored. */
  private switching = false;
  /** The cover hides everything: nothing is drawn while the new scene is built and its shaders compile. */
  private covered = false;
  /** The mouse capture was lost during the switch (Esc, alt-tab): the menu opens once the new scene is there. */
  private lostLock = false;
  /** Measured build times (ms) of this page, per scene (CARD_AFTER). */
  private readonly buildMs: Partial<Record<SceneKind, number>> = {};

  private constructor(
    /** The scene being played; a scene switch replaces it, so read stage / world / view through the getters, never keep them. */
    private session: Session,
    /** The one Havok wasm instance: every World shares it (a second HavokPhysics() would load a second wasm). */
    private readonly havok: Awaited<ReturnType<typeof HavokPhysics>>,
    readonly input: InputHub,
    readonly keyboardMouse: KeyboardMouse,
    readonly sfx: Sfx,
    readonly hud: Hud,
    private readonly status: StatusScreen,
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
        const look = this.input.consumeLook(); // taken during a scene switch too, but it turns no camera then
        this.view.render(alpha, realDt, this.switching ? NO_LOOK : look, events);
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
        this.session.debugView.update(alpha);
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
    this.hud.mount(this.framePanel.root);
    this.menu = new PauseMenu(document.body, this.menuHost());
    document.addEventListener("pointerlockchange", () => {
      const locked = document.pointerLockElement === this.canvas;
      const lost = !locked && this.hadLock;
      this.hadLock = locked;
      if (this.switching) this.lostLock = lost || (this.lostLock && !locked);
      // Esc, alt-tab or a lost window focus while playing: pause and show the menu.
      else if (lost && this.canAutoPause && !this.menu.isOpen) this.openMenu();
    });
  }

  get stage(): Stage {
    return this.session.stage;
  }

  get world(): World {
    return this.session.world;
  }

  get view(): View {
    return this.session.view;
  }

  static async create(canvas: HTMLCanvasElement, opts: LaunchOptions, status: StatusScreen): Promise<Game> {
    const engine = Stage.createEngine(canvas);
    // external models first: the View builds every rig synchronously from them (absent / refused = primitives)
    const [havok, models] = await Promise.all([HavokPhysics(), preloadModels(opts.models)]);
    const settings = loadSettings();
    // ?ai= / ?damage= pin the difficulties for this page load only: never saved (PinnedSettings)
    const pinned = new PinnedSettings({ ...settings });
    if (opts.aiDifficulty) pinned.pin(settings, "aiDifficulty", opts.aiDifficulty);
    if (opts.damageDifficulty) pinned.pin(settings, "damageDifficulty", opts.damageDifficulty);
    const session = new Session({ engine, havok, seed: opts.seed, scene: opts.scene, look: opts.look, settings, models });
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
    const game = new Game(session, havok, input, km, sfx, new Hud(document.body), status, opts.debug);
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
      const { source, status: list } = game.stage.models;
      return { source, models: list.map((s) => ({ ...s })) };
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
    await session.stage.scene.whenReadyAsync();
    return game;
  }

  /**
   * Switches to another scene in the page (decision "Scene switch", playtest 2 #4): the game fades under the cover, the
   * new scene is built beside the old one, then the old one is disposed and the player is dropped in. He keeps his
   * loadout, weapon and gun in hand and the sandbox toggles; HP, MP, Surge and style start fresh. The engine, canvas
   * (with the mouse capture), devices, sounds, HUD, menu and loop go on. A scene that cannot be built leaves him in the
   * old one, with the reason on the cover for a moment.
   *
   * Everything after the fade runs between two frames, so a pick made inside the render hook (a gamepad in the menu)
   * never swaps the scene under a frame being drawn. `gesture`: called from a click or key press, which may capture the
   * mouse again.
   */
  async switchScene(scene: SceneKind, gesture = false): Promise<SwitchResult> {
    if (this.switching || scene === this.session.kind) return { scene: this.session.kind, switched: false, ms: 0 };
    const t0 = performance.now();
    this.switching = true;
    this.lostLock = false;
    this.closeMenu(gesture); // asks for the mouse capture now: browsers grant it only inside the click
    const paused = this.resumePending ? this.menuWasPaused : this.loop.paused;
    this.resumePending = false;
    this.loop.paused = true;
    await this.status.cover((this.buildMs[scene] ?? BUILD_GUESS[scene]) > CARD_AFTER);
    this.covered = true;
    await painted();
    let error: string | undefined, next: Session | null = null;
    try {
      const from = performance.now();
      next = await this.build(scene);
      this.buildMs[scene] = performance.now() - from;
    } catch (e) {
      error = (e instanceof Error ? e.message : String(e)) || "Unknown error";
      console.error(`[scene] could not switch to the ${scene}:`, e);
      this.status.error(`Could not load the ${scene}`, `${error.replace(/[.!?]?$/, ".")} You are back in the ${this.session.kind}.`);
      await new Promise((done) => setTimeout(done, ERROR_HOLD));
    }
    if (next) this.take(next); // outside the try: from here on he is in the new scene, whatever happens
    this.input.flush();
    // the first frames upload textures and draw the shadow maps: they stay under the cover
    this.covered = false;
    await painted();
    await painted();
    this.switching = false;
    this.input.flush(); // what was pressed meanwhile is not for the new scene
    this.loop.paused = paused;
    if (this.lostLock && this.canAutoPause) this.openMenu();
    else if (this.menu.padBusy) {
      // the button that picked the scene is not an action in it
      this.menuWasPaused = paused;
      this.resumePending = this.loop.paused = true;
    }
    const ms = performance.now() - t0;
    await this.status.reveal();
    return { scene: this.session.kind, switched: error === undefined, ms, ...(error === undefined ? {} : { error }) };
  }

  /** Builds the next scene beside the running one and waits for its shaders. Throws with the running one untouched. */
  private async build(scene: SceneKind): Promise<Session> {
    const { stage, world, view } = this;
    const tools = savedDebug(), from = performance.now();
    let next: Session | null = null;
    try {
      next = new Session({
        engine: stage.engine, havok: this.havok, seed: world.seed, scene, look: stage.lookName,
        settings: view.settings, models: stage.models, carry: world.carry(),
      });
      for (let i = 0; !next.stage.scene.isReady(false); i++) {
        if (i >= READY_FRAMES) throw new Error("Its shaders did not compile in time.");
        if (performance.now() - from > CARD_AFTER) this.status.card();
        await painted();
      }
      return next;
    } catch (e) {
      next?.dispose();
      restoreDebug(tools);
      throw e;
    }
  }

  /**
   * The new scene takes over: nothing of the old World's events, sounds or HUD state carries on, and the old scene goes.
   * Never throws: the player is in the new scene from the first line, so a step that fails is a bug to log, not a failed
   * switch, and it does not keep the later ones from running.
   */
  private take(next: Session): void {
    const old = this.session;
    this.session = next;
    const step = (what: string, run: () => void): void => {
      try {
        run();
      } catch (e) {
        console.error(`[scene] in the ${next.kind}, but ${what} failed:`, e);
      }
    };
    step("clearing what the old scene left", () => {
      this.probe?.sceneGone();
      next.debugView.setHitboxes(old.debugView.hitboxesOn);
      this.sfx.stopLoops();
      this.motionLoops = new MotionLoops();
      this.triggers.entries.length = 0;
      this.loop.advance(0, false); // drops the part of a step the old scene had left
      this.loop.effectScale = 1;
      this.hudClock = 0;
      this.nextBeat = 0;
      this.hud.reset();
      this.framePanel.reset();
      this.menu.syncAll();
    });
    step(`disposing the ${old.kind}`, () => old.dispose());
    // a reload stays in this scene. Browsers may refuse this (a SecurityError: too many address changes in a short time,
    // or a sandboxed page); then only the address is out of date
    step("changing the address", () => {
      const url = new URL(location.href);
      url.searchParams.set("scene", next.kind);
      history.replaceState(history.state, "", url);
    });
  }

  start(): void {
    const engine = this.stage.engine;
    engine.runRenderLoop(() => {
      if (this.covered) return;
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
    if (this.switching) return;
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
    // the World changes with the scene: always the current one
    const targets: SettingsTargets = { sfx: this.sfx, get world() { return g.world; }, input: this.input, hitstopFrames: hitstopFramesFromMs };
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
        gotoScene: (scene) => void g.switchScene(scene, navigator.userActivation?.isActive === true),
        get hitboxes() {
          return g.session.debugView.hitboxesOn;
        },
        setHitboxes: (on) => g.session.debugView.setHitboxes(on),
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
