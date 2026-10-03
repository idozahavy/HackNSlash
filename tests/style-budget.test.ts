/**
 * Style budget (playtest 2 #2, decision option A "DMC drain"): scripted players in the real headless World.
 * Mashing (one button or random buttons across weapons) must not reach the top ranks; varied play across
 * weapons must; a hit at SSS costs two ranks; the HUD letter and gauge read cleanly under the constant drain.
 * `npm run style-table` runs every bot for 90 s and prints the full table (qa/style/table.txt).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { STYLE } from "../src/combat/style";
import type { Action } from "../src/input/actions";
import {
  ALL_GOOD, BLADE_GOOD, CASUAL, DUMMIES, idle, IMPS5, LETTERS, mash, mashSwap, randomLockMash, randomMash, runBot, seqBot, stats, TWO_GOOD,
  type BotStats, type Driver, type RunOptions, type Setup,
} from "./helpers/styleBots";

const S = 60;
const LONG = { timeout: 240_000 };
const L_H_Q: Action[] = ["attack", "heavy", "swapNext"];
const TO_WHIP: Action[] = ["swapNext", "swapNext"];

/** Random mashers (review of playtest 2 #2): several seeds, press rates and button sets. */
const RANDOM: [string, Driver][] = [
  ["rand LHQ /6 s1", randomMash(L_H_Q, 6, 1)],
  ["rand LHQ /6 s2", randomMash(L_H_Q, 6, 2)],
  ["rand LHQ /6 s3", randomMash(L_H_Q, 6, 3)],
  ["rand LHQ /10 s1", randomMash(L_H_Q, 10, 1)],
  ["rand LHQ+guns /6", randomMash([...L_H_Q, "gunNext", "shoot"], 6, 1)],
  ["rand LH whip /6", randomMash(["attack", "heavy"], 6, 1, TO_WHIP)],
  ["rand LH blade /6", randomMash(["attack", "heavy"], 6, 1)],
  // second review: locked on, random stick (the command moves), and random reaction commands (E)
  ["lock rand LHQ s1", randomLockMash(L_H_Q, 6, 1)],
  ["lock rand LHQ s2", randomLockMash(L_H_Q, 6, 2)],
  ["lock rand LHQ s3", randomLockMash(L_H_Q, 6, 3)],
  ["rand LHQE /6", randomMash([...L_H_Q, "reaction"], 6, 1)],
  ["lock rand LHQE", randomLockMash([...L_H_Q, "reaction"], 6, 1)],
];
/**
 * Light strings only, swapping weapons (Q) in between. User decision ("weapon switching counts but needs variety
 * too"): the string steps stay fresh per weapon, but the variety gates (one category) stop it at S.
 */
const CYCLING: [string, Driver][] = [
  ["rand LQ /6", randomMash(["attack", "swapNext"], 6, 1)],
  ["mash L, Q every 4th", mashSwap(6, 4)],
];

/** The rank index of a letter ("-" = 0). */
const rankOf = (letter: string) => LETTERS.indexOf(letter);

describe("style budget (bots in the headless World)", () => {
  it("mashing the blade light string on 5 imps stays below S for a minute", LONG, async () => {
    const r = await runBot("mash L imps5", IMPS5, mash("attack", 6), 60 * S);
    const st = stats(r);
    expect(r.hits.length).toBeGreaterThan(150); // it really fights
    expect(Math.max(...r.rank), `mash reached ${st.max}`).toBeLessThan(5);
  });

  for (const [name, driver] of RANDOM) {
    it(`random mashing tops out at S and sits at or below A: ${name}, 90 s on 5 imps`, LONG, async () => {
      const r = await runBot(name, IMPS5, driver, 90 * S);
      const st = stats(r);
      expect(r.hits.length).toBeGreaterThan(100); // it really fights
      expect(rankOf(st.max), `${name} reached ${st.max} (SS at ${st.first[5]} s)`).toBeLessThanOrEqual(rankOf("S"));
      expect(rankOf(st.median), `${name} sits at ${st.median}`).toBeLessThanOrEqual(rankOf("A"));
      expect(st.emptyGauge, "frames showing a rank with an empty gauge").toBe(0);
    });
  }

  for (const [name, driver] of CYCLING) {
    it(`weapon cycling with light strings only tops out at S (variety gates): ${name}, 90 s on 5 imps`, LONG, async () => {
      const st = stats(await runBot(name, IMPS5, driver, 90 * S));
      expect(rankOf(st.max), `${name} reached ${st.max}`).toBeLessThanOrEqual(rankOf("S"));
    });
  }

  it("one weapon used well reaches SS but never SSS (SSS needs two weapons)", LONG, async () => {
    const st = stats(await runBot("blade good imps5", IMPS5, seqBot(BLADE_GOOD), 90 * S));
    expect(st.max).toBe("SS");
  });

  it("two weapons used well reach SSS within 25 s on 5 imps", LONG, async () => {
    const st = stats(await runBot("2 weapons imps5", IMPS5, seqBot(TWO_GOOD), 40 * S));
    expect(st.first[6], "seconds to SSS").not.toBeNull();
    expect(st.first[6]!).toBeLessThanOrEqual(25);
  });

  it("all weapons used well on 5 imps reach SSS within 30 s; a hit at SSS lands at S", LONG, async () => {
    const r = await runBot("all good imps5", IMPS5, seqBot(ALL_GOOD), 45 * S, { hurtAtTop: { rank: 7, after: 3 } });
    const st = stats(r);
    expect(st.first[6], "seconds to SSS").not.toBeNull();
    expect(st.first[6]!).toBeLessThanOrEqual(30);
    expect(st.hurt).toMatchObject({ before: "SSS", after: "S" });
    expect(st.emptyGauge, "frames showing a rank with an empty gauge").toBe(0);
  });

  for (const [name, steps] of [["2 weapons imps5", TWO_GOOD], ["all good imps5", ALL_GOOD]] as const) {
    it(`${name}, 90 s: SSS held, no empty gauge, no replayed or cut slam, a calm letter`, LONG, async () => {
      const st = stats(await runBot(name, IMPS5, seqBot(steps), 90 * S));
      expect(st.max).toBe("SSS");
      expect(st.sssShare, "share of the time at SSS after reaching it").toBeGreaterThanOrEqual(40);
      expect(st.emptyGauge, "frames showing a rank with an empty gauge").toBe(0);
      expect(st.slams, "full rank-up slams replayed for a rank lost < 1 s ago").toBe(0);
      expect(st.cutSlams, "rank-up slams cut by a drop").toBe(0);
      expect(st.changesPerMin, "letter changes per minute (was 19-25)").toBeLessThanOrEqual(18);
      expect(st.blinksPerMin, "letters shown under 0.5 s, per minute").toBeLessThanOrEqual(3);
    });
  }

  it.skipIf(!process.env.STYLE_TABLE)("table: every bot for 90 s (npm run style-table)", { timeout: 1_800_000 }, async () => {
    // tuning: STYLE_RULES='{"killBonus":4}' overrides the shipped rules for this run only (known keys, same types)
    if (process.env.STYLE_RULES) {
      const o: unknown = JSON.parse(process.env.STYLE_RULES);
      if (!o || typeof o !== "object" || Array.isArray(o)) throw new Error("STYLE_RULES must be a JSON object");
      for (const [k, v] of Object.entries(o)) {
        const cur = (STYLE as unknown as Record<string, unknown>)[k];
        const names = Array.isArray(cur) && typeof cur[0] === "string"; // e.g. openers: short move-id suffixes
        const ok = names
          ? Array.isArray(v) && v.length <= 32 && v.every((x) => typeof x === "string" && /^[a-z0-9]{1,24}$/i.test(x))
          : Array.isArray(cur)
            ? Array.isArray(v) && v.length === cur.length && v.every((x) => typeof x === "number" && Number.isFinite(x))
            : typeof cur === "number" && typeof v === "number" && Number.isFinite(v);
        if (!ok) throw new Error(`STYLE_RULES: bad key or value for ${k}`);
      }
      Object.assign(STYLE, o);
    }
    const T = 90 * S;
    const top = { rank: 7, after: 5 };
    const rows: BotStats[] = [];
    const bots: [string, Setup, Driver, RunOptions?][] = [
      ["mash L dummy", DUMMIES, mash("attack", 6)],
      ["mash L imps5", IMPS5, mash("attack", 6)],
      ["mash jabs imps5", IMPS5, mash("attack", 6, 2, (f) => (f === 0 ? { tap: ["swapNext"] } : {}))],
      ["mash H imps5", IMPS5, mash("heavy", 6)],
      ...[...RANDOM, ...CYCLING].map(([n, d]): [string, Setup, Driver] => [n, IMPS5, d]),
      ["casual imps5", IMPS5, seqBot(CASUAL)],
      ["casual dummy", DUMMIES, seqBot(CASUAL)],
      ["blade good imps5", IMPS5, seqBot(BLADE_GOOD), { hurtAtTop: { rank: 6, after: 5 } }],
      ["blade good dummy", DUMMIES, seqBot(BLADE_GOOD)],
      ["2 weapons imps5", IMPS5, seqBot(TWO_GOOD), { hurtAtTop: top }],
      ["2 weapons dummy", DUMMIES, seqBot(TWO_GOOD)],
      ["all good imps5", IMPS5, seqBot(ALL_GOOD), { hurtAtTop: top }],
      ["all good dummy", DUMMIES, seqBot(ALL_GOOD)],
      ["all good mixed", { ...IMPS5, kind: "mixed" }, seqBot(ALL_GOOD)],
      ["mash L imps5 AI", { ...IMPS5, ai: true }, mash("attack", 6)],
      ["all good imps5 AI", { ...IMPS5, ai: true }, seqBot(ALL_GOOD)],
    ];
    const only = process.env.STYLE_ONLY?.split(",");
    for (const [name, setup, driver, opt] of bots) {
      if (only && !only.some((o) => name.includes(o))) continue;
      rows.push(stats(await runBot(name, setup, driver, T, opt)));
    }
    // idle: the all-weapons bot reaches SSS, then lets go of everything
    const all = seqBot(ALL_GOOD);
    let stop = -1;
    const r = await runBot("idle at SSS", IMPS5, (f, w) => {
      if (stop < 0 && w.style.rank === 7 && w.style.progress > 0.9) stop = f;
      return stop < 0 ? all(f, w) : idle(f, w);
    }, 60 * S);
    const left = stop < 0 ? -1 : r.rank.slice(stop).findIndex((v) => v < 7);
    const idleRow = `idle at SSS: lost SSS after ${left < 0 ? "-" : (left / 60).toFixed(2)} s, no rank after ${stop < 0 ? "-" : ((r.rank.slice(stop).findIndex((v) => v === 0)) / 60).toFixed(1)} s`;
    const pad = (s: unknown, n: number) => String(s ?? "-").padEnd(n);
    const lines = [
      `${pad("bot", 20)}${LETTERS.slice(1).map((l) => pad(l, 6)).join("")}${pad("SSS%", 6)}${pad("sits", 5)}${pad("max", 5)}${pad("pts/s", 7)}${pad("surge/min", 10)}${pad("chg/min", 8)}${pad("blink/min", 10)}${pad("regain/slam/cut", 16)}${pad("empty", 6)}hit -> rank, s back`,
      ...rows.map((r) => `${pad(r.name, 20)}${r.first.map((v) => pad(v, 6)).join("")}${pad(r.sssShare, 6)}${pad(r.median, 5)}${pad(r.max, 5)}${pad(r.ptsPerS, 7)}${pad(r.surgePerMin, 10)}${pad(r.changesPerMin, 8)}${pad(r.blinksPerMin, 10)}${pad(`${r.regains}/${r.slams}/${r.cutSlams}`, 16)}${pad(r.emptyGauge, 6)}${r.hurt ? `${r.hurt.before} -> ${r.hurt.after}, ${r.hurt.back ?? "-"}` : ""}`),
      idleRow,
    ];
    console.log(lines.join("\n"));
    const tag = process.env.STYLE_TAG ?? "";
    if (!/^[a-z0-9-]{0,32}$/i.test(tag)) throw new Error("STYLE_TAG: up to 32 letters, digits or dashes");
    mkdirSync("qa/style", { recursive: true });
    writeFileSync(`qa/style/table${tag ? `-${tag}` : ""}.json`, JSON.stringify(rows, null, 1));
    writeFileSync(`qa/style/table${tag ? `-${tag}` : ""}.txt`, lines.join("\n") + "\n");
  });
});
