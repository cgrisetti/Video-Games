import * as THREE from 'three';
import {
  OpenExitSlot,
  PlayerState,
  WorldSnapshot,
  oppositeDir,
  rotateExits,
} from '../../../shared/protocol';
import {
  EnemyMesh,
  FrontierGhostMesh,
  GroundTelegraphMesh,
  LocalAimTelegraphMesh,
  LootMesh,
  ProjectileMesh,
  SpawnerMesh,
} from '../entities/DungeonEntities';
import { HeroMesh } from '../entities/HeroMesh';
import { AssetManager } from '../three/AssetManager';
import { EarthquakeShockwaveFX } from '../three/ShockwaveFX';
import { AnimatedTileProps, FountainTileBuilder } from './FountainTileBuilder';

export class DungeonScene {
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly renderer: THREE.WebGLRenderer;
  private readonly dirLight: THREE.DirectionalLight;
  private readonly groundPlane: THREE.Plane;
  private readonly raycaster: THREE.Raycaster;
  private readonly mouseNdc: THREE.Vector2;

  private heroMeshes: Map<string, HeroMesh> = new Map();
  private tileGroups: Map<string, AnimatedTileProps> = new Map();
  private spawnerMeshes: Map<string, SpawnerMesh> = new Map();
  private enemyMeshes: Map<string, EnemyMesh> = new Map();
  private projectileMeshes: Map<string, ProjectileMesh> = new Map();
  private telegraphMeshes: Map<string, GroundTelegraphMesh> = new Map();
  private spawnedShockwaveIds: Set<string> = new Set();
  private activeShockwaves: EarthquakeShockwaveFX[] = [];
  private cameraShakeTimer = 0;
  private lootMeshes: Map<string, LootMesh> = new Map();
  private frontierGhosts: Map<string, FrontierGhostMesh> = new Map();
  private boardingZoneRing: THREE.Mesh;
  private localAimTelegraph: LocalAimTelegraphMesh;

  private cameraTarget: THREE.Vector3 = new THREE.Vector3(0, 0, 0);
  private latestAimPoint: THREE.Vector3 = new THREE.Vector3(0, 0, -4);
  private elapsed = 0;
  public onFrontierTileClicked: ((slot: OpenExitSlot) => void) | null = null;

  constructor(container: HTMLElement) {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0d0b10);
    // Subtle exponential distance fog tuned for angled 3/4 isometric MOBA view
    this.scene.fog = new THREE.FogExp2(0x0d0b10, 0.0125);

    this.camera = new THREE.PerspectiveCamera(
      42,
      window.innerWidth / window.innerHeight,
      0.5,
      180
    );
    // Angled 3/4 isometric MOBA pitch (~51 deg)
    this.camera.position.set(0, 21.5, 17.5);
    this.camera.lookAt(0, 0, 0);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.18;
    container.appendChild(this.renderer.domElement);

    // Preload Thane Garrik's 3D Meshy AI GLB asset right away
    AssetManager.getInstance().preloadGarrik().catch(() => {});

    // Procedural Torchlight & Twilight PMREM Environment Map so Mithril plate armor reflects warm highlights!
    this.buildMithrilEnvironmentMap();

    // Larry Elmore x Descent Lighting: Warm torchlight/sunlight + cool twilight shadow fill
    const hemiLight = new THREE.HemisphereLight(0xe4c290, 0x1e182e, 0.8);
    this.scene.add(hemiLight);

    this.dirLight = new THREE.DirectionalLight(0xffe3b8, 1.45);
    this.dirLight.position.set(16, 28, 14);
    this.dirLight.castShadow = true;
    this.dirLight.shadow.mapSize.width = 2048;
    this.dirLight.shadow.mapSize.height = 2048;
    this.dirLight.shadow.camera.near = 2;
    this.dirLight.shadow.camera.far = 110;
    const d = 32;
    this.dirLight.shadow.camera.left = -d;
    this.dirLight.shadow.camera.right = d;
    this.dirLight.shadow.camera.top = d;
    this.dirLight.shadow.camera.bottom = -d;
    this.scene.add(this.dirLight);

    // Central Fountain Zeppelin Extraction Boarding Zone Ring
    const ringGeo = new THREE.RingGeometry(3.5, 4.35, 40);
    ringGeo.rotateX(-Math.PI / 2);
    this.boardingZoneRing = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.88,
      })
    );
    this.boardingZoneRing.position.y = 0.08;
    this.boardingZoneRing.visible = false;
    this.scene.add(this.boardingZoneRing);

    // Live Ground-Plane Skillshot Telegraph
    this.localAimTelegraph = new LocalAimTelegraphMesh();
    this.scene.add(this.localAimTelegraph.root);

    this.groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this.raycaster = new THREE.Raycaster();
    this.mouseNdc = new THREE.Vector2(0, 0);

    window.addEventListener('resize', () => this.onResize());
    window.addEventListener('mousemove', (e) => {
      this.mouseNdc.x = (e.clientX / window.innerWidth) * 2 - 1;
      this.mouseNdc.y = -(e.clientY / window.innerHeight) * 2 + 1;
    });

    this.renderer.domElement.addEventListener('click', () => {
      if (this.frontierGhosts.size === 0 || !this.onFrontierTileClicked) return;
      this.raycaster.setFromCamera(this.mouseNdc, this.camera);
      const targets: THREE.Object3D[] = [];
      for (const ghost of this.frontierGhosts.values()) {
        targets.push(...ghost.root.children);
      }
      const hits = this.raycaster.intersectObjects(targets, false);
      if (hits.length > 0) {
        const slot = hits[0].object.userData.frontierSlot as OpenExitSlot | undefined;
        if (slot) {
          this.onFrontierTileClicked(slot);
        }
      }
    });
  }

  private onResize(): void {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  }

  private buildMithrilEnvironmentMap(): void {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color(0x1b1520);

    // Warm torchlight amber panels & cool twilight sky panel to give Mithril armor rich specular reflection
    const amberPanel = new THREE.Mesh(
      new THREE.PlaneGeometry(14, 14),
      new THREE.MeshBasicMaterial({ color: 0xffb85c, side: THREE.DoubleSide })
    );
    amberPanel.position.set(10, 6, 8);
    amberPanel.lookAt(0, 0, 0);

    const torchPanel2 = new THREE.Mesh(
      new THREE.PlaneGeometry(10, 10),
      new THREE.MeshBasicMaterial({ color: 0xf5842a, side: THREE.DoubleSide })
    );
    torchPanel2.position.set(-10, 4, -8);
    torchPanel2.lookAt(0, 0, 0);

    const moonlightPanel = new THREE.Mesh(
      new THREE.PlaneGeometry(18, 18),
      new THREE.MeshBasicMaterial({ color: 0x7aa2d4, side: THREE.DoubleSide })
    );
    moonlightPanel.position.set(0, 14, -4);
    moonlightPanel.lookAt(0, 0, 0);

    envScene.add(amberPanel, torchPanel2, moonlightPanel);
    const envRT = pmrem.fromScene(envScene, 0.04);
    this.scene.environment = envRT.texture;
    pmrem.dispose();
  }

  public getAimRayForPlayer(player: PlayerState | undefined): {
    aimAngle: number;
    aimWorldX: number;
    aimWorldZ: number;
  } {
    if (!player) {
      return { aimAngle: 0, aimWorldX: 0, aimWorldZ: 0 };
    }
    this.raycaster.setFromCamera(this.mouseNdc, this.camera);
    const hitPoint = new THREE.Vector3();
    const hit = this.raycaster.ray.intersectPlane(this.groundPlane, hitPoint);
    if (!hit) {
      return {
        aimAngle: player.aimAngle,
        aimWorldX: player.x + Math.sin(player.aimAngle) * 5,
        aimWorldZ: player.z + Math.cos(player.aimAngle) * 5,
      };
    }
    this.latestAimPoint.copy(hitPoint);
    const aimAngle = Math.atan2(hitPoint.x - player.x, hitPoint.z - player.z);
    return {
      aimAngle,
      aimWorldX: Number(hitPoint.x.toFixed(2)),
      aimWorldZ: Number(hitPoint.z.toFixed(2)),
    };
  }

  public syncSnapshot(snapshot: WorldSnapshot, localPlayerId: string | null, dt: number): void {
    this.elapsed += dt;
    const zeppelinOverFountain = Boolean(snapshot.zeppelin && snapshot.zeppelin.arrived);

    // 1. Sync Tiles
    const activeTileIds = new Set<string>();
    const tileMap = new Map<string, (typeof snapshot.tiles)[number]>();
    for (const tile of snapshot.tiles) {
      activeTileIds.add(tile.id);
      tileMap.set(tile.id, tile);
      if (!this.tileGroups.has(tile.id)) {
        const built = FountainTileBuilder.build(tile);
        this.tileGroups.set(tile.id, built);
        this.scene.add(built.root);
      }
    }

    for (const [id, group] of this.tileGroups.entries()) {
      if (!activeTileIds.has(id)) {
        this.scene.remove(group.root);
        this.tileGroups.delete(id);
      } else {
        const latest = tileMap.get(id)!;
        group.update(this.elapsed, latest, zeppelinOverFountain);
      }
    }

    // 2. Sync Players
    const activePlayerIds = new Set<string>();
    let localPlayer: PlayerState | undefined;

    for (const player of snapshot.players) {
      activePlayerIds.add(player.id);
      const isLocal = player.id === localPlayerId;
      if (isLocal) {
        localPlayer = player;
      }

      let mesh = this.heroMeshes.get(player.id);
      if (!mesh) {
        mesh = new HeroMesh(player, isLocal);
        this.heroMeshes.set(player.id, mesh);
        this.scene.add(mesh.root);
      }
      mesh.root.visible = player.respawnTimer <= 0 && !player.extracted;
      mesh.syncFromState(player, isLocal, dt);
    }

    for (const [id, mesh] of this.heroMeshes.entries()) {
      if (!activePlayerIds.has(id)) {
        this.scene.remove(mesh.root);
        this.heroMeshes.delete(id);
      }
    }

    // Update Local Ground-Plane Skillshot Telegraph
    const showAim =
      Boolean(localPlayer) &&
      snapshot.phase !== 'lobby' &&
      snapshot.phase !== 'countdown' &&
      snapshot.phase !== 'gameover' &&
      localPlayer!.respawnTimer <= 0 &&
      !localPlayer!.extracted;

    const aimRay = this.getAimRayForPlayer(localPlayer);
    this.localAimTelegraph.update(
      localPlayer,
      aimRay.aimWorldX,
      aimRay.aimWorldZ,
      aimRay.aimAngle,
      showAim
    );

    // 3. Sync Mob Spawners
    const activeSpawnerIds = new Set<string>();
    for (const sp of snapshot.spawners) {
      activeSpawnerIds.add(sp.id);
      let mesh = this.spawnerMeshes.get(sp.id);
      if (!mesh) {
        mesh = new SpawnerMesh(sp);
        this.spawnerMeshes.set(sp.id, mesh);
        this.scene.add(mesh.root);
      }
      mesh.sync(sp, this.elapsed);
    }
    for (const [id, mesh] of this.spawnerMeshes.entries()) {
      if (!activeSpawnerIds.has(id)) {
        this.scene.remove(mesh.root);
        this.spawnerMeshes.delete(id);
      }
    }

    // 4. Sync Enemies & Miniboss
    const activeEnemyIds = new Set<string>();
    for (const en of snapshot.enemies) {
      activeEnemyIds.add(en.id);
      let mesh = this.enemyMeshes.get(en.id);
      if (!mesh) {
        mesh = new EnemyMesh(en);
        this.enemyMeshes.set(en.id, mesh);
        this.scene.add(mesh.root);
      }
      mesh.sync(en, dt);
    }
    for (const [id, mesh] of this.enemyMeshes.entries()) {
      if (!activeEnemyIds.has(id)) {
        this.scene.remove(mesh.root);
        this.enemyMeshes.delete(id);
      }
    }

    // 5. Sync Projectiles & Slash/Nova VFX
    const activeProjIds = new Set<string>();
    for (const pr of snapshot.projectiles) {
      activeProjIds.add(pr.id);
      let mesh = this.projectileMeshes.get(pr.id);
      if (!mesh) {
        mesh = new ProjectileMesh(pr);
        this.projectileMeshes.set(pr.id, mesh);
        this.scene.add(mesh.root);
      }
      mesh.sync(pr);
    }
    for (const [id, mesh] of this.projectileMeshes.entries()) {
      if (!activeProjIds.has(id)) {
        this.scene.remove(mesh.root);
        this.projectileMeshes.delete(id);
      }
    }

    // 6. Sync Authoritative Ground Telegraphs (Meteor Call, Blizzard, Flame Wall, Boss Smash, Earthquake Shockwave)
    const activeTgIds = new Set<string>();
    for (const tg of snapshot.telegraphs || []) {
      activeTgIds.add(tg.id);
      if (tg.kind === 'earthquake_shockwave') {
        if (!this.spawnedShockwaveIds.has(tg.id)) {
          this.spawnedShockwaveIds.add(tg.id);
          const fx = new EarthquakeShockwaveFX(tg.x, tg.z, tg.radius);
          this.activeShockwaves.push(fx);
          this.scene.add(fx.root);
          this.cameraShakeTimer = 0.36;
        }
        continue;
      }

      let mesh = this.telegraphMeshes.get(tg.id);
      if (!mesh) {
        mesh = new GroundTelegraphMesh(tg);
        this.telegraphMeshes.set(tg.id, mesh);
        this.scene.add(mesh.root);
      }
      mesh.sync(tg);
    }
    for (const [id, mesh] of this.telegraphMeshes.entries()) {
      if (!activeTgIds.has(id)) {
        this.scene.remove(mesh.root);
        this.telegraphMeshes.delete(id);
      }
    }

    // Update active Earthquake Shockwave Shaders & Stone Debris Particles
    for (let i = this.activeShockwaves.length - 1; i >= 0; i--) {
      const alive = this.activeShockwaves[i].update(dt);
      if (!alive) {
        this.scene.remove(this.activeShockwaves[i].root);
        this.activeShockwaves[i].dispose();
        this.activeShockwaves.splice(i, 1);
      }
    }

    // 7. Sync Loot & Power-Ups
    const activeLootIds = new Set<string>();
    for (const lt of snapshot.loot) {
      activeLootIds.add(lt.id);
      let mesh = this.lootMeshes.get(lt.id);
      if (!mesh) {
        mesh = new LootMesh(lt);
        this.lootMeshes.set(lt.id, mesh);
        this.scene.add(mesh.root);
      }
      mesh.update(this.elapsed);
    }
    for (const [id, mesh] of this.lootMeshes.entries()) {
      if (!activeLootIds.has(id)) {
        this.scene.remove(mesh.root);
        this.lootMeshes.delete(id);
      }
    }

    // 8. Sync Frontier Ghost Tiles when local player holds a 2-Tile Strategic Draft
    const activeGhostKeys = new Set<string>();
    if (localPlayer && localPlayer.pendingDraft) {
      const draft = localPlayer.pendingDraft;
      const chosenOption = draft.options[draft.selectedIndex] || draft.options[0];
      const rotatedExits = rotateExits(chosenOption.baseExits, draft.rotation);
      for (const slot of snapshot.openExits) {
        const needed = oppositeDir(slot.fromDir);
        if (rotatedExits.includes(needed)) {
          const key = `${slot.gridX},${slot.gridZ}`;
          activeGhostKeys.add(key);
          let ghost = this.frontierGhosts.get(key);
          if (!ghost) {
            ghost = new FrontierGhostMesh(slot);
            this.frontierGhosts.set(key, ghost);
            this.scene.add(ghost.root);
          }
          ghost.update(this.elapsed);
        }
      }
    }
    for (const [key, ghost] of this.frontierGhosts.entries()) {
      if (!activeGhostKeys.has(key)) {
        this.scene.remove(ghost.root);
        this.frontierGhosts.delete(key);
      }
    }

    // 9. Central Fountain Zeppelin Boarding Zone Ring
    if (zeppelinOverFountain) {
      this.boardingZoneRing.visible = true;
      this.boardingZoneRing.position.set(
        snapshot.zeppelin.worldX,
        0.1,
        snapshot.zeppelin.worldZ
      );
      this.boardingZoneRing.scale.setScalar(1 + Math.sin(this.elapsed * 4.5) * 0.06);
    } else {
      this.boardingZoneRing.visible = false;
    }

    // 10. Angled Isometric 3/4 MOBA Follow Camera
    const targetX =
      localPlayer && snapshot.phase !== 'lobby' && localPlayer.respawnTimer <= 0
        ? localPlayer.x
        : 0;
    const targetZ =
      localPlayer && snapshot.phase !== 'lobby' && localPlayer.respawnTimer <= 0
        ? localPlayer.z
        : 0;

    const camLerp = Math.min(1, dt * 8.5);
    this.cameraTarget.x += (targetX - this.cameraTarget.x) * camLerp;
    this.cameraTarget.z += (targetZ - this.cameraTarget.z) * camLerp;

    const camOffset = snapshot.phase === 'lobby' ? { y: 17.5, z: 16.0 } : { y: 21.5, z: 17.2 };
    let shakeX = 0;
    let shakeY = 0;
    if (this.cameraShakeTimer > 0) {
      this.cameraShakeTimer = Math.max(0, this.cameraShakeTimer - dt);
      const amp = (this.cameraShakeTimer / 0.36) * 0.55;
      shakeX = (Math.random() - 0.5) * amp;
      shakeY = (Math.random() - 0.5) * amp;
    }

    this.camera.position.set(
      this.cameraTarget.x + shakeX,
      camOffset.y + shakeY,
      this.cameraTarget.z + camOffset.z
    );
    this.camera.lookAt(this.cameraTarget.x, 0.5, this.cameraTarget.z);

    this.dirLight.position.set(this.cameraTarget.x + 16, 28, this.cameraTarget.z + 14);
    this.dirLight.target.position.set(this.cameraTarget.x, 0, this.cameraTarget.z);
    this.dirLight.target.updateMatrixWorld();
  }

  public render(): void {
    this.renderer.render(this.scene, this.camera);
  }
}
