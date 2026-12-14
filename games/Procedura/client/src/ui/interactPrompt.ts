import {
  TILE_WORLD_SIZE,
  type PlayerState,
  type TileData,
  type TileFeatureKind,
  type TileFeatureState,
} from '../../../shared/protocol.js';
import {
  SHOPS,
  TILE_SHOP_PROMPT_RANGE,
  getTileShopAnchor,
  getTileShopId,
  isForwardUpgradeShopTile,
  isTileShopOpenFor,
  type ShopId,
} from '../../../shared/shopCatalog.js';
import { TILE_FEATURE_CONFIG } from '../../../shared/tileFeatures.js';

export type InteractTargetKind = 'waystone_chest' | 'landmark_shop' | 'set_piece';

export interface ResolvedInteractPrompt {
  kind: InteractTargetKind;
  keycap: 'F';
  label: string;
  disabled: boolean;
  accent: string;
  tileId?: string;
  shopId?: ShopId;
  forwardShop?: boolean;
  featureId?: string;
}

const WAYSTONE_CHEST_INTERACT_RANGE = 5.8;
const SET_PIECE_INTERACT_MIN_RANGE = 3.8;

const F_INTERACTABLE_FEATURES: ReadonlySet<TileFeatureKind> = new Set<TileFeatureKind>([
  'choke_switch',
  'terrain_gizmo',
  'scout_bell',
  'bargain_kiosk',
  'directional_vane',
]);

function setPieceHitRadius(kind: TileFeatureKind): number {
  const C = TILE_FEATURE_CONFIG;
  switch (kind) {
    case 'choke_switch':
      return C.chokeSwitchHitRadius;
    case 'terrain_gizmo':
      return C.terrainGizmoRadius;
    case 'scout_bell':
      return C.scoutBellHitRadius;
    case 'bargain_kiosk':
      return C.bargainKioskHitRadius;
    case 'directional_vane':
      return C.directionalVaneHitRadius;
    default:
      return 1.6;
  }
}

function setPiecePromptLabel(feat: TileFeatureState): string {
  switch (feat.kind) {
    case 'choke_switch':
      return feat.variantTag === 'chimney_damper' ? 'Pull Chimney Damper' : 'Toggle Toll Gate';
    case 'terrain_gizmo':
      return 'Trigger Contraption';
    case 'scout_bell':
      return 'Ring Scout Bell';
    case 'bargain_kiosk':
      return 'Take Bargain Draught';
    case 'directional_vane':
      return 'Flip Wind Vane';
    default:
      return 'Activate Set-Piece';
  }
}

/**
 * Resolves the single highest-priority `[F]` world interaction badge for the local player.
 * Strict precedence: Waystone Chest > Landmark Shop > Interactive Set-Piece.
 */
export function resolvePriorityInteractPrompt(opts: {
  player: Pick<PlayerState, 'id' | 'x' | 'z' | 'team' | 'pendingDraft' | 'isPlacingTile' | 'respawnTimer' | 'extracted'>;
  tiles: readonly TileData[];
  tileFeatures: readonly TileFeatureState[];
  openShopId?: ShopId | null;
  openShopTileId?: string | null;
}): ResolvedInteractPrompt | null {
  const { player, tiles, tileFeatures, openShopId = null, openShopTileId = null } = opts;
  if (player.pendingDraft || player.isPlacingTile || player.respawnTimer > 0 || player.extracted) {
    return null;
  }

  // Priority 1: Waystone Chest
  let bestChestTile: TileData | null = null;
  let bestChestDist = Infinity;
  for (const tile of tiles) {
    if (!tile.chestActive || tile.chestOpened) continue;
    const cx = tile.gridX * TILE_WORLD_SIZE + tile.chestX;
    const cz = tile.gridZ * TILE_WORLD_SIZE + tile.chestZ;
    const dist = Math.hypot(player.x - cx, player.z - cz);
    if (dist <= WAYSTONE_CHEST_INTERACT_RANGE && dist < bestChestDist) {
      bestChestDist = dist;
      bestChestTile = tile;
    }
  }
  if (bestChestTile) {
    if (bestChestTile.chestLocked) {
      return {
        kind: 'waystone_chest',
        keycap: 'F',
        label: `Slay ${bestChestTile.chestGuardsRemaining ?? 0} Guards to Break Ward`,
        disabled: true,
        accent: '#c084fc',
        tileId: bestChestTile.id,
      };
    }
    if (bestChestTile.chestChannelPlayerId === player.id) {
      const pct = Math.round((bestChestTile.chestChannelProgress ?? 0) * 100);
      return {
        kind: 'waystone_chest',
        keycap: 'F',
        label: `Channeling Waystone... ${pct}%`,
        disabled: false,
        accent: '#fbbf24',
        tileId: bestChestTile.id,
      };
    }
    return {
      kind: 'waystone_chest',
      keycap: 'F',
      label: 'Channel Waystone Chest',
      disabled: false,
      accent: '#fbbf24',
      tileId: bestChestTile.id,
    };
  }

  // Priority 2: Landmark Shop
  let bestShop: { shopId: ShopId; tileId: string; forwardShop: boolean } | null = null;
  let bestShopDist = Infinity;
  for (const tile of tiles) {
    if (!isTileShopOpenFor(tile, player.team)) continue;
    const shopId = getTileShopId(tile);
    if (!shopId) continue;
    const anchor = getTileShopAnchor(tile);
    const dist = Math.hypot(player.x - anchor.x, player.z - anchor.z);
    if (dist <= TILE_SHOP_PROMPT_RANGE && dist < bestShopDist) {
      bestShopDist = dist;
      bestShop = {
        shopId,
        tileId: tile.id,
        forwardShop: isForwardUpgradeShopTile(tile),
      };
    }
  }
  if (bestShop) {
    const alreadyOpen = openShopId === bestShop.shopId && openShopTileId === bestShop.tileId;
    if (!alreadyOpen) {
      return {
        kind: 'landmark_shop',
        keycap: 'F',
        label: SHOPS[bestShop.shopId].title,
        disabled: false,
        accent: SHOPS[bestShop.shopId].accent,
        tileId: bestShop.tileId,
        shopId: bestShop.shopId,
        forwardShop: bestShop.forwardShop,
      };
    }
  }

  // Priority 3: Interactive Set-Piece
  let bestFeature: TileFeatureState | null = null;
  let bestFeatureDist = Infinity;
  for (const feat of tileFeatures) {
    if (!F_INTERACTABLE_FEATURES.has(feat.kind)) continue;
    if (feat.phase !== 'ready') continue;
    const reach = Math.max(SET_PIECE_INTERACT_MIN_RANGE, setPieceHitRadius(feat.kind) + 1.8);
    const dist = Math.hypot(player.x - feat.x, player.z - feat.z);
    if (dist <= reach && dist < bestFeatureDist) {
      bestFeatureDist = dist;
      bestFeature = feat;
    }
  }
  if (bestFeature) {
    return {
      kind: 'set_piece',
      keycap: 'F',
      label: setPiecePromptLabel(bestFeature),
      disabled: false,
      accent: '#38bdf8',
      tileId: bestFeature.tileId,
      featureId: bestFeature.id,
    };
  }

  return null;
}
