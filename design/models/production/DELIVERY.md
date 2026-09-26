# HackNSlash model pack v1

This archive contains 14 original GLBs and 14 editable Blender 5.2 files, the source contract, and the validation reports. Created from the user's approved concept sheets on 2026-09-26, without using the reference GLBs.

Copy the files inside `glb/` into the game's `public/models/` directory, preserving filenames. The current game does not yet implement external GLB loading; integration is separate work.

Assets: hero, imp, wisp, brute, gunner, dummy, blade (sword plus separate scabbard), gauntlets (pair), whip (handle only), scythe, pistol (one reusable pistol), shotgun, rocket, spread.

The file contract is glTF 2.0, embedded flat named materials, +Y up, +Z forward, metres, rigid translation-only joint nodes and empty anchors. No textures, skins, animation clips, morph targets, cameras, lights or extensions. The scabbard and both gauntlets deliberately share their respective grip frames in the files; move the separate roots for a display layout only.

All 14 models pass the project checker and the independent binary geometry audit. Total: 47,972 triangles; each asset is within its individual contract budget. SHA-256 hashes in `validation.json` identify the checked files.

`blend/` contains editable imports saved in the original rest pose before studio preview transforms. Re-exported edits must be validated again against `contract.json`.

The repository's `design/models/production/` also contains all 14 approved concept sheets, the full image prompt set, deterministic Python mesh sources, the validation script, and front/back/three-quarter renders. Its README documents reproduction commands.

Validation does not establish dynamic game-animation clearance, mesh-to-mesh intersection clearance or minimum thickness. The delivered renders are studio previews of the actual GLBs, not gameplay screenshots.
