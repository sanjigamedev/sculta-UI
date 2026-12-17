# Modeling standards

The user's current message comes first, then the model's `brief.md`, then this file. The numbers are starting targets, not Unity limits.

## Triangles of the full-detail model (LOD0)

| Model | Low | Mid | High | Hero / cinematic |
|---|---|---|---|---|
| Character | 3-10k | 10-40k | 40-120k | 120-300k |
| Weapon | 1-3k | 3-10k | 10-40k | 40-100k |
| Small item | 100-500 | 500-3k | 3-10k | 10-30k |
| Vehicle | 3-10k | 10-40k | 40-120k | 120-300k |
| Building, large prop | 500-3k | 3-15k | 15-60k | 60-200k |

Count triangles, not quads. Do not add triangles just to fill a range, and tell the user before going over it.

## Mesh

- Spend triangles on the silhouette first, then on what is seen up close. Flat surfaces need none.
- Remove inner faces that are never seen. Keep the ones that a moving part uncovers.
- Cylinder sides: small bolt 6-8, pipe 12-16, barrel or wheel 24-32, large circle seen up close 48.
- Bevel only visible hard edges: none at low, 1 segment at mid, 1-2 at high.
- Avoid coplanar overlapping faces (they flicker) and long thin triangles.
- Join parts that never move apart. Keep moving parts separate.
- Few materials: 1-2 for an item or weapon, 3-4 for a character, plus one for lights or glass.

## LOD

- One for tiny items, 2 below 10k triangles, 3 for weapons, important items and vehicles, 4 for characters or above 100k.
- LOD1 is 35-50 % of LOD0, LOD2 10-20 %, LOD3 3-5 %. Drop small details first, then use `decimate(ratio=)` and compare the previews.
- Name the parts `<name>_LOD0`, `<name>_LOD1` and so on. Unity builds the LOD Group from these names. All levels share pivot, scale and materials.

## Size, axes, pivot, names

- `units("mm")`. A person is about 1.8 m tall. Build Z-up with the front facing -Y: the FBX then faces +Z in Unity.
- Pivot: ground between the feet for a character, bottom center for an item, center of the grip for a weapon, the axis for a door or wheel.
- English names that say what the part is (`barrel`, `trigger`). Files are lower case with `_`.

## Collider

Unity's box, sphere or capsule first. Otherwise a separate convex `<name>_Collider` with at most 255 triangles, which the user assigns in Unity.

## Before handing over

- Compare with `brief.md`: size, colors, triangle level, LOD count, deliverables.
- `WT=ok NM=0` for every part.
- Report triangles per LOD, materials, real size, and anything that was not done or not tried.
