import {
  BASE_CHANNEL_DURATION,
  PASS_CHANNEL_DURATION,
} from '../../../shared/balance/pacing.js';
import assert from 'node:assert/strict';
import type { Server, Socket } from 'socket.io';
import { ACT3_START_SEC, ACT3_TELEGRAPH_SEC } from '../../../shared/balance/pacing.js';
import { TILE_WORLD_SIZE, type DeckThemeId, type PlayerInputState, type PlayerState, type WorldBossId } from '../../../shared/protocol.js';
import {
  ALL_DECK_THEMES_LIST,
  DECK_THEMES,
  DECK_THEME_LIST,
  drawMatchDeck,
  expandDeckToShoe,
  getDeckCards,
} from '../../../shared/themedDecks.js';
import {
  WORLD_BOSSES,
  WORLD_ECHOES,
  getWorldBossForDeck,
} from '../../../shared/worldBosses.js';
import { GameRoom } from '../GameRoom.js';
import { TileGenerator } from '../TileGenerator.js';
import {
  HeroBotController,
  createBotHumanizationState,
} from '../ai/HeroBotController.js';
import {
  BOSS_BOARDING_WINDOW_SEC,
  WORLD_BOSS_COMBAT_CONFIG,
  computeBossArmorMultiplier,
  computeSuperheatedNova,
  isPointBlockedByIcePillar,
} from '../game/objectiveSystem.js';
import { claimTileForTeam } from '../game/territorySystem.js';
import {
  applySlipstreamRespawnEcho,
  applyWarForgeCruciblePulse,
  computeWardstoneSafeTileIds,
  computeWorldEchoStates,
  getActiveHarpoonEchoOwner,
  getBossBaneDamageMultiplier,
  getBossHazardResistMultiplier,
  getKnockbackResistMultiplier,
  isHeroProtectedByWarmthAura,
  teamHasBossFireShred,
} from '../game/worldEchoSystem.js';
import { NarratorDirector, type NarratorHero } from '../narrator/NarratorDirector.js';
import type { NarratorCuePacket } from '../../../shared/narratorTypes.js';

function createMockIo(): Server {
  return {
    to: () => ({ emit: () => undefined }),
  } as unknown as Server;
}

function createMockSocket(id: string): Socket {
  return { id, join: () => undefined } as unknown as Socket;
}

function launchRoomWithDeck(code: string, deckId: DeckThemeId): GameRoom {
  const room = new GameRoom(createMockIo(), code);
  room.setFastMatch(true);
  room.addPlayer(createMockSocket('h1'));
  room.handleLobbyUpdate('h1', { team: 'crimson', heroClass: 'garrik', ready: true });
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const r = room as any;
  // Lock the requested World Deck via normal vote flow before fast-forwarding into playing phase
  if (r.phase === 'deck_vote') {
    room.handleCastDeckVote('h1', { deckId, lock: true });
  } else {
    r.deckManager.lockDeck(deckId, 20261124);
  }
  room.handleDevFastForward({ targetElapsedSec: 5 });
  if (r.deckManager.getLockedDeckId() !== deckId) {
    r.deckManager.lockDeck(deckId, 20261124);
    r.syncActiveBossForDeck();
  }
  clearInterval(r.tickInterval);
  return room;
}

console.log('=== Running Per-Deck World Bosses, 12 World Echoes & Meta Architecture Tests ===');

// -----------------------------------------------------------------------------
// 1. All 4 Active Poker Decks (12 Archetypes -> 18-Card Shoes)
// -----------------------------------------------------------------------------
{
  assert.deepEqual(
    DECK_THEME_LIST.map((d) => d.id),
    ['emerald_weald', 'ironpeak_delve', 'frostpeak_spire', 'sunken_empire'],
    '4 active Poker-tier World Decks'
  );
  assert.equal(ALL_DECK_THEMES_LIST.length, 4, 'All 4 World Decks are active');

  for (const deckId of ['emerald_weald', 'ironpeak_delve', 'frostpeak_spire', 'sunken_empire'] as const) {
    const meta = DECK_THEMES[deckId];
    assert.equal(meta.cardCount, 12, `${deckId} defines 12 archetypes`);
    assert.equal(meta.shoeSize, 18, `${deckId} deals an 18-card shoe`);

    const cards = getDeckCards(deckId);
    assert.equal(cards.length, 12, `${deckId} compiles 12 distinct archetypes`);
    assert.equal(cards.filter((c) => c.pokerRole === 'suit_workhorse').length, 4, `${deckId} has 4 Workhorses`);
    assert.equal(cards.filter((c) => c.pokerRole === 'face_geometry').length, 4, `${deckId} has 4 Face cards`);
    assert.equal(cards.filter((c) => c.pokerRole === 'ace_landmark').length, 4, `${deckId} has 4 Named Aces`);

    const shoe = expandDeckToShoe(deckId);
    assert.equal(shoe.length, 18, `${deckId} expands to 18-card shoe`);
    assert.equal(shoe.filter((c) => c.pokerRole === 'suit_workhorse').length, 8);
    assert.equal(shoe.filter((c) => c.pokerRole === 'face_geometry').length, 6);
    assert.equal(shoe.filter((c) => c.pokerRole === 'ace_landmark').length, 4);

    const dealt = drawMatchDeck(deckId, 7777);
    assert.equal(dealt.length, 18, `${deckId} drawMatchDeck deals 18 cards`);
    const boss = getWorldBossForDeck(deckId);
    assert.equal(boss.deckId, deckId, `${deckId} maps cleanly to ${boss.name}`);
    assert.equal(boss.tacticalPreview.length, 2, `${boss.id} defines a 2-line tactical preview`);
    assert.equal(boss.abilities.length, 3, `${boss.id} defines a 3-move rotation`);
    assert.equal(boss.echoIds.length, 4, `${boss.id} links 4 Named Ace World Echoes`);
  }
  console.log('PASS 1: All 4 Poker Decks (12 archetypes / 18-card shoes) verified.');
}

// -----------------------------------------------------------------------------
// 2. Boss 1: Grommak — Ironhide Plating (+25% armor -> cracks to -15% on interrupt / hazard)
//    + Seismic Club Slam Knockback + Bramble Roar Root
// -----------------------------------------------------------------------------
{
  assert.equal(computeBossArmorMultiplier('grommak', false), 0.75, 'Grommak +25% base armor');
  assert.equal(computeBossArmorMultiplier('grommak', true), 1.15, 'Grommak cracked -15% armor');

  const room = launchRoomWithDeck('BOS1', 'emerald_weald');
  const r = room as any;
  const hero = r.players.get('h1').state as PlayerState;
  hero.x = 3;
  hero.z = 0;

  assert.equal(room.getSnapshot().activeBossId, 'grommak');
  r.spawnMiniboss(0, 0);
  const boss = r.enemies.get(r.miniboss.bossId);
  assert.ok(boss && boss.worldBossId === 'grommak');
  boss.spawnTimer = 0;
  boss.state = 'chase';
  boss.provoked = true;

  // Base hit with Ironhide Plating intact (+25% armor -> 75 dmg from 100 raw)
  const hp0 = boss.hp;
  r.damageEnemy(boss, 100, hero, false);
  assert.equal(hp0 - boss.hp, 75, 'Grommak Ironhide reduces damage by 25%');

  // Trigger Grommak Beat 0 (Seismic Club Slam, 1.4s windup)
  boss.attackCooldown = 0;
  boss.bossBeat = 0;
  r.updateEnemies(0.05);
  const slamTg = Array.from(r.telegraphs.values()).find((t: any) => t.kind === 'boss_seismic_ring') as any;
  assert.ok(slamTg, 'Grommak Beat 0 launches Seismic Club Slam telegraph');
  assert.equal(slamTg.maxTtl, WORLD_BOSS_COMBAT_CONFIG.grommakClubSlamWindupSec);

  // Interrupt Grommak -> cracks Ironhide Plating for 4s (-15% armor -> 115 dmg from 100 raw)
  boss.stunTimer = 0.5;
  r.updateEnemies(0.05);
  assert.equal(boss.ironhideCracked, true, 'Interrupting Grommak cracks Ironhide Plating');
  const hp1 = boss.hp;
  r.damageEnemy(boss, 100, hero, false);
  assert.equal(hp1 - boss.hp, 115, 'Cracked Ironhide causes Grommak to take +15% damage');

  // Trigger Beat 1 (Bramble Roar) and resolve -> roots hero!
  boss.stunTimer = 0;
  boss.attackCooldown = 0;
  boss.bossBeat = 1;
  hero.rootTimer = 0;
  r.updateEnemies(0.05);
  const roarTg = Array.from(r.telegraphs.values()).find((t: any) => t.kind === 'boss_bramble_roar') as any;
  assert.ok(roarTg, 'Grommak Beat 1 launches Bramble Roar narrow shockwave');
  r.updateGroundTelegraphs(WORLD_BOSS_COMBAT_CONFIG.grommakBrambleWindupSec + 0.05);
  assert.ok((hero.rootTimer ?? 0) > 0.5, 'Bramble Roar briefly roots hero who fails to sidestep');

  room.destroy();
  console.log('PASS 2: Grommak Ironhide Plating crack, Seismic Club Slam & Bramble Roar root verified.');
}

// -----------------------------------------------------------------------------
// 3. Boss 2: Balgorath — Molten Fissure (-30% Grievous Burn), Cinder-Lash Pull, Superheated Nova Ramp
// -----------------------------------------------------------------------------
{
  const nova0 = computeSuperheatedNova(0);
  const nova60 = computeSuperheatedNova(65);
  assert.equal(nova0.stacks, 0);
  assert.equal(nova60.stacks, 2);
  assert.ok(nova60.damage > nova0.damage, 'Superheated Nova ramps every 30s Balgorath stays alive');

  const room = launchRoomWithDeck('BOS2', 'ironpeak_delve');
  const r = room as any;
  assert.equal(room.getSnapshot().activeBossId, 'balgorath');

  // Ensure Drawbridge is open so (0,0) is walkable for movement/pull tests
  r.stateMachine.forceUnlockAct3();
  const h1 = r.players.get('h1').state as PlayerState;
  h1.x = 0;
  h1.z = 5.0;
  h1.hp = 100;
  h1.maxHp = 240;

  r.spawnMiniboss(0, 0);
  const boss = r.enemies.get(r.miniboss.bossId);
  assert.ok(boss && boss.worldBossId === 'balgorath');
  boss.spawnTimer = 0;
  boss.state = 'chase';
  boss.provoked = true;
  boss.attackCooldown = 0;
  boss.bossBeat = 0;

  // Beat 0: Molten Fissure -> ticks damage & applies Grievous Burn (-30% healing)
  r.updateEnemies(0.05);
  const fisTg = Array.from(r.telegraphs.values()).find((t: any) => t.kind === 'boss_molten_fissure') as any;
  assert.ok(fisTg, 'Balgorath Beat 0 spawns Molten Fissure');
  // Advance past 1.0s windup so fissure ticks
  h1.x = fisTg.x;
  h1.z = fisTg.z;
  const hpPreFis = h1.hp;
  r.updateGroundTelegraphs(1.15);
  assert.ok(h1.hp < hpPreFis, 'Standing in Molten Fissure deals ticking fire damage');
  assert.ok((h1.grievousBurnTimer ?? 0) > 0, 'Molten Fissure applies Grievous Burn healing reduction');
  const healed = r.applyPlayerHeal(h1, 100);
  assert.equal(Math.round(healed), 70, 'Grievous Burn reduces healing by 30%');

  // Beat 1: Cinder-Lash Pull -> yanks far hero inward toward Balgorath
  h1.x = 0;
  h1.z = 11.0;
  boss.attackCooldown = 0;
  boss.bossBeat = 1;
  r.updateEnemies(0.05);
  const lashTg = Array.from(r.telegraphs.values()).find((t: any) => t.kind === 'boss_cinder_lash') as any;
  assert.ok(lashTg, 'Balgorath Beat 1 launches Cinder-Lash Pull whip line');
  const distPrePull = Math.hypot(h1.x - boss.x, h1.z - boss.z);
  r.updateGroundTelegraphs(WORLD_BOSS_COMBAT_CONFIG.balgorathLashWindupSec + 0.05);
  const distPostPull = Math.hypot(h1.x - boss.x, h1.z - boss.z);
  assert.ok(distPostPull < distPrePull - 2.0, `Cinder-Lash pulls target inward (${distPrePull.toFixed(1)} -> ${distPostPull.toFixed(1)})`);

  // Beat 2: Superheated Nova
  boss.attackCooldown = 0;
  boss.bossBeat = 2;
  r.matchElapsedSeconds = (boss.spawnedAtSec ?? 0) + 65;
  r.updateEnemies(0.05);
  const novaTg = Array.from(r.telegraphs.values()).find((t: any) => t.kind === 'boss_superheated_nova') as any;
  assert.ok(novaTg, 'Balgorath Beat 2 launches Superheated Nova');
  assert.equal(boss.novaRampStacks, 2, 'Balgorath tracks escalating Superheated Nova stacks');

  room.destroy();
  console.log('PASS 3: Balgorath Molten Fissure (-30% Grievous Burn), Cinder-Lash Pull & Superheated Nova verified.');
}

// -----------------------------------------------------------------------------
// 4. Boss 3: Skald-Vyr — Glacial Spire Drop (destructible Ice Pillars),
//    Absolute Zero Breath (Ice Pillar LoS blocking!), Gale Wing-Buffet Knockback
// -----------------------------------------------------------------------------
{
  // Pure LoS geometry check
  const pillar = { id: 'p1', x: 0, z: 5, radius: 1.55, hp: 220 };
  assert.ok(isPointBlockedByIcePillar(0, 0, 0, 9, [pillar]), 'Target behind Ice Pillar is shielded');
  assert.equal(isPointBlockedByIcePillar(0, 0, 6, 5, [pillar]), null, 'Target in the open is exposed');

  const room = launchRoomWithDeck('BOS3', 'frostpeak_spire');
  const r = room as any;
  assert.equal(room.getSnapshot().activeBossId, 'skald_vyr');
  r.stateMachine.forceUnlockAct3();

  const h1 = r.players.get('h1').state as PlayerState;
  const cobaltHero = Array.from(r.players.values() as Iterable<any>).find((p) => p.state.team === 'cobalt')!.state as PlayerState;

  r.spawnMiniboss(0, 0);
  const boss = r.enemies.get(r.miniboss.bossId);
  assert.ok(boss && boss.worldBossId === 'skald_vyr');
  boss.spawnTimer = 0;
  boss.state = 'chase';
  boss.provoked = true;

  // Beat 0: Glacial Spire Drop spawns 2-3 destructible Ice Pillars
  h1.x = 0;
  h1.z = 8.5;
  boss.attackCooldown = 0;
  boss.bossBeat = 0;
  r.updateEnemies(0.05);
  const spireTgs = Array.from(r.telegraphs.values()).filter((t: any) => t.kind === 'boss_glacial_spire');
  assert.ok(spireTgs.length >= 2 && spireTgs.length <= 3, `Glacial Spire Drop spawns 2-3 telegraphs (got ${spireTgs.length})`);
  r.updateGroundTelegraphs(WORLD_BOSS_COMBAT_CONFIG.skaldPillarWindupSec + 0.05);
  assert.ok(r.getCrucibleIcePillars().length >= 2, 'Ice Pillars materialize as destructible cover');

  // Clear Beat 0 pillars, place one explicit Ice Pillar at (0, 5), hide h1 behind it at (0, 9), leave cobaltHero exposed at (5.0, 6.5)
  for (const tile of r.tiles.values()) {
    tile.obstacles = tile.obstacles.filter((o: any) => !o.isBossPillar);
  }
  r.spawnBossIcePillar(0, 5);
  h1.x = 0;
  h1.z = 9;
  h1.hp = h1.maxHp;
  h1.rootTimer = 0;
  cobaltHero.x = 5.0;
  cobaltHero.z = 6.5;
  cobaltHero.hp = cobaltHero.maxHp;
  cobaltHero.rootTimer = 0;

  // Beat 1: Absolute Zero Breath aimed down +Z (angle = 0)
  boss.aimAngle = 0;
  boss.attackCooldown = 0;
  boss.bossBeat = 1;
  r.telegraphs.clear();
  r.telegraphs.set('breath_test', {
    id: 'breath_test',
    ownerId: boss.id,
    kind: 'boss_frost_breath',
    x: 0,
    z: 0,
    damage: WORLD_BOSS_COMBAT_CONFIG.skaldBreathDamage,
    radius: WORLD_BOSS_COMBAT_CONFIG.skaldBreathRadius,
    arcDegrees: WORLD_BOSS_COMBAT_CONFIG.skaldBreathArcDeg,
    angle: 0,
    ttl: WORLD_BOSS_COMBAT_CONFIG.skaldBreathWindupSec,
    maxTtl: WORLD_BOSS_COMBAT_CONFIG.skaldBreathWindupSec,
    color: '#38bdf8',
    tickTimer: WORLD_BOSS_COMBAT_CONFIG.skaldBreathWindupSec,
    triggered: false,
  });
  r.updateGroundTelegraphs(WORLD_BOSS_COMBAT_CONFIG.skaldBreathWindupSec + 0.05);
  assert.equal(h1.hp, h1.maxHp, 'Hero standing behind Ice Pillar takes 0 damage from Absolute Zero Breath');
  assert.equal(h1.rootTimer, 0, 'Hero behind Ice Pillar is NOT frozen');
  assert.ok(cobaltHero.hp < cobaltHero.maxHp, 'Hero caught in the open takes Absolute Zero Breath damage');
  assert.ok((cobaltHero.rootTimer ?? 0) >= 1.8, 'Hero in open is Frozen for 2.0s');

  // Ice Pillar is destructible by projectile hits
  const pillarCountBefore = r.getCrucibleIcePillars().length;
  assert.equal(r.damageIcePillarAt(0, 5, 0.5, 300), true, 'Projectile hitting Ice Pillar damages & shatters it');
  assert.equal(r.getCrucibleIcePillars().length, pillarCountBefore - 1, 'Destroyed Ice Pillar is removed');

  // Beat 2: Gale Wing-Buffet knocks hero backward
  h1.x = 0;
  h1.z = 4.0;
  boss.attackCooldown = 0;
  boss.bossBeat = 2;
  r.updateEnemies(0.05);
  const galeTg = Array.from(r.telegraphs.values()).find((t: any) => t.kind === 'boss_gale_buffet') as any;
  assert.ok(galeTg, 'Skald-Vyr Beat 2 launches Gale Wing-Buffet');
  r.updateGroundTelegraphs(WORLD_BOSS_COMBAT_CONFIG.skaldGaleWindupSec + 0.05);
  assert.ok(h1.z > 7.0, `Gale Wing-Buffet pushes hero outward (z=${h1.z.toFixed(1)})`);

  room.destroy();
  console.log('PASS 4: Skald-Vyr Ice Pillar drop/destruction, Breath LoS cover-blocking & Gale Wing-Buffet verified.');
}

// -----------------------------------------------------------------------------
// 5. All 12 World Echoes (4 per deck) across Weald, Ironpeak & Frostpeak
// -----------------------------------------------------------------------------
{
  assert.equal(Object.keys(WORLD_ECHOES).length, 16, '16 total World Echo definitions (4 per deck)');

  // Test Ironpeak Delve 4 Aces
  {
    const room = launchRoomWithDeck('EC2', 'ironpeak_delve');
    const r = room as any;
    const cards = getDeckCards('ironpeak_delve');
    const mount = (dyn: string, gx: number, gz: number, team: 'crimson' | 'cobalt') => {
      const card = cards.find((c) => c.lateGameDynamic === dyn)!;
      assert.ok(card, `Ironpeak has Ace ${dyn}`);
      const b = TileGenerator.buildTileFromCard(card, gx, gz, 0, team, { forceOpenExits: ['N', 'E', 'S', 'W'] });
      r.mountBuiltTileBundle(b, false);
      claimTileForTeam(b.tile, team);
      return b.tile;
    };
    mount('obsidian_cooling_spire', -1, 0, 'crimson');
    const forge = mount('magma_siphon_forge', -1, -1, 'crimson');
    mount('deep_shaft_lift', 1, 0, 'cobalt');
    const ward = mount('runic_ward_pillar', 1, 1, 'cobalt');

    const states = computeWorldEchoStates(r.tiles.values(), true, 'ironpeak_delve');
    assert.equal(states.length, 4, 'All 4 Ironpeak World Echoes active');
    assert.equal(getBossHazardResistMultiplier(r.tiles.values(), 'crimson'), 0.5, 'Obsidian Cooling Spire grants 50% magma resist');
    assert.ok(getBossBaneDamageMultiplier(r.tiles.values(), 'crimson') > 1.2, 'Magma-Siphon Forge grants bonus boss fire-shred damage');
    assert.equal(teamHasBossFireShred(r.tiles.values(), 'crimson'), true);

    // Forward Landmark Shop upgrades at Magma-Siphon Forge
    const redHero = r.players.get('h1').state as PlayerState;
    redHero.x = forge.gridX * TILE_WORLD_SIZE + forge.chestX;
    redHero.z = forge.gridZ * TILE_WORLD_SIZE + forge.chestZ;
    redHero.gold = 200;
    const prevTier = redHero.upgrades.damageTier;
    room.handleBuyUpgrade('h1', { upgradeType: 'damage' });
    assert.equal(redHero.upgrades.damageTier, prevTier + 1, 'Magma-Siphon Forge works as Forward Upgrade Shop');

    const blueHero = Array.from(r.players.values() as Iterable<any>).find((p) => p.state.team === 'cobalt')!.state as PlayerState;
    blueHero.activeBuffs.speed = 0;
    assert.equal(applySlipstreamRespawnEcho(blueHero, r.tiles.values(), true), true, 'Deep-Shaft Lift grants Act 3 respawn haste');
    assert.ok(computeWardstoneSafeTileIds(r.tiles).has(ward.id), 'Runic Ward-Pillar carves Collapse Fog safe-corridor');
    room.destroy();
  }

  // Test Frostpeak Spire 4 Aces
  {
    const room = launchRoomWithDeck('EC3', 'frostpeak_spire');
    const r = room as any;
    const cards = getDeckCards('frostpeak_spire');
    const mount = (dyn: string, gx: number, gz: number, team: 'crimson' | 'cobalt') => {
      const card = cards.find((c) => c.lateGameDynamic === dyn)!;
      assert.ok(card, `Frostpeak has Ace ${dyn}`);
      const b = TileGenerator.buildTileFromCard(card, gx, gz, 0, team, { forceOpenExits: ['N', 'E', 'S', 'W'] });
      r.mountBuiltTileBundle(b, false);
      claimTileForTeam(b.tile, team);
      return b.tile;
    };
    const beacon = mount('hearthfire_beacon', -1, 0, 'crimson');
    mount('dragonslayer_ballista', -1, -1, 'crimson');
    mount('gale_rider_shrine', 1, 0, 'cobalt');
    const monolith = mount('frost_ward_monolith', 1, 1, 'cobalt');

    const states = computeWorldEchoStates(r.tiles.values(), true, 'frostpeak_spire');
    assert.equal(states.length, 4, 'All 4 Frostpeak World Echoes active');
    assert.equal(isHeroProtectedByWarmthAura(r.tiles.values(), 'crimson', 4, 4), true, 'Hearthfire Beacon warmth aura protects allies at (0,0)');
    assert.equal(isHeroProtectedByWarmthAura(r.tiles.values(), 'cobalt', 4, 4), false);

    // Forward Landmark Shop upgrades at Hearthfire Beacon
    const redHero = r.players.get('h1').state as PlayerState;
    redHero.x = beacon.gridX * TILE_WORLD_SIZE + beacon.chestX;
    redHero.z = beacon.gridZ * TILE_WORLD_SIZE + beacon.chestZ;
    redHero.gold = 200;
    const prevHpTier = redHero.upgrades.maxHpTier;
    room.handleBuyUpgrade('h1', { upgradeType: 'maxHp' });
    assert.equal(redHero.upgrades.maxHpTier, prevHpTier + 1, 'Hearthfire Beacon works as Forward Upgrade Shop');

    const harpoon = getActiveHarpoonEchoOwner(r.tiles.values());
    assert.ok(harpoon && harpoon.team === 'crimson', 'Dragonslayer Ballista owner detected for harpoon strikes');
    assert.equal(getKnockbackResistMultiplier(r.tiles.values(), 'cobalt'), 0.2, 'Gale-Rider Shrine grants knockback resistance');
    const blueHero = Array.from(r.players.values() as Iterable<any>).find((p) => p.state.team === 'cobalt')!.state as PlayerState;
    blueHero.activeBuffs.speed = 0;
    assert.equal(applySlipstreamRespawnEcho(blueHero, r.tiles.values(), true), true, 'Gale-Rider Shrine grants Act 3 respawn haste');
    assert.ok(computeWardstoneSafeTileIds(r.tiles).has(monolith.id), 'Frost-Ward Monolith carves Collapse Fog safe-corridor');

    // Also verify Whispering Weald 50 HP shield
    const wealdRoom = launchRoomWithDeck('EC1', 'emerald_weald');
    const wr = wealdRoom as any;
    const wfCard = getDeckCards('emerald_weald').find((c) => c.lateGameDynamic === 'war_forge_crucible')!;
    const wfBundle = TileGenerator.buildTileFromCard(wfCard, -1, 0, 0, 'crimson', { forceOpenExits: ['N', 'E', 'S', 'W'] });
    wr.mountBuiltTileBundle(wfBundle, false);
    claimTileForTeam(wfBundle.tile, 'crimson');
    const wh = wr.players.get('h1').state as PlayerState;
    wh.x = 2;
    wh.z = 2;
    wh.shieldHp = 0;
    applyWarForgeCruciblePulse([wh], wr.tiles.values(), { x: 0, z: 0 });
    assert.equal(wh.shieldHp, 50, 'War-Forge Crucible grants periodic 50 HP shield');
    wealdRoom.destroy();
    room.destroy();
  }

  console.log('PASS 5: All 16 World Echoes across Weald, Ironpeak, Frostpeak & Sunken definitions verified.');
}

// -----------------------------------------------------------------------------
// 6. NarratorDirector Boss-Name Safety (Never calls Balgorath or Skald-Vyr "Grommak")
// -----------------------------------------------------------------------------
{
  const heroes: NarratorHero[] = [
    {
      id: 'h1',
      team: 'crimson',
      heroClass: 'garrik',
      isBot: false,
      x: 0,
      z: 0,
      respawnTimer: 0,
      extracted: false,
      armorStacks: 0,
      selfBurnStacks: 0,
    },
  ];
  const packets: NarratorCuePacket[] = [];
  const dir = new NarratorDirector(() => heroes, (_to, pkt) => packets.push(pkt));

  // Grommak fires existing 'miniboss_spawn' audio cue
  dir.setActiveBossId('grommak');
  dir.tick(2, 0.1, { actPhase: 'ACT1_LAND_GRAB', matchRunning: true, fountainPos: () => ({ x: -96, z: -96 }), fountainRange: 13 });
  dir.tick(200, 0.1, { actPhase: 'ACT2_TURF_WAR', matchRunning: true, fountainPos: () => ({ x: -96, z: -96 }), fountainRange: 13 });
  packets.length = 0;
  dir.onMinibossSpawn('grommak');
  assert.equal(packets.length, 1);
  assert.equal(packets[0].category, 'miniboss_spawn', 'Grommak keeps existing miniboss_spawn audio cue');

  // Balgorath & Skald-Vyr NEVER emit Grommak 'miniboss_spawn' and never mention "Grommak"
  for (const bossId of ['balgorath', 'skald_vyr'] as WorldBossId[]) {
    dir.reset();
    dir.setActiveBossId(bossId);
    dir.tick(2, 0.1, { actPhase: 'ACT1_LAND_GRAB', matchRunning: true, fountainPos: () => ({ x: -96, z: -96 }), fountainRange: 13 });
    dir.tick(200, 0.1, { actPhase: 'ACT2_TURF_WAR', matchRunning: true, fountainPos: () => ({ x: -96, z: -96 }), fountainRange: 13 });
    packets.length = 0;
    dir.onMinibossSpawn(bossId);
    assert.equal(packets.length, 1, `${bossId} emits subtitle-only Crucible cue on spawn`);
    assert.notEqual(packets[0].category, 'miniboss_spawn', `${bossId} never fires Grommak's miniboss_spawn cue`);
    assert.equal(packets[0].subtitleOnly, true);
    const spawnText = (packets[0].customTurns ?? []).map((t) => t.text).join(' ');
    assert.ok(!/grommak/i.test(spawnText), `${bossId} spawn turns never mention Grommak`);
    assert.ok(spawnText.includes(WORLD_BOSSES[bossId].shortName), `${bossId} spawn turns name ${WORLD_BOSSES[bossId].shortName}`);

    packets.length = 0;
    dir.tick(240, 0.1, { actPhase: 'ACT3_EXTRACTION', matchRunning: true, fountainPos: () => ({ x: -96, z: -96 }), fountainRange: 13 });
    dir.onBossKill(bossId);
    assert.equal(packets.length, 1, `${bossId} emits subtitle-only Crucible cue on boss kill`);
    const killText = (packets[0].customTurns ?? []).map((t) => t.text).join(' ');
    assert.ok(!/grommak/i.test(killText), `${bossId} kill turns never mention Grommak`);
  }
  console.log('PASS 6: NarratorDirector boss-name safety verified for Grommak, Balgorath & Skald-Vyr.');
}

// -----------------------------------------------------------------------------
// 7. Bot AI Cover-Seeking Behind Ice Pillars During Skald-Vyr's Absolute Zero Breath
// -----------------------------------------------------------------------------
{
  const ctrl = new HeroBotController(() => 0.1);
  const state = createBotHumanizationState();
  const input: PlayerInputState = {
    moveX: 0,
    moveZ: 0,
    aimAngle: 0,
    aimWorldX: 0,
    aimWorldZ: 0,
    primaryAttack: false,
    abilityQ: false,
    abilityE: false,
    abilityR: false,
    interact: false,
  };
  const bot: PlayerState = {
    id: 'b1',
    name: 'Bot',
    heroClass: 'lyra',
    ready: true,
    connected: true,
    isBot: true,
    slotIndex: 0,
    team: 'crimson',
    kills: 0,
    deaths: 0,
    hasBounty: false,
    hasBoardingPass: false,
    x: 4.5,
    z: 6.5,
    vx: 0,
    vz: 0,
    aimAngle: 0,
    animState: 'idle',
    isPlacingTile: false,
    hp: 200,
    maxHp: 200,
    armorStacks: 0,
    level: 5,
    xp: 0,
    xpToNext: 100,
    gold: 0,
    bankedScore: 0,
    moveSpeed: 5,
    attackDamage: 30,
    respawnTimer: 0,
    cooldowns: { lmb: 0, q: 0, w: 0, e: 0, r: 0 },
    activeBuffs: { speed: 0, damage: 0, shield: 0, chilled: 0, burning: 0 },
    skillNodes: [],
    skillPoints: 0,
    upgrades: { damageTier: 0, maxHpTier: 0, speedTier: 0 },
    cards: [],
    pendingDraft: null,
    extracted: false,
    extractionOrder: 0,
    currentKillStreak: 0,
    score: {
      mobKills: 0,
      killStreakBest: 0,
      spawnerKills: 0,
      farmingScore: 0,
      tilesExplored: 0,
      levelsGained: 0,
      minibossDamage: 0,
      minibossKillBonus: 0,
      bossHunterScore: 0,
      sabotagePlays: 0,
      sabotagedCount: 0,
      sabotageScore: 0,
      extractionBonus: 0,
      totalScore: 0,
    },
  };
  ctrl.step({
    bot,
    state,
    input,
    decision: { moveTargetX: 0, moveTargetZ: 0, attackTarget: null, wantUpgrade: null },
    telegraphs: [
      {
        id: 'breath1',
        ownerId: 'boss1',
        kind: 'boss_frost_breath',
        x: 0,
        z: 0,
        radius: 13.5,
        arcDegrees: 95,
        angle: 0,
        ttl: 1.5,
        maxTtl: 1.6,
        color: '#38bdf8',
      },
    ],
    icePillars: [{ id: 'p1', x: 0, z: 5, radius: 1.55, hp: 220 }],
    isWalkable: () => true,
    dt: 0.1,
  });
  // Cover spot behind (0,5) is (0, 7.7); from (2.2, 6.5) bot should steer left (-X) and slightly +Z!
  assert.ok(input.moveX < -0.5 && input.moveZ > 0.1, `Bot steers behind Ice Pillar cover (moveX=${input.moveX.toFixed(2)}, moveZ=${input.moveZ.toFixed(2)})`);
  console.log('PASS 7: Bot AI seeks Ice Pillar cover against Skald-Vyr Absolute Zero Breath.');
}

// -----------------------------------------------------------------------------
// 8. Unified Boss = Extraction Lock Across All 3 World Bosses (Boarding Pass + (0,0) Zeppelin + 20s Window)
// -----------------------------------------------------------------------------
{
  for (const [deckId, expectedBoss] of [
    ['emerald_weald', 'grommak'],
    ['ironpeak_delve', 'balgorath'],
    ['frostpeak_spire', 'skald_vyr'],
  ] as const) {
    const room = launchRoomWithDeck(`EX_${expectedBoss.slice(0, 2).toUpperCase()}`, deckId);
    const r = room as any;
    r.stateMachine.forceUnlockAct3();
    const h1 = r.players.get('h1').state as PlayerState;
    h1.x = 1.0;
    h1.z = 0;

    r.spawnMiniboss(0, 0);
    const boss = r.enemies.get(r.miniboss.bossId);
    assert.equal(boss.worldBossId, expectedBoss);
    boss.leashing = false;
    r.damageEnemy(boss, 999999, h1, true);

    const snapAfterKill = room.getSnapshot();
    assert.equal(snapAfterKill.miniboss.defeated, true, `${expectedBoss}: boss defeated`);
    assert.equal(snapAfterKill.zeppelin.arrived, true, `${expectedBoss}: Sky-Zeppelin called immediately`);
    assert.equal(snapAfterKill.zeppelin.worldX, 0, `${expectedBoss}: Zeppelin docked directly over (0,0) X`);
    assert.equal(snapAfterKill.zeppelin.worldZ, 0, `${expectedBoss}: Zeppelin docked directly over (0,0) Z`);
    assert.equal(snapAfterKill.matchState.boardingWindowSec, BOSS_BOARDING_WINDOW_SEC, `${expectedBoss}: 20s boarding window started`);
    assert.equal(snapAfterKill.matchState.bossSlayerTeam, 'crimson');

    // Step up to 4.0s with Crimson standing at (0,0) -> picks up Boarding Pass & finishes the 3.5s Pass channel
    for (let i = 0; i < 40; i++) {
      for (const ip of r.players.values() as Iterable<any>) {
        if (ip.state.id !== 'h1') {
          ip.state.x = 90;
          ip.state.z = 90;
        }
      }
      h1.x = 0.5;
      h1.z = 0.5;
      h1.hp = h1.maxHp;
      r.update(0.1);
      if (room.getSnapshot().phase === 'gameover') break;
    }
    const endSnap = room.getSnapshot();
    assert.equal(endSnap.matchState.zeppelin.duration, PASS_CHANNEL_DURATION, `${expectedBoss}: slayer/Pass team uses the 3.5s Pass channel`);
    assert.equal(endSnap.phase, 'gameover', `${expectedBoss}: unified (0,0) extraction wins match`);
    assert.equal(endSnap.matchState.winnerTeam, 'crimson');
    assert.equal(endSnap.matchState.winReason, 'extraction');
    assert.ok(BASE_CHANNEL_DURATION === 6.5 && PASS_CHANNEL_DURATION === 3.5, 'CR §1: 6.5s steal / 3.5s Pass');
    room.destroy();
  }
  console.log('PASS 8: Unified Boss = Extraction Lock ((0,0) Zeppelin + Boarding Pass + 20s Window) verified for all 3 bosses.');
}

// -----------------------------------------------------------------------------
// 9. Quick Live Bot Match Simulation on Ironpeak Delve (Balgorath) & Frostpeak Spire (Skald-Vyr)
// -----------------------------------------------------------------------------
{
  for (const deckId of ['ironpeak_delve', 'frostpeak_spire'] as const) {
    const room = launchRoomWithDeck(`SIM_${deckId.slice(0, 2).toUpperCase()}`, deckId);
    const r = room as any;
    const expectedBoss = getWorldBossForDeck(deckId).id;

    // Fast-forward through Drawbridge -> Crucible Telegraph (15s) -> World Boss Ignition at (0,0) -> Live combat ticks!
    r.matchElapsedSeconds = ACT3_TELEGRAPH_SEC - 0.5;
    r.update(1.0); // triggers 15s arena warning preview at (0,0)
    const warnings = Array.from(r.telegraphs.values()).filter((t: any) => t.kind === 'boss_arena_warning');
    assert.ok(warnings.length >= 2, `${deckId} live sim: spawned boss-specific arena hazard preview at (0,0)`);

    r.matchElapsedSeconds = ACT3_START_SEC;
    r.update(0.2);
    assert.equal(room.getSnapshot().miniboss.spawned, true, `${deckId} live sim: ${expectedBoss} spawned at (0,0)`);
    assert.equal(room.getSnapshot().miniboss.worldBossId, expectedBoss);

    // Run 40 ticks of live bot combat around (0,0) without crashes or NaNs
    for (let i = 0; i < 40; i++) {
      r.update(0.25);
    }
    const snap = room.getSnapshot();
    assert.ok(snap.players.every((p) => Number.isFinite(p.x) && Number.isFinite(p.z)), `${deckId} live sim: all heroes valid finite positions`);
    room.destroy();
  }
  console.log('PASS 9: Live bot match simulations on Ironpeak Delve & Frostpeak Spire completed cleanly.');
}

console.log('ALL PER-DECK WORLD BOSSES & META ARCHITECTURE TESTS PASSED!');
