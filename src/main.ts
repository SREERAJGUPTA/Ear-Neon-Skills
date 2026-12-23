import './styles.css';
import {
  ACOUSTICS,
  HOTSPOTS,
  HearingMode,
  HotspotId,
  PresetId,
  SOUND_PRESETS,
  canalResonanceGainDb,
  clamp,
  formatFrequency,
  formatWavelength,
  freqToGreenwoodX,
  freqToSlider,
  getSafetyExposure,
  middleEarGain,
  sliderToFreq,
} from './data/acoustics';
import { AudioEngine } from './lab/AudioEngine';
import { EarScene, PerfMetrics } from './lab/EarScene';
import { EnergyChainDiagram } from './visuals/EnergyChainDiagram';
import { TonotopicStrip } from './visuals/TonotopicStrip';

interface AppState {
  frequency: number;
  intensityDb: number;
  preset: PresetId;
  mode: HearingMode;
  muted: boolean;
  slowMotion: boolean;
  reducedMotion: boolean;
}

const params = new URLSearchParams(window.location.search);
const reducedQuery = params.get('reducedMotion') === '1';
const screenshotMode = params.get('screenshot') === '1';
const forcedP = params.has('p') ? clamp(Number(params.get('p')), 0, 1) : null;
const sectionQuery = params.get('section');

const mediaReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const reducedMotion = reducedQuery || mediaReduced;

const state: AppState = {
  frequency: 1000,
  intensityDb: 65,
  preset: 'sine',
  mode: 'normal',
  muted: true,
  slowMotion: false,
  reducedMotion,
};

function smoothstep(a: number, b: number, x: number): number {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

function getEl<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element #${id}`);
  return el as T;
}

// ---------------------------------------------------------------------------
// 2.5D Scroll Parallax Stage (strictly transform: translate3d + opacity in rAF)
// ---------------------------------------------------------------------------
const header = getEl<HTMLElement>('site-header');
const storyTrack = getEl<HTMLElement>('story-track');
const layerS1Scene = getEl<HTMLImageElement>('layer-s1-scene');
const layerS1Mid = getEl<HTMLImageElement>('layer-s1-mid');
const layerS1Near = getEl<HTMLImageElement>('layer-s1-near');
const coverTitleWrap = getEl<HTMLElement>('cover-title-wrap');
const layerS2Scene = getEl<HTMLImageElement>('layer-s2-scene');
const layerS3Scene = getEl<HTMLImageElement>('layer-s3-scene');
const layerS4Scene = getEl<HTMLImageElement>('layer-s4-scene');
const layerS4Near = getEl<HTMLImageElement>('layer-s4-near');
const beatAct1 = getEl<HTMLElement>('beat-act1');
const beatAct2 = getEl<HTMLElement>('beat-act2');
const beatAct3 = getEl<HTMLElement>('beat-act3');
const beatAct4 = getEl<HTMLElement>('beat-act4');
const progressFill = getEl<HTMLElement>('story-progress-fill');

let pointerX = 0;
let pointerY = 0;
let smoothPtrX = 0;
let smoothPtrY = 0;
let scrollDirty = true;
let parallaxRaf: number | null = null;

function setLayer(el: HTMLElement, opacity: number, txPct: number, tyPct: number, scale = 1): void {
  if (opacity <= 0.005) {
    el.style.opacity = '0';
    el.style.visibility = 'hidden';
    return;
  }
  el.style.visibility = 'visible';
  el.style.opacity = opacity.toFixed(3);
  el.style.transform = `translate3d(${txPct.toFixed(3)}%, ${tyPct.toFixed(3)}%, 0) scale(${scale.toFixed(4)})`;
}

function setBeat(el: HTMLElement, opacity: number, dyPx: number): void {
  if (opacity <= 0.01) {
    el.style.opacity = '0';
    el.style.visibility = 'hidden';
    el.style.pointerEvents = 'none';
    return;
  }
  el.style.visibility = 'visible';
  el.style.opacity = opacity.toFixed(3);
  el.style.pointerEvents = opacity > 0.5 ? 'auto' : 'none';
  if (window.innerWidth <= 960) {
    el.style.transform = `translate3d(0, ${dyPx.toFixed(1)}px, 0)`;
  } else {
    el.style.transform = `translate3d(0, calc(-50% + ${dyPx.toFixed(1)}px), 0)`;
  }
}

function computeProgress(): number {
  if (forcedP !== null) return forcedP;
  const maxScroll = Math.max(1, storyTrack.offsetHeight - window.innerHeight);
  const scrolled = -storyTrack.getBoundingClientRect().top;
  return clamp(scrolled / maxScroll, 0, 1);
}

function renderParallax(): void {
  parallaxRaf = null;
  const p = computeProgress();
  const ptrScale = reducedMotion ? 0 : 1;
  smoothPtrX += (pointerX - smoothPtrX) * 0.12;
  smoothPtrY += (pointerY - smoothPtrY) * 0.12;
  const px = smoothPtrX * ptrScale;
  const py = smoothPtrY * ptrScale;

  progressFill.style.transform = `scaleX(${p.toFixed(4)})`;

  // Reveal minimal corner header smoothly once scrolling begins
  const pastCover = p > 0.05 || window.scrollY > window.innerHeight * 0.18;
  header.classList.toggle('is-hidden', !pastCover);
  header.toggleAttribute('inert', !pastCover);

  // Opening cover (p = 0.00 -> 0.19): keep full ear cutaway ultra-clean with subtle drift
  const coverOut = smoothstep(0.09, 0.2, p);
  const coverOp = 1 - coverOut;
  setLayer(layerS1Scene, coverOp, -px * 0.55, -py * 0.35 - p * 12, 1.0 + p * 0.18);
  setLayer(coverTitleWrap, 1 - smoothstep(0.05, 0.15, p), px * 0.3, -p * 95, 1);
  // Keep cover foreground overlays hidden so the painted ear cutaway stays single and razor-sharp
  setLayer(layerS1Mid, 0, 0, 0, 1);
  setLayer(layerS1Near, 0, 0, 0, 1);

  // Act 1: Pinna & Ear Canal (p = 0.14 -> 0.39)
  const a1In = smoothstep(0.13, 0.21, p);
  const a1Out = smoothstep(0.32, 0.4, p);
  const a1Op = a1In * (1 - a1Out);
  const a1Local = clamp((p - 0.13) / 0.27, 0, 1);
  setLayer(layerS2Scene, a1Op, -px * 0.8 + (a1Local - 0.5) * 1.8, -py * 0.5, 1.05 + a1Local * 0.04);
  setBeat(beatAct1, a1Op, reducedMotion ? 0 : (1 - a1In) * 24 - a1Out * 20);

  // Act 2: Eardrum & Ossicles (p = 0.34 -> 0.61)
  const a2In = smoothstep(0.35, 0.42, p);
  const a2Out = smoothstep(0.54, 0.62, p);
  const a2Op = a2In * (1 - a2Out);
  const a2Local = clamp((p - 0.35) / 0.27, 0, 1);
  setLayer(layerS3Scene, a2Op, -px * 0.7 - (a2Local - 0.5) * 2.2, -py * 0.45, 1.04 + a2Local * 0.06);
  setBeat(beatAct2, a2Op, reducedMotion ? 0 : (1 - a2In) * 24 - a2Out * 20);

  // Act 3 & Act 4 share cochlea scene with subtle drift keeping left copy pocket pure ivory
  const s4In = smoothstep(0.57, 0.65, p);
  const s4Local = clamp((p - 0.57) / 0.43, 0, 1);
  const toNerve = smoothstep(0.76, 0.94, p);
  setLayer(
    layerS4Scene,
    s4In,
    -px * 0.45 + toNerve * 6.0,
    -py * 0.3 - toNerve * 1.0,
    1.0 + s4Local * 0.03
  );

  // Act 3 copy
  const a3In = smoothstep(0.59, 0.66, p);
  const a3Out = smoothstep(0.76, 0.83, p);
  const a3Op = a3In * (1 - a3Out);
  setBeat(beatAct3, a3Op, reducedMotion ? 0 : (1 - a3In) * 24 - a3Out * 20);

  // Act 4 copy + near-lens auditory nerve kept cleanly off the right edge (zero text overlap)
  const a4In = smoothstep(0.81, 0.88, p);
  setLayer(layerS4Near, 0, 0, 0, 1);
  setBeat(beatAct4, a4In, reducedMotion ? 0 : (1 - a4In) * 24);

  if (Math.abs(pointerX - smoothPtrX) > 0.005 || Math.abs(pointerY - smoothPtrY) > 0.005 || scrollDirty) {
    scrollDirty = false;
    if (Math.abs(pointerX - smoothPtrX) > 0.005 || Math.abs(pointerY - smoothPtrY) > 0.005) {
      parallaxRaf = window.requestAnimationFrame(renderParallax);
    }
  }
}

function scheduleParallax(): void {
  scrollDirty = true;
  if (parallaxRaf === null) {
    parallaxRaf = window.requestAnimationFrame(renderParallax);
  }
}

window.addEventListener('scroll', scheduleParallax, { passive: true });
window.addEventListener('resize', scheduleParallax, { passive: true });

if (!reducedMotion && window.matchMedia('(pointer: fine)').matches) {
  window.addEventListener(
    'pointermove',
    (ev) => {
      pointerX = (ev.clientX / window.innerWidth) * 2 - 1;
      pointerY = (ev.clientY / window.innerHeight) * 2 - 1;
      scheduleParallax();
    },
    { passive: true }
  );
}

// Smooth back-to-top links
document.querySelectorAll<HTMLAnchorElement>('[data-jump-top]').forEach((link) => {
  link.addEventListener('click', (ev) => {
    ev.preventDefault();
    window.scrollTo({ top: 0, behavior: reducedMotion ? 'auto' : 'smooth' });
  });
});

// ---------------------------------------------------------------------------
// Perf Popover
// ---------------------------------------------------------------------------
const perfToggle = getEl<HTMLButtonElement>('perf-toggle');
const perfPopover = getEl<HTMLElement>('perf-popover');
const perfFps = getEl<HTMLElement>('perf-fps');
const perfMs = getEl<HTMLElement>('perf-ms');
const perfState = getEl<HTMLElement>('perf-state');
const perfDpr = getEl<HTMLElement>('perf-dpr');
const perfTris = getEl<HTMLElement>('perf-tris');

perfToggle.addEventListener('click', () => {
  const willOpen = perfPopover.hidden;
  perfPopover.hidden = !willOpen;
  perfToggle.setAttribute('aria-expanded', String(willOpen));
});

function updatePerfUI(metrics: PerfMetrics): void {
  perfFps.textContent = metrics.paused ? 'Paused' : `${metrics.fps} FPS`;
  perfMs.textContent = metrics.paused ? '-' : `${metrics.frameMs.toFixed(1)} ms`;
  perfState.textContent = metrics.paused ? 'Paused off-screen' : 'Active';
  perfDpr.textContent = `${metrics.pixelRatio.toFixed(1)}x`;
  if (metrics.triangles > 0) {
    perfTris.textContent = metrics.triangles.toLocaleString();
  }
}

// ---------------------------------------------------------------------------
// Acoustic Lab Controls, Audio Engine, Three.js Scene & Scientific SVG Diagrams
// ---------------------------------------------------------------------------
const freqSlider = getEl<HTMLInputElement>('freq-slider');
const freqOutput = getEl<HTMLOutputElement>('freq-output');
const dbSlider = getEl<HTMLInputElement>('db-slider');
const dbOutput = getEl<HTMLOutputElement>('db-output');
const safetyIndicator = getEl<HTMLElement>('safety-indicator');
const presetSelect = getEl<HTMLSelectElement>('preset-select');
const presetDesc = getEl<HTMLElement>('preset-desc');
const audioToggle = getEl<HTMLButtonElement>('audio-toggle');
const slowmoToggle = getEl<HTMLInputElement>('slowmo-toggle');
const modeButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('.seg-btn'));
const readoutWavelength = getEl<HTMLElement>('readout-wavelength');
const readoutCanal = getEl<HTMLElement>('readout-canal');
const readoutGain = getEl<HTMLElement>('readout-gain');
const readoutPlace = getEl<HTMLElement>('readout-place');
const labLoading = getEl<HTMLElement>('lab-loading');
const resetCameraBtn = getEl<HTMLButtonElement>('reset-camera-btn');

const hotspotCard = getEl<HTMLElement>('hotspot-card');
const hotspotTitle = getEl<HTMLElement>('hotspot-title');
const hotspotMetric = getEl<HTMLElement>('hotspot-metric');
const hotspotPhysics = getEl<HTMLElement>('hotspot-physics');
const hotspotBiology = getEl<HTMLElement>('hotspot-biology');
const hotspotClose = getEl<HTMLButtonElement>('hotspot-close');
const focusLinks = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-focus-hotspot]'));

const audio = new AudioEngine();
const tonotopicStrip = new TonotopicStrip(getEl<HTMLElement>('tonotopic-strip'), (newFreq) => {
  state.frequency = newFreq;
  syncAll();
});
const energyChain = new EnergyChainDiagram(getEl<HTMLElement>('energy-chain'));

function showHotspotCard(id: HotspotId): void {
  const spot = HOTSPOTS.find((h) => h.id === id);
  if (!spot) return;
  hotspotTitle.textContent = spot.title;
  hotspotMetric.textContent = spot.metric;
  hotspotPhysics.textContent = spot.physics;
  hotspotBiology.textContent = spot.biology;
  hotspotCard.hidden = false;
  focusLinks.forEach((b) => b.classList.toggle('is-active', b.dataset.focusHotspot === id));
}

function hideHotspotCard(): void {
  hotspotCard.hidden = true;
  focusLinks.forEach((b) => b.classList.remove('is-active'));
}

const earScene = new EarScene(
  getEl<HTMLElement>('lab-canvas-host'),
  getEl<HTMLElement>('hotspot-layer'),
  {
    frequency: state.frequency,
    intensityDb: state.intensityDb,
    mode: state.mode,
    slowMotion: state.slowMotion,
    muted: state.muted,
    reducedMotion: state.reducedMotion,
  },
  {
    onPerf: updatePerfUI,
    onHotspotSelect: (id) => showHotspotCard(id),
    onReady: () => {
      labLoading.classList.add('is-done');
    },
  }
);

function syncAll(): void {
  // Sliders & outputs
  freqSlider.value = String(Math.round(freqToSlider(state.frequency) * 1000));
  freqOutput.textContent = formatFrequency(state.frequency);
  dbSlider.value = String(Math.round(state.intensityDb));
  dbOutput.textContent = `${Math.round(state.intensityDb)} dB SPL`;

  // Safety indicator
  const safety = getSafetyExposure(state.intensityDb);
  safetyIndicator.textContent = `${safety.label} · ${safety.duration} (${safety.agencyNote})`;
  safetyIndicator.className = `safety-line safety-${safety.level}`;

  // Preset
  presetSelect.value = state.preset;
  const preset = SOUND_PRESETS.find((p) => p.id === state.preset);
  if (preset) presetDesc.textContent = preset.description;

  // Mode segmented buttons
  for (const btn of modeButtons) {
    const active = btn.dataset.mode === state.mode;
    btn.classList.toggle('is-selected', active);
    btn.setAttribute('aria-checked', String(active));
  }

  // Physics readout strip
  readoutWavelength.textContent = formatWavelength(state.frequency);
  readoutCanal.textContent = `+${canalResonanceGainDb(state.frequency).toFixed(1)} dB`;
  const gain = middleEarGain(state.mode);
  readoutGain.textContent = `${gain.ratio.toFixed(1)}x (+${gain.db.toFixed(1)} dB)`;
  const mmFromBase = (1 - freqToGreenwoodX(state.frequency)) * ACOUSTICS.GREENWOOD.lengthMm;
  readoutPlace.textContent = `${mmFromBase.toFixed(1)} mm from base`;

  // Sync audio, 3D scene, and SVG diagrams
  audio.update({
    frequency: state.frequency,
    intensityDb: state.intensityDb,
    muted: state.muted,
    mode: state.mode,
    preset: state.preset,
  });

  earScene.updateState({
    frequency: state.frequency,
    intensityDb: state.intensityDb,
    mode: state.mode,
    slowMotion: state.slowMotion,
    muted: state.muted,
    reducedMotion: state.reducedMotion,
  });

  tonotopicStrip.update({
    frequency: state.frequency,
    intensityDb: state.intensityDb,
    mode: state.mode,
  });

  energyChain.update(state.mode, state.frequency);
}

freqSlider.addEventListener('input', () => {
  state.frequency = sliderToFreq(Number(freqSlider.value) / 1000);
  syncAll();
});

dbSlider.addEventListener('input', () => {
  state.intensityDb = Number(dbSlider.value);
  syncAll();
});

presetSelect.addEventListener('change', () => {
  const id = presetSelect.value as PresetId;
  const preset = SOUND_PRESETS.find((p) => p.id === id);
  if (!preset) return;
  state.preset = id;
  state.frequency = preset.defaultFreq;
  state.intensityDb = preset.defaultDb;
  syncAll();
});

audioToggle.addEventListener('click', () => {
  state.muted = !state.muted;
  audioToggle.setAttribute('aria-pressed', String(!state.muted));
  audioToggle.textContent = state.muted ? 'Listen' : 'Mute';
  if (!state.muted) {
    audio.ensureInitialized();
  }
  syncAll();
});

slowmoToggle.addEventListener('change', () => {
  state.slowMotion = slowmoToggle.checked;
  syncAll();
});

for (const btn of modeButtons) {
  btn.addEventListener('click', () => {
    state.mode = btn.dataset.mode as HearingMode;
    syncAll();
  });
}

resetCameraBtn.addEventListener('click', () => {
  earScene.resetCamera();
  hideHotspotCard();
});

hotspotClose.addEventListener('click', () => {
  earScene.setActiveHotspot(null);
  hideHotspotCard();
});

for (const btn of focusLinks) {
  btn.addEventListener('click', () => {
    const id = btn.dataset.focusHotspot as HotspotId;
    earScene.focusHotspot(id);
    showHotspotCard(id);
  });
}

// Initial paint
syncAll();
renderParallax();

// Scroll to section or deterministic QA stop
if (sectionQuery === 'lab') {
  getEl<HTMLElement>('acoustic-lab').scrollIntoView({ behavior: 'auto' });
} else if (sectionQuery === 'diagrams') {
  getEl<HTMLElement>('scientific-diagrams').scrollIntoView({ behavior: 'auto' });
}

if (screenshotMode) {
  const waitImages = Array.from(document.querySelectorAll('img')).map((img) => {
    if (img.complete && img.naturalWidth > 0) return Promise.resolve();
    return new Promise<void>((resolve) => {
      img.addEventListener('load', () => resolve(), { once: true });
      img.addEventListener('error', () => resolve(), { once: true });
      window.setTimeout(resolve, 4000);
    });
  });

  Promise.all([document.fonts.ready, ...waitImages]).then(() => {
    renderParallax();
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        document.body.id = 'screenshot-ready';
      });
    });
  });
}
