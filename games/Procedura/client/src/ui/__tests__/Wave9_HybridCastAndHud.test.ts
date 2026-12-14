import assert from 'node:assert/strict';
import { HERO_ROSTER, TILE_WORLD_SIZE, type TileData, type TileFeatureState } from '../../../../shared/protocol.js';
import {
  CAST_MODE_STORAGE_KEY,
  HybridCastController,
  resolveEffectiveCastMode,
  type StorageLike,
} from '../../input/CastModeController.js';
import {
  buildActionSlotViewModels,
  computeCooldownSweepRatio,
  formatEventCardKeycap,
} from '../actionBarSlots.js';
import { MAX_CAMERA_CURSOR_LEAD, computeBoundedCursorLead } from '../../scene/cameraCursorLead.js';
import { resolvePriorityInteractPrompt } from '../interactPrompt.js';

function createMemoryStorage(): StorageLike & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
  };
}

// =========================================================================
// 1. HybridCastController: defaults, localStorage override, hold/release/cancel, 100ms buffer
// =========================================================================
{
  const storage = createMemoryStorage();
  const ctrl = new HybridCastController(storage);
  assert.equal(ctrl.getPreference(), 'hybrid', 'Default cast mode preference is locked to hybrid');

  // Abuelo Flame Wall (W) is 'indicator' under hybrid
  const abueloWall = HERO_ROSTER.vaelen.abilities.w!;
  const pressWall = ctrl.beginSlotPress({
    slot: 'w',
    ability: abueloWall,
    cooldownRemaining: 0,
    unlocked: true,
    nowMs: 1000,
    source: 'rmb',
  });
  assert.equal(pressWall.action, 'aiming', 'Abuelo Flame Wall enters indicator aiming on press');
  assert.equal(ctrl.getAimingSlot(), 'w');

  // Release casts Flame Wall
  const releaseWall = ctrl.endSlotPress({
    slot: 'w',
    cooldownRemaining: 0,
    unlocked: true,
    nowMs: 1250,
  });
  assert.equal(releaseWall.action, 'cast', 'Releasing Abuelo Flame Wall triggers cast');
  assert.equal(releaseWall.triggerKey, 'KeyW');
  assert.equal(ctrl.getAimingSlot(), null);

  // Cancel indicator via Esc / opposite mouse button prevents cast on release
  ctrl.beginSlotPress({
    slot: 'w',
    ability: abueloWall,
    cooldownRemaining: 0,
    unlocked: true,
    nowMs: 2000,
    source: 'rmb',
  });
  assert.equal(ctrl.cancelAim(), true, 'cancelAim returns true when indicator was active');
  assert.equal(ctrl.getAimingSlot(), null);
  const afterCancel = ctrl.endSlotPress({
    slot: 'w',
    cooldownRemaining: 0,
    unlocked: true,
    nowMs: 2100,
  });
  assert.equal(afterCancel.action, 'none', 'Cancelled indicator must not cast on release');

  // Fungalina Vault Dash (W) is 'instant' under hybrid
  const lyraVault = HERO_ROSTER.lyra.abilities.w!;
  const pressVault = ctrl.beginSlotPress({
    slot: 'w',
    ability: lyraVault,
    cooldownRemaining: 0,
    unlocked: true,
    nowMs: 2500,
    source: 'rmb',
  });
  assert.equal(pressVault.action, 'cast', 'Fungalina Vault Dash fires instantly on press');
  assert.equal(pressVault.triggerKey, 'KeyW');

  // Skillbar click on indicator arms click-to-cast (mis-aim guard)
  const armMeteor = ctrl.beginSlotPress({
    slot: 'r',
    ability: HERO_ROSTER.vaelen.abilities.r,
    cooldownRemaining: 0,
    unlocked: true,
    nowMs: 3000,
    source: 'skillbar_click',
  });
  assert.equal(armMeteor.action, 'aiming');
  assert.equal(ctrl.isClickArmedIndicator(), true);
  const confirmMeteor = ctrl.confirmArmedIndicator(0, true, 3200);
  assert.equal(confirmMeteor?.action, 'cast');
  assert.equal(confirmMeteor?.triggerKey, 'KeyR');
  assert.equal(ctrl.isClickArmedIndicator(), false);

  // 100ms cooldown-tail input buffer
  const bufPress = ctrl.beginSlotPress({
    slot: 'q',
    ability: HERO_ROSTER.garrik.abilities.q,
    cooldownRemaining: 0.09,
    unlocked: true,
    nowMs: 4000,
    source: 'key',
    code: 'KeyQ',
  });
  assert.equal(bufPress.action, 'buffered', 'Press within 100ms cooldown tail buffers cleanly');
  assert.equal(ctrl.getBufferedSlot(4050), 'q');
  assert.equal(
    ctrl.consumeBufferedCast({ q: 0.08, w: 0, e: 0, r: 0 }, 4, 4, 4050),
    null,
    'Buffered cast waits until cooldown is ready'
  );
  assert.equal(
    ctrl.consumeBufferedCast({ q: 0.02, w: 0, e: 0, r: 0 }, 4, 4, 4085),
    'KeyQ',
    'Buffered cast fires immediately when cooldown clears within 100ms window'
  );
  assert.equal(ctrl.getBufferedSlot(4090), null, 'Buffer clears after firing');

  // Buffer expiry past 100ms
  ctrl.beginSlotPress({
    slot: 'q',
    ability: HERO_ROSTER.garrik.abilities.q,
    cooldownRemaining: 0.1,
    unlocked: true,
    nowMs: 5000,
    source: 'key',
  });
  assert.equal(
    ctrl.consumeBufferedCast({ q: 0, w: 0, e: 0, r: 0 }, 4, 4, 5120),
    null,
    'Buffered cast expires cleanly after 100ms'
  );

  // User override persisted in localStorage under 'procedura_cast_mode'
  ctrl.setPreference('instant');
  assert.equal(storage.getItem(CAST_MODE_STORAGE_KEY), 'instant');
  assert.equal(resolveEffectiveCastMode(abueloWall, 'instant'), 'instant');
  const ctrlReloaded = new HybridCastController(storage);
  assert.equal(ctrlReloaded.getPreference(), 'instant', 'Cast mode preference reloads from localStorage');
  assert.equal(ctrlReloaded.cyclePreference(), 'indicator');
  assert.equal(resolveEffectiveCastMode(lyraVault, 'indicator'), 'indicator');
  assert.equal(ctrlReloaded.cyclePreference(), 'hybrid');

  console.log('PASS 1: HybridCastController, localStorage override & 100ms input buffer');
}

// =========================================================================
// 2. Action-bar tooltips, cooldown sweeps & reconciled Event Card keycaps
// =========================================================================
{
  assert.equal(computeCooldownSweepRatio(0, 8), 0);
  assert.equal(computeCooldownSweepRatio(0.04, 8), 0, 'Ready epsilon yields 0 sweep');
  assert.equal(computeCooldownSweepRatio(4, 8), 0.5);
  assert.equal(computeCooldownSweepRatio(12, 8), 1, 'Sweep clamps to 1.0');

  const vms = buildActionSlotViewModels({
    abilities: HERO_ROSTER.vaelen.abilities,
    cooldowns: { lmb: 0, q: 3.0, w: 0, e: 0, r: 0 },
    level: 3, // R still locked at Lv.3
    ultUnlockLevel: 4,
    castModePreference: 'hybrid',
    aimingSlot: 'w',
    hoveredSlot: 'r',
    bufferedSlot: 'q',
  });

  assert.equal(vms.length, 5);
  const qVm = vms.find((v) => v.slot === 'q')!;
  assert.equal(qVm.cooldownSweepPct, 50, 'Cinder Nova 3s / 6s = 50% sweep');
  assert.equal(qVm.effectiveCastMode, 'instant');
  assert.equal(qVm.castModeShortBadge, 'INSTANT');
  assert.equal(qVm.isBuffered, true);
  assert.equal(qVm.tooltip?.castModeBadge, 'INSTANT');
  assert.equal(qVm.tooltip?.title, 'Cinder Nova');

  const wVm = vms.find((v) => v.slot === 'w')!;
  assert.equal(wVm.effectiveCastMode, 'indicator');
  assert.equal(wVm.castModeShortBadge, 'AIM');
  assert.equal(wVm.isAiming, true);
  assert.equal(wVm.tooltip?.castModeBadge, 'HOLD TO AIM');
  assert.equal(wVm.tooltip?.keycap, 'RMB');

  const rVm = vms.find((v) => v.slot === 'r')!;
  assert.equal(rVm.locked, true, 'Ultimate locked below Lv.4');
  assert.equal(rVm.cooldownSweepPct, 0, 'Locked slot does not show active cooldown sweep');
  assert.ok(rVm.tooltip?.lockedReason?.includes('Lv.4'), 'Locked tooltip includes Lv.4 unlock note');

  // Reconciled Event Card keycaps (G/H primary + 3/4 alternate)
  assert.deepEqual(formatEventCardKeycap(0), { primary: 'G', alt: '3', combined: 'G / 3' });
  assert.deepEqual(formatEventCardKeycap(1), { primary: 'H', alt: '4', combined: 'H / 4' });

  console.log('PASS 2: Action-bar tooltips, cooldown sweeps & Event Card keycaps');
}

// =========================================================================
// 3. Bounded cursor-lead camera (<= 2.2u, disabled during tile placement)
// =========================================================================
{
  const farLead = computeBoundedCursorLead(0, 0, 100, 0, true);
  assert.ok(
    Math.hypot(farLead.x, farLead.z) <= MAX_CAMERA_CURSOR_LEAD + 1e-6,
    `Cursor lead must be <= ${MAX_CAMERA_CURSOR_LEAD}u (got ${Math.hypot(farLead.x, farLead.z)})`
  );
  assert.ok(farLead.x > 2.1, 'Far cursor pulls camera smoothly up to max lead');

  const diagLead = computeBoundedCursorLead(10, -10, 110, 90, true);
  assert.ok(Math.hypot(diagLead.x, diagLead.z) <= MAX_CAMERA_CURSOR_LEAD + 1e-6);

  const deadzoneLead = computeBoundedCursorLead(5, 5, 6.0, 5.5, true);
  assert.deepEqual(deadzoneLead, { x: 0, z: 0 }, 'Near-hero cursor stays in deadzone');

  const placementLead = computeBoundedCursorLead(0, 0, 50, 50, false);
  assert.deepEqual(placementLead, { x: 0, z: 0 }, 'Cursor lead disabled during tile placement');

  console.log('PASS 3: Bounded cursor-lead camera');
}

// =========================================================================
// 4. Priority-resolved [F] world prompt (Waystone Chest > Landmark Shop > Set-Piece)
// =========================================================================
{
  const landmarkTile = {
    id: 't_landmark',
    gridX: 0,
    gridZ: 0,
    biome: 'forest',
    cardId: 'ew_ace_oak',
    name: 'Hollow Oak',
    exits: ['N', 'S', 'E', 'W'],
    rotation: 0,
    tier: 'landmark',
    midGameDynamic: 'war_forge_aura',
    collapseState: 'safe',
    owner: 'crimson',
    bannerHp: 1000,
    bannerMaxHp: 1000,
    chestId: 'c1',
    chestActive: true,
    chestOpened: false,
    chestLocked: false,
    chestX: 1,
    chestZ: 0,
    obstacles: [],
  } as unknown as TileData;

  const scoutBell: TileFeatureState = {
    id: 'feat_bell',
    tileId: 't_landmark',
    kind: 'scout_bell',
    x: 0.5,
    z: 0.5,
    radius: 1.6,
    fxX: 0.5,
    fxZ: 0.5,
    angle: 0,
    obstacleId: null,
    phase: 'ready',
    timer: 0,
    hp: 0,
    maxHp: 0,
  };

  const hero = {
    id: 'p1',
    x: 0,
    z: 0,
    team: 'crimson' as const,
    pendingDraft: null,
    isPlacingTile: false,
    respawnTimer: 0,
    extracted: false,
  };

  // All 3 in range -> Waystone Chest wins
  const p1 = resolvePriorityInteractPrompt({
    player: hero,
    tiles: [landmarkTile],
    tileFeatures: [scoutBell],
  });
  assert.equal(p1?.kind, 'waystone_chest', 'Waystone Chest takes highest [F] priority');

  // Chest opened -> Landmark Shop beats Set-Piece
  const chestOpenedTile: TileData = { ...landmarkTile, chestOpened: true };
  const p2 = resolvePriorityInteractPrompt({
    player: hero,
    tiles: [chestOpenedTile],
    tileFeatures: [scoutBell],
  });
  assert.equal(p2?.kind, 'landmark_shop', 'Landmark Shop takes second [F] priority over Set-Piece');

  // No chest & tile unowned (shop closed) -> Set-Piece shows [F]
  const neutralTile: TileData = { ...chestOpenedTile, owner: 'neutral' };
  const p3 = resolvePriorityInteractPrompt({
    player: hero,
    tiles: [neutralTile],
    tileFeatures: [scoutBell],
  });
  assert.equal(p3?.kind, 'set_piece', 'Interactive Set-Piece shows [F] when no chest/shop takes precedence');
  assert.equal(p3?.label, 'Ring Scout Bell');

  // Placing tile suppresses all prompts
  const p4 = resolvePriorityInteractPrompt({
    player: { ...hero, isPlacingTile: true },
    tiles: [landmarkTile],
    tileFeatures: [scoutBell],
  });
  assert.equal(p4, null, 'Placing tile hides [F] prompt');

  // Verify tile coordinate scaling matches TILE_WORLD_SIZE
  const farChestTile: TileData = {
    ...landmarkTile,
    gridX: 1,
    gridZ: 0,
    chestX: 0,
    chestZ: 0,
  };
  const p5 = resolvePriorityInteractPrompt({
    player: { ...hero, x: TILE_WORLD_SIZE - 2, z: 0 },
    tiles: [farChestTile],
    tileFeatures: [],
  });
  assert.equal(p5?.kind, 'waystone_chest', 'Chest distance uses TILE_WORLD_SIZE grid offset');

  console.log('PASS 4: Priority-resolved [F] world prompt');
}

console.log('ALL Wave9_HybridCastAndHud client tests PASSED');
