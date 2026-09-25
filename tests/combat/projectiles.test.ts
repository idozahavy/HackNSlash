import { describe, expect, it } from "vitest";
import type { HurtCapsule } from "../../src/combat/geometry";
import { BLADE_PROJECTILES } from "../../src/combat/moves/blade";
import { PROJ, Projectile, type ProjectileWorld } from "../../src/combat/projectiles";
import type { ProjectileDef, Vec3 } from "../../src/combat/types";

const DT = 1 / 60;
const def = (kind: string) => BLADE_PROJECTILES.find((p) => p.kind === kind)!;
const capsule = (pos: Vec3): HurtCapsule => ({ pos, radius: 0.5, height: 1.8 });

function world(targets: Record<number, Vec3 | null>, owner: Vec3 = { x: 0, y: 0, z: 0 }): ProjectileWorld {
  return {
    arenaRadius: 15,
    ownerCenter: () => ({ x: owner.x, y: owner.y + 1.1, z: owner.z }),
    targetCenter: (id) => {
      const t = targets[id];
      return t ? { x: t.x, y: t.y + 1, z: t.z } : null;
    },
  };
}

describe("seeking blade throw", () => {
  it("flies to the target, hovers multi-hitting every `every` frames, returns and is caught", () => {
    const target = { x: 0, y: 0, z: 5 };
    const w = world({ 1: target });
    const d = def("bladeThrow");
    const p = new Projectile(1, d, 0, "blade.throw", 1, { x: 0, y: 0, z: 0 }, 0, 1);
    const phases: string[] = [];
    const hitFrames: number[] = [];
    for (let i = 0; i < 400 && !p.done; i++) {
      p.step(DT, w);
      if (phases.at(-1) !== p.phase) phases.push(p.phase);
      if (p.tryHit(1, capsule(target))) hitFrames.push(p.age);
    }
    expect(phases).toEqual(["fly", "hover", "return"]);
    expect(p.done).toBe(true);
    expect(hitFrames.length).toBeGreaterThanOrEqual(Math.floor(d.seek!.hover / d.hit.every!));
    for (let i = 1; i < hitFrames.length; i++) expect(hitFrames[i]! - hitFrames[i - 1]!).toBeGreaterThanOrEqual(d.hit.every!);
    const caught = Math.hypot(p.pos.x, p.pos.y - 1.1, p.pos.z);
    expect(caught).toBeLessThanOrEqual(PROJ.catch + 1e-9);
  });

  it("follows a moving target while hovering", () => {
    const target = { x: 0, y: 0, z: 4 };
    const p = new Projectile(1, def("bladeThrow"), 0, "blade.throw", 1, { x: 0, y: 0, z: 0 }, 0, 1);
    const w = world({ 1: target });
    while (p.phase === "fly") p.step(DT, w);
    target.x = 2;
    p.step(DT, w);
    expect(p.pos.x).toBe(2);
  });

  it("turns back when the target disappears or there is none", () => {
    const gone = new Projectile(1, def("bladeThrow"), 0, "blade.throw", 1, { x: 0, y: 0, z: 0 }, 0, 1);
    gone.step(DT, world({ 1: null }));
    expect(gone.phase).toBe("return");
    const none = new Projectile(2, def("bladeThrow"), 0, "blade.throw", 1, { x: 0, y: 0, z: 0 }, 0, null);
    const w = world({});
    let far = 0;
    while (none.phase === "fly") { none.step(DT, w); far = Math.max(far, none.pos.z); }
    expect(far - PROJ.spawnAir.z).toBeGreaterThanOrEqual(PROJ.noTargetRange);
    expect(far - PROJ.spawnAir.z).toBeLessThan(PROJ.noTargetRange + 0.5);
    for (let i = 0; i < 200 && !none.done; i++) none.step(DT, w);
    expect(none.done).toBe(true);
  });
});

describe("straight projectiles", () => {
  it("the ground wave slides along the floor in the facing direction and ends at `life`", () => {
    const d = def("wave");
    const p = new Projectile(1, d, 0, "blade.wave", 1, { x: 0, y: 0, z: 0 }, Math.PI / 2, null);
    const w = world({});
    let frames = 0;
    while (!p.done && frames < 500) { p.step(DT, w); frames++; }
    expect(frames).toBe(d.life);
    expect(p.pos.y).toBe(0);
    expect(p.pos.z).toBeCloseTo(0);
    expect(p.pos.x).toBeCloseTo(PROJ.spawnGround.z + d.speed * DT * (d.life - 1), 3);
  });

  it("pierce hits every target once; a non-piercing shot ends on its first hit", () => {
    const wave = new Projectile(1, def("wave"), 0, "blade.wave", 1, { x: 0, y: 0, z: 0 }, 0, null);
    const a = capsule({ x: 0, y: 0, z: 1.5 });
    const b = capsule({ x: 0.5, y: 0, z: 1.6 });
    expect(wave.tryHit(1, a)).toBe(true);
    expect(wave.tryHit(2, b)).toBe(true);
    expect(wave.tryHit(1, a)).toBe(false);
    expect(wave.done).toBe(false);
    const bullet: ProjectileDef = { ...def("wave"), kind: "bullet", ground: false, pierce: false };
    const shot = new Projectile(2, bullet, 0, "gun", 1, { x: 0, y: 0, z: 0 }, 0, null);
    expect(shot.tryHit(1, capsule({ x: 0, y: 0, z: 1.5 }))).toBe(true);
    expect(shot.done).toBe(true);
    expect(shot.tryHit(2, b)).toBe(false);
  });

  it("straight shots end at the arena wall", () => {
    const bullet: ProjectileDef = { ...def("wave"), kind: "bullet", ground: false, life: 1000, speed: 60 };
    const p = new Projectile(1, bullet, 0, "gun", 1, { x: 0, y: 0, z: 0 }, 0, null);
    const w = world({});
    for (let i = 0; i < 100 && !p.done; i++) p.step(DT, w);
    expect(p.done).toBe(true);
    expect(p.pos.z).toBeLessThan(16.1);
  });
});
