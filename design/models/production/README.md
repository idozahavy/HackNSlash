# Original model set

14 original assets, based on the approved individual concept sheets and the exact existing model contract. Created on 2026-09-26. No reference GLB was opened or reused.

- `glb/`: the 14 game-format glTF 2.0 binary files. Exact filenames, named rigid joints and anchors, metres, +Y up, +Z forward, translation-only rest transforms.
- `blend/`: editable Blender 5.2 imports of the actual delivered GLBs, at their original coordinates. These contain rigid mesh parts, not bones or animation clips.
- `concepts/`: 14 approved imagegen concept sheets. `manifest.json` records each generated source file.
- `renders/`: front, back and three-quarter renders of the actual exported meshes, plus `all-models.png`, `characters.png` and `weapons.png`.
- `concept-prompts.json`: complete prompt set; image generation used the built-in imagegen tool.
- `APPROVAL.md`: user approval and production scope.
- `build-stats.json`, `project-check.json`, `validation.json`: triangle/file statistics and validation evidence.

The source modeller is `meshlib.py`, `characters.py`, `hero_head.py` and `weapons.py`. It creates custom lofts, curved sweeps, beveled polygon shells and hollow cuffs/barrels. All geometry and named colors are embedded; no textures, vertex colors, skins, morph targets, animations, cameras, lights or glTF extensions are included.

`hero_head.py` (playtest 2) builds the hero's head: the skull with the nose as a soft bump of its surface (a separate small shell gets a line drawn down the cheek by the ink hull), the eyes, brows, mouth and nose shadow as thin closed decals laid onto the skin (`star_decal`, `strip_decal`: the game draws no ink outline on heroEyeWhite / heroIris / heroInk), and the hair: one closed mass 20-32 mm off the skull plus 33 round tapering locks (`Lock`: paths walked over the head, twist-free frames, tips aimed or lifted). The build fails when a lock is rooted less than 10 mm into the mass, bends tighter than 1.5 lock radii, hangs off the head before its tip lifts, lies (with its whole width) in front of an eye from the front, 3/4, side, low or high views, or points its tip within 30 degrees of the game camera behind the hero (an end-on spike reads as an ink oval), and when bare skin shows on the back of the head or neck above the collar from behind (`check_nape`, a small ID render of the head).

## Rebuild

From `design/models`:

```powershell
python .\production\build_models.py
python .\production\verify_models.py
& 'C:\Program Files\Blender Foundation\Blender 5.2\blender.exe' --background --factory-startup --python .\production\render_models.py -- --gallery
```

From the project root, run the project contract checker with all explicit paths (missing defaults alone do not prove a complete set):

```powershell
$models = Get-ChildItem -LiteralPath '.\design\models\production\glb' -Filter '*.glb'
npm run model-check -- @($models.FullName)
```

Individual models can be rebuilt with `python .\production\build_models.py hero`, or rendered with `-- --ids hero` on the Blender command. A full rebuild refreshes the complete statistics file.

## Geometry and art notes

The JSON contract wins when a concept sheet improvises: the wisp halo is centered around its body; its three tail parts trail backward/down; the brute shield uses a downward fang chevron; the scythe glow follows the concave cutting edge; sword width, firearm dimensions, glow zones and material colors follow the written sizes rather than the illustrations.

The sword and scabbard, and both gauntlets, intentionally share origins in their GLBs. Product renders separate them for inspection. Weapon renders also use a display rotation. These preview transforms are not baked into the assets. The `.blend` files are saved before any preview transforms.

The independent validator reads the binary buffers and checks indexed triangles, finite values, unit/outward normals, welded normal agreement inside a shell, manifold oriented shells with positive volume, true bounds and accessor metadata, materials, exact hierarchy and prohibited data. It does not establish minimum thickness, inter-shell intersection clearance, or fit during gameplay animation.

Game-side GLB loading is not implemented in the current game. These files follow the drop-in contract and are suitable inputs to that separate integration task. Studio renders are asset previews, not screenshots of the assets running in the game.
