import assert from 'node:assert/strict';
import type { Server, Socket } from 'socket.io';
import { TILE_WORLD_SIZE } from '../../../shared/protocol.js';
import {
  DECK_THEMES,
  drawMatchDeck,
  expandDeckToShoe,
  getCardById,
  getDeckCards,
} from '../../../shared/themedDecks.js';
import { planTileFeatures } from '../../../shared/tileFeatures.js';
import { DeckSessionManager } from '../DeckSessionManager.js';
import { GameRoom } from '../GameRoom.js';
import { TileGenerator } from '../TileGenerator.js';
import { claimTileForTeam, damageTileBanner } from '../game/territorySystem.js';
import {
  WORLD_ECHO_CONFIG,
  applySlipstreamRespawnEcho,
  applyWarForgeCruciblePulse,
  computeWardstoneSafeTileIds,
  computeWorldEchoStates,
  getBossBaneDamageMultiplier,
} from '../game/worldEchoSystem.js';

function createMockIo(): Server {
  return {
    to: () => ({ emit: () => undefined }),
  } as unknown as Server;
}

function createMockSocket(id: string): Socket {
  return { id, join: () => undefined } as unknown as Socket;
}

console.log('=== Running Phase 1 Verification: 12-Tile Poker Deck, Contrasts, Rumors & World Echoes ===');

// -----------------------------------------------------------------------------
// 1. Exact 12-Archetype Roster -> 18-Card Match Shoe (Whispering Weald)
// -----------------------------------------------------------------------------
{
  assert.equal(DECK_THEMES.emerald_weald.cardCount, 12);
  assert.equal(DECK_THEMES.emerald_weald.shoeSize, 18);
  assert.equal(DECK_THEMES.ironpeak_delve.cardCount, 12);
  assert.equal(DECK_THEMES.frostpeak_spire.cardCount, 12);
  assert.equal(DECK_THEMES.sunken_empire.cardCount, 12);

  const archetypes = getDeckCards('emerald_weald');
  assert.equal(archetypes.length, 12, 'Whispering Weald must have exactly 12 distinct archetypes');

  const workhorses = archetypes.filter((c) => c.pokerRole === 'suit_workhorse');
  const faces = archetypes.filter((c) => c.pokerRole === 'face_geometry');
  const aces = archetypes.filter((c) => c.pokerRole === 'ace_landmark');
  assert.equal(workhorses.length, 4, '4 Suit Workhorses');
  assert.equal(faces.length, 4, '4 Face Card Geometry/Risk tiles');
  assert.equal(aces.length, 4, '4 Ace Named Landmarks');

  // Interactive set-piece verification on the 4 Suit Workhorses (Wave B authored Special Spots)
  const byId = new Map(archetypes.map((c) => [c.id, c]));
  const gladeFeats = planTileFeatures(byId.get('emerald_weald_01')!).features;
  assert.ok(
    gladeFeats.some((f) => f.kind === 'glowcap_brush') && gladeFeats.some((f) => f.kind === 'scout_bell'),
    "The Poacher's Hedge spawns glowcap_brush + scout_bell"
  );
  const foundryFeats = planTileFeatures(byId.get('emerald_weald_02')!).features;
  assert.ok(
    foundryFeats.some((f) => f.kind === 'tippable_brazier') &&
      foundryFeats.some((f) => f.kind === 'rhythmic_hazard') &&
      foundryFeats.some((f) => f.kind === 'choke_switch'),
    'The Sunken Boiler-Marsh spawns tippable_brazier + rhythmic_hazard + choke_switch'
  );
  const arcadeFeats = planTileFeatures(byId.get('emerald_weald_03')!).features;
  assert.ok(
    arcadeFeats.some((f) => f.kind === 'bargain_kiosk') &&
      arcadeFeats.some((f) => f.kind === 'breakable_stall'),
    'Thrift-Apothecary Fairground spawns bargain_kiosk + breakable stalls'
  );
  const courtyardFeats = planTileFeatures(byId.get('emerald_weald_04')!).features;
  assert.ok(
    courtyardFeats.some((f) => f.kind === 'toppling_statue') &&
      courtyardFeats.some((f) => f.kind === 'scout_bell'),
    "Duke's Misaligned Promenade spawns toppling_statues + scout_bell"
  );

  // Geometry / Risk verification on the 4 Face Cards
  assert.equal(byId.get('emerald_weald_05')!.baseExits.length, 4);
  assert.equal(byId.get('emerald_weald_06')!.baseExits.length, 2);
  assert.equal(byId.get('emerald_weald_07')!.baseExits.length, 1);
  assert.equal(byId.get('emerald_weald_07')!.forceDangerTier, 3);
  assert.equal(byId.get('emerald_weald_08')!.mobDensity, 'Extreme');
  assert.equal(byId.get('emerald_weald_08')!.spawnerCount, 3);

  // Expanded 18-card shoe counts: 8 Workhorses + 6 Face + 4 Aces = 18
  const shoe = expandDeckToShoe('emerald_weald');
  assert.equal(shoe.length, 18, 'Match shoe must deal 18 total cards');
  assert.equal(shoe.filter((c) => c.pokerRole === 'suit_workhorse').length, 8);
  assert.equal(shoe.filter((c) => c.pokerRole === 'face_geometry').length, 6);
  assert.equal(shoe.filter((c) => c.pokerRole === 'ace_landmark').length, 4);

  const dealt = drawMatchDeck('emerald_weald', 20261124);
  assert.equal(dealt.length, 18);
  assert.ok(getCardById('emerald_weald', dealt[0].id), 'getCardById resolves shoe copy IDs (_a/_b)');

  console.log('PASS P1.1: 12-Archetype Roster, Interactive Set-Pieces & 18-Card Match Shoe Verified.');
}

// -----------------------------------------------------------------------------
// 2. Non-Duplicate 2-Card Draft Pairing & Strategic Role Contrast
// -----------------------------------------------------------------------------
{
  for (let seed = 101; seed <= 125; seed++) {
    const mgr = new DeckSessionManager();
    mgr.lockDeck('emerald_weald', seed);
    for (let draw = 0; draw < 7; draw++) {
      const pair = mgr.drawDistinctBiomeHand(2);
      if (pair.length === 2) {
        assert.notEqual(
          pair[0].archetypeId,
          pair[1].archetypeId,
          `Seed ${seed} draw ${draw}: 2-card draft must never offer duplicate copies when distinct archetypes remain`
        );
      }
    }
  }
  console.log('PASS P1.2: Non-Duplicate 2-Card Draft Pairing & Strategic Contrasts Verified across 25 seeds.');
}

// -----------------------------------------------------------------------------
// 3. All 4 Ace World Echoes + Live Ownership Flip + Ace Fog-Edge Rumors
// -----------------------------------------------------------------------------
{
  const room = new GameRoom(createMockIo(), 'ECHO1');
  room.setFastMatch(true);
  room.addPlayer(createMockSocket('red_1'));
  room.addPlayer(createMockSocket('blue_1'));
  room.handleLobbyUpdate('red_1', { team: 'crimson', heroClass: 'garrik', ready: true });
  room.handleLobbyUpdate('blue_1', { team: 'cobalt', heroClass: 'lyra', ready: true });
  room.handleDevFastForward({ targetElapsedSec: 10 });
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const r = room as any;
  clearInterval(r.tickInterval);

  const cards = getDeckCards('emerald_weald');
  const obelisk = cards.find((c) => c.lateGameDynamic === 'boss_bane_obelisk')!;
  const wardstone = cards.find((c) => c.lateGameDynamic === 'abyssal_wardstone')!;
  const conduit = cards.find((c) => c.lateGameDynamic === 'slipstream_conduit')!;
  const crucible = cards.find((c) => c.lateGameDynamic === 'war_forge_crucible')!;

  const mountAce = (card: typeof obelisk, gx: number, gz: number, team: 'crimson' | 'cobalt') => {
    const bundle = TileGenerator.buildTileFromCard(card, gx, gz, 0, team, {
      forceOpenExits: ['N', 'E', 'S', 'W'],
    });
    bundle.tile.placedByTeam = team;
    r.mountBuiltTileBundle(bundle, false);
    claimTileForTeam(bundle.tile, team);
    return bundle.tile;
  };

  const obeliskTile = mountAce(obelisk, -1, 0, 'crimson');
  const wardTile = mountAce(wardstone, -1, -1, 'crimson');
  const conduitTile = mountAce(conduit, 1, 0, 'cobalt');
  const crucibleTile = mountAce(crucible, -2, -1, 'crimson');

  // Verify Ace Fog-Edge Rumor pings were emitted when placed
  const snapAct1 = room.getSnapshot();
  assert.equal(snapAct1.matchState.aceRumors?.length, 4, 'Placing 4 Aces emits 4 Ace Rumor pings');
  assert.equal(
    snapAct1.matchState.worldEchoes?.every((e) => e.active === false),
    true,
    'World Echoes stay dormant prior to Act 3'
  );

  // Activate Act 3 and verify all 4 World Echoes light up!
  r.matchActPhase = 'ACT3_EXTRACTION';
  const echoesAct3 = computeWorldEchoStates(r.tiles.values(), true);
  assert.equal(echoesAct3.length, 4, 'All 4 Ace World Echoes reported');
  assert.ok(echoesAct3.every((e) => e.active === true), 'All 4 claimed Aces are active in Act 3');

  // 3A: Boss-Bane Obelisk (+25% damage to Grommak, flips dynamically when Cobalt takes the banner)
  assert.equal(getBossBaneDamageMultiplier(r.tiles.values(), 'crimson'), WORLD_ECHO_CONFIG.bossBaneDamageMult);
  assert.equal(getBossBaneDamageMultiplier(r.tiles.values(), 'cobalt'), 1.0);
  const flipRes = damageTileBanner(obeliskTile, obeliskTile.bannerHp + 50, 'cobalt');
  assert.equal(flipRes.flipped, true, 'Destroying Obelisk banner flips ownership');
  assert.equal(obeliskTile.owner, 'cobalt', 'Obelisk ownership is now Cobalt');
  assert.equal(getBossBaneDamageMultiplier(r.tiles.values(), 'crimson'), 1.0, 'Crimson loses +25% Boss Dmg on flip');
  assert.equal(
    getBossBaneDamageMultiplier(r.tiles.values(), 'cobalt'),
    WORLD_ECHO_CONFIG.bossBaneDamageMult,
    'Cobalt gains +25% Boss Dmg immediately upon flipping Obelisk'
  );

  // 3B: Abyssal Wardstone carves a Collapse Fog safe-corridor from (-1,-1) through (-1,0) to (0,0)
  const safeIds = computeWardstoneSafeTileIds(r.tiles);
  assert.ok(safeIds.has(wardTile.id), 'Wardstone tile itself is protected');
  assert.ok(safeIds.has(obeliskTile.id), 'Intermediate corridor tile (-1,0) on path to (0,0) is protected');

  // 3C: Slipstream Conduit grants respawn-to-Crucible haste to Cobalt
  const blueHero = Array.from(r.players.values() as Iterable<any>).find((p) => p.state.team === 'cobalt')!.state;
  const redHero = Array.from(r.players.values() as Iterable<any>).find((p) => p.state.team === 'crimson')!.state;
  blueHero.activeBuffs.speed = 0;
  redHero.activeBuffs.speed = 0;
  assert.equal(applySlipstreamRespawnEcho(blueHero, r.tiles.values(), true), true);
  assert.equal(applySlipstreamRespawnEcho(redHero, r.tiles.values(), true), false);
  assert.ok(blueHero.activeBuffs.speed >= WORLD_ECHO_CONFIG.slipstreamRespawnHasteSec);
  void conduitTile;

  // 3D: War-Forge Crucible pulses 55 HP shield near (0,0) AND sells forward permanent upgrades
  redHero.x = 4;
  redHero.z = 4;
  redHero.shieldHp = 0;
  const shielded = applyWarForgeCruciblePulse([redHero, blueHero], r.tiles.values(), { x: 0, z: 0 });
  assert.equal(shielded.length, 1);
  assert.equal(shielded[0].id, redHero.id);
  assert.equal(redHero.shieldHp, WORLD_ECHO_CONFIG.warForgeShieldHp);

  // Forward permanent upgrade purchase at War-Forge Crucible stall
  redHero.x = crucibleTile.gridX * TILE_WORLD_SIZE + crucibleTile.chestX;
  redHero.z = crucibleTile.gridZ * TILE_WORLD_SIZE + crucibleTile.chestZ;
  redHero.gold = 200;
  const prevDmgTier = redHero.upgrades.damageTier;
  room.handleBuyUpgrade('red_1', { upgradeType: 'damage' });
  assert.equal(redHero.upgrades.damageTier, prevDmgTier + 1, 'War-Forge Crucible sells permanent upgrades in the field');

  console.log('PASS P1.3: All 4 Ace World Echoes, Ownership Flips, Safe-Corridor & Forward Forge Upgrades Verified.');
}
