// Prepares the public-domain (CC0) car models for the web game: textures down to 1024 px WebP, geometry
// quantised and meshopt-compressed, scaled to metres with the nose towards +z, provenance in asset.extras.
//
// Sources (CC0 1.0, mint.gg - no attribution required, redistribution allowed):
//   formula: https://mint.gg/free-3d-models/formula-race-car   (download: /free-3d-models/download/formula-race-car)
//   kart:    https://mint.gg/free-3d-models/red-go-kart        (download: /free-3d-models/download/red-go-kart)
//
// usage (from this folder, after `npm i`):  node prepare-models.mjs <formula.glb> <kart.glb> <out dir>
// writes <out>/formula.glb and <out>/kart.glb (web/src/game/models/ in the repo)
import path from 'path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { textureCompress, quantize, weld, prune, dedup, reorder, transformMesh } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';

const [formulaIn, kartIn, outDir] = process.argv.slice(2);
if (!formulaIn || !kartIn || !outDir) { console.error('usage: node prepare-models.mjs <formula.glb> <kart.glb> <out dir>'); process.exit(1); }

await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });

const JOBS = [
  // length 1.892 m in the file -> a 5.4 m formula car; the kart is already in metres
  // wheelWidth: tyre width incl. rim (m), measured on the outer ring of each tyre; the game cuts the wheels out
  { src: formulaIn, out: 'formula.glb', scale: 5.4 / 1.892, source: 'https://mint.gg/free-3d-models/formula-race-car', wheelWidth: { front: 0.4, rear: 0.46 } },
  { src: kartIn, out: 'kart.glb', scale: 1.0, source: 'https://mint.gg/free-3d-models/red-go-kart', wheelWidth: { front: 0.16, rear: 0.19 } },
];

for (const job of JOBS) {
  const doc = await io.read(job.src);
  const root = doc.getRoot();
  // scale the geometry itself (the game reads vertex positions to find the wheels)
  for (const mesh of root.listMeshes()) {
    const m = [job.scale, 0, 0, 0, 0, job.scale, 0, 0, 0, 0, job.scale, 0, 0, 0, 0, 1];
    transformMesh(mesh, m);
  }
  await doc.transform(
    dedup(), weld(), prune(),
    textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [1024, 1024], quality: 82 }),
    reorder({ encoder: MeshoptEncoder }),
    quantize({ quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 12 }),
  );
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  root.getAsset().extras = { source: job.source, license: 'CC0 1.0 Universal (public domain)', prepared: 'tools/models/prepare-models.mjs', wheelWidth: job.wheelWidth };
  const out = path.join(outDir, job.out);
  await io.write(out, doc);
  console.log('wrote', out);
}
