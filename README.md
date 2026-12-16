# Rove Racing

Open-wheel racing game with simulation physics, tyre strategy and pit stops.
All teams, drivers, liveries and sponsors are fictional.

| Folder | What |
|---|---|
| [`web/`](web/) | Playable browser + mobile version (Three.js). See [web/README.md](web/README.md). |
| `sim/` | Engine-independent C++ simulation core (car physics, tyres, AI, race, pits), ported from the web version and tested headless. |
| `unreal/` | Unreal Engine 5.6 project (realistic graphics) built on top of `sim/`. |

## Car models

The web version uses public-domain (CC0) models of a formula car and a kart from mint.gg, see
[web/src/game/models/README.md](web/src/game/models/README.md).

## Third-party car model for Unreal (not in this repo)

The Unreal version currently uses the free *F1 2022 Monopost* model by
[Peter Kiss](https://www.instagram.com/peterkissdesign), via [The Pixel Lab](https://www.thepixellab.net/free-3d-model-f1-2022-monopost-car).
It is licensed **CC BY-NC-SA** and must not be redistributed, so it is **not committed**:
download it yourself and follow the import steps in `unreal/README.md`.
Its original brand textures (Audi livery, real driver helmet) are not used.
For any public / commercial release the car model must be replaced.
