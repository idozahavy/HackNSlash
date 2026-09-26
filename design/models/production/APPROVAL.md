# Approved asset production

2026-09-26: The user requested all 14 models from the README, explicitly rejected using the low-quality reference GLB files, and suggested individual concept images before full 3D work.

After viewing the 14 generated concept sheets, the user wrote: "all looking very good, i approve, can continue with 3d models creations as instructed".

The approved visual direction is recorded in `concepts/*.png`. The existing `../contract.json` remains authoritative for exact palettes, scale, I-poses, rigid node hierarchies and anchors. Concept discrepancies (wisp halo height, brute shield emblem, scythe cutting-edge glow, weapon proportions) are corrected in the meshes to the contract. No new gameplay feature is part of this work.

All meshes are original, reproducible Python geometry. No files from `../reference/` are opened, converted or reused. Blender is used to import and render the actual exported GLBs and save editable scene copies.
