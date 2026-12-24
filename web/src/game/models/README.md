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

# Tree models

`trees.glb` (oak, ash, pine, bush, each with a picture for far away) is grown by `tools/models/make-trees.mjs` with
[EZ-Tree](https://github.com/dgreenheck/ez-tree), whose leaf pictures it uses. The bark pictures come from
[Poly Haven](https://polyhaven.com/a/bark_brown_02) and [TextureCan](https://www.texturecan.com/details/588/), as shipped with EZ-Tree.
The palms, grass and rocks are made in code (`nature.js`).

EZ-Tree's licence (also stored inside the file):

> MIT License
>
> Copyright (c) 2024 Daniel Greenheck
>
> Permission is hereby granted, free of charge, to any person obtaining a copy
> of this software and associated documentation files (the "Software"), to deal
> in the Software without restriction, including without limitation the rights
> to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
> copies of the Software, and to permit persons to whom the Software is
> furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all
> copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
> IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
> FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
> AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
> LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
> OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
> SOFTWARE.
