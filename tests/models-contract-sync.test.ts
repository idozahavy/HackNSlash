import "./helpers/viewShims";
import { NullEngine, TransformNode } from "@babylonjs/core";
import { afterAll, describe, expect, test } from "vitest";
import { CONTRACT } from "../src/view/models/modelSet";
import { DummyRig } from "../src/view/rig/dummyRig";
import { BRUTE_SHIELD_REST, BruteRig } from "../src/view/rig/enemy/brute";
import { GUNNER_MUZZLE, GunnerRig } from "../src/view/rig/enemy/gunner";
import { ImpRig } from "../src/view/rig/enemy/imp";
import { WispRig } from "../src/view/rig/enemy/wisp";
import { HeroRig, SWORD_ANCHORS } from "../src/view/rig/heroRig";
import { SCYTHE, SCYTHE_ANCHORS } from "../src/view/rig/scytheMesh";
import { Stage } from "../src/view/stage";

/**
 * The drop-in model contract (design/models/contract.json) must describe the rigs the game really builds: a
 * delivered file is placed by its joint nodes, so a contract translation that drifts from the code puts a limb
 * in the wrong place. Builds the real primitive rigs headless (no model files) and checks every contract node
 * against the rig node's rest position, with x mirrored (the file is right-handed, the character's right at -X;
 * the game's right is +X). Construction is the rest pose: nothing has been posed yet.
 */

type P3 = readonly [number, number, number];

const stage = new Stage(new NullEngine() as never);
stage.applyLook("plaza");
const env = { vfx: null as never, shake: () => undefined };
const hero = new HeroRig(stage);
const enemies = { imp: new ImpRig(stage, env), wisp: new WispRig(stage, env), brute: new BruteRig(stage, env), gunner: new GunnerRig(stage, env) };
const dummy = new DummyRig(stage);

afterAll(() => {
  stage.scene.dispose();
  stage.engine.dispose();
});

/** A node under `root` by name (the rigs name their nodes after the contract; the hero's wrists are "hand"). */
function nodeIn(root: TransformNode, name: string): TransformNode {
  if (root.name === name) return root;
  const n = root.getDescendants(false).find((d) => d instanceof TransformNode && d.name === name);
  if (!n) throw new Error(`no node "${name}" under ${root.name}`);
  return n as TransformNode;
}
const pos = (n: TransformNode): P3 => [n.position.x, n.position.y, n.position.z];
/**
 * The body frame (the rig's `facing` node, where the contract's root sits) relative to the rig root at rest.
 * HitReact's pivot pair cancels at rest (tilt lifts by the pivot height in update(), squash drops by it at
 * construction; the dummy's facing is its squash node), so those two nodes are left out.
 */
function bodyFrame(root: TransformNode, facing: TransformNode, pivot: readonly string[]): P3 {
  const s: [number, number, number] = [0, 0, 0];
  for (let n: TransformNode | null = facing; n && n !== root; n = n.parent as TransformNode | null) {
    if (pivot.includes(n.name)) continue;
    s[0] += n.position.x; s[1] += n.position.y; s[2] += n.position.z;
  }
  return s;
}

/** Where the game has each contract node at rest (local to its parent, game space). */
function gameRest(model: string, node: string): P3 {
  const H = hero.root;
  switch (model) {
    case "hero":
      return pos(nodeIn(H, node === "wrR" ? "handR" : node === "wrL" ? "handL" : node));
    case "imp": case "wisp": case "brute": case "gunner": {
      const rig = enemies[model];
      if (node === model) return bodyFrame(rig.root, nodeIn(rig.root, model + "Facing"), [model + "Tilt", model + "Squash"]); // the contract root = the body frame
      if (node === "bruteShield") return BRUTE_SHIELD_REST; // posed every frame: its rest is the OPEN pose
      if (node === "gunMuzzle") expect(pos(nodeIn(rig.root, node))).toEqual([...GUNNER_MUZZLE]);
      return pos(nodeIn(rig.root, node));
    }
    case "dummy":
      return bodyFrame(dummy.root, nodeIn(dummy.root, "dummyFacing"), ["dummyTilt", "dummyFacing"]);
    case "blade":
      if (node === "gripL") return SWORD_ANCHORS.gripL; // the left hand's reach up the grip (HeroRig.gripLayer)
      return pos(nodeIn(H, node));
    case "gauntlets":
      return pos(nodeIn(H, node === "gauntletR" ? "gauntR" : "gauntL"));
    case "whip":
      return pos(nodeIn(H, node === "lashStart" ? "whipLashStart" : node));
    case "scythe":
      if (node === "gripL") return [0, SCYTHE.gripL, 0];
      return pos(nodeIn(H, node === "scythe" ? "heroScythe" : node === "trailBase" ? "heroScytheTrailBase" : "heroScytheTrailTip"));
    case "pistol":
      return pos(nodeIn(H, node === "pistol" ? "pistolR" : "muzzleR"));
    case "shotgun":
      return pos(nodeIn(H, { shotgun: "shotgun", muzzle: "muzzleShotgun", support: "sgSupport" }[node]!));
    case "rocket":
      return pos(nodeIn(H, { rocket: "rocket", muzzle: "muzzleRocket", breech: "rocketBreech", support: "rkSupport" }[node]!));
    case "spread":
      return pos(nodeIn(H, { spread: "spread", muzzle: "muzzleSpread", support: "spSupport" }[node]!));
  }
  throw new Error(`no rig for model ${model}`);
}

describe("contract.json matches the primitive rigs", () => {
  for (const model of CONTRACT.models) {
    test(`${model.id}: every node's translation equals the rig's rest position (x mirrored)`, () => {
      const off: string[] = [];
      for (const n of model.nodes) {
        const g = gameRest(model.id, n.name);
        const want = [-n.t[0], n.t[1], n.t[2]];
        if (want.some((v, k) => Math.abs(v - g[k]!) > 1e-3)) off.push(`${n.name}: contract ${JSON.stringify(n.t)} -> game ${JSON.stringify(want)}, rig has ${JSON.stringify(g.map((v) => +v.toFixed(4)))}`);
      }
      expect(off).toEqual([]);
    });
  }

  test("the scythe's anchors in the rig are SCYTHE_ANCHORS (what the contract is checked against)", () => {
    expect(pos(nodeIn(hero.root, "heroScytheTrailBase"))).toEqual([...SCYTHE_ANCHORS.trailBase]);
    expect(pos(nodeIn(hero.root, "heroScytheTrailTip"))).toEqual([...SCYTHE_ANCHORS.trailTip]);
  });
});
