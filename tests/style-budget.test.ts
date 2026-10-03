/**
 * Style budget (playtest 2 #2, decision option A "DMC drain"): scripted players in the real headless World.
 * Mashing must not reach the top ranks; varied play across weapons must; a hit at SSS costs two ranks.
 * `npm run style-table` runs every bot for 90 s and prints the full table (qa/style/table.json).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { STYLE } from "../src/combat/style";
import { ALL_GOOD, BLADE_GOOD, CASUAL, DUMMIES, idle, IMPS5, LETTERS, mash, runBot, seqBot, stats, TWO_GOOD, type BotStats } from "./helpers/styleBots";

const S = 60;
const LONG = { timeout: 240_000 };

describe("style budget (bots in the headless World)", () => {
  it("mashing the blade light string on 5 imps stays below S for a minute", LONG, async () => {
    const r = await runBot("mash L imps5", IMPS5, mash("attack", 6), 60 * S);
    const st = stats(r);
    expect(r.hits.length).toBeGreaterThan(150); // it really fights
    expect(Math.max(...r.rank), `mash reached ${st.max}`).toBeLessThan(5);
  });

  it("all weapons used well on 5 imps reach SSS within 40 s; a hit at SSS lands at S", LONG, async () => {
    const r = await runBot("all good imps5", IMPS5, seqBot(ALL_GOOD), 55 * S, { hurtAtTop: { rank: 7, after: 3 } });
    const st = stats(r);
    expect(st.first[6], "seconds to SSS").not.toBeNull();
    expect(st.first[6]!).toBeLessThanOrEqual(40);
    expect(st.hurt).toMatchObject({ before: "SSS", after: "S" });
  });

  it.skipIf(!process.env.STYLE_TABLE)("table: every bot for 90 s (npm run style-table)", { timeout: 1_800_000 }, async () => {
    // tuning: STYLE_RULES='{"holdFrames":20}' overrides the shipped rules for this run only (known keys, same types)
    if (process.env.STYLE_RULES) {
      const o: unknown = JSON.parse(process.env.STYLE_RULES);
      if (!o || typeof o !== "object" || Array.isArray(o)) throw new Error("STYLE_RULES must be a JSON object");
      for (const [k, v] of Object.entries(o)) {
        const cur = (STYLE as unknown as Record<string, unknown>)[k];
        const ok = Array.isArray(cur) ? Array.isArray(v) && v.length === cur.length && v.every((x) => typeof x === "number" && Number.isFinite(x)) : typeof cur === "number" && typeof v === "number" && Number.isFinite(v);
        if (!ok) throw new Error(`STYLE_RULES: bad key or value for ${k}`);
      }
      Object.assign(STYLE, o);
    }
    const T = 90 * S;
    const top = { rank: 7, after: 5 };
    const rows: BotStats[] = [];
    const bots: [string, Parameters<typeof runBot>[1], Parameters<typeof runBot>[2], Parameters<typeof runBot>[4]?][] = [
      ["mash L dummy", DUMMIES, mash("attack", 6)],
      ["mash L imps5", IMPS5, mash("attack", 6)],
      ["mash jabs imps5", IMPS5, mash("attack", 6, 2, (f) => (f === 0 ? { tap: ["swapNext"] } : {}))],
      ["mash H imps5", IMPS5, mash("heavy", 6)],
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
      `${pad("bot", 20)}${LETTERS.slice(1).map((l) => pad(l, 6)).join("")}${pad("SSS%", 6)}${pad("sits", 5)}${pad("max", 5)}${pad("pts/s", 7)}${pad("surge/min", 10)}${pad("flicker", 8)}hit -> rank, s back`,
      ...rows.map((r) => `${pad(r.name, 20)}${r.first.map((v) => pad(v, 6)).join("")}${pad(r.sssShare, 6)}${pad(r.median, 5)}${pad(r.max, 5)}${pad(r.ptsPerS, 7)}${pad(r.surgePerMin, 10)}${pad(r.flicker, 8)}${r.hurt ? `${r.hurt.before} -> ${r.hurt.after}, ${r.hurt.back ?? "-"}` : ""}`),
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
