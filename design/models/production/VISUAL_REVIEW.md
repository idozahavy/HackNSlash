# Exported model visual review

Review date: 2026-09-26.

This review compares the actual exported-GLB studio renders with the generated concept sheets and the text in [the model contract](../contract.json) and [README](../README.md). It covers all fourteen assets in three-quarter, front, and back views, plus a native top view of the spread gun and three final overview sheets. The scythe captures are from the completed `render-complete.log` run; the final shotgun/spread evidence is from `render-breech.log` (21:00 captures), and the other final individual captures are from `render-delivery.log`. The overview presentation was rechecked after its 21:05:45–46 regeneration; meshes were unchanged.

## Current verdict

The reviewed models have coherent, readable low-poly silhouettes, and the previously reported material intersections, crossed spread barrels, broken scythe tip, and framing defects have been corrected. They remain simpler than the premium concept sheets, especially the hero's face/costume shaping and the dummy's straw treatment.

**No definite broken assembly or material breakthrough remains evident in the final reviewed angles.** The last shotgun defect is visibly repaired: its breech collar connects the upper barrel to the receiver. The spread's [native top view](renders/spread-native-top.png) clearly establishes three separate barrels with the outer pair fanning outward.

This is a visual assessment of isolated studio asset previews. It is not evidence that the models have been integrated into the game, that hands align during attacks, or that animated parts remain clear of each other. Contract/GLB audits and visual inspection are separate gates.

## Last blocking geometry finding — resolved

### VR-01 — High, resolved — Shotgun barrel/receiver disconnect

Evidence: [three-quarter](renders/shotgun-three-quarter.png), [side/front](renders/shotgun-front.png), [opposite side/back](renders/shotgun-back.png).

The earlier side views exposed a main upper barrel ending ahead of and above the receiver, with a visible gap and open rear tube end. The lower pump/magazine assembly connected to the receiver but did not attach the upper barrel. This was an assembly defect, not normal low-poly faceting.

The final 21:00 captures show a short dark-metal breech collar overlapping the barrel and receiver. The gap and exposed rear opening are gone in the three-quarter and both side views. The visible assembly now passes this check. Anchor preservation belongs to the separate contract audit rather than this image-only judgment.

## Findings by asset and reviewed evidence

Each row links the concept and all three reviewed model renders. `No visible defect` means none was evident in those images; it is not a topology or motion guarantee.

| Asset and concept | Reviewed model images | Observed result |
|---|---|---|
| [Hero](concepts/hero.png) | [Three-quarter](renders/hero-three-quarter.png), [front](renders/hero-front.png), [back](renders/hero-back.png) | The eyes/jaw, taller collar, smaller rounded shoulder caps, shaped limbs, rear hair coverage, and curved coat pieces improve the initial blockout. Toe caps are now continuous white forms rather than exposing cherry-colored intrusions. The diagonal harness is again visible over the curved lapel. No definite broken geometry remains visible. The face and costume still have less sculpted anatomy/tailoring than the concept. |
| [Imp](concepts/imp.png) | [Three-quarter](renders/imp-three-quarter.png), [front](renders/imp-front.png), [back](renders/imp-back.png) | The brows, jaw, six readable teeth, bent/shaped arms, and clean lower torso make the demon more legible. The scalloped pelvis breakthrough is gone. Three claws and two back spines read correctly. Horn/foot faceting is acceptable for the crowd-asset budget; no clear remaining broken assembly is visible. |
| [Wisp](concepts/wisp.png) | [Three-quarter](renders/wisp-three-quarter.png), [front](renders/wisp-front.png), [back](renders/wisp-back.png) | The dark liner no longer breaks through the rear hood. The mask outline is smoother and the eyes are narrow slits above the centered halo. Detached hands and the three-blob tail remain distinct. The horizontal tonal band below the halo may be cast shadow; it is not established as broken geometry. The mask still reads more as an applied plate than the inset porcelain face in the concept. |
| [Brute](concepts/brute.png) | [Three-quarter](renders/brute-three-quarter.png), [front](renders/brute-front.png), [back](renders/brute-back.png) | Knee armor is now an intentional forward plate instead of dark patches interrupting the purple thighs. The shield rear has a dark face and visible grip hardware near the hand; the arm obscures some attachment detail. The downward fang chevron follows the node contract. No clear material leak remains visible. |
| [Gunner](concepts/gunner.png) | [Three-quarter](renders/gunner-three-quarter.png), [front](renders/gunner-front.png), [back](renders/gunner-back.png) | The raised collar now frames the helmet. Visor, long gun arm, coat split, and cyan trim read clearly. The coat and chest remain simplified planar forms, but this is an art-fidelity limitation rather than a demonstrated geometry failure. |
| [Dummy](concepts/dummy.png) | [Three-quarter](renders/dummy-three-quarter.png), [front](renders/dummy-front.png), [back](renders/dummy-back.png) | The rope bands remain outside the body, and the orange sash now covers the straw ribs cleanly. Target, post, crossbar, and base are distinct. The body is visually closer to a smooth barrel than a stuffed straw bundle; no remaining breakthrough is evident. |
| [Blade](concepts/blade.png) | [Three-quarter](renders/blade-three-quarter.png), [front](renders/blade-front.png), [back](renders/blade-back.png) | The lower glow strip is now attached to the blade instead of outlining it across a visible gap. Guard, two notches, fuller, and separate scabbard are legible. The glow is very subtle at gallery scale; assess its visibility under the game's driven material. The narrow blade follows the numerical contract rather than the concept's exaggerated breadth. |
| [Gauntlets](concepts/gauntlets.png) | [Three-quarter](renders/gauntlets-three-quarter.png), [front](renders/gauntlets-front.png), [back](renders/gauntlets-back.png) | Mirrored thumbs, hollow cuffs, plate ridges, and knuckle bars are clear. No obvious material leaks or clipping are visible. Hand fit and fist clearance require game-side checks. |
| [Whip handle](concepts/whip.png) | [Three-quarter](renders/whip-three-quarter.png), [front](renders/whip-front.png), [back](renders/whip-back.png) | The wrapping remains continuously above the tapered handle; the earlier isolated thorn-like fragments are gone. Collar glow and pommel remain clear. The wrapping is a sparse spiral treatment rather than the concept's dense braid, which is a visible simplification, not broken geometry. |
| [Scythe](concepts/scythe.png) | [Three-quarter](renders/scythe-three-quarter.png), [front](renders/scythe-front.png), [back](renders/scythe-back.png) | The kinked/crossed tip has been replaced by a continuous crescent contour. The attached strip follows the inner concave cutting edge. No remaining fold or split is evident in the reviewed images. The long shaft and simple blade are readable at reduced scale. |
| [Pistol](concepts/pistol.png) | [Three-quarter](renders/pistol-three-quarter.png), [side/front](renders/pistol-front.png), [opposite side/back](renders/pistol-back.png) | Correct side-oriented presentation exposes the grip, trigger guard, side strip, and sights. The earlier baton-like appearance was caused by viewing the top/underside. The visible assembly is coherent; the blocky grip/slide are deliberate simplifications. |
| [Shotgun](concepts/shotgun.png) | [Three-quarter](renders/shotgun-three-quarter.png), [side/front](renders/shotgun-front.png), [opposite side/back](renders/shotgun-back.png) | The corrected camera makes the pump, stock, receiver, and shell details readable. The final dark-metal breech collar visibly connects the upper barrel to the receiver; VR-01 is resolved. No definite remaining broken assembly is evident. |
| [Rocket launcher](concepts/rocket.png) | [Three-quarter](renders/rocket-three-quarter.png), [side/front](renders/rocket-front.png), [opposite side/back](renders/rocket-back.png) | Correct side views reveal both grips. Tube, rear venturi, warhead, rings, and sight form a coherent assembly. No obvious clipping or material breakthrough is visible. |
| [Spread gun](concepts/spread.png) | [Three-quarter](renders/spread-three-quarter.png), [side/front](renders/spread-front.png), [opposite side/back](renders/spread-back.png), [native top](renders/spread-native-top.png) | The native top view clearly shows the central barrel running straight and the outer pair diverging, with no inward crossing. Side views naturally overlap the barrels in projection. The body, core, and two grips remain readable; the previous crossed assembly is resolved. |

## Resolved findings

- Full asset bounds now fit all reviewed frames. Hair/horns, soles, hands, tails, and weapon ends are not cropped.
- Hero toe-cap intersections, exposed rear scalp, long visible neck, oversized shoulder caps, and partially buried harness were corrected or materially improved.
- Imp facial readability improved, and its torso/pelvis breakthrough was concealed cleanly.
- Wisp rear liner breakthrough was removed. Eyes no longer straddle the halo's band.
- Brute knee material leaks were removed, and the shield rear no longer appears as a plain cyan slab.
- Dummy rope/sash layering and whip wrapping continuity were corrected.
- Blade glow is attached; the scythe's tip contour and cutting-edge strip are continuous.
- Firearms now have useful side views. The spread's native top view proves the outer barrels diverge without crossing.
- The final shotgun breech collar connects the formerly floating upper barrel to the receiver.
- The final overview layouts use the frame more effectively, and larger bright labels resolve the earlier label-legibility problem.

## Final overview presentation check

The final [all-models overview](renders/all-models.png) is a seven-column, two-row sheet containing all fourteen assets. The [characters sheet](renders/characters.png) contains the six character/prop assets, and the [weapons sheet](renders/weapons.png) contains all eight weapon assets. Every model and caption fits its frame without clipping or overlap.

The larger bright labels are legible, spacing is orderly, and the revised layout resolves the previous excessive side margins. Centered lighting preserves the main silhouettes and palette groupings. The dedicated character and weapon sheets provide useful larger views than the inventory sheet. No presentation blocker remains evident in these three final images.

The overview sheets normalize display sizes for readability; they are not evidence of relative in-game scale. Fine face details, emission, small hardware, and assembly checks still belong to the linked individual renders, with the native top image documenting the spread's fan.

## Residual art and presentation limitations

These are art and presentation limitations, not claims of broken topology. The last definite assembly issue, VR-01, is resolved.

1. **Hero finish:** broad shapes remain closer to a simplified articulated figure than the premium anime-vinyl concept. The rounded face, relatively uniform limb sections, flat rear hair cap, and simple costume panels have less character than the concept.
2. **Surface storytelling:** the dummy is a smooth barrel-like body with sparse ribs, and the whip uses sparse spiral wrapping. They communicate their purpose but do not reproduce the concepts' richer straw/braid construction.
3. **Wisp face:** the mask projects as a plate. A tonal band below the halo persists; a diagnostic render with the halo's shadow disabled would distinguish lighting from any remaining surface-shading issue. No rear-hood breakthrough remains.
4. **Small-scale detail:** thin blade-edge emission, small emblems, rivets, buckles, and face detail are subdued or disappear when the sheet is reduced. Silhouette and large material zones carry the identities. This needs confirmation at the actual gameplay camera scale.

## Checklist coverage and limits

- **Reference match:** compared against all fourteen concepts, with numerical node/size/material requirements taking priority over concept improvisation. In particular, the wisp halo remains centered and flat in its contract frame, the brute uses a fang chevron, and the scythe glows on the inner edge.
- **Framing, overlap, and clipping:** complete frames checked; visible overlaps were triaged as defects versus deliberate rigid-part construction. No definite broken assembly remains evident in the final reviewed images after the VR-01 repair.
- **Silhouette and hierarchy:** character/enemy/weapon types are distinct. Reduced inspection sheets preserve the main forms and color zones. They are not a substitute for the gameplay distance test.
- **Color/material consistency:** the common purple/cyan/pink enemy family and hero/weapon material zones remain legible. Exact numerical color factors and finishes cannot be certified from lit images.
- **Front/back consistency:** sides, coats, shield placement, mirrored gauntlets, and weapon assemblies were compared across the three views. Hidden grip surfaces and interiors are not exhaustively established by these angles.
- **Geometry evidence:** the review identifies visible assembly, intersection, and shading problems. It does not certify watertightness, winding, normals, triangle counts, exact nodes/anchors, or absence of hidden intersections.
- **Static-only limits:** no animation, attack pose, sheath fit, muzzle effect, procedural lash, shield removal, instance crowd, toon/outline shader, hurt flash, or game lighting was exercised here.
- **Not applicable to these images:** UI responsiveness, text stress, focus, keyboard navigation, loading/error states, click feedback, and timing checks.

## Game integration still requires separate verification

Check the actual loader and mirrored rest frame; hand/weapon anchors; left-hand support on two-handed weapons; rigid joint rotations; coat/limb clearance during representative movement and combat; scabbard fit; projectile/trail/lash origin alignment; shield detach behavior; and readability under the game's toon, outline, emissive, arena-palette, and crowd rendering.

The studio previews are useful asset evidence. They do not demonstrate that these runtime paths have been exercised.
