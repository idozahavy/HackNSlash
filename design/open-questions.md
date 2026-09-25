# Open questions (design system 1.0.0)

Log every undefined decision here when UI work meets one, then ask the user. Newest last.

## 1. Fonts must be self-hosted (blocking for the look, not for the build)

The game must not load fonts from the network (brief constraint; `verify-design.mjs` reports `external-font-url` errors for the Google Fonts links in `index.html`). Until the files below exist, the game and the style guide use the **system fallback stack** from `tokens.json`:

- display: `"Big Shoulders Display", "Bahnschrift Condensed", "Arial Narrow", sans-serif`
- UI and numbers: `"Sofia Sans Condensed", "Bahnschrift SemiCondensed", "Arial Narrow", system-ui, sans-serif`

**Files needed** (WOFF2, Latin subset; both families are SIL Open Font License 1.1, so also add each `OFL.txt`). Planned path: **`design/fonts/`**.

| Family | Weight | Style | Used for | File |
|--------|--------|-------|----------|------|
| Big Shoulders Display | 800 | normal | labels, headings, buttons, tabs, slot and enemy names | `design/fonts/big-shoulders-display-800.woff2` |
| Big Shoulders Display | 900 | normal (the italic is synthesized) | rank letter, menu titles, reaction verb | `design/fonts/big-shoulders-display-900.woff2` |
| Sofia Sans Condensed | 500 | normal | body and help text | `design/fonts/sofia-sans-condensed-500.woff2` |
| Sofia Sans Condensed | 600 | normal | row labels | `design/fonts/sofia-sans-condensed-600.woff2` |
| Sofia Sans Condensed | 700 | normal | captions, kicker, UI numbers | `design/fonts/sofia-sans-condensed-700.woff2` |
| Sofia Sans Condensed | 800 | normal | toast and readout emphasis | `design/fonts/sofia-sans-condensed-800.woff2` |
| Sofia Sans Condensed | 700 | italic | style word, key chips | `design/fonts/sofia-sans-condensed-700-italic.woff2` |
| Sofia Sans Condensed | 800 | italic | hit count, HP and MP numbers | `design/fonts/sofia-sans-condensed-800-italic.woff2` |

**Where to download:**
- google-webfonts-helper (gives WOFF2 per weight and style directly): https://gwfh.mranftl.com/fonts/big-shoulders-display?subsets=latin and https://gwfh.mranftl.com/fonts/sofia-sans-condensed?subsets=latin . Pick the weights above and rename the files to the names in the table.
- Or the Google Fonts specimen pages (TTF, needs converting to WOFF2): https://fonts.google.com/specimen/Big+Shoulders+Display and https://fonts.google.com/specimen/Sofia+Sans+Condensed .

`design/style-guide.html` already declares `@font-face` rules for exactly these paths (`local()` first, then `fonts/<file>.woff2`), so it picks them up as soon as they exist. **Open:** how the game serves them. The suggestion is to copy them to `public/fonts/` at build time and add the same `@font-face` block to `src/ui/tokens.css` (the generator would emit it), then remove the Google Fonts links from `index.html`.

## 2. Decisions improvised while building 1.0.0 (please confirm or change)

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
12. **`.status` (loading/error screen) and `.hint` (click-to-play)** exist in product code but are not components yet (`component-missing` warnings).
13. **APCA advisories (33 warnings)** fall mainly on dark text on the accent (Eclipse is the lowest) and on muted captions. They pass WCAG AA. Decide whether to lighten `text-muted` or darken the Eclipse accent-lo.
14. **Keyboard tab switching** is ←/→ on the focused tab row (LB/RB on gamepad); no Ctrl holds.

## 3. Migration (not started, by instruction)
`src/style.css` and `index.html` predate the scheme: raw colours, Saira Condensed, off-scale spacing and Google Fonts links. Run `node design/scripts/verify-design.mjs --summary` for the current list. The migration is a separate task: import `src/ui/tokens.css` and replace the literals with tokens.
