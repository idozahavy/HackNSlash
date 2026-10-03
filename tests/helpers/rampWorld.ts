import { HavokPlugin, Mesh, NullEngine, PhysicsAggregate, PhysicsShapeType, Scene, Vector3, VertexData } from "@babylonjs/core";
import type { GameEvent } from "../../src/combat/events";
import { emptyFrame, type InputFrame } from "../../src/input/actions";
import type { Ground, MutVec3 } from "../../src/sim/ground";
import { Player, type PlayerStepCtx } from "../../src/sim/player";
import { havok } from "./headlessWorld";

/**
 * A synthetic ramp for movement tests: flat floor at y = 0 for x < 0, a plane rising toward +x at `deg` for
 * `length` m, then a flat top. The hero's floor API and the Havok mesh are built from the same profile (as the
 * field's terrain and its collider are), so the slope rules see exactly what the character controller walks on.
 */
export class RampGround implements Ground {
  readonly impact = 0;
  readonly impactSeal = false;
  readonly tan: number;
  readonly top: number;

  constructor(readonly deg: number, readonly length: number) {
    this.tan = Math.tan((deg * Math.PI) / 180);
    this.top = this.tan * length;
  }

  terrainAt(x: number, _z = 0): number {
    return x <= 0 ? 0 : x >= this.length ? this.top : x * this.tan;
  }

  floorAt(x: number, z: number): number {
    return this.terrainAt(x, z);
  }

  supportAt(x: number, z: number): number {
    return this.terrainAt(x, z);
  }

  /** Same sampling as FieldGround.restLift (sim/ground.ts capsuleLift), kept here so the helper runs on any build. */
  restLift(x: number, z: number, radius: number): number {
    const h0 = this.terrainAt(x, z);
    let lift = 0;
    for (const f of [0.35, 0.6, 0.8]) {
      const d = radius * f;
      const drop = Math.sqrt(radius * radius - d * d) - radius;
      for (let k = 0; k < 12; k++) lift = Math.max(lift, this.terrainAt(x + Math.cos((k * Math.PI) / 6) * d, z) - h0 + drop);
    }
    return lift;
  }

  pushOut(): boolean {
    return false;
  }

  blocked(x: number, y: number, z: number): boolean {
    return y < this.terrainAt(x, z);
  }

  /** Central differences over +-0.5 m, like FieldGround.normalAt (the kinks blend over a metre). */
  normalAt(x: number, z: number, out: MutVec3): MutVec3 {
    const gx = (this.terrainAt(x + 0.5, z) - this.terrainAt(x - 0.5, z)) / 1;
    const l = Math.hypot(gx, 1);
    out.x = -gx / l;
    out.y = 1 / l;
    out.z = 0;
    return out;
  }

  clampIn(): boolean {
    return false;
  }

  capsuleClear(): boolean {
    return true;
  }

  noPerchAt(): boolean {
    return false;
  }
}

export interface RampSample {
  x: number;
  y: number;
  /** Horizontal speed (m/s). */
  speed: number;
  /** Velocity along +x (up the ramp). */
  vx: number;
  grounded: boolean;
  motion: string;
}

/** A headless scene with one hero (src/sim/player.ts) on a ramp; no World, no enemies. */
export async function rampWorld(deg: number, length = 25) {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  scene.enablePhysics(new Vector3(0, -30, 0), new HavokPlugin(false, await havok()));
  const ground = new RampGround(deg, length);
  // the collider: 3 quads across z -30..30 (flat, ramp, top), the same profile the floor API answers from
  const xs = [-80, 0, length, length + 80];
  const positions: number[] = [];
  for (const x of xs) for (const z of [-30, 30]) positions.push(x, ground.terrainAt(x), z);
  const indices: number[] = [];
  for (let i = 0; i < 3; i++) {
    const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
    indices.push(a, b, c, b, d, c);
  }
  const mesh = new Mesh("ramp", scene);
  const vd = new VertexData();
  vd.positions = positions;
  vd.indices = indices;
  vd.applyToMesh(mesh, false);
  mesh.isVisible = false;
  new PhysicsAggregate(mesh, PhysicsShapeType.MESH, { mass: 0, friction: 0.85 }, scene);
  const player = new Player(scene, new Vector3(-12, 0, 0), Math.PI / 2, ground);
  const events: (GameEvent & { at: number })[] = [];
  let frame = 0;
  const ctx: PlayerStepCtx = {
    lock: null,
    targets: [],
    auto: null,
    emit: (e) => events.push({ ...e, at: frame }),
    spawn() {},
    shoot() {},
    effect() {},
    release() {},
    frame: 0,
    burst: () => false,
  };
  const sample = (): RampSample => ({
    x: player.pos.x,
    y: player.pos.y,
    speed: Math.hypot(player.vel.x, player.vel.z),
    vx: player.vel.x,
    grounded: player.grounded,
    motion: player.motion,
  });
  return {
    ground,
    player,
    events,
    /** Puts the hero on the floor at x (z = 0), facing up the ramp, standing still. */
    place(x: number) {
      player.place(new Vector3(x, ground.terrainAt(x), 0), Math.PI / 2);
    },
    /**
     * Steps `frames` frames with the stick at `stick` (camera looking up the ramp: +1 = toward +x). `rush` holds
     * Rush from the first frame (a dodge roll that flows into Quick Run); `edit` may change each frame's input.
     */
    run(frames: number, stick: number, rush = false, edit?: (i: number, inp: InputFrame) => void): RampSample[] {
      const out: RampSample[] = [];
      for (let i = 0; i < frames; i++) {
        const inp = emptyFrame(Math.PI / 2);
        inp.moveY = stick;
        if (rush) {
          inp.held.rush = true;
          inp.pressed.rush = i === 0;
        }
        edit?.(i, inp);
        ctx.frame = frame;
        player.step(inp, 1 / 60, ctx);
        scene.getPhysicsEngine()?._step(1 / 60);
        frame++;
        out.push(sample());
      }
      return out;
    },
    dispose() {
      scene.dispose();
      engine.dispose();
    },
  };
}
