import assert from 'node:assert/strict';
import type { Server, Socket } from 'socket.io';
import { GameRoom } from '../GameRoom.js';
import { TileGenerator } from '../TileGenerator.js';
import { EventCardDeck } from '../EventCardDeck.js';
import { MapGridAndSpineBuilder } from '../game/MapGridAndSpineBuilder.js';
import {
  HERO_ROSTER,
  TILE_WORLD_SIZE,
  TILES_SYNC_EVENT,
  type DeckThemeId,
  type HeroId,
  type PlayerState,
  type TilesSyncPayload,
  type WorldSnapshot,
} from '../../../shared/protocol.js';
import { getDeckCards } from '../../../shared/themedDecks.js';
import { ACT3_START_SEC } from '../../../shared/balance/pacing.js';
import { MINIBOSS_TELEGRAPH_SEC } from '../game/objectiveSystem.js';
import { BOSS_ARENA_WARNING_VISION_RADIUS } from '../game/FogOfWarSystem.js';
import { getDeckSpawnerVariantName } from '../../../shared/decks/deckEnemyRosters.js';

interface RecordedEmit {
  target: string;
  event: string;
  payload: any;
}

function createRoomWithRecordedIo(code = 'W7GT'): { room: GameRoom; events: RecordedEmit[] } {
  const events: RecordedEmit[] = [];
  const io = {
    to: (target: string) => ({
      emit: (event: string, payload: unknown) => {
        events.push({ target, event, payload });
      },
    }),
  } as unknown as Server;
  const room = new GameRoom(io, code);
  clearInterval((room as any).tickInterval);
  return { room, events };
}

function makeFakeSocket(id: string): Socket {
  return {
    id,
    join: () => undefined,
  } as unknown as Socket;
}

function launchTwoHumanPlayingRoom(
  code: string,
  deckId: DeckThemeId = 'emerald_weald',
  h1Hero: HeroId = 'garrik',
  h2Hero: HeroId = 'vaelen'
): { room: GameRoom; events: RecordedEmit[]; h1: PlayerState; h2: PlayerState } {
  const { room, events } = createRoomWithRecordedIo(code);
  const r = room as any;
  room.setFastMatch(true);
  room.addPlayer(makeFakeSocket('h1'));
  room.addPlayer(makeFakeSocket('h2'));
  room.handleLobbyUpdate('h1', { heroClass: h1Hero, team: 'crimson', ready: true });
  room.handleLobbyUpdate('h2', { heroClass: h2Hero, team: 'cobalt', ready: true });
  r.checkLobbyReadyTransition();
  r.deckManager.castVote('h1', deckId, true);
  r.deckManager.castVote('h2', deckId, true);
  room.handleDevFastForward({});
  const h1 = r.players.get('h1').state as PlayerState;
  const h2 = r.players.get('h2').state as PlayerState;
  return { room, events, h1, h2 };
}

// ============================================================================
// 1. GameRoom FoW Snapshot Filtering, TILES_SYNC_EVENT, DeadEnemyIds & Reveals
// ============================================================================
{
  const { room, events, h1, h2 } = launchTwoHumanPlayingRoom('W7F1', 'emerald_weald');
  const r = room as any;

  // Move everyone to their own fountains so teams don't see each other's halves
  const crimsonFountain = MapGridAndSpineBuilder.getTeamFountainWorldPos('crimson');
  const cobaltFountain = MapGridAndSpineBuilder.getTeamFountainWorldPos('cobalt');
  for (const p of r.players.values()) {
    const pt = p.state.team === 'crimson' ? crimsonFountain : cobaltFountain;
    p.state.x = pt.x;
    p.state.z = pt.z;
    p.state.respawnTimer = 0;
  }

  // Spawn an enemy in Cobalt's unexplored fountain corner and one visible to Crimson
  r.spawnEnemy('goblin', cobaltFountain.x + 2, cobaltFountain.z + 2, null, undefined, true);
  r.spawnEnemy('skeleton', crimsonFountain.x + 3, crimsonFountain.z + 3, null, undefined, true);

  events.length = 0;
  room.broadcastSnapshot();

  const h1Snaps = events.filter((e) => e.target === 'h1' && e.event === 'world_snapshot');
  const h2Snaps = events.filter((e) => e.target === 'h2' && e.event === 'world_snapshot');
  assert.equal(h1Snaps.length, 1, 'Crimson socket receives cached team snapshot');
  assert.equal(h2Snaps.length, 1, 'Cobalt socket receives cached team snapshot');

  const crimsonSnap = room.getSnapshot('crimson');
  const cobaltSnap = room.getSnapshot('cobalt');
  const unfilteredSnap = room.getSnapshot();

  assert.ok(unfilteredSnap.players.length === 4, 'unfiltered getSnapshot() keeps all 4 players for tests');
  assert.ok(crimsonSnap.fowMask && crimsonSnap.fowMask.length > 0, 'crimson snapshot carries fowMask');
  assert.equal(typeof crimsonSnap.fowRevision, 'number', 'crimson snapshot carries fowRevision');
  assert.equal(crimsonSnap.teamRoster?.length, 4, 'crimson snapshot carries 4-hero teamRoster stub');
  assert.ok(
    crimsonSnap.players.every((p) => p.team === 'crimson'),
    'unseen Cobalt heroes are filtered out of Crimson snapshot'
  );
  assert.ok(
    cobaltSnap.players.every((p) => p.team === 'cobalt'),
    'unseen Crimson heroes are filtered out of Cobalt snapshot'
  );
  assert.ok(
    crimsonSnap.enemies.every((e) => Math.hypot(e.x - crimsonFountain.x, e.z - crimsonFountain.z) < 25),
    'Crimson snapshot omits enemies deep in Cobalt fog'
  );
  assert.ok(
    !crimsonSnap.tiles.some((t) => t.spineRole === 'blue_fountain'),
    'Crimson FoW-filtered tiles omit unexplored Cobalt fountain'
  );

  // Move h2 into Crimson's active vision with sensitive fields -> sanitized rival stub appears
  h2.x = crimsonFountain.x + 4;
  h2.z = crimsonFountain.z + 4;
  h2.gold = 888;
  h2.cards = [EventCardDeck.drawCard('emerald_weald')];
  r.ensureFowSynced(0.05);
  const crimsonCloseSnap = room.getSnapshot('crimson');
  const seenRival = crimsonCloseSnap.players.find((p) => p.id === 'h2');
  assert.ok(seenRival, 'visible rival h2 appears in Crimson snapshot');
  assert.equal(seenRival!.gold, 0, 'visible rival gold is sanitized to 0');
  assert.equal(seenRival!.cards.length, 0, 'visible rival cards are stripped');
  assert.equal(seenRival!.pendingDraft, null, 'visible rival pendingDraft is stripped');

  // Verify TILES_SYNC_EVENT goes per-team to sockets when a new tile is placed
  events.length = 0;
  const card = getDeckCards('emerald_weald')[0];
  const bundle = TileGenerator.buildTileFromCard(card, -1, -1, 0, 'h1');
  bundle.tile.placedByTeam = 'crimson';
  r.mountBuiltTileBundle(bundle, false);
  room.broadcastSnapshot();
  const h1Syncs = events.filter((e) => e.target === 'h1' && e.event === TILES_SYNC_EVENT);
  const h2Syncs = events.filter((e) => e.target === 'h2' && e.event === TILES_SYNC_EVENT);
  assert.ok(h1Syncs.length >= 1, 'Crimson socket receives per-team TILES_SYNC_EVENT');
  assert.ok(
    (h1Syncs[0].payload as TilesSyncPayload).tiles.some((t) => t.gridX === -1 && t.gridZ === -1),
    'Crimson TILES_SYNC_EVENT includes Crimson placed tile'
  );
  assert.equal(
    h2Syncs.some((s) => (s.payload as TilesSyncPayload).tiles.some((t) => t.gridX === -1 && t.gridZ === -1)),
    false,
    'Cobalt TILES_SYNC_EVENT omits unexplored Crimson-placed tile'
  );

  // Kill a visible enemy -> deadEnemyIds populated on next broadcast and cleared after emit
  const visibleMob = Array.from(r.enemies.values()).find(
    (e: any) => Math.hypot(e.x - crimsonFountain.x, e.z - crimsonFountain.z) < 20
  ) as any;
  assert.ok(visibleMob, 'visible mob exists near Crimson fountain');
  const killedId = visibleMob.id as string;
  r.damageEnemy(visibleMob, 99999, h1, true);
  events.length = 0;
  room.broadcastSnapshot();
  const postKillWire = events.find((e) => e.target === 'h1' && e.event === 'world_snapshot')?.payload as WorldSnapshot;
  assert.ok(postKillWire.deadEnemyIds?.includes(killedId), 'visible death emits deadEnemyIds to Crimson');
  events.length = 0;
  room.broadcastSnapshot();
  const nextWire = events.find((e) => e.target === 'h1' && e.event === 'world_snapshot')?.payload as WorldSnapshot;
  assert.equal(nextWire.deadEnemyIds?.length ?? 0, 0, 'deadEnemyIds clears cleanly after snapshot emit');

  // Combat reveal & Act 3 18u Boss Arena Warning reveal
  h2.x = cobaltFountain.x;
  h2.z = cobaltFountain.z;
  r.ensureFowSynced(0.05);
  assert.equal(r.fow.isPointVisible('crimson', cobaltFountain.x, cobaltFountain.z), false);
  r.setRoomPvpDamageEnabled(true);
  r.damagePlayer(h1, 10, 'enemy', h2);
  r.ensureFowSynced(0.01);
  assert.equal(
    r.fow.isPointVisible('crimson', h2.x, h2.z),
    true,
    'combat reveal exposes unseen attacker position to victim team'
  );

  // Act 3 Boss Arena Warning reveal (18u at (0,0) for 15s)
  r.matchElapsedSeconds = ACT3_START_SEC - MINIBOSS_TELEGRAPH_SEC + 0.1;
  r.update(0.1);
  assert.ok(r.minibossTelegraphed, 'boss arena telegraph triggers');
  assert.equal(
    r.fow.isPointVisible('crimson', 0, 0),
    true,
    `Act 3 Boss Arena Warning reveals (0,0) within ${BOSS_ARENA_WARNING_VISION_RADIUS}u to Crimson`
  );
  assert.equal(
    r.fow.isPointVisible('cobalt', 0, 0),
    true,
    `Act 3 Boss Arena Warning reveals (0,0) within ${BOSS_ARENA_WARNING_VISION_RADIUS}u to Cobalt`
  );

  // Signal Beacon & Hostile Takeover vision sources
  r.tileFeatures.set('sig_1', {
    id: 'sig_1',
    tileId: 'tile_test_sig',
    kind: 'signal_beacon',
    x: 0,
    z: TILE_WORLD_SIZE,
    radius: 2,
    hp: 100,
    maxHp: 100,
    phase: 'active',
    timer: 10,
    fxX: 0,
    fxZ: TILE_WORLD_SIZE,
    angle: 0,
    obstacleId: null,
  });
  r.hittableFeatures.push({
    state: r.tileFeatures.get('sig_1'),
    hitRadius: 2,
    ownerId: 'h1',
  });
  const clearCard = { ...card, obstacles: [], baseExits: ['N', 'S', 'E', 'W'] as any };
  r.tiles.set('0,1', TileGenerator.buildTileFromCard(clearCard, 0, 1, 0, 'Test').tile);
  r.telegraphs.set('tg_ht', {
    id: 'tg_ht',
    ownerId: 'h2',
    kind: 'hostile_takeover',
    x: 0,
    z: -TILE_WORLD_SIZE,
    radius: 4,
    ttl: 4,
    maxTtl: 4,
    color: '#fbbf24',
    tickTimer: 0.5,
    triggered: false,
  });
  r.tiles.set('0,-1', TileGenerator.buildTileFromCard(clearCard, 0, -1, 0, 'Test').tile);
  r.ensureFowSynced(0.01);
  assert.equal(
    r.fow.isPointVisible('crimson', 0, TILE_WORLD_SIZE),
    true,
    'active signal_beacon grants Crimson vision'
  );
  assert.equal(
    r.fow.isPointVisible('cobalt', 0, -TILE_WORLD_SIZE),
    true,
    'active hostile_takeover grants Cobalt vision'
  );

  // Reginald Bot Hoard Shop Reserve (500g / 1000g preserved in Act 1 / Act 2+)
  const { room: botRoom } = createRoomWithRecordedIo('W7REG');
  const br = botRoom as any;
  botRoom.addBot();
  const botEntry = Array.from(br.players.values())[0] as any;
  botEntry.state.heroClass = 'reginald';
  botEntry.state.gold = 550; // item cost 60 + 500g reserve = 560 > 550 -> must not buy
  const fPos = MapGridAndSpineBuilder.getTeamFountainWorldPos(botEntry.state.team);
  botEntry.state.x = fPos.x;
  botEntry.state.z = fPos.z;
  botEntry.state.hp = 50; // heal items also respect or check reserve? Note reserve for Act 1 is 500g unless exempt; non-heal items definitely respect 500g
  const tileShopBundle = TileGenerator.buildTileFromCard(
    getDeckCards('emerald_weald').find((c) => c.tier === 'landmark')!,
    -1,
    -1,
    0,
    'Test'
  );
  tileShopBundle.tile.owner = botEntry.state.team;
  br.mountBuiltTileBundle(tileShopBundle, false);
  botEntry.state.x = tileShopBundle.tile.gridX * TILE_WORLD_SIZE;
  botEntry.state.z = tileShopBundle.tile.gridZ * TILE_WORLD_SIZE;
  botEntry.state.hp = botEntry.state.maxHp;
  const goldBeforeReg = botEntry.state.gold;
  br.botShopTick(botEntry);
  assert.equal(
    botEntry.state.gold,
    goldBeforeReg,
    'Reginald bot preserves 500g Hoard threshold against non-heal shop buys'
  );

  room.destroy();
  botRoom.destroy();
  console.log('PASS G1: GameRoom FoW snapshot filtering, per-team tiles_sync, deadEnemyIds, reveals & Reginald reserve verified.');
}

// ============================================================================
// 2. Deck+Tile Monster Packs, Named Champions, Combat Modifiers & Elite Affixes
// ============================================================================
{
  const spawnForDeck = (deckId: DeckThemeId) => {
    const { room, h1 } = launchTwoHumanPlayingRoom(`W7D_${deckId.slice(0, 4)}`, deckId);
    const r = room as any;
    const card = getDeckCards(deckId).find((c) => c.spawnerSlots.length > 0 && c.tier !== 'landmark')!;
    const bundle = TileGenerator.buildTileFromCard(card, -1, -1, 0, 'Test');
    bundle.tile.dangerTier = 3;
    bundle.tile.forceDangerTier = 3;
    r.mountBuiltTileBundle(bundle, false);
    const sp = Array.from(r.spawners.values()).find((s: any) => s.tileId === bundle.tile.id) as any;
    assert.ok(sp, `${deckId}: spawner mounted`);
    assert.equal(
      sp.deckVariantName,
      getDeckSpawnerVariantName(deckId, sp.kind),
      `${deckId}: spawner carries deckVariantName`
    );

    // Move hero into wake radius and tick so garrison pack + portal materializes
    h1.x = sp.x;
    h1.z = sp.z;
    for (let i = 0; i < 20; i++) r.update(0.1);
    const spawned = Array.from(r.enemies.values()).filter((e: any) => e.spawnerId === sp.id) as any[];
    assert.ok(spawned.length >= 3, `${deckId}: garrison pack materialized (${spawned.length})`);

    const snap = room.getSnapshot();
    const snapSp = snap.spawners.find((s) => s.id === sp.id)!;
    assert.equal(snapSp.deckVariantName, sp.deckVariantName);
    assert.equal(typeof snapSp.wavesSent, 'number');
    assert.equal(typeof snapSp.maxReinforcements, 'number');
    assert.equal(snapSp.halfWaveFired, false);

    // Trigger half-HP wave & check halfWaveFired (pull mobs outside ward radius first so damage lands unwarded)
    for (const en of spawned) en.x += 20;
    sp.warded = false;
    r.damageSpawner(sp, Math.ceil(sp.maxHp * 0.6), h1);
    r.update(0.1);
    assert.equal(room.getSnapshot().spawners.find((s) => s.id === sp.id)?.halfWaveFired, true);

    const affixedMob = spawned.find((e) => Boolean(e.affix));
    assert.ok(affixedMob, `${deckId}: Tier 3 spawner pack elite carries affix`);
    const eliteMob = affixedMob ?? spawned[0];
    assert.equal(eliteMob.deckId, deckId, `${deckId}: enemy carries deckId`);
    assert.ok(eliteMob.variantName, `${deckId}: enemy carries variantName`);

    // Exercise champion_bounty landmark awakening -> named deck+tile champion
    const landmarkCard = getDeckCards(deckId).find((c) => c.tier === 'landmark')!;
    const lmBundle = TileGenerator.buildTileFromCard(landmarkCard, 1, -1, 0, 'Test');
    lmBundle.tile.midGameDynamic = 'champion_bounty';
    r.mountBuiltTileBundle(lmBundle, false);
    r.matchElapsedSeconds = 500; // midGame active
    r.update(0.1);
    const champ = Array.from(r.enemies.values()).find((e: any) => e.championTileId === lmBundle.tile.id) as any;
    assert.ok(champ, `${deckId}: champion_bounty spawns deck+tile champion`);
    assert.equal(champ.isTileChampion, true);
    assert.equal(champ.deckId, deckId);
    assert.ok(champ.affix, `${deckId}: tile champion carries elite affix`);
    assert.notEqual(champ.variantName, 'Landmark Champion', `${deckId}: named variant overrides generic label`);

    const champSnap = room.getSnapshot().enemies.find((e) => e.id === champ.id)!;
    assert.equal(champSnap.variantName, champ.variantName);
    assert.equal(champSnap.affix, champ.affix);
    assert.equal(champSnap.isTileChampion, true);
    assert.equal(champSnap.deckId, deckId);

    // Exercise deck combat modifier & gilded/thorns affix hooks
    r.applyHostileCombatModifiers(deckId, champ.kind, h1, false, true, champ.affix, champ.x, champ.z);
    if (deckId === 'ironpeak_delve') {
      assert.ok(h1.activeBuffs.burning > 0, 'Ironpeak hit applies burning');
    } else if (deckId === 'frostpeak_spire') {
      assert.ok(h1.activeBuffs.chilled > 0, 'Frostpeak hit applies chilled');
    } else if (deckId === 'emerald_weald') {
      assert.ok((h1.rootTimer ?? 0) > 0, 'Emerald Weald elite hit applies briar root tether');
    }

    // Test briar_thorns reflect + gilded death gold
    champ.affix = 'briar_thorns';
    const hpPreThorns = h1.hp;
    r.damageEnemy(champ, 40, h1, false);
    assert.ok(h1.hp < hpPreThorns, 'briar_thorns affix reflects damage onto attacker');
    champ.affix = 'gilded';
    const goldPreGilded = h1.gold;
    r.damageEnemy(champ, 99999, h1, true);
    assert.ok(h1.gold > goldPreGilded, 'gilded affix grants bonus gold on death');

    room.destroy();
    return { kind: spawned[0].kind, variant: spawned[0].variantName, champName: champ.variantName };
  };

  const wealdRes = spawnForDeck('emerald_weald');
  const ironRes = spawnForDeck('ironpeak_delve');
  const frostRes = spawnForDeck('frostpeak_spire');
  const sunkenRes = spawnForDeck('sunken_empire');

  const uniqueChampNames = new Set([
    wealdRes.champName,
    ironRes.champName,
    frostRes.champName,
    sunkenRes.champName,
  ]);
  assert.equal(uniqueChampNames.size, 4, 'All 4 decks produce distinct named tile champions');
  console.log('PASS G2: Deck+Tile packs, named champions, combat modifiers & elite affixes verified.');
}

// ============================================================================
// 3. Vault / Gauntlet Completion Bonuses, Seam Confluence & Wave 7 Audio Cues
// ============================================================================
{
  const { room, events, h1 } = launchTwoHumanPlayingRoom('W7VG', 'emerald_weald');
  const r = room as any;
  const cards = getDeckCards('emerald_weald');
  const baseCard = cards[0];

  // A. 1-Exit Vault Coffer (+100g, +45 XP, +150 bankedScore)
  const vaultCard =
    cards.find((c) => c.baseExits.length === 1 && c.spawnerSlots.length >= 3) ?? {
      ...baseCard,
      id: 'test_vault_card',
      obstacles: [],
      shrineHazard: null,
      baseExits: ['S'] as any,
      forceDangerTier: 3 as const,
      spawnerSlots: [
        [-10, -10],
        [10, -10],
        [0, 10],
      ] as [number, number][],
    };
  const vaultBundle = TileGenerator.buildTileFromCard(vaultCard, -1, -1, 0, 'Test');
  vaultBundle.tile.exits = ['S'];
  vaultBundle.tile.owner = 'crimson'; // isolate Vault Coffer bonus from neutral claim bonus
  r.mountBuiltTileBundle(vaultBundle, false);
  const vaultSpawners = Array.from(r.spawners.values()).filter((s: any) => s.tileId === vaultBundle.tile.id) as any[];
  assert.equal(vaultSpawners.length, 3, 'Vault mounts 3 spawners');
  const goldBefore = h1.gold;
  const xpBefore = h1.xp + h1.level * 100;
  const bankedBefore = h1.bankedScore;
  for (const sp of vaultSpawners) {
    r.damageSpawner(sp, 99999, h1);
  }
  assert.equal(h1.gold - goldBefore, 3 * 64 + 100, '1-Exit Vault Coffer grants +100g on top of 3x spawner gold');
  assert.ok(
    r.floatingEvents.some((ev: any) => String(ev.text).includes('VAULT COFFER UNLOCKED!')),
    'Vault Coffer floating text emitted'
  );
  assert.equal(h1.bankedScore - bankedBefore, 150, '1-Exit Vault Coffer grants +150 bankedScore');
  assert.ok(h1.xp + h1.level * 100 > xpBefore, '1-Exit Vault Coffer grants XP');

  // B. 3-Spawner Gauntlet Proving Surge (+45 XP & -3s cooldown shave)
  const gauntletCard =
    cards.find((c) => c.baseExits.length >= 2 && c.spawnerSlots.length >= 3) ?? {
      ...baseCard,
      id: 'test_gauntlet_card',
      obstacles: [],
      shrineHazard: null,
      baseExits: ['N', 'S'] as any,
      forceDangerTier: 3 as const,
      spawnerSlots: [
        [-10, -10],
        [10, -10],
        [0, 10],
      ] as [number, number][],
    };
  const gauntletBundle = TileGenerator.buildTileFromCard(gauntletCard, 1, -1, 0, 'Test');
  gauntletBundle.tile.exits = ['N', 'S'];
  gauntletBundle.tile.owner = 'crimson';
  r.mountBuiltTileBundle(gauntletBundle, false);
  const gauntletSpawners = Array.from(r.spawners.values()).filter(
    (s: any) => s.tileId === gauntletBundle.tile.id
  ) as any[];
  h1.cooldowns.q = 5;
  h1.cooldowns.r = 10;
  for (const sp of gauntletSpawners) {
    r.damageSpawner(sp, 99999, h1);
  }
  assert.ok(h1.cooldowns.q <= 2.01, `Gauntlet Proving Surge shaves 3s off Q (got ${h1.cooldowns.q})`);
  assert.ok(h1.cooldowns.r <= 7.01, `Gauntlet Proving Surge shaves 3s off R (got ${h1.cooldowns.r})`);

  // C. Seam Confluence: +10% resource yield & 1.5s speed burst crossing a new orthogonal seam
  const seamA = TileGenerator.buildTileFromCard(baseCard, 0, -2, 0, 'Test');
  seamA.tile.exits = ['S', 'N'];
  seamA.tile.biome = 'whispering_forest';
  const seamB = TileGenerator.buildTileFromCard(baseCard, 0, -1, 0, 'Test');
  seamB.tile.exits = ['N', 'S'];
  seamB.tile.biome = 'whispering_forest';
  r.mountBuiltTileBundle(seamA, false);
  r.mountBuiltTileBundle(seamB, false);
  r.resources.set('seam_ore', {
    id: 'seam_ore',
    tileId: seamA.tile.id,
    kind: 'mithril_ore',
    x: seamA.tile.gridX * TILE_WORLD_SIZE,
    z: seamA.tile.gridZ * TILE_WORLD_SIZE,
    value: 100,
    collected: false,
  });
  h1.x = seamA.tile.gridX * TILE_WORLD_SIZE;
  h1.z = seamA.tile.gridZ * TILE_WORLD_SIZE;
  const goldPreOre = h1.gold;
  r.update(0.05);
  assert.equal(h1.gold - goldPreOre, 110, 'Seam Confluence grants +10% resource yield (100 -> 110)');

  // Cross orthogonal seam from seamA (0,-2) -> seamB (0,-1)
  h1.activeBuffs.speed = 0;
  h1.x = seamB.tile.gridX * TILE_WORLD_SIZE;
  h1.z = seamB.tile.gridZ * TILE_WORLD_SIZE;
  r.update(0.05);
  assert.ok(h1.activeBuffs.speed >= 1.4, 'Crossing a new orthogonal seam grants 1.5s speed burst');

  // D. Wave 7 audio events emitted (landmark_awaken, war_drum, arcane_obelisk, cinder_vent, briar_snare)
  const emittedAudioKinds = new Set<string>();
  const captureAudio = () => {
    for (const ev of r.soundEvents) emittedAudioKinds.add(ev.kind);
  };
  r.shrines.set('sh_drum', {
    id: 'sh_drum',
    tileId: seamB.tile.id,
    kind: 'war_drum_shrine',
    name: 'War Drum',
    x: h1.x,
    z: h1.z,
    radius: 4,
    cooldown: 0,
    isHazard: false,
  });
  r.updateResourcesAndShrines(0.05);
  captureAudio();
  r.shrines.set('sh_ob', {
    id: 'sh_ob',
    tileId: seamB.tile.id,
    kind: 'arcane_obelisk',
    name: 'Obelisk',
    x: h1.x,
    z: h1.z,
    radius: 4,
    cooldown: 0,
    isHazard: false,
  });
  r.updateResourcesAndShrines(0.05);
  captureAudio();
  r.shrines.set('sh_vent', {
    id: 'sh_vent',
    tileId: seamB.tile.id,
    kind: 'cinder_vent',
    name: 'Cinder Vent',
    x: h1.x,
    z: h1.z,
    radius: 4,
    cooldown: 0,
    isHazard: true,
  });
  r.updateResourcesAndShrines(0.05);
  captureAudio();
  r.shrines.set('sh_briar', {
    id: 'sh_briar',
    tileId: seamB.tile.id,
    kind: 'briar_thorns',
    name: 'Briar',
    x: h1.x,
    z: h1.z,
    radius: 4,
    cooldown: 0,
    isHazard: true,
  });
  r.updateResourcesAndShrines(0.05);
  captureAudio();
  r.midGameAnnounced = false;
  r.matchElapsedSeconds = 500;
  r.updateTilePhaseDynamics(0.05);
  captureAudio();

  for (const k of ['war_drum', 'arcane_obelisk', 'cinder_vent', 'briar_snare', 'landmark_awaken']) {
    assert.ok(emittedAudioKinds.has(k), `Audio event '${k}' emitted`);
  }

  // tile_placed carries role|deckId metadata
  const placeCard = cards[0];
  h1.pendingDraft = TileGenerator.createDraftFromCards(h1.id, [placeCard], 'scroll');
  h1.isPlacingTile = true;
  r.soundEvents = [];
  const openSlot = r.computeOpenExits('crimson')[0];
  room.handlePlaceTile('h1', { gridX: openSlot.gridX, gridZ: openSlot.gridZ, rotation: 0 });
  const tilePlacedEv = r.soundEvents.find((ev: any) => ev.kind === 'tile_placed');
  assert.ok(tilePlacedEv?.text?.includes('|emerald_weald'), 'tile_placed sound carries role|deckId text');

  room.destroy();
  void events;
  console.log('PASS G3: Vault Coffer, Gauntlet Proving Surge, Seam Confluence & Wave 7 audio events verified.');
}

// ============================================================================
// 4. Seeded Crimson North Spawn (-1,-2) Variation via startOpeningDraft
// ============================================================================
{
  const getNorthSignature = (seed: number) => {
    const { room } = createRoomWithRecordedIo(`W7SD_${seed}`);
    const r = room as any;
    r.initFountainTile('emerald_weald', seed);
    const north = r.tiles.get('-1,-2');
    const shrine = Array.from(r.shrines.values()).find((s: any) => s.tileId === north.id) as any;
    const sig = `${north.obstacles.map((o: any) => `${o.kind}@${o.x},${o.z}`).join('|')}|${shrine?.kind ?? 'none'}`;
    room.destroy();
    return sig;
  };
  const sigA = getNorthSignature(101);
  assert.equal(sigA, getNorthSignature(101), 'same seed produces deterministic (-1,-2) spawn');
  const seen = new Set<string>([sigA]);
  for (const s of [202, 303, 404, 505, 606]) seen.add(getNorthSignature(s));
  assert.ok(seen.size >= 2, 'varying seeds produce distinct (-1,-2) North spawn layouts');
  console.log('PASS G4: Seeded Crimson North spawn (-1,-2) determinism & variation verified.');
}

// ============================================================================
// 5. All 5 Remaining Hero GameRoom Hooks
// ============================================================================
{
  // 5A: Mirella AoE Ice Shard Shatter (x2.5, single hit)
  {
    const { room, h1 } = launchTwoHumanPlayingRoom('W7H1', 'emerald_weald', 'mirella', 'garrik');
    const r = room as any;
    h1.skillNodes.push('mirella_B2k'); // Shatter
    r.enemies.clear();
    r.spawnEnemy('goblin', 5, 5, null, undefined, true);
    const mob = Array.from(r.enemies.values())[0] as any;
    mob.hp = 1000;
    mob.maxHp = 1000;
    mob.stunTimer = 2.0; // frozen!
    mob.chilled = true;
    r.detonateProjectileAoE({
      id: 'p_shatter',
      ownerId: h1.id,
      kind: 'ice_shard',
      x: 5,
      z: 5,
      vx: 0,
      vz: 0,
      aimAngle: 0,
      radius: 0.4,
      ttl: 1,
      maxTtl: 1,
      color: '#e0f2fe',
      damage: 100,
      isEnemy: false,
      aoeRadius: 2.5,
      stunDuration: 0,
      knockback: 0,
      pierceLeft: 1,
      appliesBurn: false,
      appliesChill: false,
      bossMultiplier: 1,
      hitIds: new Set(),
    });
    assert.equal(
      1000 - mob.hp,
      250,
      `Mirella AoE Shatter deals exact x2.5 (250) without double-hitting (got ${1000 - mob.hp})`
    );
    room.destroy();
  }

  // 5B: Bedpania PvP Triage Mark
  {
    const { room, h1, h2 } = launchTwoHumanPlayingRoom('W7H2', 'emerald_weald', 'bedpania', 'garrik');
    const r = room as any;
    r.setRoomPvpDamageEnabled(true);
    h2.x = h1.x + 1.0;
    h2.z = h1.z;
    h2.hp = h2.maxHp;
    h2.respawnTimer = 0;
    r.projectiles.set('p_leech', {
      id: 'p_leech',
      ownerId: h1.id,
      kind: 'leech_bolt',
      x: h1.x + 0.8,
      z: h1.z,
      vx: 15,
      vz: 0,
      aimAngle: Math.PI / 2,
      radius: 0.4,
      ttl: 1,
      maxTtl: 1,
      color: '#4ade80',
      damage: 20,
      isEnemy: false,
      aoeRadius: 0,
      stunDuration: 0,
      knockback: 0,
      pierceLeft: 1,
      appliesBurn: false,
      appliesChill: false,
      bossMultiplier: 1,
      hitIds: new Set(),
    });
    r.updateProjectiles(0.02);
    const h2Internal = r.players.get('h2');
    assert.ok((h2Internal.triageMarkTimer ?? 0) > 0, 'Bedpania leech_bolt applies PvP Triage Mark to rival hero');
    const hpMarked = h2.hp;
    r.damagePlayer(h2, 100, 'enemy', h1);
    const dmgWithMark = hpMarked - h2.hp;
    h2Internal.triageMarkTimer = 0;
    h2.hp = h2.maxHp;
    const hpUnmarked = h2.hp;
    r.damagePlayer(h2, 100, 'enemy', h1);
    const dmgWithoutMark = hpUnmarked - h2.hp;
    assert.ok(dmgWithMark > dmgWithoutMark, `Triage Mark amplifies PvP damage (${dmgWithMark} > ${dmgWithoutMark})`);
    room.destroy();
  }

  // 5C: Sneaksworth Boss Kill Encore + Lunge Takedown
  {
    const { room, h1 } = launchTwoHumanPlayingRoom('W7H3', 'emerald_weald', 'sneaksworth', 'garrik');
    const r = room as any;
    h1.skillNodes.push('sneaksworth_A6k'); // Encore keystone
    h1.cooldowns.q = 5.0;
    h1.stealthTimer = 0;
    r.enemies.set('boss_test', {
      id: 'boss_test',
      kind: 'world_boss',
      role: 'melee',
      name: 'Grommak',
      worldBossId: 'grommak',
      isBoss: true,
      x: h1.x + 1,
      z: h1.z,
      aimAngle: 0,
      hp: 5,
      maxHp: 2000,
      scale: 2.0,
      state: 'chase',
      windupProgress: 0,
      burning: false,
      chilled: false,
      slowed: false,
      channeling: false,
      stunTimer: 0,
      burnTimer: 0,
      burnOwnerId: null,
      chillTimer: 0,
      slowTimer: 0,
      attackCooldown: 1,
      moveSpeed: 3,
      contactDamage: 20,
      windupTimer: 0,
      windupMax: 0,
      homeX: 0,
      homeZ: 0,
      provoked: true,
      ambientTimer: 0,
    });
    r.damageEnemy(r.enemies.get('boss_test'), 9999, h1, true);
    assert.equal(h1.cooldowns.q, 0, 'Sneaksworth boss kill triggers Encore (resets Q)');
    assert.ok((h1.stealthTimer ?? 0) > 0, 'Sneaksworth boss kill grants Encore stealth');
    room.destroy();
  }

  // 5D: Lyra Armed Fungal Bloom Trap vs Rival Heroes + Windrunner's Stride on PvP Kill
  {
    const { room, h1, h2 } = launchTwoHumanPlayingRoom('W7H4', 'emerald_weald', 'lyra', 'garrik');
    const r = room as any;
    r.setRoomPvpDamageEnabled(true);
    h2.x = h1.x;
    h2.z = h1.z;
    h2.hp = h2.maxHp;
    h2.respawnTimer = 0;
    h2.rootTimer = 0;
    r.telegraphs.set('tg_bloom', {
      id: 'tg_bloom',
      ownerId: h1.id,
      kind: 'briar_snare',
      x: h1.x,
      z: h1.z,
      radius: 3.0,
      ttl: 10,
      maxTtl: 10,
      color: '#4ade80',
      tickTimer: 0.01,
      triggered: false,
      armedTrap: true,
      trapStun: 2.2,
    });
    const h2PreTrapHp = h2.hp;
    r.updateGroundTelegraphs(0.05);
    assert.ok(h2.hp < h2PreTrapHp, 'Armed Fungal Bloom trap springs on rival hero and deals damage');
    assert.ok((h2.rootTimer ?? 0) > 0, 'Armed Fungal Bloom trap roots rival hero');

    h1.activeBuffs.speed = 0;
    r.damagePlayer(h2, 99999, 'enemy', h1);
    assert.ok(h1.activeBuffs.speed >= 3.5, "Lyra gains Windrunner's Stride speed burst on PvP kill");
    room.destroy();
  }

  // 5E: Abuelo Meteor Call 0.9s PvP rootTimer
  {
    const { room, h1, h2 } = launchTwoHumanPlayingRoom('W7H5', 'emerald_weald', 'vaelen', 'garrik');
    const r = room as any;
    r.setRoomPvpDamageEnabled(true);
    h2.x = h1.x;
    h2.z = h1.z;
    h2.hp = h2.maxHp;
    h2.respawnTimer = 0;
    h2.rootTimer = 0;
    r.telegraphs.set('tg_meteor', {
      id: 'tg_meteor',
      ownerId: h1.id,
      kind: 'meteor',
      x: h1.x,
      z: h1.z,
      radius: 4.0,
      ttl: 0.05,
      maxTtl: 1.0,
      color: '#f97316',
      tickTimer: 0.05,
      triggered: false,
      damageScale: 1.0,
    });
    r.updateGroundTelegraphs(0.06);
    assert.ok((h2.rootTimer ?? 0) >= 0.85, `Abuelo Meteor Call applies 0.9s PvP root (got ${h2.rootTimer})`);
    room.destroy();
  }

  // Verify HERO_ROSTER import used cleanly
  assert.ok(HERO_ROSTER.garrik.shortName.length > 0);
  console.log('PASS G5: All 5 remaining hero GameRoom hooks verified.');
}

console.log('ALL WAVE 7G HUB INTEGRATION TESTS PASSED!');
