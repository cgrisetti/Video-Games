import assert from 'node:assert/strict';
import { TILE_SIZE } from '../../../shared/balance/world.js';
import {
  MAX_MAP_TILES,
  TILE_GRID_CELLS,
  TILE_WORLD_SIZE,
  cardCanAttachToSlot,
  rotateExits,
  rotateLocalPoint,
} from '../../../shared/protocol.js';
import {
  DECK_THEME_LIST,
  THEMED_DECK_CARDS,
  drawMatchDeck,
  getDeckCards,
  shuffleDeterministic,
} from '../../../shared/themedDecks.js';
import { DeckSessionManager } from '../DeckSessionManager.js';
import { GameRoom } from '../GameRoom.js';
import { ReplayabilityPlacer } from '../ReplayabilityPlacer.js';
import { TileGenerator } from '../TileGenerator.js';
import { computeHeroVisionRadius } from '../game/FogOfWarSystem.js';
import {
  PackEnemy,
  assignMeleeSurroundGoals,
  computeRangedMovement,
  resolveEnemyOverlapPass,
} from '../game/enemyPackAI.js';

console.log('=== Procedura Architectural Overhaul Deterministic Verification ===');

// -----------------------------------------------------------------------------
// TEST 1: Themed Decks (4 Active 12-Tile Poker Decks -> 18-Card Shoes)
// -----------------------------------------------------------------------------
assert.equal(MAX_MAP_TILES, 17, 'Match map cap is 17 placed tiles on the 19-socket diagonal lattice (leaving 2 voids)');
assert.equal(TILE_WORLD_SIZE, TILE_SIZE, 'TILE_WORLD_SIZE must alias TILE_SIZE');
assert.equal(TILE_SIZE, 64, 'Tiles must be 64x64 world units (CONFLICT_RESOLUTIONS 1)');
assert.equal(TILE_GRID_CELLS, 24, 'Grid cells must scale to 24x24');
assert.equal(DECK_THEME_LIST.length, 4, 'Should provide 4 themed decks');

for (const meta of DECK_THEME_LIST) {
  const cards = getDeckCards(meta.id);
  assert.equal(
    cards.length,
    12,
    `Modern Poker deck ${meta.id} must have 12 distinct archetypes (got ${cards.length})`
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

  // Deterministic seeded shuffle & 18-card match shoe draw must yield exact identical order
  const s1 = shuffleDeterministic(cards, 987654).map((c) => c.id);
  const s2 = shuffleDeterministic(cards, 987654).map((c) => c.id);
  assert.deepEqual(s1, s2, 'Seeded deck shuffle must be 100% deterministic');
  const drawn = drawMatchDeck(meta.id, 987654);
  assert.equal(drawn.length, 18, 'Curated match shoe draws 18 balanced tiles');
  const landmarkCount = drawn.filter((c) => c.tier === 'landmark').length;
  assert.ok(
    landmarkCount >= 3 && landmarkCount <= 4,
    `Deck ${meta.id} drawMatchDeck must guarantee 3-4 landmarks per 18 cards (got ${landmarkCount})`
  );
  assert.ok(
    drawn.slice(0, 6).every((c) => c.baseExits.length >= 3),
    `Deck ${meta.id} first 6 cards must have >= 3 exits`
  );
}
console.log('PASS T1: Whispering Weald 12-Archetype Poker Deck + Legacy 36-Card Decks & 18-Card Shoe Verified.');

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

  const card = THEMED_DECK_CARDS.emerald_weald.find((c) => c.baseExits.length === 4)!;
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
// TEST 4: 15-Tile Match State Machine (Vote -> 4-Card Opening Draft -> 5 Starting Tiles -> 5..1)
// -----------------------------------------------------------------------------
const fakeIo = {
  to: () => ({ emit: () => {} }),
} as unknown as import('socket.io').Server;

const fakeSocket = {
  id: 'human_1',
  join: () => {},
  emit: () => {},
} as unknown as import('socket.io').Socket;

const room = new GameRoom(fakeIo, 'TEST');
const intervalRef = (room as unknown as { tickInterval: NodeJS.Timeout | null }).tickInterval;
if (intervalRef) clearInterval(intervalRef);

const findValidRot = (
  cardExits: ('N' | 'E' | 'S' | 'W')[],
  slot: { requiredExits: ('N' | 'E' | 'S' | 'W')[] }
) => {
  for (let r = 0; r < 4; r++) {
    if (cardCanAttachToSlot(cardExits, r, slot as import('../../../shared/protocol.js').OpenExitSlot)) {
      return r;
    }
  }
  return 0;
};

{
  room.addPlayer(fakeSocket);
  assert.equal(room.getSnapshot().phase, 'lobby');

  room.handleLobbyUpdate('human_1', { heroClass: 'garrik', ready: true });
  let snap = room.getSnapshot();
  assert.equal(snap.phase, 'deck_vote', 'Readying in lobby must enter deck_vote phase');
  assert.equal(snap.players.length, 4, 'Should auto-fill 4-hero party');

  room.handleCastDeckVote('human_1', { deckId: 'ironpeak_delve', lock: true });
  snap = room.getSnapshot();
  assert.equal(snap.phase, 'opening_draft', 'Locking deck vote must enter opening_draft');
  assert.equal(snap.lockedDeckId, 'ironpeak_delve');
  assert.equal(snap.deckTotalCount, 18, 'Curated match deck has 18 cards');
  assert.equal(snap.tiles.length, 5, 'Opening draft starts with 5 Diagonal Core & Starter Buffer tiles');
  const redFountain = snap.tiles.find((t) => t.spineRole === 'red_fountain')!;
  assert.ok(redFountain, 'RF tile must exist');
  assert.equal(redFountain.chestId, null, 'Team Fountains must have no repeatable free chest');
  assert.equal(snap.openingDraft.totalPicks, 4, 'Opening draft picks 4 cards (9 starting tiles total)');
  assert.equal(snap.openingDraft.secondsRemaining, 60, 'Opening draft timer must start at 60s');

  // Pick 1: Place on Crimson diagonal hemisphere (x + z <= -1 during Act 1 & Opening Draft!)
  let handCard = snap.openingDraft.hand[0];
  const nSlot =
    snap.openExits.find(
      (s) =>
        s.gridX === -1 &&
        s.gridZ === -1 &&
        [0, 1, 2, 3].some((r) => cardCanAttachToSlot(handCard.baseExits, r, s))
    ) ||
    snap.openExits.find((s) =>
      [0, 1, 2, 3].some((r) => cardCanAttachToSlot(handCard.baseExits, r, s))
    )!;
  assert.ok(
    nSlot && nSlot.gridX + nSlot.gridZ <= -1,
    'Act 1 Opening Draft must enforce Crimson diagonal hemisphere placement'
  );
  room.handleOpeningDraftPlace('human_1', {
    gridX: nSlot.gridX,
    gridZ: nSlot.gridZ,
    rotation: findValidRot(handCard.baseExits, nSlot),
  });
  snap = room.getSnapshot();
  assert.equal(snap.openingDraft.completedPicks, 1);
  assert.equal(snap.tiles.length, 6);

  // Picks 2 and 3 belong to bots: the turn queue alternates Crimson and Cobalt, and bots take
  // their own team's turns (after a short "thinking" pause) instead of handing them all to the human.
  const tickOpening = (room as unknown as { update: (dt: number) => void }).update.bind(room);
  for (let i = 0; i < 120 && room.getSnapshot().phase === 'opening_draft'; i++) {
    const before = room.getSnapshot().openingDraft;
    if (before.awaitingAiFifth || before.completedPicks >= 4) break;
    tickOpening(0.1);
  }
  snap = room.getSnapshot();
  const placedBy = snap.openingDraft.placedOrder.map((rec) => rec.placedBy);
  assert.equal(snap.openingDraft.placedOrder.length >= 3, true, 'Bots must place their own opening picks');
  const placedTeams = snap.openingDraft.placedOrder
    .slice(0, 3)
    .map((rec) =>
      rec.gridX + rec.gridZ < 0 ? 'crimson' : rec.gridX + rec.gridZ > 0 ? 'cobalt' : 'spine'
    );
  assert.ok(placedTeams.includes('crimson') && placedTeams.includes('cobalt'), `Opening picks reach both halves (${placedBy.join(', ')})`);

  assert.equal(
    snap.openingDraft.completedPicks,
    4,
    'AI 4th opening pick must complete after 3 player picks'
  );
  assert.ok(snap.openingDraft.aiDecision, 'AI opening decision & breakdown must be populated');
  assert.equal(snap.tiles.length, 9, '5 core/starter tiles + 4 opening picks = 9 starting world tiles');

  // Skip AI reveal wait -> transitions directly to 5-to-1 countdown -> launch playing phase
  room.handleOpeningDraftAiAssist('human_1');
  snap = room.getSnapshot();
  assert.equal(snap.phase, 'countdown');
  assert.equal(snap.countdownSeconds, 5, 'Must run a 5-to-1 countdown timer');

  const updateFn = (room as unknown as { update: (dt: number) => void }).update.bind(room);
  for (let i = 0; i < 60; i++) updateFn(0.1);
  snap = room.getSnapshot();
  assert.equal(snap.phase, 'playing', 'After 5-to-1 countdown, match must enter playing phase');

  assert.equal(
    room.isPointWalkable(-1.5 * TILE_WORLD_SIZE, -2 * TILE_WORLD_SIZE, 0.72),
    true,
    'Wide organic seam between RF (-2,-2) and Red Buffer (-1,-2) at (-1.5, -2) tiles must be walkable'
  );
  console.log('PASS T4: Match State Machine & 9 Starting Tiles (Diagonal Core + Fountains + Draft) Verified.');

  // ---------------------------------------------------------------------------
  // TEST 5: Guarded Waystone Chest -> Clear 5 Guards -> Channel Interrupt & Complete -> Frozen Stasis -> Tile #6
  // ---------------------------------------------------------------------------
  const internalPlayers = (
    room as unknown as {
      players: Map<string, { state: import('../../../shared/protocol.js').PlayerState }>;
    }
  ).players;
  const p1 = internalPlayers.get('human_1')!.state;
  for (const pl of internalPlayers.values()) {
    if (pl.state.isBot) pl.state.team = p1.team;
  }
  p1.respawnTimer = 0;
  p1.hp = p1.maxHp;
  const spawnChestFn = (
    room as unknown as { spawnGuardedWaystoneChest: () => void }
  ).spawnGuardedWaystoneChest.bind(room);
  spawnChestFn();

  snap = room.getSnapshot();
  assert.ok(snap.activeWaystoneTileId, 'Waystone Chest must activate on an outer tile');
  const wayTile = snap.tiles.find((t) => t.id === snap.activeWaystoneTileId)!;
  assert.equal(wayTile.chestActive, true);
  assert.equal(wayTile.chestLocked, true, 'Waystone Chest must spawn ward-locked');
  assert.equal(wayTile.chestGuardsRemaining, 5, 'Waystone Chest must spawn with 5 guardian mobs');

  const cx = wayTile.gridX * TILE_WORLD_SIZE + wayTile.chestX;
  const cz = wayTile.gridZ * TILE_WORLD_SIZE + wayTile.chestZ;
  p1.x = cx;
  p1.z = cz;

  // Attempt to open locked chest -> stays locked, does NOT grant draft!
  room.handleOpenChest('human_1');
  snap = room.getSnapshot();
  assert.equal(snap.players.find((p) => p.id === 'human_1')!.isPlacingTile, false);
  assert.ok(
    snap.soundEvents?.some((e) => e.kind === 'chest_locked'),
    'Locked chest attempt must emit chest_locked audio event'
  );

  // Slay all 5 guardian mobs -> ward shatters
  const enemiesMap = (
    room as unknown as {
      enemies: Map<string, { id: string; guardChestTileId?: string | null; hp: number }>;
    }
  ).enemies;
  const damageEnemyFn = (
    room as unknown as {
      damageEnemy: (
        en: unknown,
        amt: number,
        attacker: typeof p1,
        isCrit?: boolean
      ) => void;
    }
  ).damageEnemy.bind(room);
  for (const en of Array.from(enemiesMap.values())) {
    if (en.guardChestTileId === wayTile.id) {
      damageEnemyFn(en, en.hp + 50, p1, true);
    }
  }
  updateFn(0.1);
  snap = room.getSnapshot();
  const wayUnlocked = snap.tiles.find((t) => t.id === wayTile.id)!;
  assert.equal(wayUnlocked.chestLocked, false, 'Slaying all 5 guards must shatter the Waystone Ward');
  assert.equal(wayUnlocked.chestGuardsRemaining, 0);

  // Start 2.0s channel, then take damage -> must interrupt channel & emit floating player_hit damage!
  p1.x = cx;
  p1.z = cz;
  room.handleOpenChest('human_1');
  updateFn(0.4);
  const damageFn = (
    room as unknown as { damagePlayer: (p: typeof p1, dmg: number) => void }
  ).damagePlayer.bind(room);
  const hpBeforeHit = p1.hp;
  damageFn(p1, 14);
  snap = room.getSnapshot();
  assert.ok(p1.hp < hpBeforeHit, 'Player damage must reduce HP');
  const interruptedTile = snap.tiles.find((t) => t.id === wayTile.id)!;
  assert.equal(interruptedTile.chestChannelPlayerId, null, 'Damage must interrupt Waystone channel');
  assert.ok(
    snap.floatingEvents?.some((ev) => ev.kind === 'player_hit' && ev.targetId === 'human_1'),
    'Taking damage must emit floating player_hit damage text'
  );

  // Clear ambient enemies so the 2.1s uninterrupted channel test is deterministic
  enemiesMap.clear();

  // Re-channel uninterrupted for 2.1s -> opens chest & enters Invincible Frozen Stasis
  p1.x = cx;
  p1.z = cz;
  room.handleOpenChest('human_1');
  for (let i = 0; i < 22; i++) updateFn(0.1);

  snap = room.getSnapshot();
  const meFrozen = snap.players.find((p) => p.id === 'human_1')!;
  assert.equal(meFrozen.isPlacingTile, true, 'Completing channel must freeze player in invincible stasis');
  assert.ok(meFrozen.pendingDraft, 'Player must receive deterministic draft from locked deck');

  const hpFrozen = p1.hp;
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
  assert.equal(p1.hp, hpFrozen, 'Frozen placing player must take 0 damage');

  // Confirm placement -> expands world from 9 -> 10 tiles!
  const opt = meFrozen.pendingDraft!.options[0];
  const validInGameSlot = snap.openExits.find(
    (s) =>
      s.gridX + s.gridZ <= -1 &&
      [0, 1, 2, 3].some((r) => cardCanAttachToSlot(opt.baseExits, r, s))
  )!;
  room.handlePlaceTile('human_1', {
    gridX: validInGameSlot.gridX,
    gridZ: validInGameSlot.gridZ,
    rotation: findValidRot(opt.baseExits, validInGameSlot),
  });

  snap = room.getSnapshot();
  const meReleased = snap.players.find((p) => p.id === 'human_1')!;
  assert.equal(meReleased.isPlacingTile, false);
  assert.equal(meReleased.pendingDraft, null);
  assert.equal(snap.tiles.length, 10, 'Map must expand from 9 starting tiles to 10 after Waystone claim');
  console.log('PASS T5: Guarded Waystone Chest (Ward Lock, 2s Channel Interrupt, Invincible Stasis -> Tile #10).');

  // ---------------------------------------------------------------------------
  // TEST 6: Tactical Pack AI (Surround Slots, Anti-Stacking Separation, Ranged Kiting)
  // ---------------------------------------------------------------------------
  {
    const makePackMob = (
      id: string,
      kind: import('../../../shared/protocol.js').EnemyType,
      x: number,
      z: number,
      role: 'melee' | 'ranged'
    ): PackEnemy => ({
      id,
      kind,
      name: kind,
      role,
      x,
      z,
      aimAngle: 0,
      hp: 100,
      maxHp: 100,
      scale: 1,
      isBoss: false,
      state: 'chase',
      moveSpeed: 5.5,
      contactDamage: 14,
      stunTimer: 0,
    });

    const packMobs: PackEnemy[] = Array.from({ length: 5 }, (_, idx) =>
      makePackMob(`mob_${idx}`, 'goblin', 12, 10 + idx * 0.2, 'melee')
    );
    const goals = assignMeleeSurroundGoals(packMobs, [p1]);
    assert.equal(goals.size, 5, 'Every melee goblin must receive a surround goal');
    const chosenGoals = Array.from(goals.values()).map((g) => `${g.goalX.toFixed(2)},${g.goalZ.toFixed(2)}`);
    assert.ok(
      new Set(chosenGoals).size >= 4,
      'Surround AI must assign distinct flank coordinates around the player'
    );

    // Overlap pass pushes stacked enemies apart
    const stacked: PackEnemy[] = [
      makePackMob('s1', 'goblin', 5, 5, 'melee'),
      makePackMob('s2', 'goblin', 5.05, 5.02, 'melee'),
      makePackMob('s3', 'orc', 5.0, 5.06, 'melee'),
    ];
    for (let pass = 0; pass < 6; pass++) {
      resolveEnemyOverlapPass(stacked, () => true);
    }
    for (let i = 0; i < stacked.length; i++) {
      for (let j = i + 1; j < stacked.length; j++) {
        const sepDist = Math.hypot(stacked[i].x - stacked[j].x, stacked[i].z - stacked[j].z);
        assert.ok(sepDist > 0.75, `Pair (${i},${j}) must separate cleanly (dist=${sepDist.toFixed(2)})`);
      }
    }

    // Ranged enemy inside minRange retreats away from player
    const archer = makePackMob('arch_1', 'goblin_archer', 2.0, 0, 'ranged');
    const rangedMove = computeRangedMovement(archer, { x: 0, z: 0 }, 0, 0);
    assert.equal(rangedMove.inSweetSpot, false);
    assert.ok(rangedMove.dirX > 0.5, 'Ranged enemy closer than minRange must retreat (+X away from 0,0)');
    console.log('PASS T6: Tactical Pack AI (Surround Flanking, Overlap Separation, Ranged Retreat).');
  }

  // ---------------------------------------------------------------------------
  // TEST 7: Clearable Abyssal Fog & Violet Fog Anchor Banishment
  // ---------------------------------------------------------------------------
  {
    const corruptFn = (
      room as unknown as { corruptOuterTileWithAbyssalFog: () => void }
    ).corruptOuterTileWithAbyssalFog.bind(room);
    corruptFn();

    snap = room.getSnapshot();
    const fogTile = snap.tiles.find((t) => t.fogState === 'corrupted' && t.corrupted);
    assert.ok(fogTile, 'Outer tile with alive spawner must become corrupted with Abyssal Fog');
    assert.ok(
      (fogTile!.fogAnchorSpawnerIds?.length ?? 0) >= 1,
      'Corrupted tile must designate at least 1 Violet Fog Anchor spawner'
    );

    // Move p1 well inside corrupted tile (10m offset avoids center healing shrines at 0,0) & tick 2.4s
    p1.x = fogTile!.gridX * TILE_WORLD_SIZE + 10;
    p1.z = fogTile!.gridZ * TILE_WORLD_SIZE + 10;
    p1.hp = p1.maxHp;
    const hpPreFog = p1.hp;
    let sawFogHit = false;
    for (let i = 0; i < 24; i++) {
      updateFn(0.1);
      const s = room.getSnapshot();
      if (s.floatingEvents?.some((ev) => ev.kind === 'player_hit' && ev.targetId === 'human_1')) {
        sawFogHit = true;
      }
    }
    assert.ok(p1.hp < hpPreFog, 'Standing in Abyssal Fog must drain HP');
    assert.ok(sawFogHit, 'Abyssal Fog damage must emit floating player_hit numbers');

    // Destroy all Fog Anchor spawners on that tile -> Fog banished & awards +65g / +150 bankedScore!
    const spawnersMap = (
      room as unknown as { spawners: Map<string, { id: string; tileId: string; hp: number }> }
    ).spawners;
    const damageSpawnerFn = (
      room as unknown as {
        damageSpawner: (sp: unknown, amount: number, attacker: typeof p1) => void;
      }
    ).damageSpawner.bind(room);

    const goldBeforeClear = p1.gold;
    const bankedBeforeClear = p1.bankedScore;
    for (const spId of [...(fogTile!.fogAnchorSpawnerIds || [])]) {
      const sp = spawnersMap.get(spId) as ({ hp: number; warded?: boolean } & object) | undefined;
      // Patch 0.5.0: a spawner is Warded while its own mobs stand close; this test only checks the fog
      if (sp) sp.warded = false;
      if (sp) damageSpawnerFn(sp, sp.hp + 100, p1);
    }

    snap = room.getSnapshot();
    const clearedTile = snap.tiles.find((t) => t.id === fogTile!.id)!;
    assert.equal(clearedTile.corrupted, false, 'Destroying all Fog Anchors must clear tile corruption');
    assert.equal(clearedTile.fogState, 'none', 'Fog state must reset to none after anchor kill');
    assert.ok(p1.gold >= goldBeforeClear + 65, 'Banishing Abyssal Fog must award +65 gold');
    assert.ok(
      p1.bankedScore >= bankedBeforeClear + 150,
      'Banishing Abyssal Fog must award +150 banked score'
    );
    console.log('PASS T7: Clearable Abyssal Fog, Fog Burn Floating Damage & Anchor Banishment.');
  }

  // ---------------------------------------------------------------------------
  // TEST 8: Named Landmarks — Mid-Game Awakening & Late-Game Crown Reliquary / Wardstone
  // ---------------------------------------------------------------------------
  {
    const tilesMap = (
      room as unknown as {
        tiles: Map<string, import('../../../shared/protocol.js').TileData>;
      }
    ).tiles;
    const resMap = (
      room as unknown as {
        resources: Map<string, import('../../../shared/protocol.js').ResourceNodeState>;
      }
    ).resources;
    const outerTiles = Array.from(tilesMap.values()).filter((t) => t.id !== 'tile_0_0');
    assert.ok(outerTiles.length >= 2, 'Should have multiple outer tiles for Landmark checks');

    const tRebloom = outerTiles[0];
    tRebloom.tier = 'landmark';
    tRebloom.midGameDynamic = 'vein_rebloom';
    tRebloom.midGameLabel = 'Mid: Resource Re-Bloom';
    tRebloom.lateGameDynamic = 'crown_reliquary';
    tRebloom.lateGameLabel = 'Late: Crown Reliquary';
    tRebloom.midGameAwakened = false;
    tRebloom.lateGameAwakened = false;
    tRebloom.crownCacheAvailable = false;
    tRebloom.crownCacheClaimed = false;

    const tWell = outerTiles[1];
    tWell.tier = 'landmark';
    tWell.midGameDynamic = 'sanctum_wellspring';
    tWell.midGameLabel = 'Mid: Wellspring';
    tWell.lateGameDynamic = 'abyssal_wardstone';
    tWell.lateGameLabel = 'Late: Abyssal Wardstone';
    tWell.midGameAwakened = false;
    tWell.lateGameAwakened = false;
    tWell.corrupted = false;
    tWell.fogState = 'none';
    tWell.owner = 'neutral';
    tWell.bannerHp = 0;

    // Collect existing resource nodes on tRebloom so we can verify vein_rebloom restores them!
    let markedCollected = 0;
    for (const res of resMap.values()) {
      if (res.tileId === tRebloom.id) {
        res.collected = true;
        markedCollected++;
      }
    }
    if (markedCollected === 0) {
      resMap.set('test_rebloom_res', {
        id: 'test_rebloom_res',
        tileId: tRebloom.id,
        kind: 'mithril_ore',
        name: 'Mithril Ore Vein',
        x: tRebloom.gridX * TILE_WORLD_SIZE + 2,
        z: tRebloom.gridZ * TILE_WORLD_SIZE + 2,
        value: 35,
        collected: true,
      });
    }

    // Advance match clock into Mid-Game (>= 270s) -> Mid-Game Awakening fires!
    (room as unknown as { matchElapsedSeconds: number }).matchElapsedSeconds = 275;
    updateFn(0.1);
    snap = room.getSnapshot();
    const awakenedRebloom = snap.tiles.find((t) => t.id === tRebloom.id)!;
    assert.equal(awakenedRebloom.midGameAwakened, true, 'Landmark must awaken in Mid-Game');
    const restoredCount = (snap.resources || []).filter(
      (r) => r.tileId === tRebloom.id && !r.collected
    ).length;
    assert.ok(restoredCount >= 1, 'vein_rebloom must restore collected resource nodes on awakening');

    // Test sanctum_wellspring heal + cooldown reduction (clear mobs/hazards on tWell for deterministic heal check)
    (room as unknown as { enemies: Map<string, unknown> }).enemies.clear();
    (room as unknown as { shrines: Map<string, unknown> }).shrines.clear();
    p1.respawnTimer = 0;
    p1.x = tWell.gridX * TILE_WORLD_SIZE;
    p1.z = tWell.gridZ * TILE_WORLD_SIZE;
    p1.hp = Math.max(10, p1.maxHp - 40);
    p1.cooldowns.q = 3.0;
    const hpPreWell = p1.hp;
    const qPreWell = p1.cooldowns.q;
    for (let i = 0; i < 10; i++) updateFn(0.1);
    assert.ok(p1.hp > hpPreWell, 'sanctum_wellspring must heal hero inside landmark');
    assert.ok(p1.cooldowns.q < qPreWell - 1.0, 'sanctum_wellspring must accelerate cooldown recovery');

    // Advance match clock into Late-Game (>= ACT3_START_SEC = 720s) -> Crown Reliquary opens & Wardstone resists fog!
    (room as unknown as { matchElapsedSeconds: number }).matchElapsedSeconds = 725;
    p1.x = 0;
    p1.z = 0;
    updateFn(0.1);
    snap = room.getSnapshot();
    const lateRebloom = snap.tiles.find((t) => t.id === tRebloom.id)!;
    const lateWell = snap.tiles.find((t) => t.id === tWell.id)!;
    assert.equal(lateRebloom.lateGameAwakened, true, 'Landmark must resonate in Late-Game');
    assert.equal(lateRebloom.crownCacheAvailable, true, 'Crown Reliquary cache must unlock in Late-Game');
    assert.equal(lateWell.lateGameAwakened, true);

    // Move p1 onto Crown Reliquary center -> claims +150g & +350 bankedScore!
    const goldPreCrown = p1.gold;
    const bankedPreCrown = p1.bankedScore;
    p1.x = tRebloom.gridX * TILE_WORLD_SIZE;
    p1.z = tRebloom.gridZ * TILE_WORLD_SIZE;
    updateFn(0.1);
    snap = room.getSnapshot();
    const claimedTile = snap.tiles.find((t) => t.id === tRebloom.id)!;
    assert.equal(claimedTile.crownCacheClaimed, true, 'Stepping onto Crown Reliquary center claims it');
    assert.equal(claimedTile.crownCacheAvailable, false);
    assert.ok(p1.gold >= goldPreCrown + 150, 'Crown Reliquary must award +150 gold');
    assert.ok(p1.bankedScore >= bankedPreCrown + 350, 'Crown Reliquary must award +350 banked score');

    // Abyssal Wardstone stays uncorrupted by outer tile corruption!
    const corruptFn = (
      room as unknown as { corruptOuterTileWithAbyssalFog: () => void }
    ).corruptOuterTileWithAbyssalFog.bind(room);
    corruptFn();
    corruptFn();
    snap = room.getSnapshot();
    const wardAfter = snap.tiles.find((t) => t.id === tWell.id)!;
    assert.equal(wardAfter.corrupted, false, 'Awakened abyssal_wardstone must resist Abyssal Fog corruption');
    console.log('PASS T8: Named Landmarks (Mid Awakening, Wellspring, Re-Bloom, Crown Reliquary & Wardstone).');
  }

  // ---------------------------------------------------------------------------
  // TEST 9: Zero Server-Side In-Match Relic Gameplay Modifiers (100% Cosmetic Vault)
  // ---------------------------------------------------------------------------
  {
    const relicRoom = new GameRoom(fakeIo, 'RELC');
    const relicInt = (relicRoom as unknown as { tickInterval: NodeJS.Timeout | null }).tickInterval;
    if (relicInt) clearInterval(relicInt);

    const vetSock = {
      id: 'human_vet',
      join: () => {},
      emit: () => {},
    } as unknown as import('socket.io').Socket;
    const rookieSock = {
      id: 'human_rookie',
      join: () => {},
      emit: () => {},
    } as unknown as import('socket.io').Socket;

    relicRoom.addPlayer(vetSock);
    relicRoom.addPlayer(rookieSock);
    relicRoom.handleLobbyUpdate('human_vet', {
      heroClass: 'garrik',
      team: 'crimson',
      relicId: 'scavenger_satchel',
      ready: true,
    });
    relicRoom.handleLobbyUpdate('human_rookie', {
      heroClass: 'garrik',
      team: 'cobalt',
      relicId: 'none',
      ready: true,
    });
    relicRoom.handleCastDeckVote('human_vet', { deckId: 'emerald_weald', lock: true });
    relicRoom.handleCastDeckVote('human_rookie', { deckId: 'emerald_weald', lock: true });
    const launchFn = (relicRoom as unknown as { launchMatch: () => void }).launchMatch.bind(relicRoom);
    launchFn();

    const relicSnap = relicRoom.getSnapshot();
    const pVet = relicSnap.players.find((p) => p.id === 'human_vet')!;
    const pRookie = relicSnap.players.find((p) => p.id === 'human_rookie')!;
    // Cosmetic keepsake ID may be persisted/synced, but starting gold & stats must be 100% identical
    assert.equal(pVet.relicId, 'scavenger_satchel');
    assert.equal(pRookie.relicId, 'none');
    assert.equal(pVet.gold, 35, 'scavenger_satchel must NOT grant bonus starting gold');
    assert.equal(pVet.gold, pRookie.gold, 'veteran and new player must start with identical gold');
    assert.equal(pVet.maxHp, pRookie.maxHp, 'veteran and new player must start with identical maxHp');
    assert.equal(pVet.attackDamage, pRookie.attackDamage, 'veteran and new player must start with identical attackDamage');
    assert.equal(pVet.moveSpeed, pRookie.moveSpeed, 'veteran and new player must start with identical moveSpeed');
    assert.equal(pVet.xp, pRookie.xp, 'veteran and new player must start with identical starting XP');

    // Internal handles to test fog damage, resource XP, boss/champion/fog-anchor bounties, and FoW vision
    const roomAny = relicRoom as unknown as {
      players: Map<string, { state: import('../../../shared/protocol.js').PlayerState }>;
      resources: Map<string, import('../../../shared/protocol.js').ResourceNodeState>;
      enemies: Map<string, Record<string, unknown>>;
      spawners: Map<string, Record<string, unknown>>;
      tiles: Map<string, import('../../../shared/protocol.js').TileData>;
      damagePlayer: (p: import('../../../shared/protocol.js').PlayerState, dmg: number, source?: 'combat' | 'fog') => void;
      updateResourcesAndShrines: (dt: number) => void;
      damageEnemy: (enemy: Record<string, unknown>, amount: number, attacker: import('../../../shared/protocol.js').PlayerState, isCrit?: boolean) => void;
      damageSpawner: (spawner: Record<string, unknown>, amount: number, attacker: import('../../../shared/protocol.js').PlayerState) => void;
    };
    const vetState = roomAny.players.get('human_vet')!.state;
    const rookieState = roomAny.players.get('human_rookie')!.state;

    // 9a. Collapse/Abyssal Fog damage: 'wayfarer_lantern' vs 'none' must be 100% identical
    vetState.relicId = 'wayfarer_lantern';
    rookieState.relicId = 'none';
    vetState.hp = vetState.maxHp;
    rookieState.hp = rookieState.maxHp;
    roomAny.damagePlayer(vetState, 20, 'fog');
    roomAny.damagePlayer(rookieState, 20, 'fog');
    assert.equal(
      vetState.maxHp - vetState.hp,
      rookieState.maxHp - rookieState.hp,
      'wayfarer_lantern must NOT reduce fog damage'
    );

    // 9b. FoW Vision radius: 'wayfarer_lantern' vs 'none' must be 100% identical
    assert.equal(
      computeHeroVisionRadius(vetState, { collapseState: 'safe' }),
      computeHeroVisionRadius(rookieState, { collapseState: 'safe' }),
      'wayfarer_lantern must NOT grant bonus FoW vision radius'
    );

    // 9c. Resource node XP: 'cartographer_quill' vs 'none' must be 100% identical
    vetState.relicId = 'cartographer_quill';
    rookieState.relicId = 'none';
    const vetXpBefore = vetState.xp;
    const rookieXpBefore = rookieState.xp;
    roomAny.resources.set('test_res_vet', {
      id: 'test_res_vet',
      tileId: '0,0',
      kind: 'mithril_ore',
      name: 'Test Ore',
      x: vetState.x,
      z: vetState.z,
      value: 40,
      collected: false,
    });
    roomAny.resources.set('test_res_rookie', {
      id: 'test_res_rookie',
      tileId: '0,0',
      kind: 'mithril_ore',
      name: 'Test Ore',
      x: rookieState.x,
      z: rookieState.z,
      value: 40,
      collected: false,
    });
    roomAny.updateResourcesAndShrines(0.05);
    assert.equal(
      vetState.xp - vetXpBefore,
      rookieState.xp - rookieXpBefore,
      'cartographer_quill must NOT grant bonus resource XP'
    );

    // 9d. Boss damage, champion kill & fog anchor banish: 'bounty_seal' vs 'none' must be 100% identical
    vetState.relicId = 'bounty_seal';
    rookieState.relicId = 'none';
    const makeChamp = (id: string) => ({
      id,
      name: 'Test Champ',
      kind: 'orc',
      x: 0,
      z: 0,
      vx: 0,
      vz: 0,
      hp: 10,
      maxHp: 10,
      attackDamage: 10,
      moveSpeed: 4,
      state: 'idle',
      homeX: 0,
      homeZ: 0,
      tileId: '0,0',
      tier: 2,
      elite: true,
      championTileId: '0,0',
      isBoss: false,
      burning: false,
      burnTimer: 0,
      chilledTimer: 0,
      stunTimer: 0,
      attackCd: 1,
      lastHitAt: new Map<string, number>(),
    });
    const vetGoldBeforeChamp = vetState.gold;
    const vetBankBeforeChamp = vetState.bankedScore;
    const rookieGoldBeforeChamp = rookieState.gold;
    const rookieBankBeforeChamp = rookieState.bankedScore;
    const champ1 = makeChamp('champ_vet');
    const champ2 = makeChamp('champ_rookie');
    roomAny.enemies.set(champ1.id, champ1);
    roomAny.enemies.set(champ2.id, champ2);
    roomAny.damageEnemy(champ1, 100, vetState, false);
    roomAny.damageEnemy(champ2, 100, rookieState, false);
    assert.equal(
      vetState.gold - vetGoldBeforeChamp,
      rookieState.gold - rookieGoldBeforeChamp,
      'bounty_seal must NOT grant bonus champion gold'
    );
    assert.equal(
      vetState.bankedScore - vetBankBeforeChamp,
      rookieState.bankedScore - rookieBankBeforeChamp,
      'bounty_seal must NOT grant bonus champion banked score'
    );

    // Boss damage score equality
    const vetBossDmgBefore = vetState.score.minibossDamage;
    const rookieBossDmgBefore = rookieState.score.minibossDamage;
    const fakeBoss = {
      ...makeChamp('boss_test'),
      isBoss: true,
      championTileId: undefined,
      hp: 5000,
      maxHp: 5000,
    };
    roomAny.enemies.set(fakeBoss.id, fakeBoss);
    roomAny.damageEnemy(fakeBoss, 100, vetState, false);
    roomAny.damageEnemy(fakeBoss, 100, rookieState, false);
    assert.equal(
      vetState.score.minibossDamage - vetBossDmgBefore,
      rookieState.score.minibossDamage - rookieBossDmgBefore,
      'bounty_seal must NOT inflate minibossDamage score'
    );

    // Fog anchor banish equality
    const sampleTile = Array.from(roomAny.tiles.values())[0];
    sampleTile.fogState = 'corrupted';
    sampleTile.corrupted = true;
    sampleTile.fogAnchorSpawnerIds = ['fog_sp_vet'];
    const sp1 = { id: 'fog_sp_vet', tileId: sampleTile.id, x: 0, z: 0, hp: 10, maxHp: 10, tier: 1, warded: false };
    roomAny.spawners.set(sp1.id, sp1);
    const vetGoldBeforeFog = vetState.gold;
    const vetBankBeforeFog = vetState.bankedScore;
    roomAny.damageSpawner(sp1, 50, vetState);

    sampleTile.fogState = 'corrupted';
    sampleTile.corrupted = true;
    sampleTile.fogAnchorSpawnerIds = ['fog_sp_rookie'];
    const sp2 = { id: 'fog_sp_rookie', tileId: sampleTile.id, x: 0, z: 0, hp: 10, maxHp: 10, tier: 1, warded: false };
    roomAny.spawners.set(sp2.id, sp2);
    const rookieGoldBeforeFog = rookieState.gold;
    const rookieBankBeforeFog = rookieState.bankedScore;
    roomAny.damageSpawner(sp2, 50, rookieState);
    assert.equal(
      vetState.gold - vetGoldBeforeFog,
      rookieState.gold - rookieGoldBeforeFog,
      'bounty_seal must NOT grant bonus fog-banish gold'
    );
    assert.equal(
      vetState.bankedScore - vetBankBeforeFog,
      rookieState.bankedScore - rookieBankBeforeFog,
      'bounty_seal must NOT grant bonus fog-banish banked score'
    );

    console.log('PASS T9: Zero Server-Side Relic Gameplay Modifiers Verified (100% Cosmetic Vault).');
  }
}

console.log('ALL ARCHITECTURAL & PLAYTEST OVERHAUL TESTS PASSED!');
