import { NullEngine, type Engine } from "@babylonjs/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import "./helpers/viewShims";
import { DEFAULT_SETTINGS } from "../src/core/settings";
import { MELEE } from "../src/combat/movesets";
import { restoreDebug, savedDebug } from "../src/debug/debugApi";
import { InputHub } from "../src/input/inputHub";
import { noActions } from "../src/input/actions";
import { parseScript, ScriptInput, type ScriptStep } from "../src/input/scriptInput";
import { Session, type SessionSpec } from "../src/session";
import { World, type SceneKind } from "../src/sim/world";
import { NO_MODELS } from "../src/view/models/modelSet";
import { Stage } from "../src/view/stage";
import { havok, headlessWorld } from "./helpers/headlessWorld";

/** Playtest 2 #4: arena <-> field in the page. What runs without a DOM: Session, World.dispose, World.carry / adopt. */

type Fn = (...a: unknown[]) => unknown;

/** Counts Havok's live handles (created minus released) per kind while `run` runs. The wasm heap is never collected. */
async function havokBalance(run: () => void | Promise<void>): Promise<Record<string, number>> {
  const hk = (await havok()) as unknown as Record<string, Fn>;
  const live: Record<string, number> = { World: 0, Body: 0, Shape: 0, QueryCollector: 0 };
  const undo: (() => void)[] = [];
  for (const [name, fn] of Object.entries(hk)) {
    const m = /^HP_(World|Body|Shape|QueryCollector)_(Create|Release)/.exec(name);
    if (!m || name === "HP_Shape_CreateDebugDisplayGeometry") continue;
    hk[name] = (...a: unknown[]) => {
      live[m[1]!]! += m[2] === "Create" ? 1 : -1;
      return fn.apply(hk, a);
    };
    undo.push(() => (hk[name] = fn));
  }
  try {
    await run();
  } finally {
    for (const u of undo) u();
  }
  return live;
}

const FIGHT: ScriptStep[] = [
  { at: 0, move: [0, 1] }, { at: 20, tap: ["attack"] }, { at: 40, tap: ["attack"] }, { at: 60, tap: ["jump"] },
  { at: 90, tap: ["swapNext"] }, { at: 100, tap: ["attack"] }, { at: 130, move: [1, 0.4] }, { at: 160, press: ["shoot"] },
] as ScriptStep[];

function play(world: World, frames: number, steps: ScriptStep[] = FIGHT): ReturnType<World["snapshot"]> {
  const hub = new InputHub([]);
  hub.setScript(new ScriptInput(parseScript(steps.filter((s) => s.at < frames))));
  for (let i = 0; i < frames; i++) world.step(hub.sample(0), 1 / 60);
  return world.snapshot();
}

describe("World.dispose", () => {
  for (const scene of ["arena", "field"] as const) {
    it(`gives every Havok world, body, shape and collector of the ${scene} back`, async () => {
      const live = await havokBalance(async () => {
        const h = await headlessWorld(1, scene);
        h.world.spawn("imp", 5);
        h.world.spawn("brute", 1);
        play(h.world, 120);
        h.world.dispose();
        h.world.dispose(); // twice does no harm
        h.dispose();
      });
      expect(live).toEqual({ World: 0, Body: 0, Shape: 0, QueryCollector: 0 });
    });
  }
});

describe("World.carry / adopt", () => {
  it("takes the loadout, the weapon and gun in hand and the AI toggle along, nothing else", async () => {
    const a = await headlessWorld(1, "arena"), b = await headlessWorld(1, "field"), fresh = await headlessWorld(1, "field");
    const w = a.world, p = w.player;
    w.setSpellLoadout(["gravity", null, "aero", "fire"]);
    expect(w.equipAbility("explosion").ok).toBe(true);
    p.items.use("potion");
    p.fighter.swap(MELEE[2]!);
    p.guns.view.gun = "rocket";
    w.setAi(false);
    // the fight he leaves behind
    p.hp = 12;
    p.mp.value = 3;
    w.giveMeter(6);
    w.style.points = 900;
    w.spawn("imp", 3);
    play(w, 90);

    const c = w.carry();
    b.world.adopt(c);
    const got = b.world.snapshot(), want = fresh.world.snapshot();
    expect(got.player.spellLoadout).toEqual(["gravity", null, "aero", "fire"]);
    expect(got.player.abilities.equipped).toEqual(["explosion"]);
    expect(got.player.abilities.ap).toBe(w.player.abilities.ap);
    expect(got.player.items).toEqual({ ...p.items.counts });
    expect(got.player.items).not.toEqual(want.player.items);
    expect(got.player.weapon).toBe(p.combat.weapon);
    expect(got.player.guns.gun).toBe("rocket");
    expect(got.ai).toBe(false);
    // the HUD's deck shows it at once
    expect(b.world.player.deck.magic.map((s) => s.id)).toEqual(["gravity", "", "aero", "fire"]);
    // everything else is a fresh start: undo what he brought and it is the fresh field
    const { spellLoadout, abilities, items, weapon } = want.player;
    expect({ ...got, ai: true, player: { ...got.player, spellLoadout, abilities, items, weapon, guns: want.player.guns } }).toEqual(want);
    // a copy: the old World playing on (or going) changes nothing here
    p.items.use("ether");
    w.setSpellLoadout(["fire", "ice", "thunder", "heal"]);
    expect(b.world.snapshot()).toEqual(got);
    for (const h of [a, b, fresh]) h.dispose();
  });

  it("a switched scene plays exactly like a freshly loaded one", async () => {
    for (const scene of ["arena", "field"] as const) {
      const from = await headlessWorld(7, scene === "arena" ? "field" : "arena"), into = await headlessWorld(7, scene), fresh = await headlessWorld(7, scene);
      play(from.world, 200);
      from.world.player.fighter.swap(MELEE[0]!); // the script swapped weapons; back to the one a fresh start has
      into.world.adopt(from.world.carry());
      from.world.dispose(); // the old scene goes while the new one runs
      from.dispose();
      expect(play(into.world, 240)).toEqual(play(fresh.world, 240));
      into.dispose();
      fresh.dispose();
    }
  });
});

describe("Session", () => {
  const spec = async (engine: Engine, scene: SceneKind, more: Partial<SessionSpec> = {}): Promise<SessionSpec> =>
    ({ engine, havok: (await havok()) as never, seed: 1, scene, look: "plaza", settings: { ...DEFAULT_SETTINGS }, models: NO_MODELS, ...more });
  afterEach(() => vi.restoreAllMocks());

  /** What a leaked scene would leave on the engine, which outlives it. */
  const held = async (engine: Engine) => {
    await new Promise((r) => setTimeout(r, 0)); // Babylon takes removed observers out a task later
    const e = engine as unknown as { _uniformBuffers: unknown[]; postProcesses: unknown[] };
    const observers = Object.entries(engine).filter(([k]) => k.endsWith("Observable")).reduce((n, [, o]) => n + ((o as { observers?: unknown[] })?.observers?.length ?? 0), 0);
    // the NullEngine never drops a released texture from its list, so count the ones somebody still holds
    const textures = engine.getLoadedTexturesCache().filter((t) => (t as unknown as { _references: number })._references > 0).length;
    return { scenes: engine.scenes.length, textures, ubos: e._uniformBuffers.length, posts: e.postProcesses.length, observers };
  };
  const draw = (s: Session) => {
    s.world.step(new InputHub([]).sample(0), 1 / 60);
    s.view.render(0, 1 / 60, { dx: 0, dy: 0 }, s.world.drainEvents());
    s.debugView.update(0);
  };

  it("going round arena and field leaves nothing behind on the engine or in Havok", async () => {
    const engine = new NullEngine() as unknown as Engine;
    const rounds: unknown[] = [];
    let last: Session | null = null;
    const live = await havokBalance(async () => {
      for (const scene of ["arena", "field", "arena", "field", "arena"] as const) {
        const old = last as Session | null;
        const next = new Session(await spec(engine, scene, { carry: old?.world.carry() }));
        next.debugView.setHitboxes(true); // its engine observer has to go too
        draw(next);
        old?.dispose();
        rounds.push({ scene, meshes: next.stage.scene.meshes.length, materials: next.stage.scene.materials.length, ...(await held(engine)) });
        last = next;
      }
      last!.dispose();
    });
    expect(rounds[2]).toEqual(rounds[0]);
    expect(rounds[4]).toEqual(rounds[0]);
    expect(rounds[3]).toEqual(rounds[1]);
    expect(await held(engine)).toMatchObject({ scenes: 0, textures: 0, posts: 0 });
    expect(live).toEqual({ World: 0, Body: 0, Shape: 0, QueryCollector: 0 });
    engine.dispose();
  }, 120_000);

  it("starts from the live settings and look, and hands the models to the new rigs", async () => {
    const engine = new NullEngine() as unknown as Engine;
    const settings = { ...DEFAULT_SETTINGS, hitstopMs: 50, aiDifficulty: "hard" as const, damageDifficulty: "easy" as const };
    const s = new Session(await spec(engine, "arena", { settings, look: "neon" }));
    expect(s.kind).toBe("arena");
    expect(s.world.hitstopFrames).toBe(3);
    expect(s.world.difficulty).toEqual({ ai: "hard", damage: "easy" });
    expect(s.view.settings).toBe(settings);
    expect(s.stage.lookName).toBe("neon");
    expect(s.stage.models).toBe(NO_MODELS);
    s.dispose();
    engine.dispose();
  }, 60_000);

  it("a build that fails half-way cleans up after itself and leaves the running scene and its console tools alone", async () => {
    const engine = new NullEngine() as unknown as Engine;
    const running = new Session(await spec(engine, "arena"));
    draw(running);
    const before = await held(engine), tools = savedDebug();
    const live = await havokBalance(async () => {
      const bad = await spec(engine, "field", { look: "no such look" as never }); // the World builds, the View throws
      expect(() => new Session(bad)).toThrow();
      // the World itself throws, its level colliders built already
      vi.spyOn(World.prototype, "groundY").mockImplementation(() => { throw new Error("no ground"); });
      expect(() => new Session({ ...bad, look: "plaza" })).toThrow("no ground");
      vi.restoreAllMocks();
      // the Stage itself throws: half-way (its shadow setup), and near its end (its look root, everything else is there)
      const at = [[Stage.prototype, "useShadowBox"], [Object.getPrototypeOf(running.stage.scene), "addTransformNode"]] as const;
      for (const [proto, method] of at) {
        const real = proto[method];
        proto[method] = () => { throw new Error("no stage"); };
        try {
          expect(() => new Session({ ...bad, look: "plaza" })).toThrow("no stage");
        } finally {
          proto[method] = real;
        }
        expect(engine.scenes).toEqual([running.stage.scene]);
      }
    });
    expect(live).toEqual({ World: 0, Body: 0, Shape: 0, QueryCollector: 0 });
    expect(await held(engine)).toEqual(before);
    restoreDebug(tools);
    expect(savedDebug()).toEqual(tools);
    draw(running);
    expect(running.world.frame).toBe(2);
    running.dispose();
    engine.dispose();
  }, 60_000);
});

describe("InputHub.flush", () => {
  it("drops presses and mouse look collected while nobody sampled, keeps what is held", () => {
    let pressed = { ...noActions(), attack: true };
    let dx = 5;
    const hub = new InputHub([{
      poll: () => { const s = { held: { ...noActions(), guard: true }, pressed, moveX: 0, moveY: 1 }; pressed = noActions(); return s; },
      consumeLook: () => { const l = { dx, dy: 0 }; dx = 0; return l; },
    }]);
    hub.flush();
    const f = hub.sample(0);
    expect(f.pressed.attack).toBe(false);
    expect(f.held.guard).toBe(true);
    expect(f.moveY).toBe(1);
    expect(hub.consumeLook()).toEqual({ dx: 0, dy: 0 });
  });
});
