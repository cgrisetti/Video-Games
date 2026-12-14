import {
  DeckThemeId,
  DeckVoteState,
  MATCH_DECK_SIZE,
  TileCardDefinition,
} from '../../shared/protocol.js';
import {
  DECK_THEMES,
  DECK_THEME_LIST,
  drawMatchDeck,
  isKnownDeckId,
  shuffleDeterministic,
} from '../../shared/themedDecks.js';

export class DeckSessionManager {
  private voteState: DeckVoteState = {
    active: false,
    secondsRemaining: 0,
    votesByPlayer: {},
    lockedPlayerIds: [],
    lockedDeckId: null,
    deckSeed: 1337,
  };

  private drawPile: TileCardDefinition[] = [];
  private discardPile: TileCardDefinition[] = [];
  private matchCounter = 0;
  private roomId = 'unknown';
  private deckFallback = false;
  private deckFallbackLogged = false;

  /** True when this match had to use the production fallback deck (reported in match telemetry). */
  public didDeckFallback(): boolean {
    return this.deckFallback;
  }

  /**
   * Q3: an unknown or missing deck ID is never silently substituted.
   * Non-production: throws. Production: logs `[DECK_FALLBACK]` once, flags the match and uses 'emerald_weald'.
   */
  public resolveDeckId(requested: unknown): DeckThemeId {
    if (isKnownDeckId(requested)) return requested;
    if (process.env.NODE_ENV !== 'production') {
      throw new Error(`[DECK_FALLBACK] unknown deck ID ${String(requested)} in room ${this.roomId}`);
    }
    this.deckFallback = true;
    if (!this.deckFallbackLogged) {
      this.deckFallbackLogged = true;
      console.error('[DECK_FALLBACK]', {
        roomId: this.roomId,
        requested: requested === undefined ? null : String(requested),
        used: 'emerald_weald',
      });
    }
    return 'emerald_weald';
  }

  public getVoteState(): DeckVoteState {
    return {
      active: this.voteState.active,
      secondsRemaining: Math.max(0, Number(this.voteState.secondsRemaining.toFixed(1))),
      votesByPlayer: { ...this.voteState.votesByPlayer },
      lockedPlayerIds: [...this.voteState.lockedPlayerIds],
      lockedDeckId: this.voteState.lockedDeckId,
      deckSeed: this.voteState.deckSeed,
    };
  }

  public getLockedDeckId(): DeckThemeId | null {
    return this.voteState.lockedDeckId;
  }

  public getLockedDeckName(): string {
    if (!this.voteState.lockedDeckId) return 'Unselected Deck';
    return DECK_THEMES[this.voteState.lockedDeckId].name;
  }

  public getRemainingCount(): number {
    return this.drawPile.length;
  }

  public getTotalCount(): number {
    return MATCH_DECK_SIZE;
  }

  public reset(): void {
    this.voteState = {
      active: false,
      secondsRemaining: 0,
      votesByPlayer: {},
      lockedPlayerIds: [],
      lockedDeckId: null,
      deckSeed: this.voteState.deckSeed,
    };
    this.drawPile = [];
    this.discardPile = [];
    this.deckFallback = false;
    this.deckFallbackLogged = false;
  }

  public startVotePhase(
    roomCode: string,
    humanIds: string[],
    botIds: string[],
    durationSeconds = 25
  ): void {
    this.matchCounter += 1;
    this.roomId = roomCode;
    // Derive a deterministic, match-unique seed from roomCode + matchCounter
    let hash = 2166136261;
    const key = `${roomCode}_${this.matchCounter}_${Date.now() & 0xffff}`;
    for (let i = 0; i < key.length; i++) {
      hash ^= key.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }

    const votes: Record<string, DeckThemeId> = {};
    // Give bots thematic votes for visual liveliness, while humans always dominate or break ties
    botIds.forEach((botId, idx) => {
      const choice = DECK_THEME_LIST[(this.matchCounter + idx) % DECK_THEME_LIST.length];
      votes[botId] = choice.id;
    });

    // Default human preview vote to first deck until they pick
    humanIds.forEach((hid) => {
      if (!votes[hid]) {
        votes[hid] = 'emerald_weald';
      }
    });

    this.voteState = {
      active: true,
      secondsRemaining: durationSeconds,
      votesByPlayer: votes,
      lockedPlayerIds: [],
      lockedDeckId: null,
      deckSeed: (hash >>> 0) || 104729,
    };
    this.drawPile = [];
    this.discardPile = [];
  }

  public castVote(playerId: string, deckId: DeckThemeId, lock = false): boolean {
    if (!this.voteState.active) return false;
    if (!DECK_THEMES[deckId]) return false;
    this.voteState.votesByPlayer[playerId] = deckId;
    if (lock && !this.voteState.lockedPlayerIds.includes(playerId)) {
      this.voteState.lockedPlayerIds.push(playerId);
    }
    return true;
  }

  public areAllHumansLocked(humanIds: string[]): boolean {
    if (humanIds.length === 0) return false;
    return humanIds.every((id) => this.voteState.lockedPlayerIds.includes(id));
  }

  public tickVote(dt: number): boolean {
    if (!this.voteState.active) return false;
    this.voteState.secondsRemaining = Math.max(0, this.voteState.secondsRemaining - dt);
    return this.voteState.secondsRemaining <= 0;
  }

  /**
   * Concludes deck voting, weights human votes higher than bots, deterministically breaks ties,
   * locks the winning 18-card deck, and shuffles it with `deckSeed`.
   */
  public finalizeVoteAndLockDeck(humanIds: string[]): DeckThemeId {
    const counts: Record<DeckThemeId, number> = {
      emerald_weald: 0,
      ironpeak_delve: 0,
      frostpeak_spire: 0,
      sunken_empire: 0,
    };
    const humanSet = new Set(humanIds);

    for (const [playerId, deckId] of Object.entries(this.voteState.votesByPlayer)) {
      if (counts[deckId] === undefined) continue;
      // Human votes carry weight 3, AI bot votes carry weight 1 so human preference wins cleanly
      counts[deckId] += humanSet.has(playerId) ? 3 : 1;
    }

    const orderedDecks: DeckThemeId[] = [
      'emerald_weald',
      'ironpeak_delve',
      'frostpeak_spire',
      'sunken_empire',
    ];
    let bestDeck: DeckThemeId = orderedDecks[0];
    let bestScore = -1;

    for (const id of orderedDecks) {
      if (counts[id] > bestScore) {
        bestScore = counts[id];
        bestDeck = id;
      } else if (counts[id] === bestScore && bestScore > 0) {
        // Deterministic tie break from deckSeed
        const tieChoice = orderedDecks[this.voteState.deckSeed % orderedDecks.length];
        if (tieChoice === id) {
          bestDeck = id;
        }
      }
    }

    this.lockDeck(bestDeck, this.voteState.deckSeed);
    return bestDeck;
  }

  public lockDeck(requestedDeckId: DeckThemeId, seed?: number): void {
    const deckId = this.resolveDeckId(requestedDeckId);
    if (seed !== undefined) {
      this.voteState.deckSeed = seed >>> 0;
    }
    this.voteState.active = false;
    this.voteState.secondsRemaining = 0;
    this.voteState.lockedDeckId = deckId;

    this.drawPile = drawMatchDeck(deckId, this.voteState.deckSeed, MATCH_DECK_SIZE);
    this.discardPile = [];
  }

  /**
   * Draws 4 deterministic starting-cross arm cards (preferring 4-exit crossroads from the deck
   * so all flanks including NE and SW are immediately open for the 60-second Opening Draft).
   */
  public drawStartingCrossArms(): TileCardDefinition[] {
    const picked: TileCardDefinition[] = [];
    // Prefer 4-exit cards first so N/E/S/W arms open all flanks cleanly
    for (let i = 0; i < this.drawPile.length && picked.length < 4; ) {
      if (this.drawPile[i].baseExits.length === 4) {
        picked.push(this.drawPile.splice(i, 1)[0]);
      } else {
        i++;
      }
    }
    while (picked.length < 4 && this.drawPile.length > 0) {
      picked.push(this.drawPile.shift()!);
    }
    return picked;
  }

  private ensureDrawPile(): void {
    if (this.drawPile.length === 0 && this.discardPile.length > 0) {
      this.drawPile = shuffleDeterministic(
        this.discardPile,
        (this.voteState.deckSeed ^ 0x9e3779b9) >>> 0
      );
      this.discardPile = [];
    }
  }

  public drawTopCard(): TileCardDefinition | null {
    this.ensureDrawPile();
    return this.drawPile.shift() || null;
  }

  public drawHand(count: number): TileCardDefinition[] {
    const hand: TileCardDefinition[] = [];
    const usedArchetypes = new Set<string>();
    for (let i = 0; i < count; i++) {
      this.ensureDrawPile();
      if (this.drawPile.length === 0) break;
      const nonDupIdx = this.drawPile.findIndex(
        (c) => !usedArchetypes.has(c.archetypeId || c.name)
      );
      const picked =
        nonDupIdx >= 0 ? this.drawPile.splice(nonDupIdx, 1)[0] : this.drawPile.shift()!;
      hand.push(picked);
      usedArchetypes.add(picked.archetypeId || picked.name);
    }
    return hand;
  }

  /**
   * Draws up to `count` tile cards guaranteeing non-duplicate archetypes when available
   * and biasing toward meaningful strategic contrasts (Workhorse vs. Ace/Face,
   * Economy/Risk vs. Geometry/Control, and distinct biomes).
   */
  public drawDistinctBiomeHand(count = 2): TileCardDefinition[] {
    const hand: TileCardDefinition[] = [];
    const first = this.drawTopCard();
    if (!first) return hand;
    hand.push(first);

    const isEconOrRisk = (c: TileCardDefinition): boolean =>
      c.tier === 'landmark' ||
      c.bonusGoldCache >= 55 ||
      c.spawnerCount >= 3 ||
      c.baseExits.length === 1;

    while (hand.length < count) {
      this.ensureDrawPile();
      if (this.drawPile.length === 0) break;

      const usedArchetypes = new Set(hand.map((c) => c.archetypeId || c.name));
      const usedRoles = new Set(hand.map((c) => c.pokerRole || c.tier));
      const usedBiomes = new Set(hand.map((c) => c.biome));
      const firstIsEcon = isEconOrRisk(hand[0]);

      let bestIdx = 0;
      let bestScore = -Infinity;
      for (let i = 0; i < this.drawPile.length; i++) {
        const cand = this.drawPile[i];
        const arch = cand.archetypeId || cand.name;
        let score = 0;
        // Hard priority: never offer duplicate copies of the same tile when another exists
        if (!usedArchetypes.has(arch)) score += 1000;
        // Role contrast: e.g., Suit Workhorse vs. Face Geometry or Ace Landmark
        if (!usedRoles.has(cand.pokerRole || cand.tier)) score += 45;
        // Axis contrast: Economy/Risk vs. Geometry/Control
        if (isEconOrRisk(cand) !== firstIsEcon) score += 30;
        // Distinct biome contrast
        if (!usedBiomes.has(cand.biome)) score += 20;
        // Slight preference for cards nearer the top of the shuffled shoe
        score -= i * 2;

        if (score > bestScore) {
          bestScore = score;
          bestIdx = i;
        }
      }

      hand.push(this.drawPile.splice(bestIdx, 1)[0]);
    }
    return hand;
  }

  /**
   * Returns unpicked cards from a player's draft hand to the bottom of the deck deterministically
   * so no fixed card is lost from the match shoe.
   */
  public returnUnusedCards(cards: TileCardDefinition[]): void {
    for (const c of cards) {
      this.drawPile.push(c);
    }
  }
}
