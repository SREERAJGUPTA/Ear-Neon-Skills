import { HearingMode, PresetId, clamp } from '../data/acoustics';

interface AudioState {
  frequency: number;
  intensityDb: number;
  muted: boolean;
  mode: HearingMode;
  preset: PresetId;
}

/**
 * Click-free Web Audio synthesizer modeling the 5 Acoustic Lab sound presets
 * and real-time conductive / high-frequency sensorineural hearing loss filters.
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private modeGain: GainNode | null = null;
  private filterA: BiquadFilterNode | null = null;
  private filterB: BiquadFilterNode | null = null;
  private sourceBus: GainNode | null = null;

  private activePresetNodes: AudioNode[] = [];
  private mainOsc: OscillatorNode | null = null;
  private subOsc: OscillatorNode | null = null;
  private lfoOsc: OscillatorNode | null = null;
  private drumTimer: number | null = null;
  private currentPreset: PresetId | null = null;
  private state: AudioState = {
    frequency: 1000,
    intensityDb: 65,
    muted: true,
    mode: 'normal',
    preset: 'sine',
  };

  public ensureInitialized(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    this.ctx = ctx;

    const sourceBus = ctx.createGain();
    sourceBus.gain.value = 1;

    const filterA = ctx.createBiquadFilter();
    filterA.type = 'lowpass';
    filterA.frequency.value = 22000;
    filterA.Q.value = 0.707;

    const filterB = ctx.createBiquadFilter();
    filterB.type = 'lowpass';
    filterB.frequency.value = 22000;
    filterB.Q.value = 0.707;

    const modeGain = ctx.createGain();
    modeGain.gain.value = 1;

    const masterGain = ctx.createGain();
    masterGain.gain.value = 0;

    // Gentle safety limiter so high dB slider values stay comfortable on headphones
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -12;
    limiter.knee.value = 18;
    limiter.ratio.value = 8;
    limiter.attack.value = 0.004;
    limiter.release.value = 0.14;

    sourceBus.connect(filterA);
    filterA.connect(filterB);
    filterB.connect(modeGain);
    modeGain.connect(masterGain);
    masterGain.connect(limiter);
    limiter.connect(ctx.destination);

    this.sourceBus = sourceBus;
    this.filterA = filterA;
    this.filterB = filterB;
    this.modeGain = modeGain;
    this.masterGain = masterGain;

    this.rebuildPresetGraph(this.state.preset);
    this.applyParameters();
  }

  public update(next: AudioState): void {
    const presetChanged = next.preset !== this.state.preset;
    this.state = { ...next };

    if (!next.muted && !this.ctx) {
      this.ensureInitialized();
      return;
    }
    if (!this.ctx) return;

    if (next.muted === false && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }

    if (presetChanged) {
      this.rebuildPresetGraph(next.preset);
    }
    this.applyParameters();
  }

  private clearPresetGraph(): void {
    if (this.drumTimer !== null) {
      window.clearInterval(this.drumTimer);
      this.drumTimer = null;
    }
    for (const osc of [this.mainOsc, this.subOsc, this.lfoOsc]) {
      if (osc) {
        try {
          osc.stop();
        } catch {
          // ignore already stopped
        }
      }
    }
    this.mainOsc = null;
    this.subOsc = null;
    this.lfoOsc = null;
    for (const n of this.activePresetNodes) {
      try {
        n.disconnect();
      } catch {
        // ignore
      }
    }
    this.activePresetNodes = [];
  }

  private rebuildPresetGraph(preset: PresetId): void {
    if (!this.ctx || !this.sourceBus) return;
    if (this.currentPreset === preset && this.activePresetNodes.length > 0) return;

    this.clearPresetGraph();
    this.currentPreset = preset;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const freq = clamp(this.state.frequency, 20, 20000);

    if (preset === 'sine') {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);
      osc.connect(this.sourceBus);
      osc.start();
      this.mainOsc = osc;
      this.activePresetNodes = [osc];
      return;
    }

    if (preset === 'violin') {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, now);

      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(5.4, now);
      const lfoDepth = ctx.createGain();
      lfoDepth.gain.setValueAtTime(Math.max(2, freq * 0.012), now);
      lfo.connect(lfoDepth);
      lfoDepth.connect(osc.frequency);

      const body = ctx.createBiquadFilter();
      body.type = 'bandpass';
      body.frequency.setValueAtTime(clamp(freq * 1.6, 260, 4800), now);
      body.Q.value = 0.85;

      const dry = ctx.createGain();
      dry.gain.value = 0.42;
      const wet = ctx.createGain();
      wet.gain.value = 0.58;

      osc.connect(dry);
      osc.connect(body);
      body.connect(wet);
      dry.connect(this.sourceBus);
      wet.connect(this.sourceBus);

      osc.start();
      lfo.start();
      this.mainOsc = osc;
      this.lfoOsc = lfo;
      this.activePresetNodes = [osc, lfo, lfoDepth, body, dry, wet];
      return;
    }

    if (preset === 'voice') {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(clamp(freq, 80, 1200), now);

      const formants = [
        { f: 520, q: 4.5, g: 0.65 },
        { f: 1480, q: 5.5, g: 0.42 },
        { f: 2450, q: 6.0, g: 0.24 },
      ];
      const nodes: AudioNode[] = [osc];
      for (const spec of formants) {
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(spec.f, now);
        bp.Q.value = spec.q;
        const g = ctx.createGain();
        g.gain.value = spec.g;
        osc.connect(bp);
        bp.connect(g);
        g.connect(this.sourceBus);
        nodes.push(bp, g);
      }

      const lfo = ctx.createOscillator();
      lfo.frequency.value = 4.6;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = clamp(freq * 0.015, 1.5, 12);
      lfo.connect(lfoGain);
      lfoGain.connect(osc.frequency);

      osc.start();
      lfo.start();
      this.mainOsc = osc;
      this.lfoOsc = lfo;
      this.activePresetNodes = [...nodes, lfo, lfoGain];
      return;
    }

    if (preset === 'drum') {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.001, now);
      osc.frequency.setValueAtTime(clamp(freq, 35, 220), now);
      osc.connect(env);
      env.connect(this.sourceBus);
      osc.start();

      const triggerHit = () => {
        if (!this.ctx || this.state.muted) return;
        const t = this.ctx.currentTime;
        const baseF = clamp(this.state.frequency, 35, 220);
        osc.frequency.cancelScheduledValues(t);
        osc.frequency.setValueAtTime(baseF * 1.9, t);
        osc.frequency.exponentialRampToValueAtTime(baseF, t + 0.11);
        env.gain.cancelScheduledValues(t);
        env.gain.setValueAtTime(0.001, t);
        env.gain.linearRampToValueAtTime(1.0, t + 0.008);
        env.gain.exponentialRampToValueAtTime(0.001, t + 0.56);
      };

      triggerHit();
      this.drumTimer = window.setInterval(triggerHit, 870);
      this.mainOsc = osc;
      this.activePresetNodes = [osc, env];
      return;
    }

    // Mosquito 16 kHz (or tracked slider freq) with faint 2nd harmonic + gentle wing flutter
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);

    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(Math.min(19800, freq * 1.03), now);
    const subGain = ctx.createGain();
    subGain.gain.value = 0.22;

    const flutter = ctx.createOscillator();
    flutter.type = 'sine';
    flutter.frequency.value = 17;
    const flutterDepth = ctx.createGain();
    flutterDepth.gain.value = 0.16;
    const ampMod = ctx.createGain();
    ampMod.gain.value = 0.82;
    flutter.connect(flutterDepth);
    flutterDepth.connect(ampMod.gain);

    osc.connect(ampMod);
    sub.connect(subGain);
    subGain.connect(ampMod);
    ampMod.connect(this.sourceBus);

    osc.start();
    sub.start();
    flutter.start();
    this.mainOsc = osc;
    this.subOsc = sub;
    this.lfoOsc = flutter;
    this.activePresetNodes = [osc, sub, subGain, flutter, flutterDepth, ampMod];
  }

  private applyParameters(): void {
    if (!this.ctx || !this.masterGain || !this.modeGain || !this.filterA || !this.filterB) return;
    const now = this.ctx.currentTime;
    const tc = 0.025;
    const freq = clamp(this.state.frequency, 20, 20000);

    if (this.mainOsc && this.state.preset !== 'drum') {
      this.mainOsc.frequency.setTargetAtTime(freq, now, tc);
    }
    if (this.subOsc) {
      this.subOsc.frequency.setTargetAtTime(Math.min(19800, freq * 1.03), now, tc);
    }

    // Hearing mode acoustic simulation
    if (this.state.mode === 'normal') {
      this.filterA.frequency.setTargetAtTime(22000, now, tc);
      this.filterB.frequency.setTargetAtTime(22000, now, tc);
      this.modeGain.gain.setTargetAtTime(1.0, now, tc);
    } else if (this.state.mode === 'conductive') {
      // Stiffened ossicles / effusion: broad attenuation (~-16 dB) + mild damping
      this.filterA.frequency.setTargetAtTime(4200, now, tc);
      this.filterB.frequency.setTargetAtTime(8500, now, tc);
      this.modeGain.gain.setTargetAtTime(0.16, now, tc);
    } else {
      // High-frequency sensorineural loss: steep 24 dB/oct lowpass above ~1.75 kHz
      this.filterA.frequency.setTargetAtTime(1750, now, tc);
      this.filterB.frequency.setTargetAtTime(1750, now, tc);
      this.modeGain.gain.setTargetAtTime(0.92, now, tc);
    }

    // Map 20 - 120 dB slider to safe perceptual headphone volume (0.008 - 0.25)
    const norm = clamp((this.state.intensityDb - 20) / 100, 0, 1);
    const linearVol = this.state.muted ? 0 : 0.008 + Math.pow(norm, 1.85) * 0.242;
    this.masterGain.gain.setTargetAtTime(linearVol, now, tc);
  }

  public dispose(): void {
    this.clearPresetGraph();
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
