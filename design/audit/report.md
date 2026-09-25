# UI audit (design-scheme phase 3, 2026-09-25)

Inputs: `index.html`, `src/style.css` (40 lines), and the imported mockup `design/mockups/feel-lab.html` (`hud-twi` layer). The game has almost no UI yet: a loading/error status screen and the "click to play" hint.

## Inventory (game)
- Colors: `#1c0d30` deep violet, `#0d0b11` ink, `#ff8a3d` orange, `#ff3d9a` magenta, `#4de8ff` cyan, `#f4eef8` text; raw `rgba(28,13,48,.9/.75)` panel gradient and `rgba(255,255,255,.92)` key-chip fill (not tokens).
- Fonts: Big Shoulders Display (display) and Saira Condensed (UI), loaded from Google Fonts in `index.html`.
- Spacing: 6, 8, 12, 16, 18, 22 px; 8vh bottom offset. No scale yet.
- Radius: 4 px (key chips only).

## Inconsistencies, by user-visible impact
1. **Fonts come from the network** (`fonts.googleapis.com` in index.html). Offline or blocked, the HUD falls back to Arial Narrow and loses its character. The scheme requires self-hosted fonts.
2. Two raw rgba panel colors and the chip white are not tokens, so each new panel would re-invent them.
3. Off-scale spacing (18, 22) and no type scale: the next HUD pieces would drift.
4. The mockup names text `#ece6f1` and muted `#9d94aa`; the game uses `#f4eef8`. Two near-identical text whites.

## Contrast (computed)
- `#f4eef8` on `#1c0d30`: about 15.6:1 (pass). Orange `#ff8a3d` on `#1c0d30`: about 7.0:1 (pass). Magenta `#ff3d9a` on `#1c0d30`: about 4.9:1 (pass for body, borderline for small text). `#1c0d30` on the key chip: about 14:1 (pass).
- Over the 3D scene there is no fixed background: HUD text needs its own backing (panel, outline or shadow) to hold AA over the Golden Hour sky.

## Dead CSS
- None.

## Keep list (the scheme must preserve)
- The Twilight trio orange / magenta / cyan on deep violet, with the accent following the area.
- Key glyph chips (white chip, deep-violet text) for bindings.
- Panels with a solid accent bar on the leading edge.
- Condensed uppercase display type with wide tracking for labels and titles.
- From the mockup: skewed Stack health bars with a white damage trail; Cells option; chromatic (cyan/magenta split) style word; dual shortcut decks.
