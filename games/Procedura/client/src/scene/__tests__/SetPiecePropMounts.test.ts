import assert from 'node:assert/strict';
import { existsSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { PROP_MODEL_FILES, PropModels, type PropModelName } from '../../three/PropModels';
import { SET_PIECE_PROP_MOUNTS, SetPieces, type SetPieceName } from '../SetPieces';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PUBLIC_MODELS_DIR = resolve(__dirname, '../../../public/models');
const MAX_PROP_BYTES = 512 * 1024; // 0.5 MB budget

const NEW_PROPS: readonly PropModelName[] = [
  'clockwork_owl',
  'traveler_backpack',
  'pottery_baskets',
];

test('Phase 1 Track 1: new Meshy static props are registered, enabled, and <= 0.5 MB on disk', () => {
  for (const name of NEW_PROPS) {
    const relPath = PROP_MODEL_FILES[name];
    assert.ok(relPath, `PROP_MODEL_FILES must register ${name}`);
    assert.equal(PropModels.isEnabled(name), true, `${name} must be enabled in PropModels`);

    const fullPath = resolve(PUBLIC_MODELS_DIR, relPath);
    assert.equal(existsSync(fullPath), true, `GLB must exist at ${fullPath}`);
    const bytes = statSync(fullPath).size;
    assert.ok(bytes > 0 && bytes <= MAX_PROP_BYTES, `${name} (${bytes} B) must be within 0.5 MB budget`);
  }
});

test('Phase 1 Track 1: SetPieces mounts all 3 sculptural props onto target Wave B and market set-pieces with clean dispose', () => {
  const expected: Record<string, PropModelName[]> = {
    scout_bell_prop: ['clockwork_owl'],
    weald_weathervane_rotary: ['clockwork_owl'],
    bargain_kiosk_prop: ['traveler_backpack'],
    market_stall: ['traveler_backpack', 'pottery_baskets'],
    weald_apothecary_kiosk: ['pottery_baskets'],
    weald_cellar_vault: ['pottery_baskets'],
  };

  for (const [pieceName, expectedProps] of Object.entries(expected)) {
    const name = pieceName as SetPieceName;
    const mounts = SET_PIECE_PROP_MOUNTS[name];
    assert.ok(mounts && mounts.length === expectedProps.length, `${name} must declare expected mounts`);
    assert.deepEqual(
      mounts.map((m) => m.prop),
      expectedProps,
      `${name} mount list must match expected props`
    );

    const piece = SetPieces.create(name, 'emerald_weald');
    assert.ok(piece.painted, `${name} keeps procedural fallback painted mesh`);

    const mountGroups = piece.group.children.filter((c) => c.name.startsWith('prop_mount_'));
    assert.equal(mountGroups.length, expectedProps.length, `${name} attaches mount groups`);
    for (let i = 0; i < expectedProps.length; i++) {
      assert.equal(mountGroups[i].userData.propModel, expectedProps[i]);
    }

    assert.equal(typeof piece.dispose, 'function', `${name} exposes dispose()`);
    piece.dispose?.();
    for (const mg of mountGroups) {
      assert.equal(mg.userData.__disposed, true, `${name} dispose marks mount group disposed`);
      assert.equal(piece.group.children.includes(mg), false, `${name} dispose detaches mount group`);
    }
  }
});
