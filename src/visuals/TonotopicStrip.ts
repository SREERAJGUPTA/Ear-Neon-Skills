import {
  ACOUSTICS,
  GREENWOOD_LANDMARKS,
  HearingMode,
  clamp,
  formatFrequency,
  freqToGreenwoodX,
  greenwoodXToFreq,
} from '../data/acoustics';

export interface TonotopicState {
  frequency: number;
  intensityDb: number;
  mode: HearingMode;
}

/**
 * Interactive standalone subtractive SVG visualizing the unrolled 35 mm human
 * basilar membrane (narrow stiff base = 20 kHz on left -> wide flexible apex = 20 Hz on right).
 * Scrubbing/clicking directly sets the Acoustic Lab frequency.
 */
export class TonotopicStrip {
  private container: HTMLElement;
  private onFreqChange: (freqHz: number) => void;
  private wavePath: SVGPathElement;
  private markerLine: SVGLineElement;
  private markerDot: SVGCircleElement;
  private markerLabel: SVGTextElement;
  private damageRect: SVGRectElement;
  private damageLabel: SVGTextElement;
  private summaryEl: HTMLElement;
  private svgEl: SVGSVGElement;

  private readonly vbW = 920;
  private readonly vbH = 228;
  private readonly xLeft = 64;
  private readonly xRight = 856;
  private readonly yMid = 114;

  constructor(container: HTMLElement, onFreqChange: (freqHz: number) => void) {
    this.container = container;
    this.onFreqChange = onFreqChange;

    const spanW = this.xRight - this.xLeft;

    // Tapered ribbon polygon: narrow stiff base (left, 10px half-height) -> wide flexible apex (right, 44px half-height)
    const ribbonPoints = [
      `${this.xLeft},${this.yMid - 10}`,
      `${this.xRight},${this.yMid - 44}`,
      `${this.xRight},${this.yMid + 44}`,
      `${this.xLeft},${this.yMid + 10}`,
    ].join(' ');

    const ticksSvg = GREENWOOD_LANDMARKS.map(({ freq, label }) => {
      const gx = freqToGreenwoodX(freq); // 1 = base (left), 0 = apex (right)
      const px = this.xLeft + (1 - gx) * spanW;
      const halfH = 10 + (1 - gx) * 34;
      const isNotch = freq === 4000;
      const stroke = isNotch ? '#A64436' : '#C9B9A6';
      const fill = isNotch ? '#A64436' : '#4E5866';
      return `
        <line x1="${px.toFixed(1)}" y1="${(this.yMid + halfH + 4).toFixed(1)}" x2="${px.toFixed(1)}" y2="${(this.yMid + halfH + 14).toFixed(1)}" stroke="${stroke}" stroke-width="${isNotch ? 1.8 : 1.1}"/>
        <text x="${px.toFixed(1)}" y="${(this.yMid + 76).toFixed(1)}" text-anchor="middle" font-size="12.5" font-weight="${isNotch ? 600 : 500}" fill="${fill}">${label}</text>
      `;
    }).join('');

    this.container.innerHTML = `
      <div class="visual-head">
        <h3>Unrolled 35 mm basilar membrane tonotopy</h3>
        <span class="visual-readout" data-role="strip-summary">1.00 kHz at 21.0 mm from base</span>
      </div>
      <div class="svg-frame">
        <svg viewBox="0 0 ${this.vbW} ${this.vbH}" role="slider" aria-label="Basilar membrane frequency map" aria-valuemin="20" aria-valuemax="20000" aria-valuenow="1000" tabindex="0">
          <defs>
            <linearGradient id="bmGradient" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stop-color="#D97C6C" stop-opacity="0.28"/>
              <stop offset="38%" stop-color="#C99A3B" stop-opacity="0.22"/>
              <stop offset="100%" stop-color="#5A9B8E" stop-opacity="0.30"/>
            </linearGradient>
            <clipPath id="bmClip">
              <polygon points="${ribbonPoints}"/>
            </clipPath>
          </defs>

          <!-- End annotations -->
          <text x="${this.xLeft}" y="30" text-anchor="start" font-size="12.5" font-weight="600" fill="#182436">Base (0 mm): narrow, stiff, ~20 kHz</text>
          <text x="${this.xRight}" y="30" text-anchor="end" font-size="12.5" font-weight="600" fill="#182436">Apex (35 mm): wide, flexible, ~20 Hz</text>

          <!-- Membrane ribbon -->
          <polygon points="${ribbonPoints}" fill="url(#bmGradient)" stroke="#7F948D" stroke-width="1.2"/>

          <!-- High-frequency sensorineural damage overlay (toggled in SNHL mode) -->
          <rect data-role="damage-rect" x="${this.xLeft}" y="${this.yMid - 46}" width="315" height="92" clip-path="url(#bmClip)" fill="#7D4A4E" fill-opacity="0.34" visibility="hidden"/>
          <text data-role="damage-label" x="${this.xLeft}" y="82" text-anchor="start" font-size="11.5" font-weight="600" fill="#8C333B" visibility="hidden">Basal hair-cell damage zone (high frequencies)</text>

          <!-- Live traveling wave envelope -->
          <path data-role="wave-path" d="" fill="none" stroke="#182436" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>

          <!-- Active frequency marker -->
          <line data-role="marker-line" x1="400" y1="58" x2="400" y2="170" stroke="#A64436" stroke-width="1.6" stroke-dasharray="4 3"/>
          <circle data-role="marker-dot" cx="400" cy="${this.yMid}" r="5.5" fill="#D97C6C" stroke="#FAF5EC" stroke-width="2"/>
          <text data-role="marker-label" x="400" y="48" text-anchor="middle" font-size="12.5" font-weight="700" fill="#A64436">1.00 kHz</text>

          <!-- Greenwood landmark axis -->
          <line x1="${this.xLeft}" y1="${this.yMid + 58}" x2="${this.xRight}" y2="${this.yMid + 58}" stroke="#D5C8B8" stroke-width="1"/>
          ${ticksSvg}

          <text x="${(this.xLeft + spanW * 0.334).toFixed(1)}" y="212" text-anchor="middle" font-size="11.5" fill="#A64436">Classic NIHL notch site (4 kHz, 11.7 mm from base)</text>
        </svg>
      </div>
      <p class="visual-caption">Drag or click anywhere along the membrane to shift the active tone. Mapped using Greenwood (1990): f(x) = 165.4(10<sup>2.1x</sup> &minus; 0.88).</p>
    `;

    this.svgEl = this.container.querySelector('svg')!;
    this.wavePath = this.container.querySelector('[data-role="wave-path"]')!;
    this.markerLine = this.container.querySelector('[data-role="marker-line"]')!;
    this.markerDot = this.container.querySelector('[data-role="marker-dot"]')!;
    this.markerLabel = this.container.querySelector('[data-role="marker-label"]')!;
    this.damageRect = this.container.querySelector('[data-role="damage-rect"]')!;
    this.damageLabel = this.container.querySelector('[data-role="damage-label"]')!;
    this.summaryEl = this.container.querySelector('[data-role="strip-summary"]')!;

    this.bindInteraction();
  }

  private bindInteraction(): void {
    let dragging = false;

    const pickFromEvent = (ev: PointerEvent) => {
      const rect = this.svgEl.getBoundingClientRect();
      const svgX = ((ev.clientX - rect.left) / rect.width) * this.vbW;
      const fracFromBase = clamp((svgX - this.xLeft) / (this.xRight - this.xLeft), 0, 1);
      const gx = 1 - fracFromBase;
      const freq = greenwoodXToFreq(gx);
      this.onFreqChange(clamp(freq, ACOUSTICS.MIN_FREQ, ACOUSTICS.MAX_FREQ));
    };

    this.svgEl.addEventListener('pointerdown', (ev) => {
      dragging = true;
      this.svgEl.setPointerCapture(ev.pointerId);
      pickFromEvent(ev);
    });
    this.svgEl.addEventListener('pointermove', (ev) => {
      if (!dragging) return;
      pickFromEvent(ev);
    });
    this.svgEl.addEventListener('pointerup', () => {
      dragging = false;
    });
    this.svgEl.addEventListener('pointercancel', () => {
      dragging = false;
    });

    this.svgEl.addEventListener('keydown', (ev) => {
      const cur = Number(this.svgEl.getAttribute('aria-valuenow') || 1000);
      let gx = freqToGreenwoodX(cur);
      if (ev.key === 'ArrowRight' || ev.key === 'ArrowDown') {
        gx = clamp(gx - 0.03, 0, 1);
      } else if (ev.key === 'ArrowLeft' || ev.key === 'ArrowUp') {
        gx = clamp(gx + 0.03, 0, 1);
      } else {
        return;
      }
      ev.preventDefault();
      this.onFreqChange(clamp(greenwoodXToFreq(gx), 20, 20000));
    });
  }

  public update(state: TonotopicState): void {
    const gx = freqToGreenwoodX(state.frequency);
    const fracFromBase = 1 - gx;
    const spanW = this.xRight - this.xLeft;
    const px = this.xLeft + fracFromBase * spanW;
    const mmFromBase = fracFromBase * ACOUSTICS.GREENWOOD.lengthMm;
    const ampScale = clamp((state.intensityDb - 18) / 102, 0.12, 1) * (state.mode === 'conductive' ? 0.34 : 1);

    // Asymmetric von Bekesy traveling-wave envelope
    const steps = 110;
    let d = '';
    for (let i = 0; i <= steps; i++) {
      const s = i / steps; // 0 = base, 1 = apex
      const sx = this.xLeft + s * spanW;
      const delta = s - fracFromBase;
      const sigma = delta < 0 ? 0.19 : 0.062;
      let env = Math.exp(-Math.pow(delta / sigma, 2));
      if (state.mode === 'sensorineural' && s < 0.44) {
        const dmg = clamp((0.44 - s) / 0.32, 0, 1);
        env *= 1 - 0.85 * dmg;
      }
      const maxRibbonH = 8 + s * 32;
      const waveY = Math.sin(s * 32) * env * maxRibbonH * 0.92 * ampScale;
      d += i === 0 ? `M ${sx.toFixed(1)} ${(this.yMid - waveY).toFixed(1)}` : ` L ${sx.toFixed(1)} ${(this.yMid - waveY).toFixed(1)}`;
    }
    this.wavePath.setAttribute('d', d);

    this.markerLine.setAttribute('x1', px.toFixed(1));
    this.markerLine.setAttribute('x2', px.toFixed(1));
    this.markerDot.setAttribute('cx', px.toFixed(1));
    this.markerLabel.setAttribute('x', clamp(px, this.xLeft + 36, this.xRight - 36).toFixed(1));
    this.markerLabel.textContent = formatFrequency(state.frequency);

    const isSnhl = state.mode === 'sensorineural';
    this.damageRect.setAttribute('visibility', isSnhl ? 'visible' : 'hidden');
    this.damageLabel.setAttribute('visibility', isSnhl ? 'visible' : 'hidden');

    this.svgEl.setAttribute('aria-valuenow', String(Math.round(state.frequency)));
    this.summaryEl.textContent = `${formatFrequency(state.frequency)} at ${mmFromBase.toFixed(1)} mm from base`;
  }
}
