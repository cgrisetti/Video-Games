import * as THREE from 'three';
import { HERO_ROSTER, HeroId } from '../../../shared/protocol';
import { AnimationController, GarrikSyncInput } from '../three/AnimationController';
import { AssetManager } from '../three/AssetManager';
import { LyraAnimationController, LyraSyncInput } from '../three/LyraAnimationController';
import { LyraRig } from '../three/LyraRig';
import {
  MirellaAnimationController,
  MirellaSyncInput,
} from '../three/MirellaAnimationController';
import { MirellaRig } from '../three/MirellaRig';
import {
  BedpaniaAnimationController,
  BedpaniaSyncInput,
} from '../three/BedpaniaAnimationController';
import { BedpaniaRig } from '../three/BedpaniaRig';
import {
  SneaksworthAnimationController,
  SneaksworthSyncInput,
} from '../three/SneaksworthAnimationController';
import { SneaksworthRig } from '../three/SneaksworthRig';
import {
  BarnabyAnimationController,
  BarnabySyncInput,
} from '../three/BarnabyAnimationController';
import { BarnabyRig } from '../three/BarnabyRig';
import {
  ReginaldAnimationController,
  ReginaldSyncInput,
} from '../three/ReginaldAnimationController';
import { ReginaldRig } from '../three/ReginaldRig';
import {
  VaelenAnimationController,
  VaelenSyncInput,
} from '../three/VaelenAnimationController';
import { VaelenRig } from '../three/VaelenRig';

interface PreviewEntry {
  root: THREE.Group;
  garrikController?: AnimationController;
  lyraController?: LyraAnimationController;
  vaelenController?: VaelenAnimationController;
  mirellaController?: MirellaAnimationController;
  bedpaniaController?: BedpaniaAnimationController;
  sneaksworthController?: SneaksworthAnimationController;
  barnabyController?: BarnabyAnimationController;
  reginaldController?: ReginaldAnimationController;
  centerY: number;
  height: number;
}

const GARRIK_IDLE_INPUT: GarrikSyncInput = {
  animState: 'idle',
  vx: 0,
  vz: 0,
  hp: 195,
  respawnTimer: 0,
  armorStacks: 1,
  aimAngle: 0,
};

const LYRA_IDLE_INPUT: LyraSyncInput = {
  animState: 'idle',
  vx: 0,
  vz: 0,
  hp: 135,
  respawnTimer: 0,
  aimAngle: 0,
};

const VAELEN_IDLE_INPUT: VaelenSyncInput = {
  animState: 'idle',
  vx: 0,
  vz: 0,
  hp: 130,
  respawnTimer: 0,
  selfBurnStacks: 0,
  rehealTimer: 0,
  aimAngle: 0,
};

const BEDPANIA_IDLE_INPUT: BedpaniaSyncInput = {
  animState: 'idle',
  vx: 0,
  vz: 0,
  hp: 175,
  respawnTimer: 0,
  hiccupStacks: 0,
  rootTimer: 0,
  aimAngle: 0,
};

const SNEAKSWORTH_IDLE_INPUT: SneaksworthSyncInput = {
  animState: 'idle',
  vx: 0,
  vz: 0,
  hp: 148,
  respawnTimer: 0,
  stealthTimer: 0,
  bootJingleTimer: 0,
  aimAngle: 0,
};

const BARNABY_IDLE_INPUT: BarnabySyncInput = {
  animState: 'idle',
  vx: 0,
  vz: 0,
  hp: 155,
  respawnTimer: 0,
  internStacks: 2,
  auditStrikeTimer: 0,
  aimAngle: 0,
};

const REGINALD_IDLE_INPUT: ReginaldSyncInput = {
  animState: 'idle',
  vx: 0,
  vz: 0,
  hp: 220,
  respawnTimer: 0,
  hoardStacks: 2,
  aimAngle: 0,
};

const MIRELLA_IDLE_INPUT: MirellaSyncInput = {
  animState: 'idle',
  vx: 0,
  vz: 0,
  hp: 130,
  respawnTimer: 0,
  selfChillActive: false,
  selfChillTimer: 0,
  chilledTimer: 0,
  aimAngle: 0,
};

export class HeroPreviewStage {
  public readonly element: HTMLDivElement;

  private readonly fallbackImg: HTMLImageElement;
  private readonly hintEl: HTMLDivElement;
  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private rimLight: THREE.DirectionalLight | null = null;
  private torchLight: THREE.PointLight | null = null;
  private plinthGroup: THREE.Group | null = null;
  private heroPivot: THREE.Group | null = null;
  private plinthRimMat: THREE.MeshStandardMaterial | null = null;
  private envRT: THREE.WebGLRenderTarget | null = null;

  private readonly heroCache = new Map<HeroId, PreviewEntry>();
  private currentHeroId: HeroId = 'garrik';
  private active = true;
  private webglAvailable = false;
  private rafId: number | null = null;
  private lastTickMs = performance.now();
  private elapsed = 0;

  private turntableYaw = 0.28;
  private isDragging = false;
  private dragStartX = 0;
  private dragStartYaw = 0;
  private manualPauseUntil = 0;
  private resizeObserver: ResizeObserver | null = null;

  private currentCamHeight = 2.0;
  private currentCamDist = 4.6;
  private currentTargetY = 0.95;

  constructor() {
    this.element = document.createElement('div');
    this.element.className = 'hero-preview-vignette';

    this.fallbackImg = document.createElement('img');
    this.fallbackImg.className = 'hero-preview-fallback';
    this.fallbackImg.alt = 'Hero Portrait';
    this.element.appendChild(this.fallbackImg);

    this.initWebGLStage();

    this.hintEl = document.createElement('div');
    this.hintEl.className = 'hero-preview-drag-hint';
    this.hintEl.textContent = this.webglAvailable ? 'Drag to rotate' : '';
    this.element.appendChild(this.hintEl);

    if (this.webglAvailable) {
      AssetManager.getInstance().preloadGarrik().catch(() => {});
      AssetManager.getInstance().preloadLyra().catch(() => {});
      AssetManager.getInstance().preloadVaelen().catch(() => {});
      AssetManager.getInstance().preloadMirella().catch(() => {});
      AssetManager.getInstance().preloadBedpania().catch(() => {});
      AssetManager.getInstance().preloadSneaksworth().catch(() => {});
      AssetManager.getInstance().preloadBarnaby().catch(() => {});
      AssetManager.getInstance().preloadReginald().catch(() => {});
      this.bindDragEvents();
      this.resizeObserver = new ResizeObserver(() => this.updateSize());
      this.resizeObserver.observe(this.element);
    }
  }

  private initWebGLStage(): void {
    try {
      const renderer = new THREE.WebGLRenderer({
        alpha: true,
        antialias: true,
        powerPreference: 'high-performance',
      });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setClearColor(0x000000, 0);
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.24;
      renderer.domElement.className = 'hero-preview-canvas';

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(34, 0.85, 0.2, 40);
      camera.position.set(0, 1.35, 3.8);
      camera.lookAt(0, 0.85, 0);

      // Warm torchlit studio PMREM so Mithril armor and bronze trim catch highlights
      const pmrem = new THREE.PMREMGenerator(renderer);
      const envScene = new THREE.Scene();
      envScene.background = new THREE.Color(0x1f1712);

      const amberPanel = new THREE.Mesh(
        new THREE.PlaneGeometry(12, 12),
        new THREE.MeshBasicMaterial({ color: 0xffc46b, side: THREE.DoubleSide })
      );
      amberPanel.position.set(8, 5, 7);
      amberPanel.lookAt(0, 0, 0);

      const emberPanel = new THREE.Mesh(
        new THREE.PlaneGeometry(10, 10),
        new THREE.MeshBasicMaterial({ color: 0xe66a22, side: THREE.DoubleSide })
      );
      emberPanel.position.set(-8, 3, -6);
      emberPanel.lookAt(0, 0, 0);

      const skyPanel = new THREE.Mesh(
        new THREE.PlaneGeometry(14, 14),
        new THREE.MeshBasicMaterial({ color: 0x90a9d6, side: THREE.DoubleSide })
      );
      skyPanel.position.set(0, 12, -3);
      skyPanel.lookAt(0, 0, 0);

      envScene.add(amberPanel, emberPanel, skyPanel);
      const envRT = pmrem.fromScene(envScene, 0.04);
      scene.environment = envRT.texture;
      pmrem.dispose();
      // Dispose temporary envScene geometries/materials
      envScene.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.geometry.dispose();
          (m.material as THREE.Material).dispose();
        }
      });

      const hemi = new THREE.HemisphereLight(0xffe4b5, 0x1c1410, 0.95);
      const key = new THREE.DirectionalLight(0xffcb82, 2.35);
      key.position.set(2.5, 4.0, 3.6);

      const torch = new THREE.PointLight(0xff7d2c, 2.6, 12);
      torch.position.set(-1.9, 2.1, 2.3);

      const rim = new THREE.DirectionalLight(0xfbbf24, 1.35);
      rim.position.set(0.3, 2.8, -3.6);

      scene.add(hemi, key, torch, rim);

      // Carved dark-stone plinth + antique brass rim collar flush at y = 0
      const plinthGroup = new THREE.Group();
      const stoneMat = new THREE.MeshStandardMaterial({
        color: 0x261f1b,
        roughness: 0.88,
        metalness: 0.15,
      });
      const brassMat = new THREE.MeshStandardMaterial({
        color: 0xc99a47,
        roughness: 0.34,
        metalness: 0.78,
        emissive: 0x3d2808,
        emissiveIntensity: 0.25,
      });

      const stoneBase = new THREE.Mesh(
        new THREE.CylinderGeometry(0.88, 1.02, 0.16, 32),
        stoneMat
      );
      stoneBase.position.y = -0.08;

      const brassRim = new THREE.Mesh(new THREE.TorusGeometry(0.9, 0.032, 10, 40), brassMat);
      brassRim.rotation.x = Math.PI / 2;
      brassRim.position.y = -0.005;

      const heroPivot = new THREE.Group();
      plinthGroup.add(stoneBase, brassRim);
      plinthGroup.visible = false;
      scene.add(plinthGroup, heroPivot);

      renderer.domElement.style.opacity = '0';
      renderer.domElement.style.transition = 'opacity 0.2s ease';
      this.element.appendChild(renderer.domElement);

      this.renderer = renderer;
      this.scene = scene;
      this.camera = camera;
      this.rimLight = rim;
      this.torchLight = torch;
      this.plinthGroup = plinthGroup;
      this.heroPivot = heroPivot;
      this.plinthRimMat = brassMat;
      this.envRT = envRT;
      this.webglAvailable = true;
    } catch {
      this.webglAvailable = false;
    }
  }

  private bindDragEvents(): void {
    this.element.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      this.isDragging = true;
      this.dragStartX = e.clientX;
      this.dragStartYaw = this.turntableYaw;
      this.element.classList.add('is-dragging');
      try {
        this.element.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture is unavailable
      }
    });

    this.element.addEventListener('pointermove', (e) => {
      if (!this.isDragging) return;
      const dx = e.clientX - this.dragStartX;
      this.turntableYaw = this.dragStartYaw + dx * 0.014;
      this.manualPauseUntil = performance.now() + 500;
    });

    const endDrag = (e: PointerEvent) => {
      if (!this.isDragging) return;
      this.isDragging = false;
      this.manualPauseUntil = performance.now() + 450;
      this.element.classList.remove('is-dragging');
      try {
        this.element.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
    };

    this.element.addEventListener('pointerup', endDrag);
    this.element.addEventListener('pointercancel', endDrag);
  }

  public setHero(heroId: HeroId): void {
    const heroChanged = this.currentHeroId !== heroId;
    this.currentHeroId = heroId;
    if (heroChanged) {
      this.turntableYaw = 0.14;
    }
    const meta = HERO_ROSTER[heroId] || HERO_ROSTER.garrik;
    this.fallbackImg.src = meta.portraitPath;
    this.fallbackImg.alt = `${meta.name} Portrait`;

    if (!this.webglAvailable || !this.heroPivot || !this.rimLight || !this.plinthRimMat) {
      this.fallbackImg.classList.remove('is-hidden');
      return;
    }

    const accent = new THREE.Color(meta.accentColor);
    this.rimLight.color.copy(accent);
    this.plinthRimMat.emissive.copy(accent).multiplyScalar(0.28);

    // Hide any currently displayed cached models
    for (const entry of this.heroCache.values()) {
      entry.root.visible = false;
    }

    const entry = this.getOrBuildHeroEntry(heroId);
    if (entry) {
      entry.root.visible = true;
      if (heroChanged && entry.mirellaController) {
        entry.mirellaController.resetIdleFidgetTimer();
      }
      if (this.plinthGroup) this.plinthGroup.visible = true;
      if (this.renderer) this.renderer.domElement.style.opacity = '1';
      this.frameCameraForEntry(entry);
      this.fallbackImg.classList.add('is-hidden');
    } else {
      // Hide WebGL canvas & plinth while GLB streams so the 2D fallback portrait is 100% clean
      if (this.plinthGroup) this.plinthGroup.visible = false;
      if (this.renderer) this.renderer.domElement.style.opacity = '0';
      this.fallbackImg.classList.remove('is-hidden');
    }

    if (this.active) {
      this.updateSize();
      this.ensureLoop();
    }
  }

  public setActive(active: boolean): void {
    this.active = active;
    if (!this.webglAvailable) return;
    if (active) {
      this.lastTickMs = performance.now();
      this.updateSize();
      this.ensureLoop();
    } else if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private getOrBuildHeroEntry(heroId: HeroId): PreviewEntry | null {
    const existing = this.heroCache.get(heroId);
    if (existing) return existing;
    if (!this.heroPivot) return null;

    const assets = AssetManager.getInstance();

    if (heroId === 'garrik') {
      if (!assets.isGarrikReady()) {
        assets.onGarrikReady(() => {
          if (this.currentHeroId === 'garrik') {
            this.setHero('garrik');
          }
        });
        return null;
      }
      const bundle = assets.createGarrikInstance();
      if (!bundle) return null;
      bundle.motionBlurArc.visible = false;
      const controller = new AnimationController(bundle);
      controller.update(0.016, GARRIK_IDLE_INPUT);

      const entry: PreviewEntry = {
        root: bundle.root,
        garrikController: controller,
        centerY: 0.78,
        height: 1.65,
      };
      this.measureBounds(entry);
      this.heroPivot.add(bundle.root);
      this.heroCache.set('garrik', entry);
      return entry;
    }

    if (heroId === 'lyra') {
      if (!assets.isLyraReady()) {
        assets.onLyraReady(() => {
          if (this.currentHeroId === 'lyra') {
            this.setHero('lyra');
          }
        });
        return null;
      }
      const bundle = assets.createLyraInstance();
      if (!bundle) return null;
      const rig = new LyraRig(bundle);
      const controller = new LyraAnimationController(bundle, rig);
      controller.update(0.016, LYRA_IDLE_INPUT);

      const entry: PreviewEntry = {
        root: bundle.root,
        lyraController: controller,
        centerY: 1.18,
        height: 2.45,
      };
      this.measureBounds(entry);
      this.heroPivot.add(bundle.root);
      this.heroCache.set('lyra', entry);
      return entry;
    }

    if (heroId === 'vaelen') {
      if (!assets.isVaelenReady()) {
        assets.onVaelenReady(() => {
          if (this.currentHeroId === 'vaelen') {
            this.setHero('vaelen');
          }
        });
        return null;
      }
      const bundle = assets.createVaelenInstance();
      if (!bundle) return null;
      const rig = new VaelenRig(bundle);
      const controller = new VaelenAnimationController(bundle, rig);
      controller.update(0.016, VAELEN_IDLE_INPUT);

      const entry: PreviewEntry = {
        root: bundle.root,
        vaelenController: controller,
        centerY: 0.85,
        height: 1.75,
      };
      this.measureBounds(entry);
      this.heroPivot.add(bundle.root);
      this.heroCache.set('vaelen', entry);
      return entry;
    }

    if (heroId === 'mirella') {
      if (!assets.isMirellaReady()) {
        assets.onMirellaReady(() => {
          if (this.currentHeroId === 'mirella') {
            this.setHero('mirella');
          }
        });
        return null;
      }
      const bundle = assets.createMirellaInstance();
      if (!bundle) return null;
      const rig = new MirellaRig(bundle);
      const controller = new MirellaAnimationController(bundle, rig);
      controller.setPreviewMode(true);
      controller.update(0.016, MIRELLA_IDLE_INPUT);

      const entry: PreviewEntry = {
        root: bundle.root,
        mirellaController: controller,
        centerY: 1.18,
        height: 2.35,
      };
      this.measureBounds(entry);
      this.heroPivot.add(bundle.root);
      this.heroCache.set('mirella', entry);
      return entry;
    }

    if (heroId === 'bedpania') {
      if (!assets.isBedpaniaReady()) {
        assets.onBedpaniaReady(() => {
          if (this.currentHeroId === 'bedpania') {
            this.setHero('bedpania');
          }
        });
        return null;
      }
      const bundle = assets.createBedpaniaInstance();
      if (!bundle) return null;
      const rig = new BedpaniaRig(bundle);
      const controller = new BedpaniaAnimationController(bundle, rig);
      controller.update(0.016, BEDPANIA_IDLE_INPUT);

      const entry: PreviewEntry = {
        root: bundle.root,
        bedpaniaController: controller,
        centerY: 1.19,
        height: 2.38,
      };
      this.measureBounds(entry);
      this.heroPivot.add(bundle.root);
      this.heroCache.set('bedpania', entry);
      return entry;
    }

    if (heroId === 'sneaksworth') {
      if (!assets.isSneaksworthReady()) {
        assets.onSneaksworthReady(() => {
          if (this.currentHeroId === 'sneaksworth') this.setHero('sneaksworth');
        });
        return null;
      }
      const bundle = assets.createSneaksworthInstance();
      if (!bundle) return null;
      const rig = new SneaksworthRig(bundle);
      const controller = new SneaksworthAnimationController(bundle, rig);
      controller.update(0.016, SNEAKSWORTH_IDLE_INPUT);
      const entry: PreviewEntry = {
        root: bundle.root,
        sneaksworthController: controller,
        centerY: 1.14,
        height: 2.28,
      };
      this.measureBounds(entry);
      this.heroPivot.add(bundle.root);
      this.heroCache.set('sneaksworth', entry);
      return entry;
    }

    if (heroId === 'barnaby') {
      if (!assets.isBarnabyReady()) {
        assets.onBarnabyReady(() => {
          if (this.currentHeroId === 'barnaby') this.setHero('barnaby');
        });
        return null;
      }
      const bundle = assets.createBarnabyInstance();
      if (!bundle) return null;
      const rig = new BarnabyRig(bundle);
      const controller = new BarnabyAnimationController(bundle, rig);
      controller.update(0.016, BARNABY_IDLE_INPUT);
      const entry: PreviewEntry = {
        root: bundle.root,
        barnabyController: controller,
        centerY: 1.12,
        height: 2.24,
      };
      this.measureBounds(entry);
      this.heroPivot.add(bundle.root);
      this.heroCache.set('barnaby', entry);
      return entry;
    }

    if (heroId === 'reginald') {
      if (!assets.isReginaldReady()) {
        assets.onReginaldReady(() => {
          if (this.currentHeroId === 'reginald') this.setHero('reginald');
        });
        return null;
      }
      const bundle = assets.createReginaldInstance();
      if (!bundle) return null;
      const rig = new ReginaldRig(bundle);
      const controller = new ReginaldAnimationController(bundle, rig);
      controller.update(0.016, REGINALD_IDLE_INPUT);
      const entry: PreviewEntry = {
        root: bundle.root,
        reginaldController: controller,
        centerY: 1.27,
        height: 2.54,
      };
      this.measureBounds(entry);
      this.heroPivot.add(bundle.root);
      this.heroCache.set('reginald', entry);
      return entry;
    }

    return null;
  }

  private measureBounds(entry: PreviewEntry): void {
    entry.root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(entry.root);
    if (!box.isEmpty()) {
      const size = new THREE.Vector3();
      const center = new THREE.Vector3();
      box.getSize(size);
      box.getCenter(center);
      entry.height = THREE.MathUtils.clamp(size.y, 1.35, 3.0);
      entry.centerY = THREE.MathUtils.clamp(center.y, 0.65, 1.65);
    }
  }

  private frameCameraForEntry(entry: PreviewEntry): void {
    if (!this.camera) return;
    const fovRad = THREE.MathUtils.degToRad(this.camera.fov);
    const desiredSpan = entry.height * 1.24;
    const dist = desiredSpan / (2 * Math.tan(fovRad * 0.5));
    this.currentTargetY = entry.centerY + 0.04;
    this.currentCamHeight = entry.centerY + entry.height * 0.24;
    this.currentCamDist = Math.max(2.9, dist);
    this.camera.position.set(0, this.currentCamHeight, this.currentCamDist);
    this.camera.lookAt(0, this.currentTargetY, 0);
  }

  private updateSize(): void {
    if (!this.renderer || !this.camera) return;
    const rect = this.element.getBoundingClientRect();
    const w = Math.max(120, Math.round(rect.width));
    const h = Math.max(120, Math.round(rect.height));
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  private ensureLoop(): void {
    if (this.rafId !== null || !this.active || !this.webglAvailable) return;
    this.lastTickMs = performance.now();
    const tick = (now: number) => {
      if (!this.active) {
        this.rafId = null;
        return;
      }
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTickMs) / 1000));
      this.lastTickMs = now;
      this.elapsed += dt;

      if (this.heroPivot) {
        const idleSway = !this.isDragging && now >= this.manualPauseUntil
          ? Math.sin(this.elapsed * 0.75) * 0.065
          : 0;
        this.heroPivot.rotation.y = this.turntableYaw + idleSway;
      }

      if (this.torchLight) {
        this.torchLight.intensity =
          2.45 + Math.sin(this.elapsed * 5.7) * 0.28 + Math.cos(this.elapsed * 11.3) * 0.14;
      }

      const activeEntry = this.heroCache.get(this.currentHeroId);
      if (activeEntry) {
        if (activeEntry.garrikController) {
          activeEntry.garrikController.update(dt, GARRIK_IDLE_INPUT);
        } else if (activeEntry.lyraController) {
          activeEntry.lyraController.update(dt, LYRA_IDLE_INPUT);
        } else if (activeEntry.vaelenController) {
          activeEntry.vaelenController.update(dt, VAELEN_IDLE_INPUT);
        } else if (activeEntry.mirellaController) {
          activeEntry.mirellaController.update(dt, MIRELLA_IDLE_INPUT);
        } else if (activeEntry.bedpaniaController) {
          activeEntry.bedpaniaController.update(dt, BEDPANIA_IDLE_INPUT);
        } else if (activeEntry.sneaksworthController) {
          activeEntry.sneaksworthController.update(dt, SNEAKSWORTH_IDLE_INPUT);
        } else if (activeEntry.barnabyController) {
          activeEntry.barnabyController.update(dt, BARNABY_IDLE_INPUT);
        } else if (activeEntry.reginaldController) {
          activeEntry.reginaldController.update(dt, REGINALD_IDLE_INPUT);
        }
      }

      if (this.renderer && this.scene && this.camera) {
        this.renderer.render(this.scene, this.camera);
      }

      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  public dispose(): void {
    this.setActive(false);
    this.resizeObserver?.disconnect();
    this.envRT?.dispose();
    // Note: Do NOT dispose shared GLTF geometries/textures managed by AssetManager!
    this.renderer?.dispose();
    this.renderer = null;
  }
}
