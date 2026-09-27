import { describe, expect, it } from "vitest";
import { BLADE, GAUNTLETS, SCYTHE, WHIP } from "../src/combat/movesets";
import type { HitDef, MoveDef } from "../src/combat/types";
import { ARSENAL_TRACKS } from "../src/view/rig/arsenalAnims";
import { HEAVY_TRACKS } from "../src/view/rig/heavyAnims";
import { TRACK_DEFS } from "../src/view/rig/moveAnims";
import { SCYTHE_TRACKS } from "../src/view/rig/scytheAnims";
import type { Aim } from "../src/view/rig/poses";
import type { KeyDef, TrackDef } from "../src/view/rig/trackKit";
import { WHIP_LASH } from "../src/view/rig/whipAnims";

/**
 * Round 11 (decision "Sweeping arcs": every melee weapon): a wide arc's live band travels across it in the
 * direction the weapon actually swings in the pose, so the far side is hit when the weapon gets there. The
 * swing direction comes from the view data: the striking arm's yaw across the active window (blade, gauntlets,
 * scythe) or the lash tip's angle (whip).
 */

const DEG = 180 / Math.PI;
const TRACKS: Record<string, TrackDef> = { ...TRACK_DEFS, ...ARSENAL_TRACKS, ...HEAVY_TRACKS, ...SCYTHE_TRACKS };

type Arm = "shR" | "shL";
function armOf(t: TrackDef): Arm {
  return t.trailFrom === "fistL" || t.trailFrom === "armL" ? "shL" : "shR";
}

/** Yaw (deg, + = right) of the striking arm at anchor position `p`, interpolated between the keys that set it (body spin added). */
function armYaw(t: TrackDef, p: number): number | null {
  const arm = armOf(t);
  const keys = t.keys.filter((k): k is KeyDef & Required<Pick<KeyDef, Arm>> => k[arm] !== undefined);
  const yaw = (k: KeyDef): number => {
    const d = (k[arm] as Aim).d;
    return Math.atan2(d[0], d[2]) * DEG + (k.spin ?? 0);
  };
  if (keys.length === 0 || !("d" in keys[0]![arm])) return null;
  if (p <= keys[0]!.p) return yaw(keys[0]!);
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i]!, b = keys[i + 1]!;
    if (p <= b.p) {
      const ya = yaw(a);
      let yb = yaw(b);
      while (yb - ya > 180) yb -= 360;
      while (yb - ya < -180) yb += 360;
      return ya + ((yb - ya) * (p - a.p)) / (b.p - a.p);
    }
  }
  return yaw(keys[keys.length - 1]!);
}

/** Lash tip angle (deg) at `p` from the whip's lash curve (keys [p, angle, height, reach]). */
function lashAng(id: string, p: number): number | null {
  const keys = WHIP_LASH[id];
  if (!keys) return null;
  if (p <= keys[0]![0]) return keys[0]![1];
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i]!, b = keys[i + 1]!;
    if (p <= b[0]) return a[1] + ((b[1] - a[1]) * (p - a[0])) / (b[0] - a[0]);
  }
  return keys[keys.length - 1]![1];
}

/** Swing direction of hit window `i` (0-based: anchor span 2i+1 .. 2i+2): "rl", "lr", or null for no clear sideways swing. */
function swingOf(m: MoveDef, i: number): "rl" | "lr" | null {
  const p0 = 2 * i + 1, p1 = 2 * i + 2;
  let a: number | null, b: number | null;
  if (m.weapon === "whip") {
    a = lashAng(m.anim, p0);
    b = lashAng(m.anim, p1);
  } else {
    const t = TRACKS[m.anim];
    if (!t) return null;
    a = armYaw(t, p0);
    b = armYaw(t, p1);
  }
  if (a === null || b === null) return null;
  const d = b - a;
  return Math.abs(d) < 30 ? null : d < 0 ? "rl" : "lr";
}

/**
 * Straight punches and hammer blows whose arm happens to travel sideways from its chamber to the target: no
 * progressive sweep (a thrust hits along its line, decision "Sweeping arcs").
 */
const STRAIGHT = new Set(["gauntlets.j3", "gauntlets.j5", "gauntlets.j6", "gauntlets.uppercut", "gauntlets.a1", "gauntlets.a2", "gauntlets.a4", "gauntlets.hl"]);

/** Wide, partial arcs (a full 360 has no far side; a narrow one is a thrust / crack) with a window long enough to sweep. */
const wide = (h: HitDef): boolean => h.shape.kind === "arc" && h.shape.a1 - h.shape.a0 >= 90 && h.shape.a1 - h.shape.a0 < 360 && h.to - h.from >= 2;

describe("round 11: progressive sweeping arcs on every melee weapon", () => {
  for (const set of [BLADE, GAUNTLETS, WHIP, SCYTHE]) {
    it(`${set.weapon}: every wide arc sweeps in the direction its pose swings (straight blows and launchers do not)`, () => {
      let swept = 0;
      for (const m of set.moves.values()) {
        m.hits.forEach((h, i) => {
          if (!wide(h)) return;
          const want = STRAIGHT.has(m.id) ? null : swingOf(m, i);
          expect(h.sweep ?? null, `${m.id} hit ${i}`).toBe(want);
          if (want) swept++;
        });
      }
      expect(swept).toBeGreaterThan(1);
    });
  }

  it("the sweep follows the pose's hand: blade s1 cuts right to left, s2 back left to right, the whip's figure eight both ways", () => {
    expect(BLADE.move("blade.s1").hits[0]!.sweep).toBe("rl");
    expect(BLADE.move("blade.s2").hits[0]!.sweep).toBe("lr");
    expect(WHIP.move("whip.l4").hits.map((h) => h.sweep)).toEqual(["rl", "lr"]);
    expect(GAUNTLETS.move("gauntlets.j4").hits[0]!.sweep).toBe("lr"); // the left hook
    expect(GAUNTLETS.move("gauntlets.j3").hits[0]!.sweep).toBeUndefined(); // the cross is a straight punch
  });
});
