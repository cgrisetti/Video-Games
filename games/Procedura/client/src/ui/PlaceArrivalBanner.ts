/**
 * 2-Line Place Arrival Banner (Wave B Placecraft).
 *
 * Renders Procedura's #120E0A soot-slate + beveled antique-brass + Cinzel chrome
 * with a pure slide/scale transform transition (ZERO opacity-fade freeze per STYLE_AND_FEEL.md §2).
 *
 * Line 1: [I / II / III] · Evocative Place Name
 * Line 2: Tactical Tag · Special Spot · Specialist
 */
import type { DeckThemeId, PlayableBiome, TileData } from '../../../shared/protocol';
import {
  getCardPlacecraftSummary,
  type CardPlacecraftSummary,
  type TopologyTemplateId,
} from '../../../shared/tileTopology';

const PLAYABLE_BIOMES = new Set<string>([
  'whispering_forest',
  'mossy_cavern',
  'ruined_market',
  'sunken_courtyard',
]);

const TOPOLOGY_TACTICAL_TAGS: Readonly<Record<TopologyTemplateId, string>> = {
  split_hedge: 'Split Hedge',
  twin_causeway: 'Causeway',
  stanchion_arcade: 'Arcade',
  promenade_cloister: 'Promenade',
  roundabout_hub: 'Rotary',
  hourglass_choke: 'Choke',
  horseshoe_vault: 'Vault',
  switchback_pit: 'Switchback',
  ace_sanctum: 'Sanctum',
};

export interface PlaceArrivalBannerData {
  readonly tier: 1 | 2 | 3;
  readonly tierNumeral: 'I' | 'II' | 'III';
  readonly tierColor: string;
  readonly isLandmark: boolean;
  readonly placeName: string;
  readonly tacticalTag: string;
  readonly specialSpot: string;
  readonly specialist: string;
  readonly subtitleParts: readonly string[];
  readonly subtitleLine: string;
}

function isPlayableBiome(biome: string): biome is PlayableBiome {
  return PLAYABLE_BIOMES.has(biome);
}

/**
 * Pure formatter for the 2-line Place Arrival Banner.
 * Reads `tile.specialSpotLabel` / `tile.specialistLabel` first, falling back to
 * `tile.specialSpotBadge` / `tile.specialistBadge` and then `getCardPlacecraftSummary`.
 */
export function formatPlaceArrivalBanner(
  tile: TileData,
  deckId?: DeckThemeId | null
): PlaceArrivalBannerData | null {
  if (!tile || !tile.dangerTier) return null;

  const tier = tile.dangerTier;
  const tierNumeral: 'I' | 'II' | 'III' = tier === 3 ? 'III' : tier === 2 ? 'II' : 'I';
  const tierColor = tier === 3 ? '#e05a3a' : tier === 2 ? '#9fb4c8' : '#c8a165';

  let summary: CardPlacecraftSummary | null = null;
  if (isPlayableBiome(tile.biome)) {
    summary = getCardPlacecraftSummary({
      id: tile.cardId || tile.id,
      archetypeId: tile.archetypeId,
      cardNumber: tile.cardNumber,
      baseExits: tile.exits,
      biome: tile.biome,
      tier: tile.tier,
      lateGameDynamic: tile.lateGameDynamic,
      cardArchitecture: tile.cardArchitecture,
      name: tile.name,
      ...(deckId ? { deckId } : {}),
    });
  }

  const resolvedTopoId = (tile.topologyId ?? summary?.topologyId) as TopologyTemplateId | undefined;
  const tacticalTag =
    (resolvedTopoId && TOPOLOGY_TACTICAL_TAGS[resolvedTopoId]) ||
    tile.strategicTag?.trim() ||
    summary?.topologyBadge ||
    (tier === 3 ? 'Deadly' : tier === 2 ? 'Skirmish' : 'Warm-up');

  const specialSpot = (
    tile.specialSpotLabel ||
    tile.specialSpotBadge ||
    summary?.specialSpotBadge ||
    ''
  ).trim();

  const specialist = (
    tile.specialistLabel ||
    tile.specialistBadge ||
    summary?.specialistBadge ||
    ''
  ).trim();

  const subtitleParts = [tacticalTag, specialSpot, specialist].filter((s) => s.length > 0);

  return {
    tier,
    tierNumeral,
    tierColor,
    isLandmark: tile.tier === 'landmark',
    placeName: tile.name,
    tacticalTag,
    specialSpot,
    specialist,
    subtitleParts,
    subtitleLine: subtitleParts.join(' · '),
  };
}

const STYLE_ELEMENT_ID = 'place-arrival-banner-styles';

/**
 * Injects scoped 2-line Place Arrival Banner styling into `document.head` once.
 * Uses slide/scale transform transitions with ZERO opacity fade-in / freeze.
 */
export function ensurePlaceArrivalBannerStyles(): void {
  if (typeof document === 'undefined') return;
  if (document.getElementById(STYLE_ELEMENT_ID)) return;

  const style = document.createElement('style');
  style.id = STYLE_ELEMENT_ID;
  style.textContent = `
    #tier-banner.place-arrival-banner {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 4px;
      padding: 8px 20px 9px;
      border-radius: var(--radius-md, 10px);
      background: linear-gradient(180deg, rgba(30, 23, 18, 0.96), rgba(18, 14, 10, 0.97));
      border: 1px solid var(--brass-primary, #c99a47);
      box-shadow:
        inset 0 1px 0 rgba(255, 232, 185, 0.22),
        inset 0 -1px 0 rgba(0, 0, 0, 0.65),
        0 10px 26px rgba(0, 0, 0, 0.62),
        0 0 16px color-mix(in srgb, var(--tier-color, #c8a165) 30%, transparent);
      max-width: min(560px, 88vw);
      opacity: 1;
      animation: placeArrivalSlideScale 3.2s cubic-bezier(0.22, 1, 0.36, 1) forwards;
    }

    #tier-banner.place-arrival-banner.hidden {
      display: none;
    }

    .place-arrival-line1 {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 9px;
      font-family: var(--font-display, 'Cinzel', Georgia, serif);
      font-size: 0.95rem;
      line-height: 1.2;
      letter-spacing: 0.03em;
    }

    .place-arrival-line1 .tier-banner-badge {
      min-width: 30px;
      padding: 2px 8px;
      border-radius: 4px;
      font-size: 0.78rem;
      font-weight: 800;
      letter-spacing: 0.06em;
      color: var(--bg-soot, #120E0A);
      background: var(--tier-color, var(--brass-primary, #c99a47));
      border: 1px solid rgba(255, 240, 212, 0.45);
    }

    .place-arrival-line1 .place-arrival-sep {
      color: #c8a165;
      font-weight: 700;
    }

    .place-arrival-line1 .tier-banner-name {
      font-weight: 700;
      color: #fff2d8;
      text-shadow: 0 1px 3px rgba(0, 0, 0, 0.85);
    }

    .place-arrival-line2 {
      display: flex;
      align-items: center;
      justify-content: center;
      flex-wrap: wrap;
      gap: 6px;
      font-family: var(--font-ui, 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif);
      font-size: 0.76rem;
      font-weight: 600;
      letter-spacing: 0.03em;
      color: var(--parchment, #f4ebd9);
      line-height: 1.2;
    }

    .place-arrival-chip-tag {
      color: var(--tier-color, #d4a857);
      font-weight: 700;
      text-transform: uppercase;
      font-size: 0.7rem;
      letter-spacing: 0.08em;
    }

    .place-arrival-chip-spot {
      color: #f6e7c8;
    }

    .place-arrival-chip-specialist {
      color: #e2b866;
    }

    .place-arrival-dot {
      color: #8f7448;
      user-select: none;
    }

    @keyframes placeArrivalSlideScale {
      0% {
        transform: translateX(-50%) translateY(-20px) scale(0.92);
      }
      10% {
        transform: translateX(-50%) translateY(0) scale(1);
      }
      88% {
        transform: translateX(-50%) translateY(0) scale(1);
      }
      100% {
        transform: translateX(-50%) translateY(-16px) scale(0.94);
      }
    }

    @media (prefers-reduced-motion: reduce) {
      #tier-banner.place-arrival-banner {
        animation: none !important;
        transform: translateX(-50%);
      }
    }
  `;
  document.head.appendChild(style);
}
