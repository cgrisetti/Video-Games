import assert from 'node:assert/strict';
import * as THREE from 'three';
import { type DeckThemeId } from '../../../../shared/protocol.js';
import { expandDeckToShoe } from '../../../../shared/themedDecks.js';
import { TileGenerator } from '../../../../server/src/TileGenerator.js';
import { setMatchDeckId } from '../../art/GroundSurfaces.js';
import { FountainTileBuilder } from '../FountainTileBuilder.js';

const ALL_DECKS: readonly DeckThemeId[] = [
  'emerald_weald',
  'ironpeak_delve',
  'frostpeak_spire',
  'sunken_empire',
];

function installHeadlessCanvasShim(): () => void {
  const g = globalThis as Record<string, unknown>;
  const hadDoc = 'document' in g;
  const prevDoc = g.document;
  if (!hadDoc) {
    const noopGrad = { addColorStop: () => {} };
    const ctxProxy = new Proxy(
      {
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 1,
        globalAlpha: 1,
        font: '',
        textAlign: 'left',
        textBaseline: 'alphabetic',
        createImageData: (w: number, h: number) => ({
          width: w,
          height: h,
          data: new Uint8ClampedArray(w * h * 4),
        }),
        createRadialGradient: () => noopGrad,
        createLinearGradient: () => noopGrad,
      },
      {
        get(target, prop) {
          if (prop in target) return (target as Record<string | symbol, unknown>)[prop];
          return () => {};
        },
      }
    );
    g.document = {
      createElement: () => ({
        width: 256,
        height: 256,
        getContext: () => ctxProxy,
      }),
    };
  }
  return () => {
    if (!hadDoc) delete g.document;
    else g.document = prevDoc;
  };
}

function findObjectByName(root: THREE.Object3D, name: string): THREE.Object3D | null {
  if (root.name === name) return root;
  for (const child of root.children) {
    const found = findObjectByName(child, name);
    if (found) return found;
  }
  return null;
}

const restoreDoc = installHeadlessCanvasShim();

try {
  console.log('=== Running PRO-15 Client Verification: Twin-Copy (_b) Centrepiece Silhouette & Dressing ===');

  let checkedPairs = 0;

  for (const deckId of ALL_DECKS) {
    setMatchDeckId(deckId);
    const shoe = expandDeckToShoe(deckId);
    const twinAs = shoe.filter((c) => c.id.endsWith('_a'));
    assert.equal(twinAs.length, 6, `${deckId}: expected 6 _a twin cards`);

    for (const cardA of twinAs) {
      const cardB = shoe.find((c) => c.id === cardA.id.replace(/_a$/, '_b'))!;
      assert.ok(cardB, `${deckId}: missing twin _b for ${cardA.id}`);

      const bundleA = TileGenerator.buildTileFromCard(cardA, 1, 0, 0, 'test_player');
      const bundleB = TileGenerator.buildTileFromCard(cardB, 1, 0, 0, 'test_player');

      const builtA = FountainTileBuilder.build(bundleA.tile, {}, deckId);
      const builtB = FountainTileBuilder.build(bundleB.tile, {}, deckId);

      const dressingA = findObjectByName(builtA.root, 'twin_b_centrepiece_dressing');
      const dressingB = findObjectByName(builtB.root, 'twin_b_centrepiece_dressing');

      assert.equal(dressingA, null, `${cardA.id}: _a must NOT attach _b twin centrepiece dressing`);
      assert.ok(dressingB, `${cardB.id}: _b MUST attach distinct twin_b_centrepiece_dressing`);
      assert.equal(dressingB.userData.twinVariant, 'b');
      assert.equal(dressingB.userData.deckId, deckId, `${cardB.id}: dressing stays strictly deck-isolated`);

      let meshCount = 0;
      dressingB.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          meshCount++;
        }
      });
      assert.ok(
        meshCount >= 6,
        `${cardB.id}: _b dressing must add rich silhouette meshes (got ${meshCount})`
      );

      // Update & dispose cleanly without errors
      builtA.update(1.25, bundleA.tile);
      builtB.update(1.25, bundleB.tile);
      builtA.dispose();
      builtB.dispose();
      checkedPairs++;
    }
  }

  assert.equal(checkedPairs, 24, 'Verified distinct _b centrepiece dressing across all 24 twin pairs');
  console.log('PASS: All 24 _b twin copies render distinct deck-isolated centrepiece silhouette dressing & dispose cleanly.');
} finally {
  restoreDoc();
}
