/**
 * Verifies Phase 1 outputs:
 *  - Binary GLB JSON chunks (node names, triangle counts, UV/COLOR_0 attributes, file sizes)
 *  - public/layers/*.webp dimensions, channels, alpha stats, combined size
 *  - docs/ file sizes
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function inspectGlb(relPath) {
  const fullPath = path.join(ROOT, relPath);
  const buf = await fs.readFile(fullPath);
  const magic = buf.toString('ascii', 0, 4);
  if (magic !== 'glTF') throw new Error(`${relPath}: invalid GLB magic ${magic}`);
  const chunkLen = buf.readUInt32LE(12);
  const jsonText = buf.toString('utf8', 20, 20 + chunkLen);
  const gltf = JSON.parse(jsonText);

  const nodeNames = (gltf.nodes || []).map((n) => n.name).filter(Boolean);
  let totalTris = 0;
  const meshReports = [];
  for (const node of gltf.nodes || []) {
    if (node.mesh === undefined) continue;
    const mesh = gltf.meshes[node.mesh];
    let tris = 0;
    const attrs = new Set();
    for (const prim of mesh.primitives || []) {
      Object.keys(prim.attributes || {}).forEach((a) => attrs.add(a));
      if (prim.indices !== undefined) {
        const acc = gltf.accessors[prim.indices];
        tris += acc.count / 3;
      } else if (prim.attributes?.POSITION !== undefined) {
        const acc = gltf.accessors[prim.attributes.POSITION];
        tris += acc.count / 3;
      }
    }
    totalTris += tris;
    meshReports.push({
      name: node.name || mesh.name,
      tris: Math.round(tris),
      translation: node.translation ? node.translation.map((v) => Number(v.toFixed(3))) : [0, 0, 0],
      attributes: Array.from(attrs),
    });
  }

  return {
    file: relPath,
    bytes: buf.length,
    totalTris: Math.round(totalTris),
    nodeNames,
    meshReports,
  };
}

async function main() {
  console.log('=== DOCS ===');
  for (const name of ['acoustics-facts.md', 'palette.json']) {
    const p = path.join(ROOT, 'docs', name);
    const st = await fs.stat(p);
    console.log(`  docs/${name.padEnd(22)} ${st.size.toLocaleString()} bytes (${(st.size / 1024).toFixed(2)} KB)`);
  }

  console.log('\n=== MODELS (GLB) ===');
  let combinedGlbBytes = 0;
  let combinedTris = 0;
  for (const rel of ['public/models/ossicles_rig.glb', 'public/models/cochlea_cutaway.glb']) {
    const info = await inspectGlb(rel);
    combinedGlbBytes += info.bytes;
    combinedTris += info.totalTris;
    console.log(`\n  ${info.file}: ${(info.bytes / 1024).toFixed(1)} KB (${info.bytes.toLocaleString()} bytes), ${info.totalTris.toLocaleString()} tris`);
    for (const m of info.meshReports) {
      console.log(`    - ${m.name.padEnd(18)} tris=${String(m.tris).padStart(6)}  pivot=${JSON.stringify(m.translation)}  attrs=[${m.attributes.join(',')}]`);
    }
  }
  console.log(`\n  COMBINED GLB SIZE: ${(combinedGlbBytes / (1024 * 1024)).toFixed(3)} MB (${combinedGlbBytes.toLocaleString()} bytes) [budget < 2.50 MB]`);
  console.log(`  COMBINED TRIANGLES: ${combinedTris.toLocaleString()} [budget < 45,000]`);

  console.log('\n=== LAYERS (WebP) ===');
  const layersDir = path.join(ROOT, 'public', 'layers');
  const files = (await fs.readdir(layersDir)).filter((f) => f.endsWith('.webp')).sort();
  let combinedLayerBytes = 0;
  for (const f of files) {
    const p = path.join(layersDir, f);
    const st = await fs.stat(p);
    combinedLayerBytes += st.size;
    const meta = await sharp(p).metadata();
    let transStr = 'opaque';
    if (meta.hasAlpha) {
      const { data, info } = await sharp(p).raw().toBuffer({ resolveWithObject: true });
      let z = 0;
      const tot = info.width * info.height;
      for (let i = 0; i < tot; i++) if (data[i * info.channels + 3] <= 3) z++;
      transStr = `alpha (${((100 * z) / tot).toFixed(1)}% transparent)`;
    }
    console.log(
      `  public/layers/${f.padEnd(32)} ${meta.width}x${meta.height} ch=${meta.channels} ${(st.size / 1024).toFixed(1).padStart(6)} KB  ${transStr}`
    );
  }
  console.log(`\n  COMBINED LAYERS SIZE: ${(combinedLayerBytes / (1024 * 1024)).toFixed(3)} MB (${combinedLayerBytes.toLocaleString()} bytes) [budget < 4.00 MB]`);

  if (combinedTris >= 45000) throw new Error(`Triangle budget exceeded: ${combinedTris}`);
  if (combinedGlbBytes >= 2.5 * 1024 * 1024) throw new Error(`GLB size budget exceeded: ${combinedGlbBytes}`);
  if (combinedLayerBytes >= 4.0 * 1024 * 1024) throw new Error(`Layer size budget exceeded: ${combinedLayerBytes}`);
  console.log('\nALL PHASE 1 BUDGET CHECKS PASSED.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
