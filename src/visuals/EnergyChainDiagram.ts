import { HearingMode, canalResonanceGainDb, middleEarGain } from '../data/acoustics';

/**
 * Clean subtractive SVG energy-chain diagram illustrating the 4 physical stages
 * of hearing from airborne pressure to neural action potentials.
 */
export class EnergyChainDiagram {
  private container: HTMLElement;
  private meGainEl: SVGTextElement | null = null;
  private meStatusEl: SVGTextElement | null = null;
  private cochStatusEl: SVGTextElement | null = null;
  private stage2Box: SVGRectElement | null = null;
  private stage3Box: SVGRectElement | null = null;

  constructor(container: HTMLElement) {
    this.container = container;
    this.render();
  }

  private render(): void {
    this.container.innerHTML = `
      <div class="visual-head">
        <h3>Pressure amplification and energy transduction chain</h3>
        <span class="visual-readout">Air impedance 415 Rayls &rarr; Fluid 1.48&times;10<sup>6</sup> Rayls</span>
      </div>
      <div class="svg-frame">
        <svg viewBox="0 0 920 198" role="img" aria-label="Energy transduction flow from acoustic wave to neural impulse">
          <!-- Stage 1 -->
          <rect x="16" y="34" width="192" height="114" rx="10" fill="none" stroke="#CBBCA9" stroke-width="1.2"/>
          <text x="32" y="60" font-size="13.5" font-weight="600" fill="#182436">Acoustic wave in air</text>
          <text x="32" y="83" font-size="12" fill="#4E5866">Pinna + ~2.5 cm ear canal</text>
          <text x="32" y="106" font-size="13" font-weight="600" fill="#2B6459" data-role="canal-boost">+10 to 15 dB near 3 kHz</text>
          <text x="32" y="128" font-size="11.5" fill="#635047">Quarter-wave resonance</text>

          <!-- Arrow 1 -->
          <line x1="214" y1="91" x2="244" y2="91" stroke="#8C7E6E" stroke-width="1.4"/>
          <polygon points="244,86 254,91 244,96" fill="#8C7E6E"/>

          <!-- Stage 2 -->
          <rect data-role="stage2-box" x="256" y="34" width="198" height="114" rx="10" fill="none" stroke="#5A9B8E" stroke-width="1.5"/>
          <text x="272" y="60" font-size="13.5" font-weight="600" fill="#182436">Mechanical vibration</text>
          <text x="272" y="83" font-size="12" fill="#4E5866">Area 17.2:1 &times; lever 1.3:1</text>
          <text x="272" y="106" font-size="13" font-weight="600" fill="#2B6459" data-role="me-gain">22.3&times; pressure (+26.9 dB)</text>
          <text x="272" y="128" font-size="11.5" fill="#635047" data-role="me-status">Matches air to cochlear fluid</text>

          <!-- Arrow 2 -->
          <line x1="460" y1="91" x2="490" y2="91" stroke="#8C7E6E" stroke-width="1.4"/>
          <polygon points="490,86 500,91 490,96" fill="#8C7E6E"/>

          <!-- Stage 3 -->
          <rect data-role="stage3-box" x="502" y="34" width="198" height="114" rx="10" fill="none" stroke="#CBBCA9" stroke-width="1.2"/>
          <text x="518" y="60" font-size="13.5" font-weight="600" fill="#182436">Fluid traveling wave</text>
          <text x="518" y="83" font-size="12" fill="#4E5866">35 mm spiral partition</text>
          <text x="518" y="106" font-size="13" font-weight="600" fill="#2B6459">+40 to 60 dB active gain</text>
          <text x="518" y="128" font-size="11.5" fill="#635047" data-role="coch-status">~12,000 prestin OHCs sharpen</text>

          <!-- Arrow 3 -->
          <line x1="706" y1="91" x2="736" y2="91" stroke="#8C7E6E" stroke-width="1.4"/>
          <polygon points="736,86 746,91 736,96" fill="#8C7E6E"/>

          <!-- Stage 4 -->
          <rect x="748" y="34" width="156" height="114" rx="10" fill="none" stroke="#C99A3B" stroke-width="1.3"/>
          <text x="764" y="60" font-size="13.5" font-weight="600" fill="#182436">Neural impulse</text>
          <text x="764" y="83" font-size="12" fill="#4E5866">~3,500 inner hair cells</text>
          <text x="764" y="106" font-size="13" font-weight="600" fill="#845C12">+80 mV K&#8314; drive</text>
          <text x="764" y="128" font-size="11.5" fill="#635047">CN VIII to brainstem</text>

          <!-- Baseline physics footnote -->
          <text x="16" y="178" font-size="11.5" fill="#635047">Without the middle ear, a direct air-to-water boundary reflects 99.9% of acoustic energy (-29.5 dB transmission loss).</text>
        </svg>
      </div>
    `;

    this.meGainEl = this.container.querySelector('[data-role="me-gain"]');
    this.meStatusEl = this.container.querySelector('[data-role="me-status"]');
    this.cochStatusEl = this.container.querySelector('[data-role="coch-status"]');
    this.stage2Box = this.container.querySelector('[data-role="stage2-box"]');
    this.stage3Box = this.container.querySelector('[data-role="stage3-box"]');
  }

  public update(mode: HearingMode, freqHz: number): void {
    const me = middleEarGain(mode);
    const boost = canalResonanceGainDb(freqHz);
    const canalEl = this.container.querySelector('[data-role="canal-boost"]');
    if (canalEl) {
      canalEl.textContent = `+${boost.toFixed(1)} dB at current tone`;
    }

    if (this.meGainEl && this.meStatusEl && this.stage2Box) {
      this.meGainEl.textContent = `${me.ratio.toFixed(1)}x pressure (+${me.db.toFixed(1)} dB)`;
      if (mode === 'conductive') {
        this.meGainEl.setAttribute('fill', '#A64436');
        this.meStatusEl.textContent = 'Bottleneck: stiffened ossicles';
        this.stage2Box.setAttribute('stroke', '#D97C6C');
        this.stage2Box.setAttribute('stroke-width', '2.1');
      } else {
        this.meGainEl.setAttribute('fill', '#2B6459');
        this.meStatusEl.textContent = 'Matches air to cochlear fluid';
        this.stage2Box.setAttribute('stroke', '#5A9B8E');
        this.stage2Box.setAttribute('stroke-width', '1.4');
      }
    }

    if (this.cochStatusEl && this.stage3Box) {
      if (mode === 'sensorineural') {
        this.cochStatusEl.textContent = 'Bottleneck: basal OHC loss';
        this.cochStatusEl.setAttribute('fill', '#A64436');
        this.stage3Box.setAttribute('stroke', '#D97C6C');
        this.stage3Box.setAttribute('stroke-width', '2.1');
      } else {
        this.cochStatusEl.textContent = '~12,000 prestin OHCs sharpen';
        this.cochStatusEl.setAttribute('fill', '#635047');
        this.stage3Box.setAttribute('stroke', '#CBBCA9');
        this.stage3Box.setAttribute('stroke-width', '1.2');
      }
    }
  }
}
