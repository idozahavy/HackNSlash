# Round 9: magic rework (picker, empty slots, Gravity, Aero, Magnet)

Notes from the magic-system build (parallel round-9 builder). Section (a) lists every improvised
design choice for the user to confirm or change; section (b) lists the new screens and `__game`
calls for the project `CLAUDE.md`'s "How to verify" (the lead should fold these in on merge).

## (a) Improvised choices — please confirm or change

### Magic deck picker (popup)
- **Popup placement**: anchored beside the slot's control (to its right, or to its left if that
  would overflow the viewport, vertically aligned with the slot), not centred and no scrim — it sits
  at `z.modal` (300), above the pause menu (200) but under toasts (400).
- **Popup contents and order**: "None" first, then the spare spells in `MAGIC_IDS` menu order
  (fire, ice, thunder, heal, gravity, aero, magnet) filtered to those not already in the deck.
- **Default focus**: the popup always opens with "None" focused (index 0), even when the slot
  already holds a spell — the current spell can't appear in its own popup (it is excluded as
  "already in the deck"), so there is no natural "current selection" to land on.
- **Closing**: Esc / gamepad B / a pointer-down outside the popup closes it **without** picking
  and returns focus to the slot row. Enter / gamepad A / a click on an option picks it and closes.
  Re-picking is always allowed (no confirmation).
- **New design-system component**: added `popup` (id **M23**, "Popup listbox") to
  `design/components.json` since none existed; layer `modal`, built from `size.control`-scaled
  rows like `list-row` (M6). `design/scheme.md` was not edited (round-9 decisions only go in
  `design/decisions.md`, which is the lead's file); the component doc itself carries the reasoning.

### Empty slots
- Empty is represented as `null` in the loadout array (`(MagicId | null)[]`, length 4) and as
  `""` for `DeckSlotView.id` in the HUD/tab view layer (consistent with how an out-of-items slot
  already used `count: 0` + `empty: true` — the same `.empty` flag now also covers a `null` magic
  slot). Pressing an empty slot: no MP spent, no move started, no event at all (not even a
  `castFail` "denied" flash) — silence felt more correct than a refusal for a slot the player
  deliberately left empty, but this is easy to flip to a `castFail` "denied" pulse if you'd rather
  it read as feedback.

### Gravity rework (KH final-Gravity)
- **Tuning** (`GRAVITY` in `src/combat/decks.ts`): capture radius **9 m** around the hero, ball
  **3 m** above his feet, pull **30 frames** (0.5 s), hold **24 frames** (0.4 s), clump radius
  **0.8 m**. These are the numbers from your brief; only the clump radius is my own pick (small
  enough that a handful of enemies visibly stack, not so small they clip into each other).
- **MP cost raised 20 → 26.** The old dome already hit an area once; the new Gravity captures
  everything in a 9 m radius (vs. the dome's 3 m) for almost a full second of hard crowd control,
  so I judged it needed to cost more. Easy to revert if 20 still feels fair in practice.
- **Every victim ends up "slammed"**, even ones that started on the ground (like the shield
  brute): since the pull lifts everyone into the air first, by the time the crush lands they are
  all airborne, so the old "grounded = pinned in place, airborne = dragged down" split from the
  dome no longer applies — everyone gets dropped. This seemed truer to "sucks every enemy... then
  crushes and drops them" than keeping some of them standing.
- **Minimum crush damage raised 5 → 6** only because the base `hit()` helper's damage argument is
  what the frame-data table also reports as the move's "damage" number; I bumped it in step with
  the MP cost so the frame-data view doesn't show a suspiciously small number for a costlier spell.
  Purely cosmetic — the real damage is `hpPercent` (kept at 30%).
- **Re-casting while a well is already running is ignored** (the spell effectively no-ops if
  MP allows the cast to start again — `startGravityWell` just overwrites the old well state). Not
  a case the sandbox is likely to hit given the cast's own MP cost and the well's short life, so I
  did not special-case it further.

### Magnet (KH2 Magnet)
- **Tuning** (`MAGNET`): capture radius **7 m** from the orb, orb **5 m** ahead of the hero (or
  over the lock / auto target) at **1.6 m** up, pull **20 frames** (0.33 s, snappier than
  Gravity's — the orb feels like it "snatches" rather than "gathers"), hold **150 frames**
  (2.5 s) with a tick every **20 frames** (~7-8 ticks total), clump radius **0.7 m**, spin
  **1.6 rad/s**.
- **Cost 24 MP.** Between Thunder (18, single burst) and Gravity (26, guaranteed crush): Magnet
  is a long, strong hold but does small guaranteed damage on its own — the real payoff is a
  follow-up hitting the clump, so I priced it as a setup spell, not a finisher.
- **Tick damage 4, no push** (the well holds position every frame regardless of what the hit's
  push would have done, so giving the tick hit real push was pointless — I zeroed it instead of
  leaving a misleading non-zero value on `MAGNET_TICK_HIT`).
- **On release, victims just fall** (no crush): the brief said "held... with small damage ticks,
  so Thunder / sweeps can hit them together" — a follow-up hit is the payoff, not a separate big
  hit at the end. If you want Magnet to end in its own small crush (KH2's Magnet does knock
  everything down when it wears off, not just let go), that is a one-line change
  (`stepMagnetWell`'s `w.t >= MAGNET.holdFrames` branch).
- **Reuses Gravity's cast pose** (`magic.gravity` anim key) rather than a new rig animation — both
  spells form an orb over the target with an overhead gather, so it reads fine; happy to build a
  bespoke pose if you'd rather Magnet not share Gravity's tell.

### Aero
- **Tuning** (`AERO`): **360 frames** (6 s) duration, reach **1.7 m beyond the hero's own
  radius**, at most one hit per target every **14 frames** (so a target standing in it the whole
  time gets ticked, not hit every single frame).
- **Cost 16 MP** — cheapest of the three new spells; it is a sustained personal buff, not a
  one-shot nuke, so I priced it like a long Blizzard rather than a Thunder/Gravity-tier spell.
- **"Blown up" = a bigger launch, not a special animation.** A target already airborne, or a
  light one (currently just the imp), gets `AERO_LAUNCH_HIT` (a proper pop-up) instead of
  `AERO_KNOCKBACK_HIT` (a shove); I did not add a dedicated "explosion" visual for it — the
  launch pose and the hit sparks already read as "blown up."
- **Reuses Thunder's cast pose** (`magic.thunder` anim key: both arms raised) for the same reason
  as Magnet above — a new spell doesn't get a new rig animation unless you want one.

### Frame data / readout
- Both new spells show up in the sandbox frame-data view and readout for free (`frameTables()`
  in `src/combat/framedata.ts` derives every spell's row from `MAGIC_IDS`/`SPELLS`, so nothing
  spell-specific needed to change there).

### Capture review (three fixes made after looking)
1. `mg-gravity`'s first cut landed the screen's `frames` right at (and the burst entirely after)
   the crush, so every frame showed the aftermath, not the pull/hold — moved `frames` from 72 to
   44 (mid-pull) and widened the burst interval to 5 so the 8-frame burst now carries the story
   through pull → hold → the crush flash → the drop.
2. `mg-magnet`'s script never pressed lock, so the orb formed over whichever target Soft-Aim
   auto-picked (a training dummy, not the spawned imps) — added the same `tap:["lock"]` the
   Gravity screen already had; the orb now forms on a locked imp and the rest of the group visibly
   piles onto it.
3. Aero's wind barrier was effectively invisible (a 0.14-alpha sphere read as nothing next to the
   arena's own lighting) — raised its alpha, added a burst ring + flare on cast, and a floor ring
   that breathes every half second for the whole 6 s so the barrier reads at gameplay distance,
   not just up close.

## (b) New screens and `__game` calls — for the project `CLAUDE.md`

Add to the arsenal / magic paragraph of "How to verify":

```
Magic (round 9): the deck picker opens on activating a slot (click / Enter / gamepad A) and lists only the
spells not already in the deck, plus None (empties the slot); Esc / B / a click outside it closes it without
picking. Gravity: a ball forms 3 m above the hero, pulls everything within 9 m into a clump over ~0.5 s,
holds ~0.4 s, then crushes (share of current HP) and drops it. Aero: a 6 s wind barrier round the hero
knocks back (or launches an airborne / light) whoever touches it. Magnet: an orb over the lock / auto target
(or 5 m ahead) pulls a group into a slowly spinning clump for ~2.5 s, ticking small damage, so a follow-up
Thunder or a sweep can hit them together. `__game.setSpells([...])` now also accepts `null` for an empty
slot; `__game.spellPicker(slot)` opens the Abilities tab and that slot's (0-3) picker popup, for captures.
Screens `tools/screens/magic.json` (`mg-*`).
```

New `__game` calls:
- `__game.setSpells(["fire", null, "thunder", "aero"])` — any of the 4 slots may be `null`.
- `__game.spellPicker(slot)` — `slot` 0-3; opens the pause menu on the Abilities tab and that
  slot's popup (equivalent to focusing the slot and pressing Enter), for capture screens and
  manual poking without driving real input.
- `__game.hudDemo("deck-magic-empty")` — the HUD magic deck with slot 2 empty (deterministic,
  no live cast needed).

Screens (`tools/screens/magic.json`):
- `mg-gravity` — 8 enemies + a wisp around the hero, Gravity cast; capture with
  `npm run capture -- --screen mg-gravity --burst 8 --interval 5 --size 1280x720` to see the
  pull → hold → crush sequence (the screen's own `frames` lands mid-pull; the burst carries it
  through the crush).
- `mg-aero` — 6 imps swarming the hero, Aero cast; single frame just after the first knockback
  tick.
- `mg-magnet` — 5 imps ahead of the hero, Magnet cast; burst
  (`npm run capture -- --screen mg-magnet --burst 8 --interval 4 --size 1280x720`) mid-hold.
- `mg-picker-plaza` / `-neon` / `-golden` / `-eclipse` — the Abilities tab with slot 2's popup
  open, one per look (`__game.spellPicker(1)`).
- `mg-deck-empty` — the live HUD's magic deck with slot 2 empty (`__game.hudDemo("deck-magic-empty")`).
