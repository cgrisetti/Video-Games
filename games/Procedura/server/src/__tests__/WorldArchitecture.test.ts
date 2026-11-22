import assert from 'node:assert/strict';
import {
  TILE_GRID_CELLS,
  TILE_WORLD_SIZE,
  cardCanAttachToSlot,
  rotateExits,
  rotateLocalPoint,
} from '../../../shared/protocol.js';
import {
  DECK_THEME_LIST,
  THEMED_DECK_CARDS,
  getDeckCards,
  shuffleDeterministic,
} from '../../../shared/themedDecks.js';
import { DeckSessionManager } from '../DeckSessionManager.js';
import { GameRoom } from '../GameRoom.js';
import { ReplayabilityPlacer } from '../ReplayabilityPlacer.js';
import { TileGenerator } from '../TileGenerator.js';

console.log('=== Procedura Architectural Overhaul Deterministic Verification ===');

// -----------------------------------------------------------------------------
// TEST 1: Themed Decks (30-40 Fixed Deterministic Cards per Deck)
// -----------------------------------------------------------------------------
assert.equal(TILE_WORLD_SIZE, 48, 'Tiles must be 2x width & 2x length (48x48)');
assert.equal(TILE_GRID_CELLS, 24, 'Grid cells must scale to 24x24');
assert.equal(DECK_THEME_LIST.length, 3, 'Should provide 3 themed decks');

for (const meta of DECK_THEME_LIST) {
  const cards = getDeckCards(meta.id);
  assert.ok(
    cards.length >= 30 && cards.length <= 40,
    `Deck ${meta.id} must have 30-40 fixed cards (got ${cards.length})`
  );
  assert.equal(cards.length, meta.cardCount);
  const ids = new Set(cards.map((c) => c.id));
  assert.equal(ids.size, cards.length, `All card IDs in ${meta.id} must be unique`);

  for (const card of cards) {
    assert.ok(card.lore.length > 20, `Card ${card.id} must have world lore`);
    assert.ok(card.sightlines.length > 10, `Card ${card.id} must have tactical sightlines`);
    assert.ok(card.resourceNodes.length >= 2, `Card ${card.id} must have deterministic resources`);
    assert.ok(card.obstacles.length >= 6, `Card ${card.id} must have deterministic 2x layout`);
  }

  // Deterministic seeded shuffle must yield exact identical order
  const s1 = shuffleDeterministic(cards, 987654).map((c) => c.id);
  const s2 = shuffleDeterministic(cards, 987654).map((c) => c.id);
  assert.deepEqual(s1, s2, 'Seeded deck shuffle must be 100% deterministic');
}
console.log('PASS T1: 3 Themed Decks x 36 Fixed Deterministic Cards & Reproducible Shuffling.');

// -----------------------------------------------------------------------------
// TEST 2: Coordinate & Exit Rotation Consistency
// -----------------------------------------------------------------------------
assert.deepEqual(rotateExits(['N', 'E'], 1), ['E', 'S']);
assert.deepEqual(rotateLocalPoint(0, -10, 1), [10, 0], 'North rotated 90 CW must map to East');
assert.deepEqual(rotateLocalPoint(10, 0, 1), [0, 10], 'East rotated 90 CW must map to South');
assert.deepEqual(rotateLocalPoint(0, 10, 1), [-10, 0], 'South rotated 90 CW must map to West');
assert.deepEqual(rotateLocalPoint(-10, 0, 1), [0, -10], 'West rotated 90 CW must map to North');
console.log('PASS T2: 2x Tile Coordinate & Exit Clockwise Rotation Consistency.');

// -----------------------------------------------------------------------------
// TEST 3: AI Replayability Placer (Loops, Spacing, Biome Contrast, Match Variety)
// -----------------------------------------------------------------------------
{
  const placer = new ReplayabilityPlacer();
  const dm = new DeckSessionManager();
  dm.lockDeck('emerald_weald', 424242);

  const tiles = new Map();
  tiles.set('0,0', TileGenerator.buildFountainTile());
  const crossCards = dm.drawStartingCrossArms();
  const arms: [number, number][] = [
    [0, -1],
    [1, 0],
    [0, 1],
    [-1, 0],
  ];
  arms.forEach(([gx, gz], idx) => {
    const b = TileGenerator.buildTileFromCard(crossCards[idx], gx, gz, 0, 'Cross', {
      isStartingCross: true,
      forceOpenExits: ['N', 'E', 'S', 'W'],
    });
    tiles.set(`${gx},${gz}`, b.tile);
  });

  // Simulate open slots around the 5-tile cross
  const openSlots = [
    { gridX: 1, gridZ: -1, requiredExits: ['S', 'W'] as ('N' | 'E' | 'S' | 'W')[], fromDir: 'N' as const, label: 'NE Flank (1, -1)', flankTag: 'NE Flank', adjacentCount: 2 },
    { gridX: -1, gridZ: 1, requiredExits: ['N', 'E'] as ('N' | 'E' | 'S' | 'W')[], fromDir: 'S' as const, label: 'SW Flank (-1, 1)', flankTag: 'SW Flank', adjacentCount: 2 },
    { gridX: 0, gridZ: -2, requiredExits: ['S'] as ('N' | 'E' | 'S' | 'W')[], fromDir: 'N' as const, label: 'North Wing (0, -2)', flankTag: 'North Outward', adjacentCount: 1 },
  ];

  const card = THEMED_DECK_CARDS.emerald_weald[2]; // 4-exit Rootmouth Grotto (mossy_cavern)
  const firstPick = placer.chooseBestPlacement(card, tiles, openSlots, 777);
  assert.ok(firstPick, 'AI placer must return a valid placement');
  assert.ok(
    firstPick!.breakdown.loopScore >= 20,
    `AI placer should strongly favor multi-connection loop flank (got loopScore=${firstPick!.breakdown.loopScore})`
  );

  // Record match 1 with firstPick as AI 5th tile, then re-evaluate on match 2 -> novelty should favor fresh flank!
  const placedBundle = TileGenerator.buildTileFromCard(
    card,
    firstPick!.gridX,
    firstPick!.gridZ,
    firstPick!.rotation,
    'AI',
    { isAiFifth: true }
  );
  const match1Tiles = new Map(tiles);
  match1Tiles.set(`${firstPick!.gridX},${firstPick!.gridZ}`, placedBundle.tile);
  placer.recordMatchOpening(match1Tiles.values());

  const secondPick = placer.chooseBestPlacement(card, tiles, openSlots, 777);
  assert.ok(secondPick, 'AI placer must return a valid placement on subsequent match');
  assert.ok(
    secondPick!.gridX !== firstPick!.gridX || secondPick!.gridZ !== firstPick!.gridZ,
    `Cross-match novelty should steer AI 5th tile away from repeating (${firstPick!.gridX},${firstPick!.gridZ})`
  );
  console.log(
    `PASS T3: AI Replayability Algorithm favored loop flank (${firstPick!.gridX},${firstPick!.gridZ}) on Match 1 and varied to (${secondPick!.gridX},${secondPick!.gridZ}) on Match 2.`
  );
}

// -----------------------------------------------------------------------------
// TEST 4: Full GameRoom State Machine (Vote -> 60s Draft w/ NE, SW & Chain -> AI 5th -> 5..1 -> Frozen Stasis)
// -----------------------------------------------------------------------------
{
  const fakeIo = {
    to: () => ({ emit: () => {} }),
  } as unknown as import('socket.io').Server;

  const fakeSocket = {
    id: 'human_1',
    join: () => {},
    emit: () => {},
  } as unknown as import('socket.io').Socket;

  const room = new GameRoom(fakeIo, 'TEST');
  // Stop background 30Hz timer so test runs cleanly & deterministically
  const intervalRef = (room as unknown as { tickInterval: NodeJS.Timeout | null }).tickInterval;
  if (intervalRef) clearInterval(intervalRef);

  room.addPlayer(fakeSocket);
  assert.equal(room.getSnapshot().phase, 'lobby');

  // Ready up -> auto-fills bots and transitions to Pre-Match Deck Vote!
  room.handleLobbyUpdate('human_1', { heroClass: 'garrik', ready: true });
  let snap = room.getSnapshot();
  assert.equal(snap.phase, 'deck_vote', 'Readying in lobby must enter deck_vote phase');
  assert.equal(snap.players.length, 4, 'Should auto-fill 4-hero party');

  // Vote for Ironpeak Delve & Lock -> immediately locks 36-card deck & starts 60s Opening Draft!
  room.handleCastDeckVote('human_1', { deckId: 'ironpeak_delve', lock: true });
  snap = room.getSnapshot();
  assert.equal(snap.phase, 'opening_draft', 'Locking deck vote must enter opening_draft');
  assert.equal(snap.lockedDeckId, 'ironpeak_delve');
  assert.equal(snap.tiles.length, 5, 'Opening draft must start with 5-tile orthogonal cross');
  assert.equal(snap.openingDraft.secondsRemaining, 60, 'Opening draft timer must start at 60s');

  // Verify NE (1, -1) and SW (-1, 1) flanks are immediately valid open slots!
  const neSlot = snap.openExits.find((s) => s.gridX === 1 && s.gridZ === -1);
  const swSlot = snap.openExits.find((s) => s.gridX === -1 && s.gridZ === 1);
  assert.ok(neSlot, 'Northeast flank (1, -1) must be open off starting cross');
  assert.ok(swSlot, 'Southwest flank (-1, 1) must be open off starting cross');

  const findValidRot = (cardExits: ('N' | 'E' | 'S' | 'W')[], slot: typeof neSlot) => {
    for (let r = 0; r < 4; r++) {
      if (cardCanAttachToSlot(cardExits, r, slot!)) return r;
    }
    return 0;
  };

  // Pick 1: Place on NE Flank (1, -1)
  let handCard = snap.openingDraft.hand[0];
  room.handleOpeningDraftPlace('human_1', {
    gridX: 1,
    gridZ: -1,
    rotation: findValidRot(handCard.baseExits, neSlot),
  });
  snap = room.getSnapshot();
  assert.equal(snap.openingDraft.completedPicks, 1);

  // Verify chaining slot off NE (e.g., (2, -1) or (1, -2)) is now available!
  const chainedSlot = snap.openExits.find(
    (s) => Boolean(s.chainedFrom) && ((s.gridX === 2 && s.gridZ === -1) || (s.gridX === 1 && s.gridZ === -2))
  );
  assert.ok(chainedSlot, 'Must support chaining onto a tile placed earlier in the opening draft');

  // Pick 2: Place on SW Flank (-1, 1)
  handCard = snap.openingDraft.hand[0];
  const swSlot2 = snap.openExits.find((s) => s.gridX === -1 && s.gridZ === 1)!;
  room.handleOpeningDraftPlace('human_1', {
    gridX: -1,
    gridZ: 1,
    rotation: findValidRot(handCard.baseExits, swSlot2),
  });
  snap = room.getSnapshot();
  assert.equal(snap.openingDraft.completedPicks, 2);

  // Pick 3: Chain directly onto the NE tile placed in Pick 1!
  handCard = snap.openingDraft.hand[0];
  const chainTarget = snap.openExits.find((s) => Boolean(s.chainedFrom))!;
  room.handleOpeningDraftPlace('human_1', {
    gridX: chainTarget.gridX,
    gridZ: chainTarget.gridZ,
    rotation: findValidRot(handCard.baseExits, chainTarget),
  });
  snap = room.getSnapshot();
  assert.equal(snap.openingDraft.completedPicks, 3);

  // Pick 4: Final human pick -> automatically triggers AI 5th Card Replayability Placement!
  handCard = snap.openingDraft.hand[0];
  const fourthSlot = snap.openExits.find((s) =>
    [0, 1, 2, 3].some((r) => cardCanAttachToSlot(handCard.baseExits, r, s))
  )!;
  room.handleOpeningDraftPlace('human_1', {
    gridX: fourthSlot.gridX,
    gridZ: fourthSlot.gridZ,
    rotation: findValidRot(handCard.baseExits, fourthSlot),
  });

  snap = room.getSnapshot();
  assert.equal(snap.openingDraft.completedPicks, 5, 'AI 5th card must place automatically after 4 human picks');
  assert.ok(snap.openingDraft.aiDecision, 'AI 5th card decision & breakdown must be populated');
  assert.equal(snap.tiles.length, 10, '5 cross tiles + 5 opening tiles = 10 starting world tiles');

  // Skip AI reveal wait -> transitions directly to 5-to-1 countdown!
  room.handleOpeningDraftAiAssist('human_1');
  snap = room.getSnapshot();
  assert.equal(snap.phase, 'countdown');
  assert.equal(snap.countdownSeconds, 5, 'Must run a 5-to-1 countdown timer');

  // Advance countdown to launch into playing phase
  const updateFn = (room as unknown as { update: (dt: number) => void }).update.bind(room);
  for (let i = 0; i < 60; i++) updateFn(0.1);
  snap = room.getSnapshot();
  assert.equal(snap.phase, 'playing', 'After 5-to-1 countdown, match must enter playing phase');

  // Verify 2x walkability across the wide Fountain->North Arm seam (z = -24)!
  assert.equal(
    room.isPointWalkable(0, -24, 0.72),
    true,
    'Wide organic seam between Fountain (0,0) and North Arm (0,-1) at z=-24 must be walkable'
  );
  assert.equal(
    room.isPointWalkable(6.5, -24, 0.72),
    true,
    'Wide 19-unit opening at x=6.5, z=-24 must be walkable'
  );

  // Move human_1 near Fountain Waystone Chest (0, -12.6) and trigger in-game tile placement!
  const internalPlayers = (room as unknown as { players: Map<string, { state: import('../../../shared/protocol.js').PlayerState }> }).players;
  const p1 = internalPlayers.get('human_1')!.state;
  p1.x = 0;
  p1.z = -12.0;
  const hpBefore = p1.hp;

  room.handleOpenChest('human_1');
  snap = room.getSnapshot();
  const meFrozen = snap.players.find((p) => p.id === 'human_1')!;
  assert.equal(meFrozen.isPlacingTile, true, 'Opening chest must freeze player in invincible stasis');
  assert.ok(meFrozen.pendingDraft, 'Player must receive deterministic draft from locked deck');

  // Attempt to damage and move frozen player -> must be 100% invincible & frozen!
  const damageFn = (room as unknown as { damagePlayer: (p: typeof p1, dmg: number) => void }).damagePlayer.bind(room);
  damageFn(p1, 90);
  room.handleInput('human_1', {
    moveX: 1,
    moveZ: 0,
    aimAngle: 0,
    aimWorldX: 5,
    aimWorldZ: 0,
    primaryAttack: true,
    abilityQ: false,
    abilityE: false,
    abilityR: false,
    interact: false,
  });
  updateFn(0.1);
  assert.equal(p1.hp, hpBefore, 'Frozen placing player must take 0 damage (invincible)');
  assert.equal(p1.x, 0, 'Frozen placing player must not move');

  // Confirm placement -> snaps player straight back out of frozen mode!
  const opt = meFrozen.pendingDraft!.options[0];
  const validInGameSlot = snap.openExits.find((s) =>
    [0, 1, 2, 3].some((r) => cardCanAttachToSlot(opt.baseExits, r, s))
  )!;
  room.handlePlaceTile('human_1', {
    gridX: validInGameSlot.gridX,
    gridZ: validInGameSlot.gridZ,
    rotation: findValidRot(opt.baseExits, validInGameSlot),
  });

  snap = room.getSnapshot();
  const meReleased = snap.players.find((p) => p.id === 'human_1')!;
  assert.equal(meReleased.isPlacingTile, false, 'Confirming placement must snap player back to active control');
  assert.equal(meReleased.pendingDraft, null);
  assert.equal(snap.tiles.length, 11, 'Map must now have 11 revealed tiles');

  console.log(
    'PASS T4: Full GameRoom State Machine (Deck Vote -> 60s Draft [NE, SW, Chained, AI 5th] -> 5..1 Countdown -> 2x Walkability -> Invincible Frozen Placement).'
  );
}

console.log('ALL ARCHITECTURAL OVERHAUL TESTS PASSED!');
