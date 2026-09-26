# Round 9: guns (shotgun, rocket launcher, spread burst)

Builder notes for the user to confirm. Decisions already recorded in `design/decisions.md` ("Round 9:
playtest 1 follow-ups") are not repeated here; this is everything below that level of detail that I
had to pick myself.

## Design choices to confirm

- **Fire rate (interval, frames @ 60 Hz).** Pistols unchanged at 7 (mash-fireable). Shotgun 26 (slow,
  crowd-control weapon, not a DPS gun). Spread burst 14 (between pistols and shotgun: a burst weapon,
  not sustained fire). Rocket launcher's "interval" (40) is its cooldown after a shot fires, since its
  trigger is "charge" not "auto".
- **Shotgun**: 7 pellets over a 35 degree cone, 7 m range (`SHOTGUN` in `src/combat/guns.ts`). Each
  pellet: 3 damage, knockback (push back 3.2, up 0.3). A separate point-blank check (`SHOTGUN.blastRange`
  = 2.5 m from the muzzle) applies one extra hit (12 damage, **stagger**, heavy) to anything that close,
  on top of the pellets that also connect — the "close range staggers" behavior from the decision.
  Total pellet damage up close: up to 7x3 = 21, plus the 12 blast = a hard hit if the hero stands in an
  enemy's face; from range it is pure knockback with no direct damage credit beyond the pellets that land.
- **Rocket launcher**: contact/max-range splash reuses the existing `ProjectileDef.burst` mechanism
  (the same one Fire uses) — no new sim code needed for "explodes on contact or at max range" once the
  projectile's `life` sets its range. Plain rocket: 11 m range, 3 m splash radius, 22 splash damage,
  knockback. Charged (full hold, `GUNS.chargeFull` = 55 frames, unchanged from the old pistol charge
  timing): slower (speed 20 vs 26), same range, 5 m splash, 40 splash damage, **launch** instead of
  knockback (per "launches enemies"). The direct-contact target takes the smaller direct hit instead of
  the splash (existing `Projectile`/`burst()` bookkeeping already worked this way for Fire); everyone
  else in the splash radius takes the splash hit — so it is "hits everyone in the radius once" exactly,
  not "once plus splash" on the one it touched.
- **Spread burst**: 5 shots over a 70 degree fan, 7.5 m range. Each shot: 4 damage, **flinch** (not
  "stagger" — I read "flinch/stagger" in the decision as "interrupts them," and flinch is the lighter,
  more appropriate reaction for 5 simultaneous light hits; stagger would open 5 reaction-command prompts
  at once, which reads as a bug more than a feature).
- **`spreadDirs()` fan/cone spread is deterministic**, not randomized (evenly spaced angles across the
  cone/fan, rotated around world up from the aim direction) — no new RNG draws, so the arsenal determinism
  test (`tests/arsenal-world.test.ts`, "is deterministic with the arsenal") still covers guns without
  needing to special-case them.
- **Shared aim/muzzle point** (`GUNS.muzzle`) is reused for every gun's origin, same as the pistols had.
  I did not give the shotgun a separate close muzzle offset; the view has separate per-gun muzzle
  transforms (see below) but the sim's spawn point is one point for all guns.

## View / mesh choices

- **Meshes**: pistols unchanged (twin, one per hand). Shotgun, rocket launcher and spread burst are each
  a single mesh in the right hand only (`src/view/rig/heroGear.ts`, `twoHanded` guns) — both arms still
  converge on it via the pose layer (see below), reading as a two-handed grip without needing a second
  mesh instance.
- **Arm pose** (`HeroRig.gunLayer`): pistols keep the existing dual-arm spread (0.06). The three new guns
  use a near-zero spread (0.02, hands converge on one weapon) and a little less torso lean (-3 degrees vs
  -6 for pistols, since a shouldered/two-handed grip does not need as much of a shooting-stance lean). The
  rocket launcher gets a small extra upward pitch (+0.1) so it reads as shouldered rather than held level
  like a pistol. I did not build a fully distinct IK pose per gun (e.g. a genuinely different elbow bend
  for a pump grip vs a shoulder mount) — this is a primitive/blocky rig, and the aim-layer approach already
  used for pistols covers "gun pointed at the target" convincingly at gameplay camera distance; a bespoke
  pose per gun would be a much bigger rig investment for a marginal read at this camera distance.
- **Colors**: every gun's accent glow strip reuses the same shared material (`HeroGear.gunGlow`, the
  existing pistol strip color) rather than a unique color per gun — since only one gun mesh is visible at
  a time, one shared "gun accent" material keeps the charge-glow code simple (one place to brighten it)
  without adding new palette colors outside `design/tokens.json` / the view's `Look` palette. The rocket's
  projectile/tracer/explosion use `look.magic.fire` (existing token) rather than a new "explosive orange" —
  it already reads as fire/explosive in this game's visual language (the Fire spell established that).
- **Rocket smoke trail**: implemented as periodic grey `vfx.embers` puffs behind the flying rocket (every
  2 frames) plus a warm tracer beam, rather than a dedicated smoke particle system or a Ribbon mesh — this
  matches how Fire's flame trail and the thrown blade's tip trail are already built (reuse of the existing
  `Vfx` ember/beam primitives), so it needed no new rendering machinery.
- **HUD gun chip** (`src/hud/hud.ts`, `.hud-gun`): reuses the weapon hex component (M20) anatomy as a
  second, adjacent hex with its own R key, current gun, NEXT gun, and — for the rocket launcher only — a
  charging/ready glow reusing the same visual language as the F-key Trigger Surge indicator (dim while
  charging, a drop-shadow glow at full charge), which is what "the rocket charge shows like the old pistol
  charge" meant once the charge glow moved from the pistols' hand-strips to the HUD's gun chip too. I also
  removed the stray "R" key chip that sat on the *melee* weapon hex (`.hud-weapon`) — it dated from before
  round 9, when R had nothing to cycle; it now only cycles guns, so its key hint belongs on the new gun
  chip instead. New `design/components.json` entry: `gun` (id M23).
- Found and fixed on review (see "How to verify" below for the screens that showed these): the spread
  burst's original HUD icon (three converging lines with a small trapezoid) read as a tripod/music stand,
  not a weapon — replaced with an 8-point starburst, which reads as "spread" at a glance. The shotgun's
  first HUD icon was a similar illegible blob — replaced with a cleaner flared-muzzle silhouette. The
  shotgun and spread burst meshes originally had a visible gap between the receiver/body and the barrel
  (each part positioned independently without checking for contiguous bounds against its neighbor) that
  made the barrel look like a separate object floating in front of the hand; closed by budging the barrel
  and pump back to touch the receiver's edge.

## New screens (`tools/screens/guns.json`)

- `gn-shotgun`, `gn-rocket`, `gn-rocket-charged`, `gn-spread`: live action shots (spawn imps, cycle to the
  gun with scripted `gunNext` taps, fire). Add `--burst 8 --interval 3` on the command line for motion.
- `gn-hud-pistols` / `-shotgun` / `-rocket` / `-spread`: a clean idle view (like `hud-live`) with R tapped
  the right number of times, for reviewing the HUD gun chip alone.
- `gn-pose-shotgun` / `gn-pose-rocket` / `gn-pose-rocket-ready` / `gn-pose-spread`: static `previewGuns`
  poses (no enemies, no VFX) for reviewing a gun's mesh and arm pose in isolation — the same trick
  `pv-guns` / `pv-guns-ready` already used for the pistols. `previewGuns(charge, gun?)` in
  `src/view/view.ts` now takes an optional gun id (defaults to the last one set) so these could be added
  without a new debug method.

Run e.g.:

```
npm run capture -- --screen gn-rocket-charged --burst 8 --interval 3 --size 1280x720
npm run capture -- --screen gn-pose-shotgun --size 1280x720
```

## `__game` console additions

- `__game.previewGuns(charge, gun?)` — `gun` is new (round 9), one of `"pistols" | "shotgun" | "rocket" |
  "spread"`; omitted keeps whichever gun was last previewed (defaults to `"pistols"`).

No other new console commands were needed — `__game.spawn`, `runScript`, `resetSandbox` etc. already cover
the guns via the existing `shoot` / `gunNext` actions.

## Opus pass (review, feel and visuals)

### Bugs fixed (regression tests in `tests/round9-review.test.ts`, red before the fix)
- **The shotgun's point-blank blast hit enemies behind the hero** (a 2.5 m sphere round the muzzle,
  which is only 0.5 m ahead of him). It now also has to be inside a 110 degree arc round the aim
  (`SHOTGUN.blastArcDeg`), measured from just behind the muzzle.
- **The rocket's full-charge flash went off on the sword** (the gun "charge" event ran the blade's
  charge effect at the sword's tip, which sits on the back while a gun is out). It now flashes at the
  launcher's mouth.
- **Pellets and spread shots stacked into a white blob and a camera seizure**: 7 pellets on one imp
  were 7 full spark bursts and 7 shakes in the same frame. Hits of one move in one frame now stack
  diminishingly (first full, the rest 35% sparks, 20% shake, no extra rings).
- `GUN_PROJECTILES.find` plus a closure per shot replaced by the existing `HERO_SHOTS` map and a method.

### Feel and visuals
- **Per-gun holds** (`HeroRig.gunLayer`, two-bone arm IK plus a wrist orient): shotgun stock to the
  shoulder with the left hand on the pump in a side-on rifle stance; rocket tube on the right shoulder,
  back end over it, left hand on the front grip; spread burst held at the chest in both hands; twin
  pistols keep the straight arms but the guns now stay upright (the old edge hint could flip the roll).
- **Recoil**: each shot kicks the grip back, the muzzle up and the torso back, per gun (the rocket
  hardest and slowest to recover, the pistols alternate hands).
- **Meshes rebuilt** in one clear frame (barrel -y, sight +z, stock +y): a pump shotgun (receiver,
  barrel, magazine tube, pump, stock, bead), a shoulder tube with a venturi, warhead, grips and sight,
  a three-barrel fan gun; each with a support point for the left hand and its own muzzle.
- **Per-gun accent colours** (`heroGear.gunColor`): pistols the look's gun cyan, shotgun amber
  `#ffb13d`, rocket the look's fire, spread lime `#a8ff4a`; on the strips, muzzle flashes and tracers.
- **Muzzle effects per gun**: shotgun wide flash, a cone of burning pellet streaks and gunsmoke; spread
  burst a small flash per barrel fanned across its arc; rocket a flash at the mouth and a **backblast**
  (flame streaks and smoke) out of the tube's back end behind the shoulder.
- **Rocket smoke**: a continuous column (alpha-blended puffs every 0.2 m of flight, filled in between
  frames, rising and swelling as they fade) plus an exhaust flame at the tail, replacing the sparse
  ember puffs every 2 frames.
- **Explosion**: white-hot core, orange fireball, radial sparks, a floor ring as wide as the splash
  (3 m / 5 m), floor dust when it goes off low, and a column of dark smoke rolling up after it; the
  big shake is on the blast (0.42, charged 0.62) instead of the launch (now 0.14 / 0.26).

### New improvised choices (please confirm)
- Accent colours above; stance numbers in `GUN_HOLD` (`src/view/rig/heroRig.ts`): torso turned 38 / 28
  / 16 degrees for shotgun / rocket / spread.
- Blast arc 110 degrees.
- The capture screens `gn-shotgun`, `gn-rocket`, `gn-rocket-charged`, `gn-spread` now land on the shot
  (frames 8 / 13 / 73 / 16) so a burst shows the muzzle, the flight and the hit; they used to land
  after everything was over.
