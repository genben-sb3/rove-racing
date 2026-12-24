// Grows the game's trees with EZ-Tree (MIT, https://github.com/dgreenheck/ez-tree) and writes them to one GLB:
// per kind the leaves, the wood and a picture for far-away trees (mesh "<kind>_far" carries its texture).
// usage: npm i && npm i --no-save @dgreenheck/ez-tree three esbuild playwright && node make-trees.mjs <output folder>
import { readFileSync } from 'fs';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions';
import { meshopt, weld, dedup } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';

const js = (await build({ entryPoints: [new URL('./tree-page.mjs', import.meta.url).pathname], bundle: true, write: false, format: 'iife' })).outputFiles[0].text;
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage();
page.on('pageerror', (e) => console.log(e.message));
await page.addScriptTag({ content: js });
const kinds = await page.evaluate(() => window.make());
await browser.close();

const doc = new Document(), buf = doc.createBuffer(), scene = doc.createScene();
doc.getRoot().getAsset().extras = { source: 'Grown with EZ-Tree, https://github.com/dgreenheck/ez-tree', license: readFileSync(new URL('./node_modules/@dgreenheck/ez-tree/LICENSE', import.meta.url), 'utf8') };
doc.createExtension(EXTTextureWebP).setRequired(true);
const tex = new Map();
const texture = (name, url) => { if (!tex.has(name)) tex.set(name, doc.createTexture(name).setMimeType('image/webp').setImage(new Uint8Array(Buffer.from(url.split(',')[1], 'base64')))); return tex.get(name); };
const add = (name, d, t, extras = {}) => {
  const acc = (type, arr) => doc.createAccessor().setType(type).setArray(arr).setBuffer(buf);
  const prim = doc.createPrimitive().setAttribute('POSITION', acc('VEC3', new Float32Array(d.p))).setAttribute('NORMAL', acc('VEC3', new Float32Array(d.n)))
    .setAttribute('TEXCOORD_0', acc('VEC2', new Float32Array(d.uv.map((v, i) => (i % 2 ? 1 - v : v))))).setIndices(acc('SCALAR', new Uint16Array(d.i)))
    .setMaterial(doc.createMaterial(name).setBaseColorTexture(t).setRoughnessFactor(1).setMetallicFactor(0));
  scene.addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(prim)).setExtras(extras));
};
for (const [k, v] of Object.entries(kinds)) {
  console.log(k, 'triangles: leaves', v.tris[0], 'wood', v.tris[1]);
  add(`${k}_leaves`, v.leaves, texture(`leaf_${v.leafName}`, v.leafImg));
  add(`${k}_wood`, v.wood, texture(`bark_${v.barkName}`, v.barkImg));
  const a = v.half, h = v.height;
  add(`${k}_far`, { p: [-a, 0, 0, a, 0, 0, a, h, 0, -a, h, 0], n: [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], uv: [0, 0, 1, 0, 1, 1, 0, 1], i: [0, 1, 2, 0, 2, 3] }, texture(`far_${k}`, v.far), { half: a, height: h });
}
await MeshoptEncoder.ready;
await doc.transform(dedup(), weld(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
await io.write(`${process.argv[2]}/trees.glb`, doc);
