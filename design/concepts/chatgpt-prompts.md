# ChatGPT image prompts: hero model reference

How to use:
1. Open ONE new ChatGPT chat and keep every prompt in it (the character stays consistent).
2. Attach `qa/captures/hero-turnaround.png` and `qa/captures/hero-details.png` with prompt 1 as design reference.
3. Paste prompt 1 first; then the others in order. If a result drifts, reply "keep the exact same character and outfit as the model sheet, only change ...".
4. Save each result as PNG into `design/concepts/reference/` with the file name given under each prompt, then tell Claude.

Prompt 5 is the one that feeds an image-to-3D tool (Tripo / Meshy) to make a real game model; prompts 1-4 are the design reference the model is judged against.

---

## 0. Character + style block (already included in every prompt below)

> Original character for a stylised 3D action game, a mix of Devil May Cry attitude and a collectible vinyl-toy finish, rendered like a modern anime 3D game (Fullmetal Alchemist anime feel; cel shading with hard-edged shadows, a warm rim light, glossy vinyl highlights). Target audience 16-17. The hero is a 17-year-old swordsman, about 7 heads tall, slim athletic build, confident swagger.
> Face: anime construction, sharp jaw, large amber eyes (#d8741c) with two highlights, expressive brows, cocky half-grin. Hair: moonlit silver (#eeebf6), swept back and up in thick glossy locks (not a spiky crown), one lock tipped ember red (#d92a40).
> Outfit: long tailcoat in nightfall cobalt (#3b5192) lined in ember red (#d92a40), tall stiff collar, coat splits into two tails behind the knees; dark soot (#2d2b3b) fitted shirt, trousers and gloves; dusk brass (#f0bf5c) buckles and a sword harness across the chest with a brass emblem plate; a single heavy gunmetal (#59607c) gauntlet on the right (sword) arm with glowing surge-magenta (#ff3d9a) seams; glossy black-cherry (#5c1f2e) vinyl boots on chunky bone-white (#ece5de) soles.
> Weapon "Dusk Fang": a greatsword with a nightsteel (#3f465f) blade, a glowing magenta core line, a crescent-moon guard with fang notches, ember-red grip wrap.
> Skin warm ivory (#fbe0cc). Original design: do not copy any existing character.

---

## 1. Model sheet (turnaround) - `hero-modelsheet.png`

```
Create a professional character model sheet (turnaround) for a 3D game, landscape 1536x1024, plain light grey background, even flat lighting (no cast shadows), orthographic views, same scale for every view, faint horizontal guide lines at head, shoulders, waist, knees and feet.
Show the SAME hero four times, standing in a relaxed A-pose (arms 30 degrees from the body, palms facing in, feet shoulder width), sword sheathed on the back: FRONT view, exact LEFT SIDE profile (true 90 degree side view with real body depth: chest and back planes, spine S-curve, knee and calf, coat wrapping around the body with thickness, collar standing off the neck), BACK view, and 3/4 view.
Character: [paste block 0 here - or say "the hero described below"]
Original character for a stylised 3D action game, Devil May Cry attitude with a collectible vinyl-toy finish, rendered like a modern anime 3D game (Fullmetal Alchemist anime feel; cel shading, hard-edged shadows, glossy vinyl highlights). A 17-year-old swordsman, about 7 heads tall, slim athletic build. Silver swept-back glossy hair with one ember-red tipped lock, amber eyes, sharp jaw. Long nightfall-cobalt tailcoat lined in ember red with a tall collar and two tails behind the knees, dark fitted shirt, trousers and gloves, brass buckles and a chest sword harness with a brass emblem plate, one heavy gunmetal gauntlet on the right arm with glowing magenta seams, glossy black-cherry boots on chunky bone-white soles. Palette: #3b5192, #d92a40, #eeebf6, #f0bf5c, #5c1f2e, #ece5de, #59607c, #2d2b3b, #ff3d9a, #d8741c, #fbe0cc.
Clean readable shapes that can be modelled in 3D, no motion blur, no text except small view labels.
```

## 2. Side view close study - `hero-side.png`

```
Same hero, same outfit, as the model sheet. A single full-body exact left side profile, portrait 1024x1536, plain light grey background, orthographic, neutral standing pose with the arm slightly forward so the torso is visible. Show correct anatomy in profile: ribcage depth, shoulder blade, S-curve of the spine, pelvis tilt, knee, calf and a foot in profile, the neck joining the skull behind the jaw. The tailcoat has real thickness: collar standing off the neck, lapel edge, the tail hanging as cloth with folds and a visible red lining edge. Hair mass in profile with locks overlapping the ear. Cel shading with a warm rim light from the back, glossy vinyl highlights on hair, boots and gauntlet.
```

## 3. Expressions - `hero-expressions.png`

```
Same hero. Expression sheet, landscape 1536x1024, plain light grey background: six 3/4 head-and-shoulders portraits in a 3x2 grid: cocky grin, battle focus, surprise, rage, laughing, exhausted. Anime face construction, the whole face acts (eye shape, lids, brows, cheeks, mouth), hair stays consistent in every panel. Cel shading, warm rim light.
```

## 4. Emblem - `hero-emblem.png`

```
Design the hero's emblem "Dusk Fang" as a precise game brand mark: a crescent moon with a fang notch, bold and simple, readable at 24 px, symmetrical or deliberately balanced, built from clean geometry. Show on a white sheet, landscape 1536x1024: the construction (thin guide circles and angles), a flat one-colour black version, a two-colour version (dusk brass #f0bf5c on nightfall cobalt #3b5192), the embossed brass metal plate version as worn on the chest harness, a tiny 24 px version, and small mock-ups of it on the coat back, the sword's crescent guard and the gauntlet.
```

## 5. Image-to-3D source - `hero-3d-source.png`

```
Same hero, same outfit. A single full-body FRONT view for converting into a 3D model: portrait 1024x1536, pure white background, the whole figure in frame with margin (nothing cropped), orthographic front view, symmetric A-pose (arms 30 degrees out, palms in, legs straight, feet slightly apart), sword sheathed on the back, neutral calm face, flat even lighting with NO shadows, NO rim light, NO highlights, NO motion lines, NO text. Solid clean colours from the palette so the shapes read as separate parts (hair, coat, lining, shirt, harness, gauntlet, gloves, trousers, boots).
```

## 6. Later: enemies in the same style

```
Same art style and rendering as the hero model sheet. Model sheet (front, side, back) of two enemies for the same game, plain light grey background, orthographic, same scale as the hero (hero height shown as a faint silhouette): an IMP (small swarm demon, about half the hero's height, fast and mischievous, clawed, a tail, one-eyed mask) and a SHIELD BRUTE (twice the hero's bulk, hunched armoured demon holding a huge tower shield in its left hand with a visible grip, a stone fist on the right arm). Dusk palette that contrasts with the hero's cobalt coat. Original designs.
```
