# Car models (public domain)

| File | Source | Licence |
|------|--------|---------|
| `formula.glb` | [Formula Race Car](https://mint.gg/free-3d-models/formula-race-car) (mint.gg) | CC0 1.0 Universal |
| `kart.glb` | [Red Go-Kart](https://mint.gg/free-3d-models/red-go-kart) (mint.gg) | CC0 1.0 Universal |

CC0 means public domain: free to use, change and redistribute, no attribution required. Both files carry
their source and licence in `asset.extras`.

They are not the original downloads: `tools/models/prepare-models.mjs` scales them to metres, shrinks the
textures to 1024 px WebP, compresses the geometry (meshopt) and stores the measured tyre widths. The game
(`carGltf.js`) cuts the wheels out at load time and repaints the bodywork in the team / skin colours.

To rebuild them: download both GLB files from the pages above, then

    cd tools/models && npm i && node prepare-models.mjs <formula-race-car.glb> <red-go-kart.glb> ../../web/src/game/models
