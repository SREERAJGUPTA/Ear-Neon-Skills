/**
 * Automated Playwright visual, functional, performance & WCAG 2.1 pixel-contrast QA
 * for Auris Atelier. Runs against the local Vite preview server.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import sharp from 'sharp';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = path.join(ROOT, 'qa-captures');
const BASE_URL = process.env.QA_URL || 'http://127.0.0.1:4173';

const LIN_LUT = Float64Array.from({ length: 256 }, (_, i) => {
  const c = i / 255;
  return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
});

const rgbLuma = (r, g, b) => 0.2126 * LIN_LUT[r] + 0.7152 * LIN_LUT[g] + 0.0722 * LIN_LUT[b];
const wcagRatio = (l1, l2) => (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);

function parseRgb(str) {
  const m = /rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i.exec(str || '');
  if (!m) return [24, 36, 54];
  return [Math.round(Number(m[1])), Math.round(Number(m[2])), Math.round(Number(m[3]))];
}

async function auditContrastOnScreenshot(pngPath, boxes) {
  const { data, info } = await sharp(pngPath).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  const failures = [];
  const passes = [];

  for (const box of boxes) {
    const x0 = Math.max(0, Math.floor(box.x0));
    const y0 = Math.max(0, Math.floor(box.y0));
    const x1 = Math.min(width - 1, Math.ceil(box.x1));
    const y1 = Math.min(height - 1, Math.ceil(box.y1));
    if (x1 - x0 < 6 || y1 - y0 < 6) continue;

    const fgLuma = rgbLuma(box.fg[0], box.fg[1], box.fg[2]);
    let medBg;
    if (box.bg && box.bg[3] >= 0.85) {
      medBg = rgbLuma(box.bg[0], box.bg[1], box.bg[2]);
    } else {
      // Sample background pixels along outer perimeter border (avoids glyph ink)
      const lumas = [];
      const pad = 4;
      const sx0 = Math.max(0, x0 - pad);
      const sx1 = Math.min(width - 1, x1 + pad);
      const sy0 = Math.max(0, y0 - pad);
      const sy1 = Math.min(height - 1, y1 + pad);

      for (let x = sx0; x <= sx1; x += 4) {
        for (const y of [sy0, sy1]) {
          const i = (y * width + x) * 4;
          lumas.push(rgbLuma(data[i], data[i + 1], data[i + 2]));
        }
      }
      for (let y = sy0; y <= sy1; y += 4) {
        for (const x of [sx0, sx1]) {
          const i = (y * width + x) * 4;
          lumas.push(rgbLuma(data[i], data[i + 1], data[i + 2]));
        }
      }
      if (lumas.length === 0) continue;
      lumas.sort((a, b) => a - b);
      medBg = lumas[Math.floor(lumas.length / 2)];
    }
    const ratio = wcagRatio(fgLuma, medBg);
    const isLarge = box.fontSize >= 24 || (box.fontSize >= 18.66 && box.fontWeight >= 700);
    const minRatio = isLarge ? 3.0 : 4.5;

    if (ratio < minRatio) {
      failures.push({ label: box.label, ratio: Number(ratio.toFixed(2)), minRatio, isLarge });
    } else {
      passes.push({ label: box.label, ratio: Number(ratio.toFixed(2)) });
    }
  }
  return { passes, failures };
}

async function extractTextBoxes(page) {
  return page.evaluate(() => {
    const out = [];
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const els = document.querySelectorAll('h1, h2, h3, p, a, button, .beat-metric, .safety-line, .readout-item strong');
    for (const el of els) {
      if (el.closest('[hidden]') || el.closest('.is-hidden') || el.closest('.hotspot-pin')) continue;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.65) continue;
      // Check ancestor opacity/visibility
      let anc = el.parentElement;
      let skip = false;
      while (anc) {
        const acs = getComputedStyle(anc);
        if (acs.display === 'none' || acs.visibility === 'hidden' || parseFloat(acs.opacity) < 0.65) {
          skip = true;
          break;
        }
        anc = anc.parentElement;
      }
      if (skip) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 12 || r.height < 10 || r.bottom <= 4 || r.top >= vh - 4 || r.right <= 4 || r.left >= vw - 4) continue;
      const text = (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 42);
      if (!text) continue;
      const c = cs.color;
      const m = /rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/.exec(c);
      const fg = m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [24, 36, 54];
      const bgm = /rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\)/.exec(cs.backgroundColor);
      const bg = bgm
        ? [Number(bgm[1]), Number(bgm[2]), Number(bgm[3]), bgm[4] !== undefined ? Number(bgm[4]) : 1]
        : null;
      out.push({
        label: text,
        x0: r.left,
        y0: r.top,
        x1: r.right,
        y1: r.bottom,
        fg,
        bg,
        fontSize: parseFloat(cs.fontSize),
        fontWeight: parseInt(cs.fontWeight, 10) || 400,
      });
    }
    return out;
  });
}

async function waitScreenshotReady(page) {
  await page.waitForSelector('#screenshot-ready', { timeout: 15000 }).catch(() => {});
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve))
      )
  );
}

async function main() {
  await fs.mkdir(OUT_DIR, { recursive: true });
  const browser = await chromium.launch({
    headless: true,
    args: [
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-webgl',
      '--ignore-gpu-blocklist',
      '--no-sandbox',
    ],
  });

  const consoleErrors = [];
  const pageErrors = [];
  const failedRequests = [];
  const contrastFailures = [];

  try {
    // ------------------------------------------------------------------
    // Desktop 1440 x 900
    // ------------------------------------------------------------------
    const deskCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    const page = await deskCtx.newPage();
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const txt = msg.text();
        if (txt.includes('ERR_NAME_NOT_RESOLVED')) return; // offline sandbox blocking Google Fonts
        consoleErrors.push(txt);
      }
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('response', (res) => {
      if (res.status() >= 400 && !res.url().includes('fonts.googleapis') && !res.url().includes('fonts.gstatic')) {
        failedRequests.push(`${res.status()} ${res.url()}`);
      }
    });

    const storyStops = [
      { p: '0.00', file: 'desktop_p0_00.png' },
      { p: '0.24', file: 'desktop_p0_24_act1.png' },
      { p: '0.46', file: 'desktop_p0_46_act2.png' },
      { p: '0.68', file: 'desktop_p0_68_act3.png' },
      { p: '0.92', file: 'desktop_p0_92_act4.png' },
    ];

    for (const stop of storyStops) {
      await page.goto(`${BASE_URL}/?screenshot=1&p=${stop.p}`, { waitUntil: 'domcontentloaded' });
      await waitScreenshotReady(page);
      const outPath = path.join(OUT_DIR, stop.file);
      await page.screenshot({ path: outPath });
      const boxes = await extractTextBoxes(page);
      const { passes, failures } = await auditContrastOnScreenshot(outPath, boxes);
      console.log(`[1440x900 ${stop.file}] contrast: ${passes.length} pass, ${failures.length} fail`);
      for (const f of failures) {
        contrastFailures.push(`${stop.file}: "${f.label}" ratio=${f.ratio} < ${f.minRatio}`);
      }
    }

    // Check broken images & horizontal overflow on desktop
    const desktopCheck = await page.evaluate(() => {
      const broken = Array.from(document.querySelectorAll('img'))
        .filter((img) => !img.complete || img.naturalWidth === 0)
        .map((img) => img.getAttribute('src'));
      return {
        brokenImages: broken,
        overflowX: document.documentElement.scrollWidth > window.innerWidth,
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      };
    });
    console.log('[1440x900 DOM]', desktopCheck);

    // Acoustic Lab interactive check (load normally without forced ?p)
    await page.goto(`${BASE_URL}/#acoustic-lab`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#lab-loading.is-done', { timeout: 20000 });
    await page.evaluate(() => document.getElementById('acoustic-lab')?.scrollIntoView({ behavior: 'instant' }));
    await page.waitForTimeout(900);
    await page.screenshot({ path: path.join(OUT_DIR, 'desktop_lab_default.png') });

    // Interact: switch to Sensorineural loss, Mosquito 16 kHz, focus Cochlea hotspot, open Perf popover
    await page.selectOption('#preset-select', 'mosquito');
    await page.click('.seg-btn[data-mode="sensorineural"]');
    await page.click('[data-focus-hotspot="cochlea"]');
    await page.click('#perf-toggle');
    await page.waitForTimeout(900);
    const labState = await page.evaluate(() => ({
      freq: document.getElementById('freq-output')?.textContent,
      gain: document.getElementById('readout-gain')?.textContent,
      hotspotTitle: document.getElementById('hotspot-title')?.textContent,
      hotspotVisible: !document.getElementById('hotspot-card')?.hasAttribute('hidden'),
      perfVisible: !document.getElementById('perf-popover')?.hasAttribute('hidden'),
      perfFps: document.getElementById('perf-fps')?.textContent,
      perfState: document.getElementById('perf-state')?.textContent,
    }));
    console.log('[1440x900 Lab interactive]', labState);
    await page.screenshot({ path: path.join(OUT_DIR, 'desktop_lab_interactive.png') });

    // Verify IntersectionObserver pauses 3D loop when scrolled back to top
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(450);
    const pausedState = await page.textContent('#perf-state');
    console.log('[Off-screen WebGL pause check]', pausedState);

    // Diagrams & tables
    await page.evaluate(() => document.getElementById('scientific-diagrams')?.scrollIntoView({ behavior: 'instant' }));
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(OUT_DIR, 'desktop_diagrams.png'), fullPage: false });
    await page.evaluate(() => document.getElementById('energy-chain')?.scrollIntoView({ behavior: 'instant' }));
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT_DIR, 'desktop_energy_and_tables.png'), fullPage: false });

    // Reduced motion check
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`${BASE_URL}/?screenshot=1&reducedMotion=1&p=0.46`, { waitUntil: 'domcontentloaded' });
    await waitScreenshotReady(page);
    await page.screenshot({ path: path.join(OUT_DIR, 'desktop_reduced_motion.png') });

    await deskCtx.close();

    // ------------------------------------------------------------------
    // Mobile 390 x 844
    // ------------------------------------------------------------------
    const mobCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    const mPage = await mobCtx.newPage();
    mPage.on('console', (msg) => {
      if (msg.type() === 'error') {
        const txt = msg.text();
        if (txt.includes('ERR_NAME_NOT_RESOLVED')) return;
        consoleErrors.push(`[mobile] ${txt}`);
      }
    });
    mPage.on('pageerror', (err) => pageErrors.push(`[mobile] ${err.message}`));

    await mPage.goto(`${BASE_URL}/?screenshot=1&p=0.00`, { waitUntil: 'domcontentloaded' });
    await waitScreenshotReady(mPage);
    await mPage.screenshot({ path: path.join(OUT_DIR, 'mobile_p0_00.png') });

    await mPage.goto(`${BASE_URL}/?screenshot=1&p=0.46`, { waitUntil: 'domcontentloaded' });
    await waitScreenshotReady(mPage);
    await mPage.screenshot({ path: path.join(OUT_DIR, 'mobile_p0_46_act2.png') });

    await mPage.goto(`${BASE_URL}/#acoustic-lab`, { waitUntil: 'domcontentloaded' });
    await mPage.waitForSelector('#lab-loading.is-done', { timeout: 20000 });
    await mPage.evaluate(() => document.getElementById('acoustic-lab')?.scrollIntoView({ behavior: 'instant' }));
    await mPage.waitForTimeout(800);
    await mPage.screenshot({ path: path.join(OUT_DIR, 'mobile_lab.png') });

    const mobileCheck = await mPage.evaluate(() => ({
      overflowX: document.documentElement.scrollWidth > window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    console.log('[390x844 DOM]', mobileCheck);
    await mobCtx.close();

    console.log('\n=== QA SUMMARY ===');
    console.log(`Console errors: ${consoleErrors.length}`);
    console.log(`Page errors:    ${pageErrors.length}`);
    console.log(`Failed reqs:    ${failedRequests.length}`);
    console.log(`Contrast fails: ${contrastFailures.length}`);
    if (consoleErrors.length) console.log('  CONSOLE:', consoleErrors);
    if (pageErrors.length) console.log('  PAGEERR:', pageErrors);
    if (failedRequests.length) console.log('  NET:', failedRequests);
    if (contrastFailures.length) console.log('  CONTRAST:', contrastFailures);

    if (
      consoleErrors.length > 0 ||
      pageErrors.length > 0 ||
      failedRequests.length > 0 ||
      desktopCheck.brokenImages.length > 0 ||
      desktopCheck.overflowX ||
      mobileCheck.overflowX ||
      contrastFailures.length > 0
    ) {
      process.exitCode = 1;
    }
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
