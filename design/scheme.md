# Design scheme: Twilight Stack

**Version 1.1.0** (semver: major = a token or component is removed or renamed, minor = something is added, patch = a value is tuned). Approved 2026-09-25 (`design/.state/state.json`); 1.1.0 from decisions round 7 (2026-09-26).

The HUD and menus of HackNSlash: **direction A (Twilight Stack)** as the base, three parts adopted from **direction B (Razor Dusk)**, one new key helper, and the approved refinements C-alt1, T-alt1 and M-alt1. The visual references are `design/references/chosen.html` (merged HUD) and `design/references/refine.html` (every decision with an ID).

## Files

| File | Role |
|------|------|
| `design/tokens.json` | Single source of truth (W3C design-tokens format). Primitives hold raw values; semantic tokens reference them. |
| `design/tokens.schema.json` | JSON Schema for tokens.json (checked by verify). |
| `design/components.json` | Every component with variants, states and token bindings (text/background and UI pairs for contrast). |
| `design/style-guide.html` | Generated. Reference implementation of every component, all values through `var(--token)`, with right/wrong examples. |
| `src/ui/tokens.css` | Generated export for the game: CSS custom properties, area accent via `data-area` on `<html>`. |
| `design/scripts/build.mjs` | `node design/scripts/build.mjs` builds tokens.css, the style guide and `design/.lock`. |
| `design/scripts/verify-design.mjs` | `node design/scripts/verify-design.mjs` checks tokens, contrast and product code; JSON out, exit 1 on errors. |
| `design/open-questions.md` | Fonts to provide, and every decision improvised while building the system. |
| `design/verifier-prompt.md` | Fixed prompt for a visual verification agent. |
| `.claude/skills/design-system/SKILL.md` | The three working rules for agents. |

## Decisions

### Colour (C)
- **Twilight trio on deep violet.** Accent (orange in Plaza), magenta, cyan on `#1c0d30`, page ink `#0d0b11`, one text white `#f4eef8`. Why: approved in the Feel Lab (rounds 3/3b) and it matches the dusk art direction.
- **The accent follows the area** (Plaza orange, Neon magenta, Golden amber, Eclipse red). It paints the rank slash, primary buttons, selected tabs, panel bars, focus, the weapon hex and the held chip. **MP is always cyan, Surge always magenta, except in Neon, where Surge turns amber.** Why: players learn resource colours once.
- **The hero's HP is a fixed sunfire gradient in every area** (`color.hp-lo` #ff8a3d -> `color.hp` #ffc454 -> `color.hp-hi` #fff0b8, 1.1.0, round 7). Why: in Eclipse the red accent made HP read as danger; **red is reserved for enemies, danger and low HP**.
- **Danger `#ff4d5e`** for enemy HP, errors and destructive actions; destructive buttons also carry hazard stripes, so colour is never the only signal.
- **New: success mint `#4dffb8`, warning yellow `#ffe066`** for toasts (from the refine sheet).
- **Focus brackets use the area accent (C-alt1, approved).** On accent-filled elements a 2 px on-accent inner rim keeps focus visible.
- **Every HUD glyph has a 2 px deep-violet ink outline; text blocks sit on 90% plates; menus dim the scene with an 80% ink scrim.** No blur anywhere. Why: white text alone on the Golden Hour sky is 1.8:1; against its ink it is 16:1. Blur also costs frames.

### Typography (T)
- **T-alt1 (approved):** Big Shoulders Display (800/900) for the rank letter, titles, labels, headings, buttons and tabs; **Sofia Sans Condensed** (500–800, italic 700/800) for UI text, help, captions, key chips and **every number, with tabular figures**. Why: A's display face stays; Sofia gives real tabular figures, so numbers never jitter.
- HUD sizes are in **cqw** of the 16:9 game view (1 cqw = 16 px at 1600 wide), so the HUD keeps its proportions from 1280 to 1920; no HUD text goes below 11 px. Menu sizes are px at 1x.
- Scale: T1 rank 13 cqw (SS 10.6, SSS 8.8) · T3 hit count 4.2 cqw · T4 HP 2.9 cqw · T5 style word 3 cqw · T6 title 52 px · T7 enemy name 1.45 cqw · T8 label 1.15 cqw · T9 heading 23 px · T10 row 19 px · T11 body 16/1.45 · T12 number 1.2 cqw · T13 caption 0.85 cqw · T14 key 15 px.

### Shape and rhythm (S)
- **Nothing is rounded.** Slants do that job: −14° for things you read (panels, slots, tabs, buttons), −24° for things that fill (bars, gauges, cells), 10° for the rank cut, −20° for the hilt. Corner cuts: chips 6 px, toasts 14 px, panels 28 px.
- Spacing: menus 4 / 8 / 12 / 16 / 24 / 32 / 48 px; HUD 0.3 / 0.6 / 1.2 cqw, with a 2.8 cqw edge margin. The centre (30–70% wide, 16–81% high) stays clear for the hero and the lock target.
- Borders: 1 px hairline, 2 px control and menu ink, 3 px focus, 6 px panel accent bar; 0.3 cqw HUD edges, 0.11 cqw HUD ink.
- Shadows are hard offsets (magenta on the hit count, deep on the rank letter, 2 px under key chips); glows only on things that hold energy (HP fill, lit Surge cells, the ready F chip).
- Layers: scene 0 < world markers 10 < HUD 100 < menus 200 < modal 300 < toast 400.

### Motion (MO)
- **Rank-up (approved proposal):** the old letter splits along its cut (380 ms), the new one slams in from 170% with a −6° twist and a flash (260 ms, overshoot), the slash strikes, the word wipes in while its chromatic split closes, and the decay bar refills and drains over 6 s.
- **Damage trail:** HP drops at once, the white trail holds 700 ms and drains at 40% of the bar per second; the stack shakes 300 ms.
- Only transform, opacity and clip-path animate in the HUD (plus one short text-shadow on the word).
- **Low-HP warning (1.1.0):** under 25% HP a danger tint pulses on the HP bar and a thin red edge vignette (`space.hud.vignette`, far from the centre) breathes over `duration.breathe`, opacity only; the game adds a heartbeat sound. Reduced motion: static red edges and a steady tint.
- **Reduced motion** (OS setting or in-game toggle): crossfades only; no scale, rotation, split, shake, slide or loop. Information stays: the decay bar still drains, and the trail fades in place.

### Components (M)
Buttons (primary / secondary / danger), tabs, slider, toggle, segmented choice, list row + stepper, key chips (keyboard + gamepad), deck slot, bars (HP, MP, Surge + F chip, enemy), style section, reaction prompt, panel, toast, focus ring. Class names and anatomy live in `components.json`; the style guide is their reference implementation.
- **Key chips use B's slanted cut shape (M-alt1, approved):** white fill, deep italic label, cut ends, hard shadow; gamepad face buttons are octagons with a position map (no Xbox colours); a held modifier turns the chip accent.

### States and accessibility (A)
- **Disabled = hatching + dimmed text (approved)**, never opacity alone.
- Every component lists hover, focus, pressed, disabled, loading, error and empty, or says why a state does not exist.
- WCAG 2.x AA on every bound pair in every area (4.5:1 text, 3:1 large text and UI parts), checked by verify; APCA Lc is reported as advisory warnings.
- Focus is always visible and never trapped; it works with keyboard and gamepad (D-pad/stick move, A select, B back, LB/RB tabs). No Ctrl or Alt holds.

## What came from B, and why
- **Style section (top-right):** a huge rank letter cut by an accent slash that runs over the word, the word beside it, then hits, combo damage and style points. Why: it groups everything about "how well am I playing" where the eye already goes after a combo, and the cut gives rank-ups their DMC slam. Rebuilt in A's finish (gradient, ink outline, chromatic word).
- **HP number beside the health bar** ("620 HP /1,000" behind a white hilt; MP likewise, in cyan) instead of A's VITALITY label. Why: the exact value is readable at a glance; the label said nothing the bar did not.
- **Enemy health bar at the top centre** (name, percent, A's skewed red bar with ticks and the white trail). Why: it frees the right side for the style section, and the target's health reads as the shared status of the fight.
- Also approved from B during refinement: **cut key chips (M-alt1)** and **focus in the accent (C-alt1)**.
- **New, from neither:** an **F chip on the Surge row** (grey while charging, white with a glow when ready, magenta while surging), which teaches the Surge key right where the meter is.

## Keep list (must survive every future change)
- The Twilight trio (accent / magenta / cyan) on deep violet, with the accent following the area.
- Skewed Stack bars with the white damage trail; the Cells option (12 cells of 100 HP, top-left).
- The chromatic (cyan/magenta) split on the style word; the cut rank letter with its accent slash.
- The 2 px ink outline on every HUD glyph; panels that lead with a solid accent bar.
- Condensed uppercase display type with wide tracking for labels and titles; tabular numbers.
- Dual shortcut decks (magic on 1-4 and shown by default, Tab items; decision 2a moved Shift to Quick Run), the E reaction prompt, the weapon hex.
- White key chips with deep text (now in B's cut shape).

## Quarantine list
Components or tokens that exist but must not be used in new work, pending removal.

_(empty)_

## Rules for product code
1. Import `src/ui/tokens.css` once and use only its custom properties (`var(--color-*)`, `var(--space-*)`, `var(--type-*)` …). No colour literals, off-scale spacing or other fonts.
2. Use the class names from `components.json`; start new views from `design/references/chosen.html` or the most similar component in the style guide.
3. Run `node design/scripts/verify-design.mjs` after UI changes. A justified exception is marked in place with `/* design-ignore: reason */` and shows up as debt.
4. Change tokens or components only in the JSON files, then run `node design/scripts/build.mjs` (it refreshes `design/.lock`).

## Changelog
- **1.1.0** (2026-09-26, decisions round 7): fixed sunfire HP (`color.sun.400`, `color.hp`, `hp-hi`, `hp-lo`, `shadow.glow-hp`); low-HP warning state (`duration.breathe`, `space.hud.vignette`, bar component `error` state); menus and sandbox tools as components: status screen (M16), controls hint (M17), HUD frame (M18), readout (M19), weapon hex (M20), pause menu (M21), frame-data panel (M22). The improvised choices in `design/open-questions.md` sections 2, 4 and 5 are approved as built.
- **1.0.0** (2026-09-25): first release. A base; B's style section, HP number and top-centre enemy bar; new F chip; C-alt1 focus in the accent; T-alt1 type (Big Shoulders Display + Sofia Sans Condensed); M-alt1 cut key chips; disabled = hatching + dimmed text. Adds success and warning colours, toast, loading/empty states, and z-index layers.
