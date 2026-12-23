import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  HearingMode,
  HotspotId,
  HOTSPOTS,
  clamp,
  cochlearEffectiveExcitation,
  freqToGreenwoodX,
  freqToSlider,
} from '../data/acoustics';

export interface LabSceneState {
  frequency: number;
  intensityDb: number;
  mode: HearingMode;
  slowMotion: boolean;
  muted: boolean;
  reducedMotion: boolean;
}

export interface PerfMetrics {
  fps: number;
  frameMs: number;
  paused: boolean;
  pixelRatio: number;
  triangles: number;
}

interface StoredTransform {
  obj: THREE.Object3D;
  pos: THREE.Vector3;
  rot: THREE.Euler;
  scale: THREE.Vector3;
}

const DEFAULT_CAM_POS = new THREE.Vector3(-0.05, 0.55, 7.65);
const DEFAULT_CAM_TARGET = new THREE.Vector3(0.05, -0.05, 0.0);

/**
 * Interactive Three.js Acoustic Lab engine:
 * - Loads ./models/ossicles_rig.glb and ./models/cochlea_cutaway.glb
 * - Animates air-particle compression waves (InstancedMesh), ossicular lever motion,
 *   3D Basilar Membrane traveling wave + Greenwood tonotopy, and neural impulse pulses
 * - Automatically pauses via IntersectionObserver & visibilitychange when off-screen
 */
export class EarScene {
  private container: HTMLElement;
  private hotspotLayer: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;

  private state: LabSceneState;
  private onPerf: (metrics: PerfMetrics) => void;
  private onHotspotSelect: (id: HotspotId) => void;
  private hotspotEls = new Map<HotspotId, HTMLButtonElement>();
  private activeHotspotId: HotspotId | null = null;

  private rafId: number | null = null;
  private lastTime = 0;
  private simPhase = 0;
  private isVisible = true;
  private isDocVisible = true;
  private isDisposed = false;
  private observer: IntersectionObserver | null = null;
  private resizeObserver: ResizeObserver | null = null;

  // Performance tracking
  private frameCounter = 0;
  private perfWindowStart = 0;
  private smoothFrameMs = 16.6;
  private loadedTriangles = 0;

  // Camera smooth focus target (yields immediately to user drag)
  private camGoalPos = new THREE.Vector3();
  private camGoalTarget = new THREE.Vector3();
  private camTransitioning = false;

  // Rig references
  private tmNode: StoredTransform | null = null;
  private malleusNode: StoredTransform | null = null;
  private incusNode: StoredTransform | null = null;
  private stapesNode: StoredTransform | null = null;
  private ovalNode: StoredTransform | null = null;

  // Basilar Membrane cached arrays for zero-alloc per-frame traveling wave
  private bmMesh: THREE.Mesh | null = null;
  private bmBasePos: Float32Array | null = null;
  private bmBaseColor: Float32Array | null = null;
  private bmUv: Float32Array | null = null;
  private bmVertCount = 0;

  // InstancedMesh air compression particles
  private airParticles: THREE.InstancedMesh;
  private readonly airRows = 6;
  private readonly airCols = 28;
  private readonly airCount = 6 * 28;
  private airBasePos: Float32Array;

  // InstancedMesh golden neural impulse pulses
  private nervePulses: THREE.InstancedMesh;
  private readonly pulseStrands = 5;
  private readonly pulsePerStrand = 5;
  private readonly pulseCount = 25;
  private pulseCurves: THREE.CatmullRomCurve3[] = [];
  private pulseOffsets: Float32Array;

  // Subtle ambient oval window fluid pressure ring
  private waveRingMat: THREE.MeshBasicMaterial;
  private waveRingMesh: THREE.Mesh;

  // Pre-allocated scratch objects (zero per-frame heap allocation)
  private readonly dummy = new THREE.Object3D();
  private readonly tmpColor = new THREE.Color();
  private readonly tmpVec = new THREE.Vector3();
  private readonly tmpProj = new THREE.Vector3();
  private readonly colorLow = new THREE.Color('#569F95');
  private readonly colorPeak = new THREE.Color('#F7D27C');
  private readonly colorDamage = new THREE.Color('#8E6F74');
  private readonly colorAirIdle = new THREE.Color('#E0A68F');
  private readonly colorAirCrest = new THREE.Color('#C85E4C');
  private readonly colorPulse = new THREE.Color('#F3C75D');
  private readonly colorPulseDim = new THREE.Color('#B59A62');

  private modelsReady = false;
  private onReadyCb?: () => void;

  constructor(
    container: HTMLElement,
    hotspotLayer: HTMLElement,
    initialState: LabSceneState,
    opts: {
      onPerf: (metrics: PerfMetrics) => void;
      onHotspotSelect: (id: HotspotId) => void;
      onReady?: () => void;
    }
  ) {
    this.container = container;
    this.hotspotLayer = hotspotLayer;
    this.state = { ...initialState };
    this.onPerf = opts.onPerf;
    this.onHotspotSelect = opts.onHotspotSelect;
    this.onReadyCb = opts.onReady;

    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 320);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#FAF5EC');
    this.scene.fog = new THREE.Fog('#FAF5EC', 14, 24);

    this.camera = new THREE.PerspectiveCamera(35, width / height, 0.1, 40);
    this.camera.position.copy(DEFAULT_CAM_POS);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.copy(DEFAULT_CAM_TARGET);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = 2.6;
    this.controls.maxDistance = 12.5;
    this.controls.maxPolarAngle = Math.PI * 0.85;
    this.controls.minPolarAngle = Math.PI * 0.15;
    this.controls.update();

    this.controls.addEventListener('start', () => {
      this.camTransitioning = false;
    });

    this.setupLighting();
    this.setupContextualGuides();

    // Air compression wave InstancedMesh
    this.airBasePos = new Float32Array(this.airCount * 3);
    const airGeo = new THREE.SphereGeometry(0.036, 10, 8);
    const airMat = new THREE.MeshStandardMaterial({
      color: '#FFFFFF',
      roughness: 0.4,
      metalness: 0.02,
      transparent: true,
      opacity: 0.86,
    });
    this.airParticles = new THREE.InstancedMesh(airGeo, airMat, this.airCount);
    this.airParticles.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.initAirParticles();
    this.scene.add(this.airParticles);

    // Subtle pressure pulse ring at the oval window
    const ringGeo = new THREE.RingGeometry(0.18, 0.25, 36);
    this.waveRingMat = new THREE.MeshBasicMaterial({
      color: '#5A9B8E',
      transparent: true,
      opacity: 0.35,
      side: THREE.DoubleSide,
    });
    this.waveRingMesh = new THREE.Mesh(ringGeo, this.waveRingMat);
    this.waveRingMesh.position.set(0.41, -0.1, 0.0);
    this.waveRingMesh.rotation.y = Math.PI / 2;
    this.scene.add(this.waveRingMesh);

    // Golden neural impulse pulses InstancedMesh
    const pulseGeo = new THREE.SphereGeometry(0.044, 10, 8);
    const pulseMat = new THREE.MeshBasicMaterial({
      color: '#FFFFFF',
      transparent: true,
      opacity: 0.95,
    });
    this.nervePulses = new THREE.InstancedMesh(pulseGeo, pulseMat, this.pulseCount);
    this.nervePulses.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.pulseOffsets = new Float32Array(this.pulseCount);
    this.initNerveCurves();
    this.scene.add(this.nervePulses);

    this.createHotspotPins();
    this.bindObservers();
    void this.loadModels();

    // Render one immediate frame while GLBs stream in
    this.lastTime = performance.now();
    this.perfWindowStart = this.lastTime;
    this.startLoop();
  }

  private setupLighting(): void {
    const hemi = new THREE.HemisphereLight('#FFF8F0', '#E3CBB2', 1.25);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight('#FFF6EA', 2.05);
    key.position.set(-4.5, 5.5, 6.2);
    this.scene.add(key);

    const rim = new THREE.DirectionalLight('#D9EFE9', 1.15);
    rim.position.set(5.2, 4.2, -3.5);
    this.scene.add(rim);

    const fill = new THREE.DirectionalLight('#FFE5D5', 0.65);
    fill.position.set(4.5, -2.5, 4.5);
    this.scene.add(fill);
  }

  private setupContextualGuides(): void {
    // Subtle translucent ear-canal acoustic guide frame entering the tympanic membrane
    const canalGeo = new THREE.CylinderGeometry(0.86, 0.96, 2.35, 32, 1, true);
    canalGeo.rotateZ(Math.PI / 2);
    const canalMat = new THREE.MeshStandardMaterial({
      color: '#E9C5B2',
      transparent: true,
      opacity: 0.16,
      roughness: 0.65,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const canal = new THREE.Mesh(canalGeo, canalMat);
    canal.position.set(-2.95, -0.02, 0.0);
    this.scene.add(canal);

    // Subtle Eustachian tube cutaway curve descending cleanly from beneath the tympanic cavity
    const eustCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-1.32, -0.52, -0.14),
      new THREE.Vector3(-0.98, -0.92, -0.10),
      new THREE.Vector3(-0.56, -1.32, -0.04),
      new THREE.Vector3(-0.12, -1.68, 0.04),
    ]);
    const eustGeo = new THREE.TubeGeometry(eustCurve, 24, 0.085, 12, false);
    const eustMat = new THREE.MeshStandardMaterial({
      color: '#DB946D',
      roughness: 0.48,
      metalness: 0.0,
      transparent: true,
      opacity: 0.72,
    });
    const eust = new THREE.Mesh(eustGeo, eustMat);
    this.scene.add(eust);

    // Minimal warm studio ground shadow plate for spatial grounding
    const discGeo = new THREE.CircleGeometry(5.6, 64);
    discGeo.rotateX(-Math.PI / 2);
    const discMat = new THREE.MeshBasicMaterial({
      color: '#EDE1D1',
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
    });
    const disc = new THREE.Mesh(discGeo, discMat);
    disc.position.set(0.05, -1.85, 0);
    this.scene.add(disc);
  }

  private initAirParticles(): void {
    let idx = 0;
    for (let r = 0; r < this.airRows; r++) {
      const yFrac = (r / (this.airRows - 1)) * 2 - 1;
      for (let c = 0; c < this.airCols; c++) {
        const xFrac = c / (this.airCols - 1);
        const x = -4.1 + xFrac * 2.24;
        const y = yFrac * 0.62;
        const z = ((r % 2 === 0 ? 1 : -1) * 0.16) + Math.sin(r * 1.9 + c * 0.6) * 0.08;
        this.airBasePos[idx * 3] = x;
        this.airBasePos[idx * 3 + 1] = y;
        this.airBasePos[idx * 3 + 2] = z;

        this.dummy.position.set(x, y, z);
        this.dummy.scale.setScalar(1);
        this.dummy.updateMatrix();
        this.airParticles.setMatrixAt(idx, this.dummy.matrix);
        this.airParticles.setColorAt(idx, this.colorAirIdle);
        idx++;
      }
    }
    this.airParticles.instanceMatrix.needsUpdate = true;
    if (this.airParticles.instanceColor) this.airParticles.instanceColor.needsUpdate = true;
  }

  private initNerveCurves(): void {
    this.pulseCurves = [];
    for (let s = 0; s < this.pulseStrands; s++) {
      const f = (s / (this.pulseStrands - 1)) * 2 - 1;
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(1.88, -0.35 + f * 0.12, -0.14),
        new THREE.Vector3(2.42, -0.02 + f * 0.11, -0.16 + Math.abs(f) * 0.04),
        new THREE.Vector3(3.12, 0.22 + f * 0.1, -0.06),
        new THREE.Vector3(4.02, 0.42 + f * 0.09, -0.02),
      ]);
      this.pulseCurves.push(curve);
    }
    let idx = 0;
    for (let s = 0; s < this.pulseStrands; s++) {
      for (let p = 0; p < this.pulsePerStrand; p++) {
        this.pulseOffsets[idx] = (p / this.pulsePerStrand + s * 0.17) % 1;
        this.nervePulses.setColorAt(idx, this.colorPulse);
        idx++;
      }
    }
    if (this.nervePulses.instanceColor) this.nervePulses.instanceColor.needsUpdate = true;
  }

  private async loadModels(): Promise<void> {
    const loader = new GLTFLoader();
    try {
      const [ossGltf, cocGltf] = await Promise.all([
        loader.loadAsync('./models/ossicles_rig.glb'),
        loader.loadAsync('./models/cochlea_cutaway.glb'),
      ]);

      if (this.isDisposed) return;

      const ossRoot = ossGltf.scene;
      ossRoot.position.set(-1.65, 0.0, 0.0);
      this.scene.add(ossRoot);

      const cocRoot = cocGltf.scene;
      cocRoot.position.set(1.35, -0.18, 0.0);
      cocRoot.scale.setScalar(0.92);
      this.scene.add(cocRoot);

      let tris = 0;
      const store = (obj: THREE.Object3D): StoredTransform => ({
        obj,
        pos: obj.position.clone(),
        rot: obj.rotation.clone(),
        scale: obj.scale.clone(),
      });

      const register = (root: THREE.Object3D) => {
        root.traverse((child) => {
          if (child.name === 'TympanicMembrane') this.tmNode = store(child);
          else if (child.name === 'Malleus') this.malleusNode = store(child);
          else if (child.name === 'Incus') this.incusNode = store(child);
          else if (child.name === 'Stapes') this.stapesNode = store(child);
          else if (child.name === 'OvalWindow') this.ovalNode = store(child);

          if ((child as THREE.Mesh).isMesh) {
            const mesh = child as THREE.Mesh;
            const geo = mesh.geometry;
            tris += geo.index ? geo.index.count / 3 : geo.attributes.position.count / 3;

            // Ensure smooth double-sided visibility on cutaway shell & membrane
            if (child.name === 'BasilarMembrane' || child.parent?.name === 'BasilarMembrane') {
              this.captureBasilarMembrane(mesh);
            }
          }
        });
      };

      register(ossRoot);
      register(cocRoot);
      this.loadedTriangles = Math.round(tris);
      this.modelsReady = true;
      this.onReadyCb?.();
      this.lastTime = performance.now();
      this.renderFrame(0.016);
    } catch (err) {
      console.error('Failed to load GLB ear models:', err);
    }
  }

  private captureBasilarMembrane(mesh: THREE.Mesh): void {
    const geo = mesh.geometry;
    const pos = geo.attributes.position;
    const uv = geo.attributes.uv;
    if (!pos || !uv) return;

    this.bmMesh = mesh;
    this.bmVertCount = pos.count;
    this.bmBasePos = new Float32Array(pos.count * 3);
    this.bmUv = new Float32Array(pos.count * 2);
    this.bmBaseColor = new Float32Array(pos.count * 3);

    let colAttr = geo.attributes.color as THREE.BufferAttribute | THREE.InterleavedBufferAttribute | undefined;
    for (let i = 0; i < pos.count; i++) {
      this.bmBasePos[i * 3] = pos.getX(i);
      this.bmBasePos[i * 3 + 1] = pos.getY(i);
      this.bmBasePos[i * 3 + 2] = pos.getZ(i);
      this.bmUv[i * 2] = uv.getX(i);
      this.bmUv[i * 2 + 1] = uv.getY(i);

      if (colAttr) {
        this.bmBaseColor[i * 3] = colAttr.getX(i);
        this.bmBaseColor[i * 3 + 1] = colAttr.getY(i);
        this.bmBaseColor[i * 3 + 2] = colAttr.getZ(i);
      } else {
        this.bmBaseColor[i * 3] = 0.72;
        this.bmBaseColor[i * 3 + 1] = 0.78;
        this.bmBaseColor[i * 3 + 2] = 0.65;
      }
    }

    // Install a clean writable Float32 color buffer for zero-alloc per-frame updates
    const freshColors = new Float32Array(this.bmBaseColor);
    geo.setAttribute('color', new THREE.BufferAttribute(freshColors, 3));

    const mat = mesh.material as THREE.MeshStandardMaterial;
    if (mat && mat.isMeshStandardMaterial) {
      mat.vertexColors = true;
      mat.side = THREE.DoubleSide;
      mat.emissive = new THREE.Color('#2B3A35');
      mat.emissiveIntensity = 0.35;
      mat.roughness = 0.34;
      mat.needsUpdate = true;
    }
  }

  private createHotspotPins(): void {
    this.hotspotLayer.innerHTML = '';
    for (const spot of HOTSPOTS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hotspot-pin';
      btn.setAttribute('aria-label', `Inspect ${spot.title}`);
      btn.dataset.hotspot = spot.id;
      btn.innerHTML = `<span class="hotspot-dot"></span><span class="hotspot-label">${spot.shortLabel}</span>`;
      btn.addEventListener('click', () => {
        this.focusHotspot(spot.id);
        this.onHotspotSelect(spot.id);
      });
      this.hotspotLayer.appendChild(btn);
      this.hotspotEls.set(spot.id, btn);
    }
  }

  public setActiveHotspot(id: HotspotId | null): void {
    this.activeHotspotId = id;
    for (const [k, el] of this.hotspotEls.entries()) {
      el.classList.toggle('is-active', k === id);
    }
  }

  public focusHotspot(id: HotspotId): void {
    const spot = HOTSPOTS.find((h) => h.id === id);
    if (!spot) return;
    this.setActiveHotspot(id);
    this.camGoalPos.set(spot.cameraPos[0], spot.cameraPos[1], spot.cameraPos[2]);
    this.camGoalTarget.set(spot.cameraTarget[0], spot.cameraTarget[1], spot.cameraTarget[2]);
    this.camTransitioning = true;
    if (this.state.reducedMotion) {
      this.camera.position.copy(this.camGoalPos);
      this.controls.target.copy(this.camGoalTarget);
      this.controls.update();
      this.camTransitioning = false;
    }
    this.ensureRendering();
  }

  public resetCamera(): void {
    this.setActiveHotspot(null);
    this.camGoalPos.copy(DEFAULT_CAM_POS);
    this.camGoalTarget.copy(DEFAULT_CAM_TARGET);
    this.camTransitioning = true;
    if (this.state.reducedMotion) {
      this.camera.position.copy(this.camGoalPos);
      this.controls.target.copy(this.camGoalTarget);
      this.controls.update();
      this.camTransitioning = false;
    }
    this.ensureRendering();
  }

  public updateState(next: LabSceneState): void {
    this.state = { ...next };
    this.ensureRendering();
  }

  public isReady(): boolean {
    return this.modelsReady;
  }

  private bindObservers(): void {
    this.observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        this.isVisible = Boolean(entry?.isIntersecting);
        if (this.isVisible && this.isDocVisible) {
          this.startLoop();
        } else {
          this.stopLoop();
        }
      },
      { threshold: 0.04 }
    );
    this.observer.observe(this.container);

    const onVis = () => {
      this.isDocVisible = !document.hidden;
      if (this.isVisible && this.isDocVisible) this.startLoop();
      else this.stopLoop();
    };
    document.addEventListener('visibilitychange', onVis);

    this.resizeObserver = new ResizeObserver(() => {
      if (this.isDisposed) return;
      const w = Math.max(this.container.clientWidth, 300);
      const h = Math.max(this.container.clientHeight, 300);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
      this.renderFrame(0.016);
    });
    this.resizeObserver.observe(this.container);

    // Store cleanup handler on instance
    this.cleanupDocVis = () => document.removeEventListener('visibilitychange', onVis);
  }

  private cleanupDocVis: () => void = () => {};

  private ensureRendering(): void {
    if (!this.isDisposed && this.isVisible && this.isDocVisible && this.rafId === null) {
      this.startLoop();
    }
  }

  private startLoop(): void {
    if (this.rafId !== null || this.isDisposed) return;
    this.lastTime = performance.now();
    this.perfWindowStart = this.lastTime;
    this.frameCounter = 0;

    const tick = (now: number) => {
      if (this.isDisposed || !this.isVisible || !this.isDocVisible) {
        this.rafId = null;
        this.emitPerf(true);
        return;
      }
      const rawDt = Math.max(0, (now - this.lastTime) / 1000);
      const dt = Math.min(rawDt, 0.05);
      this.lastTime = now;

      this.renderFrame(dt);

      this.frameCounter++;
      this.smoothFrameMs = this.smoothFrameMs * 0.88 + Math.max(0.5, rawDt * 1000) * 0.12;
      if (now - this.perfWindowStart >= 350) {
        this.emitPerf(false, now);
        this.frameCounter = 0;
        this.perfWindowStart = now;
      }

      this.rafId = window.requestAnimationFrame(tick);
    };

    this.rafId = window.requestAnimationFrame(tick);
  }

  private stopLoop(): void {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.emitPerf(true);
  }

  private emitPerf(paused: boolean, now = performance.now()): void {
    const elapsedSec = Math.max(0.05, (now - this.perfWindowStart) / 1000);
    const fps = paused ? 0 : Math.min(144, Math.round(this.frameCounter / elapsedSec));
    this.onPerf({
      fps,
      frameMs: Number(this.smoothFrameMs.toFixed(1)),
      paused,
      pixelRatio: this.renderer.getPixelRatio(),
      triangles: this.loadedTriangles,
    });
  }

  private renderFrame(dt: number): void {
    const { frequency, intensityDb, mode, slowMotion, reducedMotion } = this.state;
    const fNorm = freqToSlider(frequency); // 0..1 log frequency
    const ampNorm = clamp((intensityDb - 20) / 100, 0.05, 1);
    const motionScale = reducedMotion ? 0.15 : slowMotion ? 0.1 : 1.0;

    // Visually legible angular frequency (scales cleanly from slow bass to brisk treble)
    const omega = (1.6 + fNorm * 7.8) * motionScale;
    this.simPhase += dt * omega;

    // Smooth camera focus interpolation
    if (this.camTransitioning) {
      const k = 1 - Math.exp(-6.2 * dt);
      this.camera.position.lerp(this.camGoalPos, k);
      this.controls.target.lerp(this.camGoalTarget, k);
      if (this.camera.position.distanceTo(this.camGoalPos) < 0.015) {
        this.camTransitioning = false;
      }
    }
    this.controls.update();

    const mechGain = mode === 'conductive' ? 0.28 : 1.0;
    const osc = Math.sin(this.simPhase);
    const excitation = cochlearEffectiveExcitation(frequency, intensityDb, mode);

    // 1. Update air-particle longitudinal compression waves
    const waveK = 2.6 + fNorm * 11.5;
    const waveAmp = 0.032 + ampNorm * 0.095;
    for (let i = 0; i < this.airCount; i++) {
      const bx = this.airBasePos[i * 3];
      const by = this.airBasePos[i * 3 + 1];
      const bz = this.airBasePos[i * 3 + 2];
      const spatial = (bx + 4.1) * waveK - this.simPhase;
      const disp = Math.sin(spatial) * waveAmp;
      const compression = 0.5 + 0.5 * Math.cos(spatial);

      this.dummy.position.set(bx + disp, by, bz);
      this.dummy.scale.setScalar(0.76 + compression * 0.48 * ampNorm);
      this.dummy.updateMatrix();
      this.airParticles.setMatrixAt(i, this.dummy.matrix);

      this.tmpColor.copy(this.colorAirIdle).lerp(this.colorAirCrest, compression * (0.4 + 0.6 * ampNorm));
      this.airParticles.setColorAt(i, this.tmpColor);
    }
    this.airParticles.instanceMatrix.needsUpdate = true;
    if (this.airParticles.instanceColor) this.airParticles.instanceColor.needsUpdate = true;

    // 2. Animate Tympanic Membrane & Ossicular lever chain
    const dispScale = ampNorm * mechGain;
    if (this.tmNode) {
      this.tmNode.obj.position.x = this.tmNode.pos.x + osc * 0.055 * dispScale;
      this.tmNode.obj.scale.set(
        this.tmNode.scale.x * (1 + osc * 0.06 * dispScale),
        this.tmNode.scale.y,
        this.tmNode.scale.z
      );
    }
    if (this.malleusNode) {
      // Pivot rocks around Z (axis perpendicular to front view)
      this.malleusNode.obj.rotation.z = this.malleusNode.rot.z + osc * 0.105 * dispScale;
    }
    if (this.incusNode) {
      this.incusNode.obj.rotation.z = this.incusNode.rot.z - osc * 0.08 * dispScale;
    }
    if (this.stapesNode) {
      this.stapesNode.obj.position.x = this.stapesNode.pos.x + osc * 0.048 * dispScale;
      this.stapesNode.obj.rotation.z = this.stapesNode.rot.z + osc * 0.028 * dispScale;
    }
    if (this.ovalNode) {
      this.ovalNode.obj.position.x = this.ovalNode.pos.x + osc * 0.028 * dispScale;
    }

    // Subtle pressure pulse ring radiating at oval window
    const ringCycle = (this.simPhase * 0.25) % 1;
    this.waveRingMesh.scale.setScalar(0.85 + ringCycle * 1.45 * (0.4 + ampNorm * 0.6));
    this.waveRingMat.opacity = (1 - ringCycle) * 0.42 * mechGain * (0.35 + ampNorm * 0.65);

    // 3. Animate Basilar Membrane traveling wave + Greenwood tonotopy
    if (this.bmMesh && this.bmBasePos && this.bmUv && this.bmBaseColor) {
      const geo = this.bmMesh.geometry;
      const posAttr = geo.attributes.position as THREE.BufferAttribute;
      const colAttr = geo.attributes.color as THREE.BufferAttribute;
      const posArr = posAttr.array as Float32Array;
      const colArr = colAttr.array as Float32Array;

      const xPeak = freqToGreenwoodX(frequency); // 0 = apex (20 Hz), 1 = base (20 kHz)
      const isSnhl = mode === 'sensorineural';
      const waveHeight = (0.042 + 0.085 * ampNorm) * mechGain;
      const bmK = 9 + (1 - xPeak) * 14;

      for (let i = 0; i < this.bmVertCount; i++) {
        const u = this.bmUv[i * 2]; // 1 at base -> 0 at apex
        const v = this.bmUv[i * 2 + 1];
        const distFromBase = 1 - u; // 0 at base -> 1 at apex
        const peakDistFromBase = 1 - xPeak;

        // Asymmetric von Bekesy traveling-wave envelope
        const delta = distFromBase - peakDistFromBase;
        const sigma = delta < 0 ? 0.21 : 0.068;
        let env = Math.exp(-Math.pow(delta / sigma, 2));

        // Basal damage attenuation in high-frequency sensorineural mode
        let damageFactor = 0;
        if (isSnhl && u > 0.56) {
          damageFactor = clamp((u - 0.56) / 0.34, 0, 1);
          env *= 1 - 0.88 * damageFactor;
        }

        const transWeight = Math.sin(Math.PI * v);
        const wave = Math.sin(distFromBase * bmK - this.simPhase * 1.15) * env * transWeight * waveHeight;

        const bi = i * 3;
        posArr[bi] = this.bmBasePos[bi];
        posArr[bi + 1] = this.bmBasePos[bi + 1];
        posArr[bi + 2] = this.bmBasePos[bi + 2] + wave;

        // Color blend: base tonotopic gradient + peak resonance glow + optional damage tint
        let r = this.bmBaseColor[bi];
        let g = this.bmBaseColor[bi + 1];
        let b = this.bmBaseColor[bi + 2];

        if (damageFactor > 0) {
          r = r + (this.colorDamage.r - r) * damageFactor * 0.78;
          g = g + (this.colorDamage.g - g) * damageFactor * 0.78;
          b = b + (this.colorDamage.b - b) * damageFactor * 0.78;
        } else {
          const glow = env * (0.35 + 0.65 * ampNorm) * mechGain;
          r = Math.min(1, r + (this.colorPeak.r - r) * glow * 0.82);
          g = Math.min(1, g + (this.colorPeak.g - g) * glow * 0.82);
          b = Math.min(1, b + (this.colorPeak.b - b) * glow * 0.65);
        }

        colArr[bi] = r;
        colArr[bi + 1] = g;
        colArr[bi + 2] = b;
      }

      posAttr.needsUpdate = true;
      colAttr.needsUpdate = true;
    }

    // 4. Golden neural impulse pulses traveling right along Auditory Nerve
    const pulseSpeed = (0.14 + excitation * 0.44) * motionScale;
    let idx = 0;
    for (let s = 0; s < this.pulseStrands; s++) {
      const curve = this.pulseCurves[s];
      for (let p = 0; p < this.pulsePerStrand; p++) {
        let nextT = (this.pulseOffsets[idx] + dt * pulseSpeed) % 1;
        if (!Number.isFinite(nextT) || nextT < 0) nextT = 0;
        this.pulseOffsets[idx] = clamp(nextT, 0, 0.9999);
        const t = this.pulseOffsets[idx];
        curve.getPointAt(t, this.tmpVec);
        const fadeEdge = Math.sin(Math.PI * t);
        const pulseScale = (0.45 + excitation * 0.95) * (0.55 + fadeEdge * 0.55);

        this.dummy.position.copy(this.tmpVec);
        this.dummy.scale.setScalar(pulseScale);
        this.dummy.updateMatrix();
        this.nervePulses.setMatrixAt(idx, this.dummy.matrix);

        this.tmpColor.copy(this.colorPulseDim).lerp(this.colorPulse, excitation * fadeEdge);
        this.nervePulses.setColorAt(idx, this.tmpColor);
        idx++;
      }
    }
    this.nervePulses.instanceMatrix.needsUpdate = true;
    if (this.nervePulses.instanceColor) this.nervePulses.instanceColor.needsUpdate = true;

    this.renderer.render(this.scene, this.camera);
    this.updateHotspotPositions();

    // Suppress unused warning on helper color retained for palette parity
    void this.colorLow;
  }

  private updateHotspotPositions(): void {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (w === 0 || h === 0) return;

    for (const spot of HOTSPOTS) {
      const el = this.hotspotEls.get(spot.id);
      if (!el) continue;
      this.tmpProj.set(spot.worldAnchor[0], spot.worldAnchor[1], spot.worldAnchor[2]);
      this.tmpProj.project(this.camera);
      const inFront = this.tmpProj.z >= -1 && this.tmpProj.z <= 1;
      const sx = (this.tmpProj.x * 0.5 + 0.5) * w;
      const sy = (-this.tmpProj.y * 0.5 + 0.5) * h;
      if (!inFront || sx < -20 || sx > w + 20 || sy < -20 || sy > h + 20) {
        el.style.opacity = '0';
        el.style.pointerEvents = 'none';
      } else {
        el.style.opacity = '1';
        el.style.pointerEvents = 'auto';
        el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -50%)`;
      }
    }
  }

  public getActiveHotspotId(): HotspotId | null {
    return this.activeHotspotId;
  }

  public dispose(): void {
    this.isDisposed = true;
    this.stopLoop();
    this.observer?.disconnect();
    this.resizeObserver?.disconnect();
    this.cleanupDocVis();
    this.controls.dispose();
    this.renderer.dispose();
  }
}
