import * as THREE from 'three';
import { OpenExitSlot, TileData } from '../../../shared/protocol';
import { EdgeBlendingSolver, NeighborMap } from './EdgeBlendingSolver';
import { MistFogSystem } from './MistFogSystem';

/**
 * Module 4: FogAndEdgeBlendingRenderer
 * Unifies:
 *  - Multi-layer hovering mist & shadow fog-of-war over unrevealed [x] frontier slots
 *    and outer borders of placed 2x (48x48) tiles with smooth animated reveal transitions.
 *  - Neighbor-aware terrain color feathering & organic foliage/rock/water/path stitching
 *    across adjacent tile seams via EdgeBlendingSolver.
 */
export class FogAndEdgeBlendingRenderer {
  private readonly mistSystem: MistFogSystem;

  constructor(mistSystem?: MistFogSystem) {
    this.mistSystem = mistSystem ?? new MistFogSystem();
  }

  public get root(): THREE.Group {
    return this.mistSystem.root;
  }

  public setPlacementMode(active: boolean, openExits: OpenExitSlot[] = []): void {
    this.mistSystem.setPlacementMode(active, openExits);
  }

  public syncWorldFog(
    tiles: TileData[],
    snapImmediately = false,
    openExits: OpenExitSlot[] = []
  ): void {
    this.mistSystem.syncTiles(tiles, snapImmediately, openExits);
  }

  public update(elapsedSec: number, dt: number, camera: THREE.Camera): void {
    this.mistSystem.update(elapsedSec, dt, camera);
  }

  public blendGroundGeometry(
    geo: THREE.PlaneGeometry,
    tile: TileData,
    neighbors: NeighborMap
  ): void {
    EdgeBlendingSolver.applyBlendedTerrainColors(geo, tile, neighbors);
  }

  public buildBorderTransitions(tile: TileData, neighbors: NeighborMap): THREE.Group {
    return EdgeBlendingSolver.buildOrganicEdgeGroup(tile, neighbors);
  }
}
