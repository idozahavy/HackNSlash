# Direction mockup brief (design-scheme phase 4)

Every direction is ONE self-contained HTML file in `design/references/` (inline CSS/JS; Google Fonts allowed in these option sheets only; backgrounds from `bg/*.jpg` next to it). Page background `#0d0b11`. Read `design/brief.md` first (identity, anti-preferences, constraints) and `design/audit/report.md` (keep list).

Label every pane (e.g. "A1 Combat HUD / Plaza"). Panes are 16:9 boxes at 1600x900 CSS px (the sample screen) or 800x450 (variants); use `container-type: size` + `cqw` units or fixed px, but the HUD must look right at 1280x720 too.

## Panes
1. **Combat HUD over `bg/lock.jpg`** (1600x900): 
   - Stack health bottom-right: HP bar with a white damage trail, MP bar, Trigger Surge segments (10 segments, 6 lit).
   - Style rank "A Aurora" with the decaying rank bar, and a hit counter "27 HITS" with combo damage.
   - Lock-on target plate: "TRAINING DUMMY", HP.
   - Weapon indicator: Blade active, Gauntlets next (Q/R).
   - Magic deck OPEN (hold Shift): 4 slots Fire / Ice / Thunder / Heal, each with its key glyph (1-4) and MP cost; Thunder greyed (not enough MP). Items deck (hold Tab) collapsed.
   - Reaction prompt: "E  COUNTER".
   - Small sandbox readout panel (top-left): hits, combo damage, last hit, DPS, last move "Sunset Cleave", style points.
2. **Same HUD over `bg/golden.jpg` and `bg/eclipse.jpg`** (800x450 each): brightest and darkest areas; text must stay readable (AA) on both.
3. **Cells health variant** (800x450 over `bg/neon.jpg`).
4. **Area accents**: the HUD accent in Plaza orange `#ff8a3d`, Neon magenta `#ff3d9a`, Golden amber `#ffb347`, Eclipse red `#ff2a4a` (4 small swatch strips or mini HUD crops).
5. **Component sheet** (pause/settings menu panel): title, tabs (Controls / Video / Audio / HUD), buttons primary / secondary / danger, each drawn in default, hover, focus (gamepad/keyboard focus ring) and disabled as separate labeled boxes; slider "Screen shake 150%"; toggle "Invert Y"; segmented choice "Health: Stack | Cells"; list rows for the spawn menu (enemy type, count stepper, AI on/off); key glyph chips for keyboard (Shift, Tab, E, 1) and gamepad (A/B/X/Y, LB/RB); a typography specimen showing the whole scale at actual size with real sentences; color swatches on their real background; spacing, radius and shadow scale boxes.
6. **Stress screen**: long strings ("Sunset Sky Shatter" rank word at SSS, a 40-character enemy name, 5-digit damage "12,480", long settings help text), empty states (no lock target, empty deck slot, 0 MP), error states (not enough MP flash on a deck slot, "Settings could not be saved" message placed inside the settings panel).
7. **Motion**: the rank-up animation (e.g. B to A) and the HP damage trail running as CSS animations with a Replay button, plus the reduced-motion fallback shown next to it (`prefers-reduced-motion` and a forced toggle).

## Rules
- Twilight palette (orange / magenta / cyan on deep violet), dark only, condensed display type, tabular figures for numbers.
- No bubbly rounded cards, no default browser widgets (style every control), no pastel, no backdrop-filter blur.
- The HUD must not cover the play area centre (hero and lock target); keep it to the edges/corners.
- Self-check before finishing: screenshot your page with headless Edge (playwright-core is in the repo: `import { chromium } from "playwright-core"; const b = await chromium.launch({ channel: "msedge" }); const p = await b.newPage({ viewport: { width: 1700, height: 1000 } }); await p.goto("file:///C:/Users/Ido/Documents/GitHub/Games/HackNSlash/design/references/<file>.html"); await p.screenshot({ path: "<scratch>.png", fullPage: true });` run with `node --input-type=module -e` from the repo root, or a scratch .mjs outside the repo), then view it ONLY after shrinking: `powershell -NoProfile -File C:/Users/Ido/.claude/scripts/shrink-image.ps1 -Path <png>` and Read the JPEG it prints (never Read a full-size PNG). Fix overflow, overlap, unreadable text and anything generic; name 3 flaws and fix them before you finish.
- Do not edit anything outside your one HTML file (and your scratch files outside the repo).
