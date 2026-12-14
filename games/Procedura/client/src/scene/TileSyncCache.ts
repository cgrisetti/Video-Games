/**
 * Client cache for the static tile list.
 *
 * The server may stop resending `tiles` / `tileFeatures` every tick and instead emit
 * `tiles_sync` whenever the tile revision changes. This cache keeps the latest payload
 * and fills it into snapshots that arrive without tiles, so every consumer sees one shape.
 * Pure: no DOM, no three.js.
 */
import type {
  TileData,
  TileFeatureState,
  TilesSyncPayload,
  WorldSnapshot,
  WorldSnapshotWire,
} from '../../../shared/protocol';

export class TileSyncCache {
  private tiles: TileData[] = [];
  private tileFeatures: TileFeatureState[] = [];
  private revision = -1;
  private hasData = false;
  private tilesById = new Map<string, TileData>();
  private featuresById = new Map<string, TileFeatureState>();

  private reindex(): void {
    this.tilesById = new Map(this.tiles.map((t) => [t.id, t]));
    this.featuresById = new Map(this.tileFeatures.map((f) => [f.id, f]));
  }

  /** Store a `tiles_sync` payload. Older revisions than the cached one are ignored. */
  public applySync(payload: TilesSyncPayload): boolean {
    if (this.hasData && payload.revision < this.revision) return false;
    if (this.hasData && payload.revision === this.revision) return false;
    this.tiles = payload.tiles;
    this.tileFeatures = payload.tileFeatures;
    this.revision = payload.revision;
    this.hasData = true;
    this.reindex();
    return true;
  }

  public getRevision(): number {
    return this.revision;
  }

  public hasCachedTiles(): boolean {
    return this.hasData;
  }

  /**
   * Return a snapshot whose `tiles` / `tileFeatures` are populated.
   * - Snapshot carries `tiles`: used as is (and mirrored into the cache so a later
   *   tile-less snapshot still renders the same map).
   * - Snapshot has none: the cached arrays are attached (same references every tick, so
   *   consumers can skip rebuilds while the revision is unchanged).
   */
  /**
   * Point an already-resolved snapshot at the current cache (call after applySync). Never re-run resolve()
   * on a resolved snapshot: its old tile array would look like a fresh full list and overwrite the cache.
   */
  public refresh(snapshot: WorldSnapshot): void {
    snapshot.tiles = this.tiles;
    snapshot.tileFeatures = this.tileFeatures;
  }

  public resolve(wire: WorldSnapshotWire): WorldSnapshot {
    const snapshot = wire as WorldSnapshot;
    if (Array.isArray(wire.tiles) && wire.tiles.length > 0) {
      // Snapshot carries the full tile list (server flag on): use it as is, and mirror it so a later
      // tile-less snapshot still renders the same map.
      if (wire.tiles !== this.tiles) {
        this.tiles = wire.tiles;
        this.tileFeatures = Array.isArray(wire.tileFeatures) ? wire.tileFeatures : [];
        this.reindex();
      }
      if (typeof wire.tilesRevision === 'number') this.revision = wire.tilesRevision;
      this.hasData = true;
      return snapshot;
    }
    // No (or an empty) tile list: attach the cached arrays (same references every tick, so consumers can
    // skip rebuilds), then write this tick's live turret / banner / chest / set-piece fields into them.
    // An empty list never means "the map is empty": fountains and the Crucible always exist.
    snapshot.tiles = this.tiles;
    snapshot.tileFeatures = this.tileFeatures;
    for (const live of wire.tileLive ?? []) {
      const tile = this.tilesById.get(live.id);
      if (tile) Object.assign(tile, live);
    }
    for (const live of wire.tileFeatureLive ?? []) {
      const feature = this.featuresById.get(live.id);
      if (feature) Object.assign(feature, live);
    }
    return snapshot;
  }
}
