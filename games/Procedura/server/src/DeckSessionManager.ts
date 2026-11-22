import {
  DeckThemeId,
  DeckVoteState,
  TileCardDefinition,
} from '../../shared/protocol.js';
import {
  DECK_THEMES,
  DECK_THEME_LIST,
  getDeckCards,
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
    if (!this.voteState.lockedDeckId) return 36;
    return DECK_THEMES[this.voteState.lockedDeckId].cardCount;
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
  }

  public startVotePhase(
    roomCode: string,
    humanIds: string[],
    botIds: string[],
    durationSeconds = 25
  ): void {
    this.matchCounter += 1;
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
   * locks the winning 36-card deck, and shuffles it with `deckSeed`.
   */
  public finalizeVoteAndLockDeck(humanIds: string[]): DeckThemeId {
    const counts: Record<DeckThemeId, number> = {
      emerald_weald: 0,
      ironpeak_delve: 0,
      sunken_empire: 0,
    };
    const humanSet = new Set(humanIds);

    for (const [playerId, deckId] of Object.entries(this.voteState.votesByPlayer)) {
      if (counts[deckId] === undefined) continue;
      // Human votes carry weight 3, AI bot votes carry weight 1 so human preference wins cleanly
      counts[deckId] += humanSet.has(playerId) ? 3 : 1;
    }

    const orderedDecks: DeckThemeId[] = ['emerald_weald', 'ironpeak_delve', 'sunken_empire'];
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

  public lockDeck(deckId: DeckThemeId, seed?: number): void {
    if (seed !== undefined) {
      this.voteState.deckSeed = seed >>> 0;
    }
    this.voteState.active = false;
    this.voteState.secondsRemaining = 0;
    this.voteState.lockedDeckId = deckId;

    const allCards = getDeckCards(deckId);
    this.drawPile = shuffleDeterministic(allCards, this.voteState.deckSeed);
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

  public drawTopCard(): TileCardDefinition | null {
    if (this.drawPile.length === 0 && this.discardPile.length > 0) {
      this.drawPile = shuffleDeterministic(
        this.discardPile,
        (this.voteState.deckSeed ^ 0x9e3779b9) >>> 0
      );
      this.discardPile = [];
    }
    return this.drawPile.shift() || null;
  }

  public drawHand(count: number): TileCardDefinition[] {
    const hand: TileCardDefinition[] = [];
    for (let i = 0; i < count; i++) {
      const c = this.drawTopCard();
      if (c) hand.push(c);
    }
    return hand;
  }

  /**
   * Returns unpicked cards from a player's draft hand to the bottom of the deck deterministically
   * so no fixed card is lost from the 36-card pool.
   */
  public returnUnusedCards(cards: TileCardDefinition[]): void {
    for (const c of cards) {
      this.drawPile.push(c);
    }
  }
}
