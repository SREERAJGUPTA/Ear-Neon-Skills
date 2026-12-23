export type HearingMode = 'normal' | 'conductive' | 'sensorineural';
export type PresetId = 'sine' | 'violin' | 'voice' | 'drum' | 'mosquito';
export type HotspotId = 'canal' | 'eardrum' | 'ossicles' | 'eustachian' | 'cochlea' | 'nerve';

export const ACOUSTICS = {
  SPEED_OF_SOUND_20C: 343.2, // m/s
  SPEED_OF_SOUND_37C: 353.0, // m/s
  AIR_IMPEDANCE: 415, // MKS Rayls (Pa*s/m)
  FLUID_IMPEDANCE: 1_480_000, // MKS Rayls (Pa*s/m)
  COCHLEAR_EFFECTIVE_IMPEDANCE: 68_000, // MKS Rayls (Aibara et al. 2001)
  TM_EFFECTIVE_AREA: 55, // mm^2
  OVAL_WINDOW_AREA: 3.2, // mm^2
  OSSICULAR_LEVER: 1.3,
  MIN_FREQ: 20,
  MAX_FREQ: 20000,
  GREENWOOD: {
    A: 165.4,
    a: 2.1,
    k: 0.88,
    lengthMm: 35.0,
  },
} as const;

export function clamp(value: number, lo: number, hi: number): number {
  return value < lo ? lo : value > hi ? hi : value;
}

/** Logarithmic slider mapping t in [0, 1] -> [20, 20000] Hz */
export function sliderToFreq(t: number): number {
  const ratio = ACOUSTICS.MAX_FREQ / ACOUSTICS.MIN_FREQ;
  return ACOUSTICS.MIN_FREQ * Math.pow(ratio, clamp(t, 0, 1));
}

export function freqToSlider(freqHz: number): number {
  const clamped = clamp(freqHz, ACOUSTICS.MIN_FREQ, ACOUSTICS.MAX_FREQ);
  const ratio = ACOUSTICS.MAX_FREQ / ACOUSTICS.MIN_FREQ;
  return Math.log(clamped / ACOUSTICS.MIN_FREQ) / Math.log(ratio);
}

/**
 * Greenwood (1990) normalized human tonotopic coordinate x in [0, 1]
 * where 0.0 is apex (~20 Hz) and 1.0 is base (~20 kHz).
 */
export function freqToGreenwoodX(freqHz: number): number {
  const { A, a, k } = ACOUSTICS.GREENWOOD;
  const x = Math.log10(clamp(freqHz, 20, 20500) / A + k) / a;
  return clamp(x, 0, 1);
}

export function greenwoodXToFreq(x: number): number {
  const { A, a, k } = ACOUSTICS.GREENWOOD;
  return A * (Math.pow(10, a * clamp(x, 0, 1)) - k);
}

export function wavelengthMeters(freqHz: number): number {
  return ACOUSTICS.SPEED_OF_SOUND_20C / Math.max(freqHz, 1);
}

export function formatFrequency(freqHz: number): string {
  if (freqHz >= 1000) {
    const khz = freqHz / 1000;
    return `${khz >= 10 ? khz.toFixed(1) : khz.toFixed(2)} kHz`;
  }
  return `${Math.round(freqHz)} Hz`;
}

export function formatWavelength(freqHz: number): string {
  const wl = wavelengthMeters(freqHz);
  if (wl >= 1) return `${wl.toFixed(2)} m`;
  if (wl >= 0.01) return `${(wl * 100).toFixed(1)} cm`;
  return `${(wl * 1000).toFixed(1)} mm`;
}

/**
 * Smooth outer-ear gain curve modeling external auditory canal quarter-wave
 * resonance (~2.85 kHz peak, ~+13.5 dB) plus secondary concha resonance (~5.3 kHz).
 */
export function canalResonanceGainDb(freqHz: number): number {
  const logF = Math.log10(clamp(freqHz, 20, 20000));
  const eacCenter = Math.log10(2850);
  const conchaCenter = Math.log10(5300);
  const eacPeak = 13.5 * Math.exp(-Math.pow((logF - eacCenter) / 0.23, 2));
  const conchaPeak = 4.6 * Math.exp(-Math.pow((logF - conchaCenter) / 0.14, 2));
  return eacPeak + conchaPeak;
}

export function middleEarGain(mode: HearingMode): { ratio: number; db: number; label: string } {
  if (mode === 'conductive') {
    const ratio = 4.8;
    return {
      ratio,
      db: 20 * Math.log10(ratio),
      label: 'Reduced by ossicular stiffness',
    };
  }
  const ratio = (ACOUSTICS.TM_EFFECTIVE_AREA / ACOUSTICS.OVAL_WINDOW_AREA) * ACOUSTICS.OSSICULAR_LEVER;
  return {
    ratio,
    db: 20 * Math.log10(ratio),
    label: mode === 'sensorineural' ? 'Normal middle ear transfer' : 'Area 17.2:1 x lever 1.3:1',
  };
}

export function cochlearEffectiveExcitation(freqHz: number, db: number, mode: HearingMode): number {
  const baseAmp = clamp((db - 18) / 102, 0.04, 1);
  if (mode === 'conductive') {
    return baseAmp * 0.26;
  }
  if (mode === 'sensorineural') {
    // High-frequency rolloff simulating basal outer hair cell loss above ~2 kHz
    const x = freqToGreenwoodX(freqHz);
    if (x <= 0.5) return baseAmp;
    const damage = clamp((x - 0.5) / 0.42, 0, 1);
    return baseAmp * (1 - 0.88 * damage * damage);
  }
  return baseAmp;
}

export interface SafetyExposure {
  label: string;
  duration: string;
  level: 'safe' | 'caution' | 'danger';
  agencyNote: string;
}

function formatDurationMinutes(minutes: number): string {
  if (minutes >= 120) {
    const hrs = minutes / 60;
    return `${hrs >= 10 ? Math.round(hrs) : hrs.toFixed(1)} hr/day`;
  }
  if (minutes >= 1) {
    return `${minutes >= 10 ? Math.round(minutes) : minutes.toFixed(1)} min/day`;
  }
  const sec = Math.max(1, Math.round(minutes * 60));
  return `~${sec} sec/day`;
}

export function getSafetyExposure(db: number): SafetyExposure {
  const rounded = Math.round(db);
  if (rounded <= 70) {
    return {
      label: 'Safe for prolonged listening',
      duration: 'No daily limit',
      level: 'safe',
      agencyNote: 'NIDCD baseline <= 70 dBA',
    };
  }
  if (rounded < 80) {
    return {
      label: 'Generally safe range',
      duration: '40+ hr/week',
      level: 'safe',
      agencyNote: 'Below WHO 80 dB weekly limit',
    };
  }
  if (rounded < 85) {
    const hrsWeek = 40 / Math.pow(2, (rounded - 80) / 3);
    return {
      label: 'WHO weekly allowance zone',
      duration: `${hrsWeek.toFixed(1)} hr/week`,
      level: 'caution',
      agencyNote: 'WHO-ITU H.870 (80 dB / 40 hr wk)',
    };
  }
  if (rounded >= 120) {
    return {
      label: 'Pain threshold: immediate risk',
      duration: '< 9 sec (acute injury)',
      level: 'danger',
      agencyNote: 'NIOSH / WHO trauma threshold',
    };
  }
  const nioshMin = 480 / Math.pow(2, (rounded - 85) / 3);
  return {
    label: rounded >= 97 ? 'High risk of permanent damage' : 'NIOSH daily limit active',
    duration: formatDurationMinutes(nioshMin),
    level: rounded >= 95 ? 'danger' : 'caution',
    agencyNote: 'NIOSH 3-dB equal-energy rule',
  };
}

export interface SoundPreset {
  id: PresetId;
  label: string;
  defaultFreq: number;
  defaultDb: number;
  description: string;
}

export const SOUND_PRESETS: SoundPreset[] = [
  {
    id: 'sine',
    label: 'Pure sine',
    defaultFreq: 1000,
    defaultDb: 65,
    description: 'Single-frequency test tone isolating one cochlear resonance peak.',
  },
  {
    id: 'violin',
    label: 'Concert violin',
    defaultFreq: 880,
    defaultDb: 76,
    description: 'Harmonic bowed string tone rich in upper overtones.',
  },
  {
    id: 'voice',
    label: 'Human voice',
    defaultFreq: 440,
    defaultDb: 62,
    description: 'Formant-shaped vowel resonance spanning conversational pitch.',
  },
  {
    id: 'drum',
    label: 'Bass drum',
    defaultFreq: 85,
    defaultDb: 82,
    description: 'Low-frequency pulse peaking near the wide cochlear apex.',
  },
  {
    id: 'mosquito',
    label: 'Mosquito 16 kHz',
    defaultFreq: 16000,
    defaultDb: 55,
    description: 'High-frequency whine targeting the narrow stiff cochlear base.',
  },
];

export interface HotspotInfo {
  id: HotspotId;
  title: string;
  shortLabel: string;
  physics: string;
  biology: string;
  metric: string;
  cameraPos: [number, number, number];
  cameraTarget: [number, number, number];
  worldAnchor: [number, number, number];
}

export const HOTSPOTS: HotspotInfo[] = [
  {
    id: 'canal',
    title: 'Pinna and ear canal',
    shortLabel: 'Ear canal',
    physics: 'Acts like a closed-open quarter-wave pipe (f = c / 4L) boosting frequencies around 2.7 to 3.0 kHz by 10 to 15 dB before they strike the eardrum.',
    biology: 'The outer cartilaginous pinna funnels airborne waves and adds directional spectral notches above 4 kHz that aid elevation localization.',
    metric: 'Length ~2.5 cm, gain ~10-15 dB',
    cameraPos: [-4.6, 0.85, 4.9],
    cameraTarget: [-2.4, 0.0, 0.0],
    worldAnchor: [-3.15, 0.05, 0.05],
  },
  {
    id: 'eardrum',
    title: 'Tympanic membrane',
    shortLabel: 'Eardrum',
    physics: 'Captures air pressure across ~55 mm2 of effective vibratory area and funnels force inward to the malleus handle, starting the hydraulic amplification stage.',
    biology: 'A thin conical membrane of radial and circular collagen fibers anchored inside a thickened fibrocartilaginous ring.',
    metric: 'Effective area ~55 mm2',
    cameraPos: [-3.2, 0.7, 3.8],
    cameraTarget: [-1.55, 0.0, 0.0],
    worldAnchor: [-1.72, 0.96, 0.12],
  },
  {
    id: 'ossicles',
    title: 'Malleus, incus, and stapes',
    shortLabel: 'Ossicles',
    physics: 'Couples a 17.2:1 membrane-to-footplate area ratio with a 1.3:1 lever ratio to boost pressure by roughly 22.3x (+26.9 dB) and overcome air-to-fluid reflection.',
    biology: 'The three smallest bones in the human body pivot on elastic ligaments inside the air-filled tympanic cavity.',
    metric: 'Combined gain ~22.3x (+26.9 dB)',
    cameraPos: [-0.85, 1.05, 3.2],
    cameraTarget: [-0.55, 0.15, 0.0],
    worldAnchor: [-0.62, 0.98, 0.15],
  },
  {
    id: 'eustachian',
    title: 'Eustachian tube',
    shortLabel: 'Eustachian tube',
    physics: 'Equalizes static air pressure across the eardrum so compliance peaks at 0 daPa. Any pressure mismatch pre-tensions the membrane and reflects low frequencies.',
    biology: 'A ~36 mm passage linking the middle ear to the nasopharynx that opens transiently during swallowing or yawning via tensor veli palatini.',
    metric: 'Length ~36 mm, lumen 2-3 mm',
    cameraPos: [-0.95, -1.65, 4.1],
    cameraTarget: [-0.65, -0.55, 0.0],
    worldAnchor: [-0.72, -1.08, 0.08],
  },
  {
    id: 'cochlea',
    title: 'Cochlea and basilar membrane',
    shortLabel: 'Cochlea',
    physics: 'Performs a mechanical frequency decomposition: traveling waves peak at the narrow, 100x stiffer base for 20 kHz and the wide, flexible apex for 20 Hz.',
    biology: 'Houses ~3,500 inner hair cells for sensory signaling and ~12,000 prestin-powered outer hair cells that actively sharpen frequency tuning.',
    metric: '2.65 turns, length ~35 mm',
    cameraPos: [2.25, 0.15, 3.55],
    cameraTarget: [1.82, -0.48, 0.15],
    worldAnchor: [1.88, -0.48, 0.25],
  },
  {
    id: 'nerve',
    title: 'Auditory nerve (CN VIII)',
    shortLabel: 'Auditory nerve',
    physics: 'Encodes wave frequency via place (tonotopic fiber identity) and low-frequency timing (phase locking) before transmitting action potentials to the brainstem.',
    biology: 'Carries ~90 to 95% of afferent input from inner hair cell glutamate ribbon synapses directly into the cochlear nucleus.',
    metric: 'Endocochlear drive +80 mV',
    cameraPos: [4.05, 0.65, 3.7],
    cameraTarget: [2.85, 0.12, 0.0],
    worldAnchor: [3.22, 0.34, 0.05],
  },
];

export const GREENWOOD_LANDMARKS = [
  { freq: 20000, label: '20 kHz' },
  { freq: 8000, label: '8 kHz' },
  { freq: 4000, label: '4 kHz' },
  { freq: 2000, label: '2 kHz' },
  { freq: 1000, label: '1 kHz' },
  { freq: 500, label: '500 Hz' },
  { freq: 250, label: '250 Hz' },
  { freq: 125, label: '125 Hz' },
  { freq: 20, label: '20 Hz' },
];
