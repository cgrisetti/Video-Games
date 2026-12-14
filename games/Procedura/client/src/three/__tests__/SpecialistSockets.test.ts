import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  MIXAMO_GEAR_BONES,
  SPECIALIST_SOCKET_BUILDERS,
  createEnemyGearAttachment,
} from '../EnemyGearSockets.js';
import { EnemyMesh } from '../../entities/DungeonEntities.js';
import {
  NarratorQueue,
  buildSubtitleOnlyCue,
} from '../../audio/NarratorQueue.js';
import { SoundEffects } from '../../audio/SoundEffects.js';
import {
  ContraptionAudioTracker,
  computeContraptionAttenuation,
  type ContraptionSfxSink,
} from '../../audio/ContraptionAudioTracker.js';
import { formatPlaceArrivalBanner } from '../../ui/PlaceArrivalBanner.js';
import {
  SPECIAL_ENEMY_IDS,
  SPECIAL_ENEMY_SPECS,
} from '../../../../shared/decks/specialEnemies.js';
import type {
  EnemyState,
  PlayerState,
  SpecialEnemyId,
  TileData,
  TileFeatureState,
} from '../../../../shared/protocol.js';
import type { NarratorCuePacket } from '../../../../shared/narratorTypes.js';

/**
 * Wave B Stage 2 client unit tests:
 * 1. All 5 SPECIALIST_SOCKET_BUILDERS build expected Mixamo bone sockets & dispose cleanly.
 * 2. EnemyMesh wires `specialistId`, `specialistTitle`, and brass nameplate cleanly and disposes.
 * 3. NarratorQueue handles `subtitleOnly: true` `tile_discovery` and `specialist_gag` cues cleanly with zero audio files/fetches.
 * 4. Contraption SFX methods guard cleanly when AudioContext is absent or suspended.
 * 5. ContraptionAudioTracker fires distance-attenuated SFX on `(phase, flags, timer, hp)` transitions and highlight stings.
 * 6. PlaceArrivalBanner formats Line 1 & Line 2 cleanly from tile metadata and falls back to `getCardPlacecraftSummary`.
 *
 * Run: npx tsx client/src/three/__tests__/SpecialistSockets.test.ts
 */

// ---------------------------------------------------------------------------
// 1. All 5 SPECIALIST_SOCKET_BUILDERS build and dispose cleanly
// ---------------------------------------------------------------------------
const EXPECTED_BONES_BY_SPECIALIST: Record<SpecialEnemyId, readonly string[]> = {
  toll_keeper: [MIXAMO_GEAR_BONES.HEAD, MIXAMO_GEAR_BONES.RIGHT_HAND, MIXAMO_GEAR_BONES.SPINE2],
  vault_bailiff: [MIXAMO_GEAR_BONES.HEAD, MIXAMO_GEAR_BONES.LEFT_ARM, MIXAMO_GEAR_BONES.RIGHT_HAND],
  gamekeeper: [MIXAMO_GEAR_BONES.HEAD, MIXAMO_GEAR_BONES.SPINE2, MIXAMO_GEAR_BONES.RIGHT_HAND],
  safety_sapper: [MIXAMO_GEAR_BONES.HEAD, MIXAMO_GEAR_BONES.SPINE2, MIXAMO_GEAR_BONES.RIGHT_HAND],
  traffic_warden: [MIXAMO_GEAR_BONES.HEAD, MIXAMO_GEAR_BONES.RIGHT_HAND, MIXAMO_GEAR_BONES.SPINE2],
};

for (const id of SPECIAL_ENEMY_IDS) {
  const builder = SPECIALIST_SOCKET_BUILDERS[id];
  assert.equal(typeof builder, 'function', `Missing SPECIALIST_SOCKET_BUILDERS.${id}`);

  const attachment = builder(2);
  assert.equal(attachment.specialistId, id);
  assert.equal(attachment.tier, 2);
  assert.equal(attachment.isDisposed(), false);

  const mountedBones = new Set(attachment.sockets.map((s) => s.boneName));
  for (const expectedBone of EXPECTED_BONES_BY_SPECIALIST[id]) {
    assert.ok(
      mountedBones.has(expectedBone),
      `Specialist ${id} should mount props on ${expectedBone}`
    );
  }

  // Verify all meshes use painterly PBR MeshStandardMaterial (no MeshBasicMaterial stand-ins)
  let meshCount = 0;
  const parentRig = new THREE.Group();
  for (const sock of attachment.sockets) {
    parentRig.add(sock.group);
    sock.group.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.isMesh) {
        meshCount += 1;
        assert.ok(
          (m.material as THREE.MeshStandardMaterial).isMeshStandardMaterial,
          `Specialist ${id} mesh ${m.name} must use MeshStandardMaterial`
        );
      }
    });
  }
  assert.ok(meshCount >= 8, `Specialist ${id} should have rich multi-mesh props (got ${meshCount})`);

  // Verify clean detach & idempotent dispose
  attachment.dispose();
  assert.equal(attachment.isDisposed(), true);
  assert.equal(parentRig.children.length, 0, `Specialist ${id} dispose must detach socket groups`);
  assert.doesNotThrow(() => attachment.dispose(), `Specialist ${id} double dispose must be safe`);

  // Verify createEnemyGearAttachment integrates specialist sockets cleanly
  const spec = SPECIAL_ENEMY_SPECS[id];
  const combined = createEnemyGearAttachment(spec.baseKind, 'emerald_weald', 2, false, null, id);
  assert.equal(combined.specialistId, id);
  assert.equal(combined.isDisposed(), false);
  combined.dispose();
  assert.equal(combined.isDisposed(), true);
}

// ---------------------------------------------------------------------------
// 2. EnemyMesh wires specialistId, specialistTitle, nameplate & disposes cleanly
// ---------------------------------------------------------------------------
{
  const specialistEnemy: EnemyState = {
    id: 'enemy_spec_01',
    kind: 'orc',
    name: 'Toll-Clerk Pudge',
    role: 'melee',
    x: 10,
    z: 12,
    aimAngle: 0,
    hp: 320,
    maxHp: 320,
    scale: 1.35,
    state: 'idle',
    tier: 2,
    deckId: 'emerald_weald',
    specialistId: 'toll_keeper',
    specialistTitle: 'Bridge Maintenance Collector',
  };

  const mesh = new EnemyMesh(specialistEnemy, 'emerald_weald');
  assert.equal(mesh.specialistId, 'toll_keeper');
  assert.equal(mesh.specialistTitle, 'Bridge Maintenance Collector');
  assert.equal(mesh.displayName, 'Toll-Clerk Pudge');
  assert.equal(mesh.root.userData.specialistId, 'toll_keeper');
  assert.equal(mesh.root.userData.specialistTitle, 'Bridge Maintenance Collector');

  const specialistPlate = mesh.root.getObjectByName('SpecialistNameplate');
  assert.ok(specialistPlate, 'Specialist enemy should mount a dedicated SpecialistNameplate');

  mesh.sync(specialistEnemy, 0.016);
  mesh.dispose();
}

// ---------------------------------------------------------------------------
// 3. NarratorQueue handles subtitleOnly tile_discovery & specialist_gag with zero audio fetches
// ---------------------------------------------------------------------------
{
  // Empty manifest (simulates pre-baked audio not yet generated for Wave B cues)
  const queue = new NarratorQueue([]);

  const discoveryPkt: NarratorCuePacket = {
    category: 'tile_discovery',
    priority: 'flavor',
    scope: 'player',
    cardId: 'emerald_weald_06_a',
    subtitleOnly: true,
    timestamp: 42,
  };

  const compiled = buildSubtitleOnlyCue(discoveryPkt);
  assert.ok(compiled, 'buildSubtitleOnlyCue should resolve emerald_weald_06 discovery script');
  assert.equal(compiled.turns.length, 2, 'Alistair + Cecil two-turn discovery banter');
  assert.equal(compiled.turns[0].speaker, 'straight');
  assert.equal(compiled.turns[1].speaker, 'chaos');
  assert.equal(compiled.turns[1].gapMs, -120, 'Preserves Cecil -120ms cut-in');
  for (const t of compiled.turns) {
    assert.equal(t.audioFile, '', 'subtitleOnly cue must have empty audioFile (zero audio fetches)');
  }

  assert.deepEqual(queue.canAccept(discoveryPkt, 10_000), { ok: true });
  const decision = queue.offer(discoveryPkt, 10_000);
  assert.equal(decision.action, 'play');
  if (decision.action === 'play') {
    assert.equal(decision.cue.category, 'tile_discovery');
    assert.ok(decision.cue.turns.every((t) => t.audioFile === ''));
  }

  // Re-entering the same card archetype (even another copy _b) is deduped for the match
  queue.complete(16_000);
  const dupDecision = queue.offer(
    { ...discoveryPkt, cardId: 'emerald_weald_06_b' },
    90_000
  );
  assert.deepEqual(dupDecision, { action: 'drop', reason: 'cooldown' });

  // Custom-turn specialist_gag subtitle-only packet works with zero audio files
  const gagPkt: NarratorCuePacket = {
    category: 'specialist_gag',
    priority: 'flavor',
    scope: 'player',
    cardId: 'emerald_weald_07',
    subtitleOnly: true,
    customTurns: [
      { speaker: 'chaos', text: 'Bailiff Barrel-Gut just slammed the vault grate on their toes!' },
    ],
    timestamp: 100,
  };
  const gagDecision = queue.offer(gagPkt, 100_000);
  assert.equal(gagDecision.action, 'play');
  if (gagDecision.action === 'play') {
    assert.equal(gagDecision.cue.turns.length, 1);
    assert.equal(gagDecision.cue.turns[0].audioFile, '');
  }
}

// ---------------------------------------------------------------------------
// 4. Contraption SFX methods guard cleanly when AudioContext is absent or suspended
// ---------------------------------------------------------------------------
{
  // 4a. Headless Node environment (window is undefined -> AudioContext absent)
  assert.doesNotThrow(() => {
    SoundEffects.playTollBoomClang();
    SoundEffects.playContraptionBellDing();
    SoundEffects.playBoilerKettleWhistle();
    SoundEffects.playSteamVentHiss();
    SoundEffects.playChuteLaunchWhoosh();
    SoundEffects.playBarricadeSmash();
    SoundEffects.playWeathervaneCreak();
    SoundEffects.playContraptionHighlightSting();
  });

  // 4b. Suspended AudioContext environment: must guard cleanly without creating oscillators
  let oscillatorCreated = false;
  let resumeCalled = 0;
  class SuspendedAudioContext {
    public state = 'suspended';
    public currentTime = 0;
    public sampleRate = 44100;
    public destination = {};
    public createDynamicsCompressor() {
      return {
        threshold: { setValueAtTime() {} },
        knee: { setValueAtTime() {} },
        ratio: { setValueAtTime() {} },
        attack: { setValueAtTime() {} },
        release: { setValueAtTime() {} },
        connect() {},
      };
    }
    public createGain() {
      return {
        gain: {
          value: 1,
          setValueAtTime() {},
          linearRampToValueAtTime() {},
          cancelScheduledValues() {},
        },
        connect() {},
      };
    }
    public createOscillator() {
      oscillatorCreated = true;
      throw new Error('Should not schedule oscillators on suspended AudioContext');
    }
    public resume() {
      resumeCalled += 1;
      return Promise.resolve();
    }
  }

  const prevWindow = (globalThis as { window?: unknown }).window;
  try {
    (globalThis as { window?: unknown }).window = {
      AudioContext: SuspendedAudioContext,
    };
    SoundEffects.playTollBoomClang(0.8);
    SoundEffects.playContraptionBellDing(0.8);
    SoundEffects.playBoilerKettleWhistle(0.8);
    SoundEffects.playSteamVentHiss(0.8);
    SoundEffects.playChuteLaunchWhoosh(0.8);
    SoundEffects.playBarricadeSmash(0.8);
    SoundEffects.playWeathervaneCreak(0.8);
    SoundEffects.playContraptionHighlightSting(0.8);
    assert.equal(oscillatorCreated, false, 'Must not schedule audio while AudioContext is suspended');
    assert.ok(resumeCalled >= 1, 'Attempts gentle AudioContext resume when suspended');
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  }
}

// ---------------------------------------------------------------------------
// 5. ContraptionAudioTracker phase/flags transitions & distance attenuation
// ---------------------------------------------------------------------------
{
  const calls: Array<{ fn: string; vol: number }> = [];
  const sink: ContraptionSfxSink = {
    playTollBoomClang: (v = 1) => calls.push({ fn: 'tollBoom', vol: v }),
    playContraptionBellDing: (v = 1) => calls.push({ fn: 'bellDing', vol: v }),
    playBoilerKettleWhistle: (v = 1) => calls.push({ fn: 'kettleWhistle', vol: v }),
    playSteamVentHiss: (v = 1) => calls.push({ fn: 'steamHiss', vol: v }),
    playChuteLaunchWhoosh: (v = 1) => calls.push({ fn: 'chuteWhoosh', vol: v }),
    playBarricadeSmash: (v = 1) => calls.push({ fn: 'barricadeSmash', vol: v }),
    playWeathervaneCreak: (v = 1) => calls.push({ fn: 'vaneCreak', vol: v }),
    playContraptionHighlightSting: (v = 1) => calls.push({ fn: 'highlightSting', vol: v }),
  };

  assert.equal(computeContraptionAttenuation(0, 0, { x: 5, z: 0 }), 1);
  assert.equal(computeContraptionAttenuation(100, 0, { x: 0, z: 0 }), 0);

  const tracker = new ContraptionAudioTracker(sink);
  const localHero = {
    id: 'p1',
    team: 'crimson',
    x: 0,
    z: 0,
    respawnTimer: 0,
    extracted: false,
  } as PlayerState;
  const enemyHero = {
    id: 'p2',
    team: 'cobalt',
    x: 4,
    z: 0,
    respawnTimer: 0,
    extracted: false,
  } as PlayerState;

  const mkFeat = (
    id: string,
    kind: TileFeatureState['kind'],
    x: number,
    phase: TileFeatureState['phase'] = 'ready',
    extra: Partial<TileFeatureState> = {}
  ): TileFeatureState => ({
    id,
    tileId: 't1',
    kind,
    x,
    z: 0,
    radius: 3,
    hp: 180,
    maxHp: 180,
    phase,
    timer: 0,
    fxX: x,
    fxZ: 0,
    angle: 0,
    obstacleId: null,
    flags: 0,
    ...extra,
  });

  // Baseline sync must not fire any SFX
  tracker.sync(
    {
      players: [localHero, enemyHero],
      tileFeatures: [
        mkFeat('f_boom', 'choke_switch', 3),
        mkFeat('f_bell', 'scout_bell', 5),
        mkFeat('f_boiler', 'rhythmic_hazard', 6, 'ready', { timer: 3.0 }),
        mkFeat('f_chute', 'terrain_gizmo', 4),
        mkFeat('f_barricade', 'destructible_barricade', 4),
        mkFeat('f_vane', 'directional_vane', 4),
        mkFeat('f_far', 'choke_switch', 90), // off-screen -> silent
      ],
    },
    localHero
  );
  assert.equal(calls.length, 0, 'Initial baseline sync must stay silent');

  // Trigger transitions across all contraption kinds
  tracker.sync(
    {
      players: [localHero, enemyHero],
      tileFeatures: [
        mkFeat('f_boom', 'choke_switch', 3, 'active', { flags: 1 }),
        mkFeat('f_bell', 'scout_bell', 5, 'active'),
        mkFeat('f_boiler', 'rhythmic_hazard', 6, 'ready', { timer: 0.9, flags: 2 }),
        mkFeat('f_chute', 'terrain_gizmo', 4, 'active'),
        mkFeat('f_barricade', 'destructible_barricade', 4, 'spent', { hp: 0 }),
        mkFeat('f_vane', 'directional_vane', 4, 'ready', { flags: 1 }),
        mkFeat('f_far', 'choke_switch', 90, 'active', { flags: 1 }),
      ],
    },
    localHero
  );

  const fnNames = calls.map((c) => c.fn);
  assert.ok(fnNames.includes('tollBoom'), 'choke_switch fires tollBoom');
  assert.ok(fnNames.includes('bellDing'), 'scout_bell fires bellDing');
  assert.ok(fnNames.includes('kettleWhistle'), 'rhythmic_hazard warning fires kettleWhistle');
  assert.ok(fnNames.includes('chuteWhoosh'), 'terrain_gizmo fires chuteWhoosh');
  assert.ok(fnNames.includes('barricadeSmash'), 'destructible_barricade fires barricadeSmash');
  assert.ok(fnNames.includes('vaneCreak'), 'directional_vane flip fires vaneCreak');
  assert.ok(fnNames.includes('highlightSting'), 'trapping/flushing nearby enemy fires highlightSting');
  assert.equal(
    calls.filter((c) => c.fn === 'tollBoom').length,
    1,
    'Off-screen choke_switch at x=90 must remain silent'
  );

  // Boiler erupts -> steamHiss
  calls.length = 0;
  tracker.sync(
    {
      players: [localHero, enemyHero],
      tileFeatures: [mkFeat('f_boiler', 'rhythmic_hazard', 6, 'active', { timer: 1.0, flags: 0 })],
    },
    localHero
  );
  assert.deepEqual(
    calls.map((c) => c.fn),
    ['steamHiss']
  );

  // Regression: idle countdown (timer=0.5, flags=0) and damper flip (flags=1) must NOT fire kettleWhistle
  calls.length = 0;
  tracker.sync(
    {
      players: [localHero, enemyHero],
      tileFeatures: [mkFeat('f_boiler', 'rhythmic_hazard', 6, 'ready', { timer: 0.5, flags: 0 })],
    },
    localHero
  );
  tracker.sync(
    {
      players: [localHero, enemyHero],
      tileFeatures: [
        mkFeat('f_boiler', 'rhythmic_hazard', 6, 'ready', {
          timer: 0.4,
          flags: 1,
          fxX: -0.5,
          fxZ: 0,
        }),
      ],
    },
    localHero
  );
  assert.deepEqual(
    calls.map((c) => c.fn),
    [],
    'idle countdown (timer=0.5, flags=0) and chimney_damper flip (flags=1) must NOT fire kettleWhistle'
  );

  // Entering warning while flipped (flags=3) fires kettleWhistle once, and damper toggle mid-warning does not re-fire
  tracker.sync(
    {
      players: [localHero, enemyHero],
      tileFeatures: [
        mkFeat('f_boiler', 'rhythmic_hazard', 41, 'ready', {
          timer: 1.0,
          flags: 3,
          fxX: 34.5, // base x=41 is beyond max dist (38u), flipped fxX=34.5 is within audible range
          fxZ: 0,
        }),
      ],
    },
    localHero
  );
  tracker.sync(
    {
      players: [localHero, enemyHero],
      tileFeatures: [
        mkFeat('f_boiler', 'rhythmic_hazard', 41, 'ready', {
          timer: 0.5,
          flags: 2, // damper flipped back mid-warning; bit 1 stays set
          fxX: 34.5,
          fxZ: 0,
        }),
      ],
    },
    localHero
  );
  assert.equal(calls.length, 1, 'warning rising edge fires kettleWhistle exactly once');
  assert.equal(calls[0].fn, 'kettleWhistle');
  assert.ok(
    Math.abs(calls[0].vol - computeContraptionAttenuation(34.5, 0, localHero)) < 1e-6,
    'kettleWhistle attenuation must use active vent coords (fxX, fxZ)'
  );

  // Erupting on shifted lane also attenuates using active vent coords (fxX, fxZ)
  calls.length = 0;
  tracker.sync(
    {
      players: [localHero, enemyHero],
      tileFeatures: [
        mkFeat('f_boiler', 'rhythmic_hazard', 41, 'active', {
          timer: 1.0,
          flags: 1,
          fxX: 34.5,
          fxZ: 0,
        }),
      ],
    },
    localHero
  );
  assert.equal(calls.length, 1, 'erupting on flipped lane fires steamHiss');
  assert.equal(calls[0].fn, 'steamHiss');
  assert.ok(
    Math.abs(calls[0].vol - computeContraptionAttenuation(34.5, 0, localHero)) < 1e-6,
    'steamHiss attenuation must use active vent coords (fxX, fxZ)'
  );
}

// ---------------------------------------------------------------------------
// 6. PlaceArrivalBanner 2-line formatter (explicit fields + getCardPlacecraftSummary fallback)
// ---------------------------------------------------------------------------
{
  const tileFallback: TileData = {
    id: 'tile_ew06',
    cardId: 'emerald_weald_06_a',
    archetypeId: 'emerald_weald_06',
    cardNumber: 6,
    gridX: 1,
    gridZ: 0,
    biome: 'whispering_forest',
    name: "Grommak's Toll-Plank Crossing",
    tier: 'frontier',
    dangerTier: 2,
    midGameDynamic: 'none',
    midGameLabel: '',
    lateGameDynamic: 'none',
    lateGameLabel: '',
    strategicTag: 'Bridge Choke',
    lore: '',
    sightlines: '',
    mobDensity: 'Moderate',
    exits: ['N', 'S'],
    edgeFeatures: {
      N: 'forest_canopy',
      E: 'rocky_outcrop',
      S: 'forest_canopy',
      W: 'rocky_outcrop',
    },
    rotation: 0,
    obstacles: [],
    chestId: null,
    chestX: 0,
    chestZ: 0,
    chestOpened: false,
    discoveredBy: null,
    placedAt: 0,
    owner: 'neutral',
    bannerHp: 100,
    bannerMaxHp: 100,
    turretCooldown: 0,
    bannerX: 0,
    bannerZ: 0,
    collapseState: 'safe',
  };

  const formatted = formatPlaceArrivalBanner(tileFallback, 'emerald_weald');
  assert.ok(formatted, 'Should format playable tile with dangerTier');
  assert.equal(formatted.tierNumeral, 'II');
  assert.equal(formatted.placeName, "Grommak's Toll-Plank Crossing");
  assert.equal(formatted.subtitleLine, 'Choke · Striped Toll-Boom · Toll-Clerk Pudge');

  // Explicit tile.specialSpotLabel / tile.specialistLabel take precedence
  const formattedExplicit = formatPlaceArrivalBanner(
    {
      ...tileFallback,
      specialSpotLabel: 'Custom Toll-Gate',
      specialistLabel: 'Clerk Extraordinaire',
    },
    'emerald_weald'
  );
  assert.equal(
    formattedExplicit?.subtitleLine,
    'Choke · Custom Toll-Gate · Clerk Extraordinaire'
  );
}

console.log('SpecialistSockets + Wave B Audio/UI tests passed');
