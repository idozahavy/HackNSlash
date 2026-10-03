# Open questions (design system 1.1.0)

Log every undefined decision here when UI work meets one, then ask the user. Newest last.

## 1. Fonts: resolved (self-hosted)

**Resolved in the migration (slice 1).** The game bundles both families from the pinned npm packages `@fontsource/big-shoulders-display` 5.3.0 and `@fontsource/sofia-sans-condensed` 5.3.0 (SIL Open Font License 1.1; the licence ships in each package). `src/ui/fonts.ts` imports only the Latin subset of the weights below; Vite bundles the WOFF2 files, so nothing loads from the network, and the Google Fonts links are gone from `index.html`.

| Family | Weight | Style | Used for |
|--------|--------|-------|----------|
| Big Shoulders Display | 800 | normal | labels, headings, buttons, tabs, slot and enemy names |
| Big Shoulders Display | 900 | normal (the italic is synthesized) | rank letter, menu titles, reaction verb |
| Sofia Sans Condensed | 500 | normal | body and help text |
| Sofia Sans Condensed | 600 | normal | row labels |
| Sofia Sans Condensed | 700 | normal | captions, kicker, UI numbers |
| Sofia Sans Condensed | 800 | normal | toast and readout emphasis |
| Sofia Sans Condensed | 700 | italic | style word, key chips |
| Sofia Sans Condensed | 800 | italic | hit count, HP and MP numbers |

Still open: `design/style-guide.html` declares `@font-face` rules for `design/fonts/<file>.woff2` (`local()` first), which do not exist; it renders with installed fonts or the fallback stack. Pointing the generator at the package files is a follow-up for the style guide, not the game.

## 2. Decisions improvised while building 1.0.0: approved as built

**Approved** (decisions round 7, 2026-09-26): all items below stand as built; raise any that cause problems in playtests.

1. **Big numbers use the UI face.** T-alt1 says "Sofia Sans Condensed for UI text and numbers", so the hit count, HP, MP and readout numbers are Sofia Sans Condensed 800 italic with tabular figures. In the refine sheet's T-alt1 column they were still Big Shoulders with digit cells.
2. **Focus on accent-filled elements.** Because focus brackets now use the accent (C-alt1), a focused primary button or selected tab also gets a 2 px on-accent inner rim; otherwise the brackets merge with the fill.
3. **Pressed primary button** shows an accent-lo inset instead of an accent-lo fill: deep text on the Neon and Eclipse accent-lo fails 4.5:1.
4. **Key chip label** is Sofia Sans Condensed 700 italic (B used Archivo 800 italic). Gamepad face chips combine B's octagon with A's position dots.
5. **Button side padding is 24 px** (`space.5`) instead of the mockups' 28 px, which is off the scale.
6. **The Surge "ready" state appears at 3 of 10 cells.** This is a placeholder; the real threshold is a gameplay decision.
7. **The reaction prompt's E chip gets an ink rim**: white on the magenta slab alone is 2.9:1.
8. **No rounding anywhere** (`radius.none` only), since the cut chips (M-alt1) replaced the last 4 px radius.
9. **Toasts live in the menu layer, top-right.** In-game toasts (for example "Screenshot saved") are not placed yet.
10. **Below 1280 wide**, HUD text stops shrinking at 11 px, but the layout below 1280 is not designed.
11. **Not designed yet:** a low-HP warning state, the frame-data view, and a modal ("Quit sandbox?"). The z-index layer for the modal exists.
12. **Resolved (migration slice 2):** `.status` (loading/error screen, M16) and `.hint` (click-to-play, M17) are components now. Improvised there: the hint moved from bottom-centre to the **left edge, vertically centred** (between the readout and the command column), because bottom-centre collides with the Stack corner at 1024-1280 wide and covers the hero; its title is text-white (the accent is the edge). The style guide does not draw either yet (the generator now prints a pointer to the product implementation for components it has no drawing for).
13. **APCA advisories (33 warnings)** fall mainly on dark text on the accent (Eclipse is the lowest) and on muted captions. They pass WCAG AA. Decide whether to lighten `text-muted` or darken the Eclipse accent-lo.
14. **Keyboard tab switching** is ←/→ on the focused tab row (LB/RB on gamepad); no Ctrl holds.

## 3. Migration (done: three `design-migrate:` commits)
1. **Fonts + tokens (done):** `src/main.ts` imports `src/ui/fonts.ts` and `src/ui/tokens.css`; the Google Fonts links are gone; `data-area` on `<html>` follows the current look (`src/ui/area.ts`, set once per render from `stage.lookName`).
2. **Status + hint (done):** `src/style.css` uses tokens only; key chips are the M-alt1 cut chips; the error screen shows the message as text in a danger banner.
3. **Combat HUD (done):** `src/hud/` (`hudState.ts` reads the sim into a plain HudState, `hud.ts` renders it, `presets.ts` feeds `__game.hudDemo`). Components added: `.hud` (M18 frame and regions), `.hud-readout` (M19), `.hud-weapon` (M20); `.hud-vit`, `.hud-hilt`, `.hud-cells`, `.hud-enemy` joined the bar component (M9).

## 4. Decisions improvised while building the combat HUD: approved as built

**Approved** (decisions round 7, 2026-09-26). Round 7 also changed one thing here: the hero's HP is a fixed sunfire gradient in every area (scheme 1.1.0), with a low-HP warning under 25%.

1. **Cells = always 12 cells of hpMax / 12.** The keep list says "12 cells of 100 HP", but the hero has 100 HP today.
2. **Enemy bar:** lock target, else the last enemy hit while it is alive, else hidden (the brief). The designed "No target" dashed line is not shown, and the last-hit target never times out.
3. **Style section at rank 0** (no rank yet) is hidden unless a combo runs; the reference showed D Dusk with no rows.
4. **Combo rows** (hits, combo damage, style points under the rank) show only while the combo is live (the sim's 2 s gap); the readout keeps the last combo readable.
5. **Style points** under the rank are the sum of the readout's per-move style points for the current combo, in sim units (tens to hundreds, not the reference's thousands).
6. **Rank bar** shows the sim's progress inside the current rank (it decays with the meter), not the mockup's "refill, then drain over 6 s".
7. **Readout:** the reference's "Last move / Style pts" line became a compact STYLE block with the combo's top 3 moves by style points (per the sandbox decision "style points per move"); the last move sits beside the last-hit damage (see 5.8).
8. **Items deck:** slots show "×count"; an item with 0 left is hatched like an unaffordable spell and refuses with "None left"; the label shows the total left.
9. **Deck slots grow** past `size.slot-w` for long names (Mega-Potion) instead of clipping them.
10. **Enemy tag** shows only "Stagger" (no bosses yet); Ice slow and a broken shield are not shown (not designed).
11. **Weapon hex** shows the melee weapon (blade / gauntlets); pistols have no indicator (always on Shoot). NEXT is the weapon R swaps to.
12. **Surge cells fill fractionally** (the next cell fills up) and glow only when full.
13. **HUD motion runs on sim time:** it pauses with the sim (tools, a later pause menu) and follows slow-mo. A rank change seen after a tool skipped many frames lands without motion.
14. **The HUD frame is 16:9**, centred (letterboxed) in wider or taller windows, because every HUD size is in cqw of a 16:9 view.
15. **Rank down** swaps the letter instantly (no motion designed).
16. **Reduced motion** follows the OS setting only; the in-game toggle is not built yet.

## 5. Decisions improvised while building the pause menu and frame-data panel: approved as built

**Approved** (decisions round 7, 2026-09-26).

1. **Pause opens** on Esc / Start and whenever the mouse capture is lost during live play (Esc, alt-tab); never in tool runs (`paused=1` or scripted input). The sim stops while it is open.
2. **Resume** by click or Enter captures the mouse again; Esc, B and Start close without capturing (browsers only allow it on a click or key press), so the click-to-play hint shows. After a gamepad close the sim waits until every pad button is released, so the A that pressed Resume never jumps.
3. **Focus stays in the menu** (Tab / Shift+Tab move between rows like up / down); Esc / B always leave. Q / E and LB / RB switch tabs and focus the new tab's first row; left / right on the tab row switch tabs in place. Y = Restore defaults (from the reference legend).
4. **Slider scales:** shake and sparks 0-200% in 10% steps (tick at 100%), sensitivity 0.2-3.0x in 0.1 steps (tick at 1.0x), volumes 0-100% in 5% steps, hitstop in whole frames 0-7 (0-117 ms, "Off" at 0).
5. **Restore defaults** resets the settings only (not the sandbox), without a confirm; nothing is lost that one step cannot redo.
6. **Spawn rows:** a count of 1-10 per kind (Imp 3, others 1), spawned 7 m in front of the hero, with the live count beside it. No "Quit sandbox" button: there is nothing to quit to yet.
7. **Frame-data panel** sits in the HUD's top-left column under the readout (1.5x its width, never over the centre): the hero's current or last move, its after-windows (chain and pause) from the weapon's combo timing, and the newest enemy attack's telegraph.
8. **Readout style block** (coordinator request): the combo's top 3 moves by style points (ties: the later move), with the last move shown beside the last-hit damage.

## 6. Decisions improvised while building the Abilities tab (round 8; please confirm or change)

1. **One tab for both:** abilities (AP budget, equip toggles) and the magic deck share the new **Abilities** tab, so the tab row stays one line (six tabs); `__game.menu("spells")` opens it at the deck.
2. **The deck always holds four:** each slot's picker cycles through the five spells; picking one already in the deck swaps the two slots (an info line names the swap), so an invalid deck can't be made. Spare spells are listed under the slots.
3. **Refusals are inline:** an equip over the AP budget shows a danger notice in the tab ("Not enough AP: ... needs 3, 1 left"), nothing modal.
4. **Spell glyphs** (fire, ice, thunder, cure, gravity) now sit before each spell name in the HUD magic deck and the tab; all draw in the text colour except Gravity, which is dark violet (`color.gravity` rim, ink core), like its dome.

## 7. Lock-on armed state (playtest 2; improvised, please confirm or change)

1. **Armed, no target** uses the designed M9 "empty" state (the dashed line, with the scheme's ink rim): the lock mark smaller (0.62 chip), thinner and without its core (a hollow `color.reticle` diamond, the only colour in the line), "LOCK ON SEARCHING" in `color.text-muted`, caption type and weight, no key chip. G with nothing in range plays the lock-on chirp softer and lower. No motion: the line stays up while exploring, so a loop would nag. It replaces 4.2's "the No target line is not shown" only while lock-on is armed; unarmed with no enemy, the top centre stays empty. Tried and dropped: the reference's dotted mark (reads as a round spinner at HUD size) and corner-only brackets (read as a four-way arrow).
2. **Armed beside an unlocked enemy** (the enemy bar shows the last enemy hit while the lock waits): the lock mark shows small and hollow instead of hidden (the locked mark keeps its size, thick ring and pink core).
