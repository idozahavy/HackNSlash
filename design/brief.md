# Design brief: HUD and menus

Source: `/design-scheme` interview, 2026-09-25 (run as `import design/mockups/feel-lab.html`).

## Identity
- **Product**: in-game HUD and menus (pause/settings, spawn menu, combo/damage readout, frame-data view) for a web hack-and-slash inspired by Devil May Cry 3/4/5 and Kingdom Hearts 1/2. Art direction: Twilight Hybrid (dusk plaza, cel/rim lighting, neon magic), one lighting preset per area (Plaza, Neon Dusk, Golden Hour, Eclipse).
- **Users**: players at a desktop; the owner and playtesters. Adult gamers.
- **Feeling**: bold, expressive, stylish, kinetic.
- **Preset**: custom "Game HUD" (none of the stock presets fits).

## References
- **Direction A (imported)**: the Twilight HUD in `design/mockups/feel-lab.html` (the `hud-twi` layer): Stack health bottom-right with a white damage trail, Cells option, dual shortcut decks, reaction prompt, style rank with chromatic word. Approved in decision rounds 3 and 3b.
- **DMC5 style rank**: big animated rank letter plus a word, slashing in on rank-up, decaying bar.
- **KH2 command feel**: chunky, tactile shortcut deck and reaction-command prompt.

## Anti-preferences (check before every proposal)
- [ ] No generic mobile-app look (bubbly rounded cards).
- [ ] No default browser widgets (unstyled buttons, sliders, selects, checkboxes).
- [ ] No pastel.
- [ ] No glassmorphism / heavy backdrop blur (also a 60 fps cost).
- [ ] Rejected HUD directions from the Feel Lab: pure DMC gothic crimson (`hud-crimson`) and pure KH storybook (`hud-story`) as whole-HUD styles (see `references/rejected.md`).

## Environment
- **Theme**: dark only. The HUD sits over the live 3D scene and must read over the brightest area (Golden Hour) and the darkest (Eclipse).
- **Theming**: fixed scheme, with the accent following the area preset (Plaza orange, Neon magenta, Golden amber, Eclipse red).
- **Content**: short labels, numbers (HP, damage, DPS, frame data), key glyphs. Numbers use tabular figures.
- **Screen patterns**: HUD overlay; menu panels (pause/settings with sliders, toggles and choices; spawn menu list; readout and frame-data panels).
- **Devices / input**: desktop only; keyboard + mouse first, gamepad supported (focus states must work without a mouse). Target resolutions 1280x720 to 1920x1080; also check a smaller window.
- **Language**: English, LTR.

## Tone
- Personality: expressive and bold, stylish rather than cute; serious enough to read as an action game.
- Microcopy: short, punchy, uppercase labels for HUD; plain sentences in settings help text.

## Constraints
- Accessibility: WCAG AA (4.5:1 body text, 3:1 large text and UI parts), reduced-motion variant for every animation.
- Performance: 60 fps budget. No backdrop-filter blur; shadows and glows sparingly; HUD updates via transforms/opacity where possible.
- No network at runtime: fonts must be self-hosted (the Feel Lab loads Google Fonts; the game will ship them locally).
- Longevity: **long-lived** (full kit: tokens.json + schema, components.json, generated style guide, verify-design script).
