/**
 * Zero-cost local 4K (3840x2160) parallax WebP pipeline using sharp.
 * Combines assets/source/ear-cutaway.png and headless Blender RGBA renders
 * into 7 crisp WebP depth plates inside public/layers/ (< 4.0 MB total).
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE_EAR = path.join(ROOT, 'assets', 'source', 'ear-cutaway.png');
const RENDERS_DIR = path.join(ROOT, 'work', 'renders');
const OUT_DIR = path.join(ROOT, 'public', 'layers');

const W = 3840;
const H = 2160;
const IVORY = { r: 253, g: 240, b: 225 }; // #FDF0E1 sampled from ear-cutaway.png
const IVORY_HEX = '#FDF0E1';

function clamp(v, lo = 0, hi = 1) {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Generates a subtle warm parchment 4K background buffer with soft radial tonal depth.
 */
function makeParchmentCanvas(width = W, height = H, warmth = 1.0) {
  const buf = Buffer.alloc(width * height * 3);
  const cx = width * 0.48;
  const cy = height * 0.46;
  const maxD = Math.hypot(width * 0.62, height * 0.62);
  for (let y = 0; y < height; y++) {
    const dy = y - cy;
    for (let x = 0; x < width; x++) {
      const dx = x - cx;
      const t = clamp(Math.hypot(dx, dy) / maxD, 0, 1);
      const vig = smoothstep(0.32, 1.0, t) * warmth;
      // Subtle paper grain
      const grain = (((x * 374761393 + y * 668265263) ^ (x * y)) & 255) / 255 - 0.5;
      const gAmt = grain * 2.2;
      const idx = (y * width + x) * 3;
      buf[idx] = Math.round(clamp(IVORY.r - vig * 9 + gAmt, 0, 255));
      buf[idx + 1] = Math.round(clamp(IVORY.g - vig * 16 + gAmt, 0, 255));
      buf[idx + 2] = Math.round(clamp(IVORY.b - vig * 24 + gAmt, 0, 255));
    }
  }
  return buf;
}

/**
 * Applies soft ivory bleed into fully transparent pixels so WebP compression
 * and linear GPU filtering never introduce dark edge halos.
 */
async function cleanTransparentRgba(srcPath, bleedRgb = [IVORY.r, IVORY.g, IVORY.b]) {
  const { data, info } = await sharp(srcPath)
    .resize(W, H, { fit: 'fill', kernel: sharp.kernel.lanczos3 })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const buf = Buffer.from(data);
  const [br, bg, bb] = bleedRgb;
  let zeroCount = 0;
  const total = info.width * info.height;
  for (let i = 0; i < total; i++) {
    const idx = i * 4;
    if (buf[idx + 3] <= 3) {
      buf[idx] = br;
      buf[idx + 1] = bg;
      buf[idx + 2] = bb;
      buf[idx + 3] = 0;
      zeroCount++;
    }
  }
  return { buf, width: info.width, height: info.height, transparentPct: (100 * zeroCount) / total };
}

/**
 * Feathers an RGB image's outer borders smoothly into #FDF0E1 using an SVG alpha mask.
 */
function makeEdgeFeatherSvg(width, height, cfg) {
  return Buffer.from(`
    <svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
      <defs>
        <linearGradient id="topFade" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="white" stop-opacity="0"/>
          <stop offset="${cfg.topPct ?? 26}%" stop-color="white" stop-opacity="1"/>
          <stop offset="${100 - (cfg.bottomPct ?? 6)}%" stop-color="white" stop-opacity="1"/>
          <stop offset="100%" stop-color="white" stop-opacity="${cfg.bottomMin ?? 0.35}"/>
        </linearGradient>
        <linearGradient id="sideFade" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="white" stop-opacity="${cfg.leftMin ?? 0.9}"/>
          <stop offset="${cfg.leftPct ?? 4}%" stop-color="white" stop-opacity="1"/>
          <stop offset="${100 - (cfg.rightPct ?? 14)}%" stop-color="white" stop-opacity="1"/>
          <stop offset="100%" stop-color="white" stop-opacity="0"/>
        </linearGradient>
        <mask id="mTop"><rect width="${width}" height="${height}" fill="url(#topFade)"/></mask>
        <mask id="mBoth"><rect width="${width}" height="${height}" fill="url(#sideFade)" mask="url(#mTop)"/></mask>
      </defs>
      <rect width="${width}" height="${height}" fill="white" mask="url(#mBoth)"/>
    </svg>
  `);
}

async function encodeOpaqueWebp(rawOrSharp, outPath, quality) {
  const pipe = Buffer.isBuffer(rawOrSharp)
    ? sharp(rawOrSharp, { raw: { width: W, height: H, channels: 3 } })
    : rawOrSharp;
  await pipe
    .removeAlpha()
    .webp({ quality, effort: 5, smartSubsample: true })
    .toFile(outPath);
  const st = await fs.stat(outPath);
  return st.size;
}

async function encodeRgbaWebp(rgbaBuf, outPath, quality) {
  await sharp(rgbaBuf, { raw: { width: W, height: H, channels: 4 } })
    .webp({ quality, effort: 5, alphaQuality: 96, exact: true })
    .toFile(outPath);
  const st = await fs.stat(outPath);
  return st.size;
}

async function buildAll(qOpaque = 80, qRgba = 80) {
  await fs.mkdir(OUT_DIR, { recursive: true });
  const results = [];

  // Shared subtle warm parchment backdrop
  const parchment = makeParchmentCanvas(W, H, 1.0);

  // 1. s1-scene-3840.webp — Full-bleed opening cutaway plate sitting slightly low
  //    so the upper band provides a calm ivory pocket for the Z-sandwiched cover title.
  {
    const earW = 3060;
    const earH = Math.round(earW * (1024 / 1536)); // 2040px
    const earBuf = await sharp(SOURCE_EAR)
      .resize(earW, earH, { fit: 'fill', kernel: sharp.kernel.lanczos3 })
      .sharpen({ sigma: 0.7, m1: 0.6, m2: 1.4 })
      .ensureAlpha()
      .toBuffer();

    const maskSvg = makeEdgeFeatherSvg(earW, earH, {
      topPct: 24,
      bottomPct: 5,
      bottomMin: 0.92,
      leftPct: 3,
      leftMin: 0.9,
      rightPct: 5,
    });
    const earFeathered = await sharp(earBuf)
      .composite([{ input: maskSvg, blend: 'dest-in' }])
      .png()
      .toBuffer();

    const composed = sharp(parchment, { raw: { width: W, height: H, channels: 3 } })
      .composite([
        { input: earFeathered, left: Math.round((W - earW) * 0.44), top: H - earH + 10 },
      ]);

    const out = path.join(OUT_DIR, 's1-scene-3840.webp');
    const bytes = await encodeOpaqueWebp(composed, out, qOpaque);
    results.push({ file: 's1-scene-3840.webp', mode: 'opaque', bytes, transparentPct: 0 });
  }

  // 2. s1-mid-ossicles-3840.webp — Transparent RGBA midground ossicles
  {
    const { buf, transparentPct } = await cleanTransparentRgba(path.join(RENDERS_DIR, 's1_mid_ossicles.png'));
    const out = path.join(OUT_DIR, 's1-mid-ossicles-3840.webp');
    const bytes = await encodeRgbaWebp(buf, out, qRgba);
    results.push({ file: 's1-mid-ossicles-3840.webp', mode: 'rgba', bytes, transparentPct });
  }

  // 3. s1-near-cochlea-3840.webp — Transparent RGBA foreground cochlea
  {
    const { buf, transparentPct } = await cleanTransparentRgba(path.join(RENDERS_DIR, 's1_near_cochlea.png'));
    const out = path.join(OUT_DIR, 's1-near-cochlea-3840.webp');
    const bytes = await encodeRgbaWebp(buf, out, qRgba);
    results.push({ file: 's1-near-cochlea-3840.webp', mode: 'rgba', bytes, transparentPct });
  }

  // 4. s2-canal-backdrop-3840.webp — Macro outer ear pinna & ear canal on left,
  //    open calm ivory copy pocket on the right (~48% uncluttered).
  {
    const cropW = 890;
    const cropH = 880;
    const targetH = H;
    const targetW = Math.round(targetH * (cropW / cropH)); // ~2185
    const canalMacro = await sharp(SOURCE_EAR)
      .extract({ left: 0, top: 60, width: cropW, height: cropH })
      .resize(targetW, targetH, { fit: 'fill', kernel: sharp.kernel.lanczos3 })
      .sharpen({ sigma: 0.7, m1: 0.6, m2: 1.5 })
      .ensureAlpha()
      .toBuffer();

    const maskSvg = Buffer.from(`
      <svg xmlns="http://www.w3.org/2000/svg" width="${targetW}" height="${targetH}">
        <defs>
          <linearGradient id="fadeR" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stop-color="white" stop-opacity="1"/>
            <stop offset="68%" stop-color="white" stop-opacity="1"/>
            <stop offset="96%" stop-color="white" stop-opacity="0"/>
            <stop offset="100%" stop-color="white" stop-opacity="0"/>
          </linearGradient>
        </defs>
        <rect width="${targetW}" height="${targetH}" fill="url(#fadeR)"/>
      </svg>
    `);
    const macroFeathered = await sharp(canalMacro)
      .composite([{ input: maskSvg, blend: 'dest-in' }])
      .png()
      .toBuffer();

    const composed = sharp(parchment, { raw: { width: W, height: H, channels: 3 } })
      .composite([{ input: macroFeathered, left: 0, top: 0 }]);

    const out = path.join(OUT_DIR, 's2-canal-backdrop-3840.webp');
    const bytes = await encodeOpaqueWebp(composed, out, qOpaque);
    results.push({ file: 's2-canal-backdrop-3840.webp', mode: 'opaque', bytes, transparentPct: 0 });
  }

  // 5. s3-middle-ear-backdrop-3840.webp — Warm studio backdrop + ossicles hero on right
  {
    const { buf: ossRgba } = await cleanTransparentRgba(path.join(RENDERS_DIR, 's3_middle_ear_hero.png'));
    const ossPng = await sharp(ossRgba, { raw: { width: W, height: H, channels: 4 } }).png().toBuffer();

    // Soft studio radial halo behind right-side ossicles hero
    const glowSvg = Buffer.from(`
      <svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
        <defs>
          <radialGradient id="g" cx="68%" cy="50%" r="36%">
            <stop offset="0%" stop-color="#F6DFC4" stop-opacity="0.72"/>
            <stop offset="65%" stop-color="#F8E7D2" stop-opacity="0.28"/>
            <stop offset="100%" stop-color="${IVORY_HEX}" stop-opacity="0"/>
          </radialGradient>
        </defs>
        <rect width="${W}" height="${H}" fill="url(#g)"/>
      </svg>
    `);

    const composed = sharp(parchment, { raw: { width: W, height: H, channels: 3 } })
      .composite([
        { input: glowSvg, left: 0, top: 0 },
        { input: ossPng, left: 0, top: 0 },
      ]);

    const out = path.join(OUT_DIR, 's3-middle-ear-backdrop-3840.webp');
    const bytes = await encodeOpaqueWebp(composed, out, qOpaque);
    results.push({ file: 's3-middle-ear-backdrop-3840.webp', mode: 'opaque', bytes, transparentPct: 0 });
  }

  // 6. s4-cochlea-backdrop-3840.webp — Warm studio backdrop + cutaway cochlea hero on right
  {
    const { buf: cocRgba } = await cleanTransparentRgba(path.join(RENDERS_DIR, 's4_cochlea_hero.png'));
    const cocPng = await sharp(cocRgba, { raw: { width: W, height: H, channels: 4 } }).png().toBuffer();

    const glowSvg = Buffer.from(`
      <svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
        <defs>
          <radialGradient id="g" cx="69%" cy="52%" r="38%">
            <stop offset="0%" stop-color="#DCEAE4" stop-opacity="0.78"/>
            <stop offset="55%" stop-color="#EEF2EA" stop-opacity="0.32"/>
            <stop offset="100%" stop-color="${IVORY_HEX}" stop-opacity="0"/>
          </radialGradient>
        </defs>
        <rect width="${W}" height="${H}" fill="url(#g)"/>
      </svg>
    `);

    const composed = sharp(parchment, { raw: { width: W, height: H, channels: 3 } })
      .composite([
        { input: glowSvg, left: 0, top: 0 },
        { input: cocPng, left: 0, top: 0 },
      ]);

    const out = path.join(OUT_DIR, 's4-cochlea-backdrop-3840.webp');
    const bytes = await encodeOpaqueWebp(composed, out, qOpaque);
    results.push({ file: 's4-cochlea-backdrop-3840.webp', mode: 'opaque', bytes, transparentPct: 0 });
  }

  // 7. s4-near-nerve-3840.webp — Transparent RGBA near-lens golden auditory nerve
  {
    const { buf, transparentPct } = await cleanTransparentRgba(path.join(RENDERS_DIR, 's4_near_nerve.png'));
    const out = path.join(OUT_DIR, 's4-near-nerve-3840.webp');
    const bytes = await encodeRgbaWebp(buf, out, qRgba);
    results.push({ file: 's4-near-nerve-3840.webp', mode: 'rgba', bytes, transparentPct });
  }

  return results;
}

async function main() {
  const attempts = [
    [84, 84],
    [80, 80],
    [76, 76],
    [72, 72],
  ];

  let results = null;
  let totalBytes = 0;
  for (const [qo, qr] of attempts) {
    console.log(`Encoding 7 4K WebP layers (opaque q=${qo}, rgba q=${qr})...`);
    results = await buildAll(qo, qr);
    totalBytes = results.reduce((sum, r) => sum + r.bytes, 0);
    console.log(`  Combined size: ${(totalBytes / (1024 * 1024)).toFixed(2)} MB (${totalBytes} bytes)`);
    if (totalBytes <= 3.85 * 1024 * 1024) break;
  }

  console.log('\n=== public/layers/ summary ===');
  for (const r of results) {
    console.log(
      `  ${r.file.padEnd(34)} ${r.mode.padEnd(7)} ${(r.bytes / 1024).toFixed(1).padStart(7)} KB  trans=${r.transparentPct.toFixed(1)}%`
    );
  }
  console.log(`  TOTAL: ${(totalBytes / (1024 * 1024)).toFixed(2)} MB (budget < 4.00 MB)`);
  if (totalBytes >= 4.0 * 1024 * 1024) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
