import assert from 'node:assert/strict';
import type { Server, Socket } from 'socket.io';
import { ACT2_START_SEC } from '../../../shared/balance/pacing.js';
import {
  isClearOfOpenExitLanes,
  isWithin64PlayableBounds,
} from '../../../shared/decks/types.js';
import {
  type DeckThemeId,
  TILE_WORLD_SIZE,
  type TileMidGameDynamic,
} from '../../../shared/protocol.js';
import { getTileShopId, isForwardUpgradeShopTile } from '../../../shared/shopCatalog.js';
import {
  DECK_THEME_LIST,
  expandDeckToShoe,
  getCardById,
  getDeckCards,
} from '../../../shared/themedDecks.js';
import { planTileFeatures } from '../../../shared/tileFeatures.js';
import {
  TOPOLOGY_MASK,
  compileTileTopology,
  isLocalPointBlockedByTopology,
  resolveCardAceVariant,
  resolveCardTopologyId,
} from '../../../shared/tileTopology.js';
import { GameRoom } from '../GameRoom.js';
import { TileGenerator, computeCardBannerOffset } from '../TileGenerator.js';

function createMockIo(): Server {
  return {
    to: () => ({ emit: () => undefined }),
  } as unknown as Server;
}

function createMockSocket(id: string): Socket {
  return { id, join: () => undefined } as unknown as Socket;
}

console.log('=== Running PRO-15 Verification: Twin-Copy (_a/_b) Alternate Layouts & Act 2 Frontier Shifts ===');

const ALL_DECKS: readonly DeckThemeId[] = DECK_THEME_LIST.map((d) => d.id);
assert.equal(ALL_DECKS.length, 4, 'All 4 active Poker decks must be tested');

// -----------------------------------------------------------------------------
// 1. Twin-Copy (_a vs _b) Spatial/Prop/Shrine/Resource Divergence across all 4 decks
// -----------------------------------------------------------------------------
{
  let totalTwinPairsVerified = 0;

  for (const deckId of ALL_DECKS) {
    const archetypes = getDeckCards(deckId);
    assert.equal(archetypes.length, 12, `${deckId}: must preserve exactly 12 archetypes`);

    const shoe = expandDeckToShoe(deckId);
    assert.equal(shoe.length, 18, `${deckId}: must preserve exactly 18-card Poker shoe`);

    const duplicated = archetypes.filter((c) => (c.copiesInShoe ?? 1) === 2);
    assert.equal(
      duplicated.length,
      6,
      `${deckId}: must have exactly 6 duplicated _a/_b archetypes (4 Workhorses + Crossroads + Choke)`
    );

    for (const arch of duplicated) {
      totalTwinPairsVerified++;
      const cardA = shoe.find((c) => c.id === `${arch.id}_a`);
      const cardB = shoe.find((c) => c.id === `${arch.id}_b`);
      assert.ok(cardA, `${deckId}: shoe missing ${arch.id}_a`);
      assert.ok(cardB, `${deckId}: shoe missing ${arch.id}_b`);

      // getCardById must return exact matching _a and _b variants
      const lookupA = getCardById(deckId, `${arch.id}_a`);
      const lookupB = getCardById(deckId, `${arch.id}_b`);
      assert.deepEqual(lookupA, cardA, `${arch.id}_a: getCardById must match expandDeckToShoe`);
      assert.deepEqual(lookupB, cardB, `${arch.id}_b: getCardById must match expandDeckToShoe`);

      // CRITICAL Poker Deck Countability Invariants: 100% identical baseExits, pokerRole, archetypeId
      assert.deepEqual(
        cardB.baseExits,
        cardA.baseExits,
        `${arch.id}: _b MUST keep 100% identical baseExits to _a`
      );
      assert.equal(
        cardB.pokerRole,
        cardA.pokerRole,
        `${arch.id}: _b MUST keep 100% identical pokerRole to _a`
      );
      assert.equal(
        cardB.archetypeId,
        cardA.archetypeId,
        `${arch.id}: _b MUST share archetypeId with _a`
      );
      assert.equal(cardA.copyVariant, 'a');
      assert.equal(cardB.copyVariant, 'b');

      // 1A. Obstacle footprint divergence + strict 64x64 bounds & >=10u exit corridor safety
      const obsSigA = cardA.obstacles
        .map((o) => `${o.x}:${o.z}:${o.kind}`)
        .sort()
        .join('|');
      const obsSigB = cardB.obstacles
        .map((o) => `${o.x}:${o.z}:${o.kind}`)
        .sort()
        .join('|');
      assert.notEqual(obsSigB, obsSigA, `${arch.id}: _b obstacle layout must diverge from _a`);

      for (const o of cardB.obstacles) {
        const effR = o.radius * o.scale;
        assert.ok(
          isWithin64PlayableBounds(o.x, o.z, effR),
          `${cardB.id}: obstacle ${o.kind} (${o.x},${o.z}) r=${effR} exceeds playable bounds`
        );
        assert.ok(
          isClearOfOpenExitLanes(o.x, o.z, effR, cardB.baseExits),
          `${cardB.id}: obstacle ${o.kind} (${o.x},${o.z}) intrudes on >=10u open exit corridor`
        );
      }

      // 1B. Spawner pocket divergence + bounds safety
      const spawnerSigA = cardA.spawnerSlots.map(([x, z]) => `${x}:${z}`).sort().join('|');
      const spawnerSigB = cardB.spawnerSlots.map(([x, z]) => `${x}:${z}`).sort().join('|');
      assert.notEqual(
        spawnerSigB,
        spawnerSigA,
        `${arch.id}: _b spawner pockets must diverge from _a`
      );
      for (const [sx, sz] of cardB.spawnerSlots) {
        assert.ok(
          isWithin64PlayableBounds(sx, sz, 2.0),
          `${cardB.id}: spawner (${sx},${sz}) out of -26..+26 bounds`
        );
      }

      // 1C. Alternate shrine & resource pairing
      assert.notEqual(
        cardB.resourceNodes[0]?.kind,
        cardA.resourceNodes[0]?.kind,
        `${arch.id}: _b must pair an alternate resource kind (got ${cardB.resourceNodes[0]?.kind})`
      );
      const resSigA = cardA.resourceNodes.map((r) => `${r.x}:${r.z}:${r.kind}`).sort().join('|');
      const resSigB = cardB.resourceNodes.map((r) => `${r.x}:${r.z}:${r.kind}`).sort().join('|');
      assert.notEqual(resSigB, resSigA, `${arch.id}: _b resource placement must diverge from _a`);

      const shrineKindA = cardA.shrineHazard?.kind ?? null;
      const shrineKindB = cardB.shrineHazard?.kind ?? null;
      assert.notEqual(
        shrineKindB,
        shrineKindA,
        `${arch.id}: _b must pair an alternate shrine/hazard kind (both were ${String(shrineKindA)})`
      );
      if (cardB.shrineHazard) {
        assert.ok(
          isWithin64PlayableBounds(
            cardB.shrineHazard.x,
            cardB.shrineHazard.z,
            cardB.shrineHazard.radius
          ),
          `${cardB.id}: shrine (${cardB.shrineHazard.x},${cardB.shrineHazard.z}) out of bounds`
        );
      }

      // 1D. TileGenerator build parity, centrepiece/banner divergence & linked feature integrity
      const bundleA = TileGenerator.buildTileFromCard(cardA, 1, 0, 0, 'test_player');
      const bundleB = TileGenerator.buildTileFromCard(cardB, 1, 0, 0, 'test_player');
      assert.deepEqual(bundleB.tile.exits, bundleA.tile.exits, `${arch.id}: built exits must match`);
      assert.equal(bundleA.tile.copyVariant, 'a');
      assert.equal(bundleB.tile.copyVariant, 'b');

      const cpA = bundleA.tile.obstacles.find((o) => o.kind === 'centrepiece');
      const cpB = bundleB.tile.obstacles.find((o) => o.kind === 'centrepiece');
      assert.ok(cpA, `${cardA.id}: must place centrepiece`);
      assert.ok(cpB, `${cardB.id}: must place centrepiece`);
      const bannerA = computeCardBannerOffset(cardA);
      const bannerB = computeCardBannerOffset(cardB);
      assert.ok(
        cpA.x !== cpB.x || cpA.z !== cpB.z || bannerA.x !== bannerB.x || bannerA.z !== bannerB.z,
        `${arch.id}: _b must shift centrepiece or banner placement away from _a`
      );

      // Verify _b keeps required topology linked features intact
      const compiledB = compileTileTopology(
        resolveCardTopologyId(cardB),
        0,
        cardB.baseExits,
        resolveCardAceVariant(cardB)
      );
      const planB = planTileFeatures(cardB);
      assert.ok(planB.features.length >= 1, `${cardB.id}: must produce interactive tile features`);
      for (const wall of compiledB.walls) {
        if (!wall.linkedFeatureId) continue;
        assert.ok(
          bundleB.features.some((f) => f.linkedWallId === wall.linkedFeatureId),
          `${cardB.id}: must preserve feature linked to wall ${wall.linkedFeatureId}`
        );
      }
      // Verify _b spawners stay clear of TOPOLOGY_MASK.MOVE walls & chasms
      for (const [sx, sz] of cardB.spawnerSlots) {
        assert.equal(
          isLocalPointBlockedByTopology(compiledB, sx, sz, 0.8, TOPOLOGY_MASK.MOVE),
          false,
          `${cardB.id}: spawner (${sx},${sz}) must stay clear of topology walls/chasms`
        );
      }
      // Verify _b shrine stays clear of TOPOLOGY_MASK.MOVE walls & chasms
      if (cardB.shrineHazard) {
        assert.equal(
          isLocalPointBlockedByTopology(
            compiledB,
            cardB.shrineHazard.x,
            cardB.shrineHazard.z,
            0.8,
            TOPOLOGY_MASK.MOVE
          ),
          false,
          `${cardB.id}: shrine (${cardB.shrineHazard.x},${cardB.shrineHazard.z}) must stay clear of topology walls/chasms`
        );
      }
      // Verify _06_b mirrors its bypass gizmo cleanly to the opposite flank
      if (arch.id.endsWith('_06')) {
        const gizmoA = bundleA.features.find((f) => f.kind === 'terrain_gizmo')!;
        const gizmoB = bundleB.features.find((f) => f.kind === 'terrain_gizmo')!;
        assert.ok(gizmoA && gizmoB, `${arch.id}: both _a and _b must include bypass terrain_gizmo`);
        assert.notEqual(
          Math.sign(gizmoB.x - TILE_WORLD_SIZE),
          Math.sign(gizmoA.x - TILE_WORLD_SIZE),
          `${arch.id}: _b choke bypass gizmo mirrors to opposite chasm flank`
        );
      }
    }
  }

  assert.equal(totalTwinPairsVerified, 24, 'Must verify all 24 twin pairs (6 archetypes x 4 decks)');
  console.log('PASS 1: All 24 twin-copy (_a/_b) pairs diverge in obstacles, spawners, resources, shrines & centrepiece while keeping 100% identical baseExits & pokerRole.');
}

// -----------------------------------------------------------------------------
// 2. Act 2 Frontier Awakening (270s) Metadata & Non-Shop Isolation Across All 4 Decks
// -----------------------------------------------------------------------------
{
  const expectedBySlot: Record<number, TileMidGameDynamic> = {
    1: 'frontier_supply_refresh',
    2: 'frontier_supply_refresh',
    3: 'frontier_supply_refresh',
    4: 'frontier_supply_refresh',
    5: 'frontier_slipstream_surge',
    6: 'frontier_choke_auto_arm',
    7: 'frontier_vault_guard_wave',
    8: 'frontier_gauntlet_overcharge',
  };

  for (const deckId of ALL_DECKS) {
    const cards = getDeckCards(deckId);
    const frontierCards = cards.filter((c) => c.tier === 'frontier');
    assert.equal(frontierCards.length, 8, `${deckId}: 8 non-Ace frontier archetypes`);

    for (const card of frontierCards) {
      const expected = expectedBySlot[card.cardNumber];
      assert.equal(
        card.midGameDynamic,
        expected,
        `${card.id}: expected Act 2 frontier shift ${expected}, got ${card.midGameDynamic}`
      );
      assert.notEqual(card.midGameDynamic, 'none', `${card.id}: frontier tile must not stay 'none'`);
      assert.equal(
        getTileShopId({ tier: card.tier, midGameDynamic: card.midGameDynamic }),
        null,
        `${card.id}: frontier shift must never turn a frontier tile into a Landmark shop`
      );
      assert.equal(
        isForwardUpgradeShopTile({
          tier: card.tier,
          midGameDynamic: card.midGameDynamic,
          lateGameDynamic: card.lateGameDynamic,
        }),
        false,
        `${card.id}: frontier tile must not act as Forward Upgrade Shop`
      );
    }
  }

  console.log('PASS 2: All 32 non-Ace frontier archetypes (8 x 4 decks) carry role-based Act 2 Frontier Shifts without shop leakage.');
}

// -----------------------------------------------------------------------------
// 3. Live GameRoom Act 2 (270s) Frontier Awakening Execution & Collapse Safety
// -----------------------------------------------------------------------------
{
  const room = new GameRoom(createMockIo(), 'ACT2F');
  room.setFastMatch(true);
  room.addPlayer(createMockSocket('red_1'));
  room.addPlayer(createMockSocket('blue_1'));
  room.handleLobbyUpdate('red_1', { team: 'crimson', heroClass: 'garrik', ready: true });
  room.handleLobbyUpdate('blue_1', { team: 'cobalt', heroClass: 'lyra', ready: true });
  room.handleDevFastForward({ targetElapsedSec: 10 });
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const r = room as any;
  clearInterval(r.tickInterval);

  const deckId: DeckThemeId = 'emerald_weald';
  const workhorseCard = getCardById(deckId, 'emerald_weald_01_b')!;
  const crossroadsCard = getCardById(deckId, 'emerald_weald_05_b')!;
  const chokeCard = getCardById(deckId, 'emerald_weald_06_b')!;
  const vaultCard = getCardById(deckId, 'emerald_weald_07')!;
  const gauntletCard = getCardById(deckId, 'emerald_weald_08')!;

  const mountFrontier = (card: typeof workhorseCard, gx: number, gz: number) => {
    const bundle = TileGenerator.buildTileFromCard(card, gx, gz, 0, 'crimson');
    bundle.tile.placedByTeam = 'crimson';
    r.mountBuiltTileBundle(bundle, false);
    return bundle;
  };

  const workhorse = mountFrontier(workhorseCard, -1, 0);
  const crossroads = mountFrontier(crossroadsCard, 1, 0);
  const choke = mountFrontier(chokeCard, 0, -1);
  const vault = mountFrontier(vaultCard, 0, 1);
  const gauntlet = mountFrontier(gauntletCard, -1, -1);

  // Prepare pre-Act-2 state:
  // 1) Collect all resources on workhorse & vault, put workhorse & gauntlet shrines on cooldown
  for (const res of r.resources.values()) {
    if (res.tileId === workhorse.tile.id || res.tileId === vault.tile.id) {
      res.collected = true;
    }
  }
  for (const sh of r.shrines.values()) {
    if (sh.tileId === workhorse.tile.id || sh.tileId === gauntlet.tile.id) {
      sh.cooldown = 15;
    }
  }
  // 2) Put crossroads directional_vane & gauntlet bargain_kiosk on cooldown
  for (const feat of r.tileFeatureSystem.tileFeatures.values()) {
    if (feat.tileId === crossroads.tile.id && feat.kind === 'directional_vane') {
      feat.phase = 'cooldown';
      feat.timer = 10;
    }
    if (feat.tileId === gauntlet.tile.id && feat.kind === 'bargain_kiosk') {
      feat.phase = 'cooldown';
      feat.timer = 12;
    }
  }

  // Place red_1 on crossroads, blue_1 on gauntlet
  const redHero = r.players.get('red_1').state;
  const blueHero = r.players.get('blue_1').state;
  redHero.x = crossroads.tile.gridX * TILE_WORLD_SIZE;
  redHero.z = crossroads.tile.gridZ * TILE_WORLD_SIZE;
  redHero.activeBuffs.speed = 0;
  blueHero.x = gauntlet.tile.gridX * TILE_WORLD_SIZE;
  blueHero.z = gauntlet.tile.gridZ * TILE_WORLD_SIZE;
  blueHero.activeBuffs.damage = 0;

  // Before 270s (Act 1): frontier tiles MUST NOT awaken!
  r.matchElapsedSeconds = ACT2_START_SEC - 1;
  r.updateTilePhaseDynamics(0.1);
  assert.equal(workhorse.tile.midGameAwakened, false, 'Workhorse must stay dormant before 270s');
  assert.equal(crossroads.tile.midGameAwakened, false, 'Crossroads must stay dormant before 270s');
  assert.equal(choke.tile.midGameAwakened, false, 'Choke must stay dormant before 270s');
  assert.equal(vault.tile.midGameAwakened, false, 'Vault must stay dormant before 270s');
  assert.equal(gauntlet.tile.midGameAwakened, false, 'Gauntlet must stay dormant before 270s');

  const chokeCx = choke.tile.gridX * TILE_WORLD_SIZE;
  const chokeCz = choke.tile.gridZ * TILE_WORLD_SIZE;
  assert.equal(room.isPointWalkable(chokeCx, chokeCz, 0.55), true, 'Choke toll_boom starts open before 270s');

  // At 270s (ACT2_START_SEC): ALL 5 role-based Frontier Shifts fire!
  r.matchElapsedSeconds = ACT2_START_SEC;
  r.updateTilePhaseDynamics(0.1);

  assert.equal(workhorse.tile.midGameAwakened, true, 'Workhorse awakens at 270s');
  assert.equal(crossroads.tile.midGameAwakened, true, 'Crossroads awakens at 270s');
  assert.equal(choke.tile.midGameAwakened, true, 'Choke awakens at 270s');
  assert.equal(vault.tile.midGameAwakened, true, 'Vault awakens at 270s');
  assert.equal(gauntlet.tile.midGameAwakened, true, 'Gauntlet awakens at 270s');

  // Verify Workhorse Supply Refresh: restored 1 resource node + reset shrine cooldown
  const workhorseRestored = Array.from(r.resources.values() as Iterable<any>).filter(
    (res) => res.tileId === workhorse.tile.id && !res.collected
  );
  assert.equal(workhorseRestored.length, 1, 'Workhorse Supply Refresh restores exactly 1 resource node');
  const workhorseShrine = Array.from(r.shrines.values() as Iterable<any>).find(
    (sh) => sh.tileId === workhorse.tile.id
  );
  assert.ok(workhorseShrine, 'Workhorse _b carries its alternate shrine');
  assert.equal(workhorseShrine.cooldown, 0, 'Workhorse Supply Refresh resets shrine cooldown');

  // Verify Crossroads Slipstream Surge: vane readied + positive speed buff
  const vane = Array.from(r.tileFeatureSystem.tileFeatures.values() as Iterable<any>).find(
    (f) => f.tileId === crossroads.tile.id && f.kind === 'directional_vane'
  );
  assert.equal(vane.phase, 'ready', 'Crossroads Shift readies directional_vane');
  assert.ok(redHero.activeBuffs.speed >= 2.5, 'Crossroads Shift grants positive tailwind speed buff');

  // Verify Choke Toll-Boom Auto-Arm: choke_switch active + toll_boom wall closed
  const boomSwitch = Array.from(r.tileFeatureSystem.tileFeatures.values() as Iterable<any>).find(
    (f) => f.tileId === choke.tile.id && f.kind === 'choke_switch'
  );
  assert.equal(boomSwitch.phase, 'active', 'Choke Shift auto-arms toll_boom switch at 270s');
  assert.equal(
    room.isPointWalkable(chokeCx, chokeCz, 0.55),
    false,
    'Choke toll_boom blocks center throat while auto-armed'
  );

  // Verify Vault Guard Wave: spawns 1 bonus Tier III Vault Warden (via portal arrival) + restocks 1 relic
  const vaultGuards = Array.from(r.enemies.values() as Iterable<any>).filter(
    (en) => en.championTileId === vault.tile.id
  );
  assert.equal(vaultGuards.length, 1, 'Vault Shift spawns exactly 1 bonus Vault Guard bound to the Vault tile');
  assert.equal(vaultGuards[0].state, 'spawning', 'Vault Guard enters via visible 1.2s spawn portal');
  const vaultRestored = Array.from(r.resources.values() as Iterable<any>).filter(
    (res) => res.tileId === vault.tile.id && !res.collected
  );
  assert.equal(vaultRestored.length, 1, 'Vault Shift restocks 1 relic coffer');

  // Running another tick must NOT spawn infinite Vault Guard waves
  r.updateTilePhaseDynamics(0.1);
  const vaultGuardsAfter = Array.from(r.enemies.values() as Iterable<any>).filter(
    (en) => en.championTileId === vault.tile.id
  );
  assert.equal(vaultGuardsAfter.length, 1, 'Vault Guard wave is strictly one-shot (no infinite waves)');

  // Verify Gauntlet Proving Surge: shrine reset, kiosk readied, Might buff granted
  const gauntletShrine = Array.from(r.shrines.values() as Iterable<any>).find(
    (sh) => sh.tileId === gauntlet.tile.id
  );
  assert.equal(gauntletShrine.cooldown, 0, 'Gauntlet Shift resets Arcane Obelisk cooldown');
  const kiosk = Array.from(r.tileFeatureSystem.tileFeatures.values() as Iterable<any>).find(
    (f) => f.tileId === gauntlet.tile.id && f.kind === 'bargain_kiosk'
  );
  assert.equal(kiosk.phase, 'ready', 'Gauntlet Shift readies Shift-Change Horn');
  assert.ok(blueHero.activeBuffs.damage >= 2.0, 'Gauntlet Shift grants arena Might pulse');

  // Verify Act 3 Collapse Safety: a Choke tile in collapse warning MUST NOT auto-arm its toll_boom
  const collapsingChoke = mountFrontier(getCardById(deckId, 'emerald_weald_06_a')!, 1, -1);
  collapsingChoke.tile.collapseState = 'warning';
  r.updateTilePhaseDynamics(0.1);
  const collapseSwitch = Array.from(r.tileFeatureSystem.tileFeatures.values() as Iterable<any>).find(
    (f) => f.tileId === collapsingChoke.tile.id && f.kind === 'choke_switch'
  );
  assert.notEqual(
    collapseSwitch.phase,
    'active',
    'Choke Shift must never auto-arm toll_boom on a tile in Collapse Warning'
  );

  console.log('PASS 3: Live GameRoom Act 2 (270s) Frontier Shifts & Act 3 Collapse Safety verified.');
}

// -----------------------------------------------------------------------------
// 4. Regression: Armed Frontier Hourglass Choke — Safe Hero Nudge + Patrol March Inward
// -----------------------------------------------------------------------------
{
  const room = new GameRoom(createMockIo(), 'CHKPT');
  room.setFastMatch(true);
  room.addPlayer(createMockSocket('h1'));
  room.handleLobbyUpdate('h1', { team: 'crimson', heroClass: 'garrik', ready: true });
  room.handleDevFastForward({ targetElapsedSec: ACT2_START_SEC - 5 });
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const r = room as any;
  clearInterval(r.tickInterval);

  // Build a clean north spine ending with an hourglass_choke (_06_b) as the outermost frontier tile
  r.tiles.clear();
  r.spawners.clear();
  r.resources.clear();
  r.shrines.clear();
  r.enemies.clear();
  r.telegraphs.clear();
  r.tileFeatureSystem.clear();
  r.compiledTopologies?.clear?.();
  r.closedTopologyFeatureIds?.clear?.();
  r.openTopologyFeatureIds?.clear?.();

  const center = TileGenerator.buildFountainTile(0, 0);
  r.tiles.set('0,0', center);

  const deckId: DeckThemeId = 'emerald_weald';
  const midTileBundle = TileGenerator.buildTileFromCard(
    getCardById(deckId, 'emerald_weald_05_a')!,
    0,
    -1,
    0,
    'h1',
    { forceOpenExits: ['N', 'S'] }
  );
  const outerChokeBundle = TileGenerator.buildTileFromCard(
    getCardById(deckId, 'emerald_weald_06_b')!,
    0,
    -2,
    0,
    'h1',
    { forceOpenExits: ['N', 'S'] }
  );
  r.mountBuiltTileBundle(midTileBundle, false);
  r.mountBuiltTileBundle(outerChokeBundle, false);

  // Park hero directly on the choke throat (0, -128) right as Act 2 begins
  const chokeCx = outerChokeBundle.tile.gridX * TILE_WORLD_SIZE;
  const chokeCz = outerChokeBundle.tile.gridZ * TILE_WORLD_SIZE;
  const hero = r.players.get('h1').state;
  hero.x = chokeCx;
  hero.z = chokeCz;
  hero.respawnTimer = 0;

  // Trigger Act 2 frontier shift at ACT2_START_SEC + 1
  r.matchElapsedSeconds = ACT2_START_SEC + 1;
  r.updateTilePhaseDynamics(0.1);

  assert.equal(outerChokeBundle.tile.midGameAwakened, true, 'Outermost choke awakens at 271s');
  assert.equal(
    room.isPointWalkable(chokeCx, chokeCz, 0.5),
    false,
    'Armed toll_boom closes center choke throat'
  );
  assert.equal(
    room.isPointWalkable(hero.x, hero.z, 0.55),
    true,
    'Hero overlapping choke throat is safely nudged clear when toll_boom auto-arms'
  );

  // Park hero far away so patrol wave never aggros onto hero
  hero.x = -500;
  hero.z = -500;
  r.enemies.clear();

  // Spawn frontier patrol wave while outermost hourglass_choke toll_boom is actively closed
  const spawned = r.spawnFrontierPatrolWave();
  assert.equal(spawned, true, 'spawnFrontierPatrolWave succeeds on armed outermost choke');
  for (let i = 0; i < 13; i++) r.update(0.1);

  const patrols = Array.from(r.enemies.values() as Iterable<any>).filter((e) => e.isPatrol);
  assert.ok(patrols.length >= 3, 'Patrol wave materializes all 3 patrol mobs');

  for (const p of patrols) {
    assert.equal(
      room.isPointWalkable(p.x, p.z, 0.45),
      true,
      `Patrol ${p.id} at (${p.x.toFixed(1)}, ${p.z.toFixed(1)}) must spawn strictly walkable outside armed toll_boom`
    );
  }

  const remainingRoute = (en: any): number => {
    const wps = en.patrolWaypoints as Array<{ x: number; z: number }>;
    const idx = en.patrolWaypointIndex ?? 0;
    let total = Math.hypot(wps[idx].x - en.x, wps[idx].z - en.z);
    for (let k = idx; k < wps.length - 1; k++) {
      total += Math.hypot(wps[k + 1].x - wps[k].x, wps[k + 1].z - wps[k].z);
    }
    return total;
  };

  const startDists = patrols.map((p) => remainingRoute(p));
  for (let i = 0; i < 30; i++) {
    for (const pl of r.players.values()) {
      (pl as any).state.x = -500;
      (pl as any).state.z = -500;
    }
    r.update(0.1);
  }
  for (let idx = 0; idx < patrols.length; idx++) {
    const endDist = remainingRoute(patrols[idx]);
    assert.ok(
      endDist < startDists[idx] - 4.0,
      `Patrol ${patrols[idx].id} must march inward >4u in 3s even with armed choke (${startDists[idx].toFixed(1)} -> ${endDist.toFixed(1)})`
    );
  }

  console.log('PASS 4: Armed Frontier Choke safely nudges overlapping heroes & spawns walkable patrols that march >4u inward.');
}

console.log('ALL PRO-15 TWIN-COPY & ACT 2 FRONTIER SHIFT TESTS PASSED!');
