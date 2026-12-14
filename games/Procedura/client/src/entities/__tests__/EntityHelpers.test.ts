import assert from 'node:assert/strict';
import {
  CLAIM_RING_COLOR,
  claimRingColor,
  isClaimActive,
} from '../lootClaim.js';
import {
  clampAimTarget,
  resolveAimPreviewSpec,
} from '../HeroAimPreview.js';

// 1. lootClaim pure helpers (PvP gold-pile exclusive claim window)
{
  assert.equal(isClaimActive({ claimTeam: 'crimson', claimUntilSec: 120 }, 119.9), true);
  assert.equal(isClaimActive({ claimTeam: 'crimson', claimUntilSec: 120 }, 120.0), false);
  assert.equal(isClaimActive({ claimTeam: 'cobalt', claimUntilSec: 45 }, 60), false);
  assert.equal(isClaimActive({ claimTeam: undefined, claimUntilSec: 120 }, 10), false);
  assert.equal(isClaimActive({ claimTeam: 'crimson', claimUntilSec: undefined }, 10), false);
  assert.equal(isClaimActive({ claimTeam: 'crimson', claimUntilSec: 120 }, undefined), false);

  assert.equal(
    claimRingColor({ claimTeam: 'crimson', claimUntilSec: 50 }, 25),
    CLAIM_RING_COLOR.crimson
  );
  assert.equal(
    claimRingColor({ claimTeam: 'cobalt', claimUntilSec: 50 }, 25),
    CLAIM_RING_COLOR.cobalt
  );
  assert.equal(claimRingColor({ claimTeam: 'cobalt', claimUntilSec: 50 }, 50), null);
}

// 2. HeroAimPreview clampAimTarget
{
  // Within maxRange: keeps target coordinates
  const near = clampAimTarget(10, 20, 13, 24, 0, 10);
  assert.equal(near.x, 13);
  assert.equal(near.z, 24);

  // Beyond maxRange: clamps radially to maxRange
  const far = clampAimTarget(0, 0, 30, 40, 0, 10);
  assert.ok(Math.abs(far.x - 6) < 1e-6);
  assert.ok(Math.abs(far.z - 8) < 1e-6);

  // Zero-distance cursor falls back along aimAngle (capped by maxRange)
  const fallback = clampAimTarget(5, 5, 5, 5, Math.PI / 2, 3);
  assert.ok(Math.abs(fallback.x - 8) < 1e-6);
  assert.ok(Math.abs(fallback.z - 5) < 1e-6);

  // Non-positive maxRange snaps to player origin
  const zeroRange = clampAimTarget(4, -7, 20, 20, 0, 0);
  assert.deepEqual(zeroRange, { x: 4, z: -7 });
}

// 3. HeroAimPreview resolveAimPreviewSpec + skill-tree geometry modifiers
{
  const garrikBase = resolveAimPreviewSpec({ heroClass: 'garrik', skillNodes: [] }, 'lmb');
  const garrikWide = resolveAimPreviewSpec(
    { heroClass: 'garrik', skillNodes: ['garrik_B1b'] },
    'lmb'
  );
  assert.equal(garrikBase.shape, 'cone');
  assert.equal(garrikBase.arcDegrees, 115);
  assert.equal(garrikWide.arcDegrees, 140);

  const garrikW = resolveAimPreviewSpec({ heroClass: 'garrik', skillNodes: [] }, 'w');
  assert.equal(garrikW.arcDegrees, 180);

  const vaelenWall = resolveAimPreviewSpec({ heroClass: 'vaelen', skillNodes: [] }, 'w');
  assert.equal(vaelenWall.shape, 'wall');
  assert.equal(vaelenWall.wallLength, 6.0);
  assert.equal(vaelenWall.showCursorReticle, true);

  const bedpaniaW = resolveAimPreviewSpec({ heroClass: 'bedpania', skillNodes: [] }, 'w');
  assert.equal(bedpaniaW.radius, 3.2);

  const bedpaniaE = resolveAimPreviewSpec({ heroClass: 'bedpania', skillNodes: [] }, 'e');
  assert.equal(bedpaniaE.arcDegrees, 110);
}

console.log('[EntityHelpers.test] PASS (lootClaim + HeroAimPreview invariants verified)');
