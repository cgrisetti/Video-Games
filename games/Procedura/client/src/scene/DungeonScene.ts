import * as THREE from 'three';
import {
  OpenExitSlot,
  PlayerState,
  TileData,
  WorldSnapshot,
  cardCanAttachToSlot,
} from '../../../shared/protocol';
import {
  EnemyMesh,
  FrontierGhostMesh,
  GroundTelegraphMesh,
  LocalAimTelegraphMesh,
  LootMesh,
  ProjectileMesh,
  ResourceNodeMesh,
  ShrineHazardMesh,
  SpawnerMesh,
} from '../entities/DungeonEntities';
import { HeroMesh } from '../entities/HeroMesh';
import { AssetManager } from '../three/AssetManager';
import { EarthquakeShockwaveFX } from '../three/ShockwaveFX';
import { NeighborMap } from './EdgeBlendingSolver';
import { AnimatedTileProps, FountainTileBuilder } from './FountainTileBuilder';
import { MistFogSystem } from './MistFogSystem';

export class DungeonScene {
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly renderer: THREE.WebGLRenderer;
  private readonly dirLight: THREE.DirectionalLight;
  private readonly groundPlane: THREE.Plane;
  private readonly raycaster: THREE.Raycaster;
  private readonly mouseNdc: THREE.Vector2;

  private readonly mistFogSystem: MistFogSystem;
  private heroMeshes: Map<string, HeroMesh> = new Map();
  private tileGroups: Map<string, AnimatedTileProps> = new Map();
  private tileNeighborSigs: Map<string, string> = new Map();
  private resourceMeshes: Map<string, ResourceNodeMesh> = new Map();
  private shrineMeshes: Map<string, ShrineHazardMesh> = new Map();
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
  private latestAimPoint: THREE.Vector3 = new THREE.Vector3(0, 0, -6);
  private readonly tmpMuzzlePos: THREE.Vector3 = new THREE.Vector3();
  private elapsed = 0;
  private hadTilesSyncedBefore = false;
  public onFrontierTileClicked: ((slot: OpenExitSlot) => void) | null = null;

  constructor(container: HTMLElement) {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0b0913);
    // Gentle distance fog so the multi-layered hovering MistFogSystem commands the atmosphere
    this.scene.fog = new THREE.FogExp2(0x0b0913, 0.0052);

    this.camera = new THREE.PerspectiveCamera(
      44,
      window.innerWidth / window.innerHeight,
      0.5,
      280
    );
    // Preserved angled 3/4 isometric MOBA camera feel, framed cleanly for 2x (48x48) tiles
    this.camera.position.set(0, 27.0, 22.0);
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

    AssetManager.getInstance().preloadGarrik().catch(() => {});
    AssetManager.getInstance().preloadLyra().catch(() => {});
    this.buildMithrilEnvironmentMap();

    // Warm torchlight/sunlight + cool twilight shadow fill
    const hemiLight = new THREE.HemisphereLight(0xe8c998, 0x1e1830, 0.85);
    this.scene.add(hemiLight);

    this.dirLight = new THREE.DirectionalLight(0xffe5bc, 1.48);
    this.dirLight.position.set(22, 38, 18);
    this.dirLight.castShadow = true;
    this.dirLight.shadow.mapSize.width = 2048;
    this.dirLight.shadow.mapSize.height = 2048;
    this.dirLight.shadow.camera.near = 2;
    this.dirLight.shadow.camera.far = 160;
    const d = 54;
    this.dirLight.shadow.camera.left = -d;
    this.dirLight.shadow.camera.right = d;
    this.dirLight.shadow.camera.top = d;
    this.dirLight.shadow.camera.bottom = -d;
    this.scene.add(this.dirLight);

    // Multi-layered Hovering Mist & Shadow Fog of War System
    this.mistFogSystem = new MistFogSystem();
    this.scene.add(this.mistFogSystem.root);

    // 2x-Scaled Central Fountain Zeppelin Extraction Boarding Zone Ring (radius 7.2)
    const ringGeo = new THREE.RingGeometry(6.1, 7.2, 48);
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
    this.boardingZoneRing.position.y = 0.14;
    this.boardingZoneRing.visible = false;
    this.scene.add(this.boardingZoneRing);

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
        aimWorldX: player.x + Math.sin(player.aimAngle) * 6,
        aimWorldZ: player.z + Math.cos(player.aimAngle) * 6,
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

  private getNeighborsForTile(
    tile: TileData,
    byCoord: Map<string, TileData>
  ): { neighbors: NeighborMap; sig: string } {
    const N = byCoord.get(`${tile.gridX},${tile.gridZ - 1}`);
    const E = byCoord.get(`${tile.gridX + 1},${tile.gridZ}`);
    const S = byCoord.get(`${tile.gridX},${tile.gridZ + 1}`);
    const W = byCoord.get(`${tile.gridX - 1},${tile.gridZ}`);

    const sig = [N, E, S, W]
      .map((nb) => (nb ? `${nb.id}:${nb.biome}:${nb.exits.join('')}` : '_'))
      .join('|');

    return {
      neighbors: { N, E, S, W },
      sig,
    };
  }

  public syncSnapshot(
    snapshot: WorldSnapshot,
    localPlayerId: string | null,
    dt: number,
    aimOverride?: { aimAngle: number; aimWorldX: number; aimWorldZ: number } | null
  ): void {
    this.elapsed += dt;
    const zeppelinOverFountain = Boolean(snapshot.zeppelin && snapshot.zeppelin.arrived);

    // 1. Sync Tiles with Organic Neighbor-Stitching
    const activeTileIds = new Set<string>();
    const tileMap = new Map<string, TileData>();
    const byCoord = new Map<string, TileData>();

    for (const tile of snapshot.tiles) {
      activeTileIds.add(tile.id);
      tileMap.set(tile.id, tile);
      byCoord.set(`${tile.gridX},${tile.gridZ}`, tile);
    }

    for (const tile of snapshot.tiles) {
      const { neighbors, sig } = this.getNeighborsForTile(tile, byCoord);
      if (!this.tileGroups.has(tile.id)) {
        const built = FountainTileBuilder.build(tile, neighbors);
        this.tileGroups.set(tile.id, built);
        this.tileNeighborSigs.set(tile.id, sig);
        this.scene.add(built.root);
      } else if (this.tileNeighborSigs.get(tile.id) !== sig) {
        // Adjacent tile appeared/changed — organically restitch terrain colors & edge transitions!
        this.tileGroups.get(tile.id)!.restitch(tile, neighbors);
        this.tileNeighborSigs.set(tile.id, sig);
      }
    }

    for (const [id, group] of this.tileGroups.entries()) {
      if (!activeTileIds.has(id)) {
        this.scene.remove(group.root);
        this.tileGroups.delete(id);
        this.tileNeighborSigs.delete(id);
      } else {
        const latest = tileMap.get(id)!;
        group.update(this.elapsed, latest, zeppelinOverFountain);
      }
    }

    // 1B. Sync Multi-Layered Hovering Mist & Shadow Fog of War
    this.mistFogSystem.syncTiles(snapshot.tiles, !this.hadTilesSyncedBefore);
    this.hadTilesSyncedBefore = true;
    this.mistFogSystem.update(this.elapsed, dt, this.camera);

    // 1C. Sync Resource Nodes & Shrines/Hazards
    const activeResIds = new Set<string>();
    for (const res of snapshot.resources || []) {
      activeResIds.add(res.id);
      let mesh = this.resourceMeshes.get(res.id);
      if (!mesh) {
        mesh = new ResourceNodeMesh(res);
        this.resourceMeshes.set(res.id, mesh);
        this.scene.add(mesh.root);
      }
      mesh.sync(res, this.elapsed);
    }
    for (const [id, mesh] of this.resourceMeshes.entries()) {
      if (!activeResIds.has(id)) {
        this.scene.remove(mesh.root);
        this.resourceMeshes.delete(id);
      }
    }

    const activeShrineIds = new Set<string>();
    for (const sh of snapshot.shrines || []) {
      activeShrineIds.add(sh.id);
      let mesh = this.shrineMeshes.get(sh.id);
      if (!mesh) {
        mesh = new ShrineHazardMesh(sh);
        this.shrineMeshes.set(sh.id, mesh);
        this.scene.add(mesh.root);
      }
      mesh.sync(sh, this.elapsed);
    }
    for (const [id, mesh] of this.shrineMeshes.entries()) {
      if (!activeShrineIds.has(id)) {
        this.scene.remove(mesh.root);
        this.shrineMeshes.delete(id);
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
      mesh.root.visible = !player.extracted;
      mesh.syncFromState(player, isLocal, dt);
    }

    for (const [id, mesh] of this.heroMeshes.entries()) {
      if (!activePlayerIds.has(id)) {
        this.scene.remove(mesh.root);
        this.heroMeshes.delete(id);
      }
    }

    // Update Local Ground-Plane Skillshot Telegraph (hidden during lobby/draft/countdown/frozen placement)
    const showAim =
      Boolean(localPlayer) &&
      (snapshot.phase === 'playing' ||
        snapshot.phase === 'miniboss' ||
        snapshot.phase === 'extraction') &&
      localPlayer!.respawnTimer <= 0 &&
      !localPlayer!.extracted &&
      !localPlayer!.isPlacingTile;

    const aimRay = aimOverride || this.getAimRayForPlayer(localPlayer);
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
        let muzzleOrigin: THREE.Vector3 | undefined;
        if (pr.kind === 'arrow' || pr.kind === 'hunters_mark') {
          const ownerMesh = this.heroMeshes.get(pr.ownerId);
          if (ownerMesh && ownerMesh.getMuzzleWorldPosition(this.tmpMuzzlePos)) {
            muzzleOrigin = this.tmpMuzzlePos;
          }
        }
        mesh = new ProjectileMesh(pr, muzzleOrigin);
        this.projectileMeshes.set(pr.id, mesh);
        this.scene.add(mesh.root);
      }
      mesh.sync(pr, dt);
    }
    for (const [id, mesh] of this.projectileMeshes.entries()) {
      if (!activeProjIds.has(id)) {
        this.scene.remove(mesh.root);
        this.projectileMeshes.delete(id);
      }
    }

    // 6. Sync Ground Telegraphs & Earthquake Shockwaves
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

    for (let i = this.activeShockwaves.length - 1; i >= 0; i--) {
      const alive = this.activeShockwaves[i].update(dt);
      if (!alive) {
        this.scene.remove(this.activeShockwaves[i].root);
        this.activeShockwaves[i].dispose();
        this.activeShockwaves.splice(i, 1);
      }
    }

    // 7. Sync Loot & Power-Ups (including tile_scroll pickups!)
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

    // 8. Sync 3D Frontier Ghost Tiles when local player holds an active tile draft
    const activeGhostKeys = new Set<string>();
    if (localPlayer && localPlayer.pendingDraft) {
      const draft = localPlayer.pendingDraft;
      const chosenOption = draft.options[draft.selectedIndex] || draft.options[0];
      if (chosenOption) {
        for (const slot of snapshot.openExits) {
          if (cardCanAttachToSlot(chosenOption.baseExits, draft.rotation, slot)) {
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
        0.14,
        snapshot.zeppelin.worldZ
      );
      this.boardingZoneRing.scale.setScalar(1 + Math.sin(this.elapsed * 4.5) * 0.05);
    } else {
      this.boardingZoneRing.visible = false;
    }

    // 10. Angled Isometric 3/4 MOBA Follow Camera (scaled smoothly for 2x tiles + dramatic countdown sweep)
    const isPrePlay =
      snapshot.phase === 'lobby' ||
      snapshot.phase === 'deck_vote' ||
      snapshot.phase === 'opening_draft';
    const isCountdown = snapshot.phase === 'countdown';

    const targetX =
      localPlayer && !isPrePlay && !isCountdown && localPlayer.respawnTimer <= 0
        ? localPlayer.x
        : 0;
    const targetZ =
      localPlayer && !isPrePlay && !isCountdown && localPlayer.respawnTimer <= 0
        ? localPlayer.z
        : 0;

    const camLerp = Math.min(1, dt * 8.5);
    this.cameraTarget.x += (targetX - this.cameraTarget.x) * camLerp;
    this.cameraTarget.z += (targetZ - this.cameraTarget.z) * camLerp;

    let camOffset = { y: 27.0, z: 22.0 };
    if (isPrePlay) {
      camOffset = { y: 25.0, z: 24.0 };
    } else if (isCountdown) {
      // Dramatic zoom-in from high overview down toward the Fountain during the 5-to-1 countdown!
      const t = Math.max(0, Math.min(1, snapshot.countdownSeconds / 5.0));
      camOffset = {
        y: 27.0 + t * 28.0,
        z: 22.0 + t * 24.0,
      };
    }

    let shakeX = 0;
    let shakeY = 0;
    if (this.cameraShakeTimer > 0) {
      this.cameraShakeTimer = Math.max(0, this.cameraShakeTimer - dt);
      const amp = (this.cameraShakeTimer / 0.36) * 0.65;
      shakeX = (Math.random() - 0.5) * amp;
      shakeY = (Math.random() - 0.5) * amp;
    }

    this.camera.position.set(
      this.cameraTarget.x + shakeX,
      camOffset.y + shakeY,
      this.cameraTarget.z + camOffset.z
    );
    this.camera.lookAt(this.cameraTarget.x, 0.6, this.cameraTarget.z);

    this.dirLight.position.set(this.cameraTarget.x + 22, 38, this.cameraTarget.z + 18);
    this.dirLight.target.position.set(this.cameraTarget.x, 0, this.cameraTarget.z);
    this.dirLight.target.updateMatrixWorld();
  }

  public render(): void {
    this.renderer.render(this.scene, this.camera);
  }
}
