import type {
  HeroAnimState,
  PlayerInputState,
  PlayerState,
  SpineGateState,
  TileData,
  WorldSnapshot,
} from '../../../shared/protocol';
import {
  compileSharedTopologyForTile,
  computeTileFeatureTopologyOverrides,
  getSharedTopologyZoneSpeedMult,
  getSharedTurfSpeedMultiplier,
  integratePlayerMovement,
  isWorldPointWalkable,
  type TileFeatureTopologyOverrides,
} from '../../../shared/playerPhysics';
import type { CompiledTileTopology } from '../../../shared/tileTopology';

/** Fixed-capacity ring buffer size (>2s of 30 Hz in-flight inputs). */
export const PREDICTION_RING_BUFFER_CAPACITY = 64;
/** Residuals smaller than 0.15 world units are silently accepted without visual snap/jitter. */
export const RECONCILE_SILENT_THRESHOLD = 0.15;
/** Reconciliation deltas >= 0.15u and < forced snap threshold converge smoothly within <= 80ms. */
export const RECONCILE_SMOOTH_DURATION_SEC = 0.08;
/** Large server displacements (dashes, knockbacks, teleports) yield/snap cleanly without fighting. */
export const RECONCILE_FORCED_SNAP_THRESHOLD = 2.5;
/** Nominal 30 Hz input poll interval. */
export const FIXED_INPUT_TICK_DT = 1 / 30;

const FORCED_MOVEMENT_ANIMS: ReadonlySet<HeroAnimState> = new Set([
  'vault',
  'skill_charge',
  'cast_baggage',
  'cast_lunge',
]);

export interface PendingInputEntry {
  seq: number;
  input: PlayerInputState;
  dt: number;
}

export interface PredictedLocalPose {
  x: number;
  z: number;
  vx: number;
  vz: number;
  aimAngle: number;
  isMoving: boolean;
}

export interface LiveMovementSample {
  moveX: number;
  moveZ: number;
  aimAngle: number;
}

function isCombatSnapshotPhase(phase: WorldSnapshot['phase']): boolean {
  return phase === 'playing' || phase === 'miniboss' || phase === 'extraction';
}

function defaultSpineGates(snapshot: WorldSnapshot): SpineGateState {
  return snapshot.matchState?.spineGates ?? { drawbridgeLowered: false };
}

/**
 * Client-side local hero movement predictor and server reconciler.
 *
 * - Runs the exact shared `integratePlayerMovement` and `isWorldPointWalkable` logic used by
 *   the authoritative server across tile seams, walls, interior micro-topology, and 45° bevels.
 * - Maintains a fixed-capacity ring buffer of unacknowledged inputs indexed by monotonic `seq`.
 * - Delivers immediate `<16ms` visual response on every animation frame while reconciling
 *   against `PlayerState.lastProcessedInputSeq`:
 *     - `< 0.15u` residual: silently accepted (zero micro-jitter).
 *     - `0.15u .. 2.5u` delta: smoothly converged over `<= 80ms`.
 *     - Forced server displacement (dashes, teleports, respawns, large knockbacks): clean snap/yield.
 */
export class MovementPredictor {
  private readonly ring: Array<PendingInputEntry | null> = new Array(
    PREDICTION_RING_BUFFER_CAPACITY
  ).fill(null);
  private ringHead = 0;
  private ringCount = 0;

  private initialized = false;
  private active = false;
  private trackedPlayerId: string | null = null;

  private simX = 0;
  private simZ = 0;
  private simVx = 0;
  private simVz = 0;
  private simAimAngle = 0;
  private isMovingLocally = false;

  private smoothOffsetX = 0;
  private smoothOffsetZ = 0;
  private smoothRemainingSec = 0;

  private unflushedDt = 0;
  private lastLiveSample: LiveMovementSample | null = null;

  private lastServerPos: { x: number; z: number } | null = null;
  private lastReconcileMs: number | null = null;

  // Cached tile grid & compiled topology (rebuilt only when static tiles revision/ref changes)
  private cachedTilesRef: TileData[] | null = null;
  private cachedTilesRevision = -1;
  private cachedTilesCount = -1;
  private tileByCoord: Map<string, TileData> = new Map();
  private compiledTopologyByTileId: Map<string, CompiledTileTopology | null> = new Map();

  public reset(): void {
    this.ring.fill(null);
    this.ringHead = 0;
    this.ringCount = 0;
    this.initialized = false;
    this.active = false;
    this.trackedPlayerId = null;
    this.simVx = 0;
    this.simVz = 0;
    this.isMovingLocally = false;
    this.smoothOffsetX = 0;
    this.smoothOffsetZ = 0;
    this.smoothRemainingSec = 0;
    this.unflushedDt = 0;
    this.lastLiveSample = null;
    this.lastServerPos = null;
    this.lastReconcileMs = null;
  }

  public isActive(): boolean {
    return this.initialized && this.active;
  }

  public getPendingCount(): number {
    return this.ringCount;
  }

  public getSmoothOffset(): { x: number; z: number; remainingSec: number } {
    return {
      x: this.smoothOffsetX,
      z: this.smoothOffsetZ,
      remainingSec: this.smoothRemainingSec,
    };
  }

  public getCurrentPose(): PredictedLocalPose | null {
    if (!this.initialized) return null;
    return {
      x: this.simX + this.smoothOffsetX,
      z: this.simZ + this.smoothOffsetZ,
      vx: this.simVx,
      vz: this.simVz,
      aimAngle: this.simAimAngle,
      isMoving: this.isMovingLocally,
    };
  }

  private pushRing(entry: PendingInputEntry): void {
    if (this.ringCount === PREDICTION_RING_BUFFER_CAPACITY) {
      // Overwrite oldest entry when ring is full
      this.ring[this.ringHead] = entry;
      this.ringHead = (this.ringHead + 1) % PREDICTION_RING_BUFFER_CAPACITY;
    } else {
      const tail = (this.ringHead + this.ringCount) % PREDICTION_RING_BUFFER_CAPACITY;
      this.ring[tail] = entry;
      this.ringCount += 1;
    }
  }

  private clearRing(): void {
    this.ring.fill(null);
    this.ringHead = 0;
    this.ringCount = 0;
  }

  private pruneAcked(ackSeq: number): void {
    while (this.ringCount > 0) {
      const entry = this.ring[this.ringHead];
      if (!entry || entry.seq <= ackSeq) {
        this.ring[this.ringHead] = null;
        this.ringHead = (this.ringHead + 1) % PREDICTION_RING_BUFFER_CAPACITY;
        this.ringCount -= 1;
      } else {
        break;
      }
    }
  }

  private forEachPending(fn: (entry: PendingInputEntry) => void): void {
    for (let i = 0; i < this.ringCount; i++) {
      const idx = (this.ringHead + i) % PREDICTION_RING_BUFFER_CAPACITY;
      const entry = this.ring[idx];
      if (entry) fn(entry);
    }
  }

  private ensureTileCache(snapshot: WorldSnapshot): void {
    const rev = snapshot.tilesRevision ?? -1;
    if (
      this.cachedTilesRef === snapshot.tiles &&
      this.cachedTilesRevision === rev &&
      this.cachedTilesCount === snapshot.tiles.length
    ) {
      return;
    }
    this.cachedTilesRef = snapshot.tiles;
    this.cachedTilesRevision = rev;
    this.cachedTilesCount = snapshot.tiles.length;
    this.tileByCoord.clear();
    this.compiledTopologyByTileId.clear();

    for (const tile of snapshot.tiles) {
      this.tileByCoord.set(`${tile.gridX},${tile.gridZ}`, tile);
    }
  }

  private getCompiledTopology = (tile: TileData): CompiledTileTopology | null => {
    if (this.compiledTopologyByTileId.has(tile.id)) {
      return this.compiledTopologyByTileId.get(tile.id) ?? null;
    }
    const compiled = compileSharedTopologyForTile(tile);
    this.compiledTopologyByTileId.set(tile.id, compiled);
    return compiled;
  };

  private getTile = (gx: number, gz: number): TileData | undefined => {
    return this.tileByCoord.get(`${gx},${gz}`);
  };

  private integrateStepOnSnapshot(
    state: PlayerState,
    input: PlayerInputState,
    snapshot: WorldSnapshot,
    overrides: TileFeatureTopologyOverrides,
    dt: number
  ): boolean {
    const gates = defaultSpineGates(snapshot);
    const isWalkable = (wx: number, wz: number, radius: number): boolean =>
      isWorldPointWalkable(wx, wz, radius, {
        getTile: this.getTile,
        gates,
        getCompiledTopology: this.getCompiledTopology,
        getOpenTopologyFeatureIds: (t) => overrides.openFeatureIdsByTile.get(t.id),
        getClosedTopologyFeatureIds: (t) =>
          t.collapseState === 'warning' || t.collapseState === 'collapsed'
            ? undefined
            : overrides.closedFeatureIdsByTile.get(t.id),
      });

    const turfMult = getSharedTurfSpeedMultiplier(state, this.getTile);
    const zoneMult = getSharedTopologyZoneSpeedMult(
      state,
      input.moveX,
      input.moveZ,
      this.getTile,
      this.getCompiledTopology,
      (tileId) => overrides.reversedSlipstreamTiles.has(tileId)
    );

    return integratePlayerMovement(
      state,
      input,
      snapshot.enemies,
      isWalkable,
      dt,
      turfMult,
      zoneMult
    );
  }

  private buildTempState(serverPlayer: PlayerState, x: number, z: number): PlayerState {
    return {
      ...serverPlayer,
      x,
      z,
      vx: this.simVx,
      vz: this.simVz,
      aimAngle: this.simAimAngle,
    };
  }

  private snapToServer(serverPlayer: PlayerState, active: boolean): void {
    this.initialized = true;
    this.active = active;
    this.trackedPlayerId = serverPlayer.id;
    this.simX = serverPlayer.x;
    this.simZ = serverPlayer.z;
    this.simVx = serverPlayer.vx;
    this.simVz = serverPlayer.vz;
    this.simAimAngle = serverPlayer.aimAngle;
    this.isMovingLocally = Math.hypot(serverPlayer.vx, serverPlayer.vz) > 0.1;
    this.smoothOffsetX = 0;
    this.smoothOffsetZ = 0;
    this.smoothRemainingSec = 0;
    this.unflushedDt = 0;
    this.clearRing();
    this.lastServerPos = { x: serverPlayer.x, z: serverPlayer.z };
  }

  /**
   * Advances client-side movement prediction on every animation frame (`<16ms` visual response)
   * and decays any smooth server reconciliation offset within `<= 80ms`.
   */
  public stepFrame(
    dt: number,
    liveSample: LiveMovementSample,
    snapshot: WorldSnapshot,
    localPlayerId: string
  ): PredictedLocalPose | null {
    const serverPlayer = snapshot.players.find((p) => p.id === localPlayerId);
    if (!serverPlayer) {
      this.reset();
      return null;
    }

    const canPredict =
      isCombatSnapshotPhase(snapshot.phase) &&
      serverPlayer.respawnTimer <= 0 &&
      !serverPlayer.extracted &&
      !serverPlayer.isPlacingTile;

    if (!canPredict) {
      this.snapToServer(serverPlayer, false);
      return this.getCurrentPose();
    }

    if (!this.initialized || !this.active || this.trackedPlayerId !== localPlayerId) {
      this.snapToServer(serverPlayer, true);
    }

    const clampedDt = Math.max(0, Math.min(0.1, dt));

    // Decay reconciliation visual offset smoothly over <= 80ms
    if (this.smoothRemainingSec > 0 && clampedDt > 0) {
      const frac = Math.min(1, clampedDt / this.smoothRemainingSec);
      this.smoothOffsetX *= 1 - frac;
      this.smoothOffsetZ *= 1 - frac;
      this.smoothRemainingSec = Math.max(0, this.smoothRemainingSec - clampedDt);
      if (
        this.smoothRemainingSec <= 1e-4 ||
        Math.hypot(this.smoothOffsetX, this.smoothOffsetZ) < 0.002
      ) {
        this.smoothOffsetX = 0;
        this.smoothOffsetZ = 0;
        this.smoothRemainingSec = 0;
      }
    }

    this.lastLiveSample = {
      moveX: liveSample.moveX,
      moveZ: liveSample.moveZ,
      aimAngle: liveSample.aimAngle,
    };

    if (clampedDt > 0) {
      this.ensureTileCache(snapshot);
      const overrides = computeTileFeatureTopologyOverrides(snapshot.tileFeatures);
      const temp = this.buildTempState(serverPlayer, this.simX, this.simZ);
      const syntheticInput: PlayerInputState = {
        moveX: liveSample.moveX,
        moveZ: liveSample.moveZ,
        aimAngle: liveSample.aimAngle,
        aimWorldX: 0,
        aimWorldZ: 0,
        primaryAttack: false,
        abilityQ: false,
        abilityE: false,
        abilityR: false,
        interact: false,
      };
      this.isMovingLocally = this.integrateStepOnSnapshot(
        temp,
        syntheticInput,
        snapshot,
        overrides,
        clampedDt
      );
      this.simX = temp.x;
      this.simZ = temp.z;
      this.simVx = temp.vx;
      this.simVz = temp.vz;
      this.simAimAngle = temp.aimAngle;
      this.unflushedDt = Math.min(0.1, this.unflushedDt + clampedDt);
    }

    return this.getCurrentPose();
  }

  /**
   * Records a sequenced `PlayerInputState` sent to the server in the ring buffer.
   * If no frame sub-steps accumulated since the last send (e.g. deterministic tick-driven caller),
   * advances predicted state by `fallbackDt` so simulation stays in lockstep with the buffer.
   */
  public recordInput(
    input: PlayerInputState,
    snapshot: WorldSnapshot,
    localPlayerId: string,
    fallbackDt: number = FIXED_INPUT_TICK_DT
  ): void {
    const serverPlayer = snapshot.players.find((p) => p.id === localPlayerId);
    if (!serverPlayer) return;

    const canPredict =
      isCombatSnapshotPhase(snapshot.phase) &&
      serverPlayer.respawnTimer <= 0 &&
      !serverPlayer.extracted &&
      !serverPlayer.isPlacingTile;
    if (!canPredict) return;

    if (!this.initialized || !this.active || this.trackedPlayerId !== localPlayerId) {
      this.snapToServer(serverPlayer, true);
    }

    let entryDt: number;
    if (this.unflushedDt > 1e-5) {
      entryDt = Math.min(0.1, this.unflushedDt);
      this.unflushedDt = 0;
    } else {
      entryDt = Math.max(0.001, Math.min(0.1, fallbackDt));
      this.ensureTileCache(snapshot);
      const overrides = computeTileFeatureTopologyOverrides(snapshot.tileFeatures);
      const temp = this.buildTempState(serverPlayer, this.simX, this.simZ);
      this.isMovingLocally = this.integrateStepOnSnapshot(temp, input, snapshot, overrides, entryDt);
      this.simX = temp.x;
      this.simZ = temp.z;
      this.simVx = temp.vx;
      this.simVz = temp.vz;
      this.simAimAngle = temp.aimAngle;
    }

    this.lastLiveSample = {
      moveX: input.moveX,
      moveZ: input.moveZ,
      aimAngle: input.aimAngle,
    };

    const seq = typeof input.seq === 'number' && Number.isFinite(input.seq) ? Math.floor(input.seq) : 0;
    this.pushRing({
      seq,
      input: { ...input, seq },
      dt: entryDt,
    });
  }

  /**
   * Reconciles predicted local position against an authoritative server `WorldSnapshot`.
   */
  public reconcile(
    snapshot: WorldSnapshot,
    localPlayerId: string,
    nowMs: number = Date.now()
  ): PredictedLocalPose | null {
    const serverPlayer = snapshot.players.find((p) => p.id === localPlayerId);
    if (!serverPlayer) {
      this.reset();
      return null;
    }

    const canPredict =
      isCombatSnapshotPhase(snapshot.phase) &&
      serverPlayer.respawnTimer <= 0 &&
      !serverPlayer.extracted &&
      !serverPlayer.isPlacingTile;

    if (!canPredict) {
      this.snapToServer(serverPlayer, false);
      this.lastReconcileMs = nowMs;
      return this.getCurrentPose();
    }

    if (!this.initialized || !this.active || this.trackedPlayerId !== localPlayerId) {
      this.snapToServer(serverPlayer, true);
      this.lastReconcileMs = nowMs;
      return this.getCurrentPose();
    }

    const snapshotDt =
      this.lastReconcileMs !== null
        ? Math.max(0.016, Math.min(0.25, (nowMs - this.lastReconcileMs) / 1000))
        : FIXED_INPUT_TICK_DT;
    this.lastReconcileMs = nowMs;

    const serverJumpDist = this.lastServerPos
      ? Math.hypot(serverPlayer.x - this.lastServerPos.x, serverPlayer.z - this.lastServerPos.z)
      : 0;
    this.lastServerPos = { x: serverPlayer.x, z: serverPlayer.z };

    const maxWalkStep = serverPlayer.moveSpeed * 2.2 * Math.max(0.05, snapshotDt) + 0.8;
    const isForcedServerMove =
      serverJumpDist > Math.max(2.2, maxWalkStep) ||
      (FORCED_MOVEMENT_ANIMS.has(serverPlayer.animState) && serverJumpDist > 1.2);

    const ackSeq = serverPlayer.lastProcessedInputSeq ?? 0;
    this.pruneAcked(ackSeq);

    // Replay all remaining unacknowledged inputs from authoritative server state
    this.ensureTileCache(snapshot);
    const overrides = computeTileFeatureTopologyOverrides(snapshot.tileFeatures);
    const replayState: PlayerState = {
      ...serverPlayer,
    };

    this.forEachPending((entry) => {
      this.integrateStepOnSnapshot(replayState, entry.input, snapshot, overrides, entry.dt);
    });

    if (this.unflushedDt > 1e-5 && this.lastLiveSample) {
      const liveReplayInput: PlayerInputState = {
        moveX: this.lastLiveSample.moveX,
        moveZ: this.lastLiveSample.moveZ,
        aimAngle: this.lastLiveSample.aimAngle,
        aimWorldX: 0,
        aimWorldZ: 0,
        primaryAttack: false,
        abilityQ: false,
        abilityE: false,
        abilityR: false,
        interact: false,
      };
      this.integrateStepOnSnapshot(
        replayState,
        liveReplayInput,
        snapshot,
        overrides,
        this.unflushedDt
      );
    }

    const reconciledX = replayState.x;
    const reconciledZ = replayState.z;

    const prevVisualX = this.simX + this.smoothOffsetX;
    const prevVisualZ = this.simZ + this.smoothOffsetZ;
    const errFromSim = Math.hypot(reconciledX - this.simX, reconciledZ - this.simZ);
    const visualErr = Math.hypot(reconciledX - prevVisualX, reconciledZ - prevVisualZ);

    if (isForcedServerMove || visualErr >= RECONCILE_FORCED_SNAP_THRESHOLD) {
      // Forced server displacement (dash, teleport, large knockback): yield/snap cleanly
      this.simX = reconciledX;
      this.simZ = reconciledZ;
      this.simVx = replayState.vx;
      this.simVz = replayState.vz;
      this.smoothOffsetX = 0;
      this.smoothOffsetZ = 0;
      this.smoothRemainingSec = 0;
    } else if (errFromSim < RECONCILE_SILENT_THRESHOLD) {
      // < 0.15u residual: silently accepted with zero snap or jitter
    } else {
      // Moderate delta (0.15u .. 2.5u): smoothly converge visual pose over <= 80ms
      this.simX = reconciledX;
      this.simZ = reconciledZ;
      this.simVx = replayState.vx;
      this.simVz = replayState.vz;
      this.smoothOffsetX = prevVisualX - reconciledX;
      this.smoothOffsetZ = prevVisualZ - reconciledZ;
      this.smoothRemainingSec = RECONCILE_SMOOTH_DURATION_SEC;
    }

    return this.getCurrentPose();
  }

  /**
   * Produces a non-mutating view of `serverPlayer` overlaid with the local hero's
   * predicted visual position, aim, and run/idle locomotion state.
   */
  public applyToPlayerState(serverPlayer: PlayerState): PlayerState {
    if (!this.initialized || !this.active || this.trackedPlayerId !== serverPlayer.id) {
      return serverPlayer;
    }
    const visualX = this.simX + this.smoothOffsetX;
    const visualZ = this.simZ + this.smoothOffsetZ;

    let animState = serverPlayer.animState;
    let vx = serverPlayer.vx;
    let vz = serverPlayer.vz;
    if (animState === 'idle' || animState === 'run') {
      if (this.isMovingLocally && (serverPlayer.rootTimer ?? 0) <= 0) {
        animState = 'run';
        vx = this.simVx;
        vz = this.simVz;
      } else {
        animState = 'idle';
        vx = 0;
        vz = 0;
      }
    }

    return {
      ...serverPlayer,
      x: visualX,
      z: visualZ,
      vx,
      vz,
      aimAngle: this.simAimAngle,
      animState,
    };
  }
}
