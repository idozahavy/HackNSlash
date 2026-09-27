---
name: design-system
description: HackNSlash UI design system (Twilight Stack 1.0.0). Read before any HUD, menu or other UI work; covers tokens, components and design verification.
---
1. Read this skill before UI work and check `design/.lock`: if `node design/scripts/verify-design.mjs` reports `lock-stale`, run `node design/scripts/build.mjs` first.
2. New views start from `design/references/chosen.html`, or from the most similar compliant component in `design/style-guide.html`. Use only `src/ui/tokens.css` variables and the class names in `components.json`.
3. After UI changes, run `node design/scripts/verify-design.mjs` (exit 1 = errors). Log every undefined decision to `design/open-questions.md` and ask the user.

Sources: `design/tokens.json` (values), `design/components.json` (components, states, bindings), `design/scheme.md` (decisions, keep list, changelog).
