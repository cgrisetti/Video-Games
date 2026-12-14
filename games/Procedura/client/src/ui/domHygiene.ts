import type { PlayerState, WorldSnapshot } from '../../../shared/protocol';

const FIELD_SEP = '\u001f';
const ITEM_SEP = '\u001e';

/**
 * Tiny state gate for 20Hz snapshot-driven DOM renderers.
 * Starts uninitialized (`null`) so the very first render always commits, even for empty lists.
 */
export class DirtySignatureGuard {
  private lastSignature: string | null = null;

  shouldRender(nextSignature: string): boolean {
    if (this.lastSignature === nextSignature) return false;
    this.lastSignature = nextSignature;
    return true;
  }

  reset(): void {
    this.lastSignature = null;
  }
}

/**
 * Computes a stable signature for all visual fields rendered in `#hud-cards-dock`.
 */
export function buildEventCardsDockSignature(cards: PlayerState['cards']): string {
  if (cards.length === 0) return '';
  return cards
    .map((card) =>
      [card.id, card.name, card.subtitle, card.description, card.accentColor].join(FIELD_SEP)
    )
    .join(ITEM_SEP);
}

/**
 * Computes a stable signature for the 4 slots rendered in `#party-slots-container`.
 */
export function buildLobbyPartySlotsSignature(
  players: WorldSnapshot['players'],
  localPlayerId: string | null
): string {
  const slots: string[] = [];
  for (let slotIdx = 0; slotIdx < 4; slotIdx++) {
    const p = players.find((pl) => pl.slotIndex === slotIdx);
    if (p) {
      slots.push(
        [
          slotIdx,
          p.id,
          p.id === localPlayerId ? '1' : '0',
          p.name,
          p.team,
          p.heroClass,
          p.ready ? '1' : '0',
        ].join(FIELD_SEP)
      );
    } else {
      slots.push(`${slotIdx}${FIELD_SEP}empty`);
    }
  }
  return slots.join(ITEM_SEP);
}

/**
 * Computes a stable signature for `#victory-team-banner`, `#superlatives-container`,
 * and `#scoreboard-tbody` so 20Hz gameover snapshots destroy/recreate zero DOM nodes
 * when match results are unchanged.
 */
export function buildFinalScoreboardSignature(
  snapshot: WorldSnapshot,
  localPlayerId: string | null
): string {
  const ms = snapshot.matchState;
  const bannerPart = ms?.winnerTeam
    ? [
        ms.winnerTeam,
        ms.winReason ?? '',
        ms.teams.crimson.score,
        ms.teams.crimson.kills,
        ms.teams.crimson.tilesOwned,
        ms.teams.cobalt.score,
        ms.teams.cobalt.kills,
        ms.teams.cobalt.tilesOwned,
      ].join(FIELD_SEP)
    : 'none';

  const superlativesPart = (snapshot.superlatives || [])
    .map((sup) => {
      const winner =
        snapshot.players.find((pl) => pl.id === sup.heroId || pl.name === sup.heroName) ??
        snapshot.teamRoster?.find((pl) => pl.id === sup.heroId || pl.name === sup.heroName);
      return [
        sup.heroId,
        sup.heroName,
        sup.title,
        sup.valueText,
        sup.subtitle,
        sup.accentColor,
        winner?.heroClass ?? 'garrik',
        winner?.team ?? 'crimson',
      ].join(FIELD_SEP);
    })
    .join(ITEM_SEP);

  const playerById = new Map(snapshot.players.map((p) => [p.id, p]));
  const rosterIds: string[] = [];
  const seen = new Set<string>();
  if (snapshot.teamRoster && snapshot.teamRoster.length > 0) {
    for (const stub of snapshot.teamRoster) {
      seen.add(stub.id);
      rosterIds.push(stub.id);
    }
  }
  for (const p of snapshot.players) {
    if (!seen.has(p.id)) {
      seen.add(p.id);
      rosterIds.push(p.id);
    }
  }

  const stubById = new Map((snapshot.teamRoster || []).map((stub) => [stub.id, stub]));
  const rowsPart = rosterIds
    .map((id) => {
      const full = playerById.get(id);
      const stub = stubById.get(id);
      const name = full?.name ?? stub?.name ?? '';
      const team = full?.team ?? stub?.team ?? 'crimson';
      const heroClass = full?.heroClass ?? stub?.heroClass ?? 'garrik';
      const level = full?.level ?? stub?.level ?? 1;
      const kills = full?.kills ?? stub?.kills ?? 0;
      const deaths = full?.deaths ?? stub?.deaths ?? 0;
      const extracted = (full?.extracted ?? stub?.extracted) ? '1' : '0';
      const scorePart = full
        ? [
            full.extractionOrder,
            full.score.farmingScore,
            full.score.spawnerKills,
            full.score.mobKills,
            full.score.bossHunterScore,
            full.score.minibossDamage,
            full.score.sabotageScore,
            full.score.sabotagePlays,
            full.score.extractionBonus,
            full.score.totalScore,
          ].join(',')
        : 'fog';
      return [
        id,
        id === localPlayerId ? '1' : '0',
        name,
        team,
        heroClass,
        level,
        kills,
        deaths,
        extracted,
        scorePart,
      ].join(FIELD_SEP);
    })
    .join(ITEM_SEP);

  return [localPlayerId ?? '', bannerPart, superlativesPart, rowsPart].join('\u001d');
}
