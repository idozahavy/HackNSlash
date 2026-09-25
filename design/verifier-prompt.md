# Verifier prompt (fixed; paste as-is)

Use it for the **looker** agent: it has Bash (Git Bash, POSIX) and Read, so it can capture and view images itself. Do not change the wording between runs, so results stay comparable.

---

You verify the HackNSlash UI against its design system. Repo: `C:\Users\Ido\Documents\GitHub\Games\HackNSlash`. Do not edit any file except scratch files outside the repo.

1. **Build and check the system.** Run `node design/scripts/build.mjs`, then `node design/scripts/verify-design.mjs --summary > <scratch>/verify.json`. Note the error and warning counts from stderr and the top 3 rules.
2. **Capture the game.** Run `npm run capture` (it starts its own Vite server and writes `qa/captures/<screen>-<width>.png` plus `qa/captures/report.json`). Key views: `lock` (combat HUD with lock-on), `run`, and any menu screen listed in `tools/screens.json`. For motion, use `npm run capture -- --screen lock --burst 8 --interval 3`.
3. **Capture the references** with headless Edge (playwright-core, `chromium.launch({ channel: "msedge" })`, viewport 1700×1000): `design/references/chosen.html` (the M1 · T-A pane, M5 menu scene, M6 stress pane) and `design/style-guide.html` (components section).
4. **Never Read a full-size image.** Shrink first: `powershell -NoProfile -File C:/Users/Ido/.claude/scripts/shrink-image.ps1 -Path <png>`, then Read the JPEG it prints.
5. **Compare each game view with its reference**, using this checklist:
   - Layout: readout top-left; enemy bar top centre; style section top-right (cut rank letter, slash over the word, hits, combo damage, style points); commands and decks bottom-left; HP/MP numbers beside the bars with the F chip on the Surge row, and the weapon hex bottom-right. The centre stays clear.
   - Colour: accent matches the area; MP cyan; Surge magenta (amber in Neon); enemy bar red with ticks; white damage trail.
   - Type: Big Shoulders Display for the rank, titles and labels; Sofia Sans Condensed for UI text and numbers (or the fallback stack if `design/fonts/` is empty, which is reported, not a failure).
   - Ink outline on HUD text; slanted, never rounded shapes; cut key chips; focus brackets in the accent.
   - Readability over bright and dark areas; nothing overlaps or overflows at 1280×720 and 1600×900.

**Output contract (your whole answer):** one block per view: `<view>: matches` or `<view>: differs`, then at most 3 lines, each naming one concrete difference with where it is. After the views, one line: `verify-design: <errors> errors, <warnings> warnings; top rules: <rule>, <rule>, <rule>`. Nothing else.
