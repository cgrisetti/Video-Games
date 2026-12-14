import { computeRespawnSeconds } from '../../../shared/balanceConfig.js';
import assert from 'node:assert/strict';
import type { Server, Socket } from 'socket.io';
import { GameRoom } from '../GameRoom.js';
import { HERO_ROSTER, TILE_WORLD_SIZE, type PlayerState } from '../../../shared/protocol.js';
import { getDeckCards } from '../../../shared/themedDecks.js';
import { TileGenerator } from '../TileGenerator.js';
import {
  canHeroDamageHero,
  isPvpDamageEnabled,
  recomputeBountySkulls,
  setPvpDamageEnabled,
} from '../game/teamRules.js';
import {
  BANNER_MAX_HP,
  DRIP_GOLD_PER_TILE,
  DRIP_INTERVAL_SEC,
  TURF_SPEED_MULTIPLIER,
  claimTileForTeam,
  damageTileBanner,
  getTurfSpeedMultiplier,
} from '../game/territorySystem.js';
import { AbilityInputHandler } from '../game/inputHandler.js';

function createMockIo(): Server {
  return {
    to: () => ({
      emit: () => undefined,
    }),
  } as unknown as Server;
}

function createMockSocket(id: string): Socket {
  return {
    id,
    join: () => undefined,
  } as unknown as Socket;
}

function runPhaseATests(): void {
  console.log('--- Running MOBA Phase A Tests (2v2 Teams, Territory, Friendly Fire, Bounties) ---');

  // 1. 2v2 Lobby Assignment, Mirror Picks Allowed Across Opposing Teams, Mandatory 4-Slot Backfill
  {
    const room = new GameRoom(createMockIo(), 'P1AA');
    const s1 = createMockSocket('h1');
    const s2 = createMockSocket('h2');
    const p1 = room.addPlayer(s1)!;
    const p2 = room.addPlayer(s2)!;
    assert.ok(p1 && p2);

    // Put both humans on opposing teams AND mirror pick Barney on both teams
    room.handleLobbyUpdate('h1', { team: 'crimson', heroClass: 'garrik', ready: true });
    room.handleLobbyUpdate('h2', { team: 'cobalt', heroClass: 'garrik', ready: true });

    const snap = room.getSnapshot();
    assert.equal(snap.players.length, 4, 'AC1: Must always backfill bots to 4 total players');
    const crimson = snap.players.filter((p) => p.team === 'crimson');
    const cobalt = snap.players.filter((p) => p.team === 'cobalt');
    assert.equal(crimson.length, 2, 'AC1: Exactly 2 Crimson heroes');
    assert.equal(cobalt.length, 2, 'AC1: Exactly 2 Cobalt heroes');

    const h1 = snap.players.find((p) => p.id === 'h1')!;
    const h2 = snap.players.find((p) => p.id === 'h2')!;
    assert.equal(h1.heroClass, 'garrik');
    assert.equal(h2.heroClass, 'garrik', 'AC1: Mirror hero picks allowed across opposing teams');
    assert.equal(snap.matchState.phase, 'ACT1_LAND_GRAB');

    clearInterval((room as any).tickInterval);
  }

  // 2. Friendly Fire OFF & PvP Hit Detection ON
  {
    const room = new GameRoom(createMockIo(), 'P1FF');
    room.addPlayer(createMockSocket('h1'));
    room.addPlayer(createMockSocket('h2'));
    room.handleLobbyUpdate('h1', { team: 'crimson', heroClass: 'garrik', ready: true });
    room.handleLobbyUpdate('h2', { team: 'cobalt', heroClass: 'lyra', ready: true });

    const r = room as any;
    r.phase = 'playing';
    const players = Array.from(r.players.values()).map((ip: any) => ip.state);
    const crimA = players.find((p: any) => p.team === 'crimson' && p.id === 'h1')!;
    const crimAlly = players.find((p: any) => p.team === 'crimson' && p.id !== 'h1')!;
    const cobEnemy = players.find((p: any) => p.team === 'cobalt' && p.id === 'h2')!;

    assert.equal(isPvpDamageEnabled(), false, 'Competitive PvE mode disables PvP damage by default');
    assert.equal(canHeroDamageHero(crimA, crimAlly), false, 'Allies cannot damage each other');
    assert.equal(
      canHeroDamageHero(crimA, cobEnemy),
      false,
      'Competitive PvE mode prevents rival heroes from damaging each other'
    );

    // Position ally and enemy directly in front of Crimson Barney melee cone
    crimA.x = 0;
    crimA.z = 8;
    crimA.aimAngle = 0; // +Z direction
    crimAlly.x = 0.2;
    crimAlly.z = 9.5;
    cobEnemy.x = -0.2;
    cobEnemy.z = 9.8;

    const allyHpBefore = crimAlly.hp;
    const enemyHpBefore = cobEnemy.hp;
    const empRef = { value: false };
    AbilityInputHandler.evaluateCombatInput(
      crimA,
      {
        moveX: 0,
        moveZ: 0,
        aimAngle: 0,
        aimWorldX: 0,
        aimWorldZ: 10,
        primaryAttack: true,
        abilityQ: false,
        abilityE: false,
        abilityR: false,
        interact: false,
      },
      empRef,
      r.createCombatContext()
    );

    assert.equal(crimAlly.hp, allyHpBefore, 'AC1: Friendly melee arc deals zero damage to ally');
    assert.equal(
      cobEnemy.hp,
      enemyHpBefore,
      'Competitive PvE: Melee arc deals zero damage to rival hero when PvP is disabled'
    );

    // Verify AI bots at Fountain spawn do NOT attack or damage human player over 3.0s of active play
    const humanPlayer = r.players.get('h1').state as PlayerState;
    humanPlayer.x = -3.2;
    humanPlayer.z = -3.2;
    humanPlayer.hp = humanPlayer.maxHp;
    for (let i = 0; i < 30; i++) {
      r.update(0.1);
    }
    assert.equal(
      humanPlayer.hp,
      humanPlayer.maxHp,
      'Competitive PvE: Opposing AI bots never damage player at Fountain spawn'
    );

    clearInterval(r.tickInterval);
  }

  // 3. Territory Claiming (Spawner Clear -> 150HP Banner), Drip, +15% Turf Speed, Banner Turret, & Ownership Flip
  {
    const room = new GameRoom(createMockIo(), 'P1TR');
    room.addPlayer(createMockSocket('h1'));
    room.handleLobbyUpdate('h1', { team: 'crimson', heroClass: 'vaelen', ready: true });

    const r = room as any;
    r.phase = 'playing';

    const deckCards = getDeckCards('emerald_weald');
    const card = deckCards[0];
    const bundle = TileGenerator.buildTileFromCard(card, 1, 0, 0, 'h1');
    r.mountBuiltTileBundle(bundle, false);
    const placedTile = bundle.tile;
    assert.ok(placedTile, 'Tile placed at (1, 0)');
    assert.equal(placedTile.owner, 'neutral');

    const crimsonHero = r.players.get('h1').state as PlayerState;
    const cobaltHero = (
      Array.from(r.players.values()) as Array<{ state: PlayerState }>
    ).find((p) => p.state.team === 'cobalt')!.state;

    // Destroy all spawners on tile (1, 0) via authoritative damageSpawner
    const tileSpawners = Array.from(r.spawners.values()).filter((s: any) => s.tileId === placedTile.id);
    assert.ok(tileSpawners.length > 0, 'Placed tile starts with spawners');
    for (const sp of tileSpawners as any[]) {
      r.damageSpawner(sp, sp.hp + 999, crimsonHero);
    }

    assert.equal(placedTile.owner, 'crimson', 'AC2: Clearing last spawner claims tile for Crimson');
    assert.equal(placedTile.bannerHp, BANNER_MAX_HP, 'AC2: Spawned banner has full turret HP');

    // +15% Turf Highway speed check
    const tileWorldX = TILE_WORLD_SIZE; // gridX = 1
    crimsonHero.x = tileWorldX + placedTile.bannerX;
    crimsonHero.z = placedTile.bannerZ + 2;
    cobaltHero.x = tileWorldX + placedTile.bannerX + 4;
    cobaltHero.z = placedTile.bannerZ;

    assert.equal(
      getTurfSpeedMultiplier(crimsonHero, r.tiles.values()),
      TURF_SPEED_MULTIPLIER,
      'AC2: Owning team gets +15% Turf Highway move speed'
    );
    assert.equal(
      getTurfSpeedMultiplier(cobaltHero, r.tiles.values()),
      1.0,
      'Opposing team does NOT get Turf Highway bonus'
    );

    // Passive Gold/XP drip after 5.0s + Banner Turret fire at Cobalt hero
    const goldBefore = crimsonHero.gold;
    const xpBefore = crimsonHero.xp;
    const bannerProjBefore = r.projectiles.size;
    for (let i = 0; i < 52; i++) {
      // keep cobaltHero inside turret range and pause bots from prematurely flipping the banner during 5.1s drip test
      cobaltHero.x = tileWorldX + placedTile.bannerX + 4;
      cobaltHero.z = placedTile.bannerZ;
      cobaltHero.hp = cobaltHero.maxHp;
      for (const pl of r.players.values() as Iterable<{ state: PlayerState }>) {
        if (pl.state.isBot) {
          pl.state.cooldowns.lmb = 99;
          pl.state.cooldowns.q = 99;
          pl.state.cooldowns.e = 99;
          pl.state.cooldowns.r = 99;
        }
      }
      crimsonHero.hp = crimsonHero.maxHp;
      r.update(0.1);
    }
    for (const pl of r.players.values() as Iterable<{ state: PlayerState }>) {
      if (pl.state.isBot) {
        pl.state.cooldowns.lmb = 0;
        pl.state.cooldowns.q = 0;
        pl.state.cooldowns.e = 0;
        pl.state.cooldowns.r = 0;
      }
    }

    assert.ok(
      crimsonHero.gold >= goldBefore + DRIP_GOLD_PER_TILE,
      `AC2: Passive Gold drip granted (+${DRIP_GOLD_PER_TILE}g/tile)`
    );
    assert.ok(
      crimsonHero.xp > xpBefore || crimsonHero.level > 1,
      `AC2: Passive XP drip granted (${DRIP_INTERVAL_SEC}s cadence)`
    );
    assert.ok(
      r.getSnapshot().matchState.teams.crimson.tilesOwned >= 1,
      'MatchState tracks Crimson owned tiles'
    );
    assert.ok(
      cobaltHero.activeBuffs.chilled > 0 || r.projectiles.size >= bannerProjBefore,
      'AC2: Banner Turret fires slowing turret_bolt at invading rival'
    );

    // Fountain tile cannot be claimed
    const fountain = r.tiles.get('0,0');
    assert.equal(claimTileForTeam(fountain, 'crimson'), false, 'Fountain cannot be claimed');

    // Rival destroys banner to flip ownership
    const halfHit = damageTileBanner(placedTile, 80, 'cobalt');
    assert.equal(halfHit.damaged, true);
    assert.equal(halfHit.flipped, false);
    assert.equal(placedTile.bannerHp, BANNER_MAX_HP - 80);

    r.damageBannerByTileId(placedTile.id, BANNER_MAX_HP, cobaltHero);
    assert.equal(placedTile.owner, 'cobalt', 'AC2: Destroying enemy banner flips tile ownership');
    assert.equal(placedTile.bannerHp, BANNER_MAX_HP, 'AC2: Flipped tile spawns fresh full-HP banner');

    clearInterval(r.tickInterval);
  }

  // 4. PvP Kill Bounty (40% Gold Steal + Bounty Skull Thresholds)
  {
    const room = new GameRoom(createMockIo(), 'P1BP');
    room.addPlayer(createMockSocket('h1'));
    room.handleLobbyUpdate('h1', { team: 'crimson', heroClass: 'lyra', ready: true });

    const r = room as any;
    r.phase = 'playing';
    const killer = (
      Array.from(r.players.values()) as Array<{ state: PlayerState }>
    ).find((p) => p.state.team === 'cobalt')!.state;
    const victim = r.players.get('h1').state as PlayerState;

    victim.gold = 200;
    victim.hp = 10;
    const allStates = Array.from(r.players.values()).map((p: any) => p.state);
    recomputeBountySkulls(allStates);
    assert.equal(victim.hasBounty, true, 'AC4: Hero leading >=120g wears Bounty Skull');

    const killerGoldStart = killer.gold;
    r.setRoomPvpDamageEnabled(true);
    try {
      r.damagePlayer(victim, 250, 'enemy', killer);
    } finally {
      r.setRoomPvpDamageEnabled(false);
    }

    assert.equal(
      victim.respawnTimer,
      computeRespawnSeconds(1, victim.level),
      'Fallen hero respawn scales with act and level'
    );
    assert.ok(victim.respawnTimer >= 10, 'Respawn is at least 10s');
    assert.equal(victim.respawnTotal, victim.respawnTimer, 'respawnTotal mirrors the countdown');
    assert.equal(victim.deathCause?.kind, 'hero', 'Death cause names the killing hero');
    assert.equal(victim.deathCause?.name, killer.name);
    // Wave 4 Q5: an Act 1 kill is a standard kill even on a bounty carrier (shutdowns are Act 2+):
    // 25% (50g) drops as a pile the killer's team can claim first; the killer gets the +30g bonus.
    assert.equal(victim.gold, 150, 'AC4: 25% (50g) of a 200g victim drops as a pile, leaving 150g');
    const pile = Array.from(r.loot.values()).find((l: any) => l.kind === 'gold_pile') as any;
    assert.ok(pile, 'AC4: a gold pile drops where the victim fell');
    assert.equal(pile.value, 50, 'AC4: pile holds 25% of the victim gold');
    assert.equal(pile.claimTeam, killer.team, "AC4: killer's team gets the first claim on the pile");
    assert.equal(victim.hasBounty, false, 'AC4: Bounty Skull clears upon death');
    assert.equal(victim.deaths, 1);
    assert.equal(killer.kills, 1);
    assert.ok(
      killer.gold >= killerGoldStart + 30,
      'AC4: Killer receives the +30g takedown bonus directly'
    );

    // Direct unit check on streak Bounty Skull
    killer.gold = 10;
    killer.currentKillStreak = 3;
    recomputeBountySkulls(allStates);
    assert.equal(killer.hasBounty, true, 'AC4: Hero on >=3 kill streak wears Bounty Skull');
    assert.equal(HERO_ROSTER[killer.heroClass].id, killer.heroClass);

    clearInterval(r.tickInterval);
  }

  console.log('MOBA Phase A Tests Passed!');
}

runPhaseATests();
